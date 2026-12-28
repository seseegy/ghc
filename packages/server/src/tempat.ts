/** Letak semua berkas layanan. */

import { lstatSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { dataDir, isObject } from "@griphub-code/core";

/** Batas panjang alamat soket Unix di Linux adalah 107 huruf, di macOS 103. */
const SOCKET_MAX = 100;

export function serverPaths(dir = dataDir()) {
	const server = join(dir, "server");
	return {
		dir: server,
		run: join(dir, "run"),
		lock: join(dir, "run", "layanan"),
		socket: join(dir, "run", "server.sock"),
		running: join(server, "berjalan.json"),
		devices: join(server, "perangkat.json"),
		pairing: join(server, "pairing.json"),
		index: join(server, "indeks.json"),
		schedules: join(server, "jadwal.json"),
		chats: join(server, "chat"),
		images: join(server, "gambar"),
		config: join(server, "atur.json"),
		log: join(dir, "logs", "server.log"),
		sessions: join(dir, "agent", "sessions"),
	};
}
export type Tempat = ReturnType<typeof serverPaths>;

/** Soketnya di folder data. Hanya bila path itu terlalu panjang, folder lain yang juga tertutup dipakai. */
export function socketPlace(p: Tempat, env: NodeJS.ProcessEnv = process.env): string {
	if (Buffer.byteLength(p.socket) <= SOCKET_MAX) return p.socket;
	const base = env.XDG_RUNTIME_DIR || join(tmpdir(), `griphub-${process.getuid?.() ?? "user"}`);
	return join(base, "griphub-server.sock");
}

/** Membuat folder yang hanya bisa dibuka akun ini. */
export const privateDir = (dir: string): void => void mkdirSync(dir, { recursive: true, mode: 0o700 });

/**
 * Folder soket harus benar-benar milik akun ini dan tertutup. Di `/tmp`, akun lain bisa lebih dulu membuat folder dengan
 * nama yang sama, lalu mengganti soketnya dengan miliknya.
 */
export function closedDir(dir: string): void {
	privateDir(dir);
	const s = lstatSync(dir);
	if (!s.isDirectory() || (process.getuid !== undefined && s.uid !== process.getuid()) || (s.mode & 0o022) !== 0) throw new Error(`${dir} is not private to this account`);
}

/** Soketnya milik akun ini. Diperiksa sebelum apa pun dikirim ke sana. */
export function ownSocket(path: string): boolean {
	try {
		return process.getuid === undefined || statSync(path).uid === process.getuid();
	} catch {
		return false;
	}
}

/** Dicatat layanan yang sedang jalan, dibaca jembatan, `griphub server status`, dan `pasang.sh`. */
export interface Berjalan {
	versi: string;
	pid: number;
	/** Folder program yang dipakai, supaya pembaruan tidak menghapusnya. */
	folder: string;
	soket: string;
	sejak: number;
}

export function readRunning(p: Tempat): Berjalan | null {
	try {
		const v = JSON.parse(readFileSync(p.running, "utf8"));
		return isObject(v) && typeof v.pid === "number" && typeof v.soket === "string" ? (v as unknown as Berjalan) : null;
	} catch {
		return null;
	}
}

export interface Batas {
	/** Giliran yang boleh jalan bersamaan. */
	turns: number;
	/** Proses chat yang boleh terbuka. */
	chats: number;
	/** Menit sebelum proses yang diam ditutup. */
	idle: number;
}

const GB = 1024 ** 3;
const PER_CHAT_MB = 150;

/** Batas bawaan. Di server kecil, paling banyak separuh memorinya, dihitung 150 MB per chat. */
export function defaultLimits(memory = totalmem()): Batas {
	// Server "4 GB" melaporkan sedikit kurang dari itu.
	if (memory >= 3.6 * GB) return { turns: 4, chats: 8, idle: 10 };
	const chats = Math.max(1, Math.min(8, Math.floor(memory / 2 / (PER_CHAT_MB * 1024 * 1024))));
	return { turns: Math.max(1, Math.min(4, Math.floor(chats / 2) || 1)), chats, idle: chats < 4 ? 5 : 10 };
}

export const LIMIT_RANGE: Record<keyof Batas, [number, number]> = { turns: [1, 32], chats: [1, 64], idle: [1, 1_440] };

export function readLimits(p: Tempat, memory?: number): Batas {
	const out = defaultLimits(memory);
	try {
		const v = JSON.parse(readFileSync(p.config, "utf8"));
		for (const k of Object.keys(out) as (keyof Batas)[]) if (Number.isInteger(v?.[k]) && v[k] >= LIMIT_RANGE[k][0] && v[k] <= LIMIT_RANGE[k][1]) out[k] = v[k];
	} catch {}
	return out;
}

/**
 * Izin yang hanya bisa dinyalakan pemilik server: `!perintah` dan mode Bypass dari HP. Mati sampai nilainya persis `true`, dan
 * dibaca ulang setiap kali supaya mematikannya langsung berlaku.
 */
function allowed(p: Tempat, what: "shell" | "bypass"): boolean {
	try {
		return JSON.parse(readFileSync(p.config, "utf8"))[what] === true;
	} catch {
		return false;
	}
}

export const readShell = (p: Tempat): boolean => allowed(p, "shell");
export const readBypass = (p: Tempat): boolean => allowed(p, "bypass");

export const home = homedir;
