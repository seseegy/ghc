/** Pesan terjadwal: waktunya menurut WIB, tepat sekali, batasnya, izinnya, dan yang terjadi saat server mati. */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { nextOf, type When } from "../packages/core/src/when.ts";
import { TermsMeter } from "../packages/cli/src/agent/terms.ts";
import { scheduleBranch, slug } from "../packages/server/src/cabang.ts";
import { type Draft, Jadwal, type JadwalHost, MAX_FAILS, readDraft, type Schedule } from "../packages/server/src/jadwal.ts";
import type { Klien } from "../packages/server/src/klien.ts";
import { BIN } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";

const wib = (s: string) => Date.parse(`${s}:00+07:00`);
const say = (at: number | null) => (at === null ? null : new Date(at + 7 * 3_600_000).toISOString().slice(0, 16).replace("T", " "));

suite("waktu jadwal menurut WIB", () => {
	const next = (w: When, after: string) => say(nextOf(w, wib(after)));

	test("setiap hari, hari kerja, dan mingguan, termasuk di pergantian hari, bulan, dan tahun", () => {
		assert.equal(next({ kind: "daily", time: "02:00" }, "2026-12-28T01:59"), "2026-12-28 02:00");
		assert.equal(next({ kind: "daily", time: "02:00" }, "2026-12-28T02:00"), "2026-12-29 02:00");
		assert.equal(next({ kind: "daily", time: "00:00" }, "2026-12-31T23:59"), "2027-01-01 00:00");
		assert.equal(next({ kind: "daily", time: "23:59" }, "2027-02-28T23:59"), "2027-03-01 23:59");
		// 1 Januari 2027 hari Jumat.
		assert.equal(next({ kind: "workdays", time: "07:00" }, "2027-01-01T06:00"), "2027-01-01 07:00");
		assert.equal(next({ kind: "workdays", time: "07:00" }, "2027-01-01T07:00"), "2027-01-04 07:00");
		assert.equal(next({ kind: "weekly", time: "07:00", day: 1 }, "2026-12-28T07:00"), "2027-01-04 07:00");
		assert.equal(next({ kind: "weekly", time: "07:00", day: 1 }, "2026-12-28T06:59"), "2026-12-28 07:00");
		assert.equal(next({ kind: "weekly", time: "00:30", day: 0 }, "2027-01-02T23:59"), "2027-01-03 00:30");
	});

	test("jam 02.00 WIB masih hari kemarin menurut UTC, dan tetap dihitung sebagai hari WIB", () => {
		// Senin 02.00 WIB adalah Minggu 19.00 UTC.
		const at = nextOf({ kind: "weekly", time: "02:00", day: 1 }, wib("2026-12-27T12:00"))!;
		assert.equal(new Date(at).toISOString(), "2026-12-27T19:00:00.000Z");
		assert.equal(next({ kind: "workdays", time: "02:00" }, "2027-01-02T03:00"), "2027-01-04 02:00");
	});

	test("setahun penuh tidak ada hari yang terlewat atau berulang", () => {
		let at = wib("2026-12-28T00:00");
		const days = new Set<string>();
		for (let i = 0; i < 400; i++) {
			const n = nextOf({ kind: "daily", time: "00:00" }, at)!;
			assert.equal(n - at, 24 * 3_600_000);
			days.add(say(n)!);
			at = n;
		}
		assert.equal(days.size, 400);
	});

	test("sekali hanya sekali", () => {
		assert.equal(nextOf({ kind: "once", at: 100 }, 99), 100);
		assert.equal(nextOf({ kind: "once", at: 100 }, 100), null);
	});
});

const DRAFT: Draft = { text: "jalankan tes", folder: "/x", when: { kind: "daily", time: "02:00" }, credits: 5, perm: "ask" };

class Meja {
	now = wib("2026-12-28T00:00");
	readonly dir = mkdtempSync(join(tmpdir(), "jadwal-"));
	readonly file = join(this.dir, "jadwal.json");
	readonly inbox = new Map<string, string>();
	readonly told: string[] = [];
	readonly runs: string[] = [];
	/** Kredit yang boleh dipakai setiap kali jalan. */
	readonly caps: number[] = [];
	custom = false;
	busy: ReturnType<JadwalHost["free"]> = null;
	/** Hasil perintah berikutnya. */
	code = 0;
	out = "baik";
	readonly looks: string[] = [];
	saw: (s: Schedule) => ReturnType<JadwalHost["look"]> = async () => ({ code: this.code, ended: "exit", output: this.out, tail: this.out, hash: `${this.code}${this.out}`, ms: 40 });
	reply: JadwalHost["send"] = async (s, ref) => {
		this.caps.push(s.credits);
		this.inbox.set(ref, `chat${this.inbox.size + 1}`);
		this.runs.push(say(this.now)!);
		return { chat: this.inbox.get(ref)! };
	};
	j = this.open();

	open(): Jadwal {
		return new Jadwal(this.file, {
			now: () => this.now,
			send: (s, ref, due, manual) => this.reply(s, ref, due, manual),
			custom: () => this.custom,
			free: () => this.busy,
			look: async (s) => {
				this.looks.push(say(this.now)!);
				return this.saw(s);
			},
			sent: (ref) => this.inbox.get(ref) ?? null,
			tell: (s, what) => void this.told.push(`${s.name}:${what}`),
			fail: (e) => {
				throw e;
			},
		});
	}
	put(d: Partial<Draft> = {}, id?: string): Schedule {
		return this.j.put(readDraft({ ...DRAFT, ...d }, this.dir, this.now, id === undefined ? undefined : this.j.get(id), d.check?.approved ? { rules: [], seal: "" } : undefined, this.custom), "id", id);
	}
	async at(t: string): Promise<void> {
		this.now = wib(t);
		this.j.tick();
		await wait(1);
	}
	get one() {
		return this.j.list()[0]!;
	}
}
const meja = (t: TestContext) => {
	const m = new Meja();
	t.after(() => rmSync(m.dir, { recursive: true, force: true }));
	return m;
};

suite("jadwal dan simpanannya", () => {
	test("kirim nanti jalan tepat sekali, dan sekali juga bila server mati saat waktunya tiba", async (t) => {
		const m = meja(t);
		m.put({ when: { kind: "once", at: wib("2026-12-28T02:00") } });
		await m.at("2026-12-28T01:59");
		assert.deepEqual(m.runs, []);
		// Server mati jam dua, dan baru hidup lagi paginya.
		m.j = m.open();
		await m.at("2026-12-28T09:30");
		await m.at("2026-12-28T09:31");
		assert.deepEqual(m.runs, ["2026-12-28 09:30"]);
		assert.equal(m.one.on, false);
		assert.equal(m.one.next, null);
		m.j = m.open();
		await m.at("2026-12-28T09:32");
		assert.equal(m.runs.length, 1);
	});

	test("server mati tepat setelah pesannya tersimpan: catatannya dilengkapi, pesannya tidak dikirim lagi", async (t) => {
		const m = meja(t);
		m.put({ when: { kind: "once", at: wib("2026-12-28T02:00") } });
		const before = readFileSync(m.file, "utf8");
		await m.at("2026-12-28T02:00");
		assert.equal(m.runs.length, 1);
		writeFileSync(m.file, before);
		m.j = m.open();
		await m.at("2026-12-28T02:01");
		assert.equal(m.runs.length, 1);
		assert.equal(m.one.last!.chat, "chat1");
	});

	test("rutin yang terlewat saat server mati dilewati, atau dijalankan sekali saja bila diminta", async (t) => {
		for (const [late, runs] of [["skip", []], ["run", ["2027-01-01 09:00"]]] as const) {
			const m = meja(t);
			m.put({ late });
			m.j = m.open();
			await m.at("2027-01-01T09:00");
			await m.at("2027-01-01T09:01");
			assert.deepEqual(m.runs, [...runs]);
			assert.equal(say(m.one.next), "2027-01-02 02:00");
			assert.equal(m.one.last!.over, late === "skip" ? "skipped" : "running");
			await m.at("2027-01-02T02:00");
			assert.equal(m.runs.length, runs.length + 1);
		}
	});

	test("server yang baru dinyalakan lagi beberapa detik setelah waktunya tidak dianggap terlambat", async (t) => {
		const m = meja(t);
		m.put();
		m.j = m.open();
		await m.at("2026-12-28T02:03");
		assert.equal(m.runs.length, 1);
	});

	test("yang harus menunggu dikirim begitu bisa, sekali, dan tidak dianggap terlambat", async (t) => {
		const m = meja(t);
		m.put();
		const send = m.reply;
		m.reply = async () => ({ wait: "terminal" });
		await m.at("2026-12-28T02:00");
		assert.equal(m.one.wait, "terminal");
		await m.at("2026-12-28T06:00");
		assert.equal(m.one.wait, "terminal");
		m.reply = send;
		await m.at("2026-12-28T06:01");
		assert.equal(m.one.wait, undefined);
		assert.deepEqual(m.runs, ["2026-12-28 06:01"]);
		assert.equal(say(m.one.next), "2026-12-29 02:00");
	});

	test("tiga kegagalan berturut-turut menjeda jadwal; yang berhasil di antaranya menghitung dari awal", async (t) => {
		const m = meja(t);
		m.put({ name: "malam" });
		const over = ["failed", "limit", "ok", "failed", "stopped", "failed"] as const;
		let day = 28;
		const run = async (o: "failed" | "limit" | "ok" | "stopped") => {
			await m.at(day <= 31 ? `2026-12-${day}T02:00` : `2027-01-0${day - 31}T02:00`);
			day++;
			m.j.result(m.one.last!.ref, o);
		};
		for (const o of over) await run(o);
		assert.equal(m.one.on, true);
		assert.equal(m.one.fails, 2);
		await run("failed");
		assert.equal(m.one.on, false);
		assert.equal(m.one.why, "failed");
		assert.equal(m.told.at(-1), "malam:paused");
		const n = m.runs.length;
		m.now = wib("2027-01-08T03:00");
		m.j.tick();
		assert.equal(m.runs.length, n);
		// Dilanjutkan: yang terlewat selama dijeda tidak dikejar, dan hitungannya mulai lagi.
		const s = m.j.resume(m.one.id);
		assert.equal(say(s.next), "2027-01-09 02:00");
		assert.equal(s.fails, 0);
		assert.equal("why" in s, false);
		assert.equal(MAX_FAILS, 3);
	});

	test("hasil yang datang dua kali, atau dari jadwal yang sudah dihapus, tidak mengubah apa pun", async (t) => {
		const m = meja(t);
		m.put();
		await m.at("2026-12-28T02:00");
		const { ref } = m.one.last!;
		m.j.result(ref, "failed");
		m.j.result(ref, "failed");
		assert.equal(m.one.fails, 1);
		m.j.remove(m.one.id);
		m.j.result(ref, "failed");
		assert.deepEqual(m.j.list(), []);
	});

	test("batas wajib, waktu yang lewat ditolak, dan izin yang terlalu luas tidak diterima", (t) => {
		const m = meja(t);
		const bad = (d: Partial<Draft>, code = "choice") => assert.throws(() => m.put(d), { code });
		bad({ credits: 0 });
		bad({ credits: Number.NaN });
		bad({ minutes: 0 });
		bad({ when: { kind: "once", at: m.now } });
		bad({ when: { kind: "once", at: m.now + 400 * 86_400_000 } });
		bad({ when: { kind: "once" } });
		bad({ when: { kind: "daily", time: "24:00" } });
		bad({ when: { kind: "weekly", time: "02:00" } });
		bad({ text: "  " });
		bad({ allow: ["bash *"] });
		assert.deepEqual(m.j.list(), []);
		const s = m.put({ allow: ["npm run lint", " npm run lint "], text: "Rapikan\nsemuanya" });
		assert.deepEqual(s.allow, ["npm run lint"]);
		assert.equal(s.name, "Rapikan");
		assert.equal(s.late, "skip");
		assert.equal(m.put({ when: { kind: "once", at: m.now + 1_000 } }).late, "run");
	});

	test("waktu yang tinggal kurang dari sedetik tidak tersimpan sebagai jadwal yang sudah lewat", (t) => {
		const m = meja(t);
		for (const ms of [1, 400, 999]) {
			const s = m.put({ when: { kind: "once", at: m.now + ms } });
			assert.ok(s.on && s.next !== null && s.next > m.now, `${ms} md`);
		}
	});

	test("berkas yang rusak tidak menjalankan apa pun, dan jadwal yang benar di dalamnya tetap terbaca", (t) => {
		const m = meja(t);
		const s = m.put();
		const raw = JSON.parse(readFileSync(m.file, "utf8"));
		raw.data.push({ id: "j_rusak", text: "x", folder: "/", when: { kind: "daily", time: "99:99" }, credits: 1, minutes: 1, perm: "ask", on: true, next: 1 }, { id: "j_tanpa_batas", text: "x", folder: "/", when: { kind: "daily", time: "02:00" }, perm: "ask", on: true, next: 1 }, null);
		writeFileSync(m.file, JSON.stringify(raw));
		assert.deepEqual(m.open().list().map((x) => x.id), [s.id]);
	});

	test("yang butuh izin: rutin dilewati, sekali ditunggu, dan app lama tidak menghapus pilihannya", (t) => {
		const m = meja(t);
		assert.equal(m.put().need, "deny");
		assert.equal(m.put({ when: { kind: "once", at: m.now + 5_000 } }).need, "wait");
		const s = m.put({ need: "wait", perDay: 12 });
		// App lama menyimpan tanpa dua kolom itu.
		const x = m.put({ text: "pesan baru" }, s.id);
		assert.deepEqual([x.need, x.perDay, x.text], ["wait", 12, "pesan baru"]);
		assert.equal(m.put({ perDay: 0 }, s.id).perDay, null);
		// Batas sehari tidak berarti apa pun untuk yang sekali.
		assert.equal(m.put({ perDay: 9, when: { kind: "once", at: m.now + 5_000 } }).perDay, null);
	});

	test("batas sehari: jalan berikutnya hanya mendapat sisanya, lalu istirahat sampai besok", async (t) => {
		const m = meja(t);
		const s = m.put({ name: "hemat", credits: 5, perDay: 8 });
		const go = async () => {
			await m.j.run(s.id);
			return m.one.last!.ref;
		};
		const one = await go();
		m.j.cost(one, 3);
		m.j.cost(one, 4.5);
		m.j.result(one, "ok");
		// Koreksi dari log router tiba setelah selesai.
		m.j.cost(one, 5);
		assert.deepEqual(m.j.used(m.one), { credits: 5, runs: 1 });
		const two = await go();
		assert.deepEqual(m.caps, [5, 3]);
		m.j.cost(two, 3);
		// Berhenti karena sisa jatah, bukan karena batasnya sendiri: tidak dihitung gagal.
		m.j.result(two, "limit");
		assert.equal(m.one.fails, 0);
		await assert.rejects(m.j.run(s.id), { code: "choice" });
		await m.at("2026-12-28T02:00");
		assert.equal(m.one.last!.over, "skipped");
		assert.match(m.one.last!.text!.id, /Batas kredit sehari/);
		assert.equal(m.told.at(-1), "hemat:daily");
		assert.equal(m.runs.length, 2);
		await m.at("2026-12-29T02:00");
		assert.deepEqual(m.caps, [5, 3, 5]);
		assert.deepEqual(m.j.used(m.one), { credits: 0, runs: 1 });
	});

	test("batas sehari menghitung yang sedang jalan sebesar jatahnya, dan tidak berlaku di endpoint khusus", async (t) => {
		const m = meja(t);
		m.put({ credits: 5, perDay: 8 });
		await m.at("2026-12-28T02:00");
		m.j.cost(m.one.last!.ref, 1);
		// Waktunya diubah, jadi jalan lagi selagi yang pertama belum selesai.
		m.put({ credits: 5, perDay: 8, when: { kind: "daily", time: "03:00" } }, m.one.id);
		await m.at("2026-12-28T03:00");
		assert.deepEqual(m.caps, [5, 3]);
		const c = meja(t);
		c.custom = true;
		c.put({ credits: 5, perDay: 1 });
		await c.at("2026-12-28T02:00");
		assert.deepEqual(c.caps, [5]);
	});

	test("jalankan sekarang: juga selagi dijeda, tidak menggeser waktunya, dan tidak dua kali sekaligus", async (t) => {
		const m = meja(t);
		const s = m.put();
		m.j.pause(s.id);
		m.now = wib("2026-12-28T01:00");
		const x = await m.j.run(s.id);
		assert.deepEqual([x.on, say(x.next), x.last!.manual, x.last!.over], [false, "2026-12-28 02:00", true, "running"]);
		await assert.rejects(m.j.run(s.id), { code: "running" });
		m.j.result(x.last!.ref, "ok");
		m.reply = async () => ({ wait: "folder" });
		await assert.rejects(m.j.run(s.id), { code: "running" });
		assert.equal(m.one.history.length, 1);
		assert.equal(m.one.wait, undefined);
	});

	test("riwayat: dua puluh terakhir, hasil masuk ke jalannya sendiri, dan yang ditolak ikut tercatat", async (t) => {
		const m = meja(t);
		const s = m.put({ name: "riwayat" });
		await m.at("2026-12-28T02:00");
		const first = m.one.last!.ref;
		await m.at("2026-12-29T02:00");
		// Yang lama selesai belakangan.
		m.j.result(first, "ok", undefined, { ms: 1_000, refused: [{ what: "git push", rule: "git push" }] });
		assert.deepEqual(m.one.history.map((h) => h.over), ["running", "ok"]);
		assert.equal(m.one.last!.over, "running");
		assert.deepEqual(m.one.history[1]!.refused, [{ what: "git push", rule: "git push" }]);
		assert.deepEqual(m.j.allow(s.id, "git push").allow, ["git push"]);
		assert.deepEqual(m.j.allow(s.id, "git push").allow, ["git push"]);
		assert.throws(() => m.j.allow(s.id, "bash *"), { code: "choice" });
		m.j.result(m.one.last!.ref, "ok");
		for (let i = 0; i < 25; i++) {
			m.now += 60_000;
			m.j.result((await m.j.run(s.id)).last!.ref, "ok");
		}
		assert.equal(m.one.history.length, 20);
		assert.equal(m.open().list()[0]!.history.length, 20);
	});

	test("berkas dari versi lama tetap terbaca, dan yang jalan saat server mati tercatat terputus", async (t) => {
		const m = meja(t);
		m.put();
		await m.at("2026-12-28T02:00");
		const raw = JSON.parse(readFileSync(m.file, "utf8"));
		for (const s of raw.data) for (const k of ["history", "need", "perDay", "day"]) delete s[k];
		writeFileSync(m.file, JSON.stringify(raw));
		m.j = m.open();
		assert.deepEqual([m.one.need, m.one.perDay, m.one.history.length], ["deny", null, 1]);
		m.j.recover(() => false);
		assert.deepEqual([m.one.last!.over, m.one.history[0]!.over], ["cut", "cut"]);
	});
});

test("lama kerja tidak menghitung waktu menunggu jawaban, dan jatahnya berlaku untuk semua yang dimulai jadwal", () => {
	const m = new TermsMeter({ name: "x", perm: "ask", rules: [], credits: null, ms: 1_000, answerAfter: null, denyAfter: 0 });
	m.start(0);
	m.pause(400);
	assert.equal(m.time(9_000), 400);
	m.resume(9_000);
	assert.equal(m.check(0, 9_500), null);
	m.stop(9_500);
	assert.equal(m.time(99_000), 900);
	m.start(100_000);
	assert.equal(m.check(0, 100_099), null);
	assert.deepEqual(m.check(0, 100_100), { of: "time", used: 1_000, limit: 1_000 });
	const c = new TermsMeter({ name: "x", perm: "ask", rules: [], credits: 2, ms: null, answerAfter: null, denyAfter: 0 });
	c.spend(1.5);
	assert.equal(c.check(0.5), null);
	assert.deepEqual(c.check(0.6), { of: "credits", used: 1.5, limit: 2 });
	c.spend(0.5);
	assert.ok(c.check(0));
});

test("cabang jadwal: dari folder yang bersih, tidak bertumpuk, dan tidak menyentuh perubahan yang belum di-commit", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cabang-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...a], { cwd: dir, encoding: "utf8" }).trim();
	await assert.rejects(scheduleBranch(dir, "x", 0), { code: "choice" });
	g("init", "-q", "-b", "utama");
	writeFileSync(join(dir, "a.txt"), "1");
	g("add", ".");
	g("commit", "-qm", "awal");
	const at = wib("2026-12-28T00:30");
	const one = await scheduleBranch(dir, "Tes Malam!", at);
	assert.deepEqual(one, { branch: "jadwal/tes-malam-2026-12-28", base: "utama" });
	assert.equal(g("branch", "--show-current"), one.branch);
	writeFileSync(join(dir, "a.txt"), "2");
	await assert.rejects(scheduleBranch(dir, "Tes Malam!", at, one.base), { code: "choice" });
	assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "2");
	assert.equal(g("branch", "--show-current"), one.branch);
	g("commit", "-qam", "hasil malam");
	const two = await scheduleBranch(dir, "Tes Malam!", at, one.base);
	assert.deepEqual(two, { branch: "jadwal/tes-malam-2026-12-28-2", base: "utama" });
	assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "1");
	assert.equal(slug("🌙"), "kerja");
});

test("cabang jadwal tidak dimulai dari cabang jadwal lain, juga setelah jadwal itu dihapus atau diganti namanya", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cabang-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...a], { cwd: dir, encoding: "utf8" }).trim();
	g("init", "-q", "-b", "utama");
	g("commit", "-q", "--allow-empty", "-m", "awal");
	const at = wib("2026-12-28T00:30");
	const satu = await scheduleBranch(dir, "satu", at);
	g("commit", "-q", "--allow-empty", "-m", "hasil satu");
	const dua = await scheduleBranch(dir, "dua", at);
	assert.deepEqual(dua, { branch: "jadwal/dua-2026-12-28", base: "utama" });
	assert.equal(g("log", "--format=%s"), "awal");
	g("commit", "-q", "--allow-empty", "-m", "hasil dua");
	assert.equal((await scheduleBranch(dir, "tiga", at)).base, "utama");
	assert.equal(g("log", "--format=%s", satu.branch), "hasil satu\nawal");
	// Cabang yang dibuat pengguna sendiri tetap menjadi awalnya, juga bila berasal dari hasil jadwal.
	g("switch", "-q", "-c", "lanjutan", satu.branch);
	assert.equal((await scheduleBranch(dir, "empat", at)).base, "lanjutan");
	assert.equal(g("log", "--format=%s"), "hasil satu\nawal");
});

// --- dengan layanan sungguhan -----------------------------------------------------------------------------------------

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const talk = (c: MockCall): MockReply => ({ text: `Jawaban untuk ${conversation(c.body).user.slice(0, 80)}` });
const rumah = async (t: TestContext, reply: (c: MockCall) => MockReply = talk, o: Parameters<typeof Rumah.start>[1] = {}) => {
	const r = await Rumah.start(reply, { ...o, rules: { schedule: 50, ...o.rules } });
	t.after(() => r.stop());
	return r;
};
/** Jeda kecil: permintaan per detik dari satu HP dibatasi. */
const list = async (k: Klien): Promise<any[]> => {
	await wait(50);
	return (await k.request({ t: "schedules" })).items;
};
const soon = (ms = 300) => ({ kind: "once" as const, at: Date.now() + ms + 1_000 });
const save = async (k: Klien, m: Record<string, unknown>) => (await k.request({ t: "schedule.save", text: "kerja malam", credits: 5, perm: "ask", when: soon(), ...m } as any)).item;
const done = (r: Rumah, k: Klien, id: string, over: string, ms = 15_000) => r.until(`jadwal ${over}`, async () => (await list(k)).find((x) => x.id === id)?.last?.over === over, ms);
const users = (r: Rumah) => r.b.mock.calls.filter((c) => c.path.startsWith("/v1/") && c.body?.model).map((c) => conversation(c.body).user);

suite("pesan terjadwal di layanan", { concurrency: 3 }, () => {
	test("chat baru di folder: dikirim sekali, bertanda jadwal, dan hasilnya tercatat", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, name: "Malam" });
		assert.equal(s.on, true);
		await done(r, a, s.id, "ok");
		const x = (await list(a))[0];
		assert.equal(x.on, false);
		assert.equal(x.next, null);
		await r.until("hasilnya tampak belum dibaca", () => a.rows.get(x.last.chat)?.unread === true && a.rows.get(x.last.chat)?.over === "ok", 5_000);
		const c = await a.open(x.last.chat);
		await r.quiet(a, c);
		const v = c.view().flatMap((e) => e.v);
		const user = v.find((b) => b.k === "user") as any;
		assert.deepEqual(user.job, { name: "Malam", at: s.next });
		assert.equal((v.find((b) => b.k === "turn") as any).job, "Malam");
		await wait(400);
		assert.equal(users(r).filter((u) => u === "kerja malam").length, 1);
		// Setelah layanan mati dan hidup lagi, tetap tidak diulang.
		await r.down("SIGKILL");
		await r.up();
		const b = await r.phone();
		await wait(400);
		assert.equal((await list(b))[0].last.over, "ok");
		assert.equal(users(r).filter((u) => u === "kerja malam").length, 1);
	});

	test("chat baru dari jadwal memakai model dan tingkat berpikir pilihan jadwalnya", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		const id = (await a.request({ t: "models" })).models.find((m: any) => m.thinking?.includes("high") && !m.down).id;
		const s = await save(a, { folder: r.b.project, model: id, thinking: "high" });
		assert.deepEqual([s.model, s.thinking], [id, "high"]);
		await done(r, a, s.id, "ok");
		const c = await a.open((await list(a))[0].last.chat);
		await r.quiet(a, c);
		assert.deepEqual([c.set?.model, c.set?.thinking], [id, "high"]);
		assert.ok(r.b.mock.calls.some((x) => x.body?.model === id));
	});

	test("server mati saat waktunya tiba: kirim nanti dijalankan sekali begitu hidup, rutin dilewati", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		// Cukup jauh, supaya tidak sempat jalan sebelum layanannya dimatikan; waktunya dimundurkan di berkasnya.
		const once = await save(a, { folder: r.b.project, name: "sekali", when: soon(60_000) });
		const daily = await save(a, { folder: r.b.project, name: "rutin", text: "rutin malam", when: { kind: "daily", time: "02:00" } });
		await r.down("SIGKILL");
		const file = join(r.b.data, "server", "jadwal.json");
		const raw = JSON.parse(readFileSync(file, "utf8"));
		for (const s of raw.data) s.next = Date.now() - 3 * 3_600_000;
		writeFileSync(file, JSON.stringify(raw));
		await r.up();
		const b = await r.phone();
		await done(r, b, once.id, "ok");
		const x = (await list(b)).find((s) => s.id === daily.id);
		assert.equal(x.last.over, "skipped");
		assert.ok(x.next > Date.now());
		await wait(300);
		assert.deepEqual(users(r).filter((u) => /malam/.test(u)), ["kerja malam"]);
	});

	test("batas kredit tercapai: gilirannya berhenti tanpa menunggu siapa pun, dan kabarnya terkirim", async (t) => {
		const r = await rumah(t, () => ({ tool: call("read", { path: "a.txt" }), usage: { input: 400_000, output: 4_000 } }));
		writeFileSync(join(r.b.project, "a.txt"), "isi");
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, name: "boros", credits: 0.6 });
		await done(r, a, s.id, "limit");
		const x = (await list(a))[0];
		assert.match(x.last.text, /Batas otomasi ini tercapai/);
		assert.equal(x.fails, 1);
		const c = await a.open(x.last.chat);
		await r.quiet(a, c);
		assert.equal(c.question, null);
		const turn = c.view().flatMap((e) => e.v).findLast((b) => b.k === "turn") as any;
		assert.equal(turn.error.kind, "limit");
		assert.ok(a.notices.some((n) => n.code === "schedule_limit" && /boros/.test(n.text)), JSON.stringify(a.notices));
		assert.ok(r.b.mock.calls.filter((k) => k.body?.model).length < 10);
	});

	test("butuh izin di luar daftar: kerjanya menunggu jawaban, tidak lolos, dan tidak gagal diam-diam", async (t) => {
		const r = await rumah(t, (c) => {
			const n = conversation(c.body).rounds;
			return n === 0 ? { tool: call("bash", { command: "touch boleh.txt" }) } : n === 1 ? { tool: call("bash", { command: "touch dilarang.txt" }) } : { text: "Selesai." };
		});
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, perm: "read", allow: ["touch boleh.txt"] });
		await r.until("menunggu izin", () => [...a.rows.values()].some((x) => x.state === "waiting"));
		assert.equal(existsSync(join(r.b.project, "boleh.txt")), true);
		assert.equal(existsSync(join(r.b.project, "dilarang.txt")), false);
		await wait(300);
		assert.equal((await list(a))[0].last.over, "running");
		const c = await a.open([...a.rows.keys()][0]!);
		await r.choose(a, c, "permission", "once");
		await done(r, a, s.id, "ok");
		assert.equal(existsSync(join(r.b.project, "dilarang.txt")), true);
	});

	test("jadwal yang menunggu izin tidak menahan jadwal lain, walau foldernya sama dan jatah gilirannya hanya satu", async (t) => {
		const r = await rumah(t, (c) => {
			const { user, rounds } = conversation(c.body);
			return user === "butuh izin" && rounds === 0 ? { tool: call("bash", { command: "touch izin.txt" }) } : talk(c);
		}, { limits: { turns: 1 } as any });
		const a = await r.phone();
		const one = await save(a, { folder: r.b.project, text: "butuh izin", perm: "read" });
		await r.until("menunggu izin", () => [...a.rows.values()].some((x) => x.state === "waiting"));
		const two = await save(a, { folder: r.b.project, text: "yang lain", when: soon(0) });
		await done(r, a, two.id, "ok");
		const row = (await list(a)).find((x) => x.id === one.id);
		assert.equal(row.last.over, "running");
		assert.equal(row.asks.chat, row.last.chat);
		const c = await a.open(row.last.chat);
		assert.ok(c.question!.until! - c.question!.at === 12 * 3_600_000);
		// Setelah dijawab, kerjanya lanjut dari tempat yang sama.
		await r.choose(a, c, "permission", "once");
		await done(r, a, one.id, "ok");
		assert.equal(existsSync(join(r.b.project, "izin.txt")), true);
	});

	test("jadwal yang menunggu izin bisa dihentikan, dan jatahnya kembali", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "kerja malam" && conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "touch izin.txt" }) } : talk(c)), { limits: { turns: 1 } as any });
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, perm: "read" });
		await r.until("menunggu izin", () => [...a.rows.values()].some((x) => x.state === "waiting"));
		const c = await a.open((await list(a))[0].last.chat);
		await a.request({ t: "stop", chat: c.chat, what: "turn" });
		await done(r, a, s.id, "stopped");
		await r.quiet(a, c);
		const d = await r.chat(a, { ref: "z1", text: "halo" });
		await r.quiet(a, d);
		assert.equal(existsSync(join(r.b.project, "izin.txt")), false);
	});

	test("tolak dan lanjutkan: langkahnya dilewati tanpa bertanya, sisanya selesai, dan bisa diizinkan untuk berikutnya", async (t) => {
		const r = await rumah(t, (c) => {
			const { rounds } = conversation(c.body);
			return rounds === 0 ? { tool: call("bash", { command: "touch ditolak.txt" }) } : rounds === 1 ? { tool: call("bash", { command: "touch boleh.txt" }) } : { text: "Selesai." };
		});
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, perm: "read", need: "deny", allow: ["touch boleh.txt"], when: { kind: "daily", time: "02:00" } });
		await a.request({ t: "schedule.do", sched: s.id, do: "run" });
		await done(r, a, s.id, "ok");
		const [run] = (await a.request({ t: "schedule.history", sched: s.id })).items;
		assert.deepEqual(run.refused, [{ what: "touch ditolak.txt", rule: "touch ditolak.txt" }]);
		assert.equal(run.manual, true);
		assert.ok(run.ms > 0 && run.credits > 0);
		assert.deepEqual([existsSync(join(r.b.project, "ditolak.txt")), existsSync(join(r.b.project, "boleh.txt"))], [false, true]);
		const x = (await list(a))[0];
		assert.equal(x.next, s.next);
		assert.equal(x.today.runs, 1);
		const c = await a.open(run.chat);
		await r.quiet(a, c);
		assert.equal((c.view().flatMap((e) => e.v).find((b) => b.k === "result") as any).state, "denied");
		await a.request({ t: "schedule.allow", sched: s.id, rule: "touch ditolak.txt" });
		await wait(1_100);
		await a.request({ t: "schedule.do", sched: s.id, do: "run" });
		await r.until("jalan kedua selesai", async () => (await wait(50), await a.request({ t: "schedule.history", sched: s.id })).items.filter((i: any) => i.over === "ok").length === 2);
		assert.equal(existsSync(join(r.b.project, "ditolak.txt")), true);
	});

	test("hanya baca dan tes: mengubah berkas pun menunggu izin, membaca tidak", async (t) => {
		const r = await rumah(t, (c) => {
			const n = conversation(c.body).rounds;
			return n === 0 ? { tool: call("read", { path: "a.txt" }) } : n === 1 ? { tool: call("write", { path: "a.txt", content: "baru" }) } : { text: "Selesai." };
		});
		writeFileSync(join(r.b.project, "a.txt"), "lama");
		const a = await r.phone();
		await save(a, { folder: r.b.project, perm: "read" });
		await r.until("menunggu izin", () => [...a.rows.values()].some((x) => x.state === "waiting"));
		assert.equal(readFileSync(join(r.b.project, "a.txt"), "utf8"), "lama");
	});

	test("Bypass milik chat tidak ikut ke jadwal, dan Bypass jadwal harus diizinkan di server", async (t) => {
		const r = await rumah(t, (c) => (/malam/.test(conversation(c.body).user) && conversation(c.body).rounds % 2 === 0 ? { tool: call("bash", { command: "rm -rf /tmp/tidak-ada-sama-sekali-ghc" }) } : { text: "Beres." }), { limits: { bypass: true } as any });
		const a = await r.phone();
		const c = await r.chat(a, { ref: "b1", text: "halo", mode: "bypass" });
		await r.quiet(a, c);
		await save(a, { chat: c.chat, when: soon(0) });
		await r.until("menunggu izin", () => c.question?.kind === "permission");
		assert.equal(c.set?.mode, "ask_risky");
		await a.request({ t: "stop", chat: c.chat, what: "turn" });
		await r.quiet(a, c);
		// Setelannya dikabarkan dalam pesan sendiri, yang bisa tiba sesaat setelah chatnya diam.
		await r.until("mode chatnya kembali", () => c.set?.mode === "bypass");
		writeFileSync(join(r.b.data, "server", "atur.json"), "{}");
		await assert.rejects(save(a, { chat: c.chat, perm: "bypass" }), { code: "not_allowed" });
	});

	/** Folder di luar proyek: di mode apa pun selain Bypass, menulis ke sana selalu ditanyakan. */
	const nekat = (r: () => Rumah, tidur = 0) => (c: MockCall): MockReply => {
		const { user, rounds } = conversation(c.body);
		if (user !== "kerja malam") return { text: "Selesai lama.", delayMs: 2_500 };
		if (tidur && rounds === 0) return { tool: call("bash", { command: `sleep ${tidur}` }) };
		return rounds === (tidur ? 1 : 0) ? { tool: call("bash", { command: `touch ${join(r().b.root, "bukti.txt")}` }) } : { text: "Beres." };
	};
	const matikan = (r: Rumah) => assert.equal(spawnSync(process.execPath, [...PRELOAD, BIN, "server", "atur", "bypass", "mati"], { cwd: r.b.root, env: env(r.b), encoding: "utf8" }).status, 0);
	const bukti = (r: Rumah) => existsSync(join(r.b.root, "bukti.txt"));

	test("Bypass dimatikan selagi jadwal Bypass bekerja: perintah berikutnya sudah ditanyakan", async (t) => {
		let r!: Rumah;
		r = await rumah(t, nekat(() => r, 3), { limits: { bypass: true } as any });
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, perm: "bypass" });
		await r.until("perintah pertama jalan", () => [...a.rows.values()].some((x) => /sleep/.test(x.line ?? "")));
		matikan(r);
		await r.until("bertanya", () => [...a.rows.values()].some((x) => x.state === "waiting"));
		assert.equal(bukti(r), false);
		const c = await a.open((await list(a))[0].last.chat);
		assert.equal(c.question?.kind, "permission");
		// Tetap bisa diteruskan dengan izin biasa, dan menyalakannya lagi tidak mengembalikan Bypass ke giliran ini.
		await r.choose(a, c, "permission", "once");
		await done(r, a, s.id, "ok");
		assert.equal(bukti(r), true);
	});

	test("Bypass dimatikan selagi jadwal Bypass masih mengantre, atau selagi layanannya mati: giliran itu bertanya", async (t) => {
		for (const mati of [false, true]) {
			let r!: Rumah;
			// Tanpa pemeriksaan berkala: izinnya harus sudah turun saat pesannya diserahkan, bukan beberapa detik kemudian.
			r = await rumah(t, nekat(() => r), { limits: { turns: 1, bypass: true } as any, rules: { watch: 60_000 } });
			const lain = join(r.b.root, "lain");
			mkdirSync(lain, { recursive: true });
			let a = await r.phone();
			await a.send(null, { ref: "l1", text: "lama", folder: lain });
			await save(a, { folder: r.b.project, perm: "bypass", when: soon(0) });
			await r.until("mengantre", () => [...a.rows.values()].some((x) => x.state === "queued"));
			if (mati) {
				await r.down();
				matikan(r);
				await r.up();
				a = await r.phone();
			} else matikan(r);
			await r.until("bertanya", () => [...a.rows.values()].some((x) => x.state === "waiting"));
			assert.equal(bukti(r), false, mati ? "sesudah layanan menyala lagi" : "dari antrean");
		}
	});

	test("layanan dimatikan selagi jadwal masih mengantre: dijalankan sekali setelah menyala lagi", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "lama" ? { text: "Selesai lama.", delayMs: 2_500 } : talk(c)), { limits: { turns: 1 } as any });
		const lain = join(r.b.root, "lain");
		mkdirSync(lain, { recursive: true });
		const a = await r.phone();
		await a.send(null, { ref: "l1", text: "lama", folder: lain });
		const s = await save(a, { folder: r.b.project, when: soon(0) });
		await r.until("mengantre", () => [...a.rows.values()].some((x) => x.state === "queued"));
		await r.down();
		await r.up();
		const b = await r.phone();
		await done(r, b, s.id, "ok");
		await wait(500);
		assert.equal(users(r).filter((x) => x === "kerja malam").length, 1);
	});

	test("chat yang sedang jalan tidak disela; pesan jadwal menunggu lalu menjadi giliran sendiri", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "lama" ? { text: "Selesai lama.", delayMs: 2_500 } : talk(c)));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "l1", text: "lama" });
		const s = await save(a, { chat: c.chat, when: soon(0) });
		await r.until("mengantre", () => c.queue.some((q) => q.text === "kerja malam"));
		assert.equal(c.state.phase === "idle", false);
		// Pesan pengguna di sela-selanya tetap langsung sampai ke giliran yang sedang jalan.
		await a.send(c.chat, { ref: "l2", text: "arahan" });
		await done(r, a, s.id, "ok");
		await r.quiet(a, c);
		const v = c.view().flatMap((e) => e.v).flatMap((b): string[] => (b.k === "user" ? [`user:${b.text}`] : b.k === "turn" ? [`turn:${b.job ?? "-"}`] : []));
		assert.equal(v.at(-2), "user:kerja malam");
		assert.equal(v.at(-1), "turn:kerja malam");
		assert.equal(v.filter((x) => x === "turn:-").length >= 1, true);
		assert.ok(v.indexOf("user:arahan") < v.indexOf("user:kerja malam"));
	});

	test("folder yang sedang dikerjakan chat lain ditunggu", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "lama" ? { text: "Selesai.", delayMs: 2_500 } : talk(c)));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "f1", text: "lama" });
		const s = await save(a, { folder: r.b.project, when: soon(0) });
		await r.until("menunggu folder", async () => (await list(a))[0].wait === "folder");
		await done(r, a, s.id, "ok");
		assert.equal(c.state.phase, "idle");
	});

	/** Proyek git yang bersih. Agentnya bekerja sebentar, lalu meng-commit satu berkas bernama seperti pesannya. */
	const bercabang = async (t: TestContext, turns: number) => {
		const r = await rumah(t, (c) => {
			const { user: teks, rounds } = conversation(c.body);
			// Yang bersyarat membawa keluaran perintahnya di bawah pesannya.
			const user = teks.split(/\s/)[0];
			return rounds === 0 ? { tool: call("bash", { command: `sleep 1.5; touch ${user}.txt; git add -A; git -c user.name=a -c user.email=a@b commit -qm ${user}` }) } : { text: "Beres." };
		}, { limits: { turns, bypass: true } as any });
		const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...a], { cwd: r.b.project, encoding: "utf8" }).trim();
		g("init", "-q", "-b", "utama");
		g("add", "-A");
		g("commit", "-q", "--allow-empty", "-m", "awal");
		return { r, g, a: await r.phone() };
	};

	for (const [turns, what] of [[4, "waktunya sama"], [1, "yang pertama masih mengantre"]] as const) test(`dua jadwal bercabang di satu folder bergantian, masing-masing di cabangnya sendiri: ${what}`, async (t) => {
		const { r, g, a } = await bercabang(t, turns);
		if (turns === 1) {
			const lain = join(r.b.root, "lain");
			mkdirSync(lain, { recursive: true });
			await a.send(null, { ref: "l1", text: "lama", folder: lain, mode: "bypass" });
		}
		const when = soon(2_500);
		const m = { folder: r.b.project, perm: "bypass", branch: true, when };
		const satu = await save(a, { ...m, name: "satu", text: "satu" });
		const dua = await save(a, { ...m, name: "dua", text: "dua" });
		await r.until("yang kedua menunggu folder", async () => (await list(a)).some((x) => x.wait === "folder"));
		await done(r, a, satu.id, "ok", 30_000);
		await done(r, a, dua.id, "ok", 30_000);
		const cabang = g("branch", "--list", "jadwal/*", "--format=%(refname:short)").split("\n");
		assert.equal(cabang.length, 2);
		for (const n of ["satu", "dua"]) assert.equal(g("log", "--format=%s", cabang.find((b) => b.startsWith(`jadwal/${n}-`))!), `${n}\nawal`);
		assert.equal(g("log", "--format=%s", "utama"), "awal");
	});

	test("cabang tidak diganti selagi perintah pemeriksa jadwal lain masih jalan di folder itu", async (t) => {
		const { r, g, a } = await bercabang(t, 4);
		writeFileSync(join(r.b.project, "cek.sh"), "sleep 2\ngit branch --show-current\n");
		g("add", "-A");
		g("commit", "-qm", "cek");
		// Menyetujui perintahnya memakai proses sendiri, yang bisa lama di mesin yang sibuk.
		const when = soon(5_000);
		const cek = await save(a, { folder: r.b.project, name: "cek", only: true, check: { command: "bash cek.sh", on: "always", approved: true }, when });
		const dua = await save(a, { folder: r.b.project, name: "dua", text: "dua", perm: "bypass", branch: true, when });
		await done(r, a, dua.id, "ok", 30_000);
		const [run] = (await a.request({ t: "schedule.history", sched: cek.id })).items;
		assert.equal(run.over, "ok");
		assert.match(run.out, /^utama\b/);
	});

	test("dua jadwal bercabang yang sama-sama bersyarat tidak saling menunggu selamanya", async (t) => {
		const { r, g, a } = await bercabang(t, 4);
		writeFileSync(join(r.b.project, "cek.sh"), "sleep 1\n");
		g("add", "-A");
		g("commit", "-qm", "cek");
		const m = { folder: r.b.project, perm: "bypass", branch: true, when: soon(7_000), check: { command: "bash cek.sh", on: "ok", approved: true } };
		const satu = await save(a, { ...m, name: "satu", text: "satu" });
		const dua = await save(a, { ...m, name: "dua", text: "dua" });
		const selesai = async (id: string) => (await wait(50), await a.request({ t: "schedule.history", sched: id })).items[0]?.over === "ok";
		await r.until("satu selesai", () => selesai(satu.id), 30_000);
		await r.until("dua selesai", () => selesai(dua.id), 30_000);
		for (const n of ["satu", "dua"]) assert.equal(g("log", "--format=%s", `jadwal/${n}-${new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)}`), `${n}\ncek\nawal`);
	});

	test("pertanyaan agent memakai yang disarankan setelah batas waktu, dan itu tertulis di chat", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("ask", { questions: [{ question: "Basis datanya?", options: [{ label: "SQLite" }, { label: "Postgres", recommended: true }] }] }) } : { text: conversation(c.body).results.join(" ") }));
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, answer: 0.02 }).catch(() => null);
		// Di bawah satu menit tidak diterima; tes di bawah ini memakai berkasnya langsung.
		assert.equal(s, null);
		const x = await save(a, { folder: r.b.project, when: soon(1_500), answer: 1 });
		await r.down();
		const file = join(r.b.data, "server", "jadwal.json");
		const raw = JSON.parse(readFileSync(file, "utf8"));
		raw.data[0].answer = 0.02;
		writeFileSync(file, JSON.stringify(raw));
		await r.up();
		const b = await r.phone();
		await done(r, b, x.id, "ok");
		const c = await b.open((await list(b))[0].last.chat);
		await r.quiet(b, c);
		const v = c.view().flatMap((e) => e.v);
		const note = v.find((k) => k.k === "note" && k.ask) as any;
		assert.deepEqual(note.ask.items, [{ q: "Basis datanya?", a: ["Postgres"] }]);
		assert.equal(note.ask.auto, true);
		assert.match((v.findLast((k) => k.k === "text") as any).md, /did not answer in time[\s\S]*Postgres/);
	});

	test("tiga kali gagal: jadwalnya dijeda, dan HP yang baru menyambung pun diberi tahu", async (t) => {
		const r = await rumah(t, () => ({ error: { status: 400, body: { error: { message: "nope", type: "invalid_request_error" } } } }));
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, name: "rewel", when: { kind: "daily", time: "02:00" } });
		const file = join(r.b.data, "server", "jadwal.json");
		for (let i = 1; i <= 3; i++) {
			await r.down();
			const raw = JSON.parse(readFileSync(file, "utf8"));
			raw.data[0].next = Date.now() - 1_000;
			writeFileSync(file, JSON.stringify(raw));
			await r.up();
			const k = await r.phone();
			await r.until(`gagal ${i}`, async () => (await list(k))[0].fails === i && (await list(k))[0].last.over === "failed");
		}
		const b = await r.phone("d_2");
		const x = (await list(b))[0];
		assert.equal(x.id, s.id);
		assert.equal(x.on, false);
		assert.equal(x.why, "failed");
		await r.until("kabar", () => b.notices.some((n) => n.code === "schedule_paused" && /rewel/.test(n.text)));
		const { item } = await b.request({ t: "schedule.do", sched: s.id, do: "resume" });
		assert.equal(item.on, true);
	});

	test("chat yang dihapus menjeda jadwalnya; jeda, ubah, dan hapus dari HP", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		const c = await r.chat(a, { ref: "h1", text: "halo" });
		await r.quiet(a, c);
		const s = await save(a, { chat: c.chat, when: { kind: "weekly", time: "07:00", day: 1 } });
		assert.equal((await a.request({ t: "schedules", chat: c.chat })).items.length, 1);
		assert.equal((await a.request({ t: "schedule.do", sched: s.id, do: "pause" })).item.on, false);
		assert.equal((await a.request({ t: "schedule.do", sched: s.id, do: "resume" })).item.on, true);
		const e = await save(a, { sched: s.id, chat: c.chat, text: "lain", credits: 2, when: { kind: "daily", time: "03:00" } });
		assert.equal(e.id, s.id);
		assert.equal(e.credits, 2);
		await a.request({ t: "chat.delete", chat: c.chat });
		const x = (await list(a))[0];
		assert.equal(x.on, false);
		assert.equal(x.why, "chat");
		await a.request({ t: "schedule.do", sched: s.id, do: "remove" });
		assert.deepEqual(await list(a), []);
		await assert.rejects(a.request({ t: "schedule.do", sched: s.id, do: "resume" }), { code: "no_chat" });
		await assert.rejects(save(a, { folder: "/tidak/ada" }), { code: "no_folder" });
		await assert.rejects(save(a, { folder: r.b.project, chat: "x" }), { code: "choice" });
		await assert.rejects(save(a, {}), { code: "choice" });
		await assert.rejects(save(a, { folder: r.b.project, text: "!rm" }), { code: "not_allowed" });
	});

	test("server mati di tengah giliran jadwal: ditandai terputus, tidak diulang sendiri", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "kerja malam" ? { text: "lama sekali", delayMs: 20_000 } : talk(c)));
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, when: soon(0) });
		await r.until("jalan", () => users(r).includes("kerja malam"));
		await r.down("SIGKILL");
		await r.up();
		const b = await r.phone();
		await wait(500);
		const x = (await list(b)).find((y) => y.id === s.id);
		assert.equal(x.last.over, "cut");
		assert.equal(b.rows.get(x.last.chat)?.state, "cut");
		assert.equal(users(r).filter((u) => u === "kerja malam").length, 1);
	});
});
