/** Batas yang dihapus atau bisa dimatikan, lewat layanan sungguhan seperti dari HP. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { call, rumah } from "./fixtures/jadwal.ts";
import { conversation } from "./fixtures/scenario.ts";

test("giliran boros dimatikan dari HP: tersimpan, terlihat di HP lain, dan berlaku di chat yang sedang terbuka", async (t) => {
	const r = await rumah(t, (c) => (conversation(c.body).user === "mahal" && conversation(c.body).rounds < 2 ? { tool: call("bash", { command: `ls ${conversation(c.body).rounds}` }), usage: { input: 5_000_000, output: 1_000 } } : { text: "beres" }));
	const [a, b] = [await r.phone(), await r.phone("d_2")];
	const c = await r.chat(a, { ref: "m0", text: "satu" });
	await r.quiet(a, c);
	assert.equal((await a.request({ t: "account" })).brake, true);
	await a.request({ t: "limits.set", brake: false });
	assert.equal((await b.request({ t: "account" })).brake, false);
	assert.equal(JSON.parse(readFileSync(join(r.b.data, "settings.json"), "utf8")).data.askCostly, false);
	const turns = () => c.view().flatMap((e) => e.v).filter((x) => x.k === "turn").length;
	for (const [i, ref] of ["m1", "m2", "m3"].entries()) {
		await a.request({ t: "prompt", how: "steer", chat: c.chat, ref, text: "murah" });
		await r.until("giliran selesai", () => turns() === i + 2 && c.state.phase === "idle");
	}
	await a.request({ t: "prompt", how: "steer", chat: c.chat, ref: "m4", text: "mahal" });
	await r.until("giliran mahal selesai", () => turns() === 5);
	assert.equal(c.view().flatMap((e) => e.v).filter((x) => x.k === "text").at(-1)!.md, "beres");
});

test("laporan subagent yang sangat panjang sampai utuh ke HP", async (t) => {
	const report = Array.from({ length: 6_000 }, (_, i) => `baris ${i} ${"laporan ".repeat(8)}`).join("\n");
	const r = await rumah(t, (c) => (/You are a subagent/.test(conversation(c.body).system) ? { text: report } : conversation(c.body).rounds === 0 ? { tool: call("subagent", { title: "Panjang", profile: "read", task: "cari" }) } : { text: "beres" }));
	const a = await r.phone();
	const c = await r.chat(a, { ref: "m1", text: "mulai" });
	await r.quiet(a, c);
	const { agents } = (await a.request({ t: "agents", chat: c.chat })) as any;
	const page = (await a.request({ t: "agents", chat: c.chat, which: agents[0].id })) as any;
	assert.equal(page.report.length, report.trim().length);
	assert.ok(report.length > 400_000);
});
