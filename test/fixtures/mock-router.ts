/**
 * GripHub Router tiruan untuk tes: server HTTP lokal yang meniru perilaku yang diuji langsung pada 22 Desember 2026
 * (projectghc.md bagian 7 dan catatan API). Menagih dengan rumus yang sama, sehingga perkiraan bisa dicocokkan dengan
 * lognya. Semua angka akun di sini karangan.
 */

import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const MOCK_KEY = "mock-key-0000-bukan-kunci-asli";

export interface CatalogRow {
	id: string;
	credits: number;
	floor: number | null;
	image: boolean;
	context: number;
	output: number;
	vision: boolean;
	pdf: boolean;
	audio: boolean;
	video: boolean;
	search: boolean;
	thinking: string | null;
	always: boolean;
}

export const CATALOG: CatalogRow[] = JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url), "utf8"));

export interface MockUsage {
	/** Seluruh token masuk, cache termasuk, seperti dihitung router. */
	input: number;
	output: number;
	cacheRead?: number;
	cacheWrite?: number;
}

export interface MockTool {
	name: string;
	arguments: Record<string, unknown>;
}
const toolsOf = (r: MockReply): MockTool[] => r.tools ?? (r.tool ? [r.tool] : []);
let toolCount = 0;

export interface MockReply {
	text?: string;
	/** Isi pikiran sebelum jawaban, untuk Chat Completions dan sebagai ringkasan satu potong di /v1/responses. */
	thinking?: string;
	tool?: MockTool;
	/** Beberapa panggilan dalam satu jawaban. */
	tools?: MockTool[];
	/** `output_index` pada potongan jawaban /v1/responses hilang, atau selalu nol walaupun itemnya bukan yang pertama. */
	indeks?: "hilang" | "nol";
	/** Jeda antara potongan jawaban. */
	paceMs?: number;
	/** Semua potongan dikirim sekaligus, seperti router yang menahan aliran. */
	burst?: boolean;
	usage?: MockUsage;
	/** Galat sebelum aliran dimulai. */
	error?: { status: number; body: unknown; headers?: Record<string, string> };
	/** Putuskan koneksi di tengah aliran. */
	cut?: boolean;
	delayMs?: number;
	/** Diam sekian lama setelah potongan pertama: model yang berpikir dulu lalu mengirim semuanya sekaligus. */
	thinkMs?: number;
	/** Hasil pencarian web bawaan; hanya untuk /v1/responses. */
	search?: { url: string; title: string }[];
}

export interface MockCall {
	path: string;
	model: string;
	body: any;
	headers: IncomingMessage["headers"];
}

export interface MockOptions {
	/** Jawaban ganti kunci. Kunci lama mati bila [key] diisi. */
	rotate?: { status: number; body: string; key?: string };
	discount?: number;
	balance?: number;
	key?: string;
	/** Batas laju per 60 detik; bawaannya 600 seperti router. */
	limit?: number;
	reply?: (call: MockCall, n: number) => MockReply;
	/** Menagih berbeda dari rumus, untuk memastikan selisih terdeteksi. */
	surcharge?: number;
	/** Token masuk tambahan per model yang tidak dikirim klien, seperti instruksi yang disisipkan router. */
	hiddenInput?: Record<string, number>;
	/** Baris log baru muncul setelah sekian milidetik. */
	logDelayMs?: number;
	/** Bagian /api/user-usage yang gagal, untuk menguji cadangan /v1/credits. */
	portalDown?: boolean;
	/** Sekian kali pertama setelah ada tagihan, /api/user-usage masih menyebut saldo lama. */
	staleBalance?: number;
	/** Jawaban data akun, model, dan status ditahan sekian milidetik. */
	getDelayMs?: number;
	/** Baris tambahan di /v1/models, dan model yang dilaporkan lambat. */
	extraModels?: unknown[];
	/** /v1/models seperti penyedia OpenAI-compatible biasa: hanya id, tanpa jendela konteks atau kemampuan. */
	plainModels?: string[];
	slowModels?: string[];
	/** Sambungan ke data akun, model, dan status putus. */
	offline?: boolean;
	/** /v1/credits gagal di sisi server. */
	creditsDown?: boolean;
	/** Halaman web tiruan, menurut `situs/path`. */
	pages?: Record<string, { status?: number; type?: string; to?: string; body?: string }>;
	/** Jawaban SearXNG tiruan untuk `GET /search?format=json`, tanpa kunci API. */
	searxng?: (url: URL) => { status?: number; type?: string; body: unknown };
	/** Isi /api/public/messages. */
	messages?: unknown[];
}

/** Dua bentuk galat yang sama-sama dipakai router. */
export const ERR = {
	outOfQuota: { status: 429, body: { error: { message: "Model is out of quota, try another model", type: "rate_limit_error", code: "rate_limit_exceeded" } } },
	rateLimit: { status: 429, body: { error: "Too many requests", code: "rate_limit_exceeded" }, headers: { "x-ratelimit-reset": "2" } },
	noCredits: { status: 402, body: { error: { message: "Insufficient credits", type: "billing_error", code: "insufficient_credits" } } },
	upstream: { status: 502, body: { error: "Bad gateway", code: "upstream_error" } },
	badKey: { status: 401, body: { error: { message: "Invalid API key", type: "authentication_error", code: "invalid_api_key" } } },
} as const;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ENDPOINT = { "/v1/messages": "messages", "/v1/responses": "responses", "/v1/chat/completions": "chat" } as const;
const EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

export class MockRouter {
	readonly calls: MockCall[] = [];
	readonly log: any[] = [];
	/** Semua alamat yang diminta, untuk memeriksa apa saja yang dihubungi. */
	readonly paths: string[] = [];
	/** Halaman web yang diminta. */
	readonly web: string[] = [];
	/** Permintaan `/search?format=json` dari SearXNG tiruan. */
	readonly searches: URL[] = [];
	readonly opts: MockOptions;
	origin = "";
	spent = 0;
	private shownSpent = 0;
	private staleReads = 0;
	private readonly server = createServer((req, res) => void this.handle(req, res).catch(() => res.destroy()));
	private nextId = 5_000_001;
	private window = { start: 0, used: 0 };

	constructor(opts: MockOptions = {}) {
		this.opts = opts;
	}

	async start(port = 0): Promise<this> {
		await new Promise<void>((done) => this.server.listen(port, "127.0.0.1", done));
		this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
		return this;
	}

	async stop(): Promise<void> {
		this.server.closeAllConnections();
		await new Promise<void>((done) => this.server.close(() => done()));
	}

	/** `fetch` yang membelokkan alamat router ke server ini. Alamat lain ditolak: tes tidak boleh keluar ke internet. */
	get fetch(): typeof fetch {
		return ((input: string | URL, init?: RequestInit) => {
			const url = String(input);
			if (!url.startsWith("https://griphubrouter.web.id/")) throw new Error(`unexpected request to ${url}`);
			return fetch(url.replace("https://griphubrouter.web.id", this.origin), init);
		}) as typeof fetch;
	}

	get granted(): number {
		return this.opts.balance ?? 100;
	}

	private json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
		res.writeHead(status, { "content-type": "application/json", ...headers });
		res.end(JSON.stringify(body));
	}

	private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
		const url = new URL(req.url ?? "/", "http://mock");
		const path = url.pathname;
		this.paths.push(`${req.method} ${path}`);
		if (path.startsWith("/web/")) {
			const at = path.slice(5) + url.search;
			this.web.push(at);
			const p = this.opts.pages?.[at] ?? { status: 404 };
			res.writeHead(p.status ?? (p.to ? 302 : 200), { "content-type": p.type ?? "text/html; charset=utf-8", ...(p.to && { location: p.to }) });
			return void res.end(p.body ?? "");
		}
		if (req.method === "GET" && path === "/search" && url.searchParams.get("format") === "json") {
			this.searches.push(url);
			const r = this.opts.searxng?.(url) ?? { body: { query: url.searchParams.get("q") ?? "", results: [] } };
			res.writeHead(r.status ?? 200, { "content-type": r.type ?? "application/json" });
			return void res.end(typeof r.body === "string" ? r.body : JSON.stringify(r.body));
		}
		const chunks: Buffer[] = [];
		for await (const c of req) chunks.push(c as Buffer);
		const publicPath = path.startsWith("/api/public/");
		const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
		const key = this.opts.key ?? MOCK_KEY;
		if (!publicPath && bearer !== key && req.headers["x-api-key"] !== key) return this.json(res, ERR.badKey.status, ERR.badKey.body);
		if (req.method === "GET") {
			if (this.opts.getDelayMs) await sleep(this.opts.getDelayMs);
			if (this.opts.offline) return void res.destroy();
			return this.get(url, res);
		}
		if (path === "/api/user-usage/rotate" && this.opts.rotate) {
			const { status, body: text, key: next } = this.opts.rotate;
			if (next) this.opts.key = next;
			res.writeHead(status, { "content-type": "application/json" });
			return void res.end(text);
		}
		if (path === "/v1/images/generations") return this.image(JSON.parse(Buffer.concat(chunks).toString()), res);
		if (path in ENDPOINT) return this.chat(path as keyof typeof ENDPOINT, req, Buffer.concat(chunks).toString(), res);
		return this.json(res, 404, { error: "Not found", code: "not_found" });
	}

	private get(url: URL, res: ServerResponse): void {
		const path = url.pathname;
		if (path === "/v1/models" && this.opts.plainModels) return this.json(res, 200, { object: "list", data: this.opts.plainModels.map((id) => ({ id, object: "model" })) });
		if (path === "/v1/models") return this.json(res, 200, { object: "list", data: [...CATALOG.map(modelRow), ...(this.opts.extraModels ?? [])] });
		if (path === "/v1/credits" && this.opts.creditsDown) return this.json(res, 500, { error: "server error" });
		if (path === "/v1/credits") return this.json(res, 200, this.credits());
		if (path === "/api/user-usage") {
			if (this.opts.portalDown) return this.json(res, 500, { error: "portal down" });
			return this.json(res, 200, this.userUsage(url.searchParams.get("since")));
		}
		if (path === "/api/user-usage/requests") {
			const after = Number(url.searchParams.get("afterId") ?? 0);
			const limit = Math.min(200, Number(url.searchParams.get("limit") ?? 50));
			const visible = Date.now() - (this.opts.logDelayMs ?? 0);
			const items = this.log.filter((r) => r.id > after && Date.parse(r.timestamp) <= visible).sort((a, b) => b.id - a.id).slice(0, limit);
			return this.json(res, 200, { limit, items });
		}
		if (path === "/api/portal/model-status") {
			// Jendela yang tidak dikenal dijawab 200 dengan data 24 jam.
			const window = url.searchParams.get("window") === "7d" ? "7d" : "24h";
			const states = ["up", "degraded", "down", "quiet", "idle"];
			return this.json(res, 200, {
				window,
				models: CATALOG.filter((m) => !m.image).map((m, i) => ({ model: m.id, state: m.id.startsWith("claude-fable") ? "down" : i % 13 === 5 ? states[4] : "up", successRate: 99, ttftP50Ms: 900 + i, tokensPerSecond: 80 })).concat((this.opts.slowModels ?? []).map((model) => ({ model, state: "degraded", successRate: 70, ttftP50Ms: 9_000, tokensPerSecond: 5 }))),
			});
		}
		if (path === "/api/public/model-rank") return this.json(res, 200, { rows: CATALOG.slice(0, 5).map((m, i) => ({ model: m.id, requests: 1000 - i })) });
		if (path === "/api/public/messages") return this.json(res, 200, { messages: this.opts.messages ?? [] });
		if (path === "/api/user-usage/keys" || path.startsWith("/api/topup")) return this.json(res, 401, { error: "Unauthorized" });
		return this.json(res, 404, { error: "Not found", code: "not_found" });
	}

	private credits() {
		return {
			object: "credits",
			balance: { remaining: this.granted - this.spent, used: this.spent, limit: this.granted },
			account: { creditsBalance: this.granted - this.spent, creditsGranted: this.granted, creditsUsed: this.spent, suspended: false, batches: [{ credits: this.granted, expiresAt: "2027-01-20T00:00:00.000Z" }] },
			byModel: [],
		};
	}

	private userUsage(since: string | null) {
		const from = since ? Date.parse(since) : 0;
		const rows = this.log.filter((r) => Date.parse(r.timestamp) >= from && r.creditsCharged !== null);
		const byModel = new Map<string, number>();
		for (const r of rows) byModel.set(r.model, (byModel.get(r.model) ?? 0) + r.creditsCharged);
		if (this.spent !== this.shownSpent && this.staleReads++ >= (this.opts.staleBalance ?? 0)) {
			this.shownSpent = this.spent;
			this.staleReads = 0;
		}
		const left = this.granted - this.shownSpent;
		return {
			signedIn: true,
			// Identitas karangan: tes memastikan tidak satu pun ikut tersimpan.
			account: {
				email: "seseorang@example.com",
				name: "Nama Karangan",
				picture: "https://example.com/foto.png",
				creditsBalance: left,
				creditsGranted: this.granted,
				creditsUsed: this.spent,
				policySuspension: null,
				creditBatches: [
					{ credits: this.granted, remaining: left, expiresAt: "2027-01-20T00:00:00.000Z", status: "active", reason: "qris_topup", id: 0 },
					{ credits: 50, remaining: 0, expiresAt: "2026-11-01T00:00:00.000Z", status: "expired", reason: "qris_topup", id: 1 },
				],
			},
			loyalty: { discountRate: this.opts.discount ?? 0, tier: { id: "tier", label: "Tier", discountRate: this.opts.discount ?? 0 } },
			key: { name: "Nama Kunci Karangan" },
			usage: { requests: rows.length },
			quota: { mode: "credits", scope: "account", limit: this.granted, remaining: left, used: this.spent },
			usageByModel: [...byModel].map(([model, creditsUsed]) => ({ model, creditsUsed, requests: 1 })),
			modelStatus: Object.fromEntries(CATALOG.map((m) => [m.id, true])),
			pricing: {
				rates: CATALOG.map((m, i) => ({
					target: m.id,
					targetType: m.image ? "image" : "model",
					unit: m.image ? "image" : "token",
					creditsPerMillion: m.credits,
					...(m.floor !== null && { floorCredits: m.floor }),
					stockStatus: i % 7 === 3 ? "out_of_stock" : "available",
				})),
			},
		};
	}

	private charge(row: CatalogRow, usage: MockUsage, ok: boolean): { credits: number; floor: unknown } {
		if (!ok) return { credits: 0, floor: null };
		const byTokens = (row.credits * (usage.input + usage.output)) / 1e6;
		const min = row.floor ?? 0;
		const credits = round6(Math.max(min, byTokens) * (1 - (this.opts.discount ?? 0)) * (this.opts.surcharge ?? 1));
		return { credits, floor: min > byTokens ? { minimum: min, tokenCredits: round6(byTokens) } : null };
	}

	private record(path: string, model: string, usage: MockUsage, ok: boolean, credits: number | null, floor: unknown): void {
		if (credits) this.spent += credits;
		this.log.push({
			id: this.nextId++,
			model,
			endpoint: path,
			type: "chat",
			status: ok ? "success" : "error",
			errorMessage: ok ? null : "upstream",
			timestamp: new Date().toISOString(),
			inputTokens: usage.input,
			cacheTokens: usage.cacheRead ?? 0,
			cacheCreationTokens: usage.cacheWrite ?? 0,
			outputTokens: usage.output,
			reasoningTokens: 0,
			creditsCharged: credits,
			floor,
			keyName: "Nama Kunci Karangan",
		});
	}

	private rate(): { headers: Record<string, string>; over: boolean } {
		const now = Date.now();
		if (now - this.window.start > 60_000) this.window = { start: now, used: 0 };
		const limit = this.opts.limit ?? 600;
		this.window.used++;
		return {
			over: this.window.used > limit,
			headers: { "x-ratelimit-limit": String(limit), "x-ratelimit-remaining": String(Math.max(0, limit - this.window.used)), "x-ratelimit-reset": String(Math.ceil((this.window.start + 60_000 - now) / 1000)) },
		};
	}

	private image(body: any, res: ServerResponse): void {
		const row = CATALOG.find((m) => m.id === body.model && m.image);
		if (!row) return this.json(res, 404, { error: "Unknown model" });
		const credits = round6(row.credits * (body.n ?? 1) * (1 - (this.opts.discount ?? 0)));
		this.record("/v1/images/generations", row.id, { input: 0, output: 0 }, true, credits, null);
		return this.json(res, 200, { data: [{ b64_json: "" }] });
	}

	private async chat(path: keyof typeof ENDPOINT, req: IncomingMessage, raw: string, res: ServerResponse): Promise<void> {
		const body = JSON.parse(raw);
		const { headers, over } = this.rate();
		if (over) return this.json(res, 429, ERR.rateLimit.body, headers);
		const row = this.opts.plainModels?.includes(body.model) ? CATALOG.find((m) => !m.image) : CATALOG.find((m) => m.id === body.model && !m.image);
		if (!row) return this.json(res, 404, { error: { message: `Model ${body.model} not found`, type: "invalid_request_error", code: "model_not_found" } }, headers);
		// Permintaan tanpa messages dan previous_response_id yang tidak dikenal diterima begitu saja, seperti router.
		const effort = body.reasoning_effort ?? body.reasoning?.effort;
		if (effort !== undefined && !EFFORTS.has(effort)) return this.json(res, 400, { error: "Invalid request", code: "invalid_request" }, headers);
		const call: MockCall = { path, model: body.model, body, headers: req.headers };
		this.calls.push(call);
		const reply = this.opts.reply?.(call, this.calls.length) ?? {};
		if (reply.delayMs) await sleep(reply.delayMs);
		const text = reply.text ?? (toolsOf(reply).length ? "" : "Halo.");
		const usage: MockUsage = reply.usage ? { ...reply.usage } : { input: Math.ceil(raw.length / 4) + (path === "/v1/messages" ? 90 : 0), output: Math.ceil(text.length / 4) + 5 };
		usage.input += this.opts.hiddenInput?.[row.id] ?? 0;
		if (reply.error) {
			this.record(path, row.id, { input: 0, output: 0 }, false, 0, null);
			return this.json(res, reply.error.status, reply.error.body, { ...headers, ...reply.error.headers });
		}
		const { credits, floor } = this.charge(row, usage, true);
		// Nama di jawaban sengaja berbeda dari yang diminta.
		const served = `${row.id}-sg`;
		const events = path === "/v1/messages" ? messagesEvents(served, text, reply, usage) : path === "/v1/responses" ? responsesEvents(served, text, reply, usage) : chatEvents(served, text, reply, usage);
		// /v1/messages mengalirkan jawaban bila `stream` tidak diisi.
		const stream = body.stream === true || (path === "/v1/messages" && body.stream === undefined);
		if (!stream) {
			this.record(path, row.id, usage, true, credits, floor);
			return this.json(res, 200, path === "/v1/messages" ? wholeMessage(served, text, reply, usage) : path === "/v1/responses" ? wholeResponse(served, text, reply, usage) : wholeChat(served, text, reply, usage), headers);
		}
		res.writeHead(200, { "content-type": "text/event-stream", ...headers });
		res.write(": keep-alive\n\n: keep-alive\n\n");
		for (const [i, e] of (reply.burst ? [events.join("")] : events).entries()) {
			if (reply.cut && i === Math.floor(events.length / 2)) {
				await sleep(20);
				res.destroy();
				return;
			}
			res.write(e);
			if (reply.thinkMs && i === 0) await sleep(reply.thinkMs);
			if (reply.paceMs) await sleep(reply.paceMs);
			if (res.destroyed) return;
		}
		this.record(path, row.id, usage, true, credits, floor);
		res.end();
	}
}

function modelRow(m: CatalogRow) {
	return {
		id: m.id,
		object: "model",
		name: m.id,
		...(m.image && { kind: "image" }),
		capabilities: {
			vision: m.vision,
			pdf: m.pdf,
			audioInput: m.audio,
			videoInput: m.video,
			search: m.search,
			tools: !m.image,
			reasoning: m.thinking !== null,
			thinkingFormat: m.thinking,
			thinkingCanDisable: m.thinking === null ? null : !m.always,
			contextWindow: m.context,
			maxOutput: m.output,
		},
		context_window: m.context,
		max_input_tokens: m.context - m.output > 0 ? m.context - m.output : m.context,
		max_output_tokens: m.output,
		pricing: { unit: m.image ? "image" : "token", credits: m.credits },
	};
}

const sse = (data: unknown, event?: string) => `${event ? `event: ${event}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
const pieces = (s: string) => (s ? (s.match(/[\s\S]{1,12}/g) ?? []) : []);

function chatUsage(u: MockUsage) {
	return { prompt_tokens: u.input, completion_tokens: u.output, total_tokens: u.input + u.output, prompt_tokens_details: { cached_tokens: u.cacheRead ?? 0 } };
}
function chatEvents(model: string, text: string, r: MockReply, u: MockUsage): string[] {
	const chunk = (delta: unknown, finish: string | null = null, extra = {}) => sse({ id: "chatcmpl-mock", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra });
	return [
		chunk({ role: "assistant", content: "" }),
		...pieces(r.thinking ?? "").map((p) => chunk({ reasoning_content: p })),
		...pieces(text).map((p) => chunk({ content: p })),
		...toolsOf(r).map((t, index) => chunk({ tool_calls: [{ index, id: `call_${++toolCount}`, type: "function", function: { name: t.name, arguments: JSON.stringify(t.arguments) } }] })),
		chunk({}, toolsOf(r).length ? "tool_calls" : "stop", { usage: chatUsage(u) }),
		sse("[DONE]"),
	];
}
function wholeChat(model: string, text: string, _r: MockReply, u: MockUsage) {
	return { id: "chatcmpl-mock", object: "chat.completion", model, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: chatUsage(u) };
}

const messagesUsage = (u: MockUsage) => ({
	input_tokens: u.input - (u.cacheRead ?? 0) - (u.cacheWrite ?? 0),
	cache_read_input_tokens: u.cacheRead ?? 0,
	cache_creation_input_tokens: u.cacheWrite ?? 0,
	output_tokens: u.output,
});
function messagesEvents(model: string, text: string, r: MockReply, u: MockUsage): string[] {
	const out = [sse({ type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { ...messagesUsage(u), output_tokens: 1 } } }, "message_start")];
	let index = 0;
	if (text) {
		out.push(sse({ type: "content_block_start", index, content_block: { type: "text", text: "" } }, "content_block_start"));
		for (const p of pieces(text)) out.push(sse({ type: "content_block_delta", index, delta: { type: "text_delta", text: p } }, "content_block_delta"));
		out.push(sse({ type: "content_block_stop", index }, "content_block_stop"));
		index++;
	}
	for (const t of toolsOf(r)) {
		out.push(sse({ type: "content_block_start", index, content_block: { type: "tool_use", id: `toolu_${++toolCount}`, name: t.name, input: {} } }, "content_block_start"));
		out.push(sse({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(t.arguments) } }, "content_block_delta"));
		out.push(sse({ type: "content_block_stop", index }, "content_block_stop"));
		index++;
	}
	out.push(sse({ type: "message_delta", delta: { stop_reason: toolsOf(r).length ? "tool_use" : "end_turn" }, usage: { output_tokens: u.output } }, "message_delta"));
	out.push(sse({ type: "message_stop" }, "message_stop"));
	return out;
}
function wholeMessage(model: string, text: string, _r: MockReply, u: MockUsage) {
	return { id: "msg_mock", type: "message", role: "assistant", model, content: [{ type: "text", text }], stop_reason: "end_turn", usage: messagesUsage(u) };
}

const responsesUsage = (u: MockUsage) => ({ input_tokens: u.input, input_tokens_details: { cached_tokens: u.cacheRead ?? 0 }, output_tokens: u.output, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: u.input + u.output });
function outputItems(text: string, r: MockReply) {
	const annotations = (r.search ?? []).map((x) => ({ type: "url_citation", start_index: 0, end_index: 1, ...x }));
	return [
		...(r.thinking ? [{ id: "rs_1", type: "reasoning", summary: [{ type: "summary_text", text: r.thinking }] }] : []),
		...(r.search ? [{ id: "ws_1", type: "web_search_call", status: "completed", action: { type: "search", query: "q" } }] : []),
		...(text ? [{ id: "msg_1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations }] }] : []),
		...toolsOf(r).map((t) => ({ id: `fc_${++toolCount}`, type: "function_call", call_id: `call_${toolCount}`, name: t.name, arguments: JSON.stringify(t.arguments), status: "completed" })),
	];
}
function wholeResponse(model: string, text: string, r: MockReply, u: MockUsage) {
	return { id: "resp_mock", object: "response", status: "completed", model, output: outputItems(text, r), usage: responsesUsage(u) };
}
function responsesEvents(model: string, text: string, r: MockReply, u: MockUsage): string[] {
	let n = 0;
	const ev = (type: string, rest: object) => sse({ type, sequence_number: n++, ...rest }, type);
	const letak = (i: number) => (r.indeks === "hilang" ? {} : { output_index: r.indeks === "nol" ? 0 : i });
	const out = [ev("response.created", { response: { id: "resp_mock", object: "response", status: "in_progress", model, output: [] } })];
	for (const [output_index, item] of outputItems(text, r).entries()) {
		if (item.type === "message") {
			out.push(ev("response.output_item.added", { output_index, item: { ...item, status: "in_progress", content: [] } }));
			out.push(ev("response.content_part.added", { output_index, item_id: item.id, content_index: 0, part: { type: "output_text", text: "", annotations: [] } }));
			for (const delta of pieces(text)) out.push(ev("response.output_text.delta", { ...letak(output_index), item_id: item.id, content_index: 0, delta }));
			out.push(ev("response.output_text.done", { output_index, item_id: item.id, content_index: 0, text }));
		} else if (item.type === "reasoning") {
			const letakPikir = { item_id: item.id, ...letak(output_index), summary_index: 0 };
			out.push(ev("response.output_item.added", { output_index, item: { ...item, summary: [] } }));
			out.push(ev("response.reasoning_summary_part.added", { ...letakPikir, part: { type: "summary_text", text: "" } }));
			out.push(ev("response.reasoning_summary_text.delta", { ...letakPikir, delta: r.thinking }));
			out.push(ev("response.reasoning_summary_text.done", { ...letakPikir, text: r.thinking }));
			out.push(ev("response.reasoning_summary_part.done", { ...letakPikir, part: { type: "summary_text", text: r.thinking } }));
		} else {
			const args = (item as { arguments: string }).arguments;
			out.push(ev("response.output_item.added", { output_index, item: { ...item, arguments: "", status: "in_progress" } }));
			for (const delta of pieces(args)) out.push(ev("response.function_call_arguments.delta", { ...letak(output_index), item_id: item.id, delta }));
			out.push(ev("response.function_call_arguments.done", { output_index, item_id: item.id, arguments: args }));
		}
		out.push(ev("response.output_item.done", { output_index, item }));
	}
	out.push(ev("response.completed", { response: wholeResponse(model, text, r, u) }));
	return out;
}
