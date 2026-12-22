/** Pemeriksaan versi baru dan `griphub update`. Tidak pernah memasang sendiri tanpa diminta. */

import { spawnSync } from "node:child_process";

/** Cabang tempat versi ini dipasang. */
export const CHANNEL = "tahap-2-pembeda";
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

export async function runInstaller(): Promise<number> {
	const script = await read(INSTALL_URL);
	return spawnSync("sh", ["-s"], { input: script, stdio: ["pipe", "inherit", "inherit"] }).status ?? 1;
}
