/** Grafik aktivitas harian: hitungannya dari riwayat chat, tingkat warnanya, `griphub stats`, `/stats`, dan yang dikirim ke HP. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { SERVER_CAN } from "@griphub-code/link/hp";
import { Aktivitas, firstDay, type Hari, levels, perDay, readHistory, shiftDay, summarize, wibDay, weekday } from "../packages/core/src/index.ts";
import { dayLines, isStatsCommand, readStatsArgs, statsLines } from "../packages/cli/src/stats.ts";
import { makeStyle, type StyleOptions } from "../packages/cli/src/ui/style.ts";
import { Bench } from "./fixtures/griphub.ts";
import { Rumah } from "./fixtures/layanan.ts";
import { MOCK_KEY } from "./fixtures/mock-router.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

const root = mkdtempSync(join(tmpdir(), "ghc-aktivitas-"));
after(() => rmSync(root, { recursive: true, force: true }));

/** Jam WIB menjadi waktu mesin. */
const wib = (day: string, clock: string) => Date.parse(`${day}T${clock}+07:00`);

/** Menulis riwayat chat seperti pi dan griphub menulisnya. */
class Chat {
	private n = 0;
	private last: string | null = null;
	readonly lines: string[] = [];
	readonly id: string;
	constructor(id: string, folder = "/kerja/toko", born = wib("2026-01-01", "00:00:00")) {
		this.id = id;
		this.lines.push(JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(born).toISOString(), cwd: folder }));
	}
	private add(at: number, e: Record<string, unknown>): this {
		const id = `${this.id.slice(0, 3)}${String(++this.n).padStart(5, "0")}`;
		this.lines.push(JSON.stringify({ type: e.type, id, parentId: this.last, timestamp: new Date(at).toISOString(), ...e }));
		this.last = id;
		return this;
	}
	user(at: number, text = "halo") {
		return this.add(at, { type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp: at } });
	}
	/** [tools]: agent masih bekerja. */
	answer(at: number, o: { text?: string; tools?: [id: string, name: string, args: Record<string, unknown>][]; cost?: number; model?: string; stop?: string } = {}) {
		const content = [...(o.text === "" ? [] : [{ type: "text", text: o.text ?? "Beres." }]), ...(o.tools ?? []).map(([id, name, args]) => ({ type: "toolCall", id, name, arguments: args }))];
		return this.add(at, { type: "message", message: { role: "assistant", content, provider: "griphub", model: o.model ?? "luna", usage: { cost: { total: o.cost ?? 0 } }, stopReason: o.stop ?? (o.tools ? "toolUse" : "stop"), timestamp: at } });
	}
	result(at: number, id: string, text = "ok", isError = false) {
		return this.add(at, { type: "message", message: { role: "toolResult", toolCallId: id, content: [{ type: "text", text }], isError, timestamp: at } });
	}
	entry(at: number, customType: string, data: Record<string, unknown>) {
		return this.add(at, { type: "custom", customType, data });
	}
	/** Catatan penutup giliran yang dimulai [from]. */
	close(at: number, from: number, o: Record<string, unknown> = {}) {
		return this.entry(at, "griphub.result", { v: 1, at: from, summary: { ms: at - from, models: ["luna"], credits: 1, requests: 1, ...o } });
	}
	/** Satu giliran biasa. */
	turn(at: number, o: Record<string, unknown> = {}) {
		return this.user(at).answer(at + 1_000).close(at + 2_000, at, o);
	}
	get text() {
		return `${this.lines.join("\n")}\n`;
	}
	get history() {
		return readHistory(this.text)!;
	}
}
const counts = (days: Hari[]) => Object.fromEntries(days.map((d) => [d.day, d.turns]));

describe("hitungan dari riwayat", () => {
	test("hari berganti pukul 00.00 WIB, dan yang dihitung saat gilirannya selesai", () => {
		const c = new Chat("aaa").turn(wib("2026-12-25", "23:59:57")).turn(wib("2026-12-25", "23:59:58")).turn(wib("2026-12-26", "00:00:00")).turn(wib("2026-12-26", "06:59:00")).turn(wib("2026-12-26", "07:01:00"));
		// Selesai 23.59.59 masuk tanggal 25; yang mulai 23.59.58 selesai tepat 00.00.00.
		assert.deepEqual(counts(perDay([c.history])), { "2026-12-25": 1, "2026-12-26": 4 });
	});

	test("giliran yang gagal sebelum menjawab tidak dihitung; yang gagal atau dihentikan setelah menjawab tetap dihitung", () => {
		const t = (m: number) => wib("2026-12-20", "10:00:00") + m * 60_000;
		const c = new Chat("bbb")
			// Router menolak: tidak ada catatan penutup, pesannya dikembalikan.
			.user(t(0)).answer(t(1), { text: "", stop: "error" })
			// Gagal tanpa jawaban, tetapi catatannya ada.
			.user(t(2)).answer(t(3), { text: "", stop: "error" }).close(t(4), t(2), { requests: 0, credits: 0 });
		assert.deepEqual(perDay([c.history]), []);
		c.user(t(5)).answer(t(6), { text: "Sebagian", stop: "error" }).close(t(7), t(5));
		c.user(t(8)).answer(t(9), { text: "Sampai sini", stop: "aborted" }).close(t(10), t(8), { aborted: true });
		assert.equal(perDay([c.history])[0]!.turns, 2);
	});

	test("pesan susulan, tes otomatis, dan biaya yang ditulis ulang tidak menambah giliran", () => {
		const t = (s: number) => wib("2026-12-20", "10:00:00") + s * 1_000;
		const c = new Chat("ccc")
			.user(t(0)).answer(t(1), { tools: [["x", "bash", { command: "ls" }]] }).result(t(2), "x")
			.user(t(3), "arahkan ke sini").answer(t(4))
			// Tes gagal: agent disuruh memperbaiki di giliran yang sama.
			.entry(t(5), "griphub.tests", {}).user(t(6), "tes gagal").answer(t(7))
			.close(t(8), t(0), { credits: 2, ms: 8_000 }).close(t(9), t(0), { credits: 3.5, ms: 8_000 });
		const [d] = perDay([c.history]);
		assert.deepEqual([d!.turns, d!.credits, d!.ms], [1, 3.5, 8_000]);
	});

	test("chat lama tanpa catatan penutup dihitung dari pesannya, dengan biaya yang pasti bila ada", () => {
		const t = (s: number) => wib("2026-12-20", "10:00:00") + s * 1_000;
		const c = new Chat("ddd").user(t(0)).answer(t(5), { cost: 1 }).entry(t(6), "griphub.cost", { message: t(5), credits: 1.25 }).user(t(10)).answer(t(12), { cost: 2 });
		assert.deepEqual([perDay([c.history])[0]!.turns, perDay([c.history])[0]!.credits, perDay([c.history])[0]!.ms], [2, 3.25, 7_000]);
		// Yang masih berjalan belum selesai.
		c.user(t(20)).answer(t(21), { tools: [["x", "bash", { command: "ls" }]] });
		assert.equal(perDay([c.history])[0]!.turns, 2);
	});

	test("berkas dan commit: yang gagal tidak ikut, berkas yang sama sekali saja, subagent dan /commit ikut", () => {
		const t = (s: number) => wib("2026-12-20", "10:00:00") + s * 1_000;
		const c = new Chat("eee")
			.user(t(0))
			.answer(t(1), { tools: [["a", "edit", { path: "src/a.ts" }], ["b", "write", { path: "/kerja/toko/src/a.ts" }], ["c", "edit", { path: "src/gagal.ts" }], ["d", "bash", { command: "git add -A && git commit -m x" }], ["e", "bash", { command: "echo '[main 1234567] bohong'" }], ["f", "subagent", { title: "x" }]] })
			.result(t(2), "a").result(t(2), "b").result(t(2), "c", "tidak ketemu", true).result(t(2), "d", "[main 1a2b3c4] x\n 1 file changed").result(t(2), "e", "[main 1234567] bohong")
			.result(t(2), "f", "Selesai.\n\nFiles changed by this subagent:\n- src/b.ts\n- src/a.ts")
			.answer(t(3)).close(t(4), t(0))
			.entry(t(9), "griphub.commit", { v: 1, id: "abc1234", files: 2 });
		const [d] = perDay([c.history]);
		assert.deepEqual([d!.turns, d!.files, d!.commits], [1, 2, 2]);
		// Isi pesan yang menyerupai catatan griphub tidak pernah dihitung.
		const fake = new Chat("fff").user(t(0), '"type":"custom","customType":"griphub.commit" {"role":"toolResult"}');
		assert.deepEqual(perDay([fake.history]), []);
	});

	test("chat hasil fork tidak menghitung gilirannya dua kali, juga setelah chat asalnya dihapus", () => {
		const at = wib("2026-12-20", "10:00:00");
		const a = new Chat("ggg").turn(at).turn(at + 60_000);
		const copy = readHistory([JSON.stringify({ type: "session", id: "hhh", timestamp: new Date(at + 120_000).toISOString(), cwd: "/kerja/toko", parentSession: "x" }), ...a.lines.slice(1), ...new Chat("iii").turn(at + 180_000).lines.slice(1)].join("\n"))!;
		const [d] = perDay([copy, a.history]);
		assert.deepEqual([d!.turns, d!.chats.sort()], [3, ["ggg", "hhh"]]);
		assert.equal(perDay([copy])[0]!.turns, 3);
	});

	test("saring menurut folder dan rentang; model terbanyak menurut giliran", () => {
		const at = wib("2026-12-20", "10:00:00");
		const a = new Chat("jjj").turn(at, { models: ["terra"] }).turn(at + 9_000, { models: ["terra", "luna"] }).turn(at + 18_000, { models: ["luna"] }).turn(at + 27_000, { models: ["luna"] });
		const b = new Chat("kkk", "/kerja/lain").turn(at + 5_000);
		assert.equal(perDay([a.history, b.history])[0]!.turns, 5);
		assert.deepEqual([perDay([a.history, b.history], { folder: "/kerja/toko" })[0]!.turns, perDay([a.history])[0]!.model], [4, "luna"]);
		assert.deepEqual(perDay([a.history], { from: "2026-12-21" }), []);
		assert.deepEqual(perDay([a.history], { to: "2026-12-19" }), []);
	});
});

describe("tingkat dan ringkasan", () => {
	test("kuartil: hari yang semuanya sama menjadi sedang, bukan hijau tua semua", () => {
		assert.deepEqual(levels([5, 5, 5, 0, 5]), [2, 2, 2, 0, 2]);
		assert.deepEqual(levels([1]), [2]);
		assert.deepEqual(levels([]), []);
		assert.deepEqual(levels([0, 0]), [0, 0]);
	});

	test("pengguna ringan dan berat sama-sama melihat empat tingkat, dan urutannya tidak pernah terbalik", () => {
		for (const by of [1, 100]) assert.deepEqual(levels([1, 2, 3, 4, 5, 6, 7, 8].map((n) => n * by)), [1, 1, 2, 2, 3, 3, 4, 4]);
		assert.deepEqual(levels([1, 5, 5, 5, 5]), [1, 3, 3, 3, 3]);
		const v = Array.from({ length: 200 }, (_, i) => (i * 37) % 23);
		const l = levels(v);
		for (let i = 0; i < v.length; i++) for (let j = 0; j < v.length; j++) if (v[i]! > v[j]!) assert.ok(l[i]! >= l[j]!);
	});

	test("minggu ini dibandingkan dengan hari yang sama banyaknya di minggu lalu", () => {
		const d = (day: string, turns: number): Hari => ({ day, turns, chats: [], files: 0, commits: 0, credits: 0, ms: 0, model: null });
		// Rabu 23 Desember 2026; Kamis minggu lalu tidak ikut dibandingkan.
		const days = [d("2026-12-14", 3), d("2026-12-16", 4), d("2026-12-17", 50), d("2026-12-21", 5), d("2026-12-23", 6)];
		assert.deepEqual(summarize(days, "turns", "2026-12-23"), { total: 68, week: 11, before: 7, top: { day: "2026-12-17", value: 50 } });
		assert.deepEqual([weekday("2026-12-21"), weekday("2026-12-27"), firstDay("2026-12-27"), firstDay("2026-12-28", 1)], [0, 6, "2025-12-22", "2026-12-28"]);
		assert.equal(summarize([], "turns", "2026-12-23").top, null);
	});
});

describe("simpanan cache/aktivitas.json", () => {
	test("hanya chat yang berubah yang dibaca lagi; yang rusak atau dihapus dibereskan sendiri", async () => {
		const [sessions, store] = [join(root, "sesi"), join(root, "cache", "aktivitas.json")];
		const at = wib("2026-12-20", "10:00:00");
		const write = (c: Chat) => {
			const f = join(sessions, "--kerja-toko--", `${c.id}.jsonl`);
			mkdirSync(dirname(f), { recursive: true });
			writeFileSync(f, c.text);
			return f;
		};
		const [a, b] = [new Chat("lll").turn(at), new Chat("mmm").turn(at)];
		const [fa, fb] = [write(a), write(b)];
		writeFileSync(join(sessions, "--kerja-toko--", "bukan.jsonl"), "bukan json\n");
		const open = () => new Aktivitas({ sessions, store });
		const first = open();
		await first.refresh();
		assert.equal(first.days()[0]!.turns, 2);
		assert.ok(!readFileSync(store, "utf8").includes("halo"), "isi chat tidak ikut disimpan");
		assert.equal(statSync(store).mode & 0o077, 0);

		// Isinya diganti dengan ukuran dan waktu yang sama: bila tetap terbaca lama, berarti memang dari simpanan.
		const st = statSync(fa);
		writeFileSync(fa, " ".repeat(st.size));
		utimesSync(fa, st.atime, st.mtime);
		const same = statSync(fa).mtimeMs === st.mtimeMs;
		const second = open();
		await second.refresh();
		if (same) assert.equal(second.days()[0]!.turns, 2);
		write(a.turn(at + 60_000));
		await second.refresh();
		assert.equal(second.days()[0]!.turns, 3);
		rmSync(fb);
		await second.refresh();
		assert.equal(second.days()[0]!.turns, 2);
		assert.deepEqual(second.folders(), ["/kerja/toko"]);

		writeFileSync(store, '{"version":1,"data":{"x":{"c":');
		const third = open();
		await third.refresh();
		assert.equal(third.days()[0]!.turns, 2);
	});
});

describe("grafik di terminal", () => {
	const TODAY = "2026-12-24";
	const days: Hari[] = Array.from({ length: 371 }, (_, i) => ({ day: shiftDay(TODAY, -i), turns: i % 5, chats: ["a"], files: 1, commits: 0, credits: i % 7, ms: 60_000, model: "luna" })).filter((d) => d.turns && d.day >= firstDay(TODAY)).reverse();
	const style = (o: Partial<StyleOptions> = {}) => makeStyle({ depth: 24, appearance: "dark", unicode: true, animate: false, ...o });
	const draw = (width: number, o: Partial<StyleOptions> = {}, d = days) => statsLines({ days: d, today: TODAY, by: "turns", width, s: style(o), lang: "id" });

	for (const [width, weeks] of [[40, 17], [80, 37], [160, 53]] as const) {
		test(`lebar ${width}: ${weeks} minggu, selalu berakhir di hari ini, dan tidak pernah lewat tepi`, () => {
			const lines = draw(width);
			assert.ok(lines.every((l) => visibleWidth(l) <= width), lines.map(visibleWidth).join());
			const rows = lines.map((l) => stripVTControlCharacters(l));
			const at = rows.findIndex((l) => l.startsWith("Sen"));
			const grid = rows.slice(at, at + 7);
			assert.deepEqual(grid.map((l) => l.slice(0, 5).trim()), ["Sen", "", "Rab", "", "Jum", "", ""]);
			assert.equal(grid[0]!.slice(5).split(" ").length, weeks);
			// Kamis: hari ini. Jumat sampai Minggu belum lewat, jadi tidak digambar.
			assert.ok(grid[3]!.endsWith("▣"));
			assert.equal(grid[4]!.slice(5).split(" ").length, weeks - 1);
			assert.match(rows.join("\n"), /Des/);
			assert.match(rows.at(-1)!, /./);
			assert.match(rows.join(" "), /minggu ini .*paling sibuk/);
		});
	}

	test("setiap mode warna membedakan kelima tingkat, dengan warna atau dengan karakternya", () => {
		const legend = (o: Partial<StyleOptions>) => draw(80, o).find((l) => l.includes("sedikit"))!;
		const cells = (o: Partial<StyleOptions>) => legend(o).split("sedikit")[1]!.split("banyak")[0]!;
		for (const depth of [24, 256] as const) for (const appearance of ["dark", "light"] as const) assert.equal(new Set(cells({ depth, appearance }).match(/\x1b\[38;[\d;]+m[·■]/g)).size, 5, `${depth} ${appearance}`);
		for (const depth of [16, 0] as const) assert.equal(stripVTControlCharacters(cells({ depth })).replace(/\s/g, ""), "·░▒▓█");
		for (const depth of [24, 0] as const) {
			assert.equal(stripVTControlCharacters(cells({ depth, unicode: false })).replace(/\s/g, ""), ".-+*#");
			assert.ok(draw(80, { depth, unicode: false }).every((l) => /^[\x20-\x7e]*$/.test(stripVTControlCharacters(l))), "hanya ASCII");
		}
		// Bukan terminal: tanpa kode warna sama sekali.
		assert.ok(draw(80, { depth: 0, bare: true }).every((l) => !l.includes("\x1b")));
	});

	test("naik diberi panah hijau, turun redup, dan yang kosong tetap bergambar dengan satu kalimat", () => {
		const d = (day: string, turns: number): Hari => ({ day, turns, chats: [], files: 0, commits: 0, credits: 0, ms: 0, model: null });
		const last = (a: number, b: number) => draw(80, {}, [d("2026-12-15", a), d("2026-12-22", b)]).at(-1)!;
		assert.ok(last(1, 4).includes(style().ok("↑3")));
		assert.ok(last(4, 1).includes(style().dim(" ↓3")));
		assert.ok(!/[↑↓]/.test(last(2, 2)));
		const empty = draw(80, {}, []).map((l) => stripVTControlCharacters(l));
		assert.equal(empty.at(-1), "Kotak terisi setiap hari kamu bekerja dengan agent.");
		assert.ok(empty.some((l) => l.startsWith("Sen  · · ·")));
	});

	test("rincian satu hari; kredit tidak disebut di endpoint khusus", () => {
		const h: Hari = { day: "2026-12-26", turns: 14, chats: ["a", "b", "c"], files: 9, commits: 2, credits: 25.8, ms: 4_320_000, model: "deepseek-v4.1" };
		const show = (custom: boolean, lang: "id" | "en" = "id") => dayLines(h.day, h, { s: style(), lang, width: 80, custom }).map((l) => stripVTControlCharacters(l));
		assert.deepEqual(show(false), ["Sabtu, 26 Desember 2026", "14 giliran · 3 chat · 9 berkas diubah · 2 commit", "25,8 kredit · 1 j 12 mnt agent bekerja", "Paling sering: deepseek-v4.1"]);
		assert.equal(show(true)[2], "1 j 12 mnt agent bekerja");
		assert.equal(show(false, "en")[1], "14 turns · 3 chats · 9 files changed · 2 commits");
		assert.equal(dayLines("2026-12-25", undefined, { s: style(), lang: "id", width: 80, custom: false }).length, 2);
	});

	test("kata setelah stats: pilihan dikenali, kalimat biasa tetap menjadi pesan", () => {
		assert.deepEqual(["stats", "stats --json", "stats --by hasil", "stats --project . --day 2026-12-26"].map((x) => isStatsCommand(x.split(" "))), [true, true, true, true]);
		assert.ok(!isStatsCommand(["stats", "halaman", "ini"]));
		assert.deepEqual(readStatsArgs("hasil .", "/x"), { by: "output", folder: "/x" });
		assert.deepEqual(readStatsArgs("", "/x"), { by: "turns" });
		assert.equal(readStatsArgs("streak", "/x"), "streak");
	});
});

describe("dari ujung ke ujung", { concurrency: 3 }, () => {
	const run = async (custom: boolean) => {
		const b = await Bench.start({ reply: scripted([[/tulis/, [{ tool: call("write", { path: "a.txt", content: "isi" }) }, { text: "Sudah." }]]]) });
		const env = custom ? { GRIPHUB_BASE_URL: `${b.mock.origin}/v1`, GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY } : {};
		return { b, env };
	};

	for (const custom of [false, true]) {
		test(custom ? "endpoint khusus: giliran terhitung, kredit tidak ditawarkan" : "griphub stats menghitung chat sungguhan", async (t) => {
			const { b, env } = await run(custom);
			t.after(() => b.stop());
			const chat = await b.run(["-p", "tulis berkasnya", "--allow", "write", "--trust"], { ...env, GRIPHUB_TEST_PACE: "0.02" });
			assert.equal(chat.code, 0, chat.stderr);
			const json = await b.run(["stats", "--json"], env);
			assert.equal(json.code, 0, json.stderr);
			const rows = json.stdout.trim().split("\n").map((l) => JSON.parse(l));
			assert.ok(rows.length >= 365 && rows.length <= 371);
			// Tesnya bisa berjalan tepat saat hari berganti.
			const busy = rows.filter((r) => r.turns);
			assert.equal(busy.length, 1);
			assert.deepEqual([busy[0].turns, busy[0].chats, busy[0].files, typeof busy[0].model], [1, 1, 1, "string"]);
			assert.equal("credits" in busy[0], !custom);
			const kredit = await b.run(["stats", "--by", "kredit"], env);
			assert.equal(kredit.code, custom ? 2 : 0);
			assert.match(custom ? kredit.stderr : kredit.stdout, custom ? /endpoint khusus|custom endpoint/ : /kredit|credits/);
			const day = await b.run(["stats", "--day", busy[0].day, "--lang", "id"], env);
			assert.match(day.stdout, /1 giliran/);
			assert.equal(/kredit/.test(day.stdout), !custom);
			assert.match((await b.run(["stats", "--project", ".", "--lang", "id"], env)).stdout, /proyek[\s\S]*1 giliran/);
			assert.match((await b.run(["stats", "--project", "/", "--lang", "id"], env)).stdout, /0 giliran/);
			for (const bad of [["--by", "streak"], ["--day", "2026-02-30"], ["--day"], ["--project", "/tidak/ada"], ["--aneh"]]) assert.equal((await b.run(["stats", ...bad], env)).code, 2, bad.join(" "));
			assert.equal((await b.run(["stats", "--help"], env)).code, 0);
		});
	}

	test("/stats membuka panelnya, dan /commit ikut terhitung", () =>
		withTui([[/^What the user asked for|^Recent commit/, [{ text: "Tambah a.txt" }]], [/tulis/, [{ tool: call("write", { path: "a.txt", content: "isi\n" }) }, { text: "Sudah." }]]], { rows: 45 }, async (u) => {
			await u.say("tulis berkasnya");
			await u.see("✓ Selesai");
			await u.say("/stats");
			await u.see(/Aktivitas · semua proyek[\s\S]*1 giliran dalam setahun[\s\S]*Sen[\s\S]*sedikit[\s\S]*banyak/);
			await u.say("/stats streak");
			await u.see(/Ukuran "streak" tidak dikenal/);
			await u.say("/commit");
			await u.see("Berkas untuk commit");
			u.key("enter");
			await u.answer("Commit 1 berkas ke main", "1");
			await u.see(/Commit [0-9a-f]{7}: Tambah a\.txt/);
			await u.say("/stats hasil");
			await u.see(/2 hasil dalam setahun/);
		}, (b) => {
			const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=Uji", "-c", "user.email=uji@contoh.id", ...a], { cwd: b.project });
			git("init", "-q", "-b", "main");
			git("config", "user.name", "Uji");
			git("config", "user.email", "uji@contoh.id");
			git("commit", "-q", "--allow-empty", "-m", "Awal");
		}));

	test("HP mendapat grafik, tingkatnya, dan chat di satu hari; di endpoint khusus tanpa kredit", async (t) => {
		for (const setting of [{}, { baseUrl: "http://127.0.0.1:9" }]) {
			const custom = "baseUrl" in setting;
			const r = await Rumah.start((c) => ({ text: `Jawaban untuk ${conversation(c.body).user.slice(0, 80)}` }));
			t.after(() => r.stop());
			const a = await r.phone();
			assert.ok(SERVER_CAN.includes("activity") && a.welcome!.can.includes("activity"));
			assert.deepEqual((await a.request({ t: "activity" })).days, []);
			const c = await r.chat(a, { ref: "s1", text: "hai" });
			await r.quiet(a, c);
			if (custom) {
				await r.down();
				r.b.setting({ model: "gpt-5.6-luna", ...setting });
				await r.up();
			}
			const k = custom ? await r.phone() : a;
			const x = await k.request({ t: "activity" });
			assert.deepEqual(x.by, custom ? ["turns", "output"] : ["turns", "output", "credits"]);
			assert.equal(x.days.length, 1);
			assert.deepEqual([x.days[0].turns, x.days[0].chats, x.days[0].l.slice(0, 2)], [1, 1, [2, 0]]);
			assert.equal("credits" in x.days[0], !custom);
			assert.equal(x.sum.turns.total, 1);
			assert.ok([wibDay(Date.now()), wibDay(Date.now() - 60_000)].includes(x.today));
			assert.deepEqual(x.folders, [r.b.project]);
			assert.deepEqual((await k.request({ t: "activity", folder: "/lain" })).days, []);
			const day = await k.request({ t: "activity.day", day: x.days[0].d });
			assert.deepEqual(day.rows.map((y: any) => y.chat), [c.chat]);
			assert.deepEqual((await k.request({ t: "activity.day", day: "2020-01-01" })).rows, []);
		}
	});
});
