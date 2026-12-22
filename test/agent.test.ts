/** Bukti untuk rancangan 3.3: kunci hanya di memori, biaya nyata di riwayat, dan perilaku API 7.5, lewat proses sungguhan. */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { ERR, MOCK_KEY, type MockOptions, type MockReply } from "./fixtures/mock-router.ts";
import { Bench } from "./fixtures/griphub.ts";

const bash = (command: string): MockReply => ({ tool: { name: "bash", arguments: { command } } });
const once = (first: MockReply, then: MockReply = { text: "Selesai." }) => (_: unknown, n: number) => (n === 1 ? first : then);

async function withBench(opts: MockOptions, body: (b: Bench) => Promise<void>): Promise<void> {
	const b = await Bench.start(opts);
	try {
		await body(b);
	} finally {
		await b.stop();
	}
}

// Setiap tes punya proses, folder, dan router sendiri, jadi aman berjalan bersamaan.
describe("griphub -p", { concurrency: 4 }, () => {
	// Perintah ini disetujui lewat aturan tersimpan, lalu melaporkan apa saja yang bisa dilihatnya.
	const PROBE = `
const fs = require("node:fs");
const seen = (s) => s.includes(process.argv[2]);
let parent = null;
try { let pid = process.ppid; for (let i = 0; i < 4 && parent !== true; i++) { parent = seen(fs.readFileSync("/proc/" + pid + "/environ", "latin1")); pid = Number(/PPid:\\s+(\\d+)/.exec(fs.readFileSync("/proc/" + pid + "/status", "utf8"))[1]); } } catch {}
fs.writeFileSync("hasil.json", JSON.stringify({ env: process.env, own: seen(JSON.stringify(process.env)), parent }));
`;
	const probe = async (b: Bench, env: NodeJS.ProcessEnv) => {
		b.put("probe.js", PROBE);
		mkdirSync(b.data, { recursive: true, mode: 0o700 });
		writeFileSync(join(b.data, "permissions.json"), JSON.stringify({ version: 1, data: { [b.project]: [{ effect: "allow", argv: ["node", "probe.js", "bukan-kunci-asli"], redirects: [], env: [], at: "" }] } }));
		const r = await b.run(["-p", "halo", "--model", "gpt-5.6-luna"], env);
		assert.equal(r.code, 0, r.stderr);
		return { r, seen: JSON.parse(readFileSync(join(b.project, "hasil.json"), "utf8")) };
	};
	const reply = once(bash("node probe.js bukan-kunci-asli"));

	test("kunci dari environment: tidak diwarisi perintah, tidak tertulis di berkas atau keluaran", () =>
		withBench({ reply }, async (b) => {
			const { r, seen } = await probe(b, { OPENAI_API_KEY: "milik-pengguna", PI_SESUATU: "x" });
			assert.equal(seen.own, false);
			assert.deepEqual(Object.keys(seen.env).filter((k) => /^(?:GRIPHUB_|PI_)/.test(k)), []);
			// Variabel layanan lain disembunyikan dari pi, tetapi perintah pengguna tetap mendapatkannya.
			assert.equal(seen.env.OPENAI_API_KEY, "milik-pengguna");
			for (const [file, text] of b.written()) if (!file.endsWith("hasil.json")) assert.ok(!text.includes(MOCK_KEY), file);
			assert.ok(!(r.stdout + r.stderr).includes(MOCK_KEY));
			assert.deepEqual(b.strangers, []);
			// Catatan rilis pi tidak ikut: pi akan menampilkannya utuh di setiap pembukaan.
			assert.equal(readdirSync(join(b.data, "cache")).filter((d) => d.startsWith("pi-")).some((d) => existsSync(join(b.data, "cache", d, "CHANGELOG.md"))), false);
			// Batas yang tidak bisa ditutup dari dalam proses: Linux menyimpan environment awal di /proc.
			if (process.platform === "linux") assert.equal(seen.parent, true);
		}));

	test("kunci dari berkas: tidak terlihat bahkan di environment proses induk", () =>
		withBench({ reply }, async (b) => {
			mkdirSync(b.data, { recursive: true, mode: 0o700 });
			writeFileSync(join(b.data, "credentials.json"), JSON.stringify({ version: 1, key: MOCK_KEY }), { mode: 0o600 });
			const { seen } = await probe(b, { GRIPHUB_API_KEY: undefined });
			assert.equal(seen.own, false);
			if (process.platform === "linux") assert.equal(seen.parent, false);
			const holders = [...b.written()].filter(([, text]) => text.includes(MOCK_KEY)).map(([f]) => f);
			assert.deepEqual(holders, [join(b.data, "credentials.json")]);
		}));

	test("kunci berisi $ dan ! sampai ke router apa adanya", () =>
		withBench({ key: "!mock-$HOME-${PATH}-$$-!" }, async (b) => {
			for (const model of ["claude-haiku-4.5", "gpt-5.6-luna"]) {
				const r = await b.run(["-p", "halo", "--model", model, "--no-session"]);
				assert.equal(r.code, 0, `${model}: ${r.stderr}`);
			}
		}));

	for (const [api, model] of [["/v1/messages", "claude-sonnet-5"], ["/v1/responses", "gpt-5.6-luna"], ["/v1/chat/completions", "kimi-k3"]] as const) {
		test(`biaya di riwayat sama dengan log router: ${api}`, () =>
			withBench({ discount: 0.05, reply: once({ ...bash("git status"), usage: { input: 41_000, output: 320, cacheRead: 30_000 } }, { text: "Selesai.", usage: { input: 900, output: 12 } }) }, async (b) => {
				const r = await b.run(["-p", "halo", "--model", model]);
				assert.equal(r.code, 0, r.stderr);
				assert.equal(r.stdout.trim(), "Selesai.");
				assert.deepEqual(b.mock.calls.map((c) => c.path), [api, api]);
				for (const c of b.mock.calls) assert.equal(c.body.stream, true);
				const lines = b.session();
				const answers = lines.filter((l) => l.type === "message" && l.message.role === "assistant");
				const costs = lines.filter((l) => l.type === "custom" && l.customType === "griphub.cost").map((l) => l.data);
				assert.equal(answers.length, 2);
				assert.equal(costs.length, 2);
				for (const [i, a] of answers.entries()) {
					const row = b.mock.log[i];
					// Nama yang diminta, bukan nama "-sg" di jawaban.
					assert.equal(a.message.model, model);
					assert.ok(Math.abs(a.message.usage.cost.total - row.creditsCharged) <= 1e-6, `${a.message.usage.cost.total} vs ${row.creditsCharged}`);
					assert.deepEqual([costs[i].message, costs[i].request, costs[i].credits], [a.message.timestamp, row.id, row.creditsCharged]);
				}
				assert.match(r.stderr, /^Biaya [\d.,]+ kredit\.$/m);
			}));
	}

	test("log router terlambat: biaya tetap tercatat sebagai perkiraan", () =>
		withBench({ logDelayMs: 60_000 }, async (b) => {
			const r = await b.run(["-p", "halo", "--model", "gpt-5.6-luna"]);
			assert.equal(r.code, 0, r.stderr);
			assert.match(r.stderr, /^Biaya ~[\d.,]+ kredit \(perkiraan\)\.$/m);
			const lines = b.session();
			assert.ok(lines.find((l) => l.message?.role === "assistant").message.usage.cost.total > 0);
			assert.equal(lines.some((l) => l.customType === "griphub.cost"), false);
		}));

	test("perintah berbahaya dan berkas rahasia ditahan, kode keluar 3", () =>
		withBench({ reply: (_, n) => (n === 1 ? bash("rm -rf berharga") : n === 2 ? { tool: { name: "read", arguments: { path: ".env" } } } : { text: "Baik." }) }, async (b) => {
			mkdirSync(join(b.project, "berharga"));
			b.put(".env", "SANDI=jangan-terkirim\n");
			const r = await b.run(["-p", "bersihkan", "--model", "gpt-5.6-luna"]);
			assert.equal(r.code, 3, r.stderr);
			assert.ok(existsSync(join(b.project, "berharga")));
			assert.match(r.stderr, /^2 tindakan ditolak\.$/m);
			assert.ok(!JSON.stringify(b.mock.calls.map((c) => c.body)).includes("jangan-terkirim"));
		}));

	test("pemilih model hanya berisi model GripHub walau ada kunci layanan lain", () =>
		withBench({}, async (b) => {
			const entry = fileURLToPath(new URL("./fixtures/list-models.ts", import.meta.url));
			const keys = { OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b", GEMINI_API_KEY: "c", OPENROUTER_API_KEY: "d", AWS_PROFILE: "e", HF_TOKEN: "f" };
			const providers = (out: string) => out.trim().split("\n").slice(1).map((l) => l.split(/\s+/)[0]);
			const hidden = await b.run([], keys, entry);
			assert.equal(hidden.code, 0, hidden.stderr);
			assert.deepEqual([...new Set(providers(hidden.stdout))], ["griphub"]);
			assert.equal(providers(hidden.stdout).length, 63);
			// Pembanding: tanpa penyembunyian, layanan lain memang ikut muncul. Daftarnya bisa terpotong karena pi keluar
			// sebelum pipa kosong, jadi cukup diperiksa ada yang lain.
			const shown = await b.run(["--tampak"], keys, entry);
			assert.ok(providers(shown.stdout).some((p) => p !== "griphub"));
		}));

	test("kunci ditolak: kode 4; saldo habis: kode 5 tanpa dicoba ulang", async () => {
		await withBench({}, async (b) => {
			const r = await b.run(["-p", "halo", "--model", "gpt-5.6-luna"], { GRIPHUB_API_KEY: "kunci-yang-salah-1234" });
			assert.equal(r.code, 4);
			assert.ok(!r.stderr.includes("kunci-yang-salah-1234"));
		});
		await withBench({ reply: () => ({ error: ERR.noCredits }) }, async (b) => {
			const r = await b.run(["-p", "halo", "--model", "gpt-5.6-luna"]);
			assert.equal(r.code, 5, r.stderr);
			assert.equal(b.mock.calls.length, 1);
		});
	});

	test("putus di tengah jawaban dicoba ulang", () =>
		withBench({ reply: once({ text: "Jawaban yang cukup panjang untuk terputus di tengah.", cut: true }, { text: "Utuh." }) }, async (b) => {
			const r = await b.run(["-p", "halo", "--model", "gpt-5.6-luna"]);
			assert.equal(r.code, 0, r.stderr);
			assert.equal(r.stdout.trim(), "Utuh.");
		}));

	test("salah pakai: tanpa kunci 4, tanpa model atau pesan 2, model tak dikenal 2", () =>
		withBench({}, async (b) => {
			assert.equal((await b.run(["-p", "halo", "--model", "gpt-5.6-luna"], { GRIPHUB_API_KEY: undefined })).code, 4);
			assert.equal((await b.run(["-p", "halo"])).code, 2);
			assert.equal((await b.run(["-p", " ", "--model", "gpt-5.6-luna"])).code, 2);
			assert.equal((await b.run(["-p", "halo", "--model", "tidak-ada"])).code, 2);
			assert.equal(b.mock.calls.length, 0);
		}));
});
