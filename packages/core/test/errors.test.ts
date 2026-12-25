import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyError, classifyThrown, parseRateHeaders, redactKeys, retryDelay } from "../src/errors.ts";
import { ERR } from "../../../test/fixtures/mock-router.ts";

const of = (e: { status: number; body: unknown; headers?: Record<string, string> }) => classifyError(e.status, JSON.stringify(e.body), e.headers);

test("dua arti 429 dibedakan dari pesannya", () => {
	assert.deepEqual([of(ERR.outOfQuota).kind, of(ERR.outOfQuota).recovery], ["model_capacity", "switch_model"]);
	const rate = of(ERR.rateLimit);
	assert.deepEqual([rate.kind, rate.recovery, rate.waitMs], ["rate_limit", "wait", 2000]);
});

test("konteks yang kepanjangan dikenali dalam kata-kata tiap provider, dan rate limit yang mirip tidak", () => {
	const kind = (status: number, message: string) => classifyError(status, JSON.stringify({ error: { message } })).kind;
	for (const m of [
		"This model's maximum context length is 128000 tokens. However, your messages resulted in 130000 tokens.",
		"prompt is too long: 210000 tokens > 200000 maximum",
		"Input tokens exceed the configured limit of 272000 tokens",
		"input length and `max_tokens` exceed context limit: 180000 + 32000 > 200000",
		"The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).",
		"Prompt too long",
		"token limit exceeded",
		"Input tokens (250,000) exceeds the model's context limit",
		"model context limit 128000 tokens exceeded",
		"Your input exceeds the context window of this model.",
	])
		assert.equal(kind(400, m), "context_too_long", m);
	assert.equal(kind(429, "Too many tokens, please wait before trying again."), "rate_limit");
	assert.equal(kind(400, "max_tokens must be less than 8192"), "bad_request");
});

test("jatah token yang habis menunggu, bukan dikira konteks kepanjangan lalu diringkas dengan kredit", () => {
	const of = (status: number, message: string, type?: string) => classifyError(status, JSON.stringify({ error: { message, ...(type && { type }) } }));
	for (const m of ["Daily token limit exceeded", "Token limit exceeded for this key, resets in 1h", "TPM token limit exceeded", "token limit exceeded", "Too many tokens per minute"]) {
		const e = of(429, m);
		assert.deepEqual([e.kind, e.recovery], ["rate_limit", "wait"], m);
	}
	assert.equal(of(429, "Too many tokens", "rate_limit_error").kind, "rate_limit");
	assert.equal(of(403, "token limit exceeded").kind, "invalid_key");
	// Statusnya tidak selalu 429: galat di tengah aliran hanya punya teks, dan dinilai sebagai 500.
	for (const m of ["Daily token limit exceeded", "Monthly token limit exceeded for your account", "Token limit exceeded: 100000 tokens per day"]) {
		assert.equal(of(400, m).kind, "bad_request", m);
		assert.equal(of(500, m).kind, "server", m);
	}
	assert.equal(of(400, "Token limit exceeded: 210000 > 200000").kind, "context_too_long");
	assert.equal(of(500, "token limit exceeded").kind, "context_too_long");
});

test("kedua bentuk badan galat terbaca, dan yang bukan JSON tidak menggagalkan", () => {
	assert.equal(of(ERR.rateLimit).message, "Too many requests");
	assert.equal(of(ERR.badKey).message, "Invalid API key");
	assert.equal(classifyError(502, "<html><h1>Bad  gateway</h1></html>").message, "Bad gateway");
	assert.equal(classifyError(500, "").message, "HTTP 500");
});

test("yang boleh diulang dan yang tidak (rancangan 7.6)", () => {
	assert.equal(retryDelay(of(ERR.noCredits), 1), null);
	assert.equal(retryDelay(of(ERR.outOfQuota), 1), null);
	assert.equal(retryDelay(of(ERR.badKey), 1), null);
	const waits = [1, 2, 3, 4].map((n) => retryDelay(of(ERR.upstream), n, () => 0.5));
	assert.deepEqual(waits, [1000, 2000, 4000, null]);
	assert.equal(classifyThrown(new TypeError("fetch failed")).recovery, "retry");
	assert.equal(classifyThrown(new DOMException("x", "AbortError")).recovery, "stop");
});

test("x-ratelimit-reset dalam detik, epoch detik, dan epoch milidetik", () => {
	const now = Date.parse("2026-12-22T00:00:00Z");
	for (const reset of ["12", String(now / 1000 + 12), String(now + 12_000)]) assert.equal(parseRateHeaders({ "x-ratelimit-reset": reset }, now).resetMs, 12_000);
	assert.equal(parseRateHeaders({ "x-ratelimit-reset": "99999" }, now).resetMs, 60_000);
	assert.equal(parseRateHeaders(new Headers({ "x-ratelimit-remaining": "0" })).remaining, 0);
});

test("kunci tidak ikut tercetak di pesan", () => {
	assert.equal(redactKeys("bad key Bearer abc.def-123"), "bad key Bearer ***");
	assert.ok(!redactKeys("Incorrect API key sk-abcdefgh12345678").includes("abcdefgh"));
});
