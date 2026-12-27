/** Pemeriksaan versi baru dan `griphub update`. Tidak pernah memasang sendiri tanpa diminta. */

import { spawnSync } from "node:child_process";
import { bytes } from "./format.ts";
import { type Lang, TEXT } from "./text.ts";
import { waiting } from "./wait.ts";

/** Cabang tempat versi ini dipasang. */
export const CHANNEL = "main";
const RAW = `https://raw.githubusercontent.com/seseegy/ghc/${CHANNEL}`;
export const INSTALL_URL = `${RAW}/pasang.sh`;

async function read(url: string): Promise<string> {
	const r = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "error" });
	if (!r.ok) throw new Error(`HTTP ${r.status}`);
	return r.text();
}

export async function latestVersion(): Promise<string | null> {
	const v = JSON.parse(await read(`${RAW}/packages/cli/package.json`))?.version;
	return typeof v === "string" && /^\d+\.\d+\.\d+[\w.-]*$/.test(v) ? v : null;
}

/** Benar bila [a] lebih baru daripada [b]; cukup untuk nomor versi milik ghc sendiri. */
export function newer(a: string, b: string): boolean {
	const parts = (v: string) => v.split(/[.-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : x));
	const [x, y] = [parts(a), parts(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const [p, q] = [x[i], y[i]];
		if (p === q) continue;
		// `0.1.0` lebih baru daripada `0.1.0-uji.3`.
		if (p === undefined) return typeof q === "string";
		if (q === undefined) return typeof p === "number";
		return typeof p === "number" && typeof q === "number" ? p > q : String(p) > String(q);
	}
	return false;
}

/** Versi yang akan dipasang skrip itu. Null kalau tidak tertulis, dan pemasangannya jalan seperti biasa. */
export function scriptVersion(script: string): string | null {
	return /^VERSI="(\d+\.\d+\.\d+[\w.-]*)"$/m.exec(script)?.[1] ?? null;
}

/** [version]: yang sedang terpasang. Paket coba bisa lebih baru dari yang dirilis, dan tidak boleh diam-diam diganti yang lama. */
export async function runInstaller(lang: Lang, version: string): Promise<number> {
	let script: string;
	try {
		script = await waiting(TEXT[lang].loading.update, lang, () => read(INSTALL_URL));
	} catch (e) {
		console.error(TEXT[lang].loading.noUpdate((e as Error).message));
		return 1;
	}
	const latest = scriptVersion(script);
	if (latest && newer(version, latest)) {
		console.log(TEXT[lang].loading.ahead(version, latest, `curl -fsSL ${INSTALL_URL} | sh`));
		return 0;
	}
	// Bila versi baru merusak simpanan, `griphub restore --last` mengembalikannya. Gagal menyimpan tidak menahan pembaruan.
	const { BACKUP_TEXT } = await import("./backup/text.ts");
	try {
		const { snapshot } = await import("./backup/snapshot.ts");
		const made = await waiting(BACKUP_TEXT[lang].writing, lang, () => snapshot(version, lang));
		if (made) console.log(BACKUP_TEXT[lang].snapshot.made(bytes(made.size)));
	} catch (e) {
		console.error(BACKUP_TEXT[lang].snapshot.failed((e as Error).message));
	}
	return spawnSync("sh", ["-s"], { input: script, stdio: ["pipe", "inherit", "inherit"] }).status ?? 1;
}
