/** Batas 50 kredit per chat: berlaku tanpa diatur, terlihat sejak awal, dan benar-benar menghentikan agent. */

import { mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { balanceText, raisedLimit, raiseLabel } from "../packages/cli/src/messages.ts";
import { ENTRY } from "../packages/cli/src/agent/entries.ts";
import { Bench } from "./fixtures/griphub.ts";
import type { MockOptions } from "./fixtures/mock-router.ts";
import { type Script, scripted } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

after(selesai);

const MODEL = "gpt-6.1-terra";
/** Setiap permintaan sekitar 0,9 kredit, jadi 50 kredit tercapai dalam puluhan permintaan. */
const mahal = (scripts: Script[], o: MockOptions = {}): MockOptions => ({ hiddenInput: { [MODEL]: 600_000 }, reply: scripted(scripts), balance: 500, limit: 1e6, ...o });
const cari = (n: number, tag: string) => Array.from({ length: n }, (_, i) => ({ tool: call("find", { pattern: `${tag}${i}` }) }));

async function skrip(o: MockOptions, args: string[], setting: Record<string, unknown> = {}) {
	const b = await Bench.start(o);
	try {
		b.setting({ verify: false, sandbox: false, ...setting });
		const r = await b.run(["-p", "kerja", "--json", "--model", MODEL, ...args], { GRIPHUB_TEST_PACE: "0.01" });
		const all = r.stdout.trim().split("\n").map((l) => JSON.parse(l));
		return { code: r.code, stderr: r.stderr, start: all.find((e) => e.type === "session.started"), end: all.at(-1), spent: b.mock.spent, requests: b.mock.calls.length };
	} finally {
		await b.stop();
	}
}

describe("berhenti di 50 kredit tanpa diatur", { concurrency: 3 }, () => {
	test("akun baru, satu agent", async () => {
		const r = await skrip(mahal([[/kerja/, [...cari(100, "f"), { text: "Beres." }]]]), []);
		assert.equal(r.start.credit_limit, 50);
		assert.deepEqual([r.code, r.end.status, r.end.reason], [5, "credits_exhausted", "credit_limit"], r.stderr.slice(-500));
		assert.ok(r.spent <= 50 + 1e-9 && r.spent > 45, String(r.spent));
		assert.match(r.stderr, /--max-credits/);
	});

	test("akun baru, dengan tiga subagent bersamaan berkali-kali", async () => {
		// Subagent yang hanya membaca memilih model termurah; yang ini memakai model chatnya.
		const agents = (round: number) => ({ tools: [1, 2, 3].map((n) => call("subagent", { title: `T${round}${n}`, task: `TUGAS ${round}-${n}`, profile: "full" })) });
		const r = await skrip(mahal([[/^kerja/, [...Array.from({ length: 10 }, (_, i) => agents(i)), { text: "Beres." }]], [/^TUGAS/, [...cari(50, "s"), { text: "Laporan." }]]]), []);
		assert.deepEqual([r.code, r.end.status, r.end.reason], [5, "credits_exhausted", "credit_limit"], r.stderr.slice(-500));
		assert.ok(r.spent <= 50 + 1e-9 && r.spent > 40, String(r.spent));
		assert.ok(r.end.agent_credits > 25, `sebagian besar dipakai subagent: ${r.end.agent_credits}`);
	});

	test("yang memilih tanpa batas tetap tanpa batas, dan --max-credits tetap menang", async () => {
		const free = await skrip(mahal([[/kerja/, [...cari(70, "f"), { text: "Beres." }]]]), [], { sessionLimit: 0 });
		assert.equal(free.start.credit_limit, 0);
		assert.deepEqual([free.code, free.end.status], [0, "completed"], free.stderr.slice(-500));
		assert.ok(free.spent > 50, String(free.spent));
		const own = await skrip(mahal([[/kerja/, [...cari(70, "f"), { text: "Beres." }]]]), ["--max-credits", "5"]);
		assert.equal(own.start.credit_limit, 5);
		assert.equal(own.code, 5);
		assert.ok(own.spent <= 5 + 1e-9, String(own.spent));
	});
});

test("batas milik chatnya: chat baru kembali ke bawaan, chat lama membawa batasnya sendiri", async () => {
	replies(() => ({ text: "ok" }));
	const b = await mesin();
	const { engine: e } = b;
	assert.equal(e.budget.limit("session"), 50);
	await e.send("halo");
	e.setChatLimit(0);
	const first = e.session.sessionManager.getSessionFile()!;
	await e.open({ kind: "new" });
	assert.equal(e.budget.limit("session"), 50, "tanpa batas di chat sebelumnya tidak terbawa");
	await e.send("halo");
	e.setChatLimit(120);
	const second = e.session.sessionManager.getSessionFile()!;
	await e.open({ kind: "file", path: first });
	assert.equal(e.budget.limit("session"), 0);
	await e.open({ kind: "file", path: second });
	assert.equal(e.budget.limit("session"), 120);
	await b.close();
});

test("chat lama yang sudah memakai lebih dari 50 bertanya sekali, lalu lanjut dengan ruang baru", async () => {
	replies(() => ({ text: "ok" }));
	const asked: { state: string; used: number; limit: number }[] = [];
	const b = await mesin({
		budget: async (c) => {
			asked.push(c);
			return { action: "raise", to: raisedLimit(c, 50) };
		},
	});
	const { engine: e } = b;
	await e.send("halo");
	// Pemakaian dari versi yang belum punya batas bawaan.
	e.session.sessionManager.appendCustomEntry(ENTRY.cost, { v: 1, model: "gpt-5.6-luna", request: 1, estimate: null, credits: 299 });
	await e.open({ kind: "file", path: e.session.sessionManager.getSessionFile()! });
	assert.equal(e.budget.limit("session"), 50);
	await e.send("lanjut");
	assert.equal(e.session.getLastAssistantText(), "ok");
	await e.send("lagi");
	assert.deepEqual(asked.map((c) => [c.state, Math.round(c.used), c.limit]), [["stop", 299, 50]]);
	assert.equal(e.budget.limit("session"), 350);
	await b.close();
});

test("tambahan yang ditawarkan kartu", () => {
	const at = (used: number, limit: number, next = 0) => ({ state: "stop" as const, scope: "session" as const, used, limit, next });
	assert.equal(raisedLimit(at(45, 50), 50), 100);
	assert.equal(raisedLimit(at(95, 100), 50), 150);
	// Batas kecil yang dipilih sendiri tidak melonjak ke bawaannya.
	assert.equal(raisedLimit(at(5, 5), 50), 10);
	assert.equal(raisedLimit(at(5, 5), 0), 10);
	assert.equal(raisedLimit(at(299, 50, 0.5), 50), 350);
	assert.equal(raisedLimit(at(40, 50, 70), 50), 150);
	// Batas yang sangat kecil dihitung langsung, bukan dinaikkan satu per satu.
	assert.ok(raisedLimit(at(50, 1e-9), 50) > 50);
	assert.equal(raiseLabel(at(45, 50), 100, "id"), "Tambah 50 kredit");
	assert.equal(raiseLabel(at(299, 50), 350, "id"), "Lanjut dengan batas lebih tinggi");
	assert.equal(balanceText(at(45, 50), 100, 200, "id"), "Saldo 200.");
	assert.equal(balanceText(at(45, 50), 100, 5, "id"), "Saldo 5, jadi saldo habis sebelum batas barunya.");
});

describe("terlihat sejak awal chat", { concurrency: 2 }, () => {
	test("batasnya tertulis di pembuka dan di baris bawah, juga di chat baru setelah batasnya dimatikan", (t) =>
		withTui([[/./, [{ text: "Oke." }]]], {}, async (u) => {
			t.diagnostic(await u.see(/Batas chat ini 50 kredit: agent\s+bertanya\s+di\s+90%[\s\S]*sesi 0\/50/));
			await u.say("/limit 0");
			await u.see("Chat ini tanpa batas kredit.");
			await u.say("halo");
			await u.see("Oke.");
			await u.say("/new");
			await u.see(/Batas chat ini 50 kredit[\s\S]*sesi 0\/50/);
		}));

	test("saldo terkecil sama dengan batasnya, dan itu disebut", (t) =>
		withTui({ balance: 50, reply: scripted([[/./, [{ text: "Oke." }]]]) }, {}, async (u) => {
			t.diagnostic(await u.see(/Batas chat ini 50 kredit dan\s+saldomu\s+50,\s+jadi\s+satu\s+chat\s+bisa\s+memakai\s+seluruh\s+saldomu/));
		}));
});
