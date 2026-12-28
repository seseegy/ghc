/** Bahan pengingat untuk HP, dan pengingat buatan sendiri: yang benar-benar terjadi, tanpa isi kunci, dan tepat waktunya. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, suite, test } from "node:test";
import { Aktivitas, type CatalogEntry } from "../packages/core/src/index.ts";
import { lastBackup, noteBackup } from "../packages/cli/src/backup/snapshot.ts";
import { KEEP_MS, listReminders, MAX_REMINDERS, readReminder, removeReminder, saveReminder, showWib, wibTime } from "../packages/cli/src/reminders.ts";
import type { Baris } from "../packages/server/src/indeks.ts";
import { type Bahan, cheaper, deaths, lastSession, Pengingat, readChat } from "../packages/server/src/ingat.ts";
import { conversation } from "./fixtures/scenario.ts";
import { Chat, wib } from "./fixtures/riwayat.ts";
import { Rumah } from "./fixtures/layanan.ts";

const root = mkdtempSync(join(tmpdir(), "ghc-ingat-"));
after(() => rmSync(root, { recursive: true, force: true }));
const call = (name: string, args: Record<string, unknown>) => ({ tool: { name, arguments: args } });
const HOUR = 3_600_000;
const GITHUB = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";

let n = 0;
/** Satu server buatan: riwayat chatnya di disk, seperti yang ditinggalkan griphub. */
function tempat(chats: Chat[], o: { titles?: Record<string, string> } = {}) {
	const dir = join(root, `t${++n}`);
	const sessions = join(dir, "agent", "sessions");
	for (const c of chats) {
		const f = join(sessions, "p", `${c.id}.jsonl`);
		mkdirSync(dirname(f), { recursive: true });
		writeFileSync(f, c.text);
	}
	mkdirSync(join(dir, "logs"), { recursive: true });
	const heads = new Map(chats.map((c) => [c.id, JSON.parse(c.lines[0]!).cwd as string]));
	const p = new Pengingat();
	return {
		dir, log: join(dir, "logs", "server.log"), file: (id: string) => join(sessions, "p", `${id}.jsonl`),
		facts: (now: number, b: Partial<Bahan> = {}) => {
			for (const c of chats) utimesSync(join(sessions, "p", `${c.id}.jsonl`), now / 1_000, now / 1_000);
			return p.facts({
				now, root: dir, sessions, log: join(dir, "logs", "server.log"), activity: new Aktivitas({ sessions, store: join(dir, "aktivitas.json") }),
				row: (id) => (heads.has(id) ? ({ id, folder: heads.get(id)!, title: o.titles?.[id] ?? `Chat ${id}` } as Baris) : null),
				models: null, blocked: { daily: false, balance: false }, running: [], ...b,
			});
		},
	};
}

suite("kunci yang ditempel pengguna", () => {
	const at = wib("2026-12-28", "10:00:00");

	test("disebut jenis, chat, dan waktunya; isinya tidak pernah ikut, juga lewat judul chat", async () => {
		const c = new Chat("aaa").user(at, `pakai token ${GITHUB} ini ya`).answer(at + 1_000);
		const d = new Chat("bbb").user(at + 5_000, "tolong rapikan").answer(at + 6_000);
		const t = tempat([c, d], { titles: { aaa: `pakai token ${GITHUB} ini ya` } });
		const f = await t.facts(at + HOUR);
		assert.deepEqual(f.keys.map((k) => ({ ...k, id: "" })), [{ chat: "aaa", folder: "/kerja/toko", id: "", kind: "github", at }]);
		assert.ok(!JSON.stringify(f).includes("ghp_abcdef"), "isi kunci tidak keluar dari server");
		// Judul yang terpotong di tengah kunci tetap memuat awalnya.
		const cut = await tempat([c], { titles: { aaa: `pakai token ${GITHUB.slice(0, 14)}…` } }).facts(at + HOUR);
		assert.equal(cut.keys[0]!.title, undefined);
		assert.ok(!JSON.stringify(cut).includes("ghp_"));
	});

	test("yang ditulis agent, contoh, dan yang sudah lewat seminggu tidak dihitung; salinan hasil fork hanya sekali", async () => {
		const c = new Chat("ccc").user(at, 'isi .env contoh: API_KEY="your-key-here-123"').answer(at + 1_000, { text: `token ${GITHUB}` });
		assert.deepEqual(readChat(c.text)!.keys, []);
		const a = new Chat("ddd").user(at, `kunci: ${GITHUB}`).answer(at + 1_000);
		const fork = new Chat("eee");
		fork.lines.push(...a.lines.slice(1));
		const f = await tempat([fork, a]).facts(at + HOUR);
		assert.deepEqual(f.keys.map((k) => k.chat), ["ddd"]);
		assert.deepEqual((await tempat([a]).facts(at + 9 * 24 * HOUR)).keys, []);
	});
});

suite("belum di-commit", () => {
	const git = (cwd: string, args: string[], when?: string) => execFileSync("git", args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "u", GIT_AUTHOR_EMAIL: "u@x", GIT_COMMITTER_NAME: "u", GIT_COMMITTER_EMAIL: "u@x", ...(when && { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }) } });

	test("hanya berkas yang diubah agent, sejak perubahan pertama sesudah commit terakhir", async () => {
		const p = join(root, "repo");
		mkdirSync(p);
		for (const f of ["a.ts", "b.ts", "milik-pengguna.ts"]) writeFileSync(join(p, f), "1\n");
		git(p, ["init", "-q"]);
		git(p, ["add", "."]);
		git(p, ["commit", "-qm", "awal"], "2026-12-26T12:00:00+07:00");
		const t = (day: string) => wib(day, "15:00:00");
		const edit = (c: Chat, at: number, path: string) => c.user(at).answer(at + 1, { tools: [[`x${at}`, "edit", { path }]] }).result(at + 2, `x${at}`).answer(at + 3).close(at + 4, at);
		const c = new Chat("aaa", p);
		edit(c, t("2026-12-25"), "a.ts");
		edit(c, t("2026-12-27"), "a.ts");
		edit(c, t("2026-12-28"), "b.ts");
		for (const f of ["a.ts", "b.ts", "milik-pengguna.ts"]) writeFileSync(join(p, f), "2\n");
		const s = tempat([c]);
		const now = t("2026-12-28") + HOUR;
		assert.deepEqual((await s.facts(now)).work, [{ chat: "aaa", folder: p, title: "Chat aaa", files: 2, since: t("2026-12-27") + 4 }]);
		git(p, ["commit", "-qam", "simpan"]);
		assert.deepEqual((await s.facts(now)).work, []);
	});

	test("folder tanpa git atau yang sudah dihapus dilewati", async () => {
		const at = wib("2026-12-28", "10:00:00");
		const c = new Chat("aaa", join(root, "tidak-ada")).user(at).answer(at + 1, { tools: [["x", "write", { path: "a" }]] }).result(at + 2, "x").answer(at + 3).close(at + 4, at);
		assert.deepEqual((await tempat([c]).facts(at + HOUR)).work, []);
	});
});

suite("berhenti karena kuota", () => {
	const at = wib("2026-12-28", "21:00:00");
	const stopped = (error: Record<string, unknown>) => new Chat("aaa").user(at).answer(at + 1).close(at + 1_000, at, { error });

	test("batas harian pulih pukul 00.00 WIB berikutnya", async () => {
		const s = tempat([stopped({ kind: "credits_exhausted", code: "limit_daily" })]);
		const [x] = (await s.facts(at + HOUR, { blocked: { daily: true, balance: false } })).stopped;
		assert.deepEqual([showWib(x!.until!), x!.ready], ["2026-12-29 00:00", false]);
		assert.equal((await s.facts(at + 4 * HOUR)).stopped[0]!.ready, true);
	});

	test("saldo habis menunggu saldonya; penyedia yang menyebut waktu reset memakai waktu itu", async () => {
		const [x] = (await tempat([stopped({ kind: "credits_exhausted" })]).facts(at + HOUR, { blocked: { daily: false, balance: true } })).stopped;
		assert.deepEqual([x!.until, x!.ready], [undefined, false]);
		const [y] = (await tempat([stopped({ kind: "rate_limit", waitMs: 2 * HOUR })]).facts(at + HOUR)).stopped;
		assert.deepEqual([y!.until, y!.ready], [at + 1_000 + 2 * HOUR, false]);
	});

	test("batas satu chat, batas jadwal, dan yang sudah dilanjutkan bukan kuota yang pulih", async () => {
		for (const code of ["limit_session", "limit_schedule", "key_limit"]) assert.deepEqual((await tempat([stopped({ kind: "credits_exhausted", code })]).facts(at + HOUR)).stopped, []);
		const on = stopped({ kind: "credits_exhausted", code: "limit_daily" }).turn(at + 5_000);
		assert.deepEqual((await tempat([on]).facts(at + HOUR)).stopped, []);
	});
});

suite("sesi, server, dan backup", () => {
	test("sesi kerja berakhir setelah jeda 15 menit", () => {
		const m = (x: number) => x * 60_000;
		assert.equal(lastSession([]), null);
		assert.deepEqual(lastSession([{ from: m(0), to: m(5) }, { from: m(25), to: m(30) }, { from: m(44), to: m(60) }]), { from: m(25), to: m(60) });
		assert.deepEqual(lastSession([{ from: m(0), to: m(5) }, { from: m(20), to: m(30) }]), { from: m(0), to: m(30) });
		// Giliran panjang yang menaungi giliran chat lain.
		assert.deepEqual(lastSession([{ from: m(0), to: m(60) }, { from: m(50), to: m(55) }]), { from: m(0), to: m(60) });
	});

	test("layanan yang mati sendiri dibedakan dari yang dihentikan atau diperbarui", () => {
		const log = ["2026-12-28T01:00:00.000Z start versi=1 pid=1", "2026-12-28T02:00:00.000Z stop why=updating", "2026-12-28T02:00:01.000Z stopped ", "2026-12-28T02:00:02.000Z start versi=2 pid=2", "2026-12-28T03:00:00.000Z start versi=2 pid=3", "2026-12-28T04:00:00.000Z start versi=2 pid=4", ""].join("\n");
		assert.deepEqual(deaths(log, 0).map((x) => new Date(x).getUTCHours()), [3, 4]);
		assert.deepEqual(deaths(log, Date.parse("2026-12-28T03:30:00Z")).length, 1);
	});

	test("disk, giliran terakhir, sesi, dan cadangan", async () => {
		const at = wib("2026-12-28", "10:00:00");
		const s = tempat([new Chat("aaa", "/kerja/toko", wib("2026-10-01", "08:00:00")).turn(at), new Chat("bbb", "/kerja/ghc", at).turn(at + HOUR / 6)]);
		const f = await s.facts(at + HOUR / 2, { running: [at + HOUR / 4] });
		assert.equal(f.last!.chat, "bbb");
		assert.deepEqual(f.session, { from: at, to: at + HOUR / 2 });
		assert.ok(f.disk!.total > f.disk!.free && f.disk!.free > 0);
		assert.deepEqual(f.backup, { last: null, first: wib("2026-10-01", "08:00:00"), since: 2 });
		noteBackup(s.dir, at - 1);
		assert.equal(lastBackup(s.dir), at - 1);
		assert.deepEqual((await s.facts(at + HOUR / 2)).backup, { last: at - 1, first: wib("2026-10-01", "08:00:00"), since: 1 });
		writeFileSync(join(s.dir, "backup", "github.json"), JSON.stringify({ last: at + 5 }));
		assert.equal(lastBackup(s.dir), at + 5);
	});
});

suite("biaya", () => {
	const m = (id: string, credits: number, o: Partial<CatalogEntry> = {}): CatalogEntry => ({ id, credits, floor: 0.1, vision: true, reasoning: true, tools: true, contextWindow: 200_000, endpoint: "chat", down: false, health: { state: "ok", successRate: 99 }, ...o }) as unknown as CatalogEntry;
	const all = [m("kecil-1", 0.1), m("kecil-2", 0.2), m("sedang-1", 1), m("sedang-2", 1.2), m("besar", 10), m("setara", 4), m("buta", 3.9, { vision: false }), m("sering-gagal", 4.5, { health: { state: "ok", successRate: 60 } as any })];

	test("penggantinya sekelas, bisa hal yang sama, sehat, dan paling mahal separuhnya", () => {
		assert.deepEqual(cheaper("besar", all), { id: "setara", times: 2.5 });
		assert.equal(cheaper("setara", all), null);
		assert.equal(cheaper("tidak-ada", all), null);
	});

	test("disebut hanya bila datanya cukup, satu model memakan lebih dari separuhnya, dan bukan di endpoint khusus", async () => {
		const at = wib("2026-12-28", "10:00:00");
		const c = new Chat("aaa");
		for (let i = 0; i < 22; i++) c.turn(at + i * 60_000, { models: [i % 4 ? "besar" : "kecil-1"], credits: i % 4 ? 3 : 0.5 });
		const s = tempat([c]);
		const f = await s.facts(at + HOUR, { models: all });
		assert.deepEqual([f.cost!.model, f.cost!.instead, f.cost!.times], ["besar", "setara", 2.5]);
		assert.ok(f.cost!.share > 0.9);
		assert.ok(f.average! > 2 && f.average! < 3);
		const custom = await s.facts(at + HOUR, { models: null });
		assert.deepEqual([custom.cost, custom.average], [undefined, undefined]);
		const few = new Chat("bbb");
		for (let i = 0; i < 10; i++) few.turn(at + i * 60_000, { models: ["besar"], credits: 9 });
		assert.equal((await tempat([few]).facts(at + HOUR, { models: all })).cost, undefined);
	});
});

suite("pengingat buatan sendiri", () => {
	const now = wib("2026-12-28", "10:00:00");
	const why = (f: () => unknown) => {
		try {
			f();
		} catch (e: any) {
			return e.why;
		}
	};

	test("waktu WIB dibaca apa adanya, dan yang tidak ada di kalender ditolak", () => {
		assert.equal(wibTime("2026-12-29 09:00"), wib("2026-12-29", "09:00:00"));
		assert.equal(showWib(wibTime("2027-01-01T00:30")!), "2027-01-01 00:30");
		for (const x of ["2027-02-31 09:00", "2026-13-01 09:00", "besok", "09:00", "2026-12-29 24:00"]) assert.equal(wibTime(x), null, x);
	});

	test("yang kosong, sudah lewat, terlalu jauh, atau tidak terbaca ditolak", () => {
		const once = (at: number) => ({ kind: "once" as const, at });
		assert.equal(why(() => readReminder({ text: "  \n ", when: once(now + 1_000) }, now)), "no_text");
		assert.equal(why(() => readReminder({ text: "a", when: once(now) }, now)), "past");
		assert.equal(why(() => readReminder({ text: "a", when: once(now + 400 * 24 * HOUR) }, now)), "far");
		assert.equal(why(() => readReminder({ text: "a", when: { kind: "weekly", time: "09:00" } }, now)), "bad_when");
		assert.equal(why(() => readReminder({ text: "a", when: { kind: "daily", time: "9:00" } }, now)), "bad_when");
		assert.equal(readReminder({ text: `cek\n\x1b[31mPR\u202e ${"x".repeat(500)}`, when: once(now + 1_000) }, now).text.length, 200);
	});

	test("disimpan, diubah, dihapus, dan yang lama hilang sendiri", async () => {
		const dir = join(root, "ingat");
		const a = await saveReminder(dir, { text: "cek PR", chat: "aaa", when: { kind: "once", at: now + HOUR } }, "you", undefined, now);
		const b = await saveReminder(dir, { text: "rekap", when: { kind: "daily", time: "09:00" } }, "agent", undefined, now);
		await saveReminder(dir, { text: "cek PR 10", when: { kind: "once", at: now + 2 * HOUR } }, "agent", a.id, now);
		assert.deepEqual(listReminders(dir, now).map((r) => [r.text, r.by, r.chat]), [["cek PR 10", "you", null], ["rekap", "agent", null]]);
		// Yang baru lewat masih dikirim ke HP yang lama tidak tersambung.
		assert.equal(listReminders(dir, now + 3 * HOUR).length, 2);
		assert.deepEqual(listReminders(dir, now + 3 * HOUR + KEEP_MS).map((r) => r.id), [b.id]);
		await removeReminder(dir, b.id);
		assert.deepEqual(listReminders(dir, now).map((r) => r.id), [a.id]);
		await assert.rejects(saveReminder(dir, { text: "x", when: { kind: "daily", time: "09:00" } }, "you", "r_tidakada", now), (e: any) => e.why === "gone");
		for (let i = 1; i < MAX_REMINDERS; i++) await saveReminder(dir, { text: "x", when: { kind: "daily", time: "09:00" } }, "you", undefined, now);
		await assert.rejects(saveReminder(dir, { text: "x", when: { kind: "daily", time: "09:00" } }, "you", undefined, now), (e: any) => e.why === "many");
	});
});

test("HP: fakta dan pengingat lewat layanan sungguhan, dan agent membuat pengingat setelah disetujui", async () => {
	const when = showWib(Date.now() + 26 * HOUR);
	const r = await Rumah.start((c) => (conversation(c.body).rounds === 0 ? call("remind", { text: "cek PR", at: when }) : { text: "Sudah kupasang." }));
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "m1", text: "ingatkan aku besok cek PR" });
		await r.choose(k, c, "remind", "yes");
		await r.quiet(k, c);
		const f: any = await k.request({ t: "reminders" });
		assert.equal(f.items.length, 1);
		assert.deepEqual([f.items[0].text, f.items[0].by, f.items[0].chat, showWib(f.items[0].next)], ["cek PR", "agent", c.chat, when]);
		assert.equal(f.last.chat, c.chat);
		assert.deepEqual([f.keys, f.stopped, f.work, f.custom], [[], [], [], false]);
		const made: any = await k.request({ t: "reminder.save", text: "minum air", when: { kind: "daily", time: "14:00" } });
		assert.equal(made.item.by, "you");
		await k.request({ t: "reminder.remove", remind: f.items[0].id });
		assert.deepEqual(((await k.request({ t: "reminders" })) as any).items.map((x: any) => x.text), ["minum air"]);
		await assert.rejects(k.request({ t: "reminder.save", text: "x", when: { kind: "once", at: 1 } }), (e: any) => e.code === "choice");
		await assert.rejects(k.request({ t: "reminder.save", text: "x", chat: "tidak-ada", when: { kind: "daily", time: "14:00" } }), (e: any) => e.code === "no_chat");
	} finally {
		await r.stop();
	}
});
