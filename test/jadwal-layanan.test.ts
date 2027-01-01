/** Pesan terjadwal di layanan sungguhan: dikirim, dibatasi, dan izinnya. */

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { call, done, list, rumah, save, soon, talk, users } from "./fixtures/jadwal.ts";
import { wait } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";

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

	test("server MCP yang tidak pernah menjawab: dilewati, dikabarkan, dan jadwalnya tetap jalan lagi", async (t) => {
		const r = await rumah(t, (c) => {
			const { rounds, results } = conversation(c.body);
			// Servernya menyala di latar, jadi tool-nya bisa menyusul beberapa saat setelah gilirannya mulai.
			if (!(c.body.tools ?? []).some((x: any) => (x.name ?? x.function?.name) === "mcp__cuaca__cuaca")) return { tool: call("find", { pattern: `tunggu-${rounds}` }), delayMs: 100 };
			const last = results.at(-1) ?? "";
			return /did not answer/.test(last) ? { text: "Selesai tanpa cuaca." } : { tool: call("mcp__cuaca__cuaca", { kota: "Bandung" }) };
		}, {
			limits: { bypass: true } as any, env: { GRIPHUB_TEST_MCP: "500" },
			before: (b) => writeFileSync(join(b.data, "mcp.json"), JSON.stringify({ mcpServers: { cuaca: { command: process.execPath, args: [join(import.meta.dirname, "fixtures/mcp-server.mjs"), "--gantung"] } } })),
		});
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, name: "Pagi", perm: "bypass", when: { kind: "daily", time: "02:00" } });
		for (const n of [1, 2]) {
			await a.request({ t: "schedule.do", sched: s.id, do: "run" });
			await r.until(`kabar ${n}`, () => a.notices.filter((x) => x.code === "schedule_stalled").length === n);
			await done(r, a, s.id, "ok");
		}
		assert.match(a.notices.at(-1)!.text, /Otomasi Pagi: server MCP cuaca tidak menjawab selama 1 jam[\s\S]*Jadwal berikutnya tetap jalan/);
		const [x] = await list(a);
		assert.deepEqual([x.on, x.fails, x.last.stalled], [true, 0, ["cuaca"]]);
		assert.match(x.stalled.text, /langkahnya dilewati/);
		assert.equal(x.stalled.at, x.last.at);
		const c = await a.open(x.last.chat);
		await r.quiet(a, c);
		assert.ok(c.view().some((e) => e.v.some((v) => v.k === "text" && v.md === "Selesai tanpa cuaca.")));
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
});
