/** `web_search` dan `web_fetch`: mencari lewat SearXNG bila dikonfigurasi (atau model dengan pencarian bawaan), dan membaca satu halaman. */

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { type CatalogEntry, checkUrl, fetchPage, findSecrets, MAX_PAGE_CHARS, pageText, plainText, searchSearxng, type SearxngReply, siteOf, sitesIn, untrusted, type Usage, WebError, type WebProblem } from "@griphub-code/core";
import { lenient } from "./tools.ts";

type Tool = ToolDefinition<any, any, any>;

export const MAX_SEARCHES = 100;

export interface Source {
	title: string;
	url: string;
}

export interface SearxngConfig {
	/** Alamat dasar SearXNG yang dipilih pengguna. */
	url: string;
	/** Bahasa hasil, misalnya `id-ID`. */
	language?: string | undefined;
}

export interface WebHost {
	/** Satu permintaan pencarian lewat gerbang. Melempar kalimat untuk model bila gagal. */
	search: (body: (model: string) => { path: string; body: Record<string, unknown> }, usage: (reply: any) => Usage | null, signal: AbortSignal | undefined) => Promise<any>;
	/** Bila mengembalikan alamat, `web_search` memakai SearXNG tanpa memanggil model. */
	searxng?: (() => SearxngConfig | null) | undefined;
	/** Rahasia yang tidak boleh ada di alamat atau kata pencarian. */
	known: () => string[];
}

const PROMPT = (query: string) => `Search the web for the query below and report what the pages say. Answer in at most 250 words, in the language of the query. Give concrete facts, versions and dates, and say so when sources disagree or nothing relevant was found. Do not answer from memory.\n\nQuery: ${query}`;

/** Jawaban `/v1/responses`: teksnya, sumbernya, dan bukti bahwa pencariannya benar-benar terjadi. */
export function readSearch(reply: any): { text: string; sources: Source[]; searched: boolean } {
	const output: any[] = Array.isArray(reply?.output) ? reply.output : [];
	const sources = new Map<string, Source>();
	const texts: string[] = [];
	const add = (url: unknown, title: unknown) => {
		if (typeof url !== "string") return;
		try {
			const u = new URL(url);
			if (u.protocol !== "https:" && u.protocol !== "http:") return;
			if (u.searchParams.has("utm_source")) u.searchParams.delete("utm_source");
			const key = u.href;
			if (!sources.has(key)) sources.set(key, { url: key, title: plainText(String(title ?? "")).replace(/\s+/g, " ").trim().slice(0, 150) || u.hostname });
		} catch {}
	};
	for (const item of output) {
		if (item?.type === "message") for (const c of item.content ?? []) {
			if (c?.type !== "output_text") continue;
			texts.push(String(c.text ?? ""));
			for (const a of c.annotations ?? []) if (a?.type === "url_citation") add(a.url, a.title);
		}
		if (item?.type === "web_search_call") for (const s of item.action?.sources ?? []) add(s?.url, s?.title);
	}
	return { text: plainText(texts.join("\n")).trim(), sources: [...sources.values()].slice(0, 12), searched: output.some((i) => i?.type === "web_search_call") };
}

const usageOf = (reply: any): Usage | null => {
	const u = reply?.usage;
	if (typeof u?.input_tokens !== "number") return null;
	const cacheRead = u.input_tokens_details?.cached_tokens ?? 0;
	return { input: u.input_tokens - cacheRead, output: u.output_tokens ?? 0, cacheRead, cacheWrite: 0 };
};

/** Model yang bisa mencari, termurah lebih dulu. */
export const searchers = (models: CatalogEntry[], blocked: string[], price: (id: string) => number | null): CatalogEntry[] =>
	models
		.filter((m) => m.search && m.endpoint === "responses" && !m.down && m.health.state !== "down" && !blocked.includes(m.id) && price(m.id) !== null)
		.sort((a, b) => price(a.id)! - price(b.id)!);

const str = (description: string) => ({ type: "string", description });
const text = (t: string) => [{ type: "text" as const, text: t }];

/** Hasil SearXNG untuk model: daftar bernomor berisi judul, alamat, dan cuplikan. */
function searxngText(reply: { hits: { title: string; url: string; snippet: string }[]; answers: string[] }): string {
	const lines: string[] = [];
	if (reply.answers.length) lines.push("Direct answers:", ...reply.answers.map((a) => `- ${a}`), "");
	if (reply.hits.length) {
		lines.push("Results:");
		reply.hits.forEach((h, i) => {
			lines.push(`${i + 1}. ${h.title}`, `   ${h.url}`, ...(h.snippet ? [`   ${h.snippet}`] : []));
		});
	}
	return lines.join("\n").trim();
}

/** Halaman yang sudah diambil di chat ini, supaya membaca lanjutannya tidak mengambil ulang. */
export class Web {
	private readonly h: WebHost;
	private readonly pages = new Map<string, { title: string; text: string; url: string }>();
	/** Situs yang muncul di hasil pencarian atau diizinkan di chat ini. */
	readonly sites = new Set<string>();
	/** Pencarian di giliran ini. */
	searches = 0;

	constructor(h: WebHost) {
		this.h = h;
	}

	reset(): void {
		this.pages.clear();
		this.sites.clear();
		this.searches = 0;
	}

	/** Alasan menolak sebelum apa pun dihubungi; null bila boleh. */
	refuse(tool: string, input: Record<string, unknown>): string | null {
		if (tool === "web_search") {
			const q = String(input.query ?? "");
			if (findSecrets(q).length || this.h.known().some((k) => q.includes(k))) return "Refused: the query seems to contain a key, token or password. Search without it.";
			return ++this.searches > MAX_SEARCHES ? `The limit of ${MAX_SEARCHES} web searches for this request is reached. Work with what you have.` : null;
		}
		try {
			checkUrl(String(input.url ?? ""), this.h.known());
			return null;
		} catch (e) {
			return `Refused: ${(e as Error).message}.`;
		}
	}

	/** Situs yang belum pernah disebut pengguna atau hasil pencarian. */
	unknownSite(url: string, userTexts: string[]): string | null {
		const site = siteOf(url);
		return this.sites.has(site) || userTexts.some((t) => sitesIn(t).includes(site) || t.toLowerCase().split(/[\s/,;:()<>"'`]+/).includes(site)) ? null : site;
	}

	tools(): Tool[] {
		const searchParams: any = { type: "object", properties: { query: str("What to look for, in plain words. Never put secrets or private code in it") }, required: ["query"], additionalProperties: false };
		const fetchParams: any = { type: "object", properties: { url: str("The https address"), from: { type: "number", description: "Continue a long page from this character" } }, required: ["url"], additionalProperties: false };
		const local = this.h.searxng?.() ?? null;
		return [
			{
				name: "web_search",
				label: "web_search",
				description: local
					? "Search the web through SearXNG and get titles, addresses and snippets with sources. Use it for facts that may have changed: current versions, documentation, error messages. Call web_fetch to read a page you need to verify, and name the sources in your answer."
					: "Search the web and get a short summary with sources. Use it for facts that may have changed: current versions, documentation, error messages. Each search is one separate paid request, so ask one precise question instead of several vague ones.",
				annotations: { readOnlyHint: true },
				parameters: searchParams,
				prepareArguments: (a: unknown) => lenient(a, searchParams),
				execute: async (_id, p: any, signal) => {
					const query = plainText(String(p.query)).trim().slice(0, 500);
					const searxng = this.h.searxng?.() ?? null;
					if (searxng) {
						let reply: SearxngReply;
						try {
							reply = await searchSearxng(searxng.url, query, { signal, ...(searxng.language && { language: searxng.language }) });
						} catch (e) {
							return { content: text(`Web search failed: ${(e as Error).message}. Do not retry it now; continue without it and tell the user what you could not check.`), details: { sources: [], problem: "search" }, isError: true };
						}
						if (!reply.hits.length && !reply.answers.length) return { content: text("No web results were found for this query. Do not present anything as found on the web."), details: { sources: [], problem: "search" }, isError: true };
						for (const h of reply.hits) this.sites.add(siteOf(h.url));
						const sources = reply.hits.map(({ title, url }) => ({ title, url }));
						return { content: text(untrusted("web-search", searxngText(reply))), details: { sources } };
					}
					let reply: any;
					try {
						reply = await this.h.search((model) => ({ path: "/v1/responses", body: { model, input: [{ role: "user", content: [{ type: "input_text", text: PROMPT(query) }] }], tools: [{ type: "web_search" }], tool_choice: "auto", reasoning: { effort: "low" }, max_output_tokens: 3_000, stream: false, store: false } }), usageOf, signal);
					} catch (e) {
						return { content: text(`Web search failed: ${(e as Error).message}. Do not retry it now; continue without it and tell the user what you could not check.`), details: { sources: [], problem: "search" }, isError: true };
					}
					const r = readSearch(reply);
					// Tanpa bukti pencarian, jawabannya hanya ingatan model, dan itu bukan hasil web.
					if (!r.searched || !r.text) return { content: text("The model answered without searching the web, so there is no result. Do not present anything as found on the web."), details: { sources: [], problem: "search" }, isError: true };
					for (const s of r.sources) this.sites.add(siteOf(s.url));
					const list = r.sources.map((s, i) => `${i + 1}. ${s.title}: ${s.url}`).join("\n");
					return { content: text(untrusted("web-search", `${r.text}${list ? `\n\nSources:\n${list}` : "\n\nNo sources were given; treat this with care."}`)), details: { sources: r.sources } };
				},
			} as Tool,
			{
				name: "web_fetch",
				label: "web_fetch",
				description: `Read one https page as text. Long pages come in parts of ${MAX_PAGE_CHARS} characters. The user may be asked before a site that neither they nor a search mentioned is opened.`,
				annotations: { readOnlyHint: true },
				parameters: fetchParams,
				prepareArguments: (a: unknown) => lenient(a, fetchParams),
				execute: async (_id, p: any, signal) => {
					const fail = (message: string, problem: WebProblem) => ({ content: text(`The page could not be read: ${message}.`), details: { problem }, isError: true });
					try {
						const url = checkUrl(String(p.url), this.h.known()).href;
						let page = this.pages.get(url);
						if (!page) {
							const got = await fetchPage(url, { signal, known: this.h.known() });
							if (got.kind === "moved") return { content: text(`This page moved to another site: ${got.to}\nCall web_fetch with that address if you still need it.`), details: { moved: got.to } };
							page = { ...pageText(got), url: got.url };
							this.pages.set(url, page);
							if (this.pages.size > 10) this.pages.delete(this.pages.keys().next().value!);
						}
						const from = Math.max(0, Math.min(page.text.length, Math.floor(Number(p.from) || 0)));
						const part = page.text.slice(from, from + MAX_PAGE_CHARS);
						const rest = page.text.length - from - part.length;
						const body = `${page.title ? `Title: ${page.title}\n` : ""}Address: ${page.url}\n\n${part || "(the page has no readable text; it may need JavaScript)"}`;
						return { content: text(untrusted(siteOf(page.url), body) + (rest > 0 ? `\n[${rest} more characters; call web_fetch again with from=${from + part.length}]` : "")), details: { chars: part.length, total: page.text.length, title: page.title } };
					} catch (e) {
						if (e instanceof WebError) return fail(e.message, e.problem);
						throw e;
					}
				},
			} as Tool,
		];
	}
}
