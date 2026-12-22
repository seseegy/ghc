/**
 * Membaca halaman web untuk agent. Yang dijaga: hanya https, tidak pernah ke jaringan internal, tidak pernah membawa
 * rahasia di alamatnya, dan ukurannya terbatas.
 *
 * Nama situs diterjemahkan sekali, semua alamatnya diperiksa, lalu koneksi dibuka ke alamat yang sudah diperiksa itu.
 * Tanpa itu, situs bisa menjawab alamat publik saat diperiksa dan alamat internal saat dihubungi.
 */

import { lookup as dnsLookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { findSecrets } from "./secrets.ts";
import { plainText } from "./untrusted.ts";

export const MAX_PAGE_BYTES = 5 * 1024 * 1024;
export const MAX_PAGE_CHARS = 20_000;
const MAX_REDIRECTS = 5;

export type WebProblem = "invalid" | "scheme" | "credentials" | "port" | "private" | "secret" | "long" | "dns" | "network" | "timeout" | "size" | "type" | "status" | "redirects" | "aborted";

export class WebError extends Error {
	override name = "WebError";
	readonly problem: WebProblem;
	constructor(problem: WebProblem, message: string) {
		super(message);
		this.problem = problem;
	}
}

// --- alamat ----------------------------------------------------------------------------------------------------------

const blocked = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
	["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Untuk IPv6 hanya ruang unicast global yang dibuka (lihat [isPrivateAddress]); ini pengecualian di dalamnya.
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) blocked.addSubnet(net, bits, "ipv6");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

/** Bukan alamat internet publik. Yang tidak dikenali dianggap internal. */
export function isPrivateAddress(ip: string): boolean {
	const plain = ip.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
	const kind = isIP(plain);
	if (kind === 4) return blocked.check(plain, "ipv4");
	if (kind !== 6) return true;
	return !global6.check(plain, "ipv6") || blocked.check(plain, "ipv6");
}

const LOCAL_NAME = /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|onion|test|invalid|example|home\.arpa)$/i;

/**
 * Memeriksa alamat sebelum apa pun dihubungi, termasuk DNS: menanyakan nama yang berisi rahasia saja sudah membocorkannya.
 * [known] adalah rahasia yang dikenal, misalnya kunci GripHub.
 */
export function checkUrl(raw: string, known: string[] = []): URL {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		throw new WebError("invalid", "not a valid address");
	}
	if (url.protocol !== "https:") throw new WebError("scheme", "only https addresses can be read");
	if (url.username || url.password) throw new WebError("credentials", "addresses with a user name or password are refused");
	if (url.port) throw new WebError("port", "addresses with a port number are refused");
	// `new URL` sudah menormalkan ejaan lain untuk IP, seperti 0x7f.1 dan 2130706433.
	const host = url.hostname.replace(/\.$/, "");
	if (isIP(host.replace(/^\[|\]$/g, "")) ? isPrivateAddress(host) : !host.includes(".") || LOCAL_NAME.test(host)) throw new WebError("private", "internal network addresses are refused");
	if (url.href.length > 2_000) throw new WebError("long", "the address is too long");
	let readable = url.href;
	for (let i = 0; i < 3; i++) {
		if (findSecrets(readable).length || known.some((k) => k.length >= 8 && readable.includes(k))) throw new WebError("secret", "the address seems to contain a key, token or password");
		try {
			const next = decodeURIComponent(readable.replace(/\+/g, " "));
			if (next === readable) break;
			readable = next;
		} catch {
			break;
		}
	}
	url.hash = "";
	return url;
}

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
export const siteOf = (url: string | URL): string => bare(new URL(url).hostname);
/** Situs yang sama, dengan atau tanpa `www`. Subdomain lain bisa milik orang lain, jadi dihitung berbeda. */
const sameSite = (a: URL, b: URL) => bare(a.hostname) === bare(b.hostname);

/** Alamat https yang tertulis di dalam teks, dinormalkan ke situsnya. */
export function sitesIn(text: string): string[] {
	const out = new Set<string>();
	for (const m of text.matchAll(/https?:\/\/[^\s<>"'`)\]}]+/gi)) {
		try {
			out.add(siteOf(m[0].replace(/[.,;:!?]+$/, "")));
		} catch {}
	}
	return [...out];
}

// --- mengambil -------------------------------------------------------------------------------------------------------

export interface WebNet {
	resolve: (host: string) => Promise<{ address: string; family: number }[]>;
	request: typeof httpsRequest;
}

const NET: WebNet = { resolve: (host) => dnsLookup(host, { all: true, verbatim: true }), request: httpsRequest };

export type Fetched = { kind: "page"; url: string; type: string; body: string } | { kind: "moved"; url: string; to: string };

export interface FetchOptions {
	signal?: AbortSignal | undefined;
	known?: string[];
	timeoutMs?: number;
	maxBytes?: number;
	net?: WebNet;
}

/** Pengalihan ke situs lain tidak diikuti: pemanggil harus memintanya lagi, dan izinnya diperiksa lagi. */
export async function fetchPage(raw: string, o: FetchOptions = {}): Promise<Fetched> {
	const net = o.net ?? NET;
	const signal = AbortSignal.any([AbortSignal.timeout(o.timeoutMs ?? 30_000), ...(o.signal ? [o.signal] : [])]);
	let url = checkUrl(raw, o.known);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const res = await open(url, net, signal, o.signal);
		const status = res.statusCode ?? 0;
		if (status >= 300 && status < 400 && res.headers.location) {
			res.destroy();
			let to: URL;
			try {
				to = checkUrl(new URL(res.headers.location, url).href, o.known);
			} catch (e) {
				throw e instanceof WebError ? new WebError(e.problem, `the page redirects to a refused address: ${e.message}`) : new WebError("invalid", "the page redirects to an invalid address");
			}
			if (!sameSite(url, to)) return { kind: "moved", url: url.href, to: to.href };
			url = to;
			continue;
		}
		const type = (res.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
		if (status < 200 || status >= 300) {
			res.destroy();
			throw new WebError("status", `the site answered with status ${status}`);
		}
		if (type && !/^text\/|^application\/(?:[\w.+-]*\+)?(?:json|xml|javascript|yaml|x-yaml|toml|x-sh|x-ndjson)$/.test(type)) {
			res.destroy();
			throw new WebError("type", `this is not a text page (${type})`);
		}
		const body = await read(res, o.maxBytes ?? MAX_PAGE_BYTES, signal, o.signal);
		if (body.subarray(0, 4_096).includes(0)) throw new WebError("type", "this is not a text page");
		const charset = /charset=["']?([\w-]+)/i.exec(res.headers["content-type"] ?? "")?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(body.subarray(0, 2_048).toString("latin1"))?.[1] ?? "utf-8";
		let text: string;
		try {
			text = new TextDecoder(charset).decode(body);
		} catch {
			text = body.toString("utf8");
		}
		return { kind: "page", url: url.href, type, body: text };
	}
	throw new WebError("redirects", "too many redirects");
}

async function open(url: URL, net: WebNet, signal: AbortSignal, user: AbortSignal | undefined): Promise<IncomingMessage> {
	const host = url.hostname.replace(/^\[|\]$/g, "");
	let addresses: { address: string; family: number }[];
	if (isIP(host)) addresses = [{ address: host, family: isIP(host) }];
	else {
		try {
			addresses = await net.resolve(host);
		} catch {
			throw new WebError("dns", "the site name could not be found");
		}
	}
	if (!addresses.length) throw new WebError("dns", "the site name could not be found");
	// Satu alamat internal saja sudah cukup untuk menolak semuanya.
	if (addresses.some((a) => isPrivateAddress(a.address))) throw new WebError("private", "the site name points to an internal network address");
	return new Promise((done, fail) => {
		const failed = (e: Error) => fail(e instanceof WebError ? e : user?.aborted ? new WebError("aborted", "stopped") : signal.aborted ? new WebError("timeout", "the site did not answer in time") : new WebError("network", `the site could not be reached (${(e as NodeJS.ErrnoException).code ?? e.message})`));
		if (signal.aborted) return failed(new Error("aborted"));
		const req = net.request(
			url,
			{
				method: "GET",
				agent: false,
				signal,
				headers: { "user-agent": "Mozilla/5.0 (compatible; griphub-code)", accept: "text/html,application/xhtml+xml,text/markdown,text/plain,application/json;q=0.9,*/*;q=0.5", "accept-language": "id,en;q=0.8", "accept-encoding": "gzip, deflate, br" },
				// Tidak ada penerjemahan nama kedua: soket hanya boleh memakai alamat yang sudah diperiksa.
				lookup: ((_h: string, opts: any, cb: any) => (typeof opts === "object" && opts?.all ? cb(null, addresses) : cb(null, addresses[0]!.address, addresses[0]!.family))) as any,
			},
			done,
		);
		req.on("error", failed);
		req.end();
	});
}

async function read(res: IncomingMessage, max: number, signal: AbortSignal, user: AbortSignal | undefined): Promise<Buffer> {
	const how = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
	const unpack = how === "gzip" || how === "x-gzip" ? createGunzip() : how === "br" ? createBrotliDecompress() : how === "deflate" ? createInflate() : null;
	const stream: Readable = unpack ? res.pipe(unpack) : res;
	res.on("error", (e) => unpack?.destroy(e));
	const chunks: Buffer[] = [];
	let size = 0;
	try {
		// Yang dihitung ukuran sesudah dibuka, supaya berkas mampat kecil tidak bisa menjadi raksasa di memori.
		for await (const c of stream) {
			size += c.length;
			if (size > max) throw new WebError("size", `the page is larger than ${Math.round(max / 1024 / 1024)} MB`);
			chunks.push(c as Buffer);
		}
	} catch (e) {
		if (e instanceof WebError) throw e;
		throw user?.aborted ? new WebError("aborted", "stopped") : signal.aborted ? new WebError("timeout", "the site did not answer in time") : new WebError("network", "the connection was cut");
	} finally {
		res.destroy();
		unpack?.destroy();
	}
	return Buffer.concat(chunks);
}

// --- HTML menjadi teks ------------------------------------------------------------------------------------------------

const DROP = new Set(["script", "style", "noscript", "template", "svg", "iframe", "object", "canvas", "math", "select", "nav", "footer", "form"]);
const BLOCK = new Set(["p", "div", "section", "article", "main", "header", "aside", "ul", "ol", "dl", "dt", "dd", "table", "tr", "blockquote", "figure", "figcaption", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "details", "summary", "title"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", trade: "™", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×", rarr: "→", larr: "←", deg: "°", euro: "€", pound: "£", yen: "¥", shy: "", zwnj: "", zwj: "" };

const entities = (s: string) =>
	s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (all, d, h, n) => {
		if (n) return NAMED[n.toLowerCase()] ?? all;
		const c = d ? Number(d) : Number.parseInt(h, 16);
		return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : "";
	});

/** Satu kali jalan dari awal ke akhir, tanpa pola yang bisa macet oleh halaman yang sengaja dirusak. */
export function htmlToText(html: string, base: string): { title: string; text: string } {
	const lower = html.toLowerCase();
	const out: string[] = [];
	let title = "";
	let pre = 0;
	let href: { url: string; at: number } | null = null;
	/** Penutup yang tidak ada lagi sampai akhir halaman, supaya tidak dicari ulang di setiap tag pembuka. */
	const absent = new Set<string>();
	const push = (s: string) => {
		if (s) out.push(s);
	};
	for (let i = 0; i < html.length; ) {
		const open = html.indexOf("<", i);
		const text = html.slice(i, open < 0 ? undefined : open);
		if (text) push(pre ? entities(text) : entities(text).replace(/\s+/g, " "));
		if (open < 0) break;
		if (html.startsWith("<!--", open)) {
			const end = html.indexOf("-->", open + 4);
			i = end < 0 ? html.length : end + 3;
			continue;
		}
		const name = /^<\/?([a-z][a-z0-9-]*)/i.exec(html.slice(open, open + 40))?.[1]?.toLowerCase();
		if (!name) {
			// `<` biasa di dalam teks, atau `<!doctype …>`.
			if (html[open + 1] === "!" || html[open + 1] === "?") {
				const end = html.indexOf(">", open);
				i = end < 0 ? html.length : end + 1;
			} else {
				push("<");
				i = open + 1;
			}
			continue;
		}
		const closing = html[open + 1] === "/";
		const end = tagEnd(html, open);
		const tag = html.slice(open, Math.min(end, open + 4_000));
		i = end;
		if (DROP.has(name) && !closing) {
			if (!tag.endsWith("/>")) {
				const close = absent.has(name) ? -1 : lower.indexOf(`</${name}`, end);
				if (close < 0) absent.add(name);
				i = close < 0 ? (name === "nav" || name === "footer" || name === "form" ? end : html.length) : tagEnd(html, close);
			}
			push("\n");
			continue;
		}
		if (name === "title" && !closing && !title) {
			const close = absent.has(name) ? -1 : lower.indexOf("</title", end);
			if (close < 0) absent.add(name);
			title = entities(html.slice(end, close < 0 ? end + 300 : close)).replace(/\s+/g, " ").trim().slice(0, 300);
			i = close < 0 ? end : tagEnd(html, close);
			continue;
		}
		if (name === "pre") {
			pre = Math.max(0, pre + (closing ? -1 : 1));
			push("\n```\n");
		} else if (name === "code" && !pre) push("`");
		else if (name === "a") {
			if (!closing) {
				const raw = attribute(tag, "href");
				let url = "";
				try {
					const u = new URL(entities(raw), base);
					if (u.protocol === "https:" && !raw.startsWith("#")) url = u.href;
				} catch {}
				href = url ? { url, at: out.length } : null;
			} else if (href) {
				const label = out.splice(href.at).join("").replace(/\s+/g, " ").trim();
				if (label) push(` [${label}](${href.url}) `);
				href = null;
			}
		} else if (/^h[1-6]$/.test(name)) push(closing ? "\n" : `\n\n${"#".repeat(Number(name[1]))} `);
		else if (name === "li") push(closing ? "" : "\n- ");
		else if (name === "td" || name === "th") push(closing ? " | " : "");
		else if (name === "img" && !closing) {
			const alt = entities(attribute(tag, "alt")).trim();
			push(alt ? ` [gambar: ${alt.slice(0, 200)}] ` : "");
		} else if (BLOCK.has(name)) push(name === "br" ? "\n" : "\n\n");
	}
	const text = plainText(out.join("")).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/(\S) {2,}/g, "$1 ").trim();
	return { title: plainText(title), text };
}

/** Akhir tanda, melewati `>` di dalam tanda kutip. */
function tagEnd(html: string, at: number): number {
	let quote = "";
	for (let i = at + 1; i < html.length; i++) {
		const c = html[i]!;
		if (quote) {
			if (c === quote) quote = "";
		} else if (c === '"' || c === "'") quote = html[i - 1] === "=" ? c : "";
		else if (c === ">") return i + 1;
	}
	return html.length;
}

const attribute = (tag: string, name: string) => {
	const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
	return m?.[1] ?? m?.[2] ?? m?.[3] ?? "";
};

/** Halaman sebagai teks yang bisa dibaca model. */
export function pageText(p: Extract<Fetched, { kind: "page" }>): { title: string; text: string } {
	if (/html/.test(p.type) || (!p.type && /<html|<!doctype html/i.test(p.body.slice(0, 1_000)))) return htmlToText(p.body, p.url);
	return { title: "", text: plainText(p.body).trim() };
}
