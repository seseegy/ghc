/** Kerja panjang: pekerjaan latar, ingatan, antrean, isi konteks, nama, sematan, dan ekspor. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { conversation } from "./fixtures/scenario.ts";
import { bash, call, withTui } from "./fixtures/tui.ts";

const job = (command: string, title = "Tes lama") => call("job", { action: "start", title, command });
const files = (dir: string, ext: string) => readdirSync(dir).filter((f) => f.endsWith(ext));

describe("kerja panjang", { concurrency: 3 }, () => {
	test("pekerjaan latar: izinnya seperti perintah biasa, jalan saat agent diam, lalu chat berlanjut sendiri", () =>
		withTui(
			[
				[/^tes semua/, [{ tool: job("node lama.cjs") }, { text: "Sudah kujalankan." }]],
				[/Background job 1 \(Tes lama\) failed with exit code 3/, [{ text: "Tesnya gagal dengan kode 3." }]],
			],
			{},
			async (u) => {
				await u.say("tes semua");
				const card = await u.answer("Jalankan di latar", "1");
				assert.match(card, /\$ node lama\.cjs/);
				assert.match(card, /paling lama 60 menit/);
				await u.see(/Sudah kujalankan\.[\s\S]*✓ Selesai/);
				// Kolom tulis tetap bisa dipakai, dan barisnya menghitung waktu.
				await u.see(/◐ Pekerjaan latar · Tes lama +\d/);
				u.bench.put("boleh-selesai", "");
				await u.see(/✗ Pekerjaan latar · Tes lama +kode 3 · \d dtk[\s\S]*Tesnya gagal dengan kode 3\.[\s\S]*✓ Selesai/);
				const last = conversation(u.bench.mock.calls.at(-1)!.body);
				assert.match(JSON.stringify(u.bench.mock.calls.at(-1)!.body), /<job-output>\\nHASIL-AKHIR\\n<\/job-output>/);
				assert.match(last.system, /use job instead of bash/);
				await u.say("/agents");
				await u.see(/Pekerjaan latar · Tes lama +kode 3/);
				u.raw("1");
				await u.see("HASIL-AKHIR");
			},
			(b) => b.put("lama.cjs", "const { existsSync } = require('node:fs');\nconst t = setInterval(() => { if (!existsSync('boleh-selesai')) return; clearInterval(t); console.log('HASIL-AKHIR'); process.exitCode = 3; }, 50);\n"),
		));

	test("kabar yang datang saat agent sibuk disisipkan ke giliran itu, tanpa giliran baru", () =>
		withTui(
			[
				[/^kerjakan/, [{ tool: job("sleep 0.2; echo BERES") }, { tool: bash("sleep 1.2; echo ya") }, { text: "Lanjut dan selesai." }]],
				[/Background job/, [{ text: "Kabar diterima." }]],
			],
			{},
			async (u) => {
				await u.say("kerjakan");
				await u.see(/✓ Pekerjaan latar · Tes lama[\s\S]*✓ Selesai/);
				const all = await u.all();
				assert.equal(all.match(/✓ Selesai/g)!.length, 1, all);
			},
		));

	test("dihentikan pengguna: dicatat tanpa membangunkan agent; keluar menanyakan yang masih jalan", () =>
		withTui(
			[[/^mulai/, [{ tools: [job("sleep 60", "Server"), job("sleep 61", "Pantau")] }, { text: "Dua jalan." }]]],
			{},
			async (u) => {
				await u.say("mulai");
				await u.see(/Dua jalan\.[\s\S]*Selesai/);
				const before = u.bench.mock.calls.length;
				await u.say("/agents");
				await u.see("Subagent dan pekerjaan latar");
				u.raw("2");
				await u.see("$ sleep 60");
				u.raw("1");
				await u.see(/Server +dihentikan/);
				u.key("esc");
				await u.see(/■ Pekerjaan latar · Server/);
				assert.equal(u.bench.mock.calls.length, before);
				u.key("ctrlD");
				await u.see("1 pekerjaan latar masih berjalan");
				u.raw("1");
				await u.see(/^│ ›/m);
				u.key("ctrlD");
				await u.see("1 pekerjaan latar masih berjalan");
				u.raw("2");
				await u.exited;
			},
		));

	test("paling banyak tiga puluh giliran otomatis berturut-turut", () =>
		withTui(
			[
				[/^rantai/, [{ tool: job("true") }, { text: "Mulai." }]],
				[/Background job/, [{ tool: job("true") }, { text: "Lagi." }]],
			],
			{},
			async (u) => {
				await u.say("rantai");
				await u.see(/30 kali\s+berturut-turut, jadi sekarang menunggu pesanmu/, 60_000);
				const auto = u.bench.mock.calls.filter((c) => /Background job/.test(JSON.stringify(c.body))).length;
				// Setiap giliran paling banyak dua permintaan, ditambah yang disisipkan selagi jawabannya ditulis.
				assert.ok(auto >= 30 && auto <= 95, String(auto));
				const turns = (await u.all()).match(/✓ Selesai/g)!.length;
				assert.ok(turns <= 31, String(turns));
			},
		));

	test("ingatan: diusulkan, diubah, disimpan, ikut di chat baru; yang ditolak dan rahasia tidak", () =>
		withTui(
			[
				[/^ingat pnpm/, [{ tool: call("remember", { fact: "Proyek ini pakai pnpm", scope: "project" }) }, { text: "Oke, kuingat." }]],
				[/^ingat kunci/, [{ tool: call("remember", { fact: "kunci ghp_abcdefghijklmnopqrstuvwxyz0123456789", scope: "user" }) }, { text: "Tidak kusimpan." }]],
				[/^ingat gelap/, [{ tool: call("remember", { fact: "Suka tema gelap", scope: "user" }) }, { text: "Baik." }]],
				[/^halo/, [{ text: "Hai." }]],
			],
			{},
			async (u) => {
				await u.say("ingat pnpm");
				await u.answer("Ingat ini untuk chat berikutnya?", "2");
				await u.see(/Ubah[\s\S]*Proyek ini pakai pnpm/);
				u.paste(", bukan npm");
				await u.see("bukan npm");
				u.key("enter");
				await u.answer(/Ingat ini[\s\S]*pakai pnpm, bukan npm/, "1");
				await u.see("Oke, kuingat.");
				assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /in the user's words: Proyek ini pakai pnpm, bukan npm/);
				await u.say("ingat kunci");
				await u.see("Tidak kusimpan.");
				await u.say("ingat gelap");
				await u.answer("Ingat ini untuk chat berikutnya?", "3");
				await u.see("Baik.");
				await u.say("/new");
				await u.say("halo");
				await u.see("Hai.");
				const { system } = conversation(u.bench.mock.calls.at(-1)!.body);
				assert.match(system, /About this project:\n- Proyek ini pakai pnpm, bukan npm\n<\/memory>/);
				assert.ok(!/gelap|ghp_/.test(system));
				await u.say("/memory jawab singkat saja");
				await u.see("Diingat: jawab singkat saja");
				await u.say("/memory");
				await u.see(/pakai pnpm, bukan npm +proyek ini[\s\S]*jawab singkat saja/);
				u.raw("1");
				await u.see("Hapus");
				u.raw("2");
				await u.see(/› 1 +jawab singkat saja/);
				u.key("esc");
			},
		));

	test("antrean: dilihat, dihapus, dikembalikan ke kolom tulis, dan dikirim sekarang", () =>
		withTui(
			[
				[/^lama/, [{ tool: bash("sleep 5; echo ya") }, { text: "Selesai lama." }]],
				[/SEKARANG/, [{ text: "Diterima." }]],
				[/./, [{ text: "Lain." }]],
			],
			{},
			async (u) => {
				await u.say("lama");
				await u.see("Menjalankan sleep 5");
				for (const m of ["pesan A", "pesan B", "SEKARANG juga"]) {
					u.paste(m);
					await u.see(new RegExp(`› ${m}`));
					u.key("tab");
					await u.see(new RegExp(`Antre: ${m}`));
				}
				await u.say("/queue");
				await u.see("Pesan yang menunggu");
				u.raw("1");
				await u.see("Hapus");
				u.raw("3");
				await u.see(/› 1 +pesan B/);
				u.raw("2");
				await u.see("Kirim sekarang");
				u.raw("1");
				await u.see(/1 +SEKARANG juga +menyusul/);
				u.raw("2");
				await u.see("Ubah di kolom tulis");
				u.raw("2");
				await u.see(/│ › pesan B/);
				await u.see(/Diterima\.|Selesai lama\./, 20_000);
				await u.see(/✓ Selesai/);
				const all = u.bench.mock.calls.map((c) => JSON.stringify(c.body)).join("\n");
				assert.ok(all.includes("SEKARANG juga"));
				assert.ok(!/pesan A|pesan B/.test(all));
			},
		));

	test("isi konteks, nama, sematan, dan ekspor yang disaring", () =>
		withTui(
			[
				[/^baca/, [{ tool: call("read", { path: "besar.txt" }) }, { text: "Isinya **angka** `x < 1`.\n\n- satu\n- dua\n\n```js\nif (a < b) {}\n```" }]],
				[/^kedua/, [{ text: "Chat kedua." }]],
			],
			{},
			async (u) => {
				await u.say("baca <script>alert(1)</script> token=ghp_abcdefghijklmnopqrstuvwxyz0123456789");
				await u.see("Isinya");
				await u.see("✓ Selesai");
				await u.say("/context");
				const c = await u.see(/Isi konteks[\s\S]*token · /);
				assert.match(c, /Hasil tool +[\d.,]+k? /);
				assert.match(c, /read besar\.txt/);
				assert.match(c, /Setiap permintaan membawa semua ini/);
				u.key("esc");
				await u.say("/rename Urusan angka");
				await u.see("Nama chat: Urusan angka");
				await u.say("/pin");
				await u.see("Disematkan");
				await u.say("/export");
				await u.see(/Tersimpan di chat-urusan-angka\.md[\s\S]*rahasia disamarkan/);
				await u.say("/export html");
				await u.see("chat-urusan-angka.html");
				await u.say("/export");
				await u.see("chat-urusan-angka-2.md");
				const md = readFileSync(join(u.bench.project, "chat-urusan-angka.md"), "utf8");
				const html = readFileSync(join(u.bench.project, "chat-urusan-angka.html"), "utf8");
				for (const x of [md, html]) assert.ok(!x.includes("ghp_") && x.includes("Urusan angka"));
				assert.match(md, /## Kamu\n\n> baca <script>/);
				assert.match(md, /```js\nif \(a < b\)/);
				assert.ok(!html.includes("<script"));
				assert.match(html, /<strong>angka<\/strong> <code>x &lt; 1<\/code>/);
				assert.match(html, /<ul>\n<li>satu<\/li>\n<li>dua<\/li>\n<\/ul>/);
				assert.match(html, /default-src 'none'/);
				await u.say("/export ../a.exe");
				await u.see(/berakhiran \.md/);
				await u.say("/new");
				await u.say("kedua");
				await u.see("Chat kedua.");
				await u.say("/resume");
				const list = await u.see("Lanjutkan chat");
				assert.match(list, /Urusan angka +disematkan · [\s\S]*kedua/);
				u.key("esc");
				u.key("ctrlD");
				await u.exited;
				const again = u.again();
				try {
					await again.see(/Urusan angka/);
				} finally {
					await again.kill();
				}
			},
			(b) => b.put("besar.txt", "angka 12345\n".repeat(1_500)),
		));

	test("perintah siap pakai mengirim permintaan yang terbaca", () =>
		withTui([[/./, [{ text: "Baik." }]]], {}, async (u) => {
			await u.say("/explain");
			await u.see("Sebutkan yang mau dijelaskan");
			await u.say("/tinjau");
			await u.see(/Tinjau perubahan yang belum di-commit[\s\S]*Baik\./);
			await u.see("✓ Selesai");
			await u.say("/fix tombolnya macet");
			await u.see(/Perbaiki ini: tombolnya macet[\s\S]*Baik\./);
		}));
});
