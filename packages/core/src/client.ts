/** Permintaan baca ke GripHub Router. Alamatnya tetap: tidak ada setelan, berkas proyek, atau environment yang mengubahnya. */

import { classifyError, classifyThrown, RouterFailure } from "./errors.ts";

export const ROUTER_ORIGIN = "https://griphubrouter.web.id";

export interface ClientOptions {
	/** Dipanggil setiap permintaan, supaya kunci tidak disalin ke mana-mana. */
	key: () => string | undefined;
	fetch?: typeof fetch;
	now?: () => number;
	timeoutMs?: number;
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
			const res = await (this.opts.fetch ?? fetch)(`${ROUTER_ORIGIN}${path}`, {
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
			res = await (this.opts.fetch ?? fetch)(`${ROUTER_ORIGIN}${path}`, {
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
