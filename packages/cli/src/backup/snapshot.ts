/** Simpanan otomatis sebelum `griphub update`: tanpa kunci, tanpa titik simpan, dan hanya tiga terakhir yang disimpan. */

import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dataDir } from "@griphub-code/core";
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
