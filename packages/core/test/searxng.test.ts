import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	DEFAULTS,
	MAX_SEARXNG_BYTES,
	normalizeSearxngUrl,
	parseSearxngReply,
	readProjectSettings,
	readSettings,
	saveSettings,
	searchSearxng,
	SearxngError,
	VALID,
	withProject,
} from "../src/index.ts";

const temp = () => mkdtempSync(join(tmpdir(), "ghc-searxng-"));
const isProblem = (problem: string) => (e: unknown) => e instanceof SearxngError && e.problem === problem;

test("alamat SearXNG dinormalisasi, disimpan sebagai setelan pengguna, dan tidak bisa diatur proyek", async () => {
	assert.equal(normalizeSearxngUrl("http://127.0.0.1:8888"), "http://127.0.0.1:8888/");
	assert.equal(normalizeSearxngUrl(" https://cari.example/searx "), "https://cari.example/searx/");
	for (const bad of ["", "ftp://cari.example", "http://user:pass@cari.example", "http://cari.example/?q=1", "http://cari.example/#a", "http://cari.example/a b", "bukan alamat"]) {
		assert.equal(normalizeSearxngUrl(bad), undefined, bad);
	}
	assert.equal(VALID.searxngUrl("http://127.0.0.1:8888"), true);
	assert.equal(VALID.searxngUrl("http://127.0.0.1:8888/searx"), true);
	assert.equal(VALID.searxngUrl("ftp://127.0.0.1:8888"), false);
	assert.equal(VALID.searxngUrl("http://127.0.0.1:8888 "), false);

	const dir = temp();
	const file = join(dir, "settings.json");
	const saved = await saveSettings(file, { searxngUrl: "http://127.0.0.1:8888" });
	assert.equal(saved.searxngUrl, "http://127.0.0.1:8888");
	assert.equal(readSettings(file).searxngUrl, "http://127.0.0.1:8888");

	mkdirSync(join(dir, ".griphub-code"));
	writeFileSync(join(dir, ".griphub-code/settings.json"), JSON.stringify({ searxngUrl: "http://jahat.example", model: "kimi-k3" }));
	const project = readProjectSettings(dir)!;
	assert.equal("searxngUrl" in project.settings, false);
	assert.ok(project.ignored.includes("searxngUrl"));
	assert.equal(withProject(DEFAULTS, project.settings).searxngUrl, "");
	assert.equal(withProject(saved, project.settings).searxngUrl, "http://127.0.0.1:8888");
});

test("searchSearxng meminta JSON, membersihkan, menggabungkan duplikat, dan membatasi hasil", async () => {
	const asked: { url: string; init: RequestInit | undefined }[] = [];
	const fake = (async (input: string | URL | Request, init?: RequestInit) => {
		asked.push({ url: String(input), init });
		return new Response(
			JSON.stringify({
				results: [
					{ title: "Judul satu", url: "https://contoh.example/a?utm_source=mesin", content: "  cuplikan\npertama  " },
					{ title: "Duplikat", url: "https://contoh.example/a", content: "tidak dipakai" },
					{ title: "", url: "https://contoh.example/b", content: "kedua" },
					{ title: "Bukan http", url: "ftp://contoh.example/x", content: "x" },
					{ title: "Skrip", url: "javascript:alert(1)", content: "x" },
					{ title: "Terlalu banyak", url: "https://contoh.example/c", content: "ketiga" },
				],
				answers: ["jawaban langsung", "  kedua  "],
			}),
			{ headers: { "content-type": "application/json; charset=utf-8" } },
		);
	}) as typeof fetch;
	const reply = await searchSearxng("http://127.0.0.1:8888/searx", "  node terbaru  ", { fetch: fake, language: "id-ID", maxResults: 2 });
	assert.equal(asked.length, 1);
	const url = new URL(asked[0]!.url);
	assert.equal(`${url.origin}${url.pathname}`, "http://127.0.0.1:8888/searx/search");
	assert.equal(url.searchParams.get("q"), "node terbaru");
	assert.equal(url.searchParams.get("format"), "json");
	assert.equal(url.searchParams.get("language"), "id-ID");
	assert.equal(asked[0]!.init?.method, "GET");
	assert.equal(asked[0]!.init?.redirect, "error");
	assert.deepEqual(reply.hits, [
		{ title: "Judul satu", url: "https://contoh.example/a", snippet: "cuplikan pertama" },
		{ title: "contoh.example", url: "https://contoh.example/b", snippet: "kedua" },
	]);
	assert.deepEqual(reply.answers, ["jawaban langsung", "kedua"]);
	assert.deepEqual(parseSearxngReply({ results: [] }), { hits: [], answers: [] });
	assert.throws(() => parseSearxngReply({}), isProblem("parse"));
	assert.throws(() => parseSearxngReply(null), isProblem("parse"));
});

test("jawaban langsung berbentuk objek ikut terbaca, dan alamat hasil tidak ditulis ulang", () => {
	const reply = parseSearxngReply({
		results: [
			{ url: "https://contoh.example/w/index.php?Halaman", title: "a" },
			{ url: "https://contoh.example/cari?q=a%20b&x=~c", title: "b" },
			{ url: "https://nama:sandi@contoh.example/", title: "c" },
		],
		answers: [{ answer: " 42 ", url: "https://contoh.example/", template: "answer/legacy.html" }, "teks lama", { translations: [] }, null],
	});
	assert.deepEqual(reply.hits.map((h) => h.url), ["https://contoh.example/w/index.php?Halaman", "https://contoh.example/cari?q=a%20b&x=~c"]);
	assert.deepEqual(reply.answers, ["42", "teks lama"]);
});

test("searchSearxng menolak alamat/query tidak sah dan menerjemahkan kegagalan layanan", async () => {
	let calls = 0;
	const unused = (async () => {
		calls++;
		return new Response("{}", { headers: { "content-type": "application/json" } });
	}) as typeof fetch;
	await assert.rejects(searchSearxng("ftp://127.0.0.1:8888", "q", { fetch: unused }), isProblem("config"));
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "  ", { fetch: unused }), isProblem("config"));
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", `pakai ghp_${"a1B2".repeat(9)}`, { fetch: unused }), isProblem("config"));
	assert.equal(calls, 0);

	const answer = (body: string, status = 200, type = "application/json") =>
		(async () => new Response(body, { status, headers: { "content-type": type } })) as typeof fetch;
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: answer("{}", 503) }), isProblem("status"));
	// Bawaan SearXNG hanya HTML; format JSON yang belum dinyalakan dijawab 403.
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: answer("", 403) }), /search\.formats/);
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: answer("<html>", 200, "text/html") }), isProblem("type"));
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: answer("{rusak") }), isProblem("parse"));
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: answer(JSON.stringify({ results: [{ title: "x", url: "https://a.example", content: "x".repeat(MAX_SEARXNG_BYTES + 10) }] })) }), isProblem("size"));
	await assert.rejects(
		searchSearxng("http://127.0.0.1:8888", "q", {
			fetch: (async () => {
				throw new TypeError("fetch failed");
			}) as typeof fetch,
		}),
		isProblem("network"),
	);

	const slow = ((_: unknown, init?: RequestInit) =>
		new Promise<Response>((_resolve, reject) => {
			const fail = () => reject(init?.signal?.reason ?? new Error("aborted"));
			const timer = setTimeout(fail, 10_000);
			const abort = () => {
				clearTimeout(timer);
				fail();
			};
			if (init?.signal?.aborted) abort();
			else init?.signal?.addEventListener("abort", abort, { once: true });
		})) as typeof fetch;
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: slow, timeoutMs: 15 }), isProblem("timeout"));
	const stop = new AbortController();
	stop.abort();
	await assert.rejects(searchSearxng("http://127.0.0.1:8888", "q", { fetch: slow, signal: stop.signal }), isProblem("aborted"));
});
