import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { AccountService } from "../src/account.ts";
import { normalizeBaseUrl, ROUTER_ORIGIN, RouterClient } from "../src/client.ts";
import { ModelService } from "../src/models.ts";
import { freeBook } from "../src/pricing.ts";

describe("endpoint khusus", () => {
	test("normalizeBaseUrl: https dan localhost saja, tanpa kredensial/query/fragmen, berakhiran /v1", () => {
		assert.equal(normalizeBaseUrl("https://api.example.com"), "https://api.example.com/v1");
		assert.equal(normalizeBaseUrl("https://api.example.com/v1/"), "https://api.example.com/v1");
		assert.equal(normalizeBaseUrl("https://openrouter.ai/api/v1"), "https://openrouter.ai/api/v1");
		assert.equal(normalizeBaseUrl("http://localhost:11434"), "http://localhost:11434/v1");
		assert.equal(normalizeBaseUrl("http://127.0.0.1:8080/v1"), "http://127.0.0.1:8080/v1");
		assert.equal(normalizeBaseUrl("  "), undefined);
		for (const bad of ["http://api.example.com", "ftp://api.example.com", "https://user:pass@api.example.com", "https://api.example.com?x=1", "https://api.example.com#x", "not a url"]) {
			assert.throws(() => normalizeBaseUrl(bad), bad);
		}
	});

	test("RouterClient memakai alamat khusus, tanpa /v1 ganda, dan tidak menyentuh GripHub", async () => {
		const seen: string[] = [];
		const client = new RouterClient({
			key: () => "kunci-khusus-1234",
			baseUrl: () => "https://api.example.com",
			fetch: (async (input: any) => {
				seen.push(String(input));
				return new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200, headers: { "content-type": "application/json" } });
			}) as typeof fetch,
		});
		assert.equal(client.isCustom(), true);
		assert.equal(client.baseUrl(), "https://api.example.com/v1");
		await client.get("/v1/models");
		assert.deepEqual(seen, ["https://api.example.com/v1/models"]);
		assert.ok(!seen.some((u) => u.includes(ROUTER_ORIGIN)));
	});

	test("akun dan kesehatan tidak memanggil portal GripHub pada endpoint khusus", async () => {
		const dir = mkdtempSync(join(tmpdir(), "ghc-custom-"));
		const seen: string[] = [];
		const now = 1_700_000_000_000;
		const client = new RouterClient({
			key: () => "kunci-khusus-1234",
			baseUrl: () => "http://127.0.0.1:9999/v1",
			now: () => now,
			fetch: (async (input: any) => {
				seen.push(String(input));
				return new Response(JSON.stringify({ data: [{ id: "claude-sonnet", capabilities: { tools: true } }] }), { status: 200, headers: { "content-type": "application/json" } });
			}) as typeof fetch,
		});
		try {
			const account = new AccountService(client, join(dir, "account.json"));
			const a = await account.refresh(0);
			assert.equal(a.balance, 0);
			assert.equal((await account.refreshToday(0)).credits, 0);
			assert.deepEqual((await account.refreshRequests()).rows, []);
			const models = new ModelService(client, join(dir, "models.json"));
			const list = await models.refresh(0);
			// Endpoint khusus selalu OpenAI-compatible: semua model lewat chat completions.
			assert.deepEqual(list.map((m) => [m.id, m.endpoint]), [["claude-sonnet", "chat"]]);
			await models.refreshHealth(0);
			await models.refreshRank(0);
			assert.deepEqual(seen, ["http://127.0.0.1:9999/v1/models"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("freeBook membuat semua model terpilih tanpa tarif GripHub", () => {
		const book = freeBook([{ id: "a" }, { id: "b" }]);
		assert.deepEqual(Object.keys(book.rates).sort(), ["a", "b"]);
		assert.equal(book.rates.a!.credits, 0);
		assert.equal(book.rates.a!.floor, 0);
	});
});
