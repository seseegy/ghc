/**
 * Katalog model GripHub: kemampuan dari `/v1/models`, tarif dari `/api/user-usage`, kesehatan dari
 * `/api/portal/model-status`. "Tidak disebut" tetap tidak diketahui, tidak pernah dianggap ada.
 */

import type { RouterClient } from "./client.ts";
import { breakEvenTokens, creditsPerUnit, floorOf, lookup, type PriceBook } from "./pricing.ts";
import { isObject, readStore, type StoreProblem, type StoreSpec, updateStore } from "./storage.ts";

export type Endpoint = "messages" | "responses" | "chat" | "images";
export type Thinking = "off" | "low" | "medium" | "high" | "max";
export type Health = "up" | "degraded" | "down" | "quiet" | "unknown";

export interface ModelInfo {
	id: string;
	name: string;
	endpoint: Endpoint;
	vision?: boolean;
	pdf?: boolean;
	tools?: boolean;
	search?: boolean;
	reasoning: boolean;
	/** Router tidak menyebut apakah model ini berpikir. */
	reasoningUnknown?: true;
	thinkingFormat?: string;
	/** false: model selalu berpikir, jadi "Mati" tidak ditawarkan. */
	canDisableThinking?: boolean;
	/** Yang benar-benar bisa dikirim: terkecil dari jendela konteks dan batas masukan. */
	contextWindow?: number;
	maxOutput?: number;
}

export interface HealthInfo {
	state: Health;
	successRate?: number;
	ttftMs?: number;
	tokensPerSecond?: number;
}

export interface CatalogEntry extends ModelInfo {
	credits?: number;
	floor?: number;
	breakEven?: number;
	perImage?: true;
	stock?: string;
	health: HealthInfo;
	/** Router menyatakan model ini mati, lewat salah satu dari dua sumber status. */
	down: boolean;
}

export function endpointFor(id: string, kind?: string): Endpoint {
	if (kind === "image") return "images";
	const bare = id.trim().toLowerCase().replace(/^.*\//, "");
	if (bare.startsWith("claude")) return "messages";
	if (bare.startsWith("gpt") || /^o\d/.test(bare)) return "responses";
	return "chat";
}

const posInt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);
const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
const least = (...v: (number | undefined)[]) => {
	const known = v.filter((n): n is number => n !== undefined);
	return known.length ? Math.min(...known) : undefined;
};
const without = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Nama kemampuan di endpoint yang menuliskannya sebagai daftar, bukan objek. Setiap penyedia punya ejaannya sendiri. */
const CAPS = {
	vision: ["vision", "image", "images", "image_input", "vision_input"],
	pdf: ["pdf", "file", "files", "pdf_input", "file_input"],
	reasoning: ["reasoning", "thinking", "extended_thinking"],
	tools: ["tool_calling", "tool_call", "tool_calls", "tool_use", "tools", "function_calling", "function_call", "functions"],
	search: ["search", "web_search", "web"],
};

/**
 * Kemampuan dari endpoint OpenAI-compatible: `capabilities` (GripHub) atau bentuk OpenRouter yang dipakai gateway
 * lain — `architecture.input_modalities`, `supports_vision`, `top_provider`, `kiro.effort_levels`. Yang tidak disebut
 * tetap `undefined`.
 */
function extras(m: any) {
	const c: any = isObject(m?.capabilities) ? m.capabilities : {};
	const caps: string[] | null = Array.isArray(m?.capabilities) ? m.capabilities.map((x: unknown) => String(x).trim().toLowerCase().replace(/[\s-]+/g, "_")) : null;
	const has = (names: string[]) => caps?.some((x) => names.includes(x)) ?? false;
	// Daftar yang tidak menyebut satu pun kemampuan yang dikenal (kosong, atau hanya "chat") tidak menyatakan apa-apa.
	const listed = Object.values(CAPS).some(has);
	const said = (names: string[]) => (has(names) ? true : listed ? false : undefined);
	const top: any = isObject(m?.top_provider) ? m.top_provider : {};
	const kiro: any = isObject(m?.kiro) ? m.kiro : {};
	const inputs: string[] = Array.isArray(m?.architecture?.input_modalities) ? m.architecture.input_modalities.map((x: unknown) => String(x).toLowerCase()) : [];
	const kiroEfforts = Array.isArray(kiro.effort_levels) ? kiro.effort_levels.map((x: unknown) => String(x).toLowerCase()) : null;
	return {
		c,
		top,
		vision: bool(c.vision) ?? bool(m?.supports_vision) ?? (has(CAPS.vision) ? true : inputs.length ? inputs.includes("image") : said(CAPS.vision)),
		pdf: bool(c.pdf) ?? (has(CAPS.pdf) ? true : inputs.length ? inputs.includes("file") || inputs.includes("pdf") : said(CAPS.pdf)),
		// Daftar effort yang kosong tetap pernyataan: model itu tidak menawarkan tingkat berpikir.
		reasoning: typeof c.reasoning === "boolean" ? c.reasoning : (bool(m?.supports_reasoning) ?? (kiroEfforts ? kiroEfforts.length > 0 : said(CAPS.reasoning))),
		tools: bool(c.tools) ?? said(CAPS.tools),
		search: bool(c.search) ?? said(CAPS.search),
		canDisableThinking: bool(c.thinkingCanDisable) ?? (kiroEfforts?.length ? kiroEfforts.includes("none") : undefined),
	};
}

export function parseModels(body: any): ModelInfo[] {
	const items: any[] = Array.isArray(body?.data) ? body.data : [];
	const out: ModelInfo[] = [];
	for (const m of items) {
		const id = typeof m?.id === "string" ? m.id.trim() : "";
		if (!id) continue;
		const kind = typeof m.kind === "string" ? m.kind.toLowerCase() : undefined;
		if (kind === "video" || kind === "embedding" || kind === "audio") continue;
		const x = extras(m);
		out.push(
			without<ModelInfo>({
				id,
				name: (typeof m.display_name === "string" && m.display_name) || (typeof m.name === "string" && m.name) || id,
				endpoint: endpointFor(id, kind),
				vision: x.vision,
				pdf: x.pdf,
				tools: x.tools,
				search: x.search,
				reasoning: x.reasoning === true,
				reasoningUnknown: x.reasoning === undefined ? true : undefined,
				thinkingFormat: typeof x.c.thinkingFormat === "string" ? x.c.thinkingFormat : undefined,
				canDisableThinking: x.canDisableThinking,
				contextWindow: least(
					posInt(m.context_window),
					posInt(x.c.contextWindow),
					posInt(m.context_length),
					posInt(m.max_context_length),
					posInt(x.top.context_length),
					posInt(m.max_input_tokens),
					posInt(m.max_prompt_tokens),
				),
				maxOutput: posInt(m.max_output_tokens) ?? posInt(m.max_completion_tokens) ?? posInt(x.top.max_completion_tokens) ?? posInt(x.c.maxOutput),
			} as ModelInfo),
		);
	}
	return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Tingkat berpikir yang boleh ditawarkan. Pilihan yang akan ditolak router tidak ditampilkan sejak awal. */
export function thinkingLevels(m: ModelInfo): Thinking[] {
	if (!m.reasoning) return ["off"];
	const levels: Thinking[] = ["low", "medium", "high", "max"];
	return m.canDisableThinking === false ? levels : ["off", ...levels];
}

/** `idle` (tidak ada pemakaian) baru muncul di router sekarang dan diperlakukan seperti `quiet`. */
export function healthState(v: unknown): Health {
	if (v === "up" || v === "degraded" || v === "down" || v === "quiet") return v;
	return v === "idle" ? "quiet" : "unknown";
}

export function parseHealth(body: any, window: string): Record<string, HealthInfo> {
	// Jendela yang tidak dikenal dijawab 200 dengan data jendela lain; jawaban seperti itu ditolak.
	if (body?.window !== window || !Array.isArray(body.models)) throw new Error("unexpected /api/portal/model-status response");
	const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
	const out: Record<string, HealthInfo> = {};
	for (const m of body.models) {
		if (typeof m?.model !== "string") continue;
		out[m.model] = without<HealthInfo>({
			state: healthState(m.state),
			successRate: n(m.recentSuccessRate) ?? n(m.successRate),
			ttftMs: n(m.ttftP50Ms),
			tokensPerSecond: n(m.tokensPerSecond),
		} as HealthInfo);
	}
	return out;
}

export function parseRank(body: any): Record<string, number> {
	const rows: any[] = Array.isArray(body?.rows) ? body.rows : [];
	const out: Record<string, number> = {};
	// Tanpa jumlah permintaan, urutan barisnya sendiri adalah peringkatnya.
	for (const [i, r] of rows.entries()) if (typeof r?.model === "string" && r.model) out[r.model] = typeof r.requests === "number" && Number.isFinite(r.requests) ? r.requests : rows.length - i;
	return out;
}

export function catalog(models: ModelInfo[], book: PriceBook, modelUp: Record<string, boolean>, health: Record<string, HealthInfo>, now?: number): CatalogEntry[] {
	return models.map((m) => {
		const rate = lookup(book.rates, m.id);
		const h = lookup(health, m.id) ?? { state: "unknown" as const };
		return without<CatalogEntry>({
			...m,
			...(rate && { credits: creditsPerUnit(rate, now) }),
			floor: rate?.perImage ? undefined : floorOf(book, m.id),
			breakEven: breakEvenTokens(book, m.id, now) ?? undefined,
			perImage: rate?.perImage ? true : undefined,
			stock: rate?.stock,
			health: h,
			down: h.state === "down" || lookup(modelUp, m.id) === false,
		} as CatalogEntry);
	});
}

export interface ModelsCache {
	/** Pemakaian seluruh pengguna GripHub, untuk urutan terpopuler. */
	rank?: Record<string, number>;
	rankAt?: number;
	models: ModelInfo[];
	fetchedAt: number | null;
	health: Record<string, HealthInfo>;
	healthAt: number | null;
}

const DAY = 24 * 3_600_000;

const NOT_CHAT = /embed|whisper|transcri|\btts\b|tts-|dall-e|moderation|rerank/i;

export class ModelService {
	private readonly client: RouterClient;
	private readonly spec: StoreSpec<ModelsCache>;
	private cache: ModelsCache;

	constructor(client: RouterClient, file: string, onProblem?: (p: StoreProblem) => void) {
		this.client = client;
		this.spec = {
			file,
			version: 1,
			empty: () => ({ models: [], fetchedAt: null, health: {}, healthAt: null }),
			valid: (v) => isObject(v) && Array.isArray(v.models) && isObject(v.health),
			...(onProblem && { onProblem }),
		};
		this.cache = readStore(this.spec);
	}

	snapshot(): ModelsCache {
		return this.cache;
	}

	/** Daftar model; simpanan dipakai selama belum lewat [maxAgeMs] (bawaan sehari). */
	async refresh(maxAgeMs = DAY): Promise<ModelInfo[]> {
		const now = this.client.now();
		if (this.cache.fetchedAt !== null && this.cache.models.length && now - this.cache.fetchedAt < maxAgeMs) return this.cache.models;
		const parsed = parseModels(await this.client.get("/v1/models"));
		// Endpoint khusus diperlakukan sebagai OpenAI-compatible: semua model lewat chat completions.
		// Daftar OpenAI-compatible mencampur model yang tidak bisa dipakai chat tanpa menandainya.
		const models = this.client.isCustom() ? parsed.filter((m) => !NOT_CHAT.test(m.id)).map((m) => ({ ...m, endpoint: "chat" as Endpoint })) : parsed;
		// Daftar kosong hampir pasti gangguan: jangan menghapus daftar yang masih baik.
		if (!models.length) throw new Error("the router returned no models");
		this.cache = await updateStore(this.spec, (c) => ({ ...c, models, fetchedAt: now }));
		return models;
	}

	/** Model yang paling sering dipakai di GripHub. Tidak butuh kunci. */
	async refreshRank(maxAgeMs = DAY): Promise<Record<string, number>> {
		const now = this.client.now();
		if (this.client.isCustom()) return this.cache.rank ?? {};
		if (this.cache.rank && this.cache.rankAt !== undefined && now - this.cache.rankAt < maxAgeMs) return this.cache.rank;
		const rank = parseRank(await this.client.get("/api/public/model-rank", false));
		this.cache = await updateStore(this.spec, (c) => ({ ...c, rank, rankAt: now }));
		return rank;
	}

	async refreshHealth(maxAgeMs = 5 * 60_000): Promise<Record<string, HealthInfo>> {
		const now = this.client.now();
		if (this.client.isCustom()) return this.cache.health;
		if (this.cache.healthAt !== null && now - this.cache.healthAt < maxAgeMs) return this.cache.health;
		const health = parseHealth(await this.client.get("/api/portal/model-status?window=24h"), "24h");
		this.cache = await updateStore(this.spec, (c) => ({ ...c, health, healthAt: now }));
		return health;
	}
}
