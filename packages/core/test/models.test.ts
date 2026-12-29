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

test("bentuk OpenRouter: konteks, keluaran, dan effort dari gateway lain ikut terbaca", () => {
	const [m] = parseModels({
		data: [
			{
				id: "claude-sonnet-5.6",
				object: "model",
				description: "Claude Sonnet 5.6 model with 1M context window",
				context_length: 1_000_000,
				max_context_length: 1_000_000,
				max_completion_tokens: 32_000,
				top_provider: { context_length: 1_000_000, max_completion_tokens: 32_000 },
				kiro: { rate_multiplier: 1.3, effort_levels: ["low", "medium", "high", "xhigh", "max"], default_effort: "medium" },
			},
		],
	});
	assert.equal(m?.id, "claude-sonnet-5.6");
	assert.equal(m?.contextWindow, 1_000_000);
	assert.equal(m?.maxOutput, 32_000);
	assert.equal(m?.reasoning, true, "ada effort berarti model berpikir");
	assert.equal(m?.reasoningUnknown, undefined);
	assert.equal(m?.canDisableThinking, false, "tanpa none, Mati tidak ditawarkan");
	assert.equal(m?.vision, undefined, "gateway itu tidak menyebut gambar");
});

test("daftar effort kosong berarti model itu memang tidak menawarkan tingkat berpikir", () => {
	const [auto, tanpa] = parseModels({
		data: [
			{ id: "auto", kiro: { rate_multiplier: 1.0, effort_levels: [] } },
			{ id: "polos" },
		],
	});
	assert.equal(auto?.reasoning, false);
	assert.equal(auto?.reasoningUnknown, undefined, "sudah diketahui, bukan belum");
	assert.equal(tanpa?.reasoningUnknown, true, "yang tidak menyebut tetap belum diketahui");
});

test("modalitas masukan OpenRouter menentukan gambar dan PDF", () => {
	const [gambar, teks, gpt] = parseModels({
		data: [
			{ id: "a", architecture: { input_modalities: ["text", "image", "file"] } },
			{ id: "b", architecture: { input_modalities: ["text"] } },
			{ id: "c", max_completion_tokens: 8_000, kiro: { effort_levels: ["none", "low", "high"] } },
		],
	});
	assert.deepEqual([gambar?.vision, gambar?.pdf], [true, true]);
	assert.deepEqual([teks?.vision, teks?.pdf], [false, false]);
	assert.equal(gpt?.canDisableThinking, true, "none berarti boleh mati");
});

test("capabilities berupa array dari endpoint OpenAI-compatible lain ikut terbaca", () => {
	const [m] = parseModels({
		data: [
			{
				id: "op/deepseek-v4.1-flash-1214",
				name: "DeepSeek V4.1 Flash 1214",
				context_window: 1_000_000,
				max_output_tokens: 131_072,
				capabilities: ["vision", "reasoning", "tool_calling", "structured_output", "context_caching"],
				pricing: { input: 0.0599, cached_input: 0.006, output: 0.2398, unit: "per_1m_tokens" },
			},
		],
	});
	assert.equal(m?.vision, true);
	assert.equal(m?.reasoning, true);
	assert.equal(m?.reasoningUnknown, undefined);
	assert.equal(m?.tools, true);
	assert.equal(m?.pdf, false);
	assert.equal(m?.search, false);
});

test("daftar capabilities yang tidak menyebut kemampuan apa pun dibaca sebagai tidak diketahui, bukan tidak bisa", () => {
	const satu = (x: object) => parseModels({ data: [{ id: "op/m", ...x }] })[0]!;
	for (const capabilities of [[], ["chat"], ["chat", "completion"]]) {
		const m = satu({ capabilities });
		assert.deepEqual([m.tools, m.vision, m.pdf, m.search, m.reasoningUnknown], [undefined, undefined, undefined, undefined, true], capabilities.join());
	}
	// Ejaan lain, dan keterangan lain di jawaban yang sama tetap dipakai.
	const lain = satu({ capabilities: ["tool-use", "Image Input"] });
	assert.deepEqual([lain.tools, lain.vision, lain.reasoning], [true, true, false]);
	assert.equal(satu({ capabilities: ["tools"], architecture: { input_modalities: ["text", "image"] } }).vision, true);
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
