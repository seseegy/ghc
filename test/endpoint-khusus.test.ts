/** Endpoint khusus (OpenAI-compatible) dengan kunci sendiri: alamat, kunci, dan jalur chat penuh. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Bench } from "./fixtures/griphub.ts";
import { MOCK_KEY } from "./fixtures/mock-router.ts";
import { scripted } from "./fixtures/scenario.ts";
import { Tui, withTui } from "./fixtures/tui.ts";

const PLAIN = ["llama3.1:8b", "nomic-embed-text"];
const keyFiles = (data: string) => readdirSync(data).filter((f) => f.startsWith("credentials"));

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
			const files = keyFiles(b.data);
			assert.equal(files.length, 1);
			assert.match(files[0]!, /^credentials-custom-[0-9a-f]{12}\.json$/);
			assert.match(readFileSync(join(b.data, files[0]!), "utf8"), new RegExp(MOCK_KEY));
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
			assert.match(r.stdout + r.stderr, /GRIPHUB_BASE_URL tidak bisa dipakai\. http:\/\/ hanya untuk|GRIPHUB_BASE_URL cannot be used\. http:\/\/ is only for localhost/, r.stdout + r.stderr);
			assert.deepEqual(b.strangers, []);
		} finally {
			await b.stop();
		}
	});

	test("alamat yang salah menghentikan griphub, dan kunci GripHub tidak terkirim ke mana pun", async () => {
		const b = await Bench.start();
		try {
			const env = await b.run(["-p", "halo"], { GRIPHUB_BASE_URL: "api.example.com/v1" });
			assert.equal(env.code, 2, env.stdout + env.stderr);
			assert.match(env.stderr, /Awali alamat dengan https|Start the address with https/);
			b.setting({ baseUrl: "http://192.168.1.10:11434/v1" });
			const file = await b.run(["models"]);
			assert.equal(file.code, 2, file.stdout + file.stderr);
			assert.match(file.stderr, /settings\.json (?:tidak bisa dipakai|cannot be used)/);
			assert.deepEqual([b.mock.paths, b.strangers], [[], []]);
		} finally {
			await b.stop();
		}
	});

	test("kunci terikat ke alamatnya: alamat lain tidak menerimanya", async () => {
		const b = await Bench.start();
		try {
			const env = { GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: "" };
			b.setting({ baseUrl: b.mock.origin });
			assert.equal((await b.run(["login"], env, undefined, `${MOCK_KEY}\n`)).code, 0);
			const before = b.mock.paths.length;
			// Server yang sama lewat nama host lain: bagi griphub itu endpoint yang berbeda.
			b.setting({ baseUrl: b.mock.origin.replace("127.0.0.1", "localhost") });
			assert.equal((await b.run(["models"], env)).code, 4);
			assert.equal(b.mock.paths.length, before, b.mock.paths.join(","));
			b.setting({ baseUrl: b.mock.origin });
			assert.equal((await b.run(["models"], env)).code, 0);
		} finally {
			await b.stop();
		}
	});

	test("daftar model polos: Otomatis tetap memilih, model embedding tidak ikut, dan tidak ada angka kredit", async () => {
		const b = await Bench.start({ plainModels: PLAIN, reply: scripted([[/halo/, [{ text: "Halo juga." }]]]) });
		try {
			const r = await b.run(["-p", "halo"], { GRIPHUB_BASE_URL: b.mock.origin, GRIPHUB_API_KEY: "", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY, GRIPHUB_TEST_PACE: "0.02" });
			assert.equal(r.code, 0, r.stdout + r.stderr);
			assert.match(r.stdout, /Halo juga\./);
			assert.doesNotMatch(r.stdout + r.stderr, /credit|kredit|Cost|Biaya/i);
			assert.equal(b.mock.calls.at(-1)!.body.model, "llama3.1:8b");
		} finally {
			await b.stop();
		}
	});

	test("pengguna baru memilih endpoint sendiri, lalu langsung bisa chat tanpa membuka ulang", async () => {
		const u = await Tui.start({ plainModels: PLAIN, reply: scripted([[/halo/i, [{ text: "Halo juga." }]]]) }, { settled: false, env: { GRIPHUB_API_KEY: undefined, LANG: "id_ID.UTF-8" } });
		try {
			await u.see("Bahasa / Language");
			u.key("enter");
			await u.answer("Mau memakai layanan yang mana?", "2");
			await u.see("Endpoint API khusus");
			u.paste("api.example.com/v1");
			u.key("enter");
			await u.see("Awali alamat dengan https://");
			for (let i = 0; i < "api.example.com/v1".length; i++) u.key("backspace");
			u.paste(u.bench.mock.origin);
			u.key("enter");
			await u.see("API key endpoint khusus");
			u.paste(MOCK_KEY);
			u.key("enter");
			await u.see("Kapan agent perlu bertanya dulu?");
			u.key("enter");
			await u.see("Kunci endpoint khusus tersimpan");
			await u.say("halo");
			await u.see("Halo juga.");
			assert.doesNotMatch(await u.screen(), /saldo|kredit|No API key/i);
		} finally {
			await u.stop();
		}
	});

	test("setelan yang diatur environment tidak bisa diubah dari layar", () =>
		withTui([], { env: { GRIPHUB_BASE_URL: "http://localhost:9/v1", GRIPHUB_CUSTOM_API_KEY: MOCK_KEY, GRIPHUB_API_KEY: undefined } }, async (u) => {
			await u.say("/setelan");
			await u.see("(GRIPHUB_BASE_URL)");
			u.key("down", "down", "enter");
			await u.see("Diatur oleh GRIPHUB_BASE_URL");
		}));
});
