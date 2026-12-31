/** Setiap pertanyaan bisa diputus dari luar (potongan 1.3): tampilannya boleh tidak pernah menjawab, dan mesin tetap jalan. */

import { mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { listReminders, showWib } from "../packages/cli/src/reminders.ts";
import type { EngineHost } from "../packages/cli/src/agent/engine.ts";
import { png } from "./fixtures/png.ts";
import { conversation } from "./fixtures/scenario.ts";
import { ERR, type MockReply } from "./fixtures/mock-router.ts";

after(selesai);

const call = (name: string, args: Record<string, unknown>): MockReply => ({ tool: { name, arguments: args } });
const SERVER = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));

interface Kasus {
	first: MockReply;
	mode?: "ask_all" | "plan";
	settings?: Record<string, unknown>;
	limit?: { session?: number };
	before?: (b: Awaited<ReturnType<typeof mesin>>) => void | Promise<void>;
	after?: (b: Awaited<ReturnType<typeof mesin>>) => void;
	mcp?: boolean;
}
type Kind = Exclude<keyof EngineHost, "event" | "errorText" | "limitText" | "termsText" | "noModelText">;

const CASES: Record<Kind, Kasus> = {
	permission: { first: call("bash", { command: "touch jadi.txt" }), mode: "ask_all", after: (b) => assert.equal(existsSync(join(b.project, "jadi.txt")), false) },
	budget: { first: { text: "tidak sampai" }, limit: { session: 0.000001 } },
	loop: { first: call("bash", { command: "ls" }) },
	plan: { first: call("present_plan", { plan: "1. Ubah berkas" }), mode: "plan", after: (b) => assert.notEqual(b.engine.mode, "plan") },
	question: { first: call("ask", { questions: [{ question: "Backup kunci ikut?", header: "Kunci", options: [{ label: "Ikut", description: "Perlu passphrase" }, { label: "Tidak pernah", description: "Paling aman", recommended: true }] }] }) },
	site: { first: call("web_fetch", { url: "https://baru.example.com/a" }) },
	mcp: { first: call("mcp__uji__catat", { isi: "x" }), mcp: true },
	secret: { first: call("bash", { command: "cat catatan.txt" }), before: (b) => writeFileSync(join(b.project, "catatan.txt"), "token ghp_abcdefghijklmnopqrstuvwxyz0123456789\n") },
	vision: { first: call("read", { path: "a.png" }), settings: { model: "glm-5.2" }, before: (b) => writeFileSync(join(b.project, "a.png"), png()) },
	brake: { first: { ...call("bash", { command: "ls" }), usage: { input: 3_000_000, output: 1_000 } }, before: (b) => void ((b.engine as any).turnCosts = [0.01, 0.01, 0.01]) },
	remember: { first: call("remember", { fact: "Pakai pnpm", scope: "user" }) },
	remind: { first: call("remind", { text: "cek PR", at: showWib(Date.now() + 86_400_000) }), after: (b) => assert.deepEqual(listReminders(b.data), []) },
	automation: {
		first: call("automation", { name: "Tes malam", task: "jalankan tes", repeat: "daily", at: "02:00" }),
		// Menyimpan tanpa jawaban akan terlihat sebagai panggilan ketiga.
		before: (b) => void ((b.engine as any).automations = async (m: any) => {
			if (m.save && !m.dry) throw new Error("tersimpan tanpa disetujui");
			return { ok: true, data: m.dry ? { ...m.save, id: "j_1", name: "Tes malam", perDay: null, allow: [], next: Date.now() } : { items: [], custom: false, bypass: false, credits: 10, minutes: 30 } };
		}),
	},
	tests: {
		first: call("write", { path: "a.js", content: "module.exports = 1\n" }),
		settings: { verify: true },
		before: (b) => writeFileSync(join(b.project, "package.json"), JSON.stringify({ scripts: { test: "node -e 0" } })),
		after: (b) => assert.equal(b.events.some((e) => e.type === "tests" && e.state === "running"), false),
	},
	empty: { first: { error: ERR.noCredits as any } },
};

for (const [kind, k] of Object.entries(CASES) as [Kind, Kasus][]) {
	test(`${kind}: diputus dengan Hentikan, lalu chatnya bisa dilanjutkan`, async () => {
		replies((c) => {
			const { user, rounds } = conversation(c.body);
			if (user !== "mulai") return { text: "lanjut beres" };
			return kind === "loop" || kind === "brake" || rounds === 0 ? k.first : { text: "sudah" };
		});
		const signals: (AbortSignal | undefined)[] = [];
		// Tampilan yang tidak pernah menjawab, untuk semua jenis.
		const silent = (...args: unknown[]) => {
			signals.push(args.findLast((a) => a instanceof AbortSignal) as AbortSignal | undefined);
			return new Promise<never>(() => {});
		};
		const b = await mesin(
			{ [kind]: silent },
			{ ...(k.mode && { mode: k.mode }), settings: k.settings ?? {}, ...(k.limit && { limit: k.limit }), ...(k.mcp && { mcp: [SERVER] }) },
		);
		await k.before?.(b);
		if (k.mcp) await b.engine.mcp.start();
		const run = b.engine.send("mulai", [], "steer", "mulai", [{ ref: "m" }]);
		await b.until("ditanya", () => signals.length === 1);
		assert.equal(signals[0]?.aborted, false, "tampilan menerima tanda berhentinya");
		await b.engine.abort();
		await run;
		assert.equal(signals[0]!.aborted, true);
		await b.until("diam", () => !b.engine.busy);
		k.after?.(b);
		// Batasnya memang masih tercapai; yang diuji adalah mesinnya masih menerima pesan.
		if (kind === "budget") b.engine.budget.setLimit("session", 0);
		if (kind === "brake") (b.engine as any).turnCosts = [];
		await b.engine.send("lanjut");
		assert.equal(b.engine.session.getLastAssistantText(), "lanjut beres");
		assert.equal(signals.length, 1);
		await b.close();
	});
}

test("diputus tanpa jawaban tidak diingat sebagai jawaban: pertanyaannya muncul lagi", async () => {
	replies((c) => (conversation(c.body).rounds === 0 ? call("bash", { command: "cat catatan.txt" }) : { text: "ok" }));
	let asked = 0;
	const b = await mesin({ secret: () => (++asked === 1 ? new Promise<never>(() => {}) : Promise.resolve("send")) });
	writeFileSync(join(b.project, "catatan.txt"), "token ghp_abcdefghijklmnopqrstuvwxyz0123456789\n");
	const run = b.engine.send("satu");
	await b.until("ditanya", () => asked === 1);
	await b.engine.abort();
	await run;
	assert.ok(!JSON.stringify(b.entries()).includes("ghp_abcdefghijklmnopqrstuvwxyz"), "yang diputus disamarkan");
	await b.engine.send("dua");
	assert.equal(asked, 2);
	await b.close();
});

test("menghentikan satu subagent yang sedang meminta izin tidak menghentikan giliran utamanya", async () => {
	replies((c) => {
		const { user, rounds } = conversation(c.body);
		if (user === "mulai") return rounds === 0 ? call("subagent", { title: "Kecil", profile: "full", task: "ubah sesuatu" }) : { text: "utama selesai" };
		return call("bash", { command: "touch dari-agent.txt" });
	});
	let asked = 0;
	const b = await mesin({ permission: () => (asked++, new Promise<never>(() => {})) }, { mode: "ask_all" });
	const run = b.engine.send("mulai");
	await b.until("subagent bertanya", () => asked === 1);
	b.engine.agents.kill(b.engine.agents.active[0]!);
	await run;
	const turn: any = b.events.findLast((e) => e.type === "turn");
	assert.equal(turn.summary.aborted, false);
	assert.equal(b.engine.session.getLastAssistantText(), "utama selesai");
	assert.equal(existsSync(join(b.project, "dari-agent.txt")), false);
	// M9: jawabannya tercatat apa adanya, dengan tanda bahwa ini milik subagent.
	assert.deepEqual(b.events.flatMap((e) => (e.type === "decision" ? [[e.answer, e.agent === true]] : [])), [["asked", false], ["denied", true]]);
	await b.close();
});

test("situs yang ditolak untuk subagent tercatat ditolak", async () => {
	replies((c) => {
		const { user, rounds } = conversation(c.body);
		if (user === "mulai") return rounds === 0 ? call("subagent", { title: "Cari", profile: "read", task: "buka situsnya" }) : { text: "ok" };
		return rounds === 0 ? call("web_fetch", { url: "https://baru.example.com/b" }) : { text: "laporan" };
	});
	const b = await mesin({ site: async () => "deny" });
	await b.engine.send("mulai");
	assert.deepEqual(b.events.flatMap((e) => (e.type === "decision" ? [[e.answer, e.agent === true]] : [])), [["asked", true], ["denied", true]]);
	await b.close();
});

test("chat dibuka lagi: giliran sebelumnya tetap menjadi pembanding biaya", async () => {
	replies((c) => {
		const { user, rounds } = conversation(c.body);
		return user === "mahal" && rounds === 0 ? { ...call("bash", { command: "ls" }), usage: { input: 60_000_000, output: 1_000 } } : { text: "ok" };
	});
	const asked: [number, number][] = [];
	const b = await mesin({ brake: (spent: number, average: number) => (asked.push([spent, average]), Promise.resolve("stop")) });
	for (const x of ["satu", "dua", "tiga"]) await b.engine.send(x);
	await b.until("biayanya pasti", () => !b.engine.unsettled);
	const before = [...(b.engine as any).turnCosts] as number[];
	await b.engine.open({ kind: "file", path: b.engine.session.sessionManager.getSessionFile()! });
	const after = (b.engine as any).turnCosts as number[];
	assert.equal(after.length, 3);
	assert.ok(after.every((x) => x > 0));
	assert.equal(before.length, 3);
	await b.engine.send("mahal");
	assert.equal(asked.length, 1);
	assert.ok(asked[0]![0] > asked[0]![1] * 5);
	await b.close();
});
