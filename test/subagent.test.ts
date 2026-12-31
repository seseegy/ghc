/** Subagent dari ujung ke ujung: laporan, batas, izin, dan biaya. */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Bench } from "./fixtures/griphub.ts";
import { CATALOG, type MockCall, type MockReply } from "./fixtures/mock-router.ts";
import { conversation, type Script, scripted } from "./fixtures/scenario.ts";
import { bash, call, withTui } from "./fixtures/tui.ts";

const agent = (title: string, task: string, profile?: string) => call("subagent", { title, task, ...(profile && { profile }) });
const subCalls = (b: Bench) => b.mock.calls.filter((c) => /You are a subagent/.test(conversation(c.body).system));
const toolNames = (body: any): string[] => (body.tools ?? []).map((t: any) => t.name ?? t.function?.name);

describe("subagent", { concurrency: 3 }, () => {
	test("dua pencarian bersamaan: hanya laporannya yang masuk chat, dan biayanya ditulis terpisah", () =>
		withTui(
			[
				[/^cari dua hal/, [{ tools: [agent("Cari A", "TUGAS-A"), agent("Cari B", "TUGAS-B")] }, (r) => ({ text: `Gabungan: ${r.length} laporan.` })]],
				[/^TUGAS-A/, [{ tool: call("grep", { pattern: "x" }) }, { text: "Laporan A di a.js:1." }]],
				[/^TUGAS-B/, [{ tool: call("read", { path: "a.js" }) }, { text: "Laporan B.", delayMs: 300 }]],
			],
			{},
			async (u) => {
				await u.say("cari dua hal");
				await u.see(/Gabungan: 2 laporan\.[\s\S]*✓ Selesai/);
				await u.see(/✓ Selesai[\s\S]*\(\+0,\d+ subagent\)/);
				const all = await u.all();
				assert.match(all, /✓ 2 subagent +Ctrl\+O/);
				assert.ok(!all.includes("Laporan A di"));
				u.key("ctrlO");
				const open = await u.see(/✓ Subagent · Cari A +.*kredit/);
				assert.match(open, /✓ Subagent · Cari B +.*kredit/);
				u.key("ctrlO");
				const main = conversation(u.bench.mock.calls.at(-1)!.body);
				assert.deepEqual(main.results, ["Laporan A di a.js:1.\n\n[subagent 1]", "Laporan B.\n\n[subagent 2]"]);
				// Membaca saja: tanpa edit, tanpa write, dan tidak bisa membuat subagent lagi.
				const subs = subCalls(u.bench);
				assert.equal(subs.length, 4);
				for (const c of subs) assert.deepEqual(toolNames(c.body).sort(), ["bash", "find", "grep", "read", "web_fetch", "web_search"]);
				// Model yang dipakai lebih murah daripada model chat.
				const price = (m: string) => CATALOG.find((r) => r.id === m)!.credits;
				assert.ok(price(subs[0]!.model) <= price(u.bench.mock.calls[0]!.model));
				await u.say("/cost");
				await u.see(/Termasuk: subagent 0,\d+/);
				u.key("esc");
				await u.say("/agents");
				const list = await u.see(/╭─ Subagent dan pekerjaan latar/);
				assert.match(list, /Cari A/);
			},
			(b) => b.put("a.js", "const x = 1;\n"),
		));

	test("profil baca tidak bisa mengubah apa pun, juga lewat shell", () =>
		withTui(
			[
				[/^periksa/, [{ tool: agent("Periksa", "TUGAS") }, { text: "Beres." }]],
				[/^TUGAS/, [{ tools: [bash("rm a.js"), bash("echo x > b.js"), bash("git status")] }, (r) => ({ text: `HASIL ${r.map((x) => (/Refused: this subagent may only read/.test(x) ? "ditolak" : "jalan")).join(",")}` })]],
			],
			{},
			async (u) => {
				await u.say("periksa");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /HASIL ditolak,ditolak,jalan/);
				assert.ok(existsSync(join(u.bench.project, "a.js")) && !existsSync(join(u.bench.project, "b.js")));
			},
			(b) => b.put("a.js", "1;\n"),
		));

	test("akses penuh: izinnya menyebut subagent-nya, penolakan berlaku, dan /undo mengembalikan perubahannya", () =>
		withTui(
			[
				[/^kerjakan/, [{ tool: agent("Rapikan kode", "TUGAS", "full") }, { text: "Beres." }]],
				[/^TUGAS/, [{ tool: call("write", { path: "a.js", content: "2;\n" }) }, { tool: bash("npm install left-pad") }, (r) => ({ text: /denied/.test(r.at(-1)!) ? "Ditolak, jadi dilewati." : "Terpasang." })]],
			],
			{},
			async (u) => {
				await u.say("kerjakan");
				const card = await u.answer('Subagent "Rapikan kode" · Jalankan perintah ini?', "3");
				assert.match(card, /npm install left-pad/);
				await u.see("Apa yang sebaiknya dilakukan?");
				u.key("enter");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /Ditolak, jadi dilewati\.[\s\S]*Files changed by this subagent:\n- a\.js/);
				assert.equal(readFileSync(join(u.bench.project, "a.js"), "utf8"), "2;\n");
				await u.say("/undo");
				await u.see("Kembali ke sebelum");
				u.raw("2");
				await u.see("1 berkas dikembalikan.");
				assert.equal(readFileSync(join(u.bench.project, "a.js"), "utf8"), "1;\n");
			},
			(b) => b.put("a.js", "1;\n"),
		));

	test("tidak lebih longgar daripada chat: tanyakan semua tetap bertanya, mode rencana menolak akses penuh", () =>
		withTui(
			[
				[/kerjakan/, [{ tool: agent("Ubah", "TUGAS", "full") }, (r) => ({ text: /only allows subagents with the read profile/.test(r[0]!) ? "Tidak boleh di mode rencana." : "Beres." })]],
				[/^TUGAS/, [{ tool: call("write", { path: "a.js", content: "2;\n" }) }, { text: "Ditulis." }]],
			],
			{},
			async (u) => {
				await u.say("/mode");
				await u.see(/Semua perubahan|Tanya/);
				u.key("esc");
				u.key("shiftTab");
				await u.see("Rencana");
				await u.say("kerjakan");
				await u.see("Tidak boleh di mode rencana.");
				await u.see("✓ Selesai");
				u.key("shiftTab");
				await u.say("kerjakan");
				await u.answer('Subagent "Ubah"', "1");
				await u.see(/Beres\./);
				assert.equal(readFileSync(join(u.bench.project, "a.js"), "utf8"), "2;\n");
			},
		));

	test("mendekati batas kredit: tool ditutup dan laporannya sebagian", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Cari", "TUGAS") }, { text: "Beres." }]],
				[/^TUGAS/, [(r) => ({ tool: call("find", { pattern: `f${r.length}` }) }), (r) => (r.some((x) => /Tools are closed/.test(x)) ? { text: "Laporan seadanya." } : { tool: call("find", { pattern: `f${r.length}` }) })]],
				[/^The credit limit for this task/, [{ text: "Laporan seadanya." }]],
			],
			{ settled: false },
			async (u) => {
				await u.say("cari");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /This report is partial: The credit limit[\s\S]*Laporan seadanya\./);
				assert.match(await u.all(), /Subagent · Cari · laporan sebagian/);
				assert.ok(subCalls(u.bench).length >= 2 && subCalls(u.bench).length < 12, String(subCalls(u.bench).length));
			},
			(b) => b.setting({ language: "id", agentCredits: 0.02 }),
		));

	test("paling banyak sepuluh bersamaan; Esc menghentikan semuanya", async () => {
		let [now, most] = [0, 0];
		const reply = (c: any): MockReply => {
			const { user } = conversation(c.body);
			if (/^banyak/.test(user)) return { tools: Array.from({ length: 12 }, (_, i) => agent(`Tugas ${i + 1}`, `TUGAS ${i + 1}`)) };
			now++;
			most = Math.max(most, now);
			setTimeout(() => now--, 1_500);
			return { text: "Laporan.", delayMs: /12/.test(user) ? 20_000 : 1_500 };
		};
		await withTui({ reply }, {}, async (u) => {
			await u.say("banyak");
			await u.see(/10 bekerja[\s\S]*2 menunggu|menunggu giliran/);
			await u.see(/Tugas 12 · \d/);
			assert.equal(most, 10);
			u.key("esc");
			await u.see("■ Dihentikan");
			assert.match(await u.all(), /Tugas 12 · dihentikan/);
		});
	});

	test("sepuluh subagent mengubah berkas di folder yang sama: masing-masing di berkasnya, di berkas yang sama, dan tidak menimpa", () => {
		const ten = Array.from({ length: 10 }, (_, i) => i);
		return withTui(
			[
				[/^bagi/, [{ tools: ten.map((n) => agent(`Bagian ${n}`, `TUGAS ${n}.`, "full")) }, { text: "Beres." }]],
				...ten.map((n): Script => [new RegExp(`^TUGAS ${n}\\.`), [
					{ tools: [call("read", { path: "bersama.js" }), call("write", { path: `bagian/${n}.js`, content: `${n};\n` })] },
					{ tool: call("edit", { path: "bersama.js", edits: [{ oldText: `baris ${n}\n`, newText: `selesai ${n}\n` }] }) },
					{ text: "Selesai." },
				]]),
			],
			{},
			async (u) => {
				await u.say("bagi");
				await u.see(/Beres\.[\s\S]*✓ Selesai/, 30_000);
				for (const n of ten) assert.equal(readFileSync(join(u.bench.project, `bagian/${n}.js`), "utf8"), `${n};\n`);
				assert.equal(readFileSync(join(u.bench.project, "bersama.js"), "utf8"), ten.map((n) => `selesai ${n}\n`).join(""), "sepuluh perubahan di satu berkas tidak saling menghapus");
				await u.say("/undo");
				await u.see("Kembali ke sebelum");
				u.raw("2");
				await u.see("11 berkas dikembalikan.");
				assert.equal(readFileSync(join(u.bench.project, "bersama.js"), "utf8"), ten.map((n) => `baris ${n}\n`).join(""));
			},
			(b) => b.put("bersama.js", ten.map((n) => `baris ${n}\n`).join("")),
		);
	});

	test("menulis ulang berkas yang baru diubah subagent lain ditolak sampai dibaca lagi", () =>
		withTui(
			[
				[/^dua/, [{ tools: [agent("Cepat", "TUGAS-A", "full"), agent("Lambat", "TUGAS-B", "full")] }, { text: "Beres." }]],
				[/^TUGAS-A/, [{ tool: call("write", { path: "a.js", content: "dari A;\n" }) }, { text: "A selesai." }]],
				[/^TUGAS-B/, [
					{ tool: call("read", { path: "a.js" }) },
					{ tool: call("write", { path: "a.js", content: "dari B;\n" }), delayMs: 2_000 },
					(r) => (/"Cepat" changed this file/.test(r.at(-1)!) ? { tool: call("read", { path: "a.js" }) } : { text: "Tertimpa." }),
					{ tool: call("write", { path: "a.js", content: "dari A;\ndari B;\n" }) },
					{ text: "B selesai." },
				]],
			],
			{},
			async (u) => {
				await u.say("dua");
				await u.see(/Beres\.[\s\S]*✓ Selesai/, 30_000);
				assert.equal(readFileSync(join(u.bench.project, "a.js"), "utf8"), "dari A;\ndari B;\n");
			},
			(b) => b.put("a.js", "1;\n"),
		));

	test("/agents: minta laporan sekarang, lalu hentikan paksa", () =>
		withTui(
			[
				[/^cari/, [{ tools: [agent("Lama", "TUGAS-1"), agent("Macet", "TUGAS-2")] }, { text: "Beres." }]],
				[/^TUGAS-1/, [{ tool: call("find", {}), delayMs: 3_000 }, { tool: call("find", { pattern: "a" }) }]],
				[/^The user asked you to stop here/, [{ text: "Ini yang sudah ditemukan." }]],
				[/^TUGAS-2/, [{ text: "x", delayMs: 20_000 }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see("Subagent · Macet");
				u.type("/agents");
				u.key("enter");
				await u.see(/╭─ Subagent dan pekerjaan latar/);
				u.raw("1");
				await u.see(/╭─ Lama[\s\S]*Berhenti dan tulis laporan/);
				u.raw("1");
				// Layarnya tetap terbuka sampai laporannya ada.
				assert.match(await u.see(/╭─ Lama[\s\S]*laporan sebagian/), /Laporan\s+│\n│ Ini yang sudah ditemukan\.[\s\S]*1 {2}Lanjutkan[\s\S]*2 {2}Tugas susulan[\s\S]*3 {2}Kembali/);
				u.raw("3");
				await u.see(/╭─ Subagent dan pekerjaan latar[\s\S]*1 {2}Macet[\s\S]*2 {2}Lama/);
				u.raw("1");
				await u.see(/╭─ Macet[\s\S]*2 {2}Hentikan sekarang/);
				u.raw("2");
				await u.see(/╭─ Macet[\s\S]*dihentikan/);
				u.key("esc");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				const [a, b] = conversation(u.bench.mock.calls.at(-1)!.body).results;
				assert.match(a!, /The user asked you to stop here[\s\S]*Ini yang sudah ditemukan\./);
				assert.match(b!, /no report/);
			},
		));

	test("batas chat bertahan dengan sepuluh subagent bersamaan", async () => {
		const script: Script[] = [[/^cari/, [{ tools: Array.from({ length: 10 }, (_, n) => agent(`T${n}`, `TUGAS ${n}`)) }, { text: "Beres." }]], [/^TUGAS/, Array.from({ length: 40 }, (_, i) => ({ tool: call("find", { pattern: `f${i}` }) }))]];
		const b = await Bench.start({ reply: scripted(script) });
		try {
			const r = await b.run(["-p", "cari", "--json", "--max-credits", "0.3"], { GRIPHUB_TEST_PACE: "0.02" });
			const end = JSON.parse(r.stdout.trim().split("\n").at(-1)!);
			assert.equal(r.code, 5, r.stdout.slice(-1_000));
			assert.ok(b.mock.spent <= 0.3 + 1e-9, String(b.mock.spent));
			assert.ok(end.agent_credits > 0);
		} finally {
			await b.stop();
		}
	});

	test("giliran yang jauh lebih mahal dari biasanya ditanyakan sekali", () => {
		let n = 0;
		return withTui({ reply: (c: MockCall) => (/mahal/.test(conversation(c.body).user) ? (n++ < 6 ? { tool: call("find", { pattern: `f${n}` }), usage: { input: 900_000, output: 10 } } : { text: "Beres." }) : { text: "Ya." }) } as any, { model: "gpt-6.1-terra" }, async (u) => {
			for (const x of ["satu", "dua", "tiga"]) {
				await u.say(x);
				await u.see(new RegExp(`${x}[\\s\\S]*✓ Selesai`));
			}
			await u.say("mahal");
			await u.answer("Giliran ini lebih mahal dari biasanya", "2");
			await u.see("■ Dihentikan");
		});
	});
});
