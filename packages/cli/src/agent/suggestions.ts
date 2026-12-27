/**
 * Saran prompt lanjutan setelah agent selesai.
 *
 * - Saran dari aturan (gratis, selalu lebih dulu).
 * - Saran dari model lewat blok `<next>…</next>` di akhir jawaban (tanpa permintaan tambahan) atau `side()` `purpose: "suggest"`.
 * - Setiap saran dipindai `findSecrets`; yang memuat rahasia dibuang.
 * - Tidak pernah terkirim otomatis.
 */

import { findSecrets, plainText } from "@griphub-code/core";
import type { Lang } from "../text.ts";

export interface SuggestionItem {
	text: string;
	from: "rule" | "model";
}

const NEXT_BLOCK = /\s*<next>\s*([\s\S]*?)\s*<\/next>\s*$/i;
const ANY_NEXT_TAG = /<\/?next>/gi;

/** Membuang blok `<next>…</next>` dari teks jawaban dan mengambil 1–3 saran bersih yang bebas rahasia. */
export function parseNextBlock(raw: string): { clean: string; suggestions: string[] } {
	const match = NEXT_BLOCK.exec(raw);
	if (!match) {
		return { clean: raw.replace(ANY_NEXT_TAG, "").trimEnd(), suggestions: [] };
	}
	const clean = raw.slice(0, match.index).replace(ANY_NEXT_TAG, "").trimEnd();
	const lines = match[1]!
		.split("\n")
		.map((l) => plainText(l).replace(/^[-*•\d.)\s]+/, "").trim())
		.filter((l) => l.length >= 2 && l.length <= 160 && findSecrets(l).length === 0);
	return { clean, suggestions: [...new Set(lines)].slice(0, 3) };
}

/** Menghapus `<next>…</next>` dari teks untuk tampilan/ekspor tanpa menyimpan sarannya. */
export function stripNextBlock(raw: string): string {
	return parseNextBlock(raw).clean;
}

export interface SuggestionState {
	testsFailed?: boolean;
	changed?: boolean;
	planApproved?: boolean;
	quotaError?: boolean;
	aborted?: boolean;
}

export function ruleSuggestions(state: SuggestionState, lang: Lang): string[] {
	const id = lang === "id";
	const out: string[] = [];
	if (state.testsFailed) out.push(id ? "Perbaiki tes yang gagal" : "Fix the failing tests");
	if (state.quotaError) {
		out.push(id ? "Coba lagi" : "Retry");
		out.push(id ? "Kirim nanti setelah kuota pulih" : "Send later after quota resets");
	}
	if (state.aborted) out.push(id ? "Lanjutkan" : "Continue");
	if (state.planApproved) out.push(id ? "Kerjakan rencananya" : "Execute the plan");
	if (state.changed) {
		out.push(id ? "Tinjau perubahan" : "Review changes");
		out.push("Commit");
	}
	return out;
}

export function mergeSuggestions(rules: string[], model: string[], max = 3): SuggestionItem[] {
	const seen = new Set<string>();
	const out: SuggestionItem[] = [];
	const push = (text: string, from: "rule" | "model") => {
		const clean = plainText(text).trim();
		if (!clean || clean.length > 160 || findSecrets(clean).length > 0) return;
		const key = clean.toLowerCase();
		if (seen.has(key) || out.length >= max) return;
		seen.add(key);
		out.push({ text: clean, from });
	};
	for (const r of rules) push(r, "rule");
	for (const m of model) push(m, "model");
	return out;
}
