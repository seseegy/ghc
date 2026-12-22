import assert from "node:assert/strict";
import { test } from "node:test";
import { check, type CheckOptions, type Io } from "../scripts/cek-biaya/check.ts";
import { CATALOG, ERR, MOCK_KEY, type MockOptions, MockRouter } from "./fixtures/mock-router.ts";

async function go(opts: MockOptions, o: Partial<CheckOptions> = {}, io: Partial<Io> = {}, prepare?: (m: MockRouter) => void, dropAt = 0) {
	const mock = await new MockRouter(opts).start();
	prepare?.(mock);
	// Jawaban ke-[dropAt] hilang di jalan setelah router menerimanya.
	const dropping = (async (...a: Parameters<typeof fetch>) => {
		const res = await mock.fetch(...a);
		if (a[1]?.method === "POST" && mock.calls.length === dropAt) throw new TypeError("fetch failed");
		return res;
	}) as typeof fetch;
	const lines: string[] = [];
	try {
		const code = await check({ key: MOCK_KEY, count: 50, node: "uji", ...o }, { print: (l) => lines.push(l), progress: () => {}, confirm: async () => true, sleep: async () => {}, stopped: () => false, ...io, fetch: dropping });
		return { code, text: lines.join("\n"), mock };
	} finally {
		await mock.stop();
	}
}

const promised = (text: string) => Number(/Paling buruk ([\d.,]+) kredit/.exec(text)![1]!.replace(".", "").replace(",", ".")) + 5e-3;
/** Satu token per kata, seperti hitungan router sungguhan untuk teks isian. */
const perWord = (c: { body: any }) => ({ usage: { input: JSON.stringify(c.body).split(/\s+/).length + 5, output: 5 } });

// Seperti router: permintaan besar yang diulang sebagian besar datang dari cache, dan cache tetap ditagih.
const cached = () => {
	const seen = new Set<string>();
	return (call: { path: string; body: any }) => {
		const raw = JSON.stringify(call.body);
		const input = Math.ceil(raw.length / 4) + 90;
		const hit = seen.has(raw) && input > 1000;
		seen.add(raw);
		return { usage: { input, output: 7, ...(hit && { cacheRead: input - 40 }) } };
	};
};

test("50 permintaan: semua cocok, melewati ketiga format, minimum, tarif, dan cache", async () => {
	const { code, text, mock } = await go({ discount: 0.03, reply: cached() });
	assert.equal(code, 0, text);
	assert.match(text, /^Biaya cocok: 50 dari 50 permintaan$/m);
	assert.match(text, /^Token cocok: 50 dari 50$/m);
	assert.equal(mock.calls.length, 50);
	assert.equal(new Set(mock.calls.map((c) => c.path)).size, 3);
	const [, floored, byRate, cache] = /Kena minimum (\d+), dihitung dari token (\d+), memakai cache (\d+)/.exec(text)!.map(Number);
	assert.ok(floored! > 0 && byRate! >= 4 && cache! >= 2, text);
	assert.ok(mock.spent <= promised(text) && mock.spent < 1, `${mock.spent} / ${text}`);
});

test("hasilnya tidak memuat kunci, saldo, atau data akun", async () => {
	const { text } = await go({ balance: 77.7777 });
	for (const secret of [MOCK_KEY, "77.7", "77,7", "seseorang", "Karangan", "example.com"]) assert.ok(!text.includes(secret), secret);
});

test("tagihan yang berbeda dari rumus terdeteksi dan dirinci", async () => {
	const { code, text } = await go({ surcharge: 1.1 }, { count: 6 });
	assert.equal(code, 1);
	assert.match(text, /^Biaya cocok: 0 dari 6 permintaan$/m);
	assert.match(text, /^Beda: .* kredit 0,01 \/ log 0,011;/m);
});

test("dihentikan di tengah: hasil sebagian tetap lengkap dan beragam", async () => {
	let sent = 0;
	const { code, text, mock } = await go({ reply: () => (sent++, {}) }, {}, { stopped: () => sent >= 9 });
	assert.equal(mock.calls.length, 9);
	assert.equal(code, 0, text);
	assert.match(text, /^Biaya cocok: 9 dari 9 permintaan$/m);
	assert.match(text, /^Selesai 9 dari 50 \(dihentikan olehmu\)$/m);
	assert.equal(new Set(mock.calls.map((c) => c.path)).size, 3);
});

// Seperti uji nyata 22 Desember 2026, saat skrip lama berhenti di 24 dan melewati batas yang dijanjikannya. Besar
// tambahannya di sini tetap; di router sungguhan berubah-ubah (docs/temuan.md).
test("router menghitung jauh lebih banyak token: rencana menyesuaikan dan tetap sampai 50", async () => {
	const { code, text, mock } = await go({ hiddenInput: { "claude-haiku-4.5": 39_000 }, reply: perWord });
	assert.equal(code, 0, text);
	assert.match(text, /^Biaya cocok: 50 dari 50 permintaan$/m);
	assert.equal(mock.calls.filter((c) => c.model === "claude-haiku-4.5").length, 1, "model yang ternyata mahal tidak dipakai lagi");
	assert.ok(mock.spent < 0.62, String(mock.spent));
	assert.match(text, /^Token claude-haiku-4\.5: 1 permintaan, .* dihitung 39\.\d+ sampai 39\.\d+$/m);
});

test("batas yang dijanjikan tetap dipegang walau tagihan melonjak sampai batas konteks, kapan pun mulainya", async () => {
	for (const from of [1, 2, 9, 40, 50]) {
		const context = (id: string) => CATALOG.find((m) => m.id === id)!;
		const { text, mock } = await go({ reply: (c, n) => (n < from ? perWord(c) : { usage: { input: Math.max(1, context(c.model).context - context(c.model).output), output: context(c.model).output } }) });
		assert.ok(mock.spent <= promised(text), `mulai ${from}: ${mock.spent} / ${promised(text)}`);
	}
});

/** Log seperti ditinggalkan uji nyata: urutan model skrip lama, dengan tambahan token di Haiku. */
function leaveFirstRun(mock: MockRouter): void {
	const [l, h, d] = ["gpt-5.6-luna", "claude-haiku-4.5", "deepseek-v4.1-flash"] as const;
	const big = { [l]: 42_000, [h]: 47_700, [d]: 31_600 };
	const rate = { [l]: 0.3, [h]: 1.5, [d]: 0.4 };
	[l, h, d, l, h, d, l, h, d, l, l, h, l, l, d, l, l, h, l, l, d, l, l, h].forEach((model, i) => {
		const inputTokens = i >= 3 && i < 9 ? big[model] : model === h ? 39_050 : 45;
		mock.log.push({ id: 4_000_000 + i, model, endpoint: "", status: "success", timestamp: new Date(Date.now() - 3_600_000 + i * 2_000).toISOString(), inputTokens, cacheTokens: 0, cacheCreationTokens: 0, outputTokens: 5, creditsCharged: Math.max(0.01, (inputTokens + 5) * rate[model] / 1e6), floor: null });
	});
}

test("--lanjut 24: hanya sisanya, hanya model yang terbukti murah, dan sebabnya dibaca dari log lama", async () => {
	const { code, text, mock } = await go({ hiddenInput: { "claude-haiku-4.5": 39_000 }, reply: perWord }, { have: 24 }, {}, leaveFirstRun);
	assert.equal(code, 0, text);
	assert.equal(mock.calls.length, 26);
	assert.deepEqual([...new Set(mock.calls.map((c) => c.model))].sort(), ["deepseek-v4.1-flash", "gpt-5.6-luna"]);
	assert.ok(mock.spent < 0.27, String(mock.spent));
	assert.match(text, /^Bersama uji sebelumnya: 24 \+ 26 = 50 cocok$/m);
	assert.match(text, /^Token uji sebelumnya claude-haiku-4\.5: 6 permintaan, 0,\d+ kredit; .*dihitung 39\.050 sampai 39\.050$/m);
});

test("--lanjut tanpa jejak uji lama di log: hanya model termurah", async () => {
	const { code, text, mock } = await go({ reply: perWord }, { have: 24 });
	assert.equal(code, 0, text);
	assert.deepEqual([...new Set(mock.calls.map((c) => c.model))], ["gpt-5.6-luna"]);
	assert.match(text, /^Uji sebelumnya tidak ditemukan di log$/m);
});

test("koneksi putus menghentikan, karena tagihannya belum pasti", async () => {
	const { text, mock } = await go({}, {}, {}, undefined, 4);
	assert.equal(mock.calls.length, 4);
	assert.match(text, /^Selesai 3 dari 50 \(koneksi terputus/m);
});

test("tanpa persetujuan, atau saldo kurang, tidak ada permintaan yang dikirim", async () => {
	const no = await go({}, {}, { confirm: async () => false });
	assert.equal(no.mock.calls.length, 0);
	const poor = await go({ balance: 0.2 });
	assert.equal(poor.mock.calls.length, 0);
	assert.match(poor.text, /--jumlah \d+/);
});

test("model yang kehabisan kapasitas diganti; saldo habis menghentikan", async () => {
	const full = await go({ reply: (c) => (c.path === "/v1/messages" ? { error: ERR.outOfQuota } : {}) });
	assert.equal(full.code, 0, full.text);
	assert.match(full.text, /^Biaya cocok: 50 dari 50/m);
	assert.match(full.text, /^Gagal: claude-haiku-4\.5: model_capacity 429 \(2x\)$/m);
	const empty = await go({ reply: (_, n) => (n > 5 ? { error: ERR.noCredits } : {}) });
	assert.equal(empty.mock.calls.length, 6);
	assert.match(empty.text, /^Selesai 5 dari 50 \(saldo habis\)$/m);
});

test("log yang tidak kunjung muncul dilaporkan, bukan dianggap cocok", async () => {
	const { code, text } = await go({ logDelayMs: 60_000 }, { count: 3 });
	assert.equal(code, 1);
	assert.match(text, /^Belum ada di log: 3$/m);
});
