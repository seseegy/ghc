import assert from "node:assert/strict";
import { test } from "node:test";
import { check, type CheckOptions, type Io } from "../scripts/cek-biaya/check.ts";
import { ERR, MOCK_KEY, type MockOptions, MockRouter } from "./fixtures/mock-router.ts";

async function go(opts: MockOptions, o: Partial<CheckOptions> = {}, io: Partial<Io> = {}) {
	const mock = await new MockRouter(opts).start();
	const lines: string[] = [];
	try {
		const code = await check({ key: MOCK_KEY, count: 50, node: "uji", ...o }, { print: (l) => lines.push(l), progress: () => {}, confirm: async () => true, fetch: mock.fetch, sleep: async () => {}, stopped: () => false, ...io });
		return { code, text: lines.join("\n"), mock };
	} finally {
		await mock.stop();
	}
}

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
	// Perkiraan yang ditunjukkan sebelum mulai mencakup biaya sebenarnya.
	const cap = Number(/Paling banyak ([\d,]+)/.exec(text)![1]!.replace(",", "."));
	assert.ok(mock.spent <= cap && mock.spent < 1, `${mock.spent} / ${cap}`);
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
