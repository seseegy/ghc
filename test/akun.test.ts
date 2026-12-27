/** Ganti kunci, urutan model, yang baru, dan panduan untuk agent. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMANDS } from "../packages/cli/src/ui/commands.ts";
import { sortModels } from "../packages/cli/src/info.ts";
import { catalog, Ledger, newKeyIn, parseHealth, parseModels, parseRank, parseRates } from "@griphub-code/core";
import { BIN, Bench } from "./fixtures/griphub.ts";
import { MOCK_KEY, type MockOptions } from "./fixtures/mock-router.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

const NEW_KEY = "mock-kunci-baru-0123456789abcdef";
/** Tidak berawalan sama dengan kunci lama, dan di tempat yang tidak dikenal. */
const OTHER = "bentuk.lain.0123456789abcdef";

describe("ganti kunci", { concurrency: 3 }, () => {
	/** Menjalankan perintah di terminal sungguhan, karena konfirmasinya menolak masukan dari pipa. */
	const rotate = async (mock: MockOptions, typed: string) => {
		const b = await Bench.start(mock);
		mkdirSync(b.data, { recursive: true, mode: 0o700 });
		writeFileSync(join(b.data, "credentials.json"), JSON.stringify({ version: 1, key: MOCK_KEY }), { mode: 0o600 });
		const cmd = [process.execPath, "--import", fileURLToPath(new URL("./fixtures/redirect-router.mjs", import.meta.url)), BIN, "key", "rotate"].map((x) => `'${x}'`).join(" ");
		const child = spawn("script", ["-qec", cmd, "/dev/null"], { cwd: b.project, env: { PATH: process.env.PATH, HOME: b.root, LANG: "id_ID.UTF-8", TERM: "xterm", GRIPHUB_CODE_HOME: b.data, MOCK_ORIGIN: b.mock.origin, MOCK_BLOCKED: join(b.root, "blocked") }, stdio: ["pipe", "pipe", "pipe"] });
		let text = "";
		child.stdout.on("data", (d) => {
			text += d;
			if (/Ketik GANTI/.test(text) && typed) {
				child.stdin.write(`${typed}\r`);
				typed = "";
			}
		});
		const code = await new Promise<number | null>((r) => child.on("close", r));
		const key = JSON.parse(readFileSync(join(b.data, "credentials.json"), "utf8")).key;
		const called = b.mock.paths.filter((p) => p === "POST /api/user-usage/rotate").length;
		return { b, code, text, key, called };
	};
	const skip = process.platform !== "linux";

	test("kunci baru disimpan dan dipakai; tidak pernah tampil di layar", { skip }, async () => {
		const r = await rotate({ rotate: { status: 200, body: JSON.stringify({ success: true, data: { apiKey: NEW_KEY, createdAt: "2026-12-22T00:00:00Z" } }), key: NEW_KEY } }, "ganti");
		try {
			assert.equal(r.code, 0, r.text);
			assert.match(r.text, /mati di semua perangkat[\s\S]*Kunci sudah diganti/);
			assert.equal(r.key, NEW_KEY);
			assert.equal(r.called, 1);
			assert.ok(!r.text.includes(NEW_KEY) && !r.text.includes(MOCK_KEY));
		} finally {
			await r.b.stop();
		}
	});

	test("salah ketik berarti batal; router yang menolak tidak mengubah apa pun", { skip }, async () => {
		const a = await rotate({ rotate: { status: 200, body: "{}", key: NEW_KEY } }, "ya");
		assert.equal(a.called, 0);
		assert.equal(a.key, MOCK_KEY);
		assert.match(a.text, /Kuncimu tidak berubah/);
		await a.b.stop();
		const c = await rotate({ rotate: { status: 500, body: "rusak" } }, "GANTI");
		assert.equal(c.code, 1);
		assert.equal(c.called, 1, "tidak pernah diulang sendiri");
		assert.equal(c.key, MOCK_KEY);
		assert.match(c.text, /yang lama masih berlaku \(HTTP 500\)/);
		await c.b.stop();
	});

	test("jawaban yang tidak dikenali tidak hilang: disimpan ke berkas pribadi", { skip }, async () => {
		const r = await rotate({ rotate: { status: 200, body: JSON.stringify({ hasil: ["a", OTHER] }), key: OTHER } }, "GANTI");
		try {
			assert.equal(r.code, 1);
			const file = readdirSync(r.b.data).find((f) => f.startsWith("kunci-baru-"))!;
			assert.ok(readFileSync(join(r.b.data, file), "utf8").includes(OTHER));
			assert.equal(statSync(join(r.b.data, file)).mode & 0o777, 0o600);
			assert.match(r.text, /jawaban router tidak dikenali/);
			assert.ok(!r.text.includes(OTHER));
		} finally {
			await r.b.stop();
		}
	});

	test("ditolak dari skrip dan untuk kunci di environment; griphub key menjelaskan kunci terbatas", async () => {
		const b = await Bench.start({});
		try {
			assert.equal((await b.run(["key", "rotate"])).code, 2);
			assert.equal(b.mock.paths.filter((p) => p.startsWith("POST")).length, 0);
			const help = await b.run(["key"], { LANG: "id_ID.UTF-8" });
			assert.equal(help.code, 0);
			assert.match(help.stdout, /batas kredit, masa berlaku/);
		} finally {
			await b.stop();
		}
	});

	test("mengenali kunci di jawaban hanya bila tidak ragu", () => {
		const old = "gh-lama-0123456789abcdef";
		assert.equal(newKeyIn(JSON.stringify({ key: "gh-baru-0123456789abcdef" }), old), "gh-baru-0123456789abcdef");
		assert.equal(newKeyIn(JSON.stringify({ user: { note: "gh-baru-0123456789abcdef" } }), old), "gh-baru-0123456789abcdef");
		assert.equal(newKeyIn(JSON.stringify({ key: old }), old), null);
		assert.equal(newKeyIn(JSON.stringify({ key: "gh-satu-0123456789abcdef", token: "gh-dua-0123456789abcdef" }), old), null);
		assert.equal(newKeyIn(JSON.stringify({ key: "gh-****************cdef***" }), old), null);
		assert.equal(newKeyIn("bukan json", old), null);
	});
});

test("urutan model: rekomendasi, termurah per giliran, tercepat, terpopuler; yang mati selalu di bawah", () => {
	const row = (id: string) => ({ id, max_input_tokens: 200_000, max_output_tokens: 8_000, capabilities: { tools: true } });
	const ids = ["murah", "sedang-a", "sedang-b", "mahal", "mati"];
	const rates = parseRates({ pricing: { rates: ids.map((id, i) => ({ target: id, creditsPerMillion: [1, 5, 5.4, 20, 5.6][i], floorCredits: [0.5, 0.01, 0.01, 0.01, 0.01][i] })) } });
	const book = { rates, learnedFloors: {}, discount: 0, ratesAt: 1 };
	const health = parseHealth({ window: "24h", models: ids.map((model, i) => ({ model, state: model === "mati" ? "down" : "up", ttftP50Ms: [3_000, 900, 500, 2_000, 1][i], tokensPerSecond: [50, 60, 100, 300, 999][i] })) }, "24h");
	const all = catalog(parseModels({ data: ids.map(row) }), book, {}, health);
	const ledger = new Ledger(join("/tmp", `ghc-tidak-ada-${process.pid}.json`));
	assert.equal(ledger.perTurn(book, "murah"), null, "belum ada pemakaian, jadi tidak ditebak");
	for (let i = 0; i < 6; i++) ledger.observe("sedang-a", 10_000, 10_000, 500);
	for (let i = 0; i < 3; i++) ledger.turn("sedang-a", 4);
	assert.ok(Math.abs(ledger.perTurn(book, "sedang-a")! - (4 * 5 * 10_500) / 1e6) < 1e-9);
	assert.equal(ledger.perTurn(book, "murah"), 2, "minimumnya membuat model bertarif rendah justru mahal");
	const sort = (by: Parameters<typeof sortModels>[1], success = 1) => sortModels(all, by, { perTurn: (m) => ledger.perTurn(book, m), success: (m) => (m === "sedang-a" ? success : 1), known: (m) => ledger.known(m), rank: parseRank({ rows: [{ model: "mahal", requests: 9 }, { model: "mati", requests: 99 }, { model: "murah", requests: 3 }] }) }).map((m) => m.id);
	assert.deepEqual(sort("recommended"), ["sedang-a", "sedang-b", "mahal", "murah", "mati"]);
	assert.deepEqual(sort("recommended", 0.5).slice(0, 2), ["sedang-b", "sedang-a"], "yang tesnya sering gagal turun");
	assert.deepEqual(sort("cheapest"), ["sedang-a", "sedang-b", "mahal", "murah", "mati"]);
	assert.deepEqual(sort("fastest"), ["mahal", "sedang-b", "sedang-a", "murah", "mati"]);
	assert.deepEqual(sort("popular").slice(0, 2), ["mahal", "murah"]);
	assert.deepEqual(parseRank({ data: [] }), {});
});

describe("setelah pembaruan", () => {
	test("yang baru tampil sekali, dan tidak pada pemasangan pertama", () =>
		withTui([[/halo/, [{ text: "Hai." }]]], { version: "0.2.0-uji.1" }, async (u) => {
			await u.see(/Yang baru di 0\.2\.0-uji\.1[\s\S]*Tes proyek jalan sendiri/);
			await u.say("halo");
			await u.see("✓ Selesai");
			assert.doesNotMatch(await u.all(), /Yang baru di/, "hilang begitu chat dimulai");
			await u.kill();
			const next = u.again({ version: "0.2.0-uji.2" });
			await next.see(/Yang baru di 0\.2\.0-uji\.2[\s\S]*sejak awal/);
			assert.doesNotMatch(await next.all(), /Tes proyek jalan sendiri/, "yang sudah pernah dilihat tidak diulang");
			await next.kill();
			const again = u.again({ version: "0.2.0-uji.2" });
			try {
				await again.see("Chat terakhir:");
				await again.see(/^│ ›/m);
				assert.doesNotMatch(await again.all(), /Yang baru di/);
			} finally {
				await again.kill();
			}
		}));

	test("agent menjawab tentang GripHub Code dari panduan yang ikut terpasang, tanpa bertanya", async () => {
		const b = await Bench.start({ reply: scripted([[/./, [{ text: "Sebentar." }]]]) });
		try {
			await b.run(["-p", "halo"], { GRIPHUB_TEST_PACE: "0.02" });
			const { system } = conversation(b.mock.calls[0]!.body);
			const guide = /read (\S+panduan\.md) and answer from it/.exec(system)?.[1];
			assert.ok(guide && existsSync(guide), system.slice(-900));
			b.mock.opts.reply = scripted([[/./, [{ tool: call("read", { path: guide }) }, { text: "Ada di /limit." }]]]);
			const r = await b.run(["-p", "cara membatasi kredit?"], { GRIPHUB_TEST_PACE: "0.02" });
			assert.equal(r.code, 0, r.stderr);
			assert.match(conversation(b.mock.calls.at(-1)!.body).results[0]!, /# Panduan GripHub Code/);
			// Panduan app Android dibaca dengan cara yang sama saat pertanyaannya soal app di HP.
			const app = /Android app on the phone, read (\S+app\.md) instead/.exec(system)?.[1];
			assert.ok(app && existsSync(app), system.slice(-900));
			b.mock.opts.reply = scripted([[/./, [{ tool: call("read", { path: app }) }, { text: "Di Pengaturan." }]]]);
			const p = await b.run(["-p", "cara mengunci app di HP?"], { GRIPHUB_TEST_PACE: "0.02" });
			assert.equal(p.code, 0, p.stderr);
			assert.match(conversation(b.mock.calls.at(-1)!.body).results[0]!, /# Panduan app Android/);
		} finally {
			await b.stop();
		}
	});

	test("panduan menyebut setiap perintah yang ada", () => {
		const text = readFileSync(fileURLToPath(new URL("../docs/panduan.md", import.meta.url)), "utf8");
		for (const c of COMMANDS.filter((x) => !x.hidden)) assert.ok(text.includes(`/${c.name}`), c.name);
		assert.ok(text.length < 12_000, "dibaca utuh oleh agent, jadi harus tetap ringkas");
	});
});
