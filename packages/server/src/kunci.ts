/**
 * Baris HP di `~/.ssh/authorized_keys`. Setiap HP hanya boleh menjalankan satu perintah, `griphub sambung <id>`, tanpa
 * terminal dan tanpa penerusan apa pun. Baris lain di berkas itu tidak pernah diubah, sampai ke byte terakhirnya.
 */

import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { atomicWrite, withLock } from "@griphub-code/core";

export const keysFile = (home = homedir()): string => join(home, ".ssh", "authorized_keys");

const KEY = /^(?:ecdsa-sha2-nistp256|ssh-ed25519) [A-Za-z0-9+/]+={0,2}$/;
export const DEVICE_ID = /^d_[a-z0-9]{4,20}$/;
export const PAIRING_ID = /^p_[a-z0-9]{4,20}$/;

const field = (b: Buffer, at: number): Buffer | null => {
	if (at + 4 > b.length) return null;
	const n = b.readUInt32BE(at);
	return at + 4 + n <= b.length ? b.subarray(at + 4, at + 4 + n) : null;
};

/** Kunci P-256 dalam bentuk OpenSSH, dengan isi yang benar-benar satu kunci: jenis, kurva, dan titik 65 byte. */
export function isPhoneKey(key: string): boolean {
	const m = /^ecdsa-sha2-nistp256 ([A-Za-z0-9+/]+={0,2})$/.exec(key);
	if (!m) return false;
	const b = Buffer.from(m[1]!, "base64");
	if (b.toString("base64") !== m[1]) return false;
	const type = field(b, 0);
	const curve = type && field(b, 4 + type.length);
	const point = curve && field(b, 8 + type.length + curve.length);
	return point !== null && point !== undefined && type!.toString("latin1") === "ecdsa-sha2-nistp256" && curve!.toString("latin1") === "nistp256" && point.length === 65 && point[0] === 4 && b.length === 12 + type!.length + curve!.length + 65;
}

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/** Satu baris lengkap. [program] dijalankan shell akun ini, jadi setiap katanya dikutip. */
export function keyLine(o: { id: string; key: string; program: string[]; expires?: string }): string {
	const pairing = PAIRING_ID.test(o.id);
	if (!pairing && !DEVICE_ID.test(o.id)) throw new Error("bad id");
	if (!KEY.test(o.key)) throw new Error("bad key");
	const command = [...o.program, "sambung", ...(pairing ? ["--pasangan"] : []), o.id].map(quote).join(" ");
	// Tanda kutip di dalam pilihan authorized_keys ditulis `\"`; baris baru tidak pernah boleh ada.
	if (/[\r\n\0]/.test(command)) throw new Error("bad program path");
	if (o.expires !== undefined && !/^\d{14}$/.test(o.expires)) throw new Error("bad time");
	const until = o.expires ? `,expiry-time="${o.expires}"` : "";
	return `restrict,command="${command.replaceAll('"', '\\"')}"${until} ${o.key} griphub:${o.id}`;
}

/**
 * Batas waktu untuk `expiry-time`, atau undefined bila OpenSSH di sini belum mengenalnya: pilihan yang asing membuat sshd
 * menolak seluruh barisnya. sshd membacanya menurut zona waktu mesin, bukan `TZ` milik sesi ini, jadi `date` yang
 * menghitungnya. Ini lapis kedua; layanan sendiri menghapus barisnya tepat waktu.
 */
export function expiry(at: Date): string | undefined {
	try {
		const { TZ: _tz, ...env } = process.env;
		const out = spawnSync("ssh", ["-V"], { encoding: "utf8", timeout: 3_000 });
		const v = /OpenSSH_(\d+)\.(\d+)/.exec(`${out.stderr}${out.stdout}`);
		if (!v || Number(v[1]) * 100 + Number(v[2]) < 707) return undefined;
		const s = String(Math.ceil(at.getTime() / 1000));
		const r = spawnSync("date", [...(process.platform === "linux" ? ["-d", `@${s}`] : ["-r", s]), "+%Y%m%d%H%M%S"], { encoding: "utf8", env, timeout: 3_000 });
		return /^\d{14}$/.test(r.stdout.trim()) ? r.stdout.trim() : undefined;
	} catch {
		return undefined;
	}
}

/** Hanya baris yang kita tulis sendiri: pilihannya, perintahnya, dan catatannya menyebut id yang sama. */
const ours = (line: string): string | null => {
	const m = /^restrict,command="[^\n]* sambung (?:--pasangan )?([dp]_[a-z0-9]+)"(?:,expiry-time="\d+")? \S+ \S+ griphub:([dp]_[a-z0-9]+)\s*$/.exec(line);
	return m && m[1] === m[2] ? m[1]! : null;
};

/** Mengubah berkasnya di bawah kunci. Isinya dibaca per byte, jadi huruf apa pun di baris lain tetap utuh. */
async function change(file: string, f: (lines: string[]) => string[]): Promise<void> {
	const dir = join(file, "..");
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
	await withLock(file, () => {
		const there = existsSync(file);
		const raw = there ? readFileSync(file, "latin1") : "";
		const lines = raw === "" ? [] : (raw.endsWith("\n") ? raw.slice(0, -1) : raw).split("\n");
		const next = f(lines);
		if (next.length === lines.length && next.every((l, i) => l === lines[i])) return;
		const mode = there ? statSync(file).mode & 0o777 : 0o600;
		const text = Buffer.from(next.length ? `${next.join("\n")}\n` : "", "latin1");
		atomicWrite(file, text, 0o600);
		// Izin yang sudah dipilih pemiliknya tetap, kecuali yang membuat sshd menolak berkasnya.
		if (there) chmodSync(realpathSync(file), mode & ~0o022);
	});
}

export async function addKey(line: string, file = keysFile()): Promise<void> {
	const id = ours(line);
	if (!id) throw new Error("not our line");
	await change(file, (lines) => [...lines.filter((l) => ours(l) !== id), line]);
}

export async function removeKeys(ids: string[] | ((id: string) => boolean), file = keysFile()): Promise<void> {
	if (!existsSync(file)) return;
	const gone = typeof ids === "function" ? ids : (id: string) => ids.includes(id);
	await change(file, (lines) => lines.filter((l) => {
		const id = ours(l);
		return id === null || !gone(id);
	}));
}

export function listedKeys(file = keysFile()): string[] {
	try {
		return readFileSync(file, "latin1").split("\n").flatMap((l) => ours(l) ?? []);
	} catch {
		return [];
	}
}

/** Yang membuat sshd mengabaikan authorized_keys (`StrictModes`): folder yang bisa ditulis akun lain. */
export function looseModes(home = homedir()): string[] {
	const out: string[] = [];
	for (const p of [home, join(home, ".ssh"), keysFile(home)]) {
		try {
			if (statSync(p).mode & 0o022) out.push(p);
		} catch {}
	}
	return out;
}

