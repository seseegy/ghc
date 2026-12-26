/** Endpoint khusus (OpenAI-compatible) dengan kunci sendiri: alamat, kunci, dan jalur chat penuh. */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Bench } from "./fixtures/griphub.ts";
import { MOCK_KEY } from "./fixtures/mock-router.ts";
import { scripted } from "./fixtures/scenario.ts";

const events = (out: string) => out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

describe("endpoint khusus", { concurrency: 2 }, () => {
	test("chat penuh lewat endpoint khusus, tanpa portal GripHub", async () => {
		const b = await Bench.start({ reply: scripted([[/halo/, [{ text: "Halo dari endpoint khusus." }]]]) });
		try {
			const r = await b.run(["-p", "halo", "--json"], {
				GRIPHUB_BASE_URL: `${b.mock.origin}/v1`,
				GRIPHUB_API_KEY: "",
				GRIPHUB_CUSTOM_API_KEY: MOCK_KEY,
				GRIPHUB_TEST_PACE: "0.02",
			});
			const all = events(r.stdout);
			const end = all.at(-1);
			assert.equal(end.type, "turn.completed", r.stderr);
			assert.deepEqual([end.exit_code, end.status], [0, "completed"], r.stdout + r.stderr);
			assert.equal(all.filter((e) => e.type === "message.completed").map((e) => e.text).join(""), "Halo dari endpoint khusus.");
			// Daftar model dan chat lewat alamat khusus, dengan kunci khusus.
			assert.ok(b.mock.paths.includes("GET /v1/models"), b.mock.paths.join(","));
			assert.ok(b.mock.calls.length >= 1);
			assert.ok(b.mock.calls.every((c) => c.headers.authorization === `Bearer ${MOCK_KEY}`));
			assert.ok(b.mock.paths.every((p) => !p.includes("/api/user-usage") && !p.includes("/v1/credits") && !p.includes("/api/portal/") && !p.includes("/api/public/")), b.mock.paths.join(","));
		} finally {
			await b.stop();
		}
	});

	test("login di endpoint khusus menyimpan kunci terpisah dari kunci GripHub", async () => {
		const b = await Bench.start();
		try {
			const r = await b.run(["login"], { GRIPHUB_BASE_URL: `${b.mock.origin}/v1`, GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: "", GRIPHUB_TEST_PACE: "0.02" }, undefined, `${MOCK_KEY}\n`);
			assert.equal(r.code, 0, r.stdout + r.stderr);
			assert.ok(b.mock.paths.includes("GET /v1/models"), b.mock.paths.join(","));
			assert.ok(!b.mock.paths.some((p) => p.includes("/v1/credits")));
			assert.ok(existsSync(join(b.data, "credentials-custom.json")));
			assert.ok(!existsSync(join(b.data, "credentials.json")));
			assert.match(readFileSync(join(b.data, "credentials-custom.json"), "utf8"), new RegExp(MOCK_KEY));
		} finally {
			await b.stop();
		}
	});

	test("models dan balance memakai endpoint khusus tanpa menyentuh portal", async () => {
		const b = await Bench.start();
		try {
			const env = { GRIPHUB_BASE_URL: `${b.mock.origin}/v1`, GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY };
			const models = await b.run(["models", "--json"], env);
			assert.equal(models.code, 0, models.stderr);
			assert.ok(JSON.parse(models.stdout).models.length > 0);
			const balance = await b.run(["balance", "--json"], env);
			assert.equal(balance.code, 0, balance.stderr);
			assert.deepEqual(JSON.parse(balance.stdout), { v: 1, custom: true, endpoint: `${b.mock.origin}/v1` });
			assert.ok(!b.mock.paths.some((p) => p.includes("/api/user-usage") || p.includes("/v1/credits") || p.includes("/api/portal/")), b.mock.paths.join(","));
		} finally {
			await b.stop();
		}
	});

	test("setelan baseUrl di settings.json dipakai untuk chat", async () => {
		const b = await Bench.start({ reply: scripted([[/halo/, [{ text: "Lewat setelan." }]]]) });
		try {
			b.setting({ baseUrl: `${b.mock.origin}` });
			const r = await b.run(["-p", "halo", "--json"], { GRIPHUB_BASE_URL: "", GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY, GRIPHUB_TEST_PACE: "0.02" });
			const end = events(r.stdout).at(-1);
			assert.deepEqual([end.exit_code, end.status], [0, "completed"], r.stdout + r.stderr);
			assert.ok(b.mock.paths.includes("GET /v1/models"), b.mock.paths.join(","));
		} finally {
			await b.stop();
		}
	});

	test("GRIPHUB_BASE_URL yang tidak valid tidak membuat griphub memakai alamat lain", async () => {
		const b = await Bench.start();
		try {
			const r = await b.run(["doctor"], { GRIPHUB_BASE_URL: "http://bukan-localhost.example.com", GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: "" });
			assert.match(r.stdout + r.stderr, /GRIPHUB_BASE_URL must use HTTPS/, r.stdout + r.stderr);
			assert.deepEqual(b.strangers, []);
		} finally {
			await b.stop();
		}
	});
});
