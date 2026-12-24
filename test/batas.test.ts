/** Batas harian bersama, kunci dan setelan yang dimuat ulang, dan percaya folder lewat host (potongan 1.3 dan 1.4). */

import { mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Budget, saveSettings, storeKey, trustContent } from "@griphub-code/core";
import { openFolder } from "../packages/cli/src/folder.ts";
import { ERR, MOCK_KEY } from "./fixtures/mock-router.ts";

after(selesai);

describe("anggaran bersama", () => {
	test("pemakaian proses lain hanya memakan batas harian, dan hilang setelah server menghitungnya", () => {
		const b = new Budget({ session: 5, daily: 10 });
		b.addOutside(9.5, 1_000);
		assert.equal(b.used("session"), 0);
		assert.equal(b.check(1).state, "over");
		b.addOutside(-9, 1_000);
		assert.equal(b.check(1).state, "ok");
		b.addOutside(8, 50_000);
		// Angka server dari sebelum pemakaian itu belum memuatnya.
		b.setToday(2, 0, 40_000);
		assert.equal(b.used("daily"), 10);
		b.setToday(10, 0, 70_000);
		assert.equal(b.used("daily"), 10);
	});

	test("angka server dari simpanan tidak menghapus pemakaian sesudahnya", () => {
		const b = new Budget({ session: 0, daily: 10 });
		b.spend(3, 5_000);
		b.setToday(1, 0, 4_000);
		assert.equal(b.used("daily"), 4);
		b.correct(3, 2, 6_000);
		assert.equal(b.used("daily"), 3);
		b.setToday(3, 0, 7_000);
		assert.equal(b.used("daily"), 3);
		// Perilaku lama tanpa waktu tetap sama.
		b.spend(1);
		b.setToday(4, 0.5);
		assert.equal(b.used("daily"), 4.5);
	});

	test("dua proses menghormati satu batas harian", async (t) => {
		const start = (limit: number) => {
			const p = fork(fileURLToPath(new URL("./fixtures/anak-batas.ts", import.meta.url)), [String(limit)], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
			t.after(() => p.kill());
			const got: any[] = [];
			p.on("message", (m) => void got.push(m));
			const wait = async (ok: (m: any) => boolean) => {
				for (const end = Date.now() + 30_000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
					const i = got.findIndex(ok);
					if (i >= 0) return got.splice(i, 1)[0];
				}
				throw new Error("proses anak diam");
			};
			return { p, got, wait };
		};
		// Dihitung dulu berapa satu giliran, lalu batasnya dibuat cukup untuk satu saja.
		const probe = start(0);
		await probe.wait((m) => m.ready);
		probe.p.send({ send: true });
		const one = (await probe.wait((m) => m.done)).used as number;
		assert.ok(one > 0);
		probe.p.send({ bye: true });

		const [a, b] = [start(one), start(one)];
		a.p.on("message", (m: any) => m.spent !== undefined && b.p.send({ outside: m.spent }));
		b.p.on("message", (m: any) => m.spent !== undefined && a.p.send({ outside: m.spent }));
		await Promise.all([a.wait((m) => m.ready), b.wait((m) => m.ready)]);
		a.p.send({ send: true });
		assert.equal((await a.wait((m) => m.done)).stopped, null);
		b.p.send({ send: true });
		assert.equal((await b.wait((m) => m.asked)).state, "stop");
		assert.equal((await b.wait((m) => m.done)).stopped, "budget");
		// Batas dinaikkan di satu tempat berlaku di sini juga.
		b.p.send({ limit: one * 4 });
		b.p.send({ send: true });
		assert.equal((await b.wait((m) => m.done)).stopped, null);
		for (const x of [a, b]) x.p.send({ bye: true });
		await Promise.all([a, b, probe].map((x) => x.p.exitCode ?? new Promise((r) => x.p.once("exit", r))));
	});
});

test("login ulang dan setelan dari proses lain langsung terpakai", async () => {
	replies(() => ({ text: "ok" }));
	const b = await mesin();
	const { s } = b.engine;
	// Kunci dari environment dipilih untuk proses ini saja.
	assert.deepEqual(s.reload(), { key: false, settings: false });
	s.setKey(null);
	assert.equal(s.reload().key, false);
	storeKey(s.paths.credentials, "kunci-lama-yang-ditolak", null);
	assert.equal(s.reload().key, true);
	storeKey(s.paths.credentials, MOCK_KEY, null);
	assert.deepEqual(s.reload(), { key: true, settings: false });
	assert.equal(s.key(), MOCK_KEY);
	await saveSettings(s.paths.settings, { dailyLimit: 7, model: "kimi-k3", verifyRounds: 1 });
	assert.deepEqual(s.reload(), { key: false, settings: true });
	b.engine.applySettings(s.settings);
	assert.equal(b.engine.budget.limit("daily"), 7);
	assert.equal(b.engine.settings.verifyRounds, 1);
	assert.equal(b.engine.currentModel(), "gpt-5.6-luna", "model chat ini tidak ikut berubah");
	await b.engine.send("halo");
	assert.equal(b.engine.session.getLastAssistantText(), "ok");
	await b.close();
});

test("galat membawa kode, bukan hanya kalimat", async () => {
	replies(() => ({ error: ERR.badKey as any }));
	const b = await mesin();
	await b.engine.send("halo");
	const turn = () => (b.events.findLast((e) => e.type === "turn") as any).summary;
	assert.equal(turn().error.kind, "invalid_key");
	b.engine.settings = { ...b.engine.settings, blockedModels: b.engine.catalog().map((m) => m.id) };
	await b.engine.setModel("auto");
	await b.engine.send("halo");
	assert.equal(turn().error.code, "no_model");
	await assert.rejects(b.engine.setModel("tidak-ada"), (e: any) => e.code === "unknown_model");
	await b.close();
});

test("percaya folder ditanyakan lewat host, dan diputus berarti belum diputuskan", async () => {
	const b = await mesin();
	const s = b.engine.s;
	const project = join(b.data, "..", "dari-luar");
	mkdirSync(join(project, ".griphub-code"), { recursive: true });
	writeFileSync(join(project, ".griphub-code", "settings.json"), JSON.stringify({ thinking: "max", model: "kimi-k3" }));
	const asked: boolean[] = [];
	const open = (say: boolean | null) => openFolder(s, project, s.settings, { ask: async (_c, changed) => (asked.push(changed), say) });
	assert.equal((await open(null)).trusted, false);
	assert.equal((await open(null)).settings.thinking, "medium");
	assert.equal(asked.length, 2, "tanpa jawaban, ditanyakan lagi");
	assert.equal((await open(true)).settings.thinking, "max");
	assert.equal((await open(false)).trusted, true, "sudah dijawab, tidak ditanyakan lagi");
	writeFileSync(join(project, ".griphub-code", "settings.json"), JSON.stringify({ thinking: "low" }));
	assert.equal((await open(false)).trusted, false);
	assert.deepEqual(asked, [false, false, false, true]);
	assert.equal((await open(true)).trusted, false, "penolakan juga diingat");
	assert.ok(trustContent(project));
	await b.close();
});
