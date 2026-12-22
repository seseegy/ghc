/**
 * Satu gerbang untuk semua permintaan model: chat, langkah tool, dan ringkasan. Di sinilah batas kredit diperiksa, galat
 * dinilai, permintaan diulang atau dipindah ke model lain, dan biaya dicatat. pi tidak mengulang sendiri.
 *
 * Kunci tidak pernah diberikan ke pi. pi memegang penanda kosong, dan header yang sebenarnya dipasang di `fetch` milik
 * gerbang ini, yang hanya mau menghubungi alamat router dan tidak mengikuti pengalihan.
 */

import type { Api, AssistantMessage, AssistantMessageEvent, AssistantMessageEventStream, Context, Model } from "@earendil-works/pi-ai";
import { type AccountService, classifyError, classifyThrown, type Estimate, type Ledger, parseRateHeaders, redactKeys, retryDelay, ROUTER_ORIGIN, type RouterError, tokensOf, type Usage } from "@griphub-code/core";
import { PROVIDER } from "./models.ts";

type Options = any;
export type StreamSimple = (model: Model<Api>, context: Context, options?: Options) => AssistantMessageEventStream;

export interface Spent {
	model: string;
	/** Token taksiran yang dikirim. */
	sent: number;
	/** null bila permintaan dihentikan di tengah: router mungkin tetap menagih, jumlahnya baru terlihat di log. */
	usage: Usage | null;
	estimate: Estimate | null;
	started: number;
	at: number;
	/** `timestamp` pesan jawaban; tidak ada untuk ringkasan. */
	message?: number;
}

export type GatewayEvent =
	| { type: "retry"; error: RouterError; model: string; attempt: number; of: number; until: number }
	| { type: "resumed" }
	| { type: "switch"; error: RouterError; from: string; to: string };

export interface GatewayHost {
	key: () => string | undefined;
	account: AccountService;
	ledger: Ledger;
	/** Dipanggil sebelum setiap permintaan. Boleh mengganti model, atau menghentikan dengan [Halt]. */
	admit: (model: Model<Api>, sent: number, signal: AbortSignal | undefined) => Promise<Model<Api>>;
	/** Model cadangan, atau null bila tidak ada atau sudah pernah pindah di prompt ini. */
	fallback: (failed: Model<Api>, error: RouterError, sent: number, context: Context) => Model<Api> | null;
	spent: (s: Spent) => void;
	event: (e: GatewayEvent) => void;
	/** Teks galat untuk pengguna, yang juga disimpan di riwayat. */
	explain: (e: RouterError, model: string) => string;
	fetch?: typeof fetch;
	/** Untuk tes: pengali jeda. */
	pace?: number;
}

/** Dihentikan sebelum dikirim, misalnya oleh batas kredit. Teksnya sudah untuk pengguna. */
export class Halt extends Error {
	override name = "Halt";
	readonly info: RouterError;
	constructor(info: RouterError) {
		super(info.message);
		this.info = info;
	}
}

/** Ukuran permintaan dalam karakter, tanpa isi gambar. Cukup kasar untuk perkiraan, dan sama di setiap permintaan. */
export function contextChars(context: Context): number {
	let n = 0;
	const seen = (v: unknown): void => {
		if (typeof v === "string") n += v.length;
		else if (Array.isArray(v)) for (const x of v) seen(x);
		else if (v && typeof v === "object") {
			const o = v as Record<string, unknown>;
			// Gambar dihitung kira-kira 1.500 token, bukan panjang base64-nya.
			if (o.type === "image" && typeof o.data === "string") n += 5_700;
			else for (const [k, x] of Object.entries(o)) if (k !== "thinkingSignature" && k !== "details" && k !== "usage" && k !== "structuredContent") seen(x);
		}
	};
	seen(context.systemPrompt);
	seen(context.messages);
	for (const t of context.tools ?? []) seen([t.name, t.description, JSON.stringify(t.parameters)]);
	return n;
}

const usageOfMessage = (m: AssistantMessage): Usage => ({ input: m.usage?.input ?? 0, output: m.usage?.output ?? 0, cacheRead: m.usage?.cacheRead ?? 0, cacheWrite: m.usage?.cacheWrite ?? 0 });

const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((done, fail) => {
		const stop = () => {
			clearTimeout(timer);
			fail(new Halt({ kind: "aborted", recovery: "stop", message: "aborted" }));
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", stop);
			done();
		}, ms);
		if (signal?.aborted) stop();
		else signal?.addEventListener("abort", stop, { once: true });
	});

/**
 * Aliran jawaban seperti `AssistantMessageEventStream` milik pi-ai. Ditulis di sini supaya pi-ai tidak dimuat dua kali: sekali
 * di dalam bundel pi dan sekali sebagai paket terpisah.
 */
class Relay {
	private readonly queue: AssistantMessageEvent[] = [];
	private waiting: (() => void) | null = null;
	private closed = false;
	private settle!: (m: AssistantMessage) => void;
	private readonly final = new Promise<AssistantMessage>((r) => {
		this.settle = r;
	});

	push(e: AssistantMessageEvent): void {
		if (this.closed) return;
		this.queue.push(e);
		if (e.type === "done") this.settle(e.message);
		if (e.type === "error") this.settle(e.error);
		this.wake();
	}

	end(): void {
		this.closed = true;
		this.wake();
	}

	private wake(): void {
		const w = this.waiting;
		this.waiting = null;
		w?.();
	}

	async *[Symbol.asyncIterator](): AsyncGenerator<AssistantMessageEvent> {
		for (;;) {
			const e = this.queue.shift();
			if (e) yield e;
			else if (this.closed) return;
			else await new Promise<void>((r) => (this.waiting = r));
		}
	}

	result(): Promise<AssistantMessage> {
		return this.final;
	}
}

const MAX_ERROR_BODY = 64 * 1024;

export class Gateway {
	private readonly host: GatewayHost;
	/** Kapan percobaan terakhir dikirim, menurut `performance.now()`. */
	sentAt: number | null = null;
	/** Batas laju bersama: sampai kapan semua permintaan menunggu. */
	private holdUntil = 0;

	constructor(host: GatewayHost) {
		this.host = host;
	}

	/** `fetch` untuk satu percobaan. Galat HTTP dan jaringan dicatat apa adanya di [failure]. */
	private fetcher(failure: { info?: RouterError }): typeof fetch {
		return (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			if (!url.startsWith(`${ROUTER_ORIGIN}/`)) throw new Error(`blocked request to ${new URL(url).origin}`);
			const key = this.host.key();
			if (!key) {
				failure.info = { kind: "invalid_key", recovery: "stop", message: "no key" };
				throw new Error("no key");
			}
			const headers = new Headers(init?.headers);
			headers.delete("x-api-key");
			headers.set("authorization", `Bearer ${key}`);
			headers.set("user-agent", "griphub-code");
			let res: Response;
			try {
				res = await (this.host.fetch ?? globalThis.fetch)(url, { ...init, headers, redirect: "manual" });
			} catch (e) {
				failure.info = classifyThrown(e);
				throw e;
			}
			const rate = parseRateHeaders(res.headers);
			if (rate.remaining === 0 && rate.resetMs) this.holdUntil = Date.now() + rate.resetMs;
			if (res.ok && res.type !== "opaqueredirect") return res;
			let body = "";
			try {
				body = (await res.text()).slice(0, MAX_ERROR_BODY);
			} catch {}
			failure.info = res.status >= 300 && res.status < 400 ? { kind: "server", recovery: "stop", status: res.status, message: "unexpected redirect" } : classifyError(res.status || 502, body, res.headers);
			return new Response(redactKeys(body) || "{}", { status: Math.max(400, res.status || 502), headers: { "content-type": "application/json" } });
		}) as typeof fetch;
	}

	stream(inner: StreamSimple): StreamSimple {
		return (model, context, options) => {
			const out = new Relay() as unknown as AssistantMessageEventStream;
			void this.drive(inner, out, model, context, options).catch((e) => {
				const info = e instanceof Halt ? e.info : classifyThrown(e);
				this.fail(out, model, info, options?.signal);
			});
			return out;
		};
	}

	private fail(out: AssistantMessageEventStream, model: Model<Api>, info: RouterError, signal?: AbortSignal, partial?: AssistantMessage): void {
		const reason = signal?.aborted || info.kind === "aborted" ? "aborted" : "error";
		const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
		const error = {
			...(partial ?? { role: "assistant", content: [], usage, timestamp: Date.now() }),
			api: model.api,
			provider: model.provider,
			model: model.id,
			stopReason: reason,
			errorMessage: reason === "aborted" ? "aborted" : this.host.explain(info, model.id),
		} as AssistantMessage;
		out.push({ type: "error", reason, error });
		out.end();
	}

	private async drive(inner: StreamSimple, out: AssistantMessageEventStream, first: Model<Api>, context: Context, options: Options): Promise<void> {
		const signal: AbortSignal | undefined = options?.signal;
		const sent = tokensOf(contextChars(context));
		let model = first;
		let attempt = 1;
		let started = false;
		let waited = false;
		for (;;) {
			model = await this.host.admit(model, sent, signal);
			const hold = this.holdUntil - Date.now();
			if (hold > 0) {
				this.host.event({ type: "retry", error: { kind: "rate_limit", recovery: "wait", message: "rate limited" }, model: model.id, attempt, of: 3, until: Date.now() + hold });
				waited = true;
				await sleep(hold * (this.host.pace ?? 1), signal);
			}
			if (waited) {
				this.host.event({ type: "resumed" });
				waited = false;
			}
			const failure: { info?: RouterError } = {};
			const at = Date.now();
			this.sentAt = performance.now();
			const attemptOptions = { ...options, maxRetries: 0, fetch: this.fetcher(failure), apiKey: "griphub", headers: { ...options?.headers } };
			let failed: AssistantMessage | null = null;
			for await (const e of inner(model, context, attemptOptions) as AsyncIterable<AssistantMessageEvent>) {
				if (e.type === "done") {
					const usage = usageOfMessage(e.message);
					const estimate = this.host.account.estimate(model.id, usage);
					// Satuannya kredit. Rincian per jenis token dibiarkan nol: tagihan GripHub tidak dirinci begitu.
					e.message.usage = { ...e.message.usage, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: estimate?.credits ?? 0 } };
					const loop = options?.sessionId !== undefined;
					this.host.spent({ model: model.id, sent, usage, estimate, started: at, at: Date.now(), ...(loop && { message: e.message.timestamp }) });
					out.push(e);
					out.end();
					return;
				}
				if (e.type === "error") {
					failed = e.error;
					break;
				}
				if (e.type === "start") {
					// Percobaan ulang meneruskan pesan yang sama: `start` kedua akan membuat pesan ganda.
					if (started) continue;
					started = true;
				}
				out.push(e);
			}
			if (!failed) throw new Error("the stream ended without a result");
			if (signal?.aborted || failed.stopReason === "aborted") {
				// Router mungkin menagih yang sudah dijawab. Jumlahnya dicari di log.
				this.host.spent({ model: model.id, sent, usage: null, estimate: null, started: at, at: Date.now() });
				return this.fail(out, model, { kind: "aborted", recovery: "stop", message: "aborted" }, signal, started ? { ...failed } : undefined);
			}
			const info = failure.info ?? streamFailure(failed.errorMessage ?? "");
			const delay = info.recovery === "switch_model" ? null : retryDelay(info, attempt);
			if (delay !== null) {
				const wait = delay * (this.host.pace ?? 1);
				this.host.event({ type: "retry", error: info, model: model.id, attempt, of: 3, until: Date.now() + wait });
				waited = true;
				await sleep(wait, signal);
				attempt++;
				continue;
			}
			// Jaringan putus akan gagal di model mana pun; galat lain mungkin hanya milik model ini.
			const other = info.recovery === "switch_model" || info.kind === "server" || info.kind === "not_found" ? this.host.fallback(model, info, sent, context) : null;
			if (other) {
				this.host.event({ type: "switch", error: info, from: model.id, to: other.id });
				model = other;
				attempt = 1;
				continue;
			}
			// Putus di tengah jawaban: yang sudah terbaca tetap ditampilkan, dan tagihannya dicari di log.
			if (started) this.host.spent({ model: model.id, sent, usage: null, estimate: null, started: at, at: Date.now() });
			return this.fail(out, model, info, signal, started ? failed : undefined);
		}
	}
}

/** Galat di tengah aliran: statusnya sudah 200, jadi hanya ada teksnya. */
export function streamFailure(message: string): RouterError {
	if (/content_filter|content.policy/i.test(message)) return { kind: "content_policy", recovery: "stop", message: redactKeys(message) };
	const info = classifyError(500, JSON.stringify({ error: message }));
	if (info.kind !== "server") return info;
	const cut = /ended without|terminated|aborted|socket|ECONN|network|premature|fetch failed|closed/i.test(message);
	return { ...info, kind: cut ? "network" : "server", message: redactKeys(message).slice(0, 300) };
}

export const isGripHub = (m: { provider: string }) => m.provider === PROVIDER;
