import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { absorb, AccountService, accountStore, parseUserUsage, wibDay, wibDayStart } from "../src/account.ts";
import { RouterClient } from "../src/client.ts";
import { cleanKey, deleteKeyFile, findKey, KEY_ENV, saveKeyFile } from "../src/credentials.ts";
import { RouterFailure } from "../src/errors.ts";
import { usageOf } from "../src/pricing.ts";
import { CATALOG, MOCK_KEY, type MockOptions, MockRouter } from "../../../test/fixtures/mock-router.ts";

let dir: string;
let mock: MockRouter;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "ghc-account-"))));
afterEach(async () => {
	await mock?.stop().catch(() => {});
	rmSync(dir, { recursive: true, force: true });
});

const file = () => join(dir, "account.json");
async function open(opts: MockOptions = {}, key = MOCK_KEY) {
	mock = await new MockRouter(opts).start();
	const client = new RouterClient({ key: () => key, fetch: mock.fetch });
	return { client, service: new AccountService(client, file()) };
}
async function ask(model: string, path: string, extra: object = {}) {
	const res = await mock.fetch(`https://griphubrouter.web.id${path}`, { method: "POST", headers: { authorization: `Bearer ${MOCK_KEY}` }, body: JSON.stringify({ model, messages: [], stream: false, ...extra }) });
	return (await res.json()) as any;
}

test("saldo, tier, dan minimum dari server; sisa batch dipakai, bukan jumlah awalnya", async () => {
	const { service } = await open({ discount: 0.05, balance: 40 });
	await ask("claude-opus-5.6", "/v1/messages");
	const a = await service.refresh();
	assert.equal(a.balance, 40 - 0.095);
	assert.deepEqual(a.batches, [{ remaining: 40 - 0.095, expiresAt: "2027-01-20T00:00:00.000Z" }]);
	assert.equal(a.discount, 0.05);
	// Tiga contoh salah di app menurut inventaris 3.9.
	const rates = service.snapshot().book.rates;
	assert.equal(rates["claude-haiku-5.5"]?.floor, 0.1);
	assert.equal(rates["deepseek-v4-pro"]?.floor, 0.1);
	assert.equal(rates["gpt-6.1-sol"]?.floor, 0.01);
});

test("identitas dan nama kunci tidak pernah sampai ke disk", async () => {
	const { service } = await open();
	await ask("hy4", "/v1/chat/completions");
	await service.refresh();
	await service.refreshToday();
	await service.refreshRequests();
	const saved = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
	for (const secret of ["example.com", "Karangan", "topup", MOCK_KEY]) assert.ok(!saved.includes(secret), secret);
});

test("perkiraan sama dengan log router untuk semua model chat, dengan dan tanpa minimum, cache, dan diskon", async () => {
	const { service } = await open({ discount: 0.03, reply: (_c, n) => ({ usage: n % 2 ? { input: 60, output: 9 } : { input: 310_000, output: 700, cacheRead: 250_000 } }) });
	await service.refresh();
	await service.refreshRequests();
	const chat = CATALOG.filter((m) => !m.image);
	for (const m of chat) {
		const api = m.id.startsWith("claude") ? "messages" : m.id.startsWith("gpt") ? "responses" : "chat";
		const path = { messages: "/v1/messages", responses: "/v1/responses", chat: "/v1/chat/completions" }[api];
		for (let i = 0; i < 2; i++) {
			const answer = await ask(m.id, path);
			assert.notEqual(answer.model, m.id, "router tiruan menjawab dengan nama lain");
			const guess = service.estimate(m.id, usageOf(api as "chat", answer.usage))!;
			const row = mock.log.at(-1);
			assert.ok(Math.abs(guess.credits - row.creditsCharged) <= 1e-6, `${m.id}: ${guess.credits} ≠ ${row.creditsCharged}`);
			assert.equal(guess.floored, row.floor !== null, m.id);
		}
	}
	assert.equal(mock.log.length, chat.length * 2);
});

test("portal gagal: saldo dari /v1/credits, tarif dan tier terakhir dipertahankan, batch ditandai jumlah awal", async () => {
	const { service } = await open({ discount: 0.05 });
	await service.refresh();
	(mock.opts as MockOptions).portalDown = true;
	const a = await service.refresh();
	assert.equal(a.source, "credits");
	assert.equal(a.discount, 0.05);
	assert.equal(a.batches[0]?.initial, true);
	assert.ok(Object.keys(service.snapshot().book.rates).length > 60);
});

test("kunci ditolak dilempar, tidak ditutupi simpanan lama", async () => {
	const { service } = await open({}, "kunci-yang-salah");
	await assert.rejects(service.refresh(), (e) => e instanceof RouterFailure && e.info.kind === "invalid_key");
	assert.deepEqual(mock.paths, ["GET /api/user-usage"]);
});

test("dua terminal yang membaca log bersamaan tidak menghitung biaya dua kali", async () => {
	const { client, service: a } = await open();
	await ask("hy4", "/v1/chat/completions");
	await a.refreshRequests();
	const b = new AccountService(client, file());
	for (let i = 0; i < 3; i++) await ask("hy4", "/v1/chat/completions");
	await Promise.all([a.refreshRequests(), b.refreshRequests()]);
	const c = new AccountService(client, file()).snapshot();
	assert.ok(Math.abs(c.daily[wibDay(Date.now())]! - 0.3) < 1e-9);
	assert.equal(c.requests.length, 4);
	assert.equal(c.book.learnedFloors.hy4, 0.1);
});

test("halaman log yang penuh dilaporkan tidak lengkap", async () => {
	const { service } = await open({ limit: 1e6 });
	await ask("hy4", "/v1/chat/completions");
	assert.equal((await service.refreshRequests()).complete, false, "halaman pertama hanya sebagian");
	for (let i = 0; i < 200; i++) await ask("hy4", "/v1/chat/completions");
	assert.equal((await service.refreshRequests()).complete, false);
	assert.equal((await service.refreshRequests()).complete, true);
});

test("ganti kunci tidak mencampur saldo dan log akun lama", async () => {
	const { service } = await open();
	await ask("hy4", "/v1/chat/completions");
	await service.refresh();
	await service.refreshRequests();
	const other = new AccountService(new RouterClient({ key: () => "kunci-akun-lain", fetch: mock.fetch }), file()).snapshot();
	assert.equal(other.account, null);
	assert.deepEqual(other.requests, []);
	assert.ok(Object.keys(other.book.rates).length > 60, "tarif sama untuk semua akun");
});

test("batas laju menahan panggilan berikutnya tanpa menghubungi router", async () => {
	let hits = 0;
	const limited: typeof fetch = async () => (hits++, new Response('{"error":"Too many requests"}', { status: 429, headers: { "x-ratelimit-reset": "30" } }));
	const client = new RouterClient({ key: () => MOCK_KEY, fetch: limited });
	const service = new AccountService(client, file());
	await assert.rejects(service.refresh());
	await assert.rejects(service.refresh(), (e) => e instanceof RouterFailure && e.info.recovery === "wait");
	assert.equal(hits, 1);
});

test("hari mengikuti WIB, bukan zona mesin", () => {
	assert.equal(wibDay(Date.parse("2026-12-22T17:30:00Z")), "2026-12-23");
	assert.equal(wibDayStart(Date.parse("2026-12-22T17:30:00Z")), "2026-12-22T17:00:00.000Z");
});

test("jawaban yang bentuknya berubah ditolak, bukan dibaca sebagai saldo 0", () => {
	assert.throws(() => parseUserUsage({ account: {} }, 0), RouterFailure);
	assert.throws(() => parseUserUsage(null, 0), RouterFailure);
});

test("baris tanpa kredit atau yang gagal tidak menambah total harian", () => {
	const base = { ...accountStore("x").empty(), lastRequestId: 1 };
	const row = { model: "m", endpoint: "", at: Date.now(), inputTokens: 1, cacheTokens: 0, outputTokens: 1, floor: null };
	const c = absorb(base, [{ ...row, id: 2, ok: false, credits: 5 }, { ...row, id: 3, ok: true, credits: null }, { ...row, id: 4, ok: true, credits: 0.2 }]);
	assert.deepEqual(Object.values(c.daily), [0.2]);
});

test("kunci: environment didahulukan lalu dibuang; berkas 0600; keluar tidak meninggalkan salinan", () => {
	const f = join(dir, "credentials.json");
	saveKeyFile(f, " kunci-pertama \n");
	saveKeyFile(f, "kunci-kedua");
	assert.equal(statSync(f).mode & 0o777, 0o600);
	const env = { [KEY_ENV]: "kunci-env-1" };
	assert.deepEqual(findKey(f, env), { key: "kunci-env-1", source: "env" });
	assert.equal(KEY_ENV in env, false);
	assert.deepEqual(findKey(f, {}), { key: "kunci-kedua", source: "file" });
	deleteKeyFile(f);
	assert.deepEqual(readdirSync(dir), []);
	assert.equal(findKey(f, {}), null);
	assert.equal(cleanKey("ada spasi di sini"), null);
	writeFileSync(f, JSON.stringify({ key: "kunci-terbuka" }), { mode: 0o644 });
	assert.equal(findKey(f, {})?.tightened, true);
	assert.equal(statSync(f).mode & 0o777, 0o600);
});
