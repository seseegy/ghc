/**
 * Router Pintar: model termurah yang sanggup untuk setiap pesan. Dipilih di perangkat, tanpa memanggil model lain.
 *
 * Diadaptasi dari `agent/src/smartrouter.ts` di repo griphub (MIT). Kelas model tetap berdasarkan harga, sebagai pengganti
 * kemampuan. Yang berbeda: biaya dihitung untuk satu giliran penuh (jumlah permintaan × maks(minimum, tarif)), dari token
 * yang benar-benar pernah dihitung router, dan keluarga model yang tagihannya belum bisa dipercaya tidak dipilih sampai
 * pernah dipakai.
 */

import type { Ledger } from "./ledger.ts";
import type { CatalogEntry } from "./models.ts";
import { estimate, type PriceBook } from "./pricing.ts";

export type Level = 0 | 1 | 2;

export type RouteReason = "coding" | "heavy_words" | "very_long" | "long" | "code" | "long_chat" | "image" | "continued" | "raised" | "capped" | "below" | "cheapest";

export interface Signals {
	text: string;
	images: number;
	/** Token yang sudah ada di chat. */
	contextTokens: number;
}

const HEAVY_WORDS =
	/\b(refactor\w*|refaktor\w*|arsitektur|architecture|migrat\w*|migrasi|optimi[sz]\w*|optimal\w*|redesign|rancang\w*|debug\w*|security|keamanan|concurren\w*|race condition|deadlock|performance|performa|algorit\w*)\b/i;
const CODE = /```|\b(?:function|class|def|import|const|SELECT|public static)\b.*[({;=]|=>|Traceback|at [\w.$]+\(.*:\d+\)/;

export function classify(s: Signals): { level: Level; reasons: RouteReason[] } {
	// Coding mulai dari sedang: tool berarti beberapa permintaan dan perubahan nyata.
	let level = 1;
	const reasons: RouteReason[] = ["coding"];
	if (HEAVY_WORDS.test(s.text)) {
		level = 2;
		reasons.push("heavy_words");
	}
	if (s.text.length > 6_000) {
		level += 2;
		reasons.push("very_long");
	} else if (s.text.length > 1_500) {
		level++;
		reasons.push("long");
	} else if (CODE.test(s.text)) {
		level++;
		reasons.push("code");
	}
	if (s.contextTokens > 200_000) {
		level = Math.max(level, 2);
		reasons.push("long_chat");
	}
	if (s.images) reasons.push("image");
	return { level: Math.min(2, level) as Level, reasons };
}

/** Pesan pendek yang jelas hanya pertanyaan atau sapaan boleh memakai kelas ringan. */
const LIGHT = /^(?:hai|halo|hi|hello|terima kasih|makasih|thanks|ok(?:e|ay)?|siap|apa|siapa|kapan|di ?mana|berapa|what|who|when|where|how many|is|apakah)\b/i;
/** Diawali sapaan atau kata tanya, tetapi meminta sesuatu dikerjakan: "oke, perbaiki login-nya". */
const WORK =
	/\b(?:perbaik\w*|betulkan|benerin|ubah\w*|ganti\w*|buat(?:kan|in)?|bikin\w*|tambah\w*|hapus\w*|tulis\w*|kerja\w*|jalankan|pasang\w*|pindah\w*|rapi\w*|sesuaikan|implementasi\w*|commit|fix\w*|add|change|create|write|build|implement\w*|update|remove|rename|move|install|run|make)\b/i;
export const isLight = (s: Signals): boolean => s.text.length < 160 && LIGHT.test(s.text.trim()) && !HEAVY_WORDS.test(s.text) && !CODE.test(s.text) && !WORK.test(s.text) && !s.images && s.contextTokens < 60_000;

const GO = "ok(?:e|ay)?|ya|iya|yes|yep|sip|siap|gas+|boleh|setuju|silakan|lanjut(?:kan|in)?|terus(?:kan|in)?|kerjakan|do it|go(?: ahead| on)?|continue|proceed|dong|aja|saja|please|semua(?:nya)?|all";
const CONTINUES = new RegExp(`^(?:(?:${GO})[\\s,.!]*){1,6}$`, "i");
/** Hanya menyetujui atau menyuruh meneruskan: tingkat kesulitannya sama dengan pekerjaan sebelumnya. */
export const isContinuation = (text: string): boolean => CONTINUES.test(text.trim());

export type Rejection = "blocked" | "failed" | "down" | "stock" | "price" | "tools" | "context" | "vision" | "unproven" | "image_model";

export interface Need {
	tokens: number;
	vision: boolean;
	blocked: ReadonlySet<string>;
	/** Gagal di prompt ini. */
	failed: ReadonlySet<string>;
}

const OUT_OF_STOCK = /^(?:out|sold|empty|habis|unavailable)/i;

/** Tagihannya pernah jauh di atas yang dikirim, dan sebabnya belum diketahui (docs/temuan.md). */
export const needsProof = (m: CatalogEntry) => m.endpoint === "messages";

export function rejection(m: CatalogEntry, n: Need, ledger: Ledger): Rejection | null {
	if (m.endpoint === "images" || m.perImage) return "image_model";
	if (n.blocked.has(m.id)) return "blocked";
	if (n.failed.has(m.id)) return "failed";
	if (m.down || m.health.state === "down" || (m.health.successRate ?? 100) < 50) return "down";
	if (m.stock && OUT_OF_STOCK.test(m.stock)) return "stock";
	if (m.credits === undefined || m.floor === undefined) return "price";
	if (m.tools === false) return "tools";
	if (n.vision && m.vision !== true) return "vision";
	if ((m.contextWindow ?? 0) < Math.max(32_000, n.tokens * 1.25)) return "context";
	if (needsProof(m) && !ledger.known(m.id)) return "unproven";
	return null;
}

/** Batas harga antara kelas: sepertiga dari semua model chat, termasuk yang mati, supaya kelas tidak bergeser. */
export function priceBands(models: CatalogEntry[]): [number, number] {
	const prices = models.filter((m) => m.credits !== undefined && !m.perImage).map((m) => m.credits!).sort((a, b) => a - b);
	const at = (q: number) => prices[Math.min(prices.length - 1, Math.floor(q * prices.length))] ?? Number.POSITIVE_INFINITY;
	return [at(1 / 3), at(2 / 3)];
}

export const bandOf = (m: CatalogEntry, [a, b]: [number, number]): Level => ((m.credits ?? Number.POSITIVE_INFINITY) < a ? 0 : m.credits! < b ? 1 : 2);

const REQUESTS = [3, 6, 10];
const OUTPUT = [400, 900, 1_500];

/** Biaya satu giliran: perkiraan permintaan × maks(minimum, tarif × rata-rata konteks). */
export function turnEstimate(m: CatalogEntry, tokens: number, level: Level, book: PriceBook, ledger: Ledger, now?: number): number | null {
	const requests = ledger.requests(m.id) ?? REQUESTS[level]!;
	// Setiap permintaan membawa hasil tool dari yang sebelumnya, jadi rata-ratanya di atas konteks awal.
	const average = tokens + requests * 1_200;
	const one = estimate(book, m.id, { input: ledger.input(m.id, average), output: ledger.output(m.id, OUTPUT[level]!), cacheRead: 0, cacheWrite: 0 }, { ...(now !== undefined && { now }) });
	return one ? one.credits * requests : null;
}

export interface Choice {
	model: CatalogEntry;
	level: Level;
	band: Level;
	estimate: number;
	reasons: RouteReason[];
}

export type Selection = { ok: true; choice: Choice } | { ok: false; rejected: Partial<Record<Rejection, number>> };

/** Termurah di kelas yang diminta atau di atasnya. Bila tidak ada, yang terkuat dari kelas di bawahnya. */
export function select(models: CatalogEntry[], need: Need, level: Level, book: PriceBook, ledger: Ledger, now?: number): Selection {
	const rejected: Partial<Record<Rejection, number>> = {};
	const fit = models.filter((m) => {
		const why = rejection(m, need, ledger);
		if (why) rejected[why] = (rejected[why] ?? 0) + 1;
		return !why;
	});
	const bands = priceBands(models);
	const priced = fit.flatMap((m) => {
		const cost = turnEstimate(m, need.tokens, level, book, ledger, now);
		return cost === null ? [] : [{ m, band: bandOf(m, bands), cost, slow: m.health.state === "degraded" }];
	});
	if (!priced.length) return { ok: false, rejected };
	let pool = priced.filter((x) => x.band >= level);
	if (level === 2 && pool.some((x) => x.m.reasoning)) pool = pool.filter((x) => x.m.reasoning);
	const reasons: RouteReason[] = [];
	if (pool.length) reasons.push("cheapest");
	else {
		const top = Math.max(...priced.map((x) => x.band));
		pool = priced.filter((x) => x.band === top);
		reasons.push("below");
	}
	// Yang sedang lambat hanya dipakai bila tidak ada yang sehat.
	if (pool.some((x) => !x.slow)) pool = pool.filter((x) => !x.slow);
	const real = (x: (typeof pool)[number]) => x.cost / ledger.success(x.m.id);
	const best = pool.sort((a, b) => real(a) - real(b) || a.m.credits! - b.m.credits! || a.m.id.localeCompare(b.m.id))[0]!;
	return { ok: true, choice: { model: best.m, level, band: best.band, estimate: best.cost, reasons } };
}

// --- naik dan turun kelas -------------------------------------------------------------------------------------------

export interface RouterState {
	/** Kelas terendah untuk chat ini, naik setelah gagal. */
	floor: Level;
	/** Giliran berturut-turut tanpa kegagalan. */
	calm: number;
	last?: { model: string; band: Level; text: string; failed?: boolean; /** Kelas yang diminta pesan itu. */ level?: Level };
}

export const START: RouterState = { floor: 0, calm: 0 };
export const CALM_TURNS = 3;

const REBUKE =
	/^(salah(?!\s+(?:satu|seorang|sebuah|paham|ketik))|keliru|bukan(?: itu| begitu)|(?:masih|tetap) (?:salah|error|gagal|belum)|(?:tidak|gak|ga|nggak) (?:jalan|bekerja|berhasil|bener|benar)|wrong|that'?s (?:wrong|not (?:it|right|what))|not what i|still (?:wrong|broken|failing|not working)|(?:doesn'?t|didn'?t) work|try again|coba lagi|ulangi)\b/i;
const same = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/** Keadaan untuk pesan baru: gagal, diulang, atau dikoreksi menaikkan kelas; tiga giliran lancar menurunkannya. */
export function nextState(s: RouterState, text: string): RouterState {
	if (!s.last) return s;
	// "lanjut" dua kali bukan tanda gagal.
	if (s.last.failed || (same(s.last.text, text) && !isContinuation(text)) || REBUKE.test(text.trim())) return { ...s, floor: Math.min(2, Math.max(s.floor, s.last.band + 1)) as Level, calm: 0 };
	const calm = s.calm + 1;
	return calm >= CALM_TURNS && s.floor > 0 ? { ...s, floor: (s.floor - 1) as Level, calm: 0 } : { ...s, calm };
}
