/**
 * Aturan tagihan GripHub Router. Murni: tidak membaca jaringan maupun disk.
 *
 *   kredit = maks(minimum model, tarif × (token masuk + token keluar) / 1 jt) × (1 − diskon tier)
 *
 * Token cache ikut dihitung penuh, minimum berlaku per permintaan, permintaan gagal gratis, gambar dihitung per gambar.
 * Diadaptasi dari `agent/src/router.ts` di repo griphub (MIT). Perbedaannya, sesuai inventaris bagian 3.9:
 *   - minimum diambil dari `floorCredits` milik server, lalu dari yang dipelajari di log. Tidak ada tabel bawaan;
 *   - tarif tanpa data server berarti "belum diketahui" (null), bukan angka lama yang terlalu murah;
 *   - tarif promo dari simpanan tidak dipakai lagi setelah promonya berakhir.
 */

export const RUPIAH_PER_CREDIT = 300;

export interface Rate {
	/** Kredit per 1 juta token, atau per gambar bila [perImage]. */
	credits: number;
	/** Minimum per permintaan menurut server. */
	floor?: number;
	/** Harga normal selama promo. */
	list?: number;
	promo?: string;
	promoEndsAt?: string;
	perImage?: boolean;
	name?: string;
	/** Seperti dikirim server. Artinya belum dipastikan pemilik router, jadi hanya ditampilkan, tidak dipakai menyaring. */
	stock?: string;
}

export interface Usage {
	/** Token masuk yang tidak dari cache. */
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}

export interface PriceBook {
	rates: Record<string, Rate>;
	/** Minimum yang dipelajari dari log permintaan. */
	learnedFloors: Record<string, number>;
	/** Pecahan: 0,05 = 5%. */
	discount: number;
	/** Kapan tarif diambil dari server; null bila belum pernah. */
	ratesAt: number | null;
}

export const EMPTY_BOOK: PriceBook = { rates: {}, learnedFloors: {}, discount: 0, ratesAt: null };

/**
 * Buku tarif nol untuk endpoint khusus: tagihannya ada di penyedia itu, bukan dalam kredit GripHub, jadi perkiraan biaya
 * tidak boleh menghalangi pemilihan model.
 */
export function freeBook(models: { id: string }[]): PriceBook {
	const rates: Record<string, Rate> = {};
	for (const m of models) rates[m.id] = { credits: 0, floor: 0 };
	return { rates, learnedFloors: {}, discount: 0, ratesAt: null };
}

export interface Estimate {
	credits: number;
	/** Tagihan naik ke minimum model. */
	floored: boolean;
	/** false bila server belum pernah menyebut minimum model ini: angkanya bisa terlalu rendah. */
	floorKnown: boolean;
}

const fold = (s: string) => s.trim().toLowerCase().replace(/[.\-_]/g, "");

/**
 * Pencarian yang memaklumi alias router (`claude-sonnet-5-alt`) dan beda pemisah. Bila dua entri berbeda sama-sama cocok,
 * hasilnya tidak ada: lebih baik "belum diketahui" daripada tarif model lain.
 */
export function lookup<T>(table: Record<string, T>, model: string): T | undefined {
	if (Object.hasOwn(table, model)) return table[model];
	for (const want of [fold(model), fold(model.replace(/-alt$/i, ""))]) {
		const hits = Object.keys(table).filter((k) => fold(k) === want);
		if (hits.length === 1) return table[hits[0]!];
		if (hits.length > 1) return undefined;
	}
	return undefined;
}

export function creditsPerUnit(rate: Rate, now = Date.now()): number {
	if (rate.list !== undefined && rate.promoEndsAt) {
		const end = Date.parse(rate.promoEndsAt);
		if (Number.isFinite(end) && now >= end) return rate.list;
	}
	return rate.credits;
}

export function floorOf(book: PriceBook, model: string): number | undefined {
	return lookup(book.rates, model)?.floor ?? lookup(book.learnedFloors, model);
}

export const totalTokens = (u: Usage) => u.input + u.output + u.cacheRead + u.cacheWrite;

/** Perkiraan tagihan satu permintaan, atau null bila tarifnya belum diketahui. */
export function estimate(book: PriceBook, model: string, u: Usage, opts: { ok?: boolean; images?: number; now?: number } = {}): Estimate | null {
	const floor = floorOf(book, model);
	if (opts.ok === false) return { credits: 0, floored: false, floorKnown: floor !== undefined };
	const rate = lookup(book.rates, model);
	if (!rate) return null;
	const unit = creditsPerUnit(rate, opts.now);
	const keep = 1 - book.discount;
	if (rate.perImage) return { credits: unit * (opts.images ?? 1) * keep, floored: false, floorKnown: true };
	const byTokens = (unit * totalTokens(u)) / 1_000_000;
	const floored = floor !== undefined && floor > byTokens;
	return { credits: (floored ? floor : byTokens) * keep, floored, floorKnown: floor !== undefined };
}

/** Jumlah token saat tarif menyamai minimum. Di bawahnya, mengecilkan konteks tidak menghemat apa pun. */
export function breakEvenTokens(book: PriceBook, model: string, now?: number): number | null {
	const rate = lookup(book.rates, model);
	const floor = floorOf(book, model);
	if (!rate || rate.perImage || floor === undefined) return null;
	const unit = creditsPerUnit(rate, now);
	return unit > 0 ? (floor / unit) * 1_000_000 : null;
}

/**
 * Biaya satu giliran: jumlah permintaan × maks(minimum, tarif × rata-rata konteks). Dasar pilihan Router Pintar.
 * [avgTokens] harus dari hitungan router untuk model itu, bukan hitungan lokal: lihat forecast.ts.
 */
export function turnCost(book: PriceBook, model: string, requests: number, avgTokens: number, now?: number): number | null {
	const one = estimate(book, model, { input: avgTokens, output: 0, cacheRead: 0, cacheWrite: 0 }, { ...(now !== undefined && { now }) });
	return one ? one.credits * requests : null;
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * `usage` dari ketiga format jawaban. OpenAI menghitung cache di dalam token masuk, Anthropic memisahkannya; di sini
 * keduanya dijadikan terpisah supaya tidak ada yang terhitung dua kali.
 */
export function usageOf(api: "messages" | "responses" | "chat", raw: any): Usage {
	if (api === "messages") {
		return {
			input: count(raw?.input_tokens),
			output: count(raw?.output_tokens),
			cacheRead: count(raw?.cache_read_input_tokens),
			cacheWrite: count(raw?.cache_creation_input_tokens),
		};
	}
	const [input, output, details] =
		api === "responses"
			? [count(raw?.input_tokens), count(raw?.output_tokens), raw?.input_tokens_details]
			: [count(raw?.prompt_tokens), count(raw?.completion_tokens), raw?.prompt_tokens_details];
	const cacheRead = Math.min(input, count(details?.cached_tokens));
	return { input: input - cacheRead, output, cacheRead, cacheWrite: 0 };
}

/** Kredit seperti di app: ≥100 bulat, ≥1 dua desimal, ≥0,01 tiga, di bawahnya empat; nol di belakang dibuang. */
export function formatCredits(n: number, lang: "id" | "en" = "id"): string {
	const abs = Math.abs(n);
	const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 3 : 4;
	return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
}
