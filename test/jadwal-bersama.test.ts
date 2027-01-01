/** Pesan terjadwal di layanan sungguhan, bersama chat dan jadwal lain: Bypass, giliran, cabang, dan server yang mati. */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { BIN } from "./fixtures/griphub.ts";
import { call, done, list, rumah, save, soon, talk, users } from "./fixtures/jadwal.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";

suite("pesan terjadwal bersama yang lain", { concurrency: 3 }, () => {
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
