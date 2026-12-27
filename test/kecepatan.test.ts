/** `tok/s` di bawah jawaban: hanya fase menulis, hanya token keluaran, dan tidak pernah lebih tinggi dari kenyataan. */

import { type Bangku, mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { drawBranch, Gambar } from "../packages/server/src/tampil.ts";
import { Pen } from "../packages/cli/src/agent/gateway.ts";
import { speed } from "../packages/cli/src/format.ts";
import { TEXT } from "../packages/cli/src/text.ts";
import { TurnBlock } from "../packages/cli/src/ui/blocks.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import { MOCK_KEY, type MockReply } from "./fixtures/mock-router.ts";
import { conversation } from "./fixtures/scenario.ts";
import { bash, call, Tui, withTui } from "./fixtures/tui.ts";

after(selesai);

const LONG = "Jawaban yang cukup panjang supaya fase menulisnya bisa diukur. ".repeat(8);
const PACE = 15;
/** Potongan 12 huruf di router tiruan. */
const PIECES = Math.ceil(LONG.length / 12);
const USAGE = { input: 5_000, output: 120 };
/** Jeda antarpotongan paling sedikit [PACE], jadi kecepatan yang benar tidak mungkin lebih tinggi dari ini. Pengatur waktu Node boleh kurang 1 ms. */
const CEILING = (USAGE.output * 1000) / ((PIECES - 1) * (PACE - 1));

const summary = (b: Bangku): any => (b.events.findLast((e) => e.type === "turn") as any).summary;
const rate = (w: { tokens: number; ms: number }) => (w.tokens * 1000) / w.ms;
const believable = (w: any) => {
	assert.ok(w, "tidak terukur");
	assert.ok(rate(w) > 0 && rate(w) <= CEILING, `${JSON.stringify(w)} lewat ${CEILING}`);
};

describe("mengukur satu jawaban", () => {
	type Step = [at: number, type: "text_delta" | "thinking_delta" | "toolcall_delta", delta: string];
	const TEXT40 = "x".repeat(40);
	const many = (type: Step[1], from: number, n: number, every: number, delta = TEXT40): Step[] => Array.from({ length: n }, (_, i) => [from + i * every, type, delta]);
	const measure = (steps: Step[], usage: { output: number; reasoning?: number }, content: any[] = [{ type: "text", text: "isi" }]) => {
		const p = new Pen(0);
		for (const [at, type, delta] of steps) p.see({ type, delta } as any, at);
		return p.written({ content, usage: usage as any });
	};

	test("token keluaran dibagi waktu dari potongan pertama sampai terakhir; menunggu sebelumnya tidak ikut", () => {
		assert.deepEqual(measure(many("text_delta", 4_000, 11, 100), { output: 100 }), { tokens: 100, ms: 1_000 });
	});

	test("tanpa teks tidak ada kecepatan, walaupun panggilan tool-nya punya token keluaran", () => {
		const steps = many("toolcall_delta", 500, 11, 100);
		assert.equal(measure(steps, { output: 100 }, [{ type: "toolCall" }]), null);
		assert.equal(measure(steps, { output: 100 }, [{ type: "text", text: "  \n" }, { type: "toolCall" }]), null);
		// Teks yang disusul panggilan tool: token dan waktu keduanya ikut.
		assert.deepEqual(measure([...many("text_delta", 500, 6, 100), ...many("toolcall_delta", 1_100, 5, 100)], { output: 100 }), { tokens: 100, ms: 1_000 });
	});

	test("jawaban yang tiba sekaligus, terlalu pendek, atau tanpa jumlah token tidak diberi angka", () => {
		assert.equal(measure(many("text_delta", 3_000, 50, 1), { output: 500 }), null, "sekaligus");
		assert.equal(measure(many("text_delta", 20_000, 11, 40), { output: 100 }), null, "menunggu 20 detik, tiba dalam 0,4 detik");
		assert.equal(measure(many("text_delta", 500, 3, 400), { output: 30 }), null, "terlalu sedikit potongan");
		assert.equal(measure(many("text_delta", 500, 11, 100), { output: 0 }), null, "penyedia tidak menyebut token");
		assert.equal(measure([], { output: 100 }), null);
	});

	test("token berpikir tidak menaikkan angkanya", () => {
		const text = many("text_delta", 5_000, 11, 100);
		// Penyedia menyebutnya: dikeluarkan bersama waktunya, terlihat atau tidak.
		assert.deepEqual(measure(text, { output: 900, reasoning: 800 }), { tokens: 100, ms: 1_000 });
		assert.deepEqual(measure([...many("thinking_delta", 1_000, 5, 900), ...text], { output: 900, reasoning: 800 }), { tokens: 100, ms: 1_000 });
		// Tidak disebut, tetapi mengalir: keduanya ikut, jadi angkanya tetap kecepatan menulis.
		assert.deepEqual(measure([...many("thinking_delta", 1_000, 40, 100), ...text], { output: 500 }), { tokens: 500, ms: 5_000 });
		// Tidak disebut dan tidak mengalir: 440 byte tidak mungkin 900 token.
		assert.equal(measure(text, { output: 900 }), null);
	});
});

describe("satu giliran", () => {
	const wrote = (r: Partial<MockReply> = {}): MockReply => ({ text: LONG, paceMs: PACE, usage: USAGE, ...r });

	for (const [api, model] of [["responses", "gpt-5.6-luna"], ["messages", "claude-sonnet-5"], ["chat/completions", "glm-5"]] as const)
		test(`tool yang lama dan menunggu tidak menurunkan angkanya, dan tersimpan di riwayat (${api})`, async () => {
			replies((c) => (conversation(c.body).rounds === 0 ? { tool: bash("sleep 1.5"), usage: { input: 5_000, output: 4_000 } } : wrote({ delayMs: 400 })));
			const b = await mesin({ permission: async () => ({ action: "once" }) as any }, { settings: { model } });
			await b.engine.send("kerjakan");
			const s = summary(b);
			believable(s.written);
			assert.equal(s.written.tokens, USAGE.output, "token panggilan tool tidak ikut");
			// Dari seluruh giliran, angkanya tidak sampai separuhnya.
			assert.ok(s.ms > 1_900 && rate({ tokens: USAGE.output, ms: s.ms }) < rate(s.written) / 2, JSON.stringify(s));
			assert.deepEqual((b.events.findLast((e) => e.type === "settled") as any).summary.written, s.written, "biaya yang menyusul tidak mengubahnya");
			// Yang dibaca ulang dari berkas, juga oleh HP, membawa angka yang sama.
			const turns = drawBranch(b.entries(), new Gambar("id", b.project)).flatMap((e) => e.v).filter((v) => v.k === "turn");
			assert.ok(turns.length > 0 && turns.every((v: any) => v.written.ms === s.written.ms && v.written.tokens === s.written.tokens), JSON.stringify(turns));
			await b.close();
		});

	test("giliran yang hanya memanggil tool tidak punya angka", async () => {
		// Berhenti di tool: jawaban teksnya tidak pernah datang.
		replies(() => ({ tool: call("grep", { pattern: `kata${Math.random()}` }), usage: { input: 5_000, output: 900 } }));
		let n = 0;
		const b: Bangku = await mesin({ event: (e) => void (e.type === "session" && e.event.type === "tool_execution_end" && ++n === 3 && b.engine.abort()) });
		await b.engine.send("cari terus");
		const s = summary(b);
		assert.ok(s.requests >= 3 && s.tokens > 2_700, JSON.stringify(s));
		assert.equal(s.written, undefined);
		const [turn] = drawBranch(b.entries(), new Gambar("id", b.project)).flatMap((e) => e.v).filter((v) => v.k === "turn");
		assert.ok(turn && !("written" in turn));
		await b.close();
	});

	test("giliran yang dihentikan di tengah jawaban tidak mengarang angka", async () => {
		// Token yang belum dihitung router tidak ditebak dari teks yang sempat datang.
		replies(() => wrote());
		let seen = 0;
		const b: Bangku = await mesin({ event: (e) => void (e.type === "session" && e.event.type === "message_update" && ++seen === 20 && b.engine.abort()) });
		await b.engine.send("tulis");
		assert.deepEqual([summary(b).aborted, summary(b).written], [true, undefined]);
		await b.close();
	});

	test("dihentikan setelah satu jawaban utuh: yang dihitung hanya jawaban yang utuh", async () => {
		replies((c) => (conversation(c.body).rounds === 0 ? wrote({ tool: call("grep", { pattern: "a" }) }) : wrote({ usage: { input: 5_000, output: 90_000 } })));
		let second = 0;
		const b: Bangku = await mesin({
			event: (e) => {
				if (e.type !== "session" || e.event.type !== "message_update") return;
				if (b.events.some((x) => x.type === "session" && x.event.type === "tool_execution_end") && ++second === 15) void b.engine.abort();
			},
		});
		await b.engine.send("tulis");
		const s = summary(b);
		assert.equal(s.aborted, true);
		assert.equal(s.written?.tokens, USAGE.output, JSON.stringify(s));
		believable(s.written);
		await b.close();
	});

	test("subagent menulis bersamaan, tetapi angkanya hanya dari jawaban di chat ini", async () => {
		replies((c) => {
			const { user, rounds } = conversation(c.body);
			if (user !== "bagi tugas") return { text: LONG.repeat(3), paceMs: 2, usage: { input: 5_000, output: 400 } };
			return rounds === 0 ? { tool: call("subagent", { title: "Lihat", profile: "read", task: "lihat isinya" }) } : wrote();
		});
		const b = await mesin();
		await b.engine.send("bagi tugas");
		assert.ok(router.calls.length > 2);
		assert.equal(summary(b).written?.tokens, USAGE.output);
		await b.close();
	});
});

describe("di terminal", { concurrency: 2 }, () => {
	test("bulat mulai 100, satu desimal di bawahnya", () => {
		const at = (tokens: number, ms: number) => [speed({ tokens, ms }, "id"), speed({ tokens, ms }, "en")];
		assert.deepEqual(at(1_580, 1_000), ["1.580", "1,580"]);
		assert.deepEqual(at(42, 10_000), ["4,2", "4.2"]);
		assert.deepEqual(at(9_994, 100_000), ["99,9", "99.9"]);
		assert.deepEqual(at(9_996, 100_000), ["100", "100"]);
		assert.deepEqual(at(50, 1_000), ["50,0", "50.0"]);
		assert.deepEqual(at(1, 90_000), ["0,1", "0.1"]);
	});

	const sum: any = { ms: 12_000, models: ["glm-5"], auto: false, requests: 2, floored: 0, tokens: 1_200, credits: 0.72, agents: 0, settled: true, unpriced: 0, aborted: false, unsent: false, changed: false, route: null, tests: null, written: { tokens: 1_580, ms: 1_000 } };
	const row = (s: any, lang: "id" | "en" = "id", custom = false, width = 100) => {
		const style = makeStyle({ color: false, unicode: true } as any);
		const v: any = { style: () => style, t: () => TEXT[lang], lang: () => lang, open: () => false, custom: () => custom };
		return new TurnBlock(v, s).render(width).map((l) => stripVTControlCharacters(l).trim()).filter(Boolean);
	};

	test("sesudah durasi, di kedua bahasa; tanpa ukuran barisnya seperti dulu", () => {
		assert.match(row(sum)[0]!, /Selesai · 12 dtk · 1\.580 tok\/s +glm-5 · 1k token · 0,72 kredit$/);
		assert.match(row(sum, "en")[0]!, /Done · 12s · 1,580 tok\/s +glm-5 · 1k tokens · 0\.72 credits$/);
		assert.match(row({ ...sum, written: undefined })[0]!, /Selesai · 12 dtk +glm-5/);
	});

	test("endpoint khusus: tok/s tampil, kredit tidak", () => {
		const all = row(sum, "id", true).join("\n");
		assert.match(all, /1\.580 tok\/s/);
		assert.doesNotMatch(all, /kredit|0,72/);
	});

	test("layar sempit: kecepatan tetap bersama durasinya", () => {
		const rows = row(sum, "id", false, 40);
		assert.match(rows[0]!, /Selesai · 12 dtk · 1\.580 tok\/s$/);
		assert.ok(rows.length > 1 && rows.every((l) => l.length <= 40), rows.join("\n"));
	});

	test("chat sungguhan: tampil di bawah jawaban, dan tidak ada di giliran yang tidak terukur", () =>
		withTui([[/tulis/, [{ text: LONG, paceMs: PACE, usage: USAGE }]], [/singkat/, [{ text: "Ya.", burst: true }]]], {}, async (u) => {
			await u.say("tulis");
			await u.see(/✓ Selesai · [\d,]+ dtk · [\d.,]+ tok\/s +(?:\S+ )?gpt/);
			await u.say("singkat");
			await u.see(/Ya\.\s+✓ Selesai · [\d,]+ dtk +(?:\S+ )?gpt/);
		}));

	test("endpoint khusus sungguhan: tok/s ada di bawah jawaban, kredit tidak", async () => {
		const u = await Tui.start({ plainModels: ["llama3.1:8b"], reply: () => ({ text: LONG, paceMs: PACE, usage: USAGE }) }, { env: { GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY }, settled: false }, (b) => b.setting({ language: "id", baseUrl: b.mock.origin }));
		try {
			await u.say("tulis");
			await u.see(/✓ Selesai · [\d,]+ dtk · [\d.,]+ tok\/s +(?:\S+ )?llama3\.1:8b/);
			assert.doesNotMatch(await u.all(), /kredit/i);
		} finally {
			await u.stop();
		}
	});
});
