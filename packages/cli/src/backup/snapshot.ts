/** Simpanan otomatis sebelum `griphub update`: tanpa kunci, tanpa titik simpan, dan hanya tiga terakhir yang disimpan. */

import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, dataDir } from "@griphub-code/core";
import type { Lang } from "../text.ts";
import { TEXT } from "../text.ts";
import { dataFiles, writeBackup } from "./collect.ts";

export const KEEP = 3;
const NAME = /^sebelum-update-\d{8}T\d{9}Z-v[\w.-]+\.tgz$/;

export const backupDir = (root = dataDir()): string => join(root, "backup");

/** Terbaru dulu. Namanya diawali waktu, jadi urutannya tidak bergantung pada jam berkas. */
export function snapshots(root = dataDir()): string[] {
	try {
		return readdirSync(backupDir(root)).filter((f) => NAME.test(f)).sort().reverse().map((f) => join(backupDir(root), f));
	} catch {
		return [];
	}
}

/** Cadangan yang diminta pengguna, ke berkas atau server lain; yang ke GitHub mencatatnya sendiri. */
export function noteBackup(root: string, now = Date.now()): void {
	try {
		mkdirSync(backupDir(root), { recursive: true, mode: 0o700 });
		atomicWrite(join(backupDir(root), "terakhir.json"), `${JSON.stringify({ at: now })}\n`);
	} catch {
		// Cadangannya sendiri sudah selamat; yang hilang hanya catatan untuk pengingat.
	}
}

/** Null bila belum pernah. Simpanan sebelum update tidak dihitung: letaknya di disk yang sama. */
export function lastBackup(root: string): number | null {
	const at = ([file, key]: readonly [string, string]) => {
		try {
			const v = JSON.parse(readFileSync(join(backupDir(root), file), "utf8"))?.[key];
			return typeof v === "number" ? v : 0;
		} catch {
			return 0;
		}
	};
	return Math.max(at(["terakhir.json", "at"]), at(["github.json", "last"])) || null;
}

/** Null bila belum ada apa pun untuk disimpan. Yang lama baru dihapus setelah yang baru utuh di disk. */
export async function snapshot(version: string, lang: Lang, root = dataDir(), now = new Date()): Promise<{ file: string; size: number } | null> {
	if (!dataFiles(root).length) return null;
	const dir = backupDir(root);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, `sebelum-update-${now.toISOString().replace(/[-:.]/g, "")}-v${version.replace(/[^\w.-]/g, "")}.tgz`);
	const { size } = await writeBackup(file, { root, griphub: version, secrets: "own", label: (k) => TEXT[lang].secret[k], now });
	for (const old of snapshots(root).slice(KEEP)) rmSync(old, { force: true });
	return { file, size };
}
