/** Saran yang ditulis model sebagai panggilan tool: tetap menjadi saran, tanpa langkah gagal, tanpa giliran ulang, dan tanpa format tool di jawaban. */

import { type Bangku, mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, describe, test } from "node:test";
import { callText, cutNext, type Next, NEXT_MARK, NextCut, parseNext, withoutCalls } from "../packages/cli/src/agent/next.ts";
import { exportText } from "../packages/server/src/isi.ts";
import { drawBranch, Gambar } from "../packages/server/src/tampil.ts";
import { Rumah } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

after(selesai);

/** Seperti di layar pengguna: tanpa tag pembuka parameter, dan dengan spasi sesudah garisnya. */
const SEEN = `<｜DSML｜ calls>\n<｜DSML｜ invoke name="next">\nhapus backup-nya juga\nsk-bansos lain ada?</｜DSML｜ parameter>\n</｜DSML｜ invoke>\n</｜DSML｜ calls>`;
const TWO = ["hapus backup-nya juga", "sk-bansos lain ada?"];
const dsml = (wrap: string, inner: string) => `<｜DSML｜${wrap}>\n<｜DSML｜invoke name="next">\n${inner}\n</｜DSML｜invoke>\n</｜DSML｜${wrap}>`;
const FORMS: [string, string][] = [
	["DSML seperti di layar", SEEN],
	["DSML utuh, satu parameter", dsml("function_calls", '<｜DSML｜parameter name="messages" string="true">hapus backup-nya juga\nsk-bansos lain ada?</｜DSML｜parameter>')],
	["DSML utuh, daftar JSON", dsml("tool_calls", '<｜DSML｜parameter name="messages" string="false">["hapus backup-nya juga", "sk-bansos lain ada?"]</｜DSML｜parameter>')],
	["DSML, satu parameter per saran", dsml("tool_calls", '<｜DSML｜parameter name="a" string="true">hapus backup-nya juga</｜DSML｜parameter>\n<｜DSML｜parameter name="b" string="true">sk-bansos lain ada?</｜DSML｜parameter>')],
	["DSML dengan garis biasa dan <next> di dalamnya", '<|DSML|tool_calls><|DSML|invoke name="next"><next>\nhapus backup-nya juga\nsk-bansos lain ada?\n</next></|DSML|invoke></|DSML|tool_calls>'],
	["DSML tanpa pembungkus", '<｜DSML｜invoke name="next">\n<｜DSML｜parameter name="x">hapus backup-nya juga\nsk-bansos lain ada?</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜calls>'],
	["dua panggilan", '<｜DSML｜invoke name="next">hapus backup-nya juga</｜DSML｜invoke>\n<｜DSML｜invoke name="next">sk-bansos lain ada?</｜DSML｜invoke>'],
	["DSML yang penutup luarnya hilang", SEEN.slice(0, SEEN.lastIndexOf("\n"))],
	["DSML yang penutup luarnya terpotong", SEEN.slice(0, -5)],
	["invoke biasa", '<function_calls>\n<invoke name="next">\n<parameter name="items">hapus backup-nya juga\nsk-bansos lain ada?</parameter>\n</invoke>\n</function_calls>'],
	["MiniMax", '<minimax:tool_call>\n<invoke name="next">\n<parameter name="items">["hapus backup-nya juga","sk-bansos lain ada?"]</parameter>\n</invoke>\n</minimax:tool_call>'],
	["JSON di tool_call", '<tool_call>\n{"name": "next", "arguments": {"messages": ["hapus backup-nya juga", "sk-bansos lain ada?"]}}\n</tool_call>'],
	["GLM", "<tool_call>next\n<arg_key>messages</arg_key>\n<arg_value>hapus backup-nya juga\nsk-bansos lain ada?</arg_value>\n</tool_call>"],
	["Qwen", "<tool_call>\n<function=next>\n<parameter=messages>\nhapus backup-nya juga\nsk-bansos lain ada?\n</parameter>\n</function>\n</tool_call>"],
	["DeepSeek lama", '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>next\n```json\n{"messages":["hapus backup-nya juga","sk-bansos lain ada?"]}\n```<｜tool▁call▁end｜><｜tool▁calls▁end｜>'],
	["Kimi", '<|tool_calls_section_begin|><|tool_call_begin|>functions.next:0<|tool_call_argument_begin|>{"messages":["hapus backup-nya juga","sk-bansos lain ada?"]}<|tool_call_end|><|tool_calls_section_end|>'],
];
const LEAK = /DSML|invoke|tool_?call|function|parameter|backup-nya|tool▁/i;

describe("format tool di teks", () => {
	const streamed = (text: string, size: number, clean: boolean) => {
		const cut = new NextCut();
		let shown = "";
		for (let i = 0; i < text.length; i += size) {
			shown += cut.push(text.slice(i, i + size));
			if (clean) assert.ok(!shown.includes("<"), `tandanya sempat terlihat: ${JSON.stringify(shown.slice(-20))}`);
		}
		return { text: shown + cut.end(), block: cut.block };
	};
	for (const [name, form] of FORMS)
		test(name, () => {
			for (const [text, shown] of [[`Selesai.\n\n${form}`, "Selesai."], [`Selesai. ${form}\n`, "Selesai."], [form, ""]] as const) {
				const whole = cutNext(text);
				assert.equal(whole.text, shown);
				assert.deepEqual(parseNext(whole.block!), TWO);
				for (const size of [1, 2, 3, 5, 7, 12, 50]) assert.deepEqual(streamed(text, size, true), whole, `potongan ${size}`);
				assert.equal(withoutCalls(text).trim(), shown);
			}
			// Model khusus saran yang menjawab dengan format yang sama.
			assert.deepEqual(parseNext(form), TWO);
		});

	test("terputus di huruf mana pun: tidak ada sisanya", () => {
		for (const [name, form] of FORMS)
			for (let n = 1; n <= form.length; n++) assert.equal(cutNext(`Selesai.\n\n${form.slice(0, n)}`, true).text.trimEnd(), "Selesai.", `${name}: ${form.slice(0, n)}`);
	});

	test("berhenti sebelum ditutup: tidak ada sisanya", () => {
		for (const x of ["<｜DSML｜ calls>", '<｜DSML｜ calls>\n<｜DSML｜ invoke name="next">', '<｜DSML｜ calls>\n<｜DSML｜ invoke name="next">\nhapus back']) assert.deepEqual(cutNext(`Selesai.\n\n${x}`), { text: "Selesai.", block: null });
	});

	test("yang dibahas dan yang milik tool lain tetap utuh", () => {
		const keep = [
			`Contohnya:\n\n\`\`\`xml\n${SEEN}\n\`\`\`\n\nItu format DeepSeek.`,
			'Tag `<｜DSML｜ invoke name="next">` bocor ke jawaban, juga `<tool_call>`.',
			'Tag <｜DSML｜ invoke name="next"> bocor ke jawaban, jadi dipotong.',
			"Model lain memakai <tool_call> dan <function=nama> untuk itu.",
			"Tulis <tool_call>",
			dsml("calls", "x").replace('"next"', '"bash"'),
			'<tool_call>\n{"name": "read", "arguments": {"path": "next.ts"}}\n</tool_call>',
			`<function_calls>\n<invoke name="read"><parameter name="path">next</parameter></invoke>\n</function_calls>\nselesai`,
			`<invoke name="next">${"isi yang panjang ".repeat(200)}</invoke> selesai`,
			"Kalau a < b dan c <| d, pakai List<function> atau <invoice>.",
			"<function name='next'>",
		];
		for (const text of keep) {
			assert.deepEqual(cutNext(text), { text, block: null });
			for (const size of [1, 3, 7]) assert.deepEqual(streamed(text, size, false), { text, block: null }, text.slice(0, 60));
			assert.equal(withoutCalls(text), text);
		}
		// `<next>` di chat lama tidak pernah disimpan kalau memang diminta, jadi yang ada di sana adalah isi jawaban.
		assert.equal(withoutCalls("Pakai <next>a</next> dan <invoke>."), "Pakai <next>a</next> dan <invoke>.");
	});

	test("argumen panggilan dalam susunan apa pun", () => {
		for (const args of [{ messages: TWO }, { text: TWO.join("\n") }, { messages: JSON.stringify(TWO) }, { a: TWO[0], b: TWO[1] }, { suggestions: TWO.map((text) => ({ text })) }, TWO]) assert.deepEqual(parseNext(callText(args)), TWO);
		assert.equal(callText({}), "");
		assert.equal(callText(null), "");
	});
});

const items = (b: Bangku): Next[] | undefined => (b.events.findLast((e) => e.type === "next") as any)?.items;
const settled = (b: Bangku) => b.until("selesai", () => b.events.some((e) => e.type === "settled"));
const clean = (x: string) => !x.includes('"role":"system"');

describe("mesin", () => {
	for (const model of ["deepseek-v4.1-flash", "gpt-5.6-luna", "claude-sonnet-5"])
		test(`panggilan tool next: saran, bukan langkah gagal, dan satu permintaan saja (${model})`, async () => {
			replies((c) => (conversation(c.body).rounds === 0 ? { text: "Sudah dihapus.", thinking: "pikir", tool: call("next", { messages: TWO }), paceMs: 1 } : { text: "Diulang." }));
			const b = await mesin({}, { settings: { model } });
			const from = router.calls.length;
			await b.engine.send("hapus aja");
			await settled(b);
			assert.equal(router.calls.length - from, 1, "tidak ada giliran ulang");
			assert.deepEqual(items(b), TWO.map((text) => ({ text })));
			const live = b.events.filter((e) => e.type === "session").map((e) => JSON.stringify((e as any).event)).filter(clean);
			const file = readFileSync(b.engine.session.sessionManager.getSessionFile()!, "utf8").split("\n").filter(clean).join("\n");
			assert.ok(live.length > 3 && file.includes("Sudah dihapus."));
			for (const x of [...live, file]) assert.ok(!/"toolCall"|"toolResult"|tool_execution|not found|backup-nya/i.test(x), x.slice(0, 300));
			assert.equal((b.events.findLast((e) => e.type === "turn") as any).summary.error, undefined);
			// Chatnya tetap bisa dilanjutkan.
			replies(() => ({ text: "Baik." }));
			await b.engine.send("lanjut");
			assert.ok(!JSON.stringify((router.calls.at(-1)!.body as any)).includes("backup-nya"));
			await b.close();
		});

	test("bersama panggilan sungguhan: yang sungguhan tetap jalan, next tidak tercatat", async () => {
		replies((c) => (conversation(c.body).rounds === 0 ? { tools: [call("next", { messages: TWO }), call("write", { path: "a.txt", content: "x\n" })] } : { text: "Selesai." }));
		const b = await mesin({}, { settings: { model: "deepseek-v4.1-flash" } });
		const from = router.calls.length;
		await b.engine.send("tulis");
		await settled(b);
		assert.equal(router.calls.length - from, 2);
		assert.equal(readFileSync(`${b.project}/a.txt`, "utf8"), "x\n");
		const names = b.entries().filter((e) => e.type === "message" && e.message.role === "toolResult").map((e) => e.message.toolName);
		assert.deepEqual(names, ["write"]);
		await b.close();
	});

	test("DSML yang bocor ke teks: saran, dan tidak ada di aliran, berkas, ekspor, atau permintaan berikutnya", async () => {
		for (const form of [SEEN, FORMS[1]![1]]) {
			replies(() => ({ text: `Sudah dihapus semua.\n\n${form}`, paceMs: 1 }));
			const b = await mesin({}, { settings: { model: "deepseek-v4.1-flash" } });
			await b.engine.send("hapus aja");
			await settled(b);
			assert.deepEqual(items(b), TWO.map((text) => ({ text })));
			const live = b.events.filter((e) => e.type === "session").map((e) => JSON.stringify((e as any).event)).filter(clean);
			const file = readFileSync(b.engine.session.sessionManager.getSessionFile()!, "utf8").split("\n").filter(clean).join("\n");
			for (const x of [...live, file, exportText(b.entries(), { project: b.project, lang: "id", name: null }).text]) assert.ok(!/DSML|invoke name|backup-nya/.test(x), x.slice(0, 300));
			await b.engine.send("lanjut");
			assert.ok(!JSON.stringify((router.calls.at(-1)!.body as any).messages).includes("DSML"));
			await b.close();
		}
	});

	test("dihentikan di tengah DSML: tidak ada sisanya", async () => {
		let stop = false;
		const b: Bangku = await mesin({ event: (e) => void (!stop && e.type === "session" && e.event.type === "message_update" && JSON.stringify(e.event.message).includes("kalimat 9") && (stop = true) && setTimeout(() => b.engine.abort(), 40)) }, { settings: { model: "deepseek-v4.1-flash" } });
		replies(() => ({ text: `${Array.from({ length: 10 }, (_, i) => `kalimat ${i}`).join(" ")}\n\n${SEEN}`, paceMs: 10 }));
		await b.engine.send("tulis");
		await settled(b);
		const file = readFileSync(b.engine.session.sessionManager.getSessionFile()!, "utf8").split("\n").filter(clean).join("\n");
		assert.ok(file.includes("kalimat 9") && !/DSML|backup-nya/.test(file));
		await b.close();
	});

	test("jawaban yang membahas formatnya di blok kode tetap utuh", async () => {
		const text = `Ini format DeepSeek:\n\n\`\`\`\n${SEEN}\n\`\`\`\n\nRouter yang membacanya.`;
		replies(() => ({ text, paceMs: 1 }));
		const b = await mesin({}, { settings: { model: "deepseek-v4.1-flash" } });
		await b.engine.send("jelaskan");
		await settled(b);
		assert.equal(b.entries().findLast((e) => e.type === "message" && e.message.role === "assistant").message.content.find((c: any) => c.type === "text").text, text);
		assert.deepEqual(items(b) ?? [], []);
		await b.close();
	});
});

describe("chat lama yang sudah terlanjur memuatnya", () => {
	test("dibuka lagi: langkah gagal dan teksnya tidak tampil, dan tidak dikirim lagi ke model", async () => {
		const answer = `Sudah dihapus semua.\n\n${SEEN}`;
		const at = Date.now();
		const message = (id: string, parentId: string, message: any) => ({ type: "message", id, parentId, timestamp: new Date(at).toISOString(), message: { timestamp: at, ...message } });
		replies(() => ({ text: "Halo." }));
		const b = await mesin({}, { settings: { model: "deepseek-v4.1-flash" } });
		await b.engine.send("halo");
		await settled(b);
		const sm = b.engine.session.sessionManager;
		const file = sm.getSessionFile()!;
		const model = b.entries().findLast((e) => e.type === "message" && e.message.role === "assistant").message;
		const last = sm.getBranch().at(-1)!.id;
		const old = [
			message("aaaa0001", last, { role: "assistant", ...model, content: [{ type: "text", text: "Konfigurasi selesai." }, { type: "toolCall", id: "call_x", name: "next", arguments: { messages: TWO } }], stopReason: "toolUse" }),
			message("aaaa0002", "aaaa0001", { role: "toolResult", toolCallId: "call_x", toolName: "next", content: [{ type: "text", text: "Tool next not found" }], isError: true }),
			message("aaaa0003", "aaaa0002", { role: "assistant", ...model, content: [{ type: "text", text: answer }] }),
		];
		writeFileSync(file, `${readFileSync(file, "utf8").trimEnd()}\n${old.map((e) => JSON.stringify(e)).join("\n")}\n`);
		const drawn = JSON.stringify(drawBranch([...b.entries(), ...old], new Gambar("id", b.project)));
		assert.ok(drawn.includes("Konfigurasi selesai.") && drawn.includes("Sudah dihapus semua."));
		assert.ok(!/DSML|Memakai next|not found|backup-nya/.test(drawn), drawn);
		const out = exportText([...b.entries(), ...old], { project: b.project, lang: "id", name: null }).text;
		assert.ok(out.includes("Sudah dihapus semua.") && !/DSML|next|backup-nya/.test(out), out);
		await b.engine.open({ kind: "file", path: file });
		await b.engine.send("lanjut");
		const sent = JSON.stringify((router.calls.at(-1)!.body as any).messages);
		assert.ok(sent.includes("Sudah dihapus semua.") && !sent.includes("DSML"));
		assert.ok(readFileSync(file, "utf8").includes("DSML"), "berkas chatnya sendiri tidak diubah");
		await b.close();
	});
});

describe("terminal dan HP", { concurrency: 2 }, () => {
	for (const [name, reply] of [["panggilan tool", { text: "Selesai semuanya.", tool: call("next", { messages: TWO }) }], ["DSML", { text: `Selesai semuanya.\n\n${SEEN}` }]] as const)
		test(`terminal: ${name}`, () =>
			withTui([[/./, [reply, { text: "Diulang." }]]] as any, {}, async (u) => {
				await u.say("kerjakan");
				const s = await u.see(/✦ hapus backup-nya juga .*Tab 1\/2/);
				assert.ok(s.includes("Selesai semuanya.") && !/DSML|Memakai next|Diulang/.test(s), s);
				assert.equal(u.bench.mock.calls.length, 1);
			}));

	test("subagent tidak diminta menulis saran, dan saran agent utama tetap terbaca sesudahnya", () =>
		withTui(
			[
				[/^cari/, [{ tool: call("subagent", { title: "Cari login", task: "TUGAS-1: cari" }) }, { text: `Ketemu.\n\n${SEEN}` }]],
				[/^TUGAS-1/, [{ text: "Login ada di a.js." }]],
			],
			{},
			async (u) => {
				await u.say("cari");
				const s = await u.see(/✦ hapus backup-nya juga .*Tab 1\/2/);
				assert.ok(s.includes("Ketemu.") && !s.includes("DSML"), s);
				const sub = u.bench.mock.calls.filter((c) => /You are a subagent/.test(conversation(c.body).system));
				assert.equal(sub.length, 1);
				assert.ok(!conversation(sub[0]!.body).system.includes(NEXT_MARK));
				assert.equal(u.bench.mock.calls.length, 3);
			},
		));

	test("HP: sarannya sampai, tanpa langkah next dan tanpa DSML, juga setelah dibuka lagi", async () => {
		let form: any;
		const r = await Rumah.start((c) => (conversation(c.body).rounds === 0 ? form : { text: "Diulang." }), { devices: ["d_1", "d_2"] });
		try {
			const a = await r.phone("d_1");
			let n = 0;
			for (form of [{ text: "Selesai.", tool: call("next", { messages: TWO }), paceMs: 2 }, { text: `Selesai.\n\n${SEEN}`, paceMs: 2 }]) {
				const c = await r.chat(a, { ref: `m${++n}`, text: "kerjakan" });
				await r.quiet(a, c);
				await r.until("saran", () => c.state.next?.length === 2);
				assert.deepEqual(c.state.next!.map((x) => x.text), TWO);
				const d = await (await r.phone("d_2")).open(c.chat);
				for (const x of [c, d]) {
					const view = JSON.stringify(x.view());
					assert.ok(view.includes("Selesai.") && !/DSML|next|not found|Diulang|backup-nya/i.test(view), view);
				}
			}
		} finally {
			await r.stop();
		}
	});
});
