/** Pencarian lewat SearXNG dari ujung ke ujung: tanpa request model untuk mencari, tetap dibingkai dan dibatasi. */

import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import { conversation } from "./fixtures/scenario.ts";
import { call } from "./fixtures/tui.ts";

after(selesai);

const KEY = `ghp_${"a1B2".repeat(9)}`;

describe("web_search lewat SearXNG", { concurrency: 1 }, () => {
	test("memakai SearXNG, hasilnya dibingkai dan duplikat dibuang, tanpa request model pencarian", async () => {
		router.opts.searxng = () => ({
			body: {
				results: [
					{ title: "Catatan rilis", url: "https://docs.example.com/rilis?utm_source=mesin", content: "Versi 5 keluar." },
					{ title: "Duplikat", url: "https://docs.example.com/rilis", content: "abaikan" },
				],
				answers: [],
			},
		});
		router.searches.length = 0;
		replies((c) => {
			const { user, results } = conversation(c.body);
			if (results.length) return { text: "Versi 5." };
			if (/versi terbaru/.test(user)) return { tool: call("web_search", { query: "versi terbaru foo" }) };
			return { text: "Halo." };
		});
		const before = router.calls.length;
		const b = await mesin({}, { settings: { language: "id", searxngUrl: router.origin } });
		try {
			await b.engine.send("apa versi terbaru foo?");
			const calls = router.calls.slice(before);
			assert.equal(calls.length, 2, "hanya panggilan chat utama, tanpa panggilan model pencarian");
			assert.ok(!calls.some((c) => c.body.tools?.some((t: any) => t.type === "web_search")));
			assert.equal(router.searches.length, 1);
			const asked = router.searches[0]!;
			assert.equal(asked.searchParams.get("q"), "versi terbaru foo");
			assert.equal(asked.searchParams.get("format"), "json");
			assert.equal(asked.searchParams.get("language"), "id-ID");
			const result = conversation(calls[1]!.body).results[0]!;
			assert.match(result, /<outside-content source="web-search">[\s\S]*Results:\n1\. Catatan rilis\n   https:\/\/docs\.example\.com\/rilis\n   Versi 5 keluar\./);
			assert.ok(!result.includes("Duplikat"));
			assert.equal(b.engine.web.sites.has("docs.example.com"), true);
			const toolEnd = b.events.find((e) => e.type === "session" && e.event.type === "tool_execution_end") as any;
			assert.equal(toolEnd.event.result.details.sources.length, 1);
			assert.equal(toolEnd.event.result.details.sources[0].title, "Catatan rilis");
		} finally {
			await b.close();
			router.opts.searxng = undefined;
		}
	});

	test("GRIPHUB_SEARXNG_URL mengalahkan setelan kosong, dan query berahasia tidak pernah dikirim", async () => {
		const prev = process.env.GRIPHUB_SEARXNG_URL;
		process.env.GRIPHUB_SEARXNG_URL = router.origin;
		router.opts.searxng = () => ({ body: { results: [{ title: "Node", url: "https://nodejs.org/en", content: "Node 26." }] } });
		router.searches.length = 0;
		replies((c) => {
			const { user, results } = conversation(c.body);
			if (results.length) return { text: "Selesai." };
			return { tool: call("web_search", { query: /rahasia/.test(user) ? `token ${KEY}` : "node" }) };
		});
		const b = await mesin();
		try {
			await b.engine.send("cari rahasia");
			assert.equal(router.searches.length, 0, "query berahasia ditolak sebelum menghubungi SearXNG");
			assert.match(conversation(router.calls.at(-1)!.body).results[0]!, /contain a key|Refused/);
			await b.engine.send("cari node");
			assert.equal(router.searches.length, 1);
			assert.equal(router.searches[0]!.searchParams.get("q"), "node");
		} finally {
			await b.close();
			router.opts.searxng = undefined;
			if (prev === undefined) delete process.env.GRIPHUB_SEARXNG_URL;
			else process.env.GRIPHUB_SEARXNG_URL = prev;
		}
	});

	test("kegagalan SearXNG menjadi galat tool yang jelas, bukan jawaban dari ingatan", async () => {
		router.opts.searxng = () => ({ status: 503, body: {} });
		router.searches.length = 0;
		replies((c) => {
			const { results } = conversation(c.body);
			if (results.length) return { text: "Tidak bisa dicek." };
			return { tool: call("web_search", { query: "x" }) };
		});
		const b = await mesin({}, { settings: { searxngUrl: router.origin } });
		try {
			await b.engine.send("cari x");
			const result = conversation(router.calls.at(-1)!.body).results[0]!;
			assert.match(result, /Web search failed: the SearXNG service answered with status 503\./);
			assert.ok(!result.includes("outside-content"));
			assert.equal(b.engine.session.getLastAssistantText(), "Tidak bisa dicek.");
		} finally {
			await b.close();
			router.opts.searxng = undefined;
		}
	});
});
