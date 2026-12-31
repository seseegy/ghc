import assert from "node:assert/strict";
import { test } from "node:test";
import { type AgentLimits, type AgentView, MAX_AGENTS, Subagents } from "../src/agent/subagents.ts";

/** Sesi pi tiruan: bekerja sampai diminta menutup, lalu menjawab. */
function fake(obeys: boolean) {
	const messages: any[] = [];
	let end: () => void = () => {};
	const say = (text: string, stopReason = "stop") => messages.push({ role: "assistant", stopReason, content: [{ type: "text", text }] });
	return {
		messages, isStreaming: true, sessionId: "s",
		subscribe: () => () => {},
		dispose: () => {},
		clearQueue: () => ({ steering: [], followUp: [] }),
		prompt: () => new Promise<void>((r) => (end = r)),
		sendCustomMessage: async (m: any) => {
			if (!obeys) return;
			say(`laporan setelah: ${m.content.split(".")[0]}`);
			end();
		},
		abort: async () => {
			say("setengah jadi", "aborted");
			end();
		},
	} as any;
}
const make = (obeys: boolean, limits: AgentLimits, seen: AgentView[] = []) => new Subagents({ began: () => {}, open: async () => ({ session: fake(obeys), text: "x" }), closed: () => {}, limits: () => limits, changed: (v) => void seen.push(v) });

test("batas waktu: diminta melapor dulu, lalu diputus bila tidak menurut", async () => {
	const ok = await make(true, { minutes: 0.005, credits: 0 }).run("a", { title: "A", profile: "read", task: "x", no: 1, round: 1, file: null }, undefined);
	assert.equal(ok.view.state, "partial");
	assert.equal(ok.view.why, "time");
	assert.match(ok.text, /partial: Time is almost up[\s\S]*laporan setelah: Time is almost up/);
	const stuck = await make(false, { minutes: 0.005, credits: 0 }).run("a", { title: "A", profile: "read", task: "x", no: 1, round: 1, file: null }, undefined);
	assert.equal(stuck.view.state, "stopped");
	assert.match(stuck.text, /setengah jadi/);
});

test("dihentikan saat menunggu giliran: tempat milik yang lain tidak bocor", async () => {
	const s = make(false, { minutes: 0, credits: 0 });
	const first = Array.from({ length: MAX_AGENTS }, (_, i) => `a${i}`);
	const running = first.map((id) => s.run(id, { title: id, profile: "read", task: "x", no: 1, round: 1, file: null }, undefined));
	const late = ["x", "y"].map((id) => s.run(id, { title: id, profile: "read", task: "x", no: 1, round: 1, file: null }, undefined));
	await new Promise((r) => setTimeout(r, 20));
	assert.deepEqual([...s.all.values()].map((a) => a.view.state), [...first.map(() => "running"), "waiting", "waiting"]);
	s.wrapUp(s.all.get("x")!, "user");
	assert.equal((await late[0]!).view.state, "stopped");
	assert.equal(s.all.get("y")!.view.state, "waiting");
	s.kill(s.all.get("a0")!);
	await running[0];
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(s.all.get("y")!.view.state, "running");
	for (const id of [...first.slice(1), "y"]) s.kill(s.all.get(id)!);
	await Promise.all([...running, ...late]);
	assert.equal(s.active.length, 0);
});

test("batas kredit per subagent: ditutup selagi masih ada ruang untuk laporan", async () => {
	const s = make(true, { minutes: 0, credits: 1 });
	const run = s.run("a", { title: "A", profile: "read", task: "x", no: 1, round: 1, file: null }, undefined);
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(s.room("a", 0.1, false), "ok");
	assert.equal(s.all.get("a")!.view.state, "running");
	s.spent("a", 0.75, true);
	assert.equal(s.room("a", 0.1, false), "ok");
	assert.equal((await run).view.why, "credits");
	assert.equal(s.room("tidak-ada", 99, false), "ok");
});
