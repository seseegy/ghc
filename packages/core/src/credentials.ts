/**
 * Kunci API di perangkat ini.
 *
 * Urutannya: `GRIPHUB_API_KEY` (CI), lalu berkas berizin 0600. Keychain sistem menyusul bersama `griphub login` di
 * Tahap 1. Kunci dari environment dibaca sekali lalu dibuang dari `process.env`, sehingga tidak diwarisi perintah.
 *
 * Batasnya, diuji di Linux: `/proc/<pid>/environ` menyimpan environment saat proses dimulai dan tidak ikut berubah saat
 * `process.env` dikosongkan. Proses lain milik pengguna yang sama masih bisa membacanya di sana. Karena itu di laptop
 * berkas lebih baik daripada environment, dan pemeriksa perintah menahan pembacaan berkas itu.
 */

import { createHash } from "node:crypto";
import { chmodSync, readFileSync, rmSync, statSync } from "node:fs";
import { atomicWrite } from "./storage.ts";

export const KEY_ENV = "GRIPHUB_API_KEY";
/** Kunci untuk endpoint khusus, terpisah dari kunci GripHub. */
export const CUSTOM_KEY_ENV = "GRIPHUB_CUSTOM_API_KEY";
/** Alamat API khusus (OpenAI-compatible). Dibaca sekali lalu dicabut dari environment. */
export const BASE_URL_ENV = "GRIPHUB_BASE_URL";

export interface FoundKey {
	key: string;
	source: "env" | "file";
	/** Berkas kunci tadinya bisa dibaca pengguna lain; izinnya sudah diperketat. */
	tightened?: boolean;
}

/** Kunci yang rapi, atau null bila jelas bukan kunci (kosong, berisi spasi, atau karakter kontrol). */
export function cleanKey(raw: string): string | null {
	const key = raw.trim();
	return key.length >= 8 && key.length <= 512 && /^[\x21-\x7e]+$/.test(key) ? key : null;
}

export function takeKeyFromEnv(env: NodeJS.ProcessEnv = process.env, name = KEY_ENV): string | null {
	const raw = env[name];
	delete env[name];
	return raw === undefined ? null : cleanKey(raw);
}

/** Alamat API khusus dari environment, mentah. Validasi lewat `normalizeBaseUrl`. */
export function takeBaseUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
	const raw = env[BASE_URL_ENV];
	delete env[BASE_URL_ENV];
	return raw === undefined ? null : raw.trim() || null;
}

export function readKeyFile(file: string): FoundKey | null {
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw e;
	}
	let key: string | null = null;
	try {
		key = cleanKey(String(JSON.parse(raw)?.key ?? ""));
	} catch {}
	if (!key) return null;
	const open = process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0;
	if (open) chmodSync(file, 0o600);
	return { key, source: "file", ...(open && { tightened: true }) };
}

export function findKey(file: string, env: NodeJS.ProcessEnv = process.env): FoundKey | null {
	const fromEnv = takeKeyFromEnv(env);
	return fromEnv ? { key: fromEnv, source: "env" } : readKeyFile(file);
}

/** Tanpa salinan cadangan: kunci lama yang tertinggal di `.bak` akan bertahan setelah pengguna keluar. */
export function saveKeyFile(file: string, key: string): void {
	const clean = cleanKey(key);
	if (!clean) throw new Error("not a key");
	atomicWrite(file, `${JSON.stringify({ version: 1, key: clean })}\n`, 0o600);
}

/**
 * Kunci baru di jawaban ganti kunci. Bentuk jawabannya belum pernah dilihat, jadi hanya diterima bila tepat satu teks di
 * dalamnya tampak seperti kunci dan berbeda dari yang lama.
 */
export function newKeyIn(body: string, old: string): string | null {
	const named = new Set<string>();
	const loose = new Set<string>();
	const lead = /^[A-Za-z]+[-_]/.exec(old)?.[0] ?? "";
	const visit = (v: unknown, name: string, depth: number): void => {
		if (depth > 6) return;
		if (typeof v === "string") {
			const k = cleanKey(v);
			if (!k || k === old || k.length < 16 || /^https?:|^\d{4}-\d\d-|\*{3}|…/.test(k)) return;
			if (/^(?:api|new|plain|raw|full)?_?(?:api)?_?(?:key|token|secret)$/i.test(name)) named.add(k);
			if (lead && k.startsWith(lead)) loose.add(k);
		} else if (Array.isArray(v)) for (const x of v) visit(x, name, depth + 1);
		else if (v && typeof v === "object") for (const [n, x] of Object.entries(v)) visit(x, n, depth + 1);
	};
	try {
		visit(JSON.parse(body), "", 0);
	} catch {
		return null;
	}
	const pool = named.size ? named : loose;
	return pool.size === 1 ? [...pool][0]! : null;
}

/** Nama pendek yang tetap untuk satu endpoint khusus: kunci dan simpanannya terikat ke alamat itu. */
export const endpointTag = (url: string): string => createHash("sha256").update(`endpoint:${url}`).digest("hex").slice(0, 12);

export const deleteKeyFile = (file: string): void => rmSync(file, { force: true });

/** Penanda pendek untuk membedakan akun di simpanan lokal, tanpa menyimpan kuncinya. */
export const keyTag = (key: string): string => createHash("sha256").update(`griphub-code:${key}`).digest("hex").slice(0, 12);
