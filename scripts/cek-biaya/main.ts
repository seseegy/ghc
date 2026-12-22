/** Bagian terminal dari cek-biaya: versi Node, kunci tersembunyi, konfirmasi, dan Ctrl+C. */

import { cleanKey, takeKeyFromEnv } from "../../packages/core/src/credentials.ts";
import { check } from "./check.ts";

const out = process.stdout;
let stopping = false;

/** Membaca satu baris dari terminal. Yang tersembunyi tidak ditampilkan sama sekali, termasuk saat ditempel. */
function ask(question: string, hidden: boolean): Promise<string | null> {
	return new Promise((done) => {
		const input = process.stdin;
		out.write(question);
		input.setRawMode(true);
		input.setEncoding("utf8");
		input.resume();
		let line = "";
		const finish = (value: string | null) => {
			input.off("data", onData);
			input.setRawMode(false);
			input.pause();
			out.write("\n");
			done(value);
		};
		const onData = (chunk: string) => {
			// Penanda tempel dan tombol panah bukan bagian dari isinya.
			for (const c of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, "")) {
				if (c === "\r" || c === "\n") return finish(line);
				if (c === "\x03" || c === "\x04") return finish(null);
				if (c === "\x7f" || c === "\b") {
					if (line && !hidden) out.write("\b \b");
					line = line.slice(0, -1);
				} else if (c >= " ") {
					line += c;
					if (!hidden) out.write(c);
				}
			}
		};
		input.on("data", onData);
	});
}

const HELP = `Mencocokkan perkiraan biaya GripHub Code dengan log router.

  node cek-biaya.mjs                 50 permintaan ke model termurah
  node cek-biaya.mjs --jumlah 10     lebih sedikit
  node cek-biaya.mjs --lanjut 24     24 sudah cocok, kirim sisanya saja
  node cek-biaya.mjs --model <id>    hanya satu model

Kunci diketik di kolom tersembunyi, atau diambil dari GRIPHUB_API_KEY. Tidak pernah ditulis ke disk.`;

async function start(): Promise<number> {
	const args = process.argv.slice(2);
	let count = 50;
	let have = 0;
	let model: string | undefined;
	for (let i = 0; i < args.length; i++) {
		if (args[i] === "--jumlah" && /^\d+$/.test(args[i + 1] ?? "")) count = Math.min(200, Math.max(1, Number(args[++i])));
		else if (args[i] === "--lanjut" && /^\d+$/.test(args[i + 1] ?? "")) have = Number(args[++i]);
		else if (args[i] === "--model" && args[i + 1]) model = args[++i];
		else {
			console.log(HELP);
			return args[i] === "--help" ? 0 : 2;
		}
	}
	if (have >= count) {
		console.log(`Sudah ${have} dari ${count}, tidak ada yang perlu dikirim.`);
		return 0;
	}
	if (!process.stdin.isTTY || !out.isTTY) {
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
	process.on("SIGINT", () => {
		if (stopping) process.exit(130);
		stopping = true;
		out.write("\nBerhenti setelah permintaan ini selesai. Tekan Ctrl+C sekali lagi untuk keluar tanpa hasil.\n");
	});
	return check(
		{ key, count, have, model, node: process.versions.node },
		{
			print: (line) => out.write(`${line}\n`),
			progress: (line) => out.write(`\r\x1b[K${line.slice(0, Math.max(20, (out.columns || 80) - 1))}`),
			confirm: async (q) => /^(?:y|ya|yes)$/i.test(((await ask(q, false)) ?? "").trim()),
			fetch: (...a) => fetch(...a),
			sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
			stopped: () => stopping,
		},
	);
}

// Mulai dari Node 18 sudah cukup untuk skrip ini; ghc sendiri perlu 22.19.
if (Number(process.versions.node.split(".")[0]) < 18) {
	console.log(`Perlu Node.js 18 atau lebih baru; yang terpasang ${process.versions.node}. GripHub Code sendiri nanti perlu 22.19.`);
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
