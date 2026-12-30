/** Subagent yang bertahan, dari HP: laporan yang menyusul, pesan di tengah kerja, tugas susulan, dan yang terputus. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { Rumah } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { conversation, type Script, scripted } from "./fixtures/scenario.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const agent = (title: string, task: string, more: Record<string, unknown> = {}) => call("subagent", { title, task, ...more });
const rumah = async (t: TestContext, reply: Script[] | ((c: MockCall) => MockReply), o: Parameters<typeof Rumah.start>[1] = {}) => {
	const r = await Rumah.start(Array.isArray(reply) ? scripted(reply) : reply, o);
	t.after(() => r.stop());
	return r;
};
const isSub = (c: MockCall) => /You are a subagent/.test(conversation(c.body).system);
const news = (c: any): any[] => c.view().flatMap((e: any) => e.v).filter((v: any) => v.k === "note" && v.agents);
const ambil = (r: Rumah): string[] => {
	const dir = join(r.b.data, "agent", "subagents");
	return existsSync(dir) ? readdirSync(dir) : [];
};

suite("subagent dari HP", { concurrency: 3 }, () => {
	test("laporan dari latar datang sebagai satu catatan, lalu diberi tugas susulan; menghapus chat menghapus semuanya", async (t) => {
		const r = await rumah(t, [
			[/^cari/, [{ tool: agent("Cari A", "TUGAS-A", { background: true }) }, { text: "Jalan di latar." }]],
			[/^TUGAS-A/, [{ tool: call("find", {}), delayMs: 800 }, { text: "Hasilnya di a.js." }]],
			[/background subagent is finished/, [{ text: "Sudah kuterima." }]],
			[/^siapa pemanggilnya/, [{ text: "Dipanggil b.js." }]],
		], { limits: { idle: 1 } });
		const a = await r.phone();
		const c = await r.chat(a, { ref: "l1", text: "cari" });
		await r.until("subagent terlihat jalan", () => [...c.agents.values()].some((x) => x.state === "running" && x.back === true && x.no === 1));
		await r.until("laporannya masuk", () => news(c).length === 1);
		await r.until("agent utama menanggapi", () => c.view().some((e) => e.v.some((v) => v.k === "text" && /Sudah kuterima/.test(v.md))));
		const [n] = news(c);
		assert.match(n.text, /^Subagent melapor:\n- Cari A: Hasilnya di a\.js\.$/);
		assert.deepEqual([n.agents[0].title, n.agents[0].state, n.agents[0].line], ["Cari A", "done", "Hasilnya di a.js."]);
		const id = n.agents[0].id;
		await r.quiet(a, c);
		const main = r.b.mock.calls.filter((x) => !isSub(x)).length;
		assert.deepEqual(await a.request({ t: "agent.send", chat: c.chat, which: id, text: "siapa pemanggilnya" }), { state: "started" });
		await r.until("tugas susulan selesai", () => news(c).length === 2);
		assert.equal(news(c)[1].agents[0].by, "user");
		assert.equal(r.b.mock.calls.filter((x) => !isSub(x) && /siapa pemanggilnya/.test(conversation(x.body).user)).length, 0);
		assert.ok(r.b.mock.calls.filter((x) => !isSub(x)).length <= main + 1, "agent utama tidak dibangunkan");
		const { agents } = await a.request({ t: "agents", chat: c.chat });
		assert.equal(agents.length, 1);
		// Id putaran yang lama tetap membuka subagent yang sama.
		const page = await a.request({ t: "agents", chat: c.chat, which: id });
		assert.deepEqual([page.no, page.state, page.task, page.report], [1, "done", "TUGAS-A", "Dipanggil b.js."]);
		assert.deepEqual(page.steps.map((s: any) => (s.text ? [s.by ?? null, s.follow ?? s.report ?? null, s.text] : s.tool)), ["find", [null, true, "Hasilnya di a.js."], ["user", true, "siapa pemanggilnya"]]);
		await assert.rejects(a.request({ t: "agent.send", chat: c.chat, which: "tidak-ada", text: "x" }), { code: "no_chat" });
		assert.deepEqual(ambil(r), [c.chat]);
		await a.request({ t: "chat.delete", chat: c.chat });
		assert.deepEqual(ambil(r), []);
	});

	test("pesan ke subagent yang sedang jalan dibaca sebelum langkah berikutnya", async (t) => {
		const r = await rumah(t, [
			[/^cari/, [{ tool: agent("Lama", "TUGAS") }, { text: "Beres." }]],
			[/^TUGAS/, [{ tool: call("find", {}), delayMs: 1_500 }, { text: "Laporan biasa." }]],
			[/^lewati folder lama/, [{ text: "Tanpa folder lama." }]],
		]);
		const a = await r.phone();
		const c = await r.chat(a, { ref: "p1", text: "cari" });
		await r.until("jalan", () => [...c.agents.values()].some((x) => x.state === "running"));
		const [x] = [...c.agents.values()];
		assert.deepEqual(await a.request({ t: "agent.send", chat: c.chat, which: x!.id, text: "lewati folder lama" }), { state: "sent" });
		const before = await a.request({ t: "agents", chat: c.chat, which: x!.id });
		assert.deepEqual(before.steps.find((s: any) => s.by), { text: "lewati folder lama", by: "user", read: false });
		await r.quiet(a, c);
		const after = await a.request({ t: "agents", chat: c.chat, which: x!.id });
		assert.equal(after.report, "Tanpa folder lama.");
		assert.equal(after.steps.find((s: any) => s.by).read, true);
	});

	test("server mati di tengah kerja: terputus, tidak diulang, dan jalan lagi setelah diminta", async (t) => {
		const r = await rumah(t, [
			[/^cari/, [{ tool: agent("Panjang", "TUGAS", { background: true }) }, { text: "Jalan di latar." }]],
			[/^TUGAS/, [{ tool: call("read", { path: "a.js" }) }, { text: "x", delayMs: 20_000 }]],
			[/^You were interrupted/, [{ text: "Selesai juga." }]],
		], { limits: { idle: 1 } });
		r.b.put("a.js", "const isi = 1;\n");
		const a = await r.phone();
		const c = await r.chat(a, { ref: "m1", text: "cari" });
		const subs = () => r.b.mock.calls.filter(isSub).length;
		await r.until("sampai langkah kedua", () => subs() === 2);
		// Gilirannya sudah selesai, tetapi prosesnya tidak ditutup selama subagent-nya bekerja.
		await new Promise((x) => setTimeout(x, 2_500));
		assert.ok([...c.agents.values()].some((x) => x.state === "running"));
		await r.down("SIGKILL");
		await r.up();
		const b = await r.phone();
		const d = await b.open(c.chat);
		const { agents } = await b.request({ t: "agents", chat: c.chat });
		assert.deepEqual([agents[0].title, agents[0].state, agents[0].calls], ["Panjang", "cut", 1]);
		const page = await b.request({ t: "agents", chat: c.chat, which: agents[0].id });
		assert.equal(page.steps[0].tool, "read");
		assert.match(String(page.steps[0].out), /const isi = 1/, JSON.stringify(page.steps));
		assert.equal(subs(), 2);
		await b.request({ t: "agent.send", chat: c.chat, which: agents[0].id });
		await r.until("selesai setelah dilanjutkan", () => news(d as any).some((n) => n.agents[0].line === "Selesai juga."));
		assert.match(JSON.stringify(r.b.mock.calls.filter(isSub).at(-1)!.body), /TUGAS[\s\S]*const isi = 1[\s\S]*You were interrupted/);
	});

	test("yang boleh mengubah berkas menunggu agent utama selesai, lalu memakai giliran chatnya sendiri", async (t) => {
		const r = await rumah(t, [
			[/^kerjakan/, [{ tool: agent("Tulis", "TUGAS", { profile: "full" }) }, { text: "Beres.", delayMs: 1_500 }]],
			[/^TUGAS/, [{ text: "Belum menulis." }]],
			[/^tulis b/, [{ tool: call("write", { path: "b.js", content: "2;\n" }) }, { text: "Sudah ditulis." }]],
		]);
		const a = await r.phone();
		const c = await r.chat(a, { ref: "f1", text: "kerjakan" });
		let id = "";
		await r.until("subagent selesai", async () => {
			const { agents } = await a.request({ t: "agents", chat: c.chat });
			return agents[0]?.state === "done" && !!(id = agents[0].id);
		});
		await assert.rejects(a.request({ t: "agent.send", chat: c.chat, which: id, text: "tulis b" }), { code: "running" });
		await r.quiet(a, c);
		await a.request({ t: "agent.send", chat: c.chat, which: id, text: "tulis b" });
		await r.until("berkasnya ada", () => existsSync(join(r.b.project, "b.js")));
		await r.until("laporannya masuk", () => news(c).length === 1);
		await r.quiet(a, c);
		assert.equal(readFileSync(join(r.b.project, "b.js"), "utf8"), "2;\n");
		const turns = c.view().flatMap((e) => e.v).filter((v) => v.k === "turn");
		assert.equal(turns.length, 2);
		assert.equal((turns[1] as any).changed, true);
	});
});
