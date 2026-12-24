/** Layanan systemd milik pengguna, dan cadangannya bila systemd tidak ada. */

import type { Lang } from "../../cli/src/text.ts";
import { admin } from "./hubungi.ts";
import { KATA } from "./kata.ts";
import { markOff, startDetached } from "./nyala.ts";

export async function startUnit(): Promise<boolean> {
	return false;
}

/** Menunggu layanannya menjawab. */
export async function answering(ms = 15_000): Promise<boolean> {
	for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 150))) {
		if ((await admin({ do: "status" }, 2_000))?.ok) return true;
		if (Date.now() > end) return false;
	}
}

/** Menyalakannya bila mati. Pengguna yang meminta, jadi tanda "dimatikan" ikut dihapus. */
export async function ensureRunning(lang: Lang): Promise<boolean> {
	if ((await admin({ do: "status" }))?.ok) return true;
	markOff(false);
	if (!(await startUnit())) startDetached();
	if (await answering()) return true;
	console.error(KATA[lang].down);
	return false;
}
