/**
 * Klien SearXNG untuk `web_search`. Alamatnya dipilih pengguna sendiri (setelan `searxngUrl` atau
 * `GRIPHUB_SEARXNG_URL`), bukan dari model atau berkas proyek. Karena itu alamat lokal dan `http://` boleh dipakai;
 * berbeda dari `web_fetch` yang hanya membuka halaman publik lewat HTTPS.
 */

import { findSecrets } from "./secrets.ts";
import { plainText } from "./untrusted.ts";

export const SEARXNG_URL_ENV = "GRIPHUB_SEARXNG_URL";
export const MAX_SEARXNG_BYTES = 2 * 1024 * 1024;
export const MAX_SEARXNG_RESULTS = 8;
const MAX_TITLE = 150;
const MAX_SNIPPET = 400;
const MAX_ANSWER = 500;
const MAX_ANSWERS = 5;
const USER_AGENT = "Mozilla/5.0 (compatible; griphub-code)";

export type SearxngProblem = "config" | "network" | "timeout" | "aborted" | "status" | "type" | "size" | "parse";

export class SearxngError extends Error {
	override name = "SearxngError";
	readonly problem: SearxngProblem;
	constructor(problem: SearxngProblem, message: string) {
		super(message);
		this.problem = problem;
	}
}

export interface SearchHit {
	title: string;
	url: string;
	snippet: string;
}

export interface SearxngReply {
	hits: SearchHit[];
	answers: string[];
}

export interface SearxngOptions {
	signal?: AbortSignal | undefined;
	/** Bahasa hasil, misalnya `id-ID` atau `en-US`; kosong berarti mengikuti bawaan SearXNG. */
	language?: string | undefined;
	timeoutMs?: number;
	maxResults?: number;
	/** Untuk tes. Bawaannya `fetch` global. */
	fetch?: typeof fetch | undefined;
}

/**
 * Alamat dasar SearXNG yang rapi dan boleh dipakai, atau undefined bila tidak valid. Hanya http/https, tanpa nama
 * pengguna, kata sandi, query, atau fragmen. Path dipertahankan (misalnya `http://host/searxng`).
 */
export function normalizeSearxngUrl(raw: string): string | undefined {
	const text = raw.trim();
	if (!text || text.length > 2_000 || /[\x00-\x20\x7f]/.test(text)) return undefined;
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (!url.hostname || url.username || url.password || url.search || url.hash) return undefined;
	url.pathname = url.pathname.replace(/\/+$/, "") + "/";
	return url.href;
}

function searchUrl(base: string, query: string, language?: string): URL {
	const clean = normalizeSearxngUrl(base);
	if (!clean) throw new SearxngError("config", "the SearXNG address is not valid");
	const url = new URL("search", clean);
	url.searchParams.set("q", query);
	url.searchParams.set("format", "json");
	if (language) url.searchParams.set("language", language);
	return url;
}

async function readLimited(res: Response, maxBytes: number, signal?: AbortSignal, timeout?: AbortSignal): Promise<string> {
	if (!res.body) return "";
	const reader = res.body.getReader();
	const chunks: Buffer[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			size += value.byteLength;
			if (size > maxBytes) {
				await reader.cancel().catch(() => {});
				throw new SearxngError("size", `the SearXNG answer is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
			}
			chunks.push(Buffer.from(value));
		}
	} catch (e) {
		if (e instanceof SearxngError) throw e;
		if (signal?.aborted) throw new SearxngError("aborted", "stopped");
		if (timeout?.aborted) throw new SearxngError("timeout", "the SearXNG service did not answer in time");
		throw new SearxngError("network", "the SearXNG service cut the connection");
	} finally {
		try {
			reader.releaseLock();
		} catch {}
	}
	return Buffer.concat(chunks).toString("utf8");
}

/** Membaca jawaban JSON SearXNG menjadi hasil yang aman ditampilkan ke model. */
export function parseSearxngReply(data: unknown, maxResults = MAX_SEARXNG_RESULTS): SearxngReply {
	const obj = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
	if (!obj || !Array.isArray(obj.results)) throw new SearxngError("parse", "the SearXNG answer could not be read");
	const limit = Math.max(0, Math.min(MAX_SEARXNG_RESULTS, Number.isFinite(maxResults) ? Math.floor(maxResults) : 0));
	const hits: SearchHit[] = [];
	const seen = new Set<string>();
	for (const item of obj.results) {
		if (hits.length >= limit) break;
		if (!item || typeof item !== "object" || Array.isArray(item)) continue;
		const row = item as Record<string, unknown>;
		if (typeof row.url !== "string") continue;
		let url: URL;
		try {
			url = new URL(row.url.trim());
			if (url.protocol !== "http:" && url.protocol !== "https:") continue;
			if (url.username || url.password) continue;
			// Hanya bila ada: menghapusnya menulis ulang seluruh query (`?halaman` menjadi `?halaman=`).
			if (url.searchParams.has("utm_source")) url.searchParams.delete("utm_source");
			if (url.href.length > 2_000) continue;
		} catch {
			continue;
		}
		if (seen.has(url.href)) continue;
		seen.add(url.href);
		const rawTitle = typeof row.title === "string" ? row.title : "";
		const title = plainText(rawTitle).replace(/\s+/g, " ").trim().slice(0, MAX_TITLE) || url.hostname;
		const snippet = plainText(typeof row.content === "string" ? row.content : "").replace(/\s+/g, " ").trim().slice(0, MAX_SNIPPET);
		hits.push({ title, url: url.href, snippet });
	}
	const answers = Array.isArray(obj.answers)
		? obj.answers
				// Teks di SearXNG lama, objek `{ answer, url }` di yang sekarang.
				.map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>).answer : a))
				.flatMap((a) => (typeof a === "string" ? [plainText(a).replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER)] : []))
				.filter(Boolean)
				.slice(0, MAX_ANSWERS)
		: [];
	return { hits, answers };
}

/**
 * Mencari lewat SearXNG (`GET /search?format=json`). Melempar [SearxngError] bila alamat tidak valid, layanan gagal,
 * jawabannya bukan JSON, atau query tampak memuat rahasia. Tidak pernah mengikuti pengalihan.
 */
export async function searchSearxng(base: string, query: string, o: SearxngOptions = {}): Promise<SearxngReply> {
	const q = plainText(query).trim().slice(0, 500);
	if (!q) throw new SearxngError("config", "the search query is empty");
	if (findSecrets(q).length) throw new SearxngError("config", "the query seems to contain a key, token or password");
	if (o.signal?.aborted) throw new SearxngError("aborted", "stopped");
	const url = searchUrl(base, q, o.language);
	const timeout = AbortSignal.timeout(o.timeoutMs ?? 15_000);
	const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
	const run = o.fetch ?? globalThis.fetch;
	let res: Response;
	try {
		res = await run(url.href, {
			method: "GET",
			redirect: "error",
			signal,
			headers: { accept: "application/json", "user-agent": USER_AGENT },
		});
	} catch {
		if (o.signal?.aborted) throw new SearxngError("aborted", "stopped");
		if (timeout.aborted) throw new SearxngError("timeout", "the SearXNG service did not answer in time");
		throw new SearxngError("network", "the SearXNG service could not be reached");
	}
	if (!res.ok) {
		await res.body?.cancel().catch(() => {});
		throw new SearxngError("status", res.status === 403 ? "the SearXNG service answered with status 403; its JSON format may be turned off (search.formats in its settings.yml)" : `the SearXNG service answered with status ${res.status}`);
	}
	const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
	if (type && !/json/.test(type)) {
		await res.body?.cancel().catch(() => {});
		throw new SearxngError("type", "the SearXNG service did not return JSON");
	}
	const raw = await readLimited(res, MAX_SEARXNG_BYTES, o.signal, timeout);
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch {
		throw new SearxngError("parse", "the SearXNG answer could not be read");
	}
	return parseSearxngReply(data, o.maxResults ?? MAX_SEARXNG_RESULTS);
}
