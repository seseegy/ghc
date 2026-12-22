import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { AccountService } from "../src/account.ts";
import { RouterClient } from "../src/client.ts";
import { catalog, healthState, ModelService, parseHealth, parseModels, thinkingLevels } from "../src/models.ts";
import { MOCK_KEY, MockRouter } from "../../../test/fixtures/mock-router.ts";

let dir: string;
let mock: MockRouter;
let models: ModelService;
let account: AccountService;
before(async () => {
	dir = mkdtempSync(join(tmpdir(), "ghc-models-"));
	mock = await new MockRouter().start();
	const client = new RouterClient({ key: () => MOCK_KEY, fetch: mock.fetch });
	models = new ModelService(client, join(dir, "models.json"));
	account = new AccountService(client, join(dir, "account.json"));
	await Promise.all([models.refresh(), models.refreshHealth(), account.refresh()]);
});
after(async () => {
	await mock.stop();
	rmSync(dir, { recursive: true, force: true });
});

const entry = (id: string) => {
	const s = account.snapshot();
	return catalog(models.snapshot().models, s.book, s.modelUp, models.snapshot().health).find((m) => m.id === id)!;
};

test("66 model, dengan endpoint menurut keluarganya", () => {
	assert.equal(models.snapshot().models.length, 66);
	assert.equal(entry("claude-opus-5.6").endpoint, "messages");
	assert.equal(entry("gpt-6.1-terra").endpoint, "responses");
	assert.equal(entry("glm-5.4").endpoint, "chat");
	assert.equal(entry("gpt-image-2.6-flare").endpoint, "images");
});

test("tarif, minimum, dan titik impas bergabung di katalog", () => {
	const m = entry("claude-opus-5.6");
	assert.deepEqual([m.credits, m.floor, m.breakEven], [5, 0.1, 20_000]);
	assert.equal(entry("gpt-image-2.6-flare").perImage, true);
});

test("jendela konteks adalah yang benar-benar bisa dikirim", () => {
	const [m] = parseModels({ data: [{ id: "x", context_window: 1_000_000, max_input_tokens: 872_000, capabilities: {} }] });
	assert.equal(m?.contextWindow, 872_000);
	assert.equal(m?.vision, undefined, "tidak disebut tetap tidak diketahui");
});

test("model yang selalu berpikir tidak menawarkan Mati", () => {
	assert.ok(!thinkingLevels(entry("claude-opus-5.6")).includes("off"));
	assert.ok(thinkingLevels(entry("claude-opus-5")).includes("off"));
	assert.deepEqual(thinkingLevels(entry("hy4")), ["off"]);
});

test("kesehatan: idle dikenal, dan model mati ditandai walau modelStatus berkata hidup", () => {
	assert.equal(healthState("idle"), "quiet");
	assert.equal(healthState("baru"), "unknown");
	assert.equal(entry("claude-fable-5.2").down, true);
	assert.throws(() => parseHealth({ window: "24h", models: [] }, "6h"));
});

test("daftar dibaca dari simpanan selama masih segar", async () => {
	const before = mock.paths.length;
	await models.refresh();
	await models.refreshHealth();
	assert.equal(mock.paths.length, before);
});
