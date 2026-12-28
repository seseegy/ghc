/**
 * Aktivitas per hari WIB, dihitung dari berkas riwayat chat di mesin ini. Berlaku juga untuk endpoint khusus dan tidak
 * terbatas 60 hari seperti `account.daily`.
 *
 * Satu giliran dihitung sekali, pada hari ia selesai, dan hanya kalau agent sempat menjawab. Yang disimpan di
 * `cache/aktivitas.json` hanya angka, nama model, dan sidik nama berkas; berkas chat yang tidak berubah tidak dibaca lagi.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { wibDay } from "./account.ts";
import { atomicWrite, isObject } from "./storage.ts";

/** Catatan di riwayat chat yang dibaca di sini: ringkasan giliran, biaya yang pasti, dan commit lewat griphub. */
export const ACTIVITY_ENTRY = { result: "griphub.result", cost: "griphub.cost", commit: "griphub.commit" } as const;

export const MEASURES = ["turns", "output", "credits"] as const;
/** `output`: berkas yang diubah ditambah commit. */
export type Measure = (typeof MEASURES)[number];

/** Minggu di grafik, minggu ini termasuk. */
export const WEEKS = 53;
const DAY = 86_400_000;
const VERSION = 1;
const BATCH_MS = 20;

/** Satu giliran, atau commit di luar giliran (`turn` 0). Bentuknya ringkas karena setahun bisa berisi puluhan ribu. */
export interface Kejadian {
	/** Id catatan penutupnya. Chat hasil fork membawa salinan dengan id yang sama. */
	id: string;
	at: number;
	turn: 0 | 1;
	credits: number;
	ms: number;
	models: string[];
	/** Sidik alamat berkas yang diubah agent. */
	files: string[];
	commits: number;
}

export interface Riwayat {
	chat: string;
	folder: string;
	/** Saat chat ini dibuat; salinan di chat yang lebih baru tidak dihitung. */
	born: number;
	events: Kejadian[];
}

export interface Hari {
	day: string;
	turns: number;
	chats: string[];
	files: number;
	commits: number;
	credits: number;
	ms: number;
	/** Model yang paling banyak dipakai, menurut jumlah giliran. */
	model: string | null;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
/** Sidik alamat berkas seperti yang tersimpan di [Kejadian.files]. */
export const mark = (path: string): string => createHash("sha1").update(path).digest("base64url").slice(0, 8);
const textOf = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x: any) => (x?.type === "text" ? String(x.text ?? "") : "")).join("\n") : "");

/** `[main 1a2b3c4] judul`, baris yang ditulis git setelah commit berhasil. */
const COMMITTED = /^\[[^\]\n]* [0-9a-f]{7,40}\] /gm;
const committed = (command: unknown, output: string): number => (typeof command === "string" && /\bgit\b[^\n]*\bcommit\b/.test(command) ? (output.match(COMMITTED)?.length ?? 0) : 0);

/** Nilai teks pertama setelah [key] di satu baris JSON. Kutip di dalam isi pesan selalu ditulis `\"`, jadi tidak tertukar. */
function peek(line: string, key: string): string | null {
	const from = line.indexOf(`"${key}":"`);
	if (from < 0) return null;
	const at = from + key.length + 4;
	return line.slice(at, line.indexOf('"', at));
}

interface Terbuka {
	start: number;
	at: number;
	id: string;
	answered: boolean;
	done: boolean;
	messages: { at: number; cost: number }[];
	models: Set<string>;
	files: Set<string>;
	commits: number;
}
const open = (): Terbuka => ({ start: 0, at: 0, id: "", answered: false, done: false, messages: [], models: new Set(), files: new Set(), commits: 0 });

/** Membaca satu berkas chat. null bila bukan chat. */
export function readHistory(text: string): Riwayat | null {
	const lines = text.split("\n");
	let head: any;
	try {
		head = JSON.parse(lines[0]!);
	} catch {
		return null;
	}
	if (head?.type !== "session" || typeof head.id !== "string" || typeof head.cwd !== "string") return null;
	const folder: string = head.cwd;
	const events: Kejadian[] = [];
	const results = new Map<number, Kejadian>();
	const real = new Map<number, number>();
	/** Giliran yang tampak selesai dari pesannya saja: chat lama tidak punya catatan penutup. */
	let loose: Terbuka[] = [];
	let now = open();
	const calls = new Map<string, any>();

	const settle = (t: Terbuka): Kejadian => {
		const credits = t.messages.reduce((n, m) => n + (real.get(m.at) ?? m.cost), 0);
		return { id: t.id, at: t.at, turn: 1, credits, ms: Math.max(0, t.at - (t.start || t.at)), models: [...t.models], files: [...t.files], commits: t.commits };
	};
	const flush = () => {
		for (const t of loose) if (t.answered) events.push(settle(t));
		loose = [];
	};
	const file = (path: unknown, t: Terbuka) => {
		if (typeof path === "string" && path) t.files.add(mark(isAbsolute(path) ? path : resolve(folder, path)));
	};

	for (let i = 1; i < lines.length; i++) {
		const line = lines[i]!;
		if (!line) continue;
		// Hasil tool dan pesan pengguna bisa sangat panjang; keduanya hanya diurai bila isinya memang diperlukan.
		const role = line.startsWith('{"type":"message"') ? peek(line, "role") : null;
		if (role === "toolResult" && !calls.has(peek(line, "toolCallId") ?? "")) continue;
		if (role === "user") {
			if (now.done) {
				loose.push(now);
				now = open();
			} else if (!now.answered) now.start = 0;
			now.start ||= Date.parse(peek(line, "timestamp") ?? "") || 0;
			continue;
		}
		let e: any;
		try {
			e = JSON.parse(line);
		} catch {
			continue;
		}
		const at = Date.parse(e?.timestamp) || 0;
		if (e?.type === "message") {
			const m = e.message;
			if (m?.role === "assistant") {
				const content: any[] = Array.isArray(m.content) ? m.content : [];
				for (const c of content) if (c?.type === "toolCall" && typeof c.id === "string" && ["edit", "write", "bash", "subagent"].includes(c.name)) calls.set(c.id, c);
				now.start ||= num(m.timestamp) || at;
				now.at = at;
				now.id = String(e.id);
				if (content.some((c) => c?.type === "toolCall" || (c?.type === "text" && String(c.text ?? "").trim()))) {
					now.answered = true;
					if (typeof m.model === "string") now.models.add(m.model);
				}
				now.messages.push({ at: num(m.timestamp), cost: m.provider === "griphub" ? num(m.usage?.cost?.total) : 0 });
				now.done = now.answered && m.stopReason !== "toolUse";
			} else if (m?.role === "toolResult") {
				const c = calls.get(m.toolCallId);
				calls.delete(m.toolCallId);
				if (m.isError) continue;
				if (c.name === "bash") now.commits += committed(c.arguments?.command, textOf(m.content));
				else if (c.name === "subagent") for (const [, path] of (textOf(m.content).split("Files changed by this subagent:\n")[1] ?? "").matchAll(/^- (.+)$/gm)) file(path, now);
				else file(c.arguments?.path, now);
			} else if (m?.role === "bashExecution") {
				const commits = committed(m.command, String(m.output ?? ""));
				if (commits) events.push({ id: String(e.id), at, turn: 0, credits: 0, ms: 0, models: [], files: [], commits });
			}
			continue;
		}
		if (e?.type !== "custom" || !isObject(e.data)) continue;
		const d: any = e.data;
		if (e.customType === ACTIVITY_ENTRY.cost && d.message !== undefined) real.set(d.message, num(d.credits));
		else if (e.customType === ACTIVITY_ENTRY.commit) events.push({ id: String(e.id), at, turn: 0, credits: 0, ms: 0, models: [], files: [], commits: 1 });
		else if (e.customType === ACTIVITY_ENTRY.result && isObject(d.summary)) {
			const s: any = d.summary;
			const had = results.get(d.at);
			if (had) {
				// Ditulis lagi begitu biaya pastinya diketahui.
				had.credits = num(s.credits);
				continue;
			}
			// Tes otomatis menyambung giliran yang sama, jadi yang tampak seperti beberapa giliran digabung.
			const parts = [...loose.filter((t) => t.at >= d.at), now];
			loose = loose.filter((t) => t.at < d.at);
			flush();
			now = open();
			if (!parts.some((t) => t.answered)) continue;
			const models: string[] = Array.isArray(s.models) && s.models.length ? s.models.filter((x: unknown) => typeof x === "string") : [...new Set(parts.flatMap((t) => [...t.models]))];
			const k: Kejadian = { id: String(e.id), at, turn: 1, credits: num(s.credits), ms: num(s.ms), models, files: [...new Set(parts.flatMap((t) => [...t.files]))], commits: parts.reduce((n, t) => n + t.commits, 0) };
			results.set(d.at, k);
			events.push(k);
		}
	}
	if (now.done) loose.push(now);
	flush();
	return { chat: head.id, folder, born: Date.parse(head.timestamp) || 0, events };
}

// --- per hari -------------------------------------------------------------------------------------------------------

/** Urutan hari dalam minggu, Senin = 0. */
export const weekday = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export const shiftDay = (day: string, by: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY).toISOString().slice(0, 10);
/** Senin pertama di grafik yang berakhir di minggu [today]. */
export const firstDay = (today: string, weeks = WEEKS): string => shiftDay(today, -weekday(today) - (weeks - 1) * 7);

export const valueOf = (h: Hari, by: Measure): number => (by === "turns" ? h.turns : by === "output" ? h.files + h.commits : h.credits);

/** Hari yang ada isinya, dari yang paling lama. Kejadian yang sama di chat hasil fork hanya dihitung di chat asalnya. */
export function perDay(all: Iterable<Riwayat>, o: { folder?: string | undefined; from?: string | undefined; to?: string | undefined } = {}): Hari[] {
	const days = new Map<string, { h: Hari; files: Set<string>; chats: Set<string>; models: Map<string, number> }>();
	const seen = new Set<string>();
	for (const r of [...all].sort((a, b) => a.born - b.born)) {
		for (const k of r.events) {
			const key = `${k.id}:${k.at}`;
			if (seen.has(key)) continue;
			seen.add(key);
			if (o.folder !== undefined && r.folder !== o.folder) continue;
			const day = wibDay(k.at);
			if ((o.from !== undefined && day < o.from) || (o.to !== undefined && day > o.to)) continue;
			let d = days.get(day);
			if (!d) days.set(day, (d = { h: { day, turns: 0, chats: [], files: 0, commits: 0, credits: 0, ms: 0, model: null }, files: new Set(), chats: new Set(), models: new Map() }));
			d.h.turns += k.turn;
			d.h.commits += k.commits;
			d.h.credits += k.credits;
			d.h.ms += k.ms;
			d.chats.add(r.chat);
			for (const f of k.files) d.files.add(f);
			for (const m of k.models) d.models.set(m, (d.models.get(m) ?? 0) + 1);
		}
	}
	return [...days.values()]
		.map(({ h, files, chats, models }) => ({ ...h, files: files.size, chats: [...chats], model: [...models].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null }))
		.sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * Tingkat 0 sampai 4 menurut kuartil nilai pengguna sendiri. Nilai yang sama selalu setingkat dan ditaruh di tengah
 * kelompoknya, jadi hari-hari yang semuanya sama menjadi sedang, bukan hijau tua semua.
 */
export function levels(values: number[]): number[] {
	const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
	const of = new Map<number, number>();
	for (let i = 0; i < sorted.length; ) {
		let j = i;
		while (j < sorted.length && sorted[j] === sorted[i]) j++;
		of.set(sorted[i]!, Math.min(4, Math.max(1, Math.ceil(((i + j) / 2 / sorted.length) * 4))));
		i = j;
	}
	return values.map((v) => of.get(v) ?? 0);
}

export interface Ringkasan {
	total: number;
	/** Senin sampai hari ini. */
	week: number;
	/** Hari yang sama banyaknya di minggu lalu, supaya hari Senin tidak selalu tampak turun. */
	before: number;
	/** Hari paling sibuk; yang terbaru bila seri. */
	top: { day: string; value: number } | null;
}

export function summarize(days: Hari[], by: Measure, today: string): Ringkasan {
	const monday = shiftDay(today, -weekday(today));
	const sum = (from: string, to: string) => days.reduce((n, h) => n + (h.day >= from && h.day <= to ? valueOf(h, by) : 0), 0);
	const top = days.reduce<Ringkasan["top"]>((a, h) => (valueOf(h, by) > 0 && valueOf(h, by) >= (a?.value ?? 0) ? { day: h.day, value: valueOf(h, by) } : a), null);
	return { total: days.reduce((n, h) => n + valueOf(h, by), 0), week: sum(monday, today), before: sum(shiftDay(monday, -7), shiftDay(today, -7)), top };
}

// --- semua chat -----------------------------------------------------------------------------------------------------

type Simpan = [id: string, at: number, turn: 0 | 1, credits: number, ms: number, models: string[], files: string[], commits: number];
interface Baris {
	size: number;
	mtime: number;
	/** null: bukan berkas chat. */
	r: Riwayat | null;
}

export class Aktivitas {
	private readonly dir: string;
	private readonly store: string;
	private rows: Map<string, Baris> | null = null;
	private reading: Promise<void> | null = null;
	onError: (e: unknown) => void = () => {};

	constructor(o: { sessions: string; store: string }) {
		this.dir = o.sessions;
		this.store = o.store;
	}

	private load(): Map<string, Baris> {
		if (this.rows) return this.rows;
		const rows = new Map<string, Baris>();
		try {
			const v = JSON.parse(readFileSync(this.store, "utf8"));
			if (v?.version === VERSION && isObject(v.data)) {
				for (const [file, b] of Object.entries(v.data) as [string, any][]) {
					rows.set(file, {
						size: b.s, mtime: b.m,
						r: b.c ? { chat: b.c, folder: b.f, born: b.b, events: (b.e as Simpan[]).map(([id, at, turn, credits, ms, models, files, commits]) => ({ id, at, turn, credits, ms, models, files, commits })) } : null,
					});
				}
			}
		} catch {
			// Belum ada atau rusak: dihitung ulang dari berkas chatnya.
			rows.clear();
		}
		return (this.rows = rows);
	}

	private save(rows: Map<string, Baris>): void {
		const data = Object.fromEntries([...rows].map(([file, { size, mtime, r }]) => [file, { s: size, m: mtime, ...(r && { c: r.chat, f: r.folder, b: r.born, e: r.events.map((k): Simpan => [k.id, k.at, k.turn, k.credits, k.ms, k.models, k.files, k.commits]) }) }]));
		try {
			atomicWrite(this.store, `${JSON.stringify({ version: VERSION, data })}\n`);
		} catch (e) {
			this.onError(e);
		}
	}

	/** Mencocokkan dengan isi disk. Yang tidak berubah tidak dibaca lagi. */
	refresh(): Promise<void> {
		return (this.reading ??= this.look().finally(() => {
			this.reading = null;
		}));
	}

	private async look(): Promise<void> {
		const rows = this.load();
		const names = (dir: string): string[] => {
			try {
				return readdirSync(dir);
			} catch {
				return [];
			}
		};
		const here = new Set<string>();
		let changed = false;
		let since = performance.now();
		for (const d of names(this.dir)) {
			for (const n of names(join(this.dir, d))) {
				if (!n.endsWith(".jsonl")) continue;
				const [file, path] = [join(d, n), join(this.dir, d, n)];
				try {
					const st = statSync(path);
					const had = rows.get(file);
					here.add(file);
					if (had && had.size === st.size && had.mtime === st.mtimeMs) continue;
					rows.set(file, { size: st.size, mtime: st.mtimeMs, r: readHistory(readFileSync(path, "utf8")) });
					changed = true;
				} catch (e) {
					// Terhapus di antara didaftar dan dibaca bukan galat.
					if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.onError(e);
				}
				if (performance.now() - since > BATCH_MS) {
					await new Promise((r) => setImmediate(r));
					since = performance.now();
				}
			}
		}
		for (const f of [...rows.keys()]) if (!here.has(f)) changed = rows.delete(f) || changed;
		if (changed) this.save(rows);
	}

	private get all(): Riwayat[] {
		return [...this.load().values()].flatMap((b) => b.r ?? []);
	}

	days(o: Parameters<typeof perDay>[1] = {}): Hari[] {
		return perDay(this.all, o);
	}

	/** Giliran satu per satu sejak [from], yang terlama lebih dulu. Salinan di chat hasil fork tidak ikut. */
	events(from: number): (Kejadian & { chat: string; folder: string })[] {
		const seen = new Set<string>();
		const out: (Kejadian & { chat: string; folder: string })[] = [];
		for (const r of this.all.sort((a, b) => a.born - b.born)) {
			for (const k of r.events) {
				const key = `${k.id}:${k.at}`;
				if (seen.has(key)) continue;
				seen.add(key);
				if (k.at >= from) out.push({ ...k, chat: r.chat, folder: r.folder });
			}
		}
		return out.sort((a, b) => a.at - b.at);
	}

	/** Kapan setiap chat dibuat. */
	born(): number[] {
		return this.all.map((r) => r.born).sort((a, b) => a - b);
	}

	/** Folder proyek yang punya aktivitas sejak [from], yang terakhir dipakai lebih dulu. */
	folders(from = ""): string[] {
		const last = new Map<string, number>();
		for (const r of this.all) for (const k of r.events) if (wibDay(k.at) >= from) last.set(r.folder, Math.max(last.get(r.folder) ?? 0, k.at));
		return [...last].sort((a, b) => b[1] - a[1]).map(([f]) => f);
	}
}
