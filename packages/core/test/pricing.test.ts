import assert from "node:assert/strict";
import { test } from "node:test";
import { breakEvenTokens, EMPTY_BOOK, estimate, formatCredits, lookup, type PriceBook, turnCost, usageOf } from "../src/pricing.ts";

const book: PriceBook = {
	...EMPTY_BOOK,
	ratesAt: 1,
	rates: {
		"claude-haiku-4.5": { credits: 1.5, floor: 0.01 },
		"gpt-5.6-luna": { credits: 0.3, floor: 0.01 },
		hy4: { credits: 0.5, floor: 0.1 },
		"gpt-6.1-terra": { credits: 1.5, floor: 0.01 },
		"claude-opus-5.6": { credits: 5, floor: 0.1 },
		"gpt-image-2.6-flare": { credits: 8, perImage: true },
		"tanpa-minimum": { credits: 1 },
	},
};
const input = (n: number) => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0 });
const near = (a: number | null | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("angka nyata dari uji 22 Desember 2026", () => {
	// 10.198 token masuk + 20 keluar = 0,015327 kredit, dengan maupun tanpa cache.
	near(estimate(book, "claude-haiku-4.5", { input: 10_198, output: 20, cacheRead: 0, cacheWrite: 0 })?.credits, 0.015327);
	near(estimate(book, "claude-haiku-4.5", { input: 9, output: 20, cacheRead: 10_189, cacheWrite: 0 })?.credits, 0.015327);
	const tiny = estimate(book, "gpt-5.6-luna", { input: 20, output: 6, cacheRead: 0, cacheWrite: 0 });
	near(tiny?.credits, 0.01);
	assert.equal(tiny?.floored, true);
});

test("tabel contoh 10 permintaan × 40 ribu token (rancangan 7.2)", () => {
	near(turnCost(book, "gpt-5.6-luna", 10, 40_000), 0.12);
	near(turnCost(book, "hy4", 10, 40_000), 1);
	near(turnCost(book, "gpt-6.1-terra", 10, 40_000), 0.6);
	near(turnCost(book, "claude-opus-5.6", 10, 40_000), 2);
});

test("titik impas", () => {
	near(breakEvenTokens(book, "claude-opus-5.6"), 20_000);
	near(breakEvenTokens(book, "hy4"), 200_000);
	assert.equal(breakEvenTokens(book, "tanpa-minimum"), null);
});

test("tarif yang belum diketahui adalah null, dan minimum yang belum diketahui ditandai", () => {
	assert.equal(estimate(EMPTY_BOOK, "claude-opus-5.6", input(1000)), null);
	assert.equal(estimate(book, "tanpa-minimum", input(10))?.floorKnown, false);
	assert.equal(estimate({ ...book, learnedFloors: { "tanpa-minimum": 0.05 } }, "tanpa-minimum", input(10))?.credits, 0.05);
});

test("floorCredits dari server menang atas minimum yang dipelajari", () => {
	near(estimate({ ...book, learnedFloors: { hy4: 0.01 } }, "hy4", input(10))?.credits, 0.1);
});

test("diskon tier juga berlaku pada minimum; permintaan gagal gratis; gambar per gambar", () => {
	near(estimate({ ...book, discount: 0.05 }, "hy4", input(10))?.credits, 0.095);
	near(estimate(book, "hy4", input(10), { ok: false })?.credits, 0);
	near(estimate(book, "gpt-image-2.6-flare", input(0), { images: 2 })?.credits, 16);
});

test("tarif promo di simpanan tidak dipakai setelah promonya berakhir", () => {
	const promo: PriceBook = { ...EMPTY_BOOK, rates: { m: { credits: 2, list: 4, floor: 0, promoEndsAt: "2026-12-01T00:00:00Z" } } };
	near(estimate(promo, "m", input(1e6), { now: Date.parse("2026-11-30T00:00:00Z") })?.credits, 2);
	near(estimate(promo, "m", input(1e6), { now: Date.parse("2026-12-02T00:00:00Z") })?.credits, 4);
});

test("alias dimaklumi, tetapi tidak pernah menebak di antara dua model", () => {
	assert.equal(lookup({ "claude-sonnet-5": 1 }, "claude-sonnet-5-alt"), 1);
	assert.equal(lookup({ "claude-sonnet-5.5": 1 }, "claude-sonnet-5-5"), 1);
	assert.equal(lookup({ "m-1.1": 1, "m-11": 2 }, "m.1.1"), undefined);
	assert.equal(lookup({}, "constructor"), undefined);
});

test("usage ketiga format tidak menghitung cache dua kali", () => {
	const want = { input: 9, output: 20, cacheRead: 91, cacheWrite: 0 };
	assert.deepEqual(usageOf("messages", { input_tokens: 9, output_tokens: 20, cache_read_input_tokens: 91 }), want);
	assert.deepEqual(usageOf("responses", { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 91 } }), want);
	assert.deepEqual(usageOf("chat", { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 91 } }), want);
});

test("format kredit sama dengan app", () => {
	assert.deepEqual([659.4, 12.5, 0.105, 0.0079].map((n) => formatCredits(n)), ["659", "12,5", "0,105", "0,0079"]);
	assert.equal(formatCredits(12.5, "en"), "12.5");
});
