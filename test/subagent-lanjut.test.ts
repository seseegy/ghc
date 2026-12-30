/** Subagent yang bertahan: dilanjutkan, disela, bekerja di latar, dan terputus lalu diteruskan. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { type Bench } from "./fixtures/griphub.ts";
import { conversation } from "./fixtures/scenario.ts";
import { bash, call, type Tui, withTui } from "./fixtures/tui.ts";

const agent = (title: string, task: string, more: Record<string, unknown> = {}) => call("subagent", { title, task, ...more });
const subCalls = (b: Bench) => b.mock.calls.filter((c) => /You are a subagent/.test(conversation(c.body).system));
const mainCalls = (b: Bench) => b.mock.calls.filter((c) => !/You are a subagent/.test(conversation(c.body).system) && (c.body.tools ?? []).length);
const files = (b: Bench): string[] => {
	const dir = join(b.data, "agent", "subagents");
	return existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".jsonl")).sort() : [];
};
/** Riwayat chat satu-satunya di proyek ini. */
const chat = (b: Bench): any[] => {
	const dir = join(b.data, "agent", "sessions");
	const [file] = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".jsonl"));
	return readFileSync(join(dir, file!), "utf8").trim().split("\n").map((l) => JSON.parse(l));
};
const rounds = (b: Bench) => chat(b).filter((e) => e.customType === "griphub.agent").map((e) => e.data);
const until = async (what: () => boolean, ms = 15_000) => {
	for (const end = Date.now() + ms; !what(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() > end) throw new Error(`tidak terjadi: ${what}`);
};
const openAgents = async (u: Tui, want: RegExp) => {
	u.type("/agents");
	u.key("enter");
	return u.see(want);
};

describe("subagent yang bertahan", { concurrency: 3 }, () => {
	test("tugas susulan memakai percakapan yang sama, dan nomornya disebut ke agent utama", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Cari login", "TUGAS-1: cari kode login") }, { text: "Ketemu di a.js." }]],
				[/^TUGAS-1/, [{ tool: call("read", { path: "a.js" }) }, { text: "Login ada di a.js:1." }]],
				[/^susul/, [{ tool: agent("Siapa pemanggilnya", "TUGAS-2: siapa pemanggilnya", { id: 1 }) }, { text: "Pemanggilnya b.js." }]],
				[/^TUGAS-2/, [{ text: "Dipanggil dari b.js:3." }]],
				[/^salah/, [{ tool: agent("Tidak ada", "x", { id: 7 }) }, (r) => ({ text: /no subagent with id 7\. Known: 1: Cari login/.test(r[0]!) ? "Nomornya salah." : "?" })]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see(/Ketemu di a\.js\.[\s\S]*✓ Selesai/);
				assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /Login ada di a\.js:1\.\s+\[subagent 1\]$/);
				assert.equal(files(u.bench).length, 1);
				assert.equal(statSync(join(u.bench.data, "agent", "subagents", files(u.bench)[0]!)).mode & 0o077, 0);
				await u.say("susul");
				await u.see(/Pemanggilnya b\.js\.[\s\S]*✓ Selesai/);
				const last = subCalls(u.bench).at(-1)!;
				// Yang sudah dibacanya di putaran pertama masih ada, jadi tidak dibaca ulang.
				assert.match(JSON.stringify(last.body), /TUGAS-1[\s\S]*const login = 1[\s\S]*Login ada di a\.js:1[\s\S]*TUGAS-2/);
				assert.equal(last.model, subCalls(u.bench)[0]!.model);
				assert.equal(files(u.bench).length, 1);
				assert.deepEqual(rounds(u.bench).map((d) => [d.no, d.round, d.state]), [[1, 1, undefined], [1, undefined, "done"], [1, 2, undefined], [1, undefined, "done"]]);
				await u.say("salah");
				await u.see("Nomornya salah.");
				// Di daftar tetap satu subagent, dengan kedua putarannya.
				const list = await openAgents(u, /╭─ Subagent dan pekerjaan latar/);
				assert.equal(list.slice(list.indexOf("╭─ Subagent")).match(/Cari login/g)?.length, 1);
				u.raw("1");
				const one = await u.see(/╭─ Cari login/);
				assert.match(one, /Dipanggil dari b\.js:3\./);
				u.key("pageDown");
				await u.see(/Laporan sebelumnya[\s\S]*Login ada di a\.js:1\.[\s\S]*Tugas susulan[\s\S]*TUGAS-2/);
			},
			(b) => b.put("a.js", "const login = 1;\n"),
		));

	test("disela dari /agents: pesannya dibaca sebelum langkah berikutnya", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Lama", "TUGAS") }, { text: "Beres." }]],
				[/^TUGAS/, [{ tool: call("find", {}), delayMs: 2_000 }, { text: "Laporan biasa." }]],
				[/^abaikan folder lama/, [{ text: "Laporan tanpa folder lama." }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see("Subagent · Lama");
				await openAgents(u, /╭─ Lama|╭─ Subagent dan pekerjaan latar/);
				u.raw("1");
				await u.see(/╭─ Lama[\s\S]*3 {2}Kirim pesan/);
				u.raw("3");
				await u.see("Dibaca subagent sebelum langkah berikutnya");
				u.paste("abaikan folder lama");
				u.key("enter");
				await u.see(/Pesanmu · belum dibaca[\s\S]*abaikan folder lama/);
				await u.see(/╭─ Lama[\s\S]*Laporan tanpa folder lama\./);
				u.key("esc");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				assert.match(conversation(mainCalls(u.bench).at(-1)!.body).results[0]!, /Laporan tanpa folder lama\./);
			},
		));

	test("di latar: agent utama jalan terus, dan laporan yang berdekatan datang dalam satu giliran", () =>
		withTui(
			[
				[/^kerjakan/, [{ tools: [agent("Cari A", "TUGAS-A", { background: true }), agent("Cari B", "TUGAS-B", { background: true })] }, (r) => ({ text: r.every((x) => /works in the background/.test(x)) ? "Sambil menunggu, ini dulu." : "?" })]],
				[/^TUGAS-A/, [{ text: "Hasil A.", delayMs: 1_200 }]],
				[/^TUGAS-B/, [{ text: "**Hasil B** panjang.", delayMs: 1_800 }]],
				[/2 background subagents are finished/, [{ text: "Keduanya sudah masuk." }]],
			],
			{},
			async (u) => {
				await u.say("kerjakan");
				await u.see(/Sambil menunggu, ini dulu\.[\s\S]*✓ Selesai/);
				assert.equal(mainCalls(u.bench).length, 2);
				const now = await u.see(/✓ 2 subagent melapor[\s\S]*Keduanya sudah masuk\.[\s\S]*✓ Selesai/);
				assert.match(now, /✓ Cari A\s+Hasil A\.[\s\S]*✓ Cari B\s+Hasil B panjang\./);
				assert.equal(mainCalls(u.bench).length, 3);
				const news = conversation(mainCalls(u.bench).at(-1)!.body).user;
				assert.match(news, /<subagent-report id="1" title="Cari A">\nHasil A\.[\s\S]*<subagent-report id="2" title="Cari B">/);
				// Setelah dibuka lagi, laporannya masih tampil dan biayanya tercatat.
				await until(() => chat(u.bench).some((e) => e.customType === "griphub.cost" && e.data.purpose === "agent"));
				u.key("ctrlC", "ctrlC");
				await u.exited;
				const again = u.again({ open: "last" });
				try {
					await again.see(/✓ 2 subagent melapor/);
				} finally {
					await again.stopKeeping();
				}
			},
		));

	test("di latar tidak bertanya: yang butuh izin dilewati, dan akses penuh tetap ditunggu", () =>
		withTui(
			[
				[/^kerjakan/, [{ tool: agent("Intip", "TUGAS-A", { background: true }) }, { text: "Menunggu." }]],
				[/^TUGAS-A/, [{ tool: call("web_fetch", { url: "https://contoh-situs-lain.com/x" }) }, (r) => ({ text: /background subagent has nobody to ask/.test(r[0]!) ? "Situsnya dilewati." : `? ${r[0]}` })]],
				[/background subagent is finished/, [{ text: "Laporan diterima." }]],
				[/^ubah/, [{ tool: agent("Ubah", "TUGAS-B", { background: true, profile: "full" }) }, (r) => ({ text: /ran in the foreground/.test(r[0]!) ? "Ditunggu." : "?" })]],
				[/^TUGAS-B/, [{ text: "Tidak ada yang diubah." }]],
			],
			{},
			async (u) => {
				await u.say("kerjakan");
				const now = await u.see(/Laporan diterima\./);
				assert.match(now, /✓ Subagent melapor · Intip/);
				assert.match(now, /Situsnya dilewati\./);
				await u.see(/Laporan diterima\.[\s\S]*✓ Selesai/);
				await u.say("ubah");
				await u.see("Ditunggu.");
			},
		));

	test("terputus saat griphub mati: ditandai, tidak diulang sendiri, dan bisa dilanjutkan", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Panjang", "TUGAS", { background: true }) }, { text: "Jalan di latar." }]],
				[/^TUGAS/, [{ tool: call("read", { path: "a.js" }) }, { text: "x", delayMs: 30_000 }]],
				[/^You were interrupted/, [{ text: "Selesai setelah dilanjutkan." }]],
				[/^halo/, [{ text: "Hai." }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see(/Jalan di latar\.[\s\S]*✓ Selesai/);
				await until(() => subCalls(u.bench).length === 2);
				await u.stopKeeping();
				const again = u.again({ open: "last" });
				try {
					await again.see("Jalan di latar.");
					const n = subCalls(u.bench).length;
					await again.say("halo");
					await again.see("Hai.");
					assert.equal(subCalls(u.bench).length, n);
					assert.match(JSON.stringify(mainCalls(u.bench).at(-1)!.body), /These subagents were interrupted[\s\S]*- 1: Panjang/);
					assert.match(await openAgents(again, /╭─ Subagent dan pekerjaan latar/), /Panjang\s+terputus/);
					again.raw("1");
					// Langkah yang sempat dikerjakannya terbaca dari percakapannya sendiri.
					await again.see(/╭─ Panjang[\s\S]*a\.js[\s\S]*1 {2}Lanjutkan/);
					again.raw("1");
					await again.see(/╭─ Panjang[\s\S]*Selesai setelah dilanjutkan\./);
					assert.match(JSON.stringify(subCalls(u.bench).at(-1)!.body), /TUGAS[\s\S]*const isi = 1[\s\S]*You were interrupted/);
					again.key("esc");
					// Yang diminta pengguna sendiri dicatat tanpa membangunkan agent utama.
					await again.see(/✓ Subagent melapor · Panjang/);
					const m = mainCalls(u.bench).length;
					await new Promise((r) => setTimeout(r, 500));
					assert.equal(mainCalls(u.bench).length, m);
					await again.say("halo lagi");
					await until(() => mainCalls(u.bench).length > m);
					assert.match(JSON.stringify(mainCalls(u.bench).at(-1)!.body), /The user gave a subagent a task directly[\s\S]*Selesai setelah dilanjutkan/);
					assert.equal(JSON.stringify(mainCalls(u.bench).at(-1)!.body).match(/These subagents were interrupted/g)?.length, 1);
				} finally {
					await again.stopKeeping();
				}
			},
			(b) => b.put("a.js", "const isi = 1;\n"),
		));

	test("ditutup dengan rapi: disebut dulu, lalu dicatat terputus beserta langkahnya", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Panjang", "TUGAS", { background: true }) }, { text: "Jalan di latar." }]],
				[/^TUGAS/, [{ tool: call("read", { path: "a.js" }) }, { text: "x", delayMs: 30_000 }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see(/Jalan di latar\.[\s\S]*✓ Selesai/);
				await until(() => subCalls(u.bench).length === 2);
				await u.say("/quit");
				const card = await u.see("1 pekerjaan latar masih berjalan");
				assert.match(card, /Panjang[\s\S]*bisa dilanjutkan lagi dari \/agents/);
				await new Promise((r) => setTimeout(r, 350));
				u.raw("2");
				await u.exited;
				const end = rounds(u.bench).at(-1);
				assert.equal(end.state, "cut");
				assert.equal(end.view.steps[0].name, "read");
			},
			(b) => b.put("a.js", "1;\n"),
		));

	test("akses penuh yang dilanjutkan pengguna: izinnya ditanyakan, dan /undo mencakup perubahannya", () =>
		withTui(
			[
				[/^kerjakan/, [{ tool: agent("Tulis", "TUGAS", { profile: "full" }) }, { text: "Beres." }]],
				[/^TUGAS/, [{ text: "Belum ada yang ditulis." }]],
				[/^tulis b/, [{ tool: call("write", { path: "b.js", content: "2;\n" }) }, { tool: bash("npm install left-pad") }, (r) => ({ text: /denied/.test(r.at(-1)!) ? "b.js ditulis." : "?" })]],
			],
			{},
			async (u) => {
				await u.say("kerjakan");
				await u.see(/Beres\.[\s\S]*✓ Selesai/);
				await openAgents(u, /╭─ Subagent dan pekerjaan latar/);
				u.raw("1");
				await u.see(/╭─ Tulis[\s\S]*1 {2}Tugas susulan/);
				u.raw("1");
				await u.see("Subagent ini masih ingat pekerjaannya");
				u.paste("tulis b");
				u.key("enter");
				await u.answer('Subagent "Tulis" · Jalankan perintah ini?', "3");
				await u.see("Apa yang sebaiknya dilakukan?");
				u.key("enter");
				await until(() => rounds(u.bench).at(-1)?.report === "b.js ditulis.");
				u.key("esc");
				await u.see(/✓ Subagent melapor · Tulis[\s\S]*✓ Selesai/);
				assert.ok(existsSync(join(u.bench.project, "b.js")));
				assert.equal(mainCalls(u.bench).length, 2);
				await u.say("/undo");
				await u.see("Kembali ke sebelum");
				u.raw("2");
				await u.see("1 berkas dikembalikan.");
				assert.ok(!existsSync(join(u.bench.project, "b.js")));
			},
		));

	test("menghapus chat ikut menghapus percakapan subagent-nya", () =>
		withTui(
			[
				[/^cari/, [{ tool: agent("Cari", "TUGAS zebra") }, { text: "Beres." }]],
				[/^TUGAS/, [{ text: "Laporan." }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				await u.see(/✓ Selesai[^~]*kredit/);
				assert.equal(files(u.bench).length, 1);
				await u.say("/baru");
				await u.gone("Beres.");
				await u.say("/resume");
				await u.see("Ctrl+X hapus");
				u.key("ctrlX");
				await u.see("Hapus chat ini?");
				await new Promise((r) => setTimeout(r, 350));
				u.key("down", "enter");
				await until(() => files(u.bench).length === 0);
				assert.equal(readdirSync(join(u.bench.data, "agent", "subagents")).length, 0);
			},
		));
});
