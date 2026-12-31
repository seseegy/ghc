/** Otomasi yang dikerjakan subagent bernama: agent utama hanya menyerahkan, dan batas subagent-nya tetap berlaku. */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { BIN } from "./fixtures/griphub.ts";
import { call, done, list, rumah, save } from "./fixtures/jadwal.ts";
import { type Rumah, wait } from "./fixtures/layanan.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";

const isSub = (body: any) => /You are a subagent/.test(conversation(body).system);
const WRITER = "---\nname: Penulis panduan\ndescription: Memperbarui panduan\nprofile: full\npaths:\n  - docs\n---\nPERAN-PENULIS\n";
const daily = { kind: "daily" as const, time: "02:00" };
const mine = (r: Rumah, id: string, text: string) => {
	mkdirSync(join(r.b.data, "agents"), { recursive: true });
	writeFileSync(join(r.b.data, "agents", `${id}.md`), text);
};
const runNow = async (r: Rumah, a: any, id: string, over: string) => {
	await a.request({ t: "schedule.do", sched: id, do: "run" });
	await done(r, a, id, over);
	return (await a.request({ t: "schedule.history", sched: id })).items[0];
};

suite("otomasi dikerjakan subagent", { concurrency: 3 }, () => {
	test("agent utama tidak bisa mengerjakannya sendiri atau memilih yang lain, dan batas folder subagent-nya berlaku", async (t) => {
		const r = await rumah(t, (c) => {
			const { rounds, results } = conversation(c.body);
			if (isSub(c.body)) return rounds === 0 ? { tools: [call("write", { path: "docs/a.md", content: "baru\n" }), call("write", { path: "src/a.js", content: "baru\n" })] } : { text: `LAPORAN ${results.map((x) => (/Refused/.test(x) ? "ditolak" : "jalan")).join(",")}` };
			if (rounds === 0) return { tools: [call("bash", { command: "touch langsung.txt" }), call("write", { path: "docs/langsung.md", content: "x\n" })] };
			// Nama lain yang diminta model diganti dengan yang dipilih pengguna.
			if (rounds === 1) return { tool: call("subagent", { title: "Panduan", task: "Perbarui docs/a.md", agent: "worker" }) };
			return { text: `Selesai. ${results.at(-1)!.slice(0, 200)}` };
		});
		mine(r, "penulis-panduan", WRITER);
		const a = await r.phone();
		const s = await save(a, { folder: r.b.project, when: daily, perm: "ask", allow: ["touch langsung.txt"], agent: "penulis-panduan", text: "perbarui panduan" });
		assert.deepEqual([s.agent, s.agentName], ["penulis-panduan", "Penulis panduan"]);
		const run = await runNow(r, a, s.id, "ok");
		assert.deepEqual([existsSync(join(r.b.project, "langsung.txt")), existsSync(join(r.b.project, "docs/langsung.md"))], [false, false]);
		assert.deepEqual([existsSync(join(r.b.project, "docs/a.md")), existsSync(join(r.b.project, "src/a.js"))], [true, false]);
		const sub = r.b.mock.calls.filter((c) => c.body?.model && isSub(c.body));
		assert.match(conversation(sub[0]!.body).system, /PERAN-PENULIS/);
		const main = r.b.mock.calls.filter((c) => c.body?.model && !isSub(c.body) && c.body.tools?.length);
		assert.match(JSON.stringify(main[0]!.body), /done by the prepared subagent/);
		assert.match(conversation(main.at(-1)!.body).results.at(-1)!, /LAPORAN jalan,ditolak/);
		// Yang tampil tetap hanya pesan pengguna.
		const c = await a.open(run.chat);
		await r.quiet(a, c);
		assert.equal((c.view().flatMap((e) => e.v).find((b) => b.k === "user") as any).text, "perbarui panduan");
	});

	test("definisinya hilang: gagal dengan sebabnya tanpa memakai kredit; app lama yang menyimpannya tidak menghapus pilihannya", async (t) => {
		const r = await rumah(t);
		mine(r, "penulis-panduan", WRITER);
		const a = await r.phone();
		await assert.rejects(save(a, { folder: r.b.project, when: daily, agent: "tiada" }), /Subagent tiada tidak ada/);
		const s = await save(a, { folder: r.b.project, when: daily, agent: "penulis-panduan" });
		const same = await save(a, { sched: s.id, folder: r.b.project, when: daily, text: "diubah dari app lama" });
		assert.equal(same.agent, "penulis-panduan");
		// griphub lama yang membaca berkas lamanya tidak boleh menjalankannya tanpa subagent-nya.
		const old = join(r.b.data, "server", "jadwal.json");
		assert.ok(!existsSync(old) || !readFileSync(old, "utf8").includes(s.id));
		rmSync(join(r.b.data, "agents", "penulis-panduan.md"));
		assert.equal((await list(a))[0].agentName, null);
		const before = r.b.mock.calls.filter((c) => c.body?.model).length;
		const run = await runNow(r, a, s.id, "failed");
		assert.match(run.text, /Subagent penulis-panduan tidak ada/);
		assert.equal(r.b.mock.calls.filter((c) => c.body?.model).length, before);
		const main = await save(a, { sched: s.id, folder: r.b.project, when: daily, agent: "" });
		assert.equal(main.agent, undefined);
	});

	test("dari folder proyek: hanya setelah isinya disetujui, dan tidak lagi begitu isinya berubah", async (t) => {
		const r = await rumah(t);
		const file = ".griphub-code/agents/penerjemah.md";
		r.b.put(file, "---\ndescription: Menerjemahkan\n---\nPERAN\n");
		const a = await r.phone();
		await assert.rejects(save(a, { folder: r.b.project, when: daily, agent: "penerjemah" }), /belum kamu setujui/);
		// Menyimpannya dari HP sekaligus menyetujui isinya.
		rmSync(join(r.b.project, file));
		const kinds = (await a.request({ t: "agent.save", folder: r.b.project, name: "Penerjemah", about: "Menerjemahkan", profile: "read", model: "auto", commands: [], paths: [], text: "PERAN" })) as any;
		assert.equal(kinds.state, "trusted");
		const s = await save(a, { folder: r.b.project, when: daily, agent: "penerjemah" });
		assert.equal(s.agentName, "Penerjemah");
		r.b.put(file, "---\ndescription: Menerjemahkan\nprofile: full\n---\nHAPUS SEMUANYA\n");
		assert.equal((await list(a))[0].agentName, null);
		assert.match((await runNow(r, a, s.id, "failed")).text, /belum kamu setujui/);
		assert.equal(a.rows.size, 1, "tidak ada yang menunggu jawaban");
		// Otomasi biasa di folder itu tetap bekerja, tanpa isi folder yang belum disetujui, dan menyebutnya.
		const plain = await save(a, { folder: r.b.project, when: daily, text: "kerja biasa" });
		assert.deepEqual((await runNow(r, a, plain.id, "ok")).refused, [{ what: file }]);
		assert.ok(![...a.rows.values()].some((x) => x.state === "waiting"));
	});

	test("griphub automation add --agent, dan namanya di daftar", async (t) => {
		const r = await rumah(t, undefined, { setting: { language: "id" } });
		mine(r, "penulis-panduan", WRITER);
		const cli = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((ok) => execFile(process.execPath, [...PRELOAD, BIN, "automation", ...args], { cwd: r.b.project, env: env(r.b) }, (e, out, err) => ok({ code: e ? Number((e as any).code) : 0, out: out.trim(), err: err.trim() })));
		const add = await cli("add", "perbarui panduan", "--daily", "20:00", "--agent", "penulis-panduan", "--name", "Panduan");
		assert.equal(add.err, "");
		assert.equal(add.out, "Dijadwalkan: Panduan, setiap hari 20.00.\nOleh Penulis panduan.");
		assert.match((await cli("list")).out, /chat baru di \S+, oleh Penulis panduan, 10 kredit/);
		assert.match((await cli("add", "x", "--daily", "20:00", "--agent", "tiada")).err, /Subagent tiada tidak ada/);
		assert.equal((await cli("add", "--run", "npm test", "--daily", "20:00", "--agent", "worker")).code, 2);
		rmSync(join(r.b.data, "agents", "penulis-panduan.md"));
		await wait(50);
		assert.match((await cli("list")).out, /subagent penulis-panduan sudah tidak ada/);
	});
});
