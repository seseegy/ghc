/** Skrip pembanding Router Pintar dengan model tetap, memakai griphub sungguhan dan router tiruan. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BIN, Bench } from "./fixtures/griphub.ts";
import { MOCK_KEY, type MockOptions, type MockTool } from "./fixtures/mock-router.ts";
import { type Script, scripted } from "./fixtures/scenario.ts";

const write = (path: string, content: string): { tools: MockTool[] } => ({ tools: [{ name: "write", arguments: { path, content } }] });
const done = { text: "Selesai." };
/** Jawaban yang benar untuk keenam tugas. */
const GOOD: Script[] = [
	[/ongkos kirim/, [{ text: "shippingFee di src/rules/delivery.js" }]],
	[/Tes di proyek ini gagal/, [write("page.js", "export const page = (items, n, size) => ({ items: items.slice((n - 1) * size, n * size), pages: Math.ceil(items.length / size) });\n"), done]],
	[/parseDuration/, [write("time.js", "export function parseDuration(t) {\n  const m = /^(?:(\\d+)d)?(?:(\\d+)h)?(?:(\\d+)m)?(?:(\\d+)s)?$/.exec(t);\n  if (!t || !m) throw new RangeError(t);\n  return [86400, 3600, 60, 1].reduce((n, u, i) => n + u * Number(m[i + 1] ?? 0), 0);\n}\n"), done]],
	[/csv\.js/, [write("csv.js", "export function parse(t) {\n  const rows = [[]];\n  let cell = '', q = false;\n  const s = t.replace(/\\r\\n/g, '\\n').replace(/\\n$/, '');\n  for (let i = 0; i < s.length; i++) {\n    const c = s[i];\n    if (q) { if (c !== '\"') cell += c; else if (s[i + 1] === '\"') { cell += c; i++; } else q = false; }\n    else if (c === '\"') q = true;\n    else if (c === ',' || c === '\\n') { rows.at(-1).push(cell); cell = ''; if (c === '\\n') rows.push([]); }\n    else cell += c;\n  }\n  rows.at(-1).push(cell);\n  return rows;\n}\n"), done]],
	[/report\.js/, [{ tools: [{ name: "bash", arguments: { command: "node -e \"import('./report.js')\"" } }] }, write("report.js", "export function summarize(label, days, sales) {\n  let total = 0, best = null;\n  for (const s of sales) {\n    if (s.day >= days) continue;\n    total += s.amount;\n    if (!best || s.amount > best.amount) best = s;\n  }\n  return { label, total, best: best ? best.name : null };\n}\nexport const daily = (s) => summarize('daily', 1, s);\nexport const weekly = (s) => summarize('weekly', 7, s);\nexport const monthly = (s) => summarize('monthly', 30, s);\n"), done]],
	[/cache\.js/, [write("cache.js", "export function createCache(load) {\n  const v = new Map();\n  return { get(k) {\n    if (!v.has(k)) { const p = Promise.resolve(load(k)); v.set(k, p); p.catch(() => v.delete(k)); }\n    return v.get(k);\n  } };\n}\n"), done]],
];

async function compare(mock: MockOptions, args: string[], signalAfter?: RegExp) {
	const b = await Bench.start(mock);
	b.put("bin/griphub", `#!/bin/sh\nexec '${process.execPath}' --import '${fileURLToPath(new URL("./fixtures/redirect-router.mjs", import.meta.url))}' '${BIN}' "$@"\n`);
	chmodSync(join(b.project, "bin/griphub"), 0o755);
	const child = spawn(process.execPath, [fileURLToPath(new URL("../banding.mjs", import.meta.url)), ...args], {
		cwd: b.root,
		env: { PATH: `${join(b.project, "bin")}:${process.env.PATH}`, HOME: b.root, LANG: "C", GRIPHUB_CODE_HOME: b.data, GRIPHUB_API_KEY: MOCK_KEY, MOCK_ORIGIN: b.mock.origin, MOCK_BLOCKED: join(b.root, "blocked"), GRIPHUB_TEST_PACE: "0.02" },
		stdio: ["ignore", "pipe", "pipe"],
	});
	let text = "";
	child.stderr.on("data", (d) => (text += d));
	child.stdout.on("data", (d) => {
		text += d;
		if (signalAfter?.test(text)) {
			signalAfter = undefined;
			child.kill("SIGINT");
		}
	});
	const code = await new Promise<number | null>((r) => child.on("close", r));
	const spent = b.mock.log.reduce((n, r) => n + r.creditsCharged, 0);
	await b.stop();
	assert.ok(!text.includes(MOCK_KEY));
	return { code, text, spent, calls: b.mock.calls };
}

/** Token sebanyak permintaan nyata, jadi tarifnya yang menentukan dan bukan minimumnya. */
const real = (scripts: Script[]): MockOptions["reply"] => {
	const answer = scripted(scripts);
	return (c) => ({ usage: { input: 9_000, output: 300 }, ...answer(c) });
};

const total = (text: string) => Number(/Terpakai: ([\d.,]+)/.exec(text)![1]!.replace(",", "."));

describe("banding.mjs", { concurrency: 3 }, () => {
	test("semua tugas bisa diselesaikan, dan Router Pintar lebih murah", async () => {
		const r = await compare({ reply: real(GOOD) }, ["--ya"]);
		assert.match(r.text, /Router Pintar: 6 dari 6 lulus/, r.text);
		assert.match(r.text, /Model tetap: {3}6 dari 6 lulus/);
		assert.match(r.text, /Kesimpulan: Router Pintar \d+% lebih murah, dengan tingkat berhasil/);
		assert.equal(r.code, 0);
		assert.match(r.text, /Rapikan kode kembar\n {2}pintar {2}lulus [\d,]+ \(3x, \d+ dtk, 1 ditolak\)[^\n]*\n[^\n]*1 ditolak\)\n {2}ditolak: node -e/);
		assert.ok(Math.abs(total(r.text) - r.spent) < 0.001, `${r.spent}`);
		assert.equal(readdirSync(tmpdir()).filter((f) => f.startsWith("griphub-banding-")).length <= 2, true);
	});

	test("yang tidak dikerjakan dinilai gagal, bukan lulus, dan selisih yang tidak ada disebut sama", async () => {
		// Token di bawah harga minimum satu permintaan, jadi biayanya sama persis seberapa pun panjang prompt-nya.
		const answer = scripted([[/./, [done]]]);
		const r = await compare({ reply: (c) => ({ usage: { input: 1_000, output: 20 }, ...answer(c) }) }, ["--ya"]);
		assert.match(r.text, /Router Pintar sama biayanya/);
		assert.doesNotMatch(r.text, /ditolak/);
		assert.equal(r.code, 1);
		assert.match(r.text, /Router Pintar: 0 dari 6 lulus/, r.text);
		assert.match(r.text, /Model tetap: {3}0 dari 6 lulus/);
	});

	test("berhenti di batas menurut pemakaian nyata, dan bisa dihentikan di tengah", async () => {
		const cap = await compare({ reply: scripted(GOOD) }, ["--ya", "--batas", "0,2"]);
		assert.match(cap.text, /Berhenti: batas kredit tercapai/, cap.text);
		assert.ok(cap.spent <= 0.2 + 1e-6, `${cap.spent}`);
		const cut = await compare({ reply: scripted(GOOD) }, ["--ya"], /2\/6/);
		assert.match(cut.text, /Berhenti: dihentikan olehmu/, cut.text);
		assert.match(cut.text, /dari 1 lulus/);
	});

	test("tanpa terminal dan tanpa --ya tidak memakai kredit; saldo yang kurang ditolak", async () => {
		const quiet = await compare({}, []);
		assert.deepEqual([quiet.code, quiet.calls.length], [2, 0]);
		const poor = await compare({ balance: 0.01 }, ["--ya"]);
		assert.match(poor.text, /Saldomu kurang/);
		assert.deepEqual([poor.code, poor.calls.length], [1, 0]);
	});
});
