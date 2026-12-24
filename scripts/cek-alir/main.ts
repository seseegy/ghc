/** Bagian terminal dari cek-alir: versi Node, kunci tersembunyi, dan konfirmasi. */

import { cleanKey, takeKeyFromEnv } from "../../packages/core/src/credentials.ts";
import { ask } from "../tanya.ts";
import { alir } from "./alir.ts";

const HELP = `Mengukur apakah jawaban router mengalir atau datang sekaligus.

  node cek-alir.mjs                 empat permintaan kecil
  node cek-alir.mjs --model <id>    memakai model lain

Kunci diketik di kolom tersembunyi, atau diambil dari GRIPHUB_API_KEY. Tidak pernah ditulis ke disk.`;

async function start(): Promise<number> {
	const [a, model, ...lebih] = process.argv.slice(2);
	if (a !== undefined && (a !== "--model" || !model || lebih.length)) {
		console.log(HELP);
		return a === "--help" ? 0 : 2;
	}
	if (!process.stdin.isTTY || !process.stdout.isTTY) {
		console.log("Jalankan langsung di terminal, karena skrip ini perlu bertanya sebelum memakai kredit.");
		return 2;
	}
	let key = takeKeyFromEnv();
	if (key) console.log("Memakai kunci dari GRIPHUB_API_KEY.");
	else {
		const typed = await ask("Tempel API key GripHub lalu Enter (tidak akan terlihat): ", true);
		if (typed === null) return 130;
		key = cleanKey(typed);
		if (!key) {
			console.log("Itu tidak tampak seperti API key. Jalankan lagi dan tempel kuncinya saja.");
			return 2;
		}
	}
	return alir(
		{ key, node: process.versions.node, ...(model && { model }) },
		{ print: (l) => console.log(l), confirm: async (q) => /^(?:y|ya|yes)$/i.test(((await ask(q, false)) ?? "").trim()), fetch: (...x) => fetch(...x) },
	);
}

if (Number(process.versions.node.split(".")[0]) < 18) {
	console.log(`Perlu Node.js 18 atau lebih baru; yang terpasang ${process.versions.node}.`);
	process.exitCode = 2;
} else {
	start().then(
		(code) => {
			process.exitCode = code;
		},
		(e: Error) => {
			console.log(`Terhenti karena galat: ${e.name}`);
			process.exitCode = 1;
		},
	);
}
