/**
 * Galat GripHub Router dalam satu bentuk, beserta apa yang boleh dilakukan sesudahnya.
 *
 * Router memakai dua bentuk badan galat (`{"error":"teks","code":"…"}` dan `{"error":{message,type,code}}`), dan memakai
 * status 429 untuk dua hal berbeda: batas laju (tunggu) dan kuota model habis (pindah model).
 */

export type ErrorKind =
	| "rate_limit"
	| "model_capacity"
	| "credits_exhausted"
	| "invalid_key"
	| "forbidden"
	| "context_too_long"
	| "content_policy"
	| "bad_request"
	| "not_found"
	| "server"
	| "network"
	| "aborted";

/** Tindakan menurut bagian 7.6 rancangan. */
export type Recovery = "retry" | "wait" | "switch_model" | "stop";

export interface RouterError {
	kind: ErrorKind;
	recovery: Recovery;
	status?: number;
	/** Pesan dari router, sudah tanpa kunci. Untuk log dan detail, bukan teks utama ke pengguna. */
	message: string;
	code?: string;
	/** Berapa lama menunggu, bila router menyebutkannya. */
	waitMs?: number;
}

export class RouterFailure extends Error {
	readonly info: RouterError;
	constructor(info: RouterError) {
		super(info.message);
		this.name = "RouterFailure";
		this.info = info;
	}
}

export const MAX_RETRIES = 3;

const RECOVERY: Record<ErrorKind, Recovery> = {
	rate_limit: "wait",
	model_capacity: "switch_model",
	credits_exhausted: "stop",
	invalid_key: "stop",
	forbidden: "stop",
	context_too_long: "stop",
	content_policy: "stop",
	bad_request: "stop",
	not_found: "stop",
	server: "retry",
	network: "retry",
	aborted: "stop",
};

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Kunci dan token yang ikut tercetak di pesan galat tidak boleh sampai ke log atau layar. */
export function redactKeys(s: string): string {
	return s.replace(/\bBearer\s+\S+/gi, "Bearer ***").replace(/\b(sk|gh[pousr]|key|grip(?:hub)?)[-_][A-Za-z0-9_-]{8,}/gi, "$1-***");
}

export function parseErrorBody(body: string): { message?: string; code?: string; type?: string } {
	let json: any;
	try {
		json = JSON.parse(body);
	} catch {
		const plain = body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
		return plain ? { message: plain.slice(0, 300) } : {};
	}
	const e = json?.error;
	const message = text(e) ?? text(e?.message) ?? text(json?.message);
	const code = text(json?.code) ?? text(e?.code);
	const type = text(e?.type) ?? text(json?.type);
	return { ...(message && { message }), ...(code && { code }), ...(type && { type }) };
}

type HeaderSource = { get(name: string): string | null } | Record<string, string | undefined>;
const header = (h: HeaderSource | undefined, name: string): string | undefined => {
	if (!h) return undefined;
	const v = typeof (h as any).get === "function" ? (h as Headers).get(name) : (h as Record<string, string | undefined>)[name];
	return v ?? undefined;
};

export interface RateWindow {
	limit?: number;
	remaining?: number;
	/** Berapa lama lagi jendelanya diulang. */
	resetMs?: number;
}

/**
 * `x-ratelimit-reset` tidak dijelaskan satuannya di mana pun, jadi ketiga bentuk yang lazim dikenali: detik tersisa, detik
 * epoch, dan milidetik epoch. Hasilnya dibatasi satu menit, sepanjang jendela router (600 permintaan per 60 detik).
 */
export function parseRateHeaders(h: HeaderSource | undefined, now = Date.now()): RateWindow {
	const num = (name: string) => {
		const v = header(h, name);
		const n = v === undefined || v.trim() === "" ? Number.NaN : Number(v);
		return Number.isFinite(n) && n >= 0 ? n : undefined;
	};
	const limit = num("x-ratelimit-limit");
	const remaining = num("x-ratelimit-remaining");
	const reset = num("retry-after") ?? num("x-ratelimit-reset");
	const out: RateWindow = { ...(limit !== undefined && { limit }), ...(remaining !== undefined && { remaining }) };
	if (reset !== undefined) {
		const ms = reset > 1e12 ? reset - now : reset > 1e9 ? reset * 1000 - now : reset * 1000;
		out.resetMs = Math.min(60_000, Math.max(0, ms));
	}
	return out;
}

const CAPACITY = /out of quota|out_of_quota|no (?:available )?capacity|capacity|overloaded|model .*(?:unavailable|exhausted)/i;
// Belum ada contoh nyata dari router untuk saldo habis; status 402 dan kata-kata ini adalah dugaan (docs/temuan.md).
const CREDITS = /insufficient (?:credit|balance|fund)|not enough credit|(?:credits?|spend(?:ing)?|budget|key) (?:credit )?(?:limit |balance |quota )?(?:exhausted|exceeded|depleted|reached)|out of credits?|no credits|saldo/i;
/** Kunci sah, tetapi dibatasi: kunci dari portal bisa dibuat hanya untuk model tertentu. */
const DENIED = /not (?:allowed|permitted|enabled|authori[sz]ed|available)|no access|(?:access|permission) denied|forbidden|suspend|restricted|disabled/i;
/**
 * Isi yang melebihi konteks model, dalam kata-kata tiap provider di belakang router. Sebagian besar diambil dari
 * `packages/ai/src/provider-error.ts` di OpenCode (MIT, LICENSES/opencode-MIT.txt). Bila tidak dikenali di sini, pi tidak
 * pernah melihat teks aslinya, jadi chat berhenti alih-alih diringkas lalu dicoba lagi.
 */
const CONTEXT = [
	/context[ _](?:length|window|too)|maximum context|prompt is too long|too many tokens/i,
	/input is too long for (?:the )?(?:requested|selected) model|too large for the model'?s configured input limit/i,
	/(?:input tokens(?:\s*\([\d,]+\))?|which) exceeds? the model'?s? context limit|\bmodel context limit(?:\s+[\d,]+\s+tokens?)?\s+exceeded\b/i,
	/exceeded this model context window limit|exceeds the context window|exceeds (?:the )?(?:model'?s )?maximum context length/i,
	/input token count.*exceeds the maximum|number of input tokens exceeds maximum length|tokens in request more than max tokens allowed/i,
	/maximum prompt length is \d+|reduce the length of the messages|requested input length \d+ exceeds maximum input length/i,
	/exceeds (?:the )?maximum allowed input length of [\d,]+ tokens?|input(?: \(\d+ tokens\))? is longer than the model'?s context length/i,
	/exceeds the available context size|greater than the context length|`inputs` tokens \+ `max_new_tokens` must be <= \d+/i,
	/exceeded model token limit|context length is only \d+ tokens|input length.*exceeds.*context length|prompt (?:too long|exceeds max length|超长)/i,
	/too large for model with \d+ maximum context length|prompt has [\d,]+ tokens?, but the configured context size is [\d,]+ tokens?|range of input length should be/i,
	// Ditemukan sendiri: OpenAI Responses dan Anthropic Messages.
	/input tokens exceeds? the configured limit|exceeds? context limit/i,
];
/** Mirip kata-katanya, tetapi bukan konteks: meringkas tidak menolong, dan Bedrock memakai "too many tokens" untuk rate limit. */
const NOT_CONTEXT = /^(?:throttling error|service unavailable):|rate[ _]limit|too many requests|too many tokens(?: per (?:minute|hour|day)|, please wait)|max[_ ]tokens must be less than/i;
/** Jatah token per waktu atau per kunci: harus menunggu, dan meringkas chat hanya memakan kredit. */
const TOKEN_QUOTA = /\b(?:hourly|daily|weekly|monthly|per[ _-](?:min(?:ute)?|hour|day|week|month)|TP[MHD]|quota)\b|\bresets?\b|\b(?:this|your|api) (?:api )?(?:key|account|organi[sz]ation|project|plan)\b/i;
/** Dipakai untuk konteks dan juga untuk jatah, jadi hanya konteks bila status dan kata-kata lainnya tidak menunjuk ke jatah. */
const TOKEN_LIMIT = /token limit exceeded/i;
const isContext = (text: string, status: number) =>
	!NOT_CONTEXT.test(text) && (CONTEXT.some((p) => p.test(text)) || (TOKEN_LIMIT.test(text) && status !== 403 && status !== 429 && !TOKEN_QUOTA.test(text)));
const POLICY = /content[ _]policy|safety system/i;

export function classifyError(status: number, body: string, headers?: HeaderSource, now?: number): RouterError {
	const { message, code, type } = parseErrorBody(body);
	const all = [message, code, type].filter(Boolean).join(" ");
	let kind: ErrorKind;
	if (status === 401) kind = "invalid_key";
	else if (status === 402 || CREDITS.test(all)) kind = "credits_exhausted";
	else if (isContext(all, status) || status === 413) kind = "context_too_long";
	else if (POLICY.test(all)) kind = "content_policy";
	else if (status === 429 || status === 503 || status === 529) kind = CAPACITY.test(all) ? "model_capacity" : status === 429 ? "rate_limit" : "server";
	else if (status === 403) kind = DENIED.test(all) ? "forbidden" : "invalid_key";
	else if (status === 404) kind = "not_found";
	else if (status === 408 || status >= 500) kind = "server";
	else kind = "bad_request";
	// Hanya modelnya yang dilarang: model lain masih boleh dipakai.
	const other = kind === "forbidden" && /model/i.test(all) && !/suspend/i.test(all);
	const info: RouterError = { kind, recovery: other ? "switch_model" : RECOVERY[kind], status, message: redactKeys(message ?? `HTTP ${status}`) };
	if (code) info.code = code;
	// Kunci dengan batasnya sendiri bisa habis selagi saldo akunnya masih ada.
	if (kind === "credits_exhausted" && /\b(?:key|daily|spend(?:ing)?|budget)\b[^.]*\b(?:limit|quota)/i.test(all)) info.code = "key_limit";
	if (kind === "rate_limit") info.waitMs = parseRateHeaders(headers, now).resetMs ?? 10_000;
	return info;
}

export function classifyThrown(e: unknown): RouterError {
	if (e instanceof RouterFailure) return e.info;
	const name = (e as Error)?.name;
	const kind: ErrorKind = name === "AbortError" ? "aborted" : "network";
	const cause = (e as any)?.cause?.code;
	const message = redactKeys(String((e as Error)?.message ?? e));
	return { kind, recovery: RECOVERY[kind], message: cause ? `${message} (${cause})` : message, ...(name === "TimeoutError" && { code: "timeout" }) };
}

/** Jeda sebelum percobaan ke-[attempt] (mulai 1), atau null bila tidak boleh diulang. */
export function retryDelay(e: RouterError, attempt: number, random = Math.random): number | null {
	if (attempt > MAX_RETRIES) return null;
	if (e.recovery === "wait") return (e.waitMs ?? 10_000) + Math.round(random() * 500);
	if (e.recovery === "retry") return Math.round(1_000 * 2 ** (attempt - 1) * (0.75 + random() * 0.5));
	return null;
}
