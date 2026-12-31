/** Draf 8: agent bertanya dengan pilihan, di mesin, di terminal, dan di dua HP sekaligus. */

import { type Bangku, mesin, replies, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { cardSeen } from "@griphub-code/link/hp";
import { type AskAnswer, type AskQuestion, asked, askResult, parseQuestions } from "../packages/cli/src/agent/ask.ts";
import * as kartu from "../packages/server/src/kartu.ts";
import { Bench } from "./fixtures/griphub.ts";
import { Rumah } from "./fixtures/layanan.ts";
import type { MockReply } from "./fixtures/mock-router.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";
import { Tui } from "./fixtures/tui.ts";

after(selesai);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const call = (args: unknown): MockReply => ({ tool: { name: "ask", arguments: args as any } });
const satu = (n: number, more = {}) => ({ question: `Pertanyaan ${n}?`, header: `Hal ${n}`, options: [{ label: `A${n}`, description: "Yang pertama" }, { label: `B${n}`, description: "Yang kedua" }], ...more });
const tiga = { questions: [satu(1), satu(2, { multiple: true, options: ["x", "y", "z"].map((label) => ({ label, description: `Pakai ${label}` })) }), satu(3)] };
const results = (b: Bangku) => b.entries().flatMap((e) => (e.message?.role === "toolResult" ? [e.message.content.map((c: any) => c.text ?? "").join("\n") as string] : []));

/** Satu giliran di mesin: agent memanggil [calls] berurutan, dan pengguna menjawab dengan [say]. */
async function giliran(calls: unknown[], say: (q: AskQuestion[], n: number) => AskAnswer | Promise<AskAnswer>, o: Parameters<typeof mesin>[1] & { bypass?: boolean } = {}) {
	replies((c) => {
		const { rounds } = conversation(c.body);
		return rounds < calls.length ? call(calls[rounds]) : { text: "beres" };
	});
	const shown: AskQuestion[][] = [];
	const b = await mesin({ question: async (q) => (shown.push(q), say(q, shown.length)) }, o);
	if (o.bypass) b.engine.setMode("bypass");
	await b.engine.send("mulai");
	await b.until("diam", () => !b.engine.busy);
	const out = { shown, results: results(b), last: b.engine.session.getLastAssistantText(), summary: (b.events.findLast((e) => e.type === "turn") as any).summary };
	await b.close();
	return out;
}

describe("tool ask", () => {
	test("1 dan 10 pertanyaan diterima; 11 ditolak dengan alasan, tanpa menampilkan apa pun", async () => {
		const semua = (n: number) => ({ questions: Array.from({ length: n }, (_, i) => satu(i + 1)) });
		const pilih = (q: AskQuestion[]) => ({ answers: q.map(() => ({ picked: [1] })) });
		for (const n of [1, 10]) {
			const r = await giliran([semua(n)], pilih);
			assert.equal(r.shown[0]!.length, n);
			assert.match(r.results[0]!, new RegExp(`${n}\\. Pertanyaan ${n}\\?\n   - B${n}$`));
		}
		const r = await giliran([semua(11), semua(2)], pilih);
		assert.match(r.results[0]!, /^Refused: 11 questions are too many, at most 10 in one call\. Nothing was shown to the user\./);
		// Yang ditolak tidak dihitung sebagai bertanya, dan agent bisa langsung memperbaikinya.
		assert.deepEqual([r.shown.length, r.shown[0]!.length, r.last], [1, 2, "beres"]);
	});

	test("tidak dijawab: gilirannya berlanjut, bukan macet atau berhenti", async () => {
		const r = await giliran([tiga], () => null);
		assert.match(r.results[0]!, /^The user did not answer\. Go on with the safest assumption/);
		assert.deepEqual([r.last, r.summary.aborted], ["beres", false]);
	});

	test("pilih beberapa dan tulisan sendiri sampai ke agent apa adanya", async () => {
		const r = await giliran([tiga], () => ({ answers: [{ picked: [], own: "pakai \"C\"; bukan → A" }, { picked: [2, 0], own: "dan w" }, { picked: [] }] }));
		assert.equal(r.results[0], "The user answered:\n1. Pertanyaan 1?\n   - in their own words: pakai \"C\"; bukan → A\n2. Pertanyaan 2?\n   - x\n   - z\n   - in their own words: dan w\n3. Pertanyaan 3?\n   - (skipped: decide yourself and say what you assumed)");
	});

	test("mode Bypass dan mode Rencana tetap bertanya", async () => {
		for (const o of [{ bypass: true }, { mode: "plan" as const }]) {
			const r = await giliran([{ questions: [satu(1)] }], () => ({ answers: [{ picked: [0] }] }), o);
			assert.deepEqual([r.shown.length, /- A1$/.test(r.results[0]!)], [1, true]);
		}
	});

	test("panggilan ke-101 dalam satu giliran ditolak; giliran berikutnya boleh lagi", async () => {
		const r = await giliran(Array.from({ length: 101 }, (_, i) => i + 1).map((n) => ({ questions: [satu(n)] })), () => ({ answers: [{ picked: [0] }] }));
		assert.equal(r.shown.length, 100);
		assert.match(r.results[100]!, /^Refused: you already asked 100 times in this turn\. Stop asking and do the work/);
		assert.equal(r.last, "beres");
	});

	test("bentuk yang sering salah dimaklumi, yang tidak bisa ditanyakan ditolak dengan petunjuk", async () => {
		const longgar = await giliran([{ questions: JSON.stringify([{ question: "Mana?", options: ["satu", "dua"] }]) }], () => ({ answers: [{ picked: [1] }] }));
		assert.match(longgar.results[0]!, /- dua$/);
		assert.deepEqual((parseQuestions([satu(1, { options: [{ label: "a", description: "" }, { label: "b", description: "", recommended: true }] })]) as AskQuestion[])[0]!.options.map((o) => o.label), ["b", "a"]);
		for (const [q, why] of [[[], /at least one question/], [[satu(1, { options: [{ label: "a" }] })], /question 1 needs at least 2/], [[satu(1, { options: ["a", "a"] })], /at least 2 different/], [[satu(1), satu(2, { options: [..."abcdef"] })], /question 2 has 6 options, at most 5/], [[{ options: ["a", "b"] }], /question 1 has no text/]] as const) assert.match(String(parseQuestions(q)), why);
	});

	test("mode skrip tidak menawarkan tool-nya, dan prompt-nya meminta asumsi disebutkan", async () => {
		const b = await Bench.start({ reply: scripted([[/lint/, [{ text: "Selesai." }]]]) });
		try {
			assert.equal((await b.run(["-p", "cek lint"])).code, 0);
			const body: any = b.mock.calls.at(-1)!.body;
			assert.ok(body.tools.length > 3 && !body.tools.some((x: any) => (x.name ?? x.function?.name) === "ask"));
			assert.match(conversation(body).system, /take the safest choice, name that assumption/);
		} finally {
			await b.stop();
		}
	});

	test("subagent tidak ditawari tool-nya, agent utama iya", async () => {
		const seen: { sub: boolean; ask: boolean }[] = [];
		replies((c) => {
			const { user, rounds, system } = conversation(c.body);
			const body = c.body as any;
			seen.push({ sub: system.includes("You are a subagent"), ask: (body.tools ?? []).some((x: any) => (x.name ?? x.function?.name) === "ask") });
			return user.startsWith("TUGAS") || rounds > 0 ? { text: "beres" } : { tool: { name: "subagent", arguments: { title: "Cari", task: "TUGAS cari" } } };
		});
		const b = await mesin();
		await b.engine.send("mulai");
		await b.until("diam", () => !b.engine.busy);
		await b.close();
		assert.ok(seen.some((x) => x.sub) && seen.every((x) => x.ask !== x.sub), JSON.stringify(seen));
	});
});

async function layar(questions: unknown, o: Parameters<typeof Tui.start>[1], body: (u: Tui) => Promise<void>) {
	const u = await Tui.start({ reply: scripted([[/mulai/, [{ text: "Saya perlu tahu dulu.", tool: { name: "ask", arguments: questions as any } }, { text: "Lanjut bekerja." }]]]) }, o);
	try {
		await u.say("mulai");
		await body(u);
	} finally {
		await u.stop();
	}
}
const hasil = (u: Tui) => conversation(u.bench.mock.calls.at(-1)!.body).results.at(-1)!;

describe("kartu di terminal", { concurrency: 3 }, () => {
	test("satu pertanyaan: isi, saran, Enter tidak memilih apa pun, lalu dijawab dan tercatat", () =>
		layar({ questions: [{ question: "Backup kunci API ikut atau tidak?", header: "Kunci", options: [{ label: "Ikut, terenkripsi", description: "Perlu passphrase saat pulih" }, { label: "Tidak pernah", description: "Paling aman; kunci dimasukkan ulang", recommended: true }] }] }, {}, async (u) => {
			const card = await u.see(/\? Agent bertanya[\s\S]*Esc batal/);
			assert.match(card, /\? Agent bertanya ─+ Kunci /);
			assert.match(card, /1 {2}Tidak pernah {2}\S+ disarankan *│\n│ +Paling aman; kunci dimasukkan ulang *│\n│ +2 {2}Ikut, terenkripsi/);
			assert.match(card, /3 {2}Tulis sendiri…/);
			await wait(350);
			u.key("enter");
			await wait(150);
			assert.match(await u.screen(), /\? Agent bertanya ─/, "yang disarankan tidak terpilih sendiri");
			u.key("down", "enter");
			await u.see("Lanjut bekerja.");
			assert.match(await u.screen(), /\? Agent bertanya\n +Backup kunci API ikut atau tidak\?\n +› Tidak pernah\n/);
			assert.equal(hasil(u), "The user answered:\n1. Backup kunci API ikut atau tidak?\n   - Tidak pernah");
		}));

	test("beberapa pertanyaan: pindah, centang, tulis sendiri, ringkasan, lalu tetap ada setelah dibuka lagi dan diekspor", () =>
		layar(tiga, {}, async (u) => {
			await u.see("1 dari 3");
			await wait(350);
			u.key("right");
			await u.see("2 dari 3");
			u.key("left");
			await u.see("1 dari 3");
			u.raw("2");
			await u.see("2 dari 3");
			// Tanpa centang, Enter tidak mengirim jawaban kosong.
			u.key("enter");
			await u.see("Centang dulu paling sedikit satu");
			u.raw(" ");
			await u.see("[x] x");
			u.key("down", "down");
			u.raw(" ");
			await u.see(/\[x\] x[\s\S]*\[ \] y[\s\S]*\[x\] z/);
			u.raw("4");
			await u.see("jawabanmu dengan kata-katamu sendiri");
			u.type("juga w");
			u.key("enter");
			await u.see("[x] Tulis sendiri: juga w");
			u.key("enter");
			await u.see("3 dari 3");
			u.raw("3");
			await u.see("jawabanmu dengan kata-katamu sendiri");
			u.type("nanti saja");
			u.key("enter");
			const sum = await u.see("Kirim jawaban ini?");
			assert.match(sum, /1\. Pertanyaan 1\?[\s\S]*B1[\s\S]*2\. Pertanyaan 2\?[\s\S]*x, z, juga w[\s\S]*nanti saja/);
			u.raw("1");
			await u.see("Lanjut bekerja.");
			assert.equal(hasil(u), "The user answered:\n1. Pertanyaan 1?\n   - B1\n2. Pertanyaan 2?\n   - x\n   - z\n   - in their own words: juga w\n3. Pertanyaan 3?\n   - in their own words: nanti saja");
			await u.see("✓ Selesai");
			await u.say("/export");
			await u.see(/chat-\S+\.md/);
			const md = readFileSync(join(u.bench.project, readdirSync(u.bench.project).find((f) => f.endsWith(".md"))!), "utf8");
			assert.match(md, /\*\*Agent bertanya\*\*\n\nPertanyaan 1\?\n\n→ B1\n\nPertanyaan 2\?\n\n→ x, z, juga w\n\nPertanyaan 3\?\n\n→ nanti saja/);
			await u.stopKeeping();
			const lagi = u.again({ open: "last" });
			await lagi.see(/\? Agent bertanya\n +Pertanyaan 1\?\n +› B1\n +Pertanyaan 2\?\n +› x\n +› z\n +› juga w/);
			await lagi.stopKeeping();
		}));

	test("Esc: tidak dijawab dan agent lanjut; di layar 40 kolom juga terbaca", () =>
		layar(tiga, { columns: 40, rows: 30 }, async (u) => {
			await u.see("1 dari 3");
			await wait(350);
			u.key("esc");
			await u.see("Lanjut bekerja.");
			assert.match(hasil(u), /^The user did not answer/);
			assert.match(await u.all(), /› tidak dijawab/);
		}));
});

describe("kartu di HP", { concurrency: 2 }, () => {
	async function rumah(questions: unknown): Promise<Rumah> {
		return Rumah.start(scripted([[/mulai/, [{ tool: { name: "ask", arguments: questions as any } }, { text: "Lanjut bekerja." }]]]));
	}
	const catatan = (c: any) => c.view().flatMap((e: any) => e.v.filter((v: any) => v.ask));

	test("jawaban dari satu HP menutup kartu di HP lain, dan hasilnya sama dengan jawaban dari terminal", async () => {
		const r = await rumah(tiga);
		try {
			const [a, b] = [await r.phone("d_1"), await r.phone("d_2", "en")];
			const ca = await r.chat(a, { ref: "m1", text: "mulai" });
			const cb = await b.open(ca.chat);
			await r.until("ditanya di dua HP", () => ca.question?.kind === "ask" && cb.question?.kind === "ask");
			await r.until("isinya di daftar chat", () => a.rows.get(ca.chat)?.line === "Agent bertanya: Pertanyaan 1?" && b.rows.get(ca.chat)?.line === "The agent asks: Pertanyaan 1?");
			const q = ca.question!;
			assert.equal(q.card.ask!.length, 3);
			const jawab = (answers: unknown) => a.request({ t: "answer", chat: ca.chat, q: q.q, choice: "send", seen: cardSeen(q.card), answers });
			// Jawaban yang tidak cocok ditolak, dan kartunya tetap terbuka.
			for (const salah of [[{ picked: [0] }], [{ picked: [0, 1] }, { picked: [] }, { picked: [] }], [{ picked: [2] }, { picked: [] }, { picked: [] }]]) await assert.rejects(jawab(salah), { code: "choice" });
			assert.equal(cb.question?.q, q.q);
			await jawab([{ picked: [1] }, { picked: [2, 0], own: "juga w" }, { picked: [], own: "nanti saja" }]);
			await r.until("kartu di HP lain tertutup", () => cb.question === null);
			await r.quiet(a, ca);
			const said = conversation(r.b.mock.calls.at(-1)!.body).results.at(-1)!;
			assert.equal(said, askResult(asked(parseQuestions(tiga.questions) as AskQuestion[], { answers: [{ picked: [1] }, { picked: [0, 2], own: "juga w" }, { picked: [], own: "nanti saja" }] })));
			// Tercatat sebagai satu blok, dan app lama membaca isi yang sama dari tulisannya.
			for (const [c, name] of [[ca, "Agent bertanya"], [cb, "The agent asks"]] as const) {
				await r.until("tercatat", () => catatan(c).length === 1);
				const [n] = catatan(c);
				assert.deepEqual(n.ask.items, [{ q: "Pertanyaan 1?", a: ["B1"] }, { q: "Pertanyaan 2?", a: ["x", "z"], own: "juga w" }, { q: "Pertanyaan 3?", a: [], own: "nanti saja" }]);
				assert.equal(n.text, `${name}\nPertanyaan 1?\n→ B1\nPertanyaan 2?\n→ x, z, juga w\nPertanyaan 3?\n→ nanti saja`);
			}
			assert.ok(!ca.view().some((e: any) => e.v.some((v: any) => v.k === "call" && v.tool === "ask")));
			assert.match((await a.request({ t: "chat.export", chat: ca.chat })).text, /\*\*Agent bertanya\*\*[\s\S]*→ x, z, juga w/);
		} finally {
			await r.stop();
		}
	});

	test("app lama: satu pertanyaan dijawab dengan tombol, banyak pertanyaan dengan satu tulisan", async () => {
		const r = await rumah(tiga);
		try {
			const a = await r.phone();
			const c = await r.chat(a, { ref: "m1", text: "mulai" });
			await r.until("ditanya", () => c.question?.kind === "ask");
			const { q, card } = c.question!;
			assert.match(card.body.map((l) => l.text ?? l.dim).join("\n"), /^1\. Pertanyaan 1\?\n• A1 · Yang pertama\n/);
			await a.request({ t: "answer", chat: c.chat, q, choice: "send", note: "B1, x, dan terserah", seen: cardSeen(card) });
			await r.quiet(a, c);
			assert.match(conversation(r.b.mock.calls.at(-1)!.body).results.at(-1)!, /^You asked:\n1\. Pertanyaan 1\?[\s\S]*The user answered in their own words:\nB1, x, dan terserah$/);
		} finally {
			await r.stop();
		}
	});

	test("isi kartu: yang disarankan ditandai, karakter tersembunyi terlihat, dan sidiknya memuat semua pertanyaan", () => {
		const q = parseQuestions([satu(1, { question: "Hapus\u202e semua?" }), satu(2)]) as AskQuestion[];
		const [a, b] = [kartu.ask(q).card("id"), kartu.ask([q[0]!, { ...q[1]!, options: [{ label: "A2", description: "Diganti" }, q[1]!.options[1]!] }]).card("id")];
		assert.ok(!JSON.stringify(a).includes("\u202e"));
		assert.notEqual(cardSeen(a), cardSeen(b));
		assert.match(kartu.ask(parseQuestions([satu(1, { options: [{ label: "a", description: "x", recommended: true }, "b"] })]) as AskQuestion[]).card("en").options[0]!.detail!, /^recommended · x$/);
	});
});
