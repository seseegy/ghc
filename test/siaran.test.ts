/** Yang mengalir langsung dari mesin sama persis dengan yang dibaca ulang dari berkas chat (potongan 1.5). */

import { type Bangku, mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { Cermin, type FromServer, fromServer } from "@griphub-code/link/hp";
import { BerkasChat } from "../packages/server/src/berkas.ts";
import { type Isi, Siaran } from "../packages/server/src/siaran.ts";
import { drawBranch, Gambar } from "../packages/server/src/tampil.ts";
import { conversation } from "./fixtures/scenario.ts";
import type { MockReply } from "./fixtures/mock-router.ts";

after(selesai);

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const LANGS = ["id", "en"] as const;

/** Mesin dengan siarannya, dan satu penerima per bahasa. */
async function siaran(host: Parameters<typeof mesin>[0] = {}, o: Parameters<typeof mesin>[1] = {}) {
	const sent: { lang: string | null; m: FromServer }[] = [];
	const screens = { id: new Cermin("c"), en: new Cermin("c") };
	let b: Bangku | null = null;
	const early: any[] = [];
	const s = { it: null as Siaran | null };
	const push = (lang: "id" | "en" | null, m: Isi) => {
		const whole = { ...m, chat: "c" } as FromServer;
		// Semua yang dikirim harus lolos pemeriksa bentuk yang sama dengan milik app.
		assert.deepEqual(fromServer(JSON.parse(JSON.stringify(whole)), ""), JSON.parse(JSON.stringify(whole)));
		sent.push({ lang, m: whole });
		for (const l of LANGS) if (lang === null || lang === l) screens[l].apply(JSON.parse(JSON.stringify(whole)));
	};
	b = await mesin({ ...host, event: (e) => (s.it ? s.it.event(e, () => b!.entries()) : void early.push(e)) }, o);
	s.it = new Siaran({
		project: b.project,
		from: { queue: () => b!.engine.queue(), jobs: () => b!.engine.jobs.all, settings: () => ({ model: b!.engine.currentModel(), thinking: "medium", mode: b!.engine.mode, context: null }) },
		send: push,
	});
	s.it.rebase(b.entries());
	const file = (lang: "id" | "en") => {
		s.it!.flush();
		const f = new BerkasChat(b!.engine.session.sessionManager.getSessionFile()!);
		f.read();
		return drawBranch(f.branch(), new Gambar(lang, b!.project));
	};
	return { b, sent, screens, it: s.it, file };
}

const same = (x: Awaited<ReturnType<typeof siaran>>) => {
	for (const lang of LANGS) {
		assert.deepEqual(JSON.parse(JSON.stringify(x.screens[lang].entries)), JSON.parse(JSON.stringify(x.file(lang))), lang);
		assert.equal(x.screens[lang].gaps, 0);
		assert.equal(x.screens[lang].tip, x.it.tip);
	}
};

test("satu giliran dengan berbagai tool: yang mengalir sama dengan isi berkasnya, dalam dua bahasa", async () => {
	replies((c): MockReply => {
		const { user, rounds } = conversation(c.body);
		if (user !== "kerjakan") return { text: `Jawaban untuk ${user}, ${"panjang ".repeat(60)}`, paceMs: 1 };
		return [
			{ text: "Aku mulai.", tool: call("todo", { steps: [{ text: "Tulis", state: "active" }, { text: "Uji", state: "todo" }] }) },
			{ tools: [call("write", { path: "a.txt", content: "satu\ndua\n" }), call("read", { path: "tidak-ada.txt" })] },
			{ tool: call("edit", { path: "a.txt", edits: [{ oldText: "dua", newText: "tiga" }] }) },
			{ tool: call("bash", { command: "for i in 1 2 3; do echo baris $i; sleep 0.2; done; exit 3" }) },
			{ tool: call("subagent", { title: "Lihat", profile: "read", task: "lihat isinya" }) },
			{ text: "Selesai **semua**." },
		][rounds]!;
	});
	const x = await siaran();
	await x.b.engine.send("kerjakan", [], "steer", "kerjakan", [{ ref: "p1", device: "d_1" }]);
	await x.b.engine.setModel("kimi-k3");
	await x.b.engine.send("berikutnya", [], "steer", "berikutnya", [{ ref: "p2" }]);
	same(x);
	const id = x.screens.id;
	const kinds = id.entries.flatMap((e) => e.v.map((v) => v.k));
	for (const k of ["user", "text", "call", "result", "turn", "model"]) assert.ok(kinds.includes(k as any), k);
	assert.deepEqual(id.entries[0]!.v, [{ k: "user", text: "kerjakan", ref: "p1", device: "d_1" }]);
	assert.deepEqual([...id.stages].map(([r, s]) => [r, s.stage]), [["p1", "read"], ["p2", "read"]]);
	const titles = (l: "id" | "en") => x.screens[l].entries.flatMap((e) => e.v.flatMap((v) => (v.k === "call" ? [v.title] : [])));
	assert.ok(titles("id").includes("Menulis a.txt") && titles("en").includes("Write a.txt"), titles("en").join());
	// Setelah selesai tidak ada yang tertinggal terbuka.
	assert.deepEqual([id.state.phase, id.open.size, id.text, id.agents.size], ["idle", 0, "", 0]);
	// Tulisannya memang mengalir, digabung, dan keluaran perintah ikut selagi jalan.
	const deltas = x.sent.filter((s) => s.m.t === "delta").map((s) => s.m as Extract<FromServer, { t: "delta" }>);
	assert.ok(deltas.some((d) => d.k === "text") && deltas.some((d) => d.k === "output" && d.set?.includes("baris 1")));
	assert.equal(id.view().flatMap((e) => e.v).filter((v) => v.k === "turn").length, 2, "ringkasan giliran yang diperbarui tidak ganda");
	await x.b.close();
});

test("HP yang masuk di tengah giliran melihat keadaan yang sama dengan yang mengikuti sejak awal", async () => {
	replies((c): MockReply => (conversation(c.body).rounds === 0 ? { text: "Sebentar.", tool: call("bash", { command: "echo mulai; sleep 0.6; echo akhir" }) } : { text: "Aku menulis jawaban yang agak panjang supaya mengalir pelan sekali.", paceMs: 15 }));
	const x = await siaran();
	const late: Cermin[] = [];
	const join = () => {
		// Urutan yang dipakai layanan: entri dulu, potret terakhir, lalu pesan langsung.
		const c = new Cermin("c");
		x.it.flush();
		for (const e of x.file("id")) c.apply({ t: "entry", chat: "c", ...e });
		c.apply(JSON.parse(JSON.stringify({ t: "snapshot", chat: "c", tip: x.it.tip, live: { ...x.it.live("id"), question: null }, set: { model: "a", thinking: "medium", mode: "ask_risky" } })));
		late.push(c);
		const { open, text, state } = c;
		assert.deepEqual([[...open.keys()], text, state.phase], [[...x.screens.id.open.keys()], x.screens.id.text, x.screens.id.state.phase]);
	};
	const from = { n: 0 };
	const run = x.b.engine.send("halo", [], "steer", "halo", [{ ref: "p1" }]);
	await x.b.until("perintah jalan", () => x.screens.id.open.size === 1);
	join();
	await x.b.until("jawaban mengalir", () => x.screens.id.text.length > 10);
	join();
	from.n = x.sent.length;
	await run;
	x.it.flush();
	for (const s of x.sent.slice(from.n)) if (s.lang !== "en") late[1]!.apply(s.m);
	assert.deepEqual(late[1]!.entries, x.screens.id.entries);
	assert.equal(late[1]!.gaps, 0);
	same(x);
	await x.b.close();
});

test("berkas yang sedang ditulis model mengalir ke HP sebagai langkah, lalu dilanjutkan oleh langkah yang sama saat dijalankan", async () => {
	const isi = Array.from({ length: 24 }, (_, i) => `baris ${i}`).join("\n");
	replies((c): MockReply => (conversation(c.body).rounds === 0 ? { tool: call("write", { path: "b.txt", content: isi }), paceMs: 20 } : { text: "jadi" }));
	const x = await siaran();
	await x.b.engine.send("tulis", [], "steer", "tulis", [{ ref: "p1" }]);
	x.it.flush();
	const m = x.sent.filter((s) => s.lang !== "en").map((s) => s.m as any);
	const mulai = m.filter((k) => k.t === "step" && k.do === "start");
	assert.equal(new Set(mulai.map((k) => k.call)).size, 1);
	assert.match(mulai.at(-1).title, /b\.txt/);
	const tulis = m.filter((k) => k.t === "delta" && k.k === "output");
	assert.ok(tulis.length >= 5, String(tulis.length));
	assert.ok(tulis.every((k) => isi.startsWith(k.set)));
	assert.equal(m.filter((k) => k.t === "step" && k.do === "end").length, 1);
	assert.equal(x.it.live("id").open.length, 0);
	same(x);
	await x.b.close();
});

test("undo memindahkan cabang: siaran mengikuti cabang yang baru", async () => {
	replies((c): MockReply => (conversation(c.body).rounds === 0 ? { tool: call("write", { path: "b.txt", content: "x\n" }) } : { text: "jadi" }));
	const x = await siaran();
	writeFileSync(join(x.b.project, "lain.txt"), "1");
	await x.b.engine.send("satu", [], "steer", "satu", [{ ref: "p1" }]);
	await x.b.engine.send("dua", [], "steer", "dua", [{ ref: "p2" }]);
	const target = x.b.engine.prompts()[1]!.entry;
	const plan = await x.b.engine.undoPlan(target);
	await x.b.engine.undo(target, "both", plan);
	assert.equal(x.it.tip, x.file("id").at(-1)!.e);
	assert.equal(x.file("id").at(-1)!.v[0]!.k, "undo");
	assert.ok(!x.file("id").some((e) => e.v.some((v) => v.k === "user" && v.text === "dua")));
	await x.b.close();
});
