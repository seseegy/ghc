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

export function takeKeyFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
	const raw = env[KEY_ENV];
	delete env[KEY_ENV];
	return raw === undefined ? null : cleanKey(raw);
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

export const deleteKeyFile = (file: string): void => rmSync(file, { force: true });

/** Penanda pendek untuk membedakan akun di simpanan lokal, tanpa menyimpan kuncinya. */
export const keyTag = (key: string): string => createHash("sha256").update(`griphub-code:${key}`).digest("hex").slice(0, 12);
