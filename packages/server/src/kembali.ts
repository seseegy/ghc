/** `griphub server kembali`: memakai lagi versi sebelumnya, di terminal dan di layanan. */

import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Lang } from "../../cli/src/text.ts";
import { admin } from "./hubungi.ts";
import { KATA } from "./kata.ts";
import { installRoot } from "./program.ts";
import { hasService, LINK, point, versionOf, versions } from "./versi.ts";

export async function backCommand(lang: Lang): Promise<number> {
	const t = KATA[lang].back;
	const at = installRoot();
	const now = at && realpathSync(at.active);
	// Versi yang gagal diperiksa dilewati: kembali ke sana tidak menolong siapa pun.
	const old = at && versions(at.root, now!).find((f) => !hasService(f) || spawnSync(process.execPath, [...process.execArgv, join(f, "bin", "griphub.js"), "server", "cek"], { stdio: "ignore", timeout: 60_000 }).status === 0);
	if (!at || !old) {
		console.error(t.none);
		return 1;
	}
	const running = (await admin({ do: "status" }))?.ok === true;
	point(at.root, "aktif", old);
	// Layanan yang jalan memeriksanya dulu lalu pindah sendiri. Yang mati, misalnya karena versinya rusak, langsung dipindah.
	if (!running && hasService(old)) point(at.root, LINK, old);
	console.log(t.done(versionOf(old), versionOf(now!)));
	if (!hasService(old)) console.log(t.noService);
	else if (running) console.log(t.soon);
	else console.log(t.start);
	return 0;
}
