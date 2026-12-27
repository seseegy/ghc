/**
 * Permintaan ke API model. Bawaannya GripHub Router; alamat khusus lewat `GRIPHUB_BASE_URL` atau setelan `baseUrl`
 * (OpenAI-compatible, mis. OpenRouter, LiteLLM, vLLM, Ollama). Berkas proyek tidak pernah bisa mengubahnya.
 */

import { classifyError, classifyThrown, RouterFailure } from "./errors.ts";

export const ROUTER_ORIGIN = "https://griphubrouter.web.id";

export interface ClientOptions {
	/** Dipanggil setiap permintaan, supaya kunci tidak disalin ke mana-mana. */
	key: () => string | undefined;
	/** OpenAI-compatible API base URL, misalnya https://api.example.com/v1. */
	baseUrl?: () => string | undefined;
	fetch?: typeof fetch;
	now?: () => number;
	timeoutMs?: number;
}

export type BaseUrlProblem = "scheme" | "invalid" | "insecure" | "extras";

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** Sebab sebuah alamat endpoint ditolak, supaya pesannya bisa menyebut yang harus diperbaiki; null bila diterima. */
export function baseUrlProblem(raw: string): BaseUrlProblem | null {
	const text = raw.trim();
	if (!/^https?:\/\//i.test(text)) return "scheme";
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return "invalid";
	}
	if (url.username || url.password || url.search || url.hash) return "extras";
	return url.protocol === "http:" && !LOOPBACK.includes(url.hostname.toLowerCase()) ? "insecure" : null;
}

/** Validasi dan normalisasi endpoint khusus. HTTP hanya diizinkan untuk loopback lokal. */
export function normalizeBaseUrl(raw: string | undefined): string | undefined {
	if (!raw?.trim()) return undefined;
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		throw new Error("GRIPHUB_BASE_URL must be an absolute HTTP(S) URL");
	}
	const local = LOOPBACK.includes(url.hostname.toLowerCase());
	if (!(url.protocol === "https:" || (url.protocol === "http:" && local)) || url.username || url.password || url.search || url.hash) {
		throw new Error("GRIPHUB_BASE_URL must use HTTPS (HTTP is allowed only for localhost) and contain no credentials, query, or fragment");
	}
	let path = url.pathname.replace(/\/+$/, "");
	if (!/(?:^|\/)v1$/i.test(path)) path += "/v1";
	return `${url.origin}${path}`;
}

const MAX_BODY = 8 * 1024 * 1024;

/** Badan jawaban, paling banyak [cap] byte: jawaban yang tidak berujung tidak boleh menghabiskan memori. */
async function readCapped(res: Response, cap: number): Promise<string> {
	if (!res.body) return "";
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of res.body) {
		size += chunk.byteLength;
		if (size > cap) throw new Error(`response larger than ${cap} bytes`);
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

export class RouterClient {
	private readonly opts: ClientOptions;
	private readonly inflight = new Map<string, Promise<unknown>>();
	private holdUntil = 0;

	constructor(opts: ClientOptions) {
		this.opts = opts;
	}

	baseUrl(): string {
		return normalizeBaseUrl(this.opts.baseUrl?.()) ?? ROUTER_ORIGIN;
	}

	/** Alamat khusus sedang dipakai, bukan GripHub Router. */
	isCustom(): boolean {
		return normalizeBaseUrl(this.opts.baseUrl?.()) !== undefined;
	}

	private endpoint(path: string, auth = true): string {
		const suffix = path.startsWith("/") ? path : `/${path}`;
		const configured = normalizeBaseUrl(this.opts.baseUrl?.());
		// Peringkat publik tetap data GripHub; kunci khusus tidak boleh terkirim ke sana.
		if (configured && !auth) return `${ROUTER_ORIGIN}${suffix}`;
		if (configured) {
			// Alamat khusus sudah berakhiran /v1; path "/v1/models" tidak boleh menjadi "/v1/v1/models".
			const trimmed = /^\/v1(?=[/?]|$)/.test(suffix) ? suffix.slice(3) : suffix;
			return `${configured}${trimmed || "/"}`;
		}
		return `${ROUTER_ORIGIN}${suffix}`;
	}

	now(): number {
		return this.opts.now?.() ?? Date.now();
	}

	key(): string | undefined {
		return this.opts.key();
	}

	/** GET JSON. Pemanggil bersamaan untuk alamat yang sama berbagi satu permintaan. */
	get(path: string, auth = true): Promise<any> {
		const running = this.inflight.get(path);
		if (running) return running;
		const p = this.fetchJson(path, auth).finally(() => this.inflight.delete(path));
		this.inflight.set(path, p);
		return p;
	}

	/**
	 * POST tanpa isi, sekali saja dan tidak pernah diulang: satu-satunya pemakainya mengganti kunci. Jawabannya diberikan
	 * mentah, karena bentuknya belum tentu dikenal dan isinya tidak boleh hilang.
	 */
	async post(path: string): Promise<{ ok: boolean; status: number; body: string }> {
		const key = this.opts.key();
		if (!key) throw new RouterFailure({ kind: "invalid_key", recovery: "stop", message: "no key" });
		try {
			const res = await (this.opts.fetch ?? fetch)(this.endpoint(path), {
				method: "POST",
				headers: { accept: "application/json", "content-type": "application/json", "user-agent": "griphub-code", authorization: `Bearer ${key}` },
				body: "{}",
				signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
				redirect: "manual",
			});
			return { ok: res.ok, status: res.status, body: await readCapped(res, MAX_BODY) };
		} catch (e) {
			throw new RouterFailure(classifyThrown(e));
		}
	}

	private async fetchJson(path: string, auth: boolean): Promise<unknown> {
		const key = this.opts.key();
		if (auth && !key) throw new RouterFailure({ kind: "invalid_key", recovery: "stop", message: "no key" });
		const left = this.holdUntil - this.now();
		if (left > 0) throw new RouterFailure({ kind: "rate_limit", recovery: "wait", waitMs: left, message: "rate limited" });
		let res: Response;
		let body: string;
		try {
			res = await (this.opts.fetch ?? fetch)(this.endpoint(path, auth), {
				headers: { accept: "application/json", "user-agent": "griphub-code", ...(auth && { authorization: `Bearer ${key}` }) },
				signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
				// Pengalihan tidak diikuti: header kunci tidak boleh terbawa ke alamat lain.
				redirect: "manual",
			});
			body = await readCapped(res, MAX_BODY);
		} catch (e) {
			throw new RouterFailure(classifyThrown(e));
		}
		if (!res.ok) {
			const info = classifyError(res.status, body, res.headers, this.now());
			if (info.kind === "rate_limit") this.holdUntil = this.now() + (info.waitMs ?? 60_000);
			throw new RouterFailure(info);
		}
		try {
			return JSON.parse(body);
		} catch {
			throw new RouterFailure({ kind: "server", recovery: "retry", status: res.status, message: "response is not JSON" });
		}
	}
}
