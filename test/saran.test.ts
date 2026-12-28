/** Saran pesan berikutnya: tandanya tidak pernah terlihat, biayanya sesuai setelannya, dan tidak ada yang terkirim sendiri. */

import { type Bangku, mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { after, describe, test } from "node:test";
import { cutNext, MAX_NEXT, type Next, NEXT_MARK, NextCut, orderNext, parseNext } from "../packages/cli/src/agent/next.ts";
import { exportText } from "../packages/server/src/isi.ts";
import { Bench } from "./fixtures/griphub.ts";
import { Rumah } from "./fixtures/layanan.ts";
import { ERR, type MockReply } from "./fixtures/mock-router.ts";
import { conversation } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

after(selesai);

const BLOCK = "\n\n<next>\nPush draf ke main\nRilis 0.5.3\n</next>";
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Uji", "-c", "user.email=uji@example.com", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

describe("memotong blok", () => {
	/** Dipotong di setiap letak yang mungkin: hasilnya tidak boleh bergantung pada potongan alirannya. */
	const streamed = (text: string, size: number) => {
		const cut = new NextCut();
		let shown = "";
		for (let i = 0; i < text.length; i += size) {
			shown += cut.push(text.slice(i, i + size));
			if (!text.includes("`")) assert.ok(!/<n(?:e|ex|ext>?)?$/i.test(shown), `tandanya sempat terlihat: ${JSON.stringify(shown.slice(-12))}`);
		}
		return { text: shown + cut.end(), block: cut.block };
	};
	const cases: [string, string, string, string | null][] = [
		["di akhir", `Selesai.${BLOCK}`, "Selesai.", "\nPush draf ke main\nRilis 0.5.3\n"],
		["huruf besar dan spasi sesudahnya", "Selesai.\n<NEXT>\na\n</Next>\n\n", "Selesai.", "\na\n"],
		["di baris yang sama", "Selesai. <next>a</next>", "Selesai.", "a"],
		["di tengah, dengan teks sesudahnya", "Satu.\n<next>a</next>\nDua.", "Satu.\n\nDua.", "a"],
		["tidak ditutup", "Selesai.\n\n<next>\nPush dra", "Selesai.", null],
		["kosong", "Selesai.\n\n<next></next>", "Selesai.", ""],
		["hanya blok", "<next>\na\n</next>", "", "\na\n"],
		["tanpa blok", "Selesai, a < b dan <nextdoor>.\n\n", "Selesai, a < b dan <nextdoor>.\n\n", null],
		["di dalam blok kode", "Contoh:\n```xml\n<next>a</next>\n```\n", "Contoh:\n```xml\n<next>a</next>\n```\n", null],
		["di dalam kode sebaris", "Pakai `<next>` di sana.", "Pakai `<next>` di sana.", null],
	];
	for (const [name, text, shown, block] of cases)
		test(name, () => {
			assert.deepEqual(cutNext(text), { text: shown, block });
			for (const size of [1, 2, 3, 5, 7, 12]) assert.deepEqual(streamed(text, size), { text: shown, block }, `potongan ${size}`);
		});

	test("yang sangat panjang bukan saran, jadi tetap terbaca utuh", () => {
		const text = `Dokumennya:\n<next>\n${"isi yang panjang ".repeat(120)}\n</next>\nselesai`;
		assert.deepEqual(streamed(text, 9), { text, block: null });
	});

	test("jawaban yang terputus tidak meninggalkan awal tandanya", () => {
		for (const cut of ["<", "<ne", "<next", "<next>", "<next>\nPush"]) assert.equal(cutNext(`Selesai.\n${cut}`, true).text.trimEnd(), "Selesai.");
	});
});

describe("isi saran", () => {
	test("dirapikan, paling banyak tiga, dan tanpa kembar", () => {
		assert.deepEqual(parseNext('\n- Push draf ke main\n2. "Rilis 0.5.3"\n* push draf ke main.\nTulis tesnya\nSatu lagi\n'), ["Push draf ke main", "Rilis 0.5.3", "Tulis tesnya"]);
		assert.equal(parseNext("a\nb\nc\nd").length, MAX_NEXT);
		assert.deepEqual(parseNext(""), []);
	});

	test("yang berisi rahasia, perintah, atau terlalu panjang dibuang", () => {
		const secret = `ghp_${"a1B2c3D4e5".repeat(4)}`.slice(0, 40);
		assert.deepEqual(parseNext(`Pakai token ${secret}\n!rm -rf build\n/undo\n${"x".repeat(200)}\n\`\`\`\nTulis tesnya`), ["Tulis tesnya"]);
	});

	test("yang mendesak dulu, lalu dari model, lalu yang selalu ada", () => {
		assert.deepEqual(orderNext(["fix_tests", "review", "commit"], ["a", "b"]), [{ rule: "fix_tests" }, { text: "a" }, { text: "b" }]);
		assert.deepEqual(orderNext(["review", "commit"], ["a"]), [{ text: "a" }, { rule: "review" }, { rule: "commit" }]);
	});
});

describe("mesin", () => {
	const items = (b: Bangku): Next[] | undefined => (b.events.findLast((e) => e.type === "next") as any)?.items;
	const settled = (b: Bangku) => b.until("selesai", () => b.events.some((e) => e.type === "settled"));
	const asked = () => router.calls.length;
	const systemOf = (n: number) => JSON.stringify(router.calls[n]!.body);
	const purposes = (b: Bangku) => b.entries().filter((e) => e.type === "custom" && e.data?.purpose).map((e) => e.data.purpose);

	for (const [api, model] of [["responses", "gpt-5.6-luna"], ["messages", "claude-sonnet-5"], ["chat/completions", "glm-5.1"]] as const)
		test(`model sesi: tanpa permintaan tambahan, dan bloknya tidak ada di mana pun (${api})`, async () => {
			replies(() => ({ text: `Selesai semuanya.${BLOCK}`, paceMs: 1 }));
			const b = await mesin({}, { settings: { model } });
			const from = asked();
			await b.engine.send("kerjakan");
			await settled(b);
			assert.equal(asked() - from, 1, "tidak ada permintaan tambahan");
			assert.ok(systemOf(from).includes(NEXT_MARK));
			assert.deepEqual(items(b), [{ text: "Push draf ke main" }, { text: "Rilis 0.5.3" }]);
			assert.deepEqual(purposes(b), []);
			// Layar yang mengalir, berkas chat, dan ekspor.
			// Promptnya sendiri memuat contoh tandanya, jadi pesan sistem tidak dihitung.
			const live = b.events.filter((e) => e.type === "session").map((e) => JSON.stringify((e as any).event)).filter((x) => !x.includes('"role":"system"'));
			const file = readFileSync(b.engine.session.sessionManager.getSessionFile()!, "utf8").split("\n").filter((x) => !x.includes('"role":"system"')).join("\n");
			assert.ok(live.length > 5 && file.includes("Selesai semuanya."));
			const out = exportText(b.entries(), { project: b.project, lang: "id", name: null }).text;
			assert.match(out, /Selesai semuanya\./);
			for (const x of [...live, file, out]) assert.ok(!/<\/?next|Push draf/i.test(x), x.slice(0, 300));
			// Giliran berikutnya juga tidak membawanya kembali ke model.
			await b.engine.send("lanjut");
			assert.ok(!systemOf(asked() - 1).includes("Push draf"));
			await b.close();
		});

	test("blok rusak atau tidak ada: saran dari keadaan tetap tampil, tanpa galat", async () => {
		const b = await mesin({}, { mode: "ask_risky" });
		git(b.project, "init", "-qb", "main");
		for (const text of ["Selesai.\n\n<next>\nPush dra", "Selesai.", "Selesai.\n<next>\n\n</next>"]) {
			b.events.length = 0;
			replies((c) => (conversation(c.body).rounds === 0 ? { tool: call("write", { path: `a${Math.random()}.txt`, content: "x\n" }) } : { text }));
			await b.engine.send("buat berkas");
			await settled(b);
			await b.until("saran", () => (items(b)?.length ?? 0) > 0);
			assert.deepEqual(items(b), [{ rule: "review" }, { rule: "commit" }], text);
			assert.equal((b.events.findLast((e) => e.type === "turn") as any).summary.error, undefined);
		}
		// Setelah di-commit tidak ada lagi yang ditawarkan.
		git(b.project, "add", "-A");
		git(b.project, "commit", "-qm", "semua");
		b.events.length = 0;
		replies(() => ({ text: "Ya." }));
		await b.engine.send("sudah?");
		await settled(b);
		assert.deepEqual(items(b) ?? [], []);
		await b.close();
	});

	test("termurah atau model tertentu: tepat satu permintaan, tercatat sebagai saran, dan hanya memuat pesan terakhir", async () => {
		for (const suggest of ["cheapest", "glm-5.1"]) {
			replies((c) => (systemHas(c.body, "You suggest what") ? { text: "Tulis tesnya\nPush ke main" } : { text: "Selesai semuanya." }));
			const b = await mesin({}, { settings: { suggest } });
			await b.engine.send("pesan lama yang tidak perlu ikut");
			await settled(b);
			b.events.length = 0;
			const from = asked();
			await b.engine.send("pesan terakhir");
			await settled(b);
			assert.equal(asked() - from, 2);
			assert.ok(!systemOf(from).includes(NEXT_MARK), "model sesi tidak diminta menulis blok");
			const side = router.calls[from + 1]!;
			const text = JSON.stringify(side.body);
			assert.ok(text.includes("pesan terakhir") && text.includes("Selesai semuanya.") && !text.includes("pesan lama"));
			if (suggest !== "cheapest") assert.equal(side.model, suggest);
			assert.deepEqual(items(b), [{ text: "Tulis tesnya" }, { text: "Push ke main" }]);
			assert.ok(purposes(b).length > 0 && purposes(b).every((p) => p === "suggest"));
			await b.close();
		}
	});

	test("permintaan sarannya gagal: sekali saja, dan tidak ada yang terganggu", async () => {
		replies((c) => (systemHas(c.body, "You suggest what") ? ERR.upstream && { error: ERR.upstream } : { text: "Selesai." }) as MockReply);
		const b = await mesin({}, { settings: { suggest: "cheapest" } });
		const from = asked();
		await b.engine.send("kerjakan");
		await settled(b);
		assert.equal(asked() - from, 2);
		assert.deepEqual([items(b) ?? [], (b.events.findLast((e) => e.type === "turn") as any).summary.error], [[], undefined]);
		assert.ok(!b.events.some((e) => e.type === "gateway"), "tidak ada kabar mencoba ulang");
		await b.close();
	});

	test("mati: tidak diminta, dan tidak ada permintaan tambahan", async () => {
		replies(() => ({ text: "Selesai." }));
		const b = await mesin({}, { settings: { suggest: "off" } });
		const from = asked();
		await b.engine.send("kerjakan");
		await settled(b);
		assert.equal(asked() - from, 1);
		assert.ok(!systemOf(from).includes(NEXT_MARK));
		await b.close();
	});

	test("batas kredit tidak pernah ditanyakan karena saran", async () => {
		replies((c) => ({ text: systemHas(c.body, "You suggest what") ? "Tidak sampai" : "Selesai.", usage: { input: 60_000, output: 2_000 } }));
		const b = await mesin({}, { settings: { suggest: "glm-5.1" }, limit: { session: 0.02 } });
		await b.engine.send("kerjakan").catch(() => {});
		await settled(b);
		assert.ok(!items(b)?.some((x) => "text" in x));
		await b.close();
	});

	test("dihentikan: Lanjutkan; galat router: Coba lagi, dan Kirim nanti hanya karena kuota", async () => {
		replies(() => ({ text: "tulisan yang panjang ".repeat(60), paceMs: 5 }));
		let b: Bangku = await mesin({ event: (e) => void (e.type === "session" && e.event.type === "message_update" && b.engine.abort()) });
		await b.engine.send("tulis");
		await settled(b);
		assert.deepEqual(items(b), [{ rule: "continue" }]);
		await b.close();

		const failing = async (error: MockReply["error"]) => {
			// Sudah ada jawaban sebelumnya di giliran itu, jadi pesannya tidak dikembalikan.
			replies((c) => (conversation(c.body).rounds === 0 ? { tool: call("grep", { pattern: "x" }) } : { error: error! }));
			b = await mesin();
			await b.engine.send("cari");
			await settled(b);
			const got = items(b);
			await b.close();
			return got;
		};
		assert.deepEqual(await failing({ status: 400, body: { error: "Invalid request", code: "invalid_request" } }), [{ rule: "retry" }]);
		assert.deepEqual(await failing(ERR.noCredits), [{ rule: "retry" }, { rule: "later" }]);
	});

	test("giliran baru dan chat lain menghapus saran yang tadi", async () => {
		replies(() => ({ text: `Selesai.${BLOCK}` }));
		const b = await mesin();
		await b.engine.send("satu");
		await settled(b);
		assert.equal(items(b)?.length, 2);
		replies(() => ({ text: "Sudah." }));
		const from = b.events.length;
		await b.engine.send("dua");
		assert.deepEqual((b.events.slice(from).find((e) => e.type === "next") as any).items, []);
		replies(() => ({ text: `Selesai.${BLOCK}` }));
		await b.engine.send("tiga");
		await b.until("saran", () => items(b)?.length === 2);
		await b.engine.open({ kind: "new" });
		assert.deepEqual(items(b), []);
		await b.close();
	});

	const systemHas = (body: any, what: string) => conversation(body).system.includes(what);
});

describe("terminal", { concurrency: 3 }, () => {
	const answers = [[/./, [{ text: `Selesai semuanya.${BLOCK}` }]]] as any;

	test("tampil samar, Enter di kolom kosong tidak mengirim, Tab mengisi dan berganti, mengetik menghapus", () =>
		withTui(answers, {}, async (u) => {
			await u.say("kerjakan");
			const first = await u.see(/✦ Push draf ke main .*Tab 1\/2/);
			assert.ok(!first.includes("<next"));
			const calls = u.bench.mock.calls.length;
			u.key("enter");
			await sleep(300);
			assert.equal(u.bench.mock.calls.length, calls, "Enter di kolom kosong tidak mengirim");
			await u.see(/Tab 1\/2/);
			u.key("tab");
			await u.see(/› Push draf ke main/);
			u.key("tab");
			await u.see(/› Rilis 0\.5\.3/);
			await sleep(200);
			assert.equal(u.bench.mock.calls.length, calls, "mengisi tidak mengirim");
			// Diubah lalu dikosongkan: sarannya tidak kembali.
			u.raw("!");
			await u.see(/Rilis 0\.5\.3!/);
			u.key("ctrlC");
			await u.see("Tulis pesan");
			assert.ok(!/Tab 1/.test(await u.screen()));
		}));

	test("panah kanan mengisi, dan chat baru tidak membawanya", () =>
		withTui(answers, {}, async (u) => {
			await u.say("kerjakan");
			await u.see(/Tab 1\/2/);
			u.key("right");
			await u.see(/› Push draf ke main/);
			u.key("enter");
			await u.see(/Tab 1\/2/);
			await u.say("/new");
			await u.see("Tulis pesan");
			assert.ok(!/Push draf ke main.*Tab/.test(await u.screen()));
		}));

	test("setelannya di /settings, dan berlaku mulai pesan berikutnya", () =>
		withTui([[/./, [{ text: "Selesai." }]]], {}, async (u) => {
			await u.say("/settings");
			await u.see("Setelan");
			for (let i = 0; i < 30 && !/› +\d* *Saran lanjutan/.test(await u.screen()); i++) {
				u.key("down");
				await sleep(30);
			}
			assert.match(await u.screen(), /Saran lanjutan +Model sesi/);
			u.key("enter");
			await u.answer("tanpa permintaan tambahan", "4");
			await u.see(/Saran lanjutan +Mati/);
			u.key("esc");
			await u.say("halo");
			await u.see("Selesai.");
			assert.ok(!JSON.stringify(u.bench.mock.calls.at(-1)!.body).includes(NEXT_MARK));
		}));
});

describe("layanan dan skrip", { concurrency: 2 }, () => {
	test("HP: sarannya sampai dengan keadaan diam, dalam bahasa HP-nya, dan hilang di giliran baru atau saat agent bertanya", async () => {
		let step = 0;
		const r = await Rumah.start((c) => {
			const { rounds } = conversation(c.body);
			if (step === 0) return rounds === 0 ? { tool: call("write", { path: "a.txt", content: "x\n" }) } : { text: `Selesai.${BLOCK}` };
			return rounds === 0 ? { tool: call("ask", { questions: [{ question: "Yang mana?", header: "Pilih", options: [{ label: "A", description: "Satu" }, { label: "B", description: "Dua" }] }] }) } : { text: "Baik." };
		}, { devices: ["d_1", "d_2", "d_3"] });
		try {
			git(r.b.project, "init", "-qb", "main");
			const [a, b] = [await r.phone("d_1"), await r.phone("d_2", "en")];
			const c = await r.chat(a, { ref: "m1", text: "buat berkas" });
			const d = await b.open(c.chat);
			await r.quiet(a, c);
			await r.until("saran di dua HP", () => c.state.next?.length === 3 && d.state.next?.length === 3);
			assert.deepEqual(c.state.next!.slice(0, 2), [{ label: "Push draf ke main", text: "Push draf ke main", ai: true }, { label: "Rilis 0.5.3", text: "Rilis 0.5.3", ai: true }]);
			assert.deepEqual(d.state.next!.slice(0, 2), c.state.next!.slice(0, 2));
			assert.ok(!c.state.next![2]!.ai && c.state.next![2]!.label !== d.state.next![2]!.label, "yang dari keadaan ikut bahasa HP");
			assert.ok(!/<\/?next|Push draf/i.test(JSON.stringify([c.view(), a.rows.get(c.chat)])), "tidak ada di isi chat atau daftar chat");
			// HP yang baru membuka chatnya mendapat saran yang sama.
			const e = await (await r.phone("d_3")).open(c.chat);
			assert.equal(e.state.next?.length, 3);
			step = 1;
			await a.send(c.chat, { ref: "m2", text: "lanjut" });
			await r.until("agent bertanya", () => c.question?.kind === "ask");
			assert.equal(c.state.next, undefined);
			await r.choose(a, c, "ask", "o1");
			await r.quiet(a, c);
		} finally {
			await r.stop();
		}
	});

	test("setelannya dibaca dan disimpan dari HP, dan yang tidak dikenal ditolak", async () => {
		const r = await Rumah.start(() => ({ text: "Selesai." }));
		try {
			const k = await r.phone();
			await k.request({ t: "models" });
			const ask = async (to?: string) => ((await k.request({ t: "suggest", ...(to && { to }) })) as any).now;
			assert.equal(await ask(), "session");
			assert.equal(await ask("gpt-5.6-luna"), "gpt-5.6-luna");
			await assert.rejects(ask("model-yang-tidak-ada"));
			assert.equal(await ask("off"), "off");
			assert.equal(await ask(), "off");
			const c = await r.chat(k, { ref: "m1", text: "halo" });
			await r.quiet(k, c);
			assert.ok(!JSON.stringify(r.b.mock.calls.at(-1)!.body).includes(NEXT_MARK));
		} finally {
			await r.stop();
		}
	});

	test("mode skrip: tidak diminta dan tidak dicetak", async () => {
		const b = await Bench.start({ reply: () => ({ text: "Selesai." }) });
		try {
			for (const suggest of ["session", "cheapest"]) {
				b.setting({ model: "gpt-5.6-luna", suggest });
				const from = b.mock.calls.length;
				const x = await b.run(["-p", "kerjakan"]);
				assert.deepEqual([x.code, x.stdout.trim()], [0, "Selesai."]);
				assert.equal(b.mock.calls.length - from, 1);
				assert.ok(!JSON.stringify(b.mock.calls[from]!.body).includes(NEXT_MARK));
			}
		} finally {
			await b.stop();
		}
	});
});
