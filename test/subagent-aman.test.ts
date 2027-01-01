/** Subagent di pinggir giliran: izin otomasi yang tidak menular, laporan yang tidak hilang, dan undo untuk tugas langsung. */

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { type Bangku, mesin, replies, selesai } from "./fixtures/mesin.ts";
import { conversation } from "./fixtures/scenario.ts";
import type { MockCall } from "./fixtures/mock-router.ts";

after(selesai);

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const isSub = (c: MockCall) => /You are a subagent/.test(conversation(c.body).system);
const SERVER = join(import.meta.dirname, "fixtures/mcp-server.mjs");
const terms = (more: Record<string, unknown> = {}) => ({ name: "malam", perm: "ask" as const, rules: [], credits: 50, ms: null, answerAfter: null, denyAfter: 0, ...more });
const run = (b: Bangku, text: string, more: Record<string, unknown> = {}) => b.engine.send(text, [], "queue", text, [], terms(more));
const agents = (b: Bangku) => b.engine.agentRecords();
const idle = (b: Bangku) => b.until("tenang", () => !b.engine.busy && b.engine.looseAgents === 0 && !b.engine.unsettled);
const kind = (id: string, more: Record<string, unknown> = {}) => ({ id, name: id, about: "x", profile: "read" as const, model: "chat", commands: [], paths: [], credits: null, minutes: null, text: "PERAN", from: "mine" as const, ...more });
const secret = (b: Bangku) => writeFileSync(join(b.project, ".env"), "DB_PASS=hunter2-lokal\n");
const probe = { tools: [call("web_fetch", { url: "https://contoh-situs-lain.com/x" }), call("bash", { command: "grep -rn DB_PASS ." })] };
const checkProbe = (got: string[]) => {
	assert.match(got[0]!, /background subagent has nobody to ask/);
	assert.doesNotMatch(got[1]!, /hunter2/);
};

test("Bypass milik otomasi tidak tertinggal untuk subagent yang dimulai sesudahnya", async () => {
	let got: string[] = [];
	replies((c) => {
		const { rounds, results } = conversation(c.body);
		if (!isSub(c)) return { text: "beres" };
		if (rounds === 0) return probe;
		got = results;
		return { text: "laporan" };
	});
	const b = await mesin();
	secret(b);
	await run(b, "otomasi", { perm: "bypass" });
	b.engine.startAgent("reader", "lihat-lihat");
	await idle(b);
	checkProbe(got);
	await b.close();
});

test("otomasi Bypass yang mulai selagi subagent latar bekerja tidak melonggarkan subagent itu", async () => {
	let got: string[] = [];
	let main = false;
	replies((c) => {
		const { rounds, results, user } = conversation(c.body);
		if (!isSub(c)) {
			if (user === "otomasi") main = true;
			return { text: "beres", ...(user === "otomasi" && { delayMs: 1_500 }) };
		}
		if (rounds === 0) return { tool: call("find", {}), delayMs: 500 };
		if (rounds === 1) return probe;
		got = results.slice(1);
		return { text: "laporan" };
	});
	const b = await mesin();
	secret(b);
	b.engine.startAgent("reader", "lihat-lihat");
	await b.until("subagent mulai", () => b.engine.looseAgents === 1);
	const job = run(b, "otomasi", { perm: "bypass" });
	await b.until("selesai", () => got.length === 2);
	assert.equal(main, true);
	assert.equal(b.engine.busy, true, "otomasinya masih jalan saat diperiksa");
	checkProbe(got);
	await job;
	await idle(b);
	await b.close();
});

test("otomasi untuk satu subagent tidak bisa melanjutkan subagent lama yang lain, tetapi bisa melanjutkan miliknya", async () => {
	const subs: string[] = [];
	let main: string[] = [];
	replies((c) => {
		const { rounds, results, user, system } = conversation(c.body);
		if (isSub(c)) return subs.push(`${user}|${/PERAN/.test(system)}`), { text: "laporan" };
		main = results;
		if (user === "awal") return rounds === 0 ? { tool: call("subagent", { title: "Bebas", task: "T-BEBAS", profile: "full" }) } : { text: "ok" };
		if (rounds === 0) return { tool: call("subagent", { title: "Lanjut", task: "T-LAMA", id: 1 }) };
		if (rounds === 1) return { tool: call("subagent", { title: "Baru", task: "T-BARU", agent: "worker" }) };
		return rounds === 2 ? { tool: call("subagent", { title: "Susul", task: "T-SUSUL", id: 2 }) } : { text: "ok" };
	});
	const b = await mesin({}, { kinds: [kind("sempit")] });
	await b.engine.send("awal");
	await run(b, "otomasi", { agent: "sempit" });
	assert.deepEqual(subs, ["T-BEBAS|false", "T-BARU|true", "T-SUSUL|true"]);
	assert.match(main.at(-3)!, /done by the prepared subagent "sempit", and subagent 1 is another one/);
	// Di luar otomasi, subagent lama tetap bisa dilanjutkan.
	await b.engine.send("awal");
	await b.close();
});

test("server MCP yang tidak menjawab: otomasi berhenti menunggu, tidak memanggilnya lagi, dan menyebut namanya", async () => {
	let got: string[] = [];
	replies((c) => {
		const { rounds, results } = conversation(c.body);
		got = results;
		return rounds < 2 ? { tool: call("mcp__uji__cuaca", { kota: "Bandung" }) } : { text: "selesai tanpa cuaca" };
	});
	const b = await mesin({}, { mcp: [SERVER, "--gantung"], mcpPatience: 400 });
	await b.engine.mcp.start();
	const at = Date.now();
	await run(b, "otomasi", { perm: "bypass" });
	assert.ok(Date.now() - at < 10_000);
	assert.match(got[0]!, /did not answer within \d+ minutes/);
	assert.match(got[1]!, /did not answer earlier in this automation/);
	const turn = b.events.findLast((e) => e.type === "turn") as any;
	assert.deepEqual([turn.summary.stalled, turn.summary.error, turn.summary.aborted], [["uji"], undefined, false]);
	assert.equal(b.engine.session.getLastAssistantText(), "selesai tanpa cuaca");
	await b.close();
});

test("di chat biasa panggilan MCP tetap ditunggu, juga sesudah otomasi", async () => {
	replies((c) => {
		const { rounds, user } = conversation(c.body);
		return user === "mulai" && rounds === 0 ? { tool: call("mcp__uji__cuaca", { kota: "Bandung" }) } : { text: "beres" };
	});
	const b = await mesin({ mcp: async () => "once" }, { mcp: [SERVER, "--gantung"], mcpPatience: 200 });
	await b.engine.mcp.start();
	await run(b, "otomasi", { perm: "bypass" });
	const chat = b.engine.send("mulai");
	await new Promise((r) => setTimeout(r, 1_500));
	assert.equal(b.engine.busy, true);
	await b.engine.abort();
	await chat;
	await b.close();
});

/** Agent utama sibuk dengan perintah panjang saat laporan dari latar sudah jadi. */
const busyWithReport = async () => {
	const main: string[] = [];
	replies((c) => {
		const { rounds, user } = conversation(c.body);
		if (isSub(c)) return { text: "HASIL-LATAR" };
		main.push(JSON.stringify(c.body));
		if (user === "mulai") return rounds === 0 ? { tools: [call("subagent", { title: "Cari", task: "T", background: true })] } : rounds === 1 ? { tool: call("bash", { command: "sleep 20" }) } : { text: "ok" };
		return { text: "Hai." };
	});
	const b = await mesin({ permission: async () => ({ choice: "once" }) });
	const turn = b.engine.send("mulai").catch(() => {});
	await b.until("perintahnya jalan", () => b.events.some((e) => e.type === "session" && e.event.type === "tool_execution_start" && e.event.toolName === "bash"));
	await b.until("laporannya jadi", () => agents(b)[0]?.view.state === "done");
	await new Promise((r) => setTimeout(r, 100));
	return { b, main, turn, file: b.engine.session.sessionManager.getSessionFile()! };
};
const receives = async (from: Bangku, file: string, main: string[]) => {
	const again = await mesin({}, { data: from.data, project: from.project, open: file });
	await again.engine.send("halo");
	assert.equal(main.at(-1)!.match(/HASIL-LATAR/g)?.length, 1, "laporannya sampai, sekali");
	await again.engine.send("halo lagi");
	assert.equal(main.at(-1)!.match(/HASIL-LATAR/g)?.length, 1, "tidak diulang");
	await again.close();
};

test("laporan latar yang belum dibaca saat GripHub ditutup tetap sampai setelah chatnya dibuka lagi", { timeout: 60_000 }, async () => {
	const { b, main, turn, file } = await busyWithReport();
	await b.close();
	await turn;
	await receives(b, file, main);
});

test("sama bila prosesnya mati mendadak", { timeout: 60_000 }, async () => {
	const { b, main, turn, file } = await busyWithReport();
	// Isi berkas chat persis seperti saat prosesnya mati; yang ditulis penutupan rapi sesudahnya dibuang.
	const then = readFileSync(file);
	await b.close();
	await turn;
	writeFileSync(file, then);
	await receives(b, file, main);
});

const direct = async () => {
	replies((c) => {
		const { rounds, user } = conversation(c.body);
		if (isSub(c)) return rounds === 0 ? { tools: [call("write", { path: "baru.txt", content: "baru\n" }), call("write", { path: "lama.txt", content: "diubah\n" })] } : { text: `Sudah: ${user}` };
		return user === "tulis" && rounds === 0 ? { tool: call("write", { path: "pesan.txt", content: "x\n" }) } : { text: "Hai." };
	});
	const b = await mesin({ permission: async () => ({ choice: "once" }) });
	writeFileSync(join(b.project, "lama.txt"), "asli\n");
	b.engine.startAgent("worker", "kerjakan berkasnya");
	await b.until("berkasnya ditulis", () => existsSync(join(b.project, "baru.txt")));
	await idle(b);
	const state = () => [existsSync(join(b.project, "baru.txt")), readFileSync(join(b.project, "lama.txt"), "utf8").trim(), existsSync(join(b.project, "pesan.txt"))];
	assert.deepEqual(state(), [true, "diubah", false]);
	const undo = async (at: number, what: "both" | "files" | "chat") => {
		const p = b.engine.undoPoints().at(at)!;
		return b.engine.undo(p.entry, what, await b.engine.undoPlan(p.entry));
	};
	const redo = async () => {
		const u = b.engine.lastUndo()!;
		await b.engine.redo(u, await b.engine.redoPlan(u));
	};
	return { b, state, undo, redo };
};

test("/undo sebelum pesan pertama: tugas langsung bisa dikembalikan, berkas saja atau beserta chatnya, dan /redo membalikkannya", async () => {
	const { b, state, undo, redo } = await direct();
	const [p, ...rest] = b.engine.undoPoints();
	assert.deepEqual([rest.length, p!.text, p!.turn !== null], [0, "kerjakan berkasnya", true]);
	assert.equal(await undo(0, "files"), null);
	assert.deepEqual(state(), [false, "asli", false]);
	assert.equal(agents(b).length, 1, "chatnya tetap");
	assert.equal(b.engine.undoPoints().length, 0);
	await redo();
	assert.deepEqual(state(), [true, "diubah", false]);
	assert.equal(await undo(0, "both"), null);
	assert.deepEqual(state(), [false, "asli", false]);
	assert.equal(agents(b).length, 0);
	assert.equal(b.engine.lastUndo()!.label, "kerjakan berkasnya");
	await redo();
	assert.deepEqual(state(), [true, "diubah", false]);
	assert.equal(agents(b).length, 1);
	assert.equal(b.engine.undoPoints().length, 1);
	await b.close();
});

test("/undo sesudah pesan: pesan dan tugas masing-masing punya tempatnya, dan yang lebih awal mencakup yang sesudahnya", async () => {
	const { b, state, undo } = await direct();
	await b.engine.send("tulis");
	assert.deepEqual(b.engine.undoPoints().map((p) => p.text), ["kerjakan berkasnya", "tulis"]);
	assert.equal(await undo(1, "both"), "tulis");
	assert.deepEqual(state(), [true, "diubah", false], "hanya milik pesannya");
	await b.engine.send("tulis");
	assert.equal(await undo(0, "both"), null);
	assert.deepEqual(state(), [false, "asli", false], "keduanya");
	assert.deepEqual([b.engine.prompts().length, agents(b).length], [0, 0]);
	// Chatnya masih bisa dipakai, tanpa sisa dari yang dibuang.
	await b.engine.send("halo");
	assert.equal(b.engine.session.getLastAssistantText(), "Hai.");
	assert.equal(b.engine.lastUndo(), null);
	await b.close();
});

test("tugas baru sesudah undo membuat /redo tidak ditawarkan, supaya pekerjaannya tidak tertimpa", async () => {
	const { b, undo } = await direct();
	await undo(0, "files");
	assert.ok(b.engine.lastUndo());
	b.engine.startAgent("worker", "sekali lagi");
	await b.until("jalan", () => b.engine.busy);
	await idle(b);
	assert.equal(b.engine.lastUndo(), null);
	assert.deepEqual(b.engine.undoPoints().map((p) => p.text), ["sekali lagi"]);
	await b.close();
});
