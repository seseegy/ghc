import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_BOOK, Forecast, type PriceBook, requestCeiling } from "../src/index.ts";

const book: PriceBook = { ...EMPTY_BOOK, rates: { murah: { credits: 1.5, floor: 0.01 }, tanpaMinimum: { credits: 1 } } };
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test("perkiraan mengikuti token yang dihitung router, bukan yang dikirim", () => {
	const f = new Forecast();
	near(f.credits(book, "murah", 40, 5), 0.01);
	assert.equal(f.extraTokens("murah"), undefined);
	f.observe("murah", 40, { input: 9_040, output: 5, cacheRead: 30_000, cacheWrite: 0 });
	assert.equal(f.extraTokens("murah"), 39_000);
	near(f.credits(book, "murah", 40, 0), (39_040 * 1.5) / 1e6);
	// Yang terbesar yang dipakai, dan hitungan lokal yang terlalu tinggi tidak menguranginya.
	f.observe("murah", 500, { input: 40, output: 5, cacheRead: 0, cacheWrite: 0 });
	assert.equal(f.extraTokens("murah"), 39_000);
	assert.equal(f.credits(book, "belum-dikenal", 40, 5), null);
});

test("batas satu permintaan memakai seluruh konteks, dan tak hingga bila datanya kurang", () => {
	near(requestCeiling(book, { id: "murah", contextWindow: 200_000, maxOutput: 64_000 }), 0.396);
	assert.equal(requestCeiling(book, { id: "murah", contextWindow: 200_000 } as never), Number.POSITIVE_INFINITY);
	assert.equal(requestCeiling(book, { id: "tanpaMinimum", contextWindow: 200_000, maxOutput: 64_000 }), Number.POSITIVE_INFINITY);
	assert.equal(requestCeiling(book, { id: "belum-dikenal", contextWindow: 1, maxOutput: 1 }), Number.POSITIVE_INFINITY);
});
