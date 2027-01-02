/**
 * Satu gerbang untuk semua permintaan model: chat, langkah tool, dan ringkasan. Di sinilah batas kredit diperiksa, galat
 * dinilai, permintaan diulang atau dipindah ke model lain, dan biaya dicatat. pi tidak mengulang sendiri.
 *
 * Kunci tidak pernah diberikan ke pi. pi memegang penanda kosong, dan header yang sebenarnya dipasang di `fetch` milik
 * gerbang ini, yang hanya mau menghubungi alamat router dan tidak mengikuti pengalihan.
 */

import type { Api, AssistantMessage, AssistantMessageEvent, AssistantMessageEventStream, Context, Model } from "@earendil-works/pi-ai";
import { type AccountService, classifyError, classifyThrown, type Estimate, type Ledger, parseRateHeaders, redactKeys, retryDelay, type RouterError, tokensOf, type Usage } from "@griphub-code/core";
import { PROVIDER } from "./models.ts";
import { callText, cutNext, isNextCall, NEXT_SECTION, NextCut } from "./next.ts";

type Options = any;
export type StreamSimple = (model: Model<Api>, context: Context, options?: Options) => AssistantMessageEventStream;

/** Siapa yang mengirim permintaan. `main` adalah chat; selain itu biayanya dicatat terpisah. */
export type Purpose = "main" | "compact" | "commit" | "search" | "vision" | "agent" | "suggest";
export interface Tag {
	kind: Purpose;
	/** Id subagent. */
	id?: string;
}
const MAIN: Tag = { kind: "main" };

export interface Spent {
	model: string;
	tag: Tag;
	/** Token taksiran yang dikirim. */
	sent: number;
	/** null bila permintaan dihentikan di tengah: router mungkin tetap menagih, jumlahnya baru terlihat di log. */
	usage: Usage | null;
	estimate: Estimate | null;
	started: number;
	at: number;
	/** `timestamp` pesan jawaban; tidak ada untuk ringkasan. */
	message?: number;
	/** Fase menulisnya; tidak ada bila jawabannya tanpa teks atau waktunya tidak terukur. */
	written?: Written;
}

/** Token keluaran dan waktu dari potongan pertama sampai terakhir. Hanya keduanya bersama yang berarti kecepatan. */
export interface Written {
	tokens: number;
	ms: number;
}

export type GatewayEvent =
	| { type: "retry"; error: RouterError; model: string; attempt: number; of: number; until: number }
	| { type: "resumed" }
	| { type: "switch"; error: RouterError; from: string; to: string };

export interface GatewayHost {
	key: () => string | undefined;
	/** Alamat API yang boleh dihubungi gerbang ini (GripHub Router atau endpoint khusus). */
	baseUrl: () => string;
	account: Pick<AccountService, "estimate">;
	ledger: Ledger;
	/**
	 * Dipanggil sebelum setiap permintaan. Boleh mengganti model, atau menghentikan dengan [Halt]. [held] adalah perkiraan
	 * biaya yang dipesan selama permintaan berjalan; dilepas lewat [release].
	 */
	admit: (model: Model<Api>, sent: number, signal: AbortSignal | undefined, tag: Tag) => Promise<{ model: Model<Api>; held: number }>;
	release: (held: number) => void;
	/** Pemilik permintaan dari sesi pi-nya; tanpa sesi berarti ringkasan. */
	owner?: (sessionId: string | undefined) => Tag;
	/** Model cadangan, atau null bila tidak ada atau sudah pernah pindah di prompt ini. */
	fallback: (failed: Model<Api>, error: RouterError, sent: number, context: Context, tag: Tag) => Model<Api> | null;
	spent: (s: Spent) => void;
	/** Blok saran dari jawaban akhir chat utama, sudah dipotong dari teksnya. */
	next?: (block: string) => void;
	event: (e: GatewayEvent) => void;
	/** Teks galat untuk pengguna, yang juga disimpan di riwayat. */
	explain: (e: RouterError, model: string, tag: Tag) => string;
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
	/** Kapan jawabannya mulai datang; isinya bisa menyusul jauh kemudian. */
	replyAt: number | null = null;
	/** Batas laju bersama: sampai kapan semua permintaan menunggu. */
	private holdUntil = 0;

	constructor(host: GatewayHost) {
		this.host = host;
	}

	/** `fetch` untuk satu percobaan. Galat HTTP dan jaringan dicatat apa adanya di [failure]. */
	private fetcher(failure: { info?: RouterError }): typeof fetch {
		return (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input instanceof Request ? input.url : input);
			const base = this.host.baseUrl();
			if (!url.startsWith(`${base}/`)) throw new Error(`blocked request to ${new URL(url).origin}`);
			const key = this.host.key();
			if (!key) {
				failure.info = { kind: "invalid_key", recovery: "stop", message: "no key" };
				throw new Error("no key");
			}
			const headers = new Headers(init?.headers);
			headers.delete("x-api-key");
			headers.set("authorization", `Bearer ${key}`);
			headers.set("user-agent", "griphub-code");
			// Perantara yang mengompresi bisa menahan aliran sampai jawabannya selesai.
			headers.set("accept-encoding", "identity");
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

	/**
	 * Satu permintaan JSON tanpa pi, untuk kemampuan yang tidak dikenal pi seperti pencarian web bawaan model. Batas, coba
	 * ulang, model cadangan, dan pencatatan biayanya sama dengan permintaan lain.
	 */
	async json(o: { model: Model<Api>; tag: Tag; signal: AbortSignal | undefined; body: (model: string) => { path: string; body: Record<string, unknown> }; usage: (reply: any) => Usage | null; timeoutMs?: number }): Promise<{ reply: any; model: string }> {
		let model = o.model;
		for (let attempt = 1; ; ) {
			const { path, body } = o.body(model.id);
			const text = JSON.stringify(body);
			const sent = tokensOf(text.length);
			const admitted = await this.host.admit(model, sent, o.signal, o.tag);
			model = admitted.model;
			const failure: { info?: RouterError } = {};
			const started = Date.now();
			try {
				const signals = [AbortSignal.timeout(o.timeoutMs ?? 90_000), ...(o.signal ? [o.signal] : [])];
				const base = this.host.baseUrl();
				// Alamat khusus sudah berakhiran /v1; alamat GripHub tidak.
				const trimmed = base.endsWith("/v1") ? path.replace(/^\/v1(?=[/?]|$)/, "") : path;
				const res = await this.fetcher(failure)(`${base}${trimmed || "/"}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: text, signal: AbortSignal.any(signals) });
				if (res.ok) {
					const reply: any = await res.json();
					const usage = o.usage(reply);
					this.host.release(admitted.held);
					admitted.held = 0;
					this.host.spent({ tag: o.tag, model: model.id, sent, usage, estimate: usage ? this.host.account.estimate(model.id, usage) : null, started, at: Date.now() });
					return { reply, model: model.id };
				}
			} catch (e) {
				if (o.signal?.aborted) {
					this.host.spent({ tag: o.tag, model: model.id, sent, usage: null, estimate: null, started, at: Date.now() });
					throw new Halt({ kind: "aborted", recovery: "stop", message: "aborted" });
				}
				failure.info ??= classifyThrown(e);
			} finally {
				if (admitted.held) this.host.release(admitted.held);
			}
			const info = failure.info ?? classifyThrown(new Error("no answer"));
			const delay = info.recovery === "switch_model" ? null : retryDelay(info, attempt);
			if (delay !== null) {
				await sleep(delay * (this.host.pace ?? 1), o.signal);
				attempt++;
				continue;
			}
			throw new Halt(info);
		}
	}

	stream(inner: StreamSimple): StreamSimple {
		return (model, context, options) => {
			const out = new Relay() as unknown as AssistantMessageEventStream;
			void this.drive(inner, out, model, context, options).catch((e) => {
				const info = e instanceof Halt ? e.info : classifyThrown(e);
				this.fail(out, model, info, this.tagOf(options), options?.signal);
			});
			return out;
		};
	}

	private tagOf(options: Options): Tag {
		return options?.ghc ?? this.host.owner?.(options?.sessionId) ?? (options?.sessionId === undefined ? { kind: "compact" } : MAIN);
	}

	private fail(out: AssistantMessageEventStream, model: Model<Api>, info: RouterError, tag: Tag, signal?: AbortSignal, partial?: AssistantMessage): void {
		const reason = signal?.aborted || info.kind === "aborted" ? "aborted" : "error";
		const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
		const error = {
			...(partial ?? { role: "assistant", content: [], usage, timestamp: Date.now() }),
			api: model.api,
			provider: model.provider,
			model: model.id,
			stopReason: reason,
			errorMessage: reason === "aborted" ? "aborted" : this.host.explain(info, model.id, tag),
		} as AssistantMessage;
		out.push({ type: "error", reason, error });
		out.end();
	}

	private async drive(inner: StreamSimple, out: AssistantMessageEventStream, first: Model<Api>, context: Context, options: Options): Promise<void> {
		const signal: AbortSignal | undefined = options?.signal;
		const tag = this.tagOf(options);
		const sent = tokensOf(contextChars(context));
		let model = first;
		let attempt = 1;
		let started = false;
		let waited = false;
		let moved = false;
		for (;;) {
			const admitted = await this.host.admit(model, sent, signal, tag);
			model = admitted.model;
			let held: number | null = admitted.held;
			const release = () => {
				if (held !== null) this.host.release(held);
				held = null;
			};
			try {
				const hold = this.holdUntil - Date.now();
				if (hold > 0) {
					if (tag.kind === "suggest") throw new Halt({ kind: "rate_limit", recovery: "stop", message: "rate limited" });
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
				// Lama berpikir hanya diukur di chat utama; subagent memakai jalan yang sama bersamaan.
				if (tag.kind === "main") {
					this.sentAt = performance.now();
					this.replyAt = null;
				}
				const place = new Places();
				const pen = new Pen(performance.now());
				const cuts = tag.kind === "main" && asksNext(context) ? new Cuts() : null;
				const attemptOptions = { ...options, maxRetries: 0, onProviderStreamEvent: (e: unknown) => place.fix(e), fetch: this.fetcher(failure), apiKey: "griphub", headers: { ...options?.headers } };
				let failed: AssistantMessage | null = null;
				for await (const e of inner(model, context, attemptOptions) as AsyncIterable<AssistantMessageEvent>) {
					if (e.type === "done") {
						const usage = usageOfMessage(e.message);
						const estimate = this.host.account.estimate(model.id, usage);
						// Satuannya kredit. Rincian per jenis token dibiarkan nol: tagihan GripHub tidak dirinci begitu.
						e.message.usage = { ...e.message.usage, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: estimate?.credits ?? 0 } };
						const loop = tag.kind === "main";
						release();
						const written = loop ? pen.written(e.message) : null;
						this.host.spent({ tag, model: model.id, sent, usage, estimate, started: at, at: Date.now(), ...(loop && { message: e.message.timestamp }), ...(written && { written }) });
						const block = cuts?.finish(e.message, e.message.stopReason === "length");
						if (block && e.message.stopReason === "stop") this.host.next?.(block);
						out.push({ ...e, reason: e.message.stopReason } as AssistantMessageEvent);
						out.end();
						return;
					}
					if (e.type === "error") {
						failed = e.error;
						if (failed) cuts?.finish(failed, true);
						break;
					}
					if (e.type === "start") {
						if (tag.kind === "main") this.replyAt = performance.now();
						// Percobaan ulang meneruskan pesan yang sama: `start` kedua akan membuat pesan ganda.
						if (started) continue;
						started = true;
					}
					pen.see(e);
					if (cuts) for (const x of cuts.pass(e)) out.push(x);
					else out.push(e);
				}
				if (!failed) throw new Error("the stream ended without a result");
				if (signal?.aborted || failed.stopReason === "aborted") {
					// Router mungkin menagih yang sudah dijawab. Jumlahnya dicari di log.
					this.host.spent({ tag, model: model.id, sent, usage: null, estimate: null, started: at, at: Date.now() });
					return this.fail(out, model, { kind: "aborted", recovery: "stop", message: "aborted" }, tag, signal, started ? { ...failed } : undefined);
				}
				const info = failure.info ?? streamFailure(failed.errorMessage ?? "");
				// Saran tidak layak ditunggu: gagal sekali berarti tidak ada.
				const delay = info.recovery === "switch_model" || tag.kind === "suggest" ? null : retryDelay(info, attempt);
				// Yang sudah sempat dijawab sebelum putus mungkin tetap ditagih, walaupun permintaannya lalu diulang.
				const answered = (failed.content?.length ?? 0) > 0;
				const lost = () => answered && this.host.spent({ tag, model: model.id, sent, usage: null, estimate: null, started: at, at: Date.now() });
				if (delay !== null) {
					lost();
					const wait = delay * (this.host.pace ?? 1);
					this.host.event({ type: "retry", error: info, model: model.id, attempt, of: 3, until: Date.now() + wait });
					waited = true;
					await sleep(wait, signal);
					attempt++;
					continue;
				}
				// Jaringan putus akan gagal di model mana pun; galat lain mungkin hanya milik model ini.
				const other = (tag.kind !== "main" && moved) || tag.kind === "suggest" ? null : info.recovery === "switch_model" || info.kind === "server" || info.kind === "not_found" ? this.host.fallback(model, info, sent, context, tag) : null;
				if (other) {
					lost();
					this.host.event({ type: "switch", error: info, from: model.id, to: other.id });
					model = other;
					moved = true;
					attempt = 1;
					continue;
				}
				// Putus di tengah jawaban: yang sudah terbaca tetap ditampilkan, dan tagihannya dicari di log.
				if (started) this.host.spent({ tag, model: model.id, sent, usage: null, estimate: null, started: at, at: Date.now() });
				return this.fail(out, model, info, tag, signal, started ? failed : undefined);
			} finally {
				release();
			}
		}
	}
}

/** Permintaan ini menyuruh modelnya menulis saran. Bagian prompt ditulis sebagai perubahan, jadi yang terakhir yang berlaku. */
function asksNext(context: Context): boolean {
	const said = context.messages.findLast((m) => m.role === "system" && m.sections && NEXT_SECTION in m.sections) as { sections?: Record<string, string | null> } | undefined;
	return Boolean(said?.sections?.[NEXT_SECTION]);
}

/** Memotong blok saran dari satu jawaban, untuk setiap bagian teksnya. Pesan milik pi sendiri tidak diubah selagi mengalir. */
class Cuts {
	private readonly parts = new Map<number, { cut: NextCut; shown: string }>();

	private part(i: number): { cut: NextCut; shown: string } {
		const known = this.parts.get(i);
		if (known) return known;
		const p = { cut: new NextCut(), shown: "" };
		this.parts.set(i, p);
		return p;
	}

	/** Letak setiap bagian tetap sama, jadi panggilan yang dibuang digantikan teks kosong. */
	private clean<T extends AssistantMessage>(m: T): T {
		return { ...m, content: m.content.map((c, i) => (c.type === "text" && this.parts.has(i) ? { ...c, text: this.parts.get(i)!.shown } : c.type === "toolCall" && isNextCall(c.name) ? { type: "text" as const, text: "" } : c)) };
	}

	pass(e: AssistantMessageEvent): AssistantMessageEvent[] {
		if (!("partial" in e)) return [e];
		if (e.type === "text_start") this.part(e.contentIndex);
		if (e.type === "text_delta") {
			const p = this.part(e.contentIndex);
			const delta = p.cut.push(e.delta);
			p.shown += delta;
			return delta ? [{ ...e, delta, partial: this.clean(e.partial) }] : [];
		}
		if (e.type === "text_end") {
			const p = this.part(e.contentIndex);
			const { text } = cutNext(e.content);
			// Yang tadinya ditahan ternyata bagian dari jawaban.
			const rest = text.startsWith(p.shown) ? text.slice(p.shown.length) : "";
			p.shown = text;
			const partial = this.clean(e.partial);
			return [...(rest ? [{ type: "text_delta", contentIndex: e.contentIndex, delta: rest, partial } as AssistantMessageEvent] : []), { ...e, content: text, partial }];
		}
		if (e.type === "toolcall_start" || e.type === "toolcall_delta" || e.type === "toolcall_end") {
			const c = e.partial.content[e.contentIndex];
			if (c?.type === "toolCall" && isNextCall(c.name)) return [];
		}
		return [{ ...e, partial: this.clean(e.partial) }];
	}

	/**
	 * Pesan jadinya, yang akan disimpan. Mengembalikan isi blok terakhirnya. Saran yang datang sebagai panggilan tool juga
	 * dikeluarkan; bila tidak ada panggilan lain, gilirannya selesai di sini, tanpa permintaan berikutnya.
	 */
	finish(m: AssistantMessage, broken = false): string | null {
		let block: string | null = null;
		m.content = m.content.map((c) => {
			if (c.type !== "text") return c;
			const r = cutNext(c.text, broken);
			block = r.block ?? block;
			return r.text === c.text ? c : { ...c, text: r.text };
		});
		const calls = m.content.filter((c) => c.type === "toolCall" && isNextCall(c.name));
		if (!calls.length) return block;
		m.content = m.content.filter((c) => !calls.includes(c));
		// Penyedia menolak pikiran bertanda tangan yang tidak lagi diikuti apa pun.
		while (m.content.at(-1)?.type === "thinking") m.content.pop();
		if (m.stopReason === "toolUse" && !m.content.some((c) => c.type === "toolCall")) m.stopReason = "stop";
		return callText(calls.map((c) => c.type === "toolCall" && c.arguments)) || block;
	}
}

/** Batas selisih potongan yang masih mungkin satu kiriman, terpecah oleh jaringan atau mesin yang sibuk: sebanding dengan lama menunggunya. */
export const atOnce = (waited: number): number => Math.max(50, Math.min(500, waited * 0.05));

/**
 * Mengukur fase menulis satu jawaban. Angka yang tidak bisa dipercaya tidak dilaporkan: jawaban yang tiba sekaligus
 * tampak ribuan token per detik, padahal modelnya menulis selagi kita menunggu.
 */
export class Pen {
	private readonly sentAt: number;
	/** Pikiran dipisah: penyedia yang menyebut token berpikirnya membuat keduanya bisa dibedakan. */
	private readonly thought = { first: 0, pieces: 0, bytes: 0 };
	private readonly body = { first: 0, pieces: 0, bytes: 0 };
	private last = 0;

	constructor(sentAt: number) {
		this.sentAt = sentAt;
	}

	see(e: AssistantMessageEvent, now = performance.now()): void {
		if ((e.type !== "text_delta" && e.type !== "thinking_delta" && e.type !== "toolcall_delta") || !e.delta) return;
		const part = e.type === "thinking_delta" ? this.thought : this.body;
		if (!part.pieces++) part.first = now;
		part.bytes += Buffer.byteLength(e.delta);
		this.last = now;
	}

	written(m: Pick<AssistantMessage, "content" | "usage">): Written | null {
		const { thought, body } = this;
		if (!m.content.some((c) => c.type === "text" && c.text.trim())) return null;
		const thinking = m.usage?.reasoning ?? 0;
		// Tanpa rincian itu, token berpikir ada di jumlahnya, jadi waktu berpikirnya juga ikut.
		const whole = !thinking && thought.pieces > 0;
		const tokens = (m.usage?.output ?? 0) - thinking;
		const pieces = body.pieces + (whole ? thought.pieces : 0);
		const bytes = body.bytes + (whole ? thought.bytes : 0);
		const ms = this.last - (whole ? Math.min(thought.first, body.first) : body.first);
		if (tokens <= 0 || pieces < 4 || ms < atOnce(this.last - this.sentAt)) return null;
		// Lebih banyak token daripada yang mungkin untuk isi yang datang: ada pikiran yang ditagih tanpa dialirkan.
		if (tokens > bytes / 2 + 8) return null;
		return { tokens, ms: Math.max(1, Math.round(ms)) };
	}
}

/**
 * pi mencocokkan setiap potongan `/v1/responses` dengan bagiannya lewat `output_index`, dan membuang yang tidak cocok: isinya
 * baru tampil sekaligus saat bagian itu selesai. Perantara bisa menghilangkan atau salah menomorinya, jadi nomornya
 * dibetulkan dulu dari id dan jenis bagian yang sedang terbuka.
 */
export class Places {
	private readonly open = new Map<number, { id: unknown; type: unknown }>();
	private next = 0;

	fix(e: any): void {
		if (typeof e?.type !== "string" || !e.type.startsWith("response.")) return;
		if (e.type === "response.output_item.added") {
			if (typeof e.output_index !== "number" || this.open.has(e.output_index)) e.output_index = this.next;
			this.next = Math.max(this.next, e.output_index + 1);
			this.open.set(e.output_index, { id: e.item?.id, type: e.item?.type });
			return;
		}
		const done = e.type === "response.output_item.done";
		const type = done
			? e.item?.type
			: /^response\.reasoning_(?:summary_text|summary_part|text)\./.test(e.type)
				? "reasoning"
				: /^response\.(?:output_text|refusal|content_part)\./.test(e.type)
					? "message"
					: e.type.startsWith("response.function_call_arguments.")
						? "function_call"
						: e.type.startsWith("response.custom_tool_call_input.")
							? "custom_tool_call"
							: null;
		if (!type) return;
		const id = done ? e.item?.id : e.item_id;
		const at = [...this.open].filter(([, x]) => x.type === type);
		const hit = at.find(([n]) => n === e.output_index) ?? at.find(([, x]) => id !== undefined && x.id === id) ?? at.at(-1);
		if (hit) e.output_index = hit[0];
		else if (done && typeof e.output_index !== "number") e.output_index = this.next++;
		if (done) this.open.delete(e.output_index);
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
