/** Verifikasi mandiri dari ujung ke ujung: tes sungguhan di proyek sementara, agent tiruan. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, test } from "node:test";
import { Bench } from "./fixtures/griphub.ts";
import { conversation, type Script, scripted } from "./fixtures/scenario.ts";
import { bash, call, type Tui, withTui } from "./fixtures/tui.ts";

const good = "exports.tambah = (a, b) => a + b;\n";
const bad = "exports.tambah = (a, b) => a - b;\n";
const TEST = "const { tambah } = require('./tambah.js');\nconst assert = require('node:assert');\nconst { test } = require('node:test');\ntest('tambah', () => {\n\tassert.equal(tambah(1, 2), 3);\n\tassert.equal(tambah(2, 2), 4);\n});\n";
const files = (b: Bench) => {
	b.put("package.json", JSON.stringify({ name: "x", scripts: { test: "node --test" } }));
	b.put("tambah.js", good);
	b.put("tambah.test.js", TEST);
	execFileSync("git", ["init", "-q"], { cwd: b.project });
};
const write = (path: string, content: string) => ({ tool: call("write", { path, content }) });
const FAILED = /^The project's tests ran after your changes/;
const asked = (u: { bench: Bench }) => u.bench.mock.calls.map((c) => conversation(c.body)).filter((c) => FAILED.test(c.user));
const yes = (u: Tui) => u.answer("Jalankan tes setelah agent mengubah kode?", "1");

describe("verifikasi", { concurrency: 3 }, () => {
	test("gagal lalu diperbaiki, izinnya sekali per folder, dan hasilnya tetap ada setelah dibuka lagi", () =>
		withTui([[FAILED, [write("tambah.js", good), { text: "Tandanya terbalik, sudah saya betulkan." }]], [/ubah/, [write("tambah.js", bad), { text: "Sudah." }]]], {}, async (u) => {
			await u.say("ubah tambah");
			const card = await yes(u);
			assert.match(card, /\$ npm test/);
			assert.match(card, /node --test/);
			await u.see(/✓ Selesai/);
			const all = await u.all();
			assert.match(all, /✗ Tes gagal · npm test · 1 dari 1 gagal/);
			assert.match(all, /Perbaikan 1 dari 3/);
			assert.match(all, /sudah saya betulkan[\s\S]*✓ Tes lulus · npm test · 1 tes[\s\S]*✓ Selesai/);
			assert.equal(asked(u).length, 2);
			assert.match(asked(u)[0]!.user, /failed: 1 of 1 tests[\s\S]*-1 == 3/);
			// Pesan kedua di folder yang sama tidak bertanya lagi.
			await u.say("ubah lagi");
			await u.see(/ubah lagi[\s\S]*✓ Tes lulus[\s\S]*✓ Selesai/);
			u.key("ctrlC");
			u.key("ctrlD");
			await u.exited;
			const v = u.again({ open: "last" });
			try {
				await v.see("Tes lulus · npm test");
				assert.match(await v.all(), /✗ Tes gagal · npm test/);
			} finally {
				await v.kill();
			}
		}, files));

	test("tidak ada kemajuan: berhenti, dan tertulis masih gagal", () =>
		withTui([[FAILED, [write("tambah.js", `${bad}// lagi\n`), { text: "Coba lagi." }]], [/ubah/, [write("tambah.js", bad), { text: "Sudah." }]]], {}, async (u) => {
			await u.say("ubah tambah");
			await yes(u);
			await u.see(/✓ Selesai · .*tes masih gagal/);
			assert.equal(asked(u).filter((c) => c.rounds === 0).length, 1);
		}, files));

	test("agent menolak memperbaiki yang bukan salahnya: tidak diulang", () =>
		withTui([[FAILED, [{ text: "Kegagalan ini bukan dari perubahan saya." }]], [/ubah/, [write("lain.js", "1;\n"), { text: "Sudah." }]]], {}, async (u) => {
			await u.say("ubah lain");
			await yes(u);
			await u.see(/bukan dari perubahan saya[\s\S]*tes masih gagal/);
			assert.equal((await u.all()).match(/Tes gagal/g)!.length, 1);
		}, (b) => {
			files(b);
			b.put("tambah.js", bad);
		}));

	test("tes yang dikosongkan saat memperbaiki diminta kembali dan tidak dihitung lulus", () =>
		withTui(
			[
				[/^The tests pass now, but the test code lost checks/, [{ text: "Tes itu memang keliru." }]],
				[FAILED, [write("tambah.test.js", TEST.replace(/\tassert\.equal\(tambah.*\n/g, "")), { text: "Lulus." }]],
				[/ubah/, [write("tambah.js", bad), { text: "Sudah." }]],
			],
			{},
			async (u) => {
				await u.say("ubah tambah");
				await yes(u);
				await u.see(/memang keliru[\s\S]*✓ Selesai/);
				const all = await u.all();
				assert.match(all, /! Tes lulus, tetapi tesnya berkurang · npm test/);
				assert.match(all, /2 pemeriksaan hilang: tambah\.test\.js/);
				assert.ok(!/✓ Tes lulus/.test(all));
			},
			files,
		));

	test("perintah tes yang diganti agent ditanyakan lagi, bukan dijalankan", () =>
		withTui([[/pertama/, [write("a.js", "1;\n"), { text: "Satu." }]], [/kedua/, [write("package.json", JSON.stringify({ scripts: { test: "true" } })), { text: "Dua." }]]], {}, async (u) => {
			await u.say("pertama");
			await yes(u);
			await u.see(/✓ Tes lulus[\s\S]*✓ Selesai/);
			await u.say("kedua");
			await yes(u);
			await u.see(/! Perintah tesnya ikut diubah · npm test/);
		}, files));

	test("agent sudah mengetes sendiri setelah perubahan terakhir: tidak dijalankan dua kali", () =>
		withTui([[/ubah/, [{ tool: call("edit", { path: "tambah.js", edits: [{ oldText: "a + b", newText: "b + a" }] }) }, { tool: bash("npm test") }, { text: "Beres." }]]], {}, async (u) => {
			await u.say("ubah");
			await u.answer("Jalankan perintah ini?", "2");
			await u.see(/Tes lulus · npm test · 1 tes · dijalankan agent[\s\S]*✓ Selesai/);
			assert.ok(!/setelah agent mengubah kode\?/.test(await u.all()));
		}, files));

	test("ditolak, dokumen saja, dan proyek tanpa tes ditulis apa adanya", async () => {
		const scripts: Script[] = [[/ubah/, [write("a.js", "1;\n"), { text: "Sudah." }]], [/baca/, [write("README.md", "x\n"), { text: "Ditulis." }]]];
		await withTui(scripts, {}, async (u) => {
			await u.say("tulis baca saya");
			await u.see(/✓ Selesai/);
			assert.ok(!/belum dites/.test(await u.screen()));
			await u.say("ubah");
			await u.answer("Jalankan tes setelah agent mengubah kode?", "3");
			await u.see(/✓ Selesai · .*belum dites/);
			await u.say("/test");
			await u.see("Tes untuk folder ini kamu matikan");
			u.key("enter");
			await u.see(/✓ Tes lulus · npm test/);
		}, files);
		await withTui(scripts, {}, async (u) => {
			await u.say("ubah");
			await u.see(/✓ Selesai · .*belum dites/);
			await u.say("/test");
			await u.see("Belum ada perintah tes di proyek ini");
		});
	});

	test("Esc menghentikan tes saja; pesan baru saat tes langsung dikerjakan", () =>
		withTui([[/ubah/, [write("a.js", "1;\n"), { text: "Sudah." }]], [/tanya/, [{ text: "Jawaban." }]]], {}, async (u) => {
			await u.say("ubah");
			await yes(u);
			await u.see(/Menjalankan tes · npm test/);
			u.paste("tanya dulu");
			u.key("enter");
			await u.see("Jawaban.");
			await u.see(/Jawaban\.[\s\S]*Menjalankan tes · npm test/);
			u.key("esc");
			await u.see(/✓ Selesai · .*belum dites/);
			assert.equal((await u.all()).match(/Tes dihentikan/g)!.length, 2);
		}, (b) => {
			files(b);
			b.put("lama.test.js", "require('node:test')('lama', () => new Promise((r) => setTimeout(r, 20000)));\n");
		}));

	test("/test yang gagal bisa langsung diserahkan ke agent", () =>
		withTui([[/Perbaiki tes/, [write("tambah.js", good), { text: "Beres." }]]], {}, async (u) => {
			await u.say("/test");
			await yes(u);
			await u.see("Minta agent memperbaiki");
			u.raw("1");
			await u.see(/Beres\.[\s\S]*✓ Tes lulus · npm test[\s\S]*✓ Selesai/);
			assert.match(JSON.stringify(u.bench.mock.calls[0]!.body), /The user ran the project's tests/);
		}, (b) => {
			files(b);
			b.put("tambah.js", bad);
		}));

	test("mode skrip: hanya dengan izin, dan tes yang gagal membuat kode keluarnya 1", async () => {
		const start = async (args: string[], script: Script[]) => {
			const b = await Bench.start({ reply: scripted(script) });
			try {
				files(b);
				const r = await b.run(["-p", "ubah", "--json", ...args], { GRIPHUB_TEST_PACE: "0.02" });
				return { code: r.code, events: r.stdout.trim().split("\n").map((l) => JSON.parse(l)) };
			} finally {
				await b.stop();
			}
		};
		const edit = (body: string): Script[] => [[/ubah|tests ran/, [{ tool: call("edit", { path: "tambah.js", edits: [{ oldText: "a + b", newText: body }] }) }, { text: "Sudah." }]]];
		const [none, ok, fail] = await Promise.all([start(["--allow", "npm install"], edit("b + a")), start(["--allow", "npm test"], edit("b + a")), start(["--allow", "npm test"], edit("a - b"))]);
		const of = (r: typeof ok) => r.events.filter((e) => e.type === "verify.completed").map((e) => e.status);
		assert.deepEqual([of(none), of(ok), of(fail)], [["not_run"], ["passed"], ["failed"]]);
		assert.deepEqual([ok.code, fail.code, fail.events.at(-1).error], [0, 1, "tests_failed"]);
	});
});
