/** Angka batas yang dipilih pengguna benar-benar berlaku: satu di bawahnya jalan, satu di atasnya ditolak. */

import { type Bangku, mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { COMMAND_TIMEOUT_S, MAX_TOOL_CALLS, RunGuard } from "@griphub-code/core";
import { MAX_ASKS } from "../packages/cli/src/agent/ask.ts";
import { MAX_AUTO_TURNS, MAX_JOBS } from "../packages/cli/src/agent/jobs.ts";
import { MAX_MCP_TOOLS } from "../packages/cli/src/agent/mcp.ts";
import { MAX_AGENT_CALLS, MAX_AGENTS, MAX_BACKGROUND } from "../packages/cli/src/agent/subagents.ts";
import { MAX_SEARCHES } from "../packages/cli/src/agent/web.ts";
import { conversation } from "./fixtures/scenario.ts";

after(selesai);

const SERVER = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));
const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const many = (n: number, f: (i: number) => ReturnType<typeof call>) => Array.from({ length: n }, (_, i) => f(i));
const results = (b: Bangku) => b.entries().flatMap((e) => (e.message?.role === "toolResult" ? [e.message.content.map((c: any) => c.text ?? "").join("\n") as string] : []));

test("angkanya yang diminta", () => {
	assert.deepEqual(
		{ MAX_TOOL_CALLS, COMMAND_TIMEOUT_S, MAX_AGENT_CALLS, MAX_AGENTS, MAX_BACKGROUND, MAX_JOBS, MAX_AUTO_TURNS, MAX_SEARCHES, MAX_ASKS, MAX_MCP_TOOLS },
		{ MAX_TOOL_CALLS: 9_999, COMMAND_TIMEOUT_S: 3_600, MAX_AGENT_CALLS: 1_000, MAX_AGENTS: 10, MAX_BACKGROUND: 10, MAX_JOBS: 5, MAX_AUTO_TURNS: 30, MAX_SEARCHES: 100, MAX_ASKS: 100, MAX_MCP_TOOLS: 1_000 },
	);
});

// Seluruhnya makan hampir satu menit, jadi di CI cukup sampai jauh melewati batas lama; hitungannya diuji di bawah.
const STEPS = process.env.CI ? 999 : 9_999;
test(`${STEPS} langkah agent utama dijalankan semua${process.env.CI ? "" : ", dan yang ke-10.000 ditolak"}`, { timeout: 240_000 }, async () => {
	const each = STEPS / 9;
	replies((c) => {
		const { rounds } = conversation(c.body);
		if (rounds < 9) return { tools: many(each, (i) => call("find", { pattern: `tiada-${rounds}-${i}` })) };
		return rounds === 9 ? { tool: call("find", { pattern: "satu lagi" }) } : { text: "beres" };
	});
	const b = await mesin();
	await b.engine.send("mulai");
	const all = results(b);
	assert.equal(all.length, STEPS + 1);
	assert.equal(all.slice(0, STEPS).filter((x) => /limit|Refused/i.test(x)).length, 0);
	if (!process.env.CI) assert.match(all[STEPS]!, /limit/i);
	assert.equal(b.engine.session.getLastAssistantText(), "beres");
	await b.close();
});

test("penghitungnya: 9.999 boleh, berikutnya ditolak lalu dihentikan", () => {
	const g = new RunGuard();
	for (let i = 0; i < 9_999; i++) assert.equal(g.before("find", { i }), "ok");
	assert.equal(g.before("find", { i: -1 }), "limit");
});

test("1.000 langkah subagent dijalankan semua, yang ke-1.001 ditolak, dan laporan panjangnya sampai utuh", { timeout: 120_000 }, async () => {
	const report = Array.from({ length: 3_000 }, (_, i) => `baris laporan ${i} ${"y".repeat(60)}`).join("\n");
	let seen: string[] = [];
	replies((c) => {
		const { rounds, system, results: got } = conversation(c.body);
		if (!/You are a subagent/.test(system)) return rounds === 0 ? { tool: call("subagent", { title: "Cari", profile: "read", task: "cari semuanya" }) } : { text: "beres" };
		// Permintaan menutup datang sebagai pesan baru, jadi sesudahnya laporannya yang ditulis.
		if (/Do not call any more tools/.test(JSON.stringify(c.body))) return { text: report };
		seen = got;
		if (rounds < 4) return { tools: many(250, (i) => call("find", { pattern: `tiada-${rounds}-${i}` })) };
		return rounds === 4 ? { tool: call("find", { pattern: "satu lagi" }) } : { text: report };
	});
	const b = await mesin();
	await b.engine.send("mulai");
	assert.equal(seen.length, 1_000);
	assert.equal(seen.filter((x) => /limit|Refused|closed/i.test(x)).length, 0);
	const view = b.events.findLast((e) => e.type === "agent") as any;
	assert.deepEqual([view.agent.state, view.agent.why], ["partial", "calls"], "yang ke-1.001 yang menutupnya");
	assert.ok(results(b)[0]!.includes(report), "laporannya tidak dipotong");
	await b.close();
});

test("agent boleh bertanya 100 kali dalam satu giliran", async () => {
	replies((c) => {
		const { rounds } = conversation(c.body);
		return rounds < 11 ? { tools: many(rounds < 10 ? 10 : 1, (i) => call("ask", { questions: [{ question: `Soal ${rounds}-${i}?`, options: [{ label: "A", description: "" }, { label: "B", description: "" }] }] })) } : { text: "beres" };
	});
	let shown = 0;
	const b = await mesin({ question: async (q) => (shown++, { answers: q.map(() => ({ picked: [0] })) }) });
	await b.engine.send("mulai");
	assert.equal(shown, 100);
	assert.match(results(b)[100]!, /already asked 100 times/);
	await b.close();
});

test("100 pencarian web dalam satu giliran", { timeout: 60_000 }, async () => {
	let sent = 0;
	replies((c) => {
		if (c.body.tools?.some((t: any) => t.type === "web_search")) return sent++, { text: "Hasil." };
		const { rounds } = conversation(c.body);
		return rounds < 11 ? { tools: many(rounds < 10 ? 10 : 1, (i) => call("web_search", { query: `kabar ${rounds}-${i}` })) } : { text: "beres" };
	});
	const b = await mesin();
	await b.engine.send("mulai");
	const all = results(b);
	assert.equal(all.length, 101);
	assert.equal(all.filter((x) => /limit of 100 web searches/.test(x)).length, 1);
	assert.ok(sent >= 100, String(sent));
	await b.close();
});

test("lima pekerjaan latar jalan bersamaan, yang keenam ditolak", async () => {
	replies((c) => (conversation(c.body).rounds === 0 ? { tools: many(6, (i) => call("job", { action: "start", title: `Kerja ${i}`, command: `sleep 3${i}` })) } : { text: "beres" }));
	const b = await mesin({ permission: async () => ({ choice: "once" }) });
	await b.engine.send("mulai");
	assert.equal(b.engine.jobs.active.length, 5);
	assert.match(results(b)[5]!, /Already 5 jobs are running/);
	await b.close();
});

test("agent dipanggil kerja latar 30 kali beruntun tanpa pesan pengguna, lalu berhenti", { timeout: 60_000 }, async () => {
	let jobs = 0;
	replies((c) => {
		const last = c.body.input?.at(-1) ?? c.body.messages?.at(-1);
		const after = /function_call_output|tool/.test(String(last?.type ?? last?.role));
		// Sekali, pekerjaannya selesai selagi agent masih menjawab: kabarnya masuk ke giliran itu juga, bukan giliran baru.
		if (after) return { text: "tunggu", ...(jobs === 5 && { delayMs: 400 }) };
		jobs++;
		return { tool: call("job", { action: "start", title: `Kerja ${jobs}`, command: `echo ${jobs}` }) };
	});
	const b = await mesin({ permission: async () => ({ choice: "once" }) });
	await b.engine.send("mulai");
	await b.until("berhenti sendiri", () => b.events.some((e) => e.type === "notice" && e.code === "auto_turns"));
	await new Promise((r) => setTimeout(r, 700));
	assert.ok(jobs > 31, "kabar yang datang di tengah giliran ikut dijawab di giliran itu");
	assert.equal(b.events.filter((e) => e.type === "turn").length, 31, "satu dari pengguna, tiga puluh dari kerja latar");
	await b.close();
});

test("1.000 tool MCP ditawarkan, dan panggilan yang tidak pernah dijawab diputus tombol berhenti", { timeout: 60_000 }, async () => {
	let names: string[] = [];
	replies((c) => {
		names = (c.body.tools ?? []).map((t: any) => String(t.name ?? t.function?.name)).filter((n: string) => n.startsWith("mcp__"));
		const { user, rounds } = conversation(c.body);
		return user === "mulai" && rounds === 0 ? { tool: call("mcp__uji__cuaca", { kota: "Bandung" }) } : { text: "beres" };
	});
	const b = await mesin({ mcp: async () => "once" }, { mcp: [SERVER, "--banyak", "--gantung"] });
	await b.engine.mcp.start();
	const run = b.engine.send("mulai");
	await b.until("dipanggil", () => names.length > 0);
	await new Promise((r) => setTimeout(r, 1_500));
	assert.equal(names.length, 1_000);
	assert.equal(b.engine.busy, true, "tidak ada batas waktu yang memutusnya");
	const at = Date.now();
	await b.engine.abort();
	await run;
	assert.ok(Date.now() - at < 5_000);
	await b.engine.send("lanjut");
	assert.equal(b.engine.session.getLastAssistantText(), "beres");
	await b.close();
});

test("tanya saat giliran boros bisa dimatikan", async () => {
	const go = async (askCostly: boolean) => {
		replies((c) => (conversation(c.body).rounds < 2 ? { tool: call("bash", { command: `ls ${conversation(c.body).rounds}` }), usage: { input: 3_000_000, output: 1_000 } } : { text: "beres" }));
		let asked = 0;
		const b = await mesin({ brake: async () => (asked++, "stop"), budget: async () => ({ choice: "continue" }) as any }, { settings: { askCostly, sessionLimit: 0 }, limit: { session: 0 } });
		writeFileSync(join(b.project, "a.txt"), "a");
		(b.engine as any).turnCosts = [0.01, 0.01, 0.01];
		await b.engine.send("mulai");
		const last = b.engine.session.getLastAssistantText();
		await b.close();
		return [asked, last === "beres"];
	};
	assert.deepEqual(await go(true), [1, false]);
	assert.deepEqual(await go(false), [0, true]);
});
