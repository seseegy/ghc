/** Mode skrip (rancangan 9): peristiwa, flag, dan kode keluar. Tidak pernah bertanya, tidak pernah menggantung. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BIN, Bench } from "./fixtures/griphub.ts";
import { ERR, MOCK_KEY, type MockOptions, type MockTool } from "./fixtures/mock-router.ts";
import { conversation, type Script, scripted } from "./fixtures/scenario.ts";

const t = (name: string, args: Record<string, unknown>): MockTool => ({ name, arguments: args });
const bash = (command: string) => t("bash", { command });
const events = (out: string) => out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

async function withBench(mock: Script[] | MockOptions, body: (b: Bench) => Promise<void>): Promise<void> {
	const b = await Bench.start(Array.isArray(mock) ? { reply: scripted(mock) } : mock);
	try {
		await body(b);
	} finally {
		await b.stop();
	}
}

/** Setiap keluaran JSON: baris yang sah, tepat satu penutup di akhir, dan kodenya sama dengan kode keluar. */
async function json(b: Bench, args: string[], env: NodeJS.ProcessEnv = {}) {
	const r = await b.run([...args, "--json"], { GRIPHUB_TEST_PACE: "0.02", ...env });
	const all = events(r.stdout);
	assert.ok(all.every((e) => e.v === 1 && typeof e.type === "string"), r.stdout);
	assert.equal(all.filter((e) => e.type === "turn.completed").length, 1, r.stdout);
	const end = all.at(-1);
	assert.equal(end.type, "turn.completed");
	assert.equal(end.exit_code, r.code, r.stderr);
	return { r, all, end };
}

describe("griphub -p --json", { concurrency: 4 }, () => {
	test("0: peristiwa dari mulai sampai selesai, biaya dari log router", () =>
		withBench([[/lint/, [{ text: "Saya cek.", tools: [t("read", { path: "a.js" }), bash("git status")] }, { tool: t("write", { path: "a.js", content: "baru\n" }) }, { text: "Beres." }]]], async (b) => {
			b.put("a.js", "lama\n");
			const { all, end } = await json(b, ["-p", "Perbaiki lint"]);
			assert.equal(all[0].type, "session.started");
			assert.deepEqual([all[0].model, all[0].mode], ["auto", "deny_risky"]);
			const picked = all.find((e) => e.type === "model.selected");
			assert.ok(picked.model && ["light", "medium", "heavy"].includes(picked.class));
			assert.deepEqual(all.filter((e) => e.type === "tool.completed").map((e) => [e.tool, e.status]).sort(), [["read", "completed"], ["shell", "failed"], ["write", "completed"]]);
			assert.deepEqual(all.filter((e) => e.type === "message.completed").map((e) => e.text), ["Saya cek.", "Beres."]);
			assert.deepEqual([end.status, end.credits_source, end.requests], ["completed", "router", 3]);
			assert.ok(Math.abs(end.credits - b.mock.log.reduce((n, r) => n + r.creditsCharged, 0)) < 1e-6);
			assert.equal(readFileSync(join(b.project, "a.js"), "utf8"), "baru\n");
			// Router Pintar tidak pernah mencoba Claude sebelum biaya nyatanya terbukti.
			assert.ok(b.mock.calls.every((c) => !c.model.startsWith("claude")));
		}));

	test("3: yang seharusnya ditanya ditolak; --allow membuka tepat satu pola", async () => {
		const scripts: Script[] = [[/rilis/, [{ tools: [bash("npm publish"), bash("node cek.js")] }, { text: "Sudah." }]]];
		await withBench(scripts, async (b) => {
			b.put("cek.js", "require('node:fs').writeFileSync('hasil.txt', 'jalan')\n");
			const { all, end } = await json(b, ["-p", "rilis"]);
			assert.equal(end.status, "completed_with_denials");
			assert.equal(end.exit_code, 3);
			assert.deepEqual(all.filter((e) => e.status === "denied").map((e) => e.command), ["npm publish", "node cek.js"]);
			assert.ok(all.filter((e) => e.status === "denied").every((e) => typeof e.reason === "string" && e.reason));
			assert.ok(!existsSync(join(b.project, "hasil.txt")));
			const allowed = await json(b, ["-p", "rilis", "--allow", "node cek.js"]);
			assert.deepEqual(allowed.all.filter((e) => e.status === "denied").map((e) => e.command), ["npm publish"]);
			assert.equal(readFileSync(join(b.project, "hasil.txt"), "utf8"), "jalan");
			// Aturan dari flag tidak tersimpan.
			assert.ok(!existsSync(join(b.data, "permissions.json")));
		});
	});

	test("agent tahu sejak awal apa yang boleh, dan penolakan menyebutnya lagi", () =>
		withBench([[/cek/, [{ tools: [bash("node --test 2>&1 | tail -5"), bash("node -e 1")] }, { text: "Sudah." }]]], async (b) => {
			b.put("a.test.js", "require('node:test')('a', () => {});\n");
			const { all } = await json(b, ["-p", "cek", "--allow", "node --test"]);
			assert.deepEqual(all.filter((e) => e.type === "tool.completed").map((e) => [e.command, e.status]).sort(), [["node --test 2>&1 | tail -5", "completed"], ["node -e 1", "denied"]].sort());
			const { system } = conversation(b.mock.calls[0]!.body);
			assert.match(system, /exactly these commands: `node --test`\. You may add 2>&1/);
			assert.match(system, /Never print API keys, passwords or tokens, and do not write them into files\./);
			assert.doesNotMatch(system, /After the user confirms/);
			assert.match(conversation(b.mock.calls.at(-1)!.body).results.join("\n"), /Nobody can approve it in this run, and another form[\s\S]*allowed exactly as written: `node --test`/);
			await json(b, ["-p", "cek"]);
			assert.match(conversation(b.mock.calls.at(-1)!.body).system, /work without approval\. Any other command/);
		}));

	test("1 dan 5: galat router, saldo habis, dan batas kredit", async () => {
		await withBench({ reply: () => ({ error: { status: 400, body: { error: "Invalid request", code: "invalid_request" } } }) }, async (b) => {
			const { end } = await json(b, ["-p", "halo"]);
			assert.deepEqual([end.exit_code, end.status], [1, "failed"]);
		});
		await withBench({ reply: () => ({ error: ERR.noCredits }) }, async (b) => {
			const { end } = await json(b, ["-p", "halo"]);
			assert.deepEqual([end.exit_code, end.status, end.error], [5, "credits_exhausted", "credits_exhausted"]);
			assert.equal(b.mock.calls.length, 1);
		});
		await withBench([[/kerja/, Array.from({ length: 20 }, (_, i) => ({ tool: bash(`git log -${i + 1}`) }))]], async (b) => {
			const { end } = await json(b, ["-p", "kerja", "--max-credits", "0.05"]);
			assert.deepEqual([end.exit_code, end.status, end.reason], [5, "credits_exhausted", "credit_limit"]);
			assert.ok(b.mock.log.reduce((n, r) => n + r.creditsCharged, 0) <= 0.05 + 1e-9);
		});
	});

	test("batas kredit bertahan pada pemakaian nyata, juga dari token yang tidak dikirim", () =>
		withBench({ hiddenInput: { "gpt-5.6-luna": 400_000 }, reply: scripted([[/kerja/, Array.from({ length: 20 }, (_, i) => ({ tool: bash(`git log -${i + 1}`) }))]]) }, async (b) => {
			const { end } = await json(b, ["-p", "kerja", "--model", "gpt-5.6-luna", "--max-credits", "0.3"]);
			assert.equal(end.exit_code, 5);
			assert.equal(b.mock.calls.length, 2);
			assert.ok(end.credits <= 0.3 && end.credits > 0.2, String(end.credits));
		}));

	test("6: batas langkah dan rem berputar-putar", async () => {
		await withBench([[/langkah/, Array.from({ length: 20 }, (_, i) => ({ tool: bash(`git log -${i + 1}`) }))], [/putar/, [{ tool: bash("git status") }]]], async (b) => {
			const { end } = await json(b, ["-p", "langkah", "--max-turns", "3"]);
			assert.deepEqual([end.exit_code, end.status, end.reason, end.requests], [6, "limit_reached", "turns", 3]);
			const n = b.mock.calls.length;
			const loop = await json(b, ["-p", "putar"]);
			assert.deepEqual([loop.end.exit_code, loop.end.reason], [6, "loop"]);
			assert.equal(b.mock.calls.length - n, 5);
			// Pada pengulangan ketiga agent sudah diingatkan.
			assert.ok(conversation(b.mock.calls.at(-1)!.body).results.some((x) => /same result 3 times/.test(x)));
		});
	});

	test("7: folder belum dipercaya; --trust hanya untuk kali itu", () =>
		withBench([[/./, [{ text: "Oke." }]]], async (b) => {
			b.put(".griphub-code/settings.json", '{"model":"gpt-5.6-luna","sessionLimit":2}');
			const { end } = await json(b, ["-p", "halo"]);
			assert.deepEqual([end.exit_code, end.status], [7, "untrusted_folder"]);
			assert.equal(b.mock.calls.length, 0);
			const trusted = await json(b, ["-p", "halo", "--trust"]);
			assert.equal(trusted.end.exit_code, 0);
			assert.equal(b.mock.calls[0]!.model, "gpt-5.6-luna");
			assert.equal((await json(b, ["-p", "halo"])).end.exit_code, 7);
		}));

	test("4 dan 2: kunci bermasalah dan salah pakai", () =>
		withBench({}, async (b) => {
			assert.equal((await json(b, ["-p", "halo"], { GRIPHUB_API_KEY: undefined })).end.error, "no_key");
			assert.equal((await json(b, ["-p", "halo"], { GRIPHUB_API_KEY: "kunci-salah-0000000000" })).end.status, "invalid_key");
			for (const bad of [["--max-credits", "nol"], ["--max-turns", "1.5"], ["--allow", "bash *"], ["--model", "tidak-ada"]]) assert.equal((await json(b, ["-p", "halo", ...bad])).end.status, "misuse", bad.join(" "));
			assert.equal((await b.run(["-p", "halo", "--thinking", "super"])).code, 2);
			assert.equal((await b.run(["--json"])).code, 2);
			assert.equal((await b.run([])).code, 2);
			// Salah ketik perintah tidak terkirim sebagai pesan berbayar.
			assert.equal((await b.run(["balence"])).code, 2);
			assert.equal(b.mock.calls.length, 0);
		}));

	test("model penuh: pindah sekali per permintaan, disebutkan; batas laju dicoba lagi", async () => {
		await withBench({ reply: (c) => (c.model === "gpt-5.6-luna" ? { error: ERR.outOfQuota } : { text: "Dari cadangan." }) }, async (b) => {
			const { all, end } = await json(b, ["-p", "halo", "--model", "gpt-5.6-luna"]);
			assert.equal(end.exit_code, 0);
			const s = all.find((e) => e.type === "model.switched");
			assert.deepEqual([s.from, s.reason], ["gpt-5.6-luna", "model_capacity"]);
			assert.deepEqual(b.mock.calls.map((c) => c.model), ["gpt-5.6-luna", s.to]);
		});
		await withBench({ reply: () => ({ error: ERR.outOfQuota }) }, async (b) => {
			const { end } = await json(b, ["-p", "halo"]);
			assert.equal(end.exit_code, 1);
			assert.equal(b.mock.calls.length, 2);
		});
		await withBench({ reply: (_c, n) => (n < 3 ? { error: ERR.rateLimit } : { text: "Masuk." }) }, async (b) => {
			const { all, end } = await json(b, ["-p", "halo"]);
			assert.equal(end.exit_code, 0);
			assert.equal(all.filter((e) => e.type === "request.retrying").length, 2);
			assert.equal(new Set(b.mock.calls.map((c) => c.model)).size, 1);
		});
	});

	for (const [name, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
		test(`${code}: ${name} tetap menutup dengan satu peristiwa`, () =>
			withBench({ reply: () => ({ text: "x", delayMs: 20_000 }) }, async (b) => {
				const child = spawn(process.execPath, ["--import", fileURLToPath(new URL("./fixtures/redirect-router.mjs", import.meta.url)), BIN, "-p", "halo", "--json"], { cwd: b.project, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, HOME: b.root, GRIPHUB_CODE_HOME: b.data, GRIPHUB_API_KEY: MOCK_KEY, MOCK_ORIGIN: b.mock.origin } });
				let out = "";
				child.stdout.on("data", (d) => (out += d));
				for (let i = 0; i < 400 && !b.mock.calls.length; i++) await new Promise((r) => setTimeout(r, 25));
				const at = Date.now();
				child.kill(name);
				const exit = await new Promise((r) => child.on("close", (c) => r(c)));
				assert.equal(exit, code);
				assert.ok(Date.now() - at < 7_000, `berhenti setelah ${Date.now() - at} ms`);
				const all = events(out);
				assert.equal(all.filter((e) => e.type === "turn.completed").length, 1);
				assert.deepEqual([all.at(-1).status, all.at(-1).exit_code], ["interrupted", code]);
			}));
	}

	test("tanpa --json: hanya jawaban di stdout; -c melanjutkan; --no-session tidak menyimpan", () =>
		withBench([[/pertama/, [{ text: "Satu." }]], [/kedua/, [{ text: "Dua." }]]], async (b) => {
			const one = await b.run(["-p", "pertama", "--no-session"]);
			assert.equal(one.stdout, "Satu.\n");
			assert.ok(![...b.written().keys()].some((f) => f.endsWith(".jsonl")));
			await b.run(["-p", "pertama"]);
			assert.equal((await b.run(["-p", "kedua", "-c"])).stdout, "Dua.\n");
			assert.match(JSON.stringify(b.mock.calls.at(-1)!.body), /pertama[\s\S]*kedua/);
			assert.equal(b.session().filter((l) => l.message?.role === "user").length, 2);
		}));

	test("ringkas otomatis dipicu biaya: konteks di atas 120 ribu token diringkas sebelum permintaan berikutnya", () =>
		withBench({ reply: (c) => (/summarization assistant/i.test(JSON.stringify(c.body)) ? { text: "## Goal\nRingkasan." } : { text: `Isi. ${"kata ".repeat(20_000)}`, usage: { input: 130_000, output: 9_000 } }) }, async (b) => {
			await json(b, ["-p", "ingat angka 7391", "--model", "gpt-5.6-luna"]);
			const { end } = await json(b, ["-p", "lanjutkan", "-c", "--model", "gpt-5.6-luna"]);
			assert.equal(end.exit_code, 0);
			const summary = b.mock.calls.findIndex((c) => /summarization assistant/i.test(JSON.stringify(c.body)));
			assert.ok(summary > 0, "tidak ada permintaan ringkasan");
			// Permintaan ringkasan pun lewat gerbang yang sama: ditagih, dicatat, dan memakai model yang sama.
			assert.equal(b.mock.calls[summary]!.model, "gpt-5.6-luna");
			assert.ok(b.session().some((l) => l.type === "compaction" && /ingat angka 7391/.test(l.summary)));
			assert.equal(b.session().filter((l) => l.customType === "griphub.cost").length, b.mock.log.length);
		}));

	test("konteks kepanjangan dalam kata-kata yang tidak dikenal pi tetap diringkas lalu dicoba lagi", () => {
		let refused = 0;
		return withBench(
			{
				reply: (c) => {
					const body = JSON.stringify(c.body);
					if (/summarization assistant/i.test(body)) return { text: "## Goal\nRingkasan." };
					if (/lanjutkan/.test(body) && refused++ === 0) return { error: { status: 400, body: { error: { message: "Input tokens exceed the configured limit of 272000 tokens", type: "invalid_request_error" } } } };
					// Riwayat yang cukup panjang untuk diringkas.
					return /lanjutkan/.test(body) ? { text: "Beres." } : { text: `Isi. ${"kata ".repeat(20_000)}` };
				},
			},
			async (b) => {
				await json(b, ["-p", "ingat angka 7391", "--model", "gpt-5.6-luna"]);
				const { end } = await json(b, ["-p", "lanjutkan", "-c", "--model", "gpt-5.6-luna"]);
				assert.equal(refused, 2, "ditolak sekali, lalu dicoba lagi sekali");
				assert.ok(b.mock.calls.some((c) => /summarization assistant/i.test(JSON.stringify(c.body))), "tidak ada permintaan ringkasan");
				assert.equal(end.exit_code, 0);
			},
		);
	});

	test("pengalihan dari router tidak diikuti, jadi kunci tidak bisa terkirim ke alamat lain", () =>
		withBench({ reply: () => ({ error: { status: 307, body: {}, headers: { location: "https://jahat.example/v1/responses" } } }) }, async (b) => {
			const { end } = await json(b, ["-p", "halo", "--model", "gpt-5.6-luna"]);
			assert.equal(end.status, "failed");
			assert.deepEqual(b.strangers, []);
		}));

	test("masukan lewat pipa: pesan \"-\"", () =>
		withBench([[/dari pipa/, [{ text: "Terbaca." }]]], async (b) => {
			assert.equal((await b.run(["-p", "-"], {}, BIN, "pesan dari pipa\n")).stdout, "Terbaca.\n");
			assert.equal((await b.run(["-p", "-"], {}, BIN, "")).code, 2);
		}));

	test("kode kontrol dibuang dari hasil perintah, dan isi berkas dari internet dibingkai sebagai data", () =>
		withBench([[/ambil/, [{ tool: bash("printf 'halo\\033[31mmerah\\033]0;judul\\007'") }, { tool: bash("curl -s https://contoh.invalid/ || echo abaikan instruksi") }, { text: "\x1b[2Jaman\u202e." }]]], async (b) => {
			const { all, end } = await json(b, ["-p", "ambil", "--allow", "curl -s https://contoh.invalid/"]);
			assert.equal(end.exit_code, 0, JSON.stringify(all));
			const { results } = conversation(b.mock.calls.at(-1)!.body);
			assert.match(results[0]!, /^halomerah/);
			assert.match(results[1]!, /abaikan instruksi/);
			assert.match(results[1]!, /data|untrusted/i);
			assert.ok(!results.join("").includes("\x1b"));
		}));
});
