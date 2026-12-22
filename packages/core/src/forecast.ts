/**
 * Perkiraan biaya *sebelum* permintaan dikirim, dasar batas kredit.
 *
 * Yang ditagih adalah token menurut router, dan itu bisa jauh di atas yang dikirim: router atau penyedianya dapat
 * menyisipkan instruksi sendiri. Pada uji nyata 22 Desember 2026, permintaan 40 token ke Claude Haiku 4.5 dihitung 20,7
 * ribu, dan permintaan 8,6 ribu token dihitung sampai 107 ribu (docs/temuan.md). Karena itu:
 *   - perkiraan memakai tambahan yang pernah terlihat untuk model itu;
 *   - batas yang dijanjikan ke pengguna hanya boleh memakai [requestCeiling], bukan perkiraan dikali cadangan.
 *
 * Belum cukup untuk konteks besar: tambahannya dianggap tetap, padahal di Haiku ikut membesar bersama isinya.
 */

import type { ModelInfo } from "./models.ts";
import { estimate, type PriceBook, totalTokens, type Usage } from "./pricing.ts";

const plain = (input: number, output: number): Usage => ({ input, output, cacheRead: 0, cacheWrite: 0 });

export class Forecast {
	private readonly extra = new Map<string, number>();

	/** [sent] adalah hitungan lokal untuk isi yang dikirim; [usage] adalah hitungan router untuk permintaan yang sama. */
	observe(model: string, sent: number, usage: Usage): void {
		const extra = Math.max(0, totalTokens(usage) - usage.output - sent);
		this.extra.set(model, Math.max(extra, this.extra.get(model) ?? 0));
	}

	/** Tambahan token terbesar yang pernah terlihat, atau undefined bila model ini belum pernah dipakai. */
	extraTokens(model: string): number | undefined {
		return this.extra.get(model);
	}

	/** Perkiraan terbaik; bisa terlewati. Null bila tarifnya belum diketahui. */
	credits(book: PriceBook, model: string, sent: number, output: number, now?: number): number | null {
		return estimate(book, model, plain(sent + (this.extra.get(model) ?? 0), output), { ...(now !== undefined && { now }) })?.credits ?? null;
	}
}

/**
 * Biaya satu permintaan yang tidak bisa dilewati selama router menegakkan batas konteks dan output modelnya. Jauh di
 * atas biaya biasa, tetapi hanya angka ini yang benar-benar batas. Tak hingga bila datanya tidak lengkap.
 */
export function requestCeiling(book: PriceBook, m: Pick<ModelInfo, "id" | "contextWindow" | "maxOutput">, now?: number): number {
	if (m.contextWindow === undefined || m.maxOutput === undefined) return Number.POSITIVE_INFINITY;
	const e = estimate(book, m.id, plain(m.contextWindow, m.maxOutput), { ...(now !== undefined && { now }) });
	return e?.floorKnown ? e.credits : Number.POSITIVE_INFINITY;
}
