/**
 * Berkas chat pi (JSONL, header versi 3) untuk serah terima antarperangkat (rancangan sinkron 3.1, 9.1-9.3).
 *
 * Aturan yang dipegang:
 *   - identitas chat adalah id di header, bukan nama atau ukuran berkas;
 *   - dua salinan dibandingkan per id entri. Bercabang dengan pesan baru di kedua sisi berarti fork, tidak digabung;
 *   - saat pindah perangkat hanya `cwd` di header yang berubah. Isi pesan tidak disentuh, lalu ditambah satu catatan
 *     serah terima yang tidak tampil, supaya model tahu folder lama dan baru;
 *   - header dari versi lebih baru tidak ditulis (hanya-baca).
 */

import { createHash, randomBytes } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { findSecrets, type SecretKind } from "@griphub-code/core";

export const SESSION_VERSION = 3;
export const HANDOFF_TYPE = "griphub_handoff";

export interface SessionHeader {
	type: "session";
	version?: number;
	id: string;
	timestamp: string;
	cwd: string;
	parentSession?: string;
	[k: string]: unknown;
}

export interface Entry {
	type: string;
	id: string;
	parentId: string | null;
	timestamp?: string;
	[k: string]: unknown;
}

export interface Session {
	header: SessionHeader;
	entries: Entry[];
}

export class SessionFormatError extends Error {}

/** Membaca isi berkas chat. Baris rusak berarti berkas rusak: tidak dipindah setengah jadi. */
export function parseSession(text: string): Session {
	const lines = text.split("\n").filter((l) => l.trim());
	if (!lines.length) throw new SessionFormatError("empty chat file");
	let header: SessionHeader | null = null;
	const entries: Entry[] = [];
	const seen = new Set<string>();
	for (const [i, line] of lines.entries()) {
		let v: any;
		try {
			v = JSON.parse(line);
		} catch {
			throw new SessionFormatError(`line ${i + 1} is not JSON`);
		}
		if (i === 0) {
			if (v?.type !== "session" || typeof v.id !== "string" || typeof v.cwd !== "string") throw new SessionFormatError("no chat header");
			header = v;
			continue;
		}
		if (!v || typeof v.type !== "string" || typeof v.id !== "string") throw new SessionFormatError(`line ${i + 1} is not a chat entry`);
		if (seen.has(v.id)) throw new SessionFormatError(`entry ${v.id} appears twice`);
		seen.add(v.id);
		entries.push(v);
	}
	return { header: header!, entries };
}

export const readSession = (file: string): Session => parseSession(readFileSync(file, "utf8"));

export const serialize = (s: Session): string => [s.header, ...s.entries].map((e) => `${JSON.stringify(e)}\n`).join("");

/** Versi header lebih baru dari yang dikenal ghc: boleh dibaca, tidak boleh ditulis (rancangan sinkron 12, aturan 5). */
export const tooNew = (s: Session): boolean => (s.header.version ?? 1) > SESSION_VERSION;
/** Versi 1 dan 2 dimigrasi pi dengan id acak per perangkat, jadi tidak pernah dibandingkan per id. */
export const tooOld = (s: Session): boolean => (s.header.version ?? 1) < SESSION_VERSION;

export interface Revision {
	entries: number;
	lastEntryId: string | null;
	idsHash: string;
}

export function revision(s: Session): Revision {
	const ids = s.entries.map((e) => e.id);
	return { entries: ids.length, lastEntryId: ids.at(-1) ?? null, idsHash: createHash("sha256").update(ids.join("\n")).digest("hex") };
}

/** Entri yang bukan pesan: nama, label, catatan, pemakaian. Selisih yang hanya berisi ini bukan percakapan baru. */
const META = new Set(["session_info", "label", "custom", "usage", "model_change", "thinking_level_change"]);

export type Relation = "same" | "behind" | "ahead" | "diverged_meta_local" | "diverged_meta_remote" | "diverged";

/**
 * Hubungan salinan di sini (`local`) dengan salinan di tempat lain (`remote`), per id entri (rancangan sinkron 9.3):
 *   same                   sama persis
 *   behind                 yang di sini tertinggal: menyusul
 *   ahead                  yang di sini lebih maju: kirim
 *   diverged_meta_local    bercabang, tetapi selisih di sana bukan pesan: pakai yang di sini
 *   diverged_meta_remote   kebalikannya
 *   diverged               pesan baru di kedua sisi, atau id sama dengan isi beda: fork
 */
export function relation(local: Session, remote: Session): Relation {
	const l = new Map(local.entries.map((e) => [e.id, JSON.stringify(e)]));
	const r = new Map(remote.entries.map((e) => [e.id, JSON.stringify(e)]));
	for (const [id, v] of l) if (r.has(id) && r.get(id) !== v) return "diverged";
	const onlyL = local.entries.filter((e) => !r.has(e.id));
	const onlyR = remote.entries.filter((e) => !l.has(e.id));
	if (!onlyL.length && !onlyR.length) return "same";
	if (!onlyL.length) return "behind";
	if (!onlyR.length) return "ahead";
	const metaOnly = (xs: Entry[]) => xs.every((e) => META.has(e.type));
	if (metaOnly(onlyR)) return "diverged_meta_local";
	if (metaOnly(onlyL)) return "diverged_meta_remote";
	return "diverged";
}

/** UUIDv7 seperti id chat pi: urut menurut waktu, sisanya acak. */
export function uuidv7(now = Date.now()): string {
	const b = randomBytes(16);
	b.writeUIntBE(now, 0, 6);
	b[6] = (b[6]! & 0x0f) | 0x70;
	b[8] = (b[8]! & 0x3f) | 0x80;
	const h = b.toString("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Id entri 8 hex yang belum dipakai di berkas ini. */
function entryId(taken: Set<string>): string {
	for (;;) {
		const id = randomBytes(4).toString("hex");
		if (!taken.has(id)) return id;
	}
}

export interface HandoffNote {
	from: string;
	to: string;
	oldCwd: string;
	newCwd: string;
	/** Yang tidak ikut: berkas rahasia, perubahan yang tertinggal, dan sebagainya. */
	leftBehind: string[];
}

export function handoffText(n: HandoffNote): string {
	const lines = [
		`[Catatan serah terima GripHub] Chat ini dipindah dari ${n.from} ke ${n.to}.`,
		`Folder kerja lama: ${n.oldCwd}`,
		`Folder kerja sekarang: ${n.newCwd}`,
		"Path di pesan sebelumnya mengacu ke folder lama.",
	];
	if (n.leftBehind.length) lines.push(`Tidak ikut dipindah: ${n.leftBehind.join(", ")}`);
	return lines.join("\n");
}

/**
 * Salinan chat dengan id baru (fork): entri disalin utuh, header menunjuk asalnya, `cwd` diganti, lalu satu catatan
 * serah terima yang tidak tampil di layar ditambahkan di ujung cabang aktif.
 */
export function fork(src: Session, o: { cwd: string; id?: string; note?: HandoffNote; name?: string; now?: Date }): Session {
	const now = o.now ?? new Date();
	const header: SessionHeader = { type: "session", version: SESSION_VERSION, id: o.id ?? uuidv7(now.getTime()), timestamp: now.toISOString(), cwd: o.cwd, parentSession: src.header.id };
	return { header, entries: [...src.entries.map((e) => ({ ...e })), ...extras(src, o, now)] };
}

/** Memindah chat yang sama (id tetap): hanya `cwd` di header yang berubah, ditambah catatan serah terima. */
export function relocate(src: Session, o: { cwd: string; note?: HandoffNote; name?: string; now?: Date }): Session {
	const now = o.now ?? new Date();
	return { header: { ...src.header, cwd: o.cwd }, entries: [...src.entries.map((e) => ({ ...e })), ...extras(src, o, now)] };
}

function extras(src: Session, o: { note?: HandoffNote; name?: string }, now: Date): Entry[] {
	const taken = new Set(src.entries.map((e) => e.id));
	const out: Entry[] = [];
	let parent = src.entries.at(-1)?.id ?? null;
	if (o.note) {
		const id = entryId(taken);
		taken.add(id);
		out.push({ type: "custom_message", id, parentId: parent, timestamp: now.toISOString(), customType: HANDOFF_TYPE, content: handoffText(o.note), display: false, details: o.note });
		parent = id;
	}
	if (o.name) {
		const id = entryId(taken);
		out.push({ type: "session_info", id, parentId: parent, timestamp: now.toISOString(), name: o.name });
	}
	return out;
}

/** Nama chat: entri `session_info` terakhir. */
export function nameOf(s: Session): string | null {
	for (let i = s.entries.length - 1; i >= 0; i--) {
		const e = s.entries[i]!;
		if (e.type === "session_info") return typeof e.name === "string" && e.name.trim() ? e.name.trim() : null;
	}
	return null;
}

/** Teks pesan pengguna dan asisten, untuk pindai rahasia dan ringkasan. */
export function messageTexts(s: Session): { role: string; text: string }[] {
	const out: { role: string; text: string }[] = [];
	for (const e of s.entries) {
		const m = (e as any).message;
		if (e.type !== "message" || !m) continue;
		const c = m.content;
		const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((p: any) => (p?.type === "text" ? p.text : p?.type === "toolCall" ? JSON.stringify(p.arguments ?? {}) : "")).join("\n") : "";
		out.push({ role: String(m.role), text });
	}
	return out;
}

export function firstUserText(s: Session): string | null {
	return messageTexts(s).find((m) => m.role === "user")?.text.trim().slice(0, 80) || null;
}

/** Rahasia di dalam chat: jenis dan jumlahnya saja, tidak pernah nilainya. */
export function secretsIn(s: Session): { kinds: SecretKind[]; count: number } {
	const all = serialize(s);
	const hits = findSecrets(all);
	return { kinds: [...new Set(hits.map((h) => h.kind))], count: hits.length };
}

/** Nama folder chat menurut aturan pi: `/ \ :` menjadi `-`. */
export const sessionFolder = (cwd: string): string => `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
export const sessionFileName = (s: Session): string => `${s.header.timestamp.replace(/[:.]/g, "-")}_${s.header.id}.jsonl`;
export const sessionPath = (agentDir: string, s: Session): string => join(agentDir, "sessions", sessionFolder(s.header.cwd), sessionFileName(s));

export const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

/**
 * Menulis berkas chat baru tanpa pernah meninggalkan berkas setengah jadi: tulis ke nama sementara, fsync, periksa
 * sidik jarinya, lalu rename. Berkas yang sudah ada tidak pernah ditimpa.
 */
export function writeSessionFile(path: string, content: string): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const tmp = `${path}.${randomBytes(4).toString("hex")}.tmp`;
	const fd = openSync(tmp, "wx", 0o600);
	try {
		writeSync(fd, content);
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
	try {
		if (sha256(readFileSync(tmp)) !== sha256(content)) throw new SessionFormatError("written copy differs");
		const fd2 = openSync(path, "wx", 0o600);
		closeSync(fd2);
		renameSync(tmp, path);
	} catch (e) {
		rmSync(tmp, { force: true });
		throw e;
	}
}
