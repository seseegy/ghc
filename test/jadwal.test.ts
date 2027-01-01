/** Pesan terjadwal: waktunya menurut WIB, tepat sekali, batasnya, izinnya, dan yang terjadi saat server mati. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { nextOf, type When } from "../packages/core/src/when.ts";
import { TermsMeter } from "../packages/cli/src/agent/terms.ts";
import { scheduleBranch, slug } from "../packages/server/src/cabang.ts";
import { type Draft, Jadwal, type JadwalHost, MAX_FAILS, readDraft, type Schedule } from "../packages/server/src/jadwal.ts";
import { wait } from "./fixtures/layanan.ts";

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
	test("server MCP yang tidak menjawab dikabarkan setiap kali, dan jadwalnya tetap jalan", async (t) => {
		const m = meja(t);
		m.put({ when: { kind: "every", every: 30 }, perDay: 100 } as any);
		for (const at of ["00:30", "01:00", "01:30", "02:00"]) {
			await m.at(`2026-12-28T${at}`);
			m.j.result([...m.inbox.keys()].at(-1)!, "ok", undefined, { stalled: ["cuaca"] });
		}
		assert.equal(m.runs.length, 4);
		assert.deepEqual([m.one.on, m.one.fails, m.one.last!.over], [true, 0, "ok"]);
		assert.match(m.one.last!.text!.id, /cuaca tidak menjawab selama 1 jam/);
		assert.deepEqual(m.told, Array(4).fill("jalankan tes:stalled"));
	});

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
