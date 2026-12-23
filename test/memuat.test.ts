/** Selama menunggu, selalu terlihat apa yang ditunggu; dan tanda itu tidak pernah mengotori keluaran untuk skrip. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { spinner, waiting } from "../packages/cli/src/wait.ts";
import { scripted } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

/** Menjalankan [run] dengan stderr yang mengaku terminal atau bukan, dan mengembalikan yang ditulis ke sana. */
async function stderr(tty: boolean, run: () => Promise<unknown>, term = "xterm"): Promise<string> {
	const { isTTY, write } = process.stderr;
	const before = process.env.TERM;
	let out = "";
	process.env.TERM = term;
	Object.assign(process.stderr, { isTTY: tty, write: (x: string) => ((out += x), true) });
	try {
		await run();
	} finally {
		Object.assign(process.stderr, { isTTY, write });
		if (before === undefined) delete process.env.TERM;
		else process.env.TERM = before;
	}
	return out;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("tanda memuat", () => {
	test("di terminal: label dan lamanya tampil, lalu barisnya dibersihkan", async () => {
		const out = await stderr(true, () => waiting("Menghubungi server…", "id", () => sleep(1_350)));
		assert.match(out, /Menghubungi server(?!…)/);
		assert.match(out, / · 1 dtk/);
		assert.ok(out.endsWith("\r\x1b[K"));
	});

	test("selesai seketika: tidak ada yang berkedip. Galat tetap membersihkan barisnya", async () => {
		assert.equal(await stderr(true, () => waiting("Sebentar", "id", async () => 1)), "");
		const out = await stderr(true, () => assert.rejects(waiting("Gagal", "id", () => sleep(250).then(() => Promise.reject(new Error("x"))))));
		assert.ok(out.endsWith("\r\x1b[K"));
	});

	test("bukan terminal, atau TERM=dumb: tidak menulis apa pun", async () => {
		assert.equal(await stderr(false, () => waiting("Menghubungi", "id", () => sleep(250))), "");
		assert.equal(await stderr(true, () => waiting("Menghubungi", "id", () => sleep(250)), "dumb"), "");
	});

	test("yang ditulis di atasnya tidak bercampur dengan baris memuat", async () => {
		const out = await stderr(true, async () => {
			const s = spinner("Bekerja", "id");
			await sleep(250);
			s.above(() => void process.stderr.write("✓ shell npm test\n"));
			s.stop();
		});
		assert.match(out, /Bekerja\r\x1b\[K✓ shell npm test\n$/);
	});
});

test("git yang lambat: /diff dan /undo menyebut yang ditunggu, tanpa menawarkan Esc yang tidak berlaku", async (t) => {
	const git = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
	const bin = mkdtempSync(join(tmpdir(), "ghc-lambat-"));
	t.after(() => rmSync(bin, { recursive: true, force: true }));
	writeFileSync(join(bin, "git"), `#!/bin/sh\n[ -e "${bin}/lambat" ] && sleep 0.8\nexec "${git}" "$@"\n`);
	chmodSync(join(bin, "git"), 0o755);
	await withTui({ reply: scripted([[/./, [{ tool: call("write", { path: "baru.txt", content: "isi\n" }) }, { text: "Sudah." }]]]) }, { env: { PATH: `${bin}:${process.env.PATH}` } }, async (u) => {
		await u.say("tulis");
		if (/Izinkan/.test(await u.see(/✓ Selesai|Izinkan/))) {
			await sleep(400);
			u.raw("1");
			await u.see("✓ Selesai");
		}
		writeFileSync(join(bin, "lambat"), "");
		u.paste("/diff");
		u.key("enter");
		const s = await u.see("Membaca perubahan");
		assert.doesNotMatch(s.split("\n").find((l) => l.includes("Membaca perubahan"))!, /Esc/);
		assert.doesNotMatch(await u.see("╭─ Perubahan di chat ini"), /Membaca perubahan/);
		await sleep(400);
		u.key("esc");
		await u.gone("╭─ Perubahan di chat ini");
		await sleep(700);
		u.paste("/undo");
		u.key("enter");
		await u.see("Memeriksa yang akan berubah");
		await u.answer("Kembali ke sebelum", "1");
		await u.see("Mengembalikan");
		await u.gone(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Mengembalikan/);
		assert.equal(existsSync(join(u.bench.project, "baru.txt")), false);
	});
});
