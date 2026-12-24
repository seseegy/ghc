/** `griphub perangkat` dan `griphub perangkat cabut <nama>`. */

import { ago } from "../../cli/src/format.ts";
import { visible } from "../../cli/src/policy-check.ts";
import type { Lang } from "../../cli/src/text.ts";
import { admin } from "./hubungi.ts";
import { KATA } from "./kata.ts";
import { removeKeys } from "./kunci.ts";
import { DaftarPerangkat } from "./perangkat.ts";
import { serverPaths } from "./tempat.ts";

export async function devicesCommand(args: string[], lang: Lang): Promise<number> {
	const t = KATA[lang].device;
	const list = new DaftarPerangkat(serverPaths().devices);
	const all = list.all();
	if (args[0] === "cabut" || args[0] === "remove") {
		const want = args.slice(1).join(" ").trim();
		if (!want) {
			console.error(t.which);
			return 2;
		}
		const hits = all.filter((d) => d.id === want).concat(all.filter((d) => d.id !== want && d.name.toLowerCase() === want.toLowerCase()));
		const one = hits.find((d) => d.id === want) ?? hits[0];
		if (!one) {
			console.error(t.unknown(visible(want)));
			return 1;
		}
		if (hits.length > 1 && one.id !== want) {
			console.error([t.many(visible(want)), ...hits.map((d) => `  ${d.id}`)].join("\n"));
			return 1;
		}
		// Layanan yang jalan juga memutus sambungannya. Yang mati pun tidak menghalangi: daftar dan kuncinya diubah di sini.
		if (!(await admin({ do: "revoke", device: one.id }))?.ok) {
			await list.remove(one.id);
			await removeKeys([one.id]);
		}
		console.log(t.gone(visible(one.name)));
		return 0;
	}
	if (!all.length) {
		console.log(t.none);
		return 0;
	}
	const online = new Set<string>(((await admin({ do: "status" }))?.data?.devices ?? []).map((d: { device: string }) => d.device));
	console.log(t.title);
	const wide = Math.max(...all.map((d) => visible(d.name).length));
	for (const d of all) console.log(`  ${visible(d.name).padEnd(wide)}  ${d.id}  ${online.has(d.id) ? t.online : d.last ? t.last(ago(d.last, lang)) : t.never}`);
	return 0;
}
