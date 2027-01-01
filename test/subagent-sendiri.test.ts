/** Subagent buatan sendiri: dipanggil menurut nama, hanya mempersempit izin, dan bisa diberi tugas langsung. */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { type Bench } from "./fixtures/griphub.ts";
import { conversation } from "./fixtures/scenario.ts";
import { bash, call, withTui } from "./fixtures/tui.ts";

const agent = (name: string, task: string, more: Record<string, unknown> = {}) => call("subagent", { title: "Judul", task, agent: name, ...more });
const isSub = (body: any) => /You are a subagent/.test(conversation(body).system);
const subCalls = (b: Bench) => b.mock.calls.filter((c) => isSub(c.body));
const mainCalls = (b: Bench) => b.mock.calls.filter((c) => !isSub(c.body) && (c.body.tools ?? []).length);
const mine = (b: Bench, id: string, text: string) => {
	mkdirSync(join(b.data, "agents"), { recursive: true });
	writeFileSync(join(b.data, "agents", `${id}.md`), text);
};
const refused = (r: string[]) => r.map((x) => (/^Refused|Refused:/.test(x) ? "ditolak" : "jalan")).join(",");

const TESTER = "---\ndescription: Menjalankan tes lalu memperbaiki yang gagal\nprofile: full\ncommands:\n  - node cek.js\npaths:\n  - src\ncredits: 5\n---\nKERJAKAN-DENGAN-TELITI\n";

describe("subagent buatan sendiri", { concurrency: 3 }, () => {
	test("dipanggil menurut nama: arahannya terkirim, dan hanya perintah serta folder yang disebut yang boleh", () =>
		withTui(
			[
				[/^perbaiki/, [{ tool: agent("penjaga-tes", "TUGAS") }, { text: "Beres." }]],
				[/^TUGAS/, [
					{ tools: [bash("node cek.js"), bash("node cek.js --lain"), bash("npm install x"), bash("node cek.js; touch y"), bash("git status"), call("write", { path: "src/a.js", content: "2\n" }), call("write", { path: "b.js", content: "2\n" }), call("write", { path: "src/../c.js", content: "2\n" })] },
					(r) => ({ text: `HASIL ${refused(r)}` }),
				]],
			],
			{},
			async (u) => {
				await u.say("perbaiki");
				// Yang diizinkan definisinya tetap meminta izin seperti biasa: definisi tidak pernah melonggarkan.
				await u.answer(/Subagent "Judul" · Jalankan perintah ini\?/, "1");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.equal(/HASIL (\S+)/.exec(conversation(mainCalls(u.bench).at(-1)!.body).results[0]!)![1], "jalan,ditolak,ditolak,ditolak,jalan,jalan,ditolak,ditolak");
				assert.ok(existsSync(join(u.bench.project, "src/a.js")) && !existsSync(join(u.bench.project, "b.js")) && !existsSync(join(u.bench.project, "c.js")));
				const sys = conversation(subCalls(u.bench)[0]!.body).system;
				assert.match(sys, /KERJAKAN-DENGAN-TELITI/);
				assert.match(sys, /node cek\.js/);
				const main = conversation(mainCalls(u.bench)[0]!.body).system;
				assert.match(main, /penjaga-tes \(may change files\): Menjalankan tes/);
				assert.match(main, /- reviewer: /);
				assert.ok(!main.includes("KERJAKAN-DENGAN-TELITI"));
				assert.match(await u.all(), /✓ Penjaga tes · Judul/);
			},
			(b) => (b.put("cek.js", "1;\n"), mine(b, "penjaga-tes", TESTER)),
		));

	test("bypass di chat tidak melonggarkan subagent yang dibatasi", () =>
		withTui(
			[
				[/^jalan/, [{ tool: agent("penjaga-tes", "TUGAS") }, { text: "Beres." }]],
				[/^TUGAS/, [{ tools: [bash("touch y"), bash("node cek.js"), call("write", { path: "a", content: "x" })] }, (r) => ({ text: `HASIL ${refused(r)}` })]],
			],
			{},
			async (u) => {
				await u.say("/mode bypass");
				await u.answer(/Jalankan semuanya tanpa bertanya\?/, "2");
				await u.say("jalan");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.match(conversation(mainCalls(u.bench).at(-1)!.body).results[0]!, /HASIL ditolak,jalan,ditolak/);
				assert.ok(!existsSync(join(u.bench.project, "y")) && !existsSync(join(u.bench.project, "a")));
			},
			(b) => (b.put("cek.js", "1;\n"), mine(b, "penjaga-tes", TESTER)),
		));

	test("nama yang tidak dikenal dijawab dengan daftar yang ada, dan berkas yang rusak tidak dipakai", () =>
		withTui(
			[[/^coba/, [{ tool: agent("rusak", "TUGAS") }, (r) => ({ text: /no prepared subagent called "rusak"\. Known: reader, worker, reviewer\./.test(r[0]!) ? "Tidak ada." : `? ${r[0]}` })]]],
			{},
			async (u) => {
				await u.say("coba");
				await u.see(/Tidak ada\.[\s\S]*✓ Selesai/);
				await u.say("/agents");
				await u.see(/Atur subagent/);
				u.key("enter");
				await u.see(/rusak\.md tidak dipakai: "comands" tidak dikenal/);
			},
			(b) => mine(b, "rusak", "---\ndescription: x\ncomands:\n  - x\n---\n"),
		));

	test("peninjau diberi tugas dari /agents tanpa menulis apa pun, dan yang baru dibuat langsung bisa dipakai", () =>
		withTui(
			[
				[/^Tinjau perubahan/, [{ text: "TIDAK ADA MASALAH" }]],
				[/^pakai/, [{ tool: agent("ahli", "TUGAS-AHLI") }, { text: "Sudah." }]],
				[/^TUGAS-AHLI/, [{ text: "ok" }]],
			],
			{},
			async (u) => {
				await u.say("/agents");
				await u.see(/Belum ada subagent di chat ini[\s\S]*Atur subagent/);
				u.key("enter");
				await u.see(/Peninjau/);
				u.raw("3");
				await u.see(/Beri tugas/);
				u.raw("1");
				await u.see(/Tugas untuk Peninjau/);
				u.key("enter");
				await u.see(/Tinjau perubahan yang belum/);
				u.key("esc");
				await u.see(/TIDAK ADA MASALAH/);
				const sub = subCalls(u.bench)[0]!;
				assert.match(conversation(sub.body).system, /You check changes before they are called done/);
				mine(u.bench, "ahli", "---\ndescription: Ahli\n---\nPERAN-AHLI\n");
				await u.say("pakai");
				await u.see(/Sudah\.[\s\S]*✓ Selesai/);
				assert.match(conversation(subCalls(u.bench).at(-1)!.body).system, /PERAN-AHLI/);
			},
		));

	test("tugas langsung di chat yang masih kosong: /undo menawarkannya, dan /redo mengembalikannya", () =>
		withTui(
			[[/^tulis c/, [{ tool: call("write", { path: "c.js", content: "3;\n" }) }, { text: "c.js ditulis." }]]],
			{},
			async (u) => {
				await u.say("/agents");
				await u.see(/Atur subagent/);
				u.key("enter");
				await u.see(/Pekerja/);
				u.raw("2");
				await u.see(/Beri tugas/);
				u.raw("1");
				await u.see(/Tugas untuk Pekerja/);
				u.type("tulis c.js");
				u.key("enter");
				await u.see(/c\.js ditulis\./);
				u.key("esc");
				await u.see(/✓ Subagent melapor[\s\S]*✓ Selesai/);
				assert.ok(existsSync(join(u.bench.project, "c.js")));
				await u.say("/undo");
				await u.see(/Kembali ke sebelum "[^"]*tulis c\.js"[\s\S]*c\.js/);
				u.raw("2");
				await u.see("1 berkas dikembalikan.");
				assert.ok(!existsSync(join(u.bench.project, "c.js")));
				await u.say("/redo");
				await u.see(/c\.js/);
				await new Promise((r) => setTimeout(r, 350));
				u.raw("1");
				for (const end = Date.now() + 10_000; !existsSync(join(u.bench.project, "c.js")); await new Promise((r) => setTimeout(r, 25))) assert.ok(Date.now() < end, "c.js kembali");
			},
		));

	test("membuat lewat editor: yang salah dijelaskan dan bisa diperbaiki, lalu dihapus", () =>
		withTui(
			[],
			{ env: { EDITOR: "sh ./ed.sh" } },
			async (u) => {
				await u.say("/agents");
				await u.see(/Atur subagent/);
				u.key("enter");
				await u.see(/Buat subagent/);
				u.raw("4");
				await u.see(/Nama subagent/);
				u.type("Penulis Panduan");
				u.key("enter");
				await u.see(/Kapan dipakai/);
				u.type("Memperbarui panduan");
				u.key("enter");
				await u.see(/Subagent ini boleh apa/);
				u.raw("2");
				await u.see(/Dipakai di mana/);
				u.raw("1");
				await u.see(/Subagent belum disimpan[\s\S]*"salah" tidak dikenal/);
				u.raw("1");
				await u.see(/Penulis Panduan disimpan/);
				const file = join(u.bench.data, "agents", "penulis-panduan.md");
				const saved = readFileSync(file, "utf8");
				assert.match(saved, /profile: full\npaths:\n  - docs\n---/);
				assert.ok(!saved.includes("#"));
				u.raw("4");
				await u.see(/Mengubah berkas · ikut chat · hanya di docs/);
				u.raw("3");
				await u.see(/Hapus subagent Penulis Panduan\?/);
				u.raw("2");
				await u.see(/Penulis Panduan dihapus/);
				assert.ok(!existsSync(file));
			},
			// Editor tiruan: sekali menulis kunci yang salah, sesudahnya membetulkannya.
			(b) => b.put("ed.sh", 'if [ -e ok ]; then sed -i.bak "s/^salah: 1$/paths: [docs]/" "$1"; else touch ok; sed -i.bak "s/^profile: full$/profile: full\\nsalah: 1/" "$1"; fi\n'),
		));

	test("dari folder: ditanya dengan isinya, dan yang ditolak tidak dikirim", () =>
		withTui(
			[[/^halo/, [{ text: "Hai." }]]],
			{},
			async (u) => {
				const card = await u.see(/Pakai 1 subagent dari proyek\?/);
				assert.match(card, /Penjaga tes: Menjalankan tes lalu memperbaiki/);
				assert.match(card, /\$ node cek\.js/);
				assert.match(card, /Arahannya:[\s\S]*KERJAKAN-DENGAN-TELITI/);
				u.raw("1");
				await u.say("halo");
				await u.see(/Hai\.[\s\S]*✓ Selesai/);
				assert.ok(!conversation(mainCalls(u.bench)[0]!.body).system.includes("penjaga-tes"));
			},
			(b) => b.put(".griphub-code/agents/penjaga-tes.md", TESTER),
		));
});
