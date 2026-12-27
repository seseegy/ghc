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

/** Rentang kode (pagar ``` / ~~~ dan kode sebaris `...`) agar tag `<next>` di dalam kode tidak pernah dianggap blok saran. */
function codeRanges(text: string): Array<[number, number]> {
	const ranges: Array<[number, number]> = [];
	const fenceRe = /^([ \t]*)(`{3,}|~{3,})[^\n]*$/gm;
	let inFence: { char: string; len: number; start: number } | null = null;
	for (const m of text.matchAll(fenceRe)) {
		const mark = m[2]!;
		const pos = m.index ?? 0;
		const end = pos + m[0].length;
		if (!inFence) {
			inFence = { char: mark[0]!, len: mark.length, start: pos };
		} else if (mark[0] === inFence.char && mark.length >= inFence.len) {
			ranges.push([inFence.start, end]);
			inFence = null;
		}
	}
	if (inFence) ranges.push([inFence.start, text.length]);

	const inRanges = (p: number) => ranges.some(([a, b]) => p >= a && p < b);
	let i = 0;
	while (i < text.length) {
		if (text[i] === "`" && !inRanges(i)) {
			let j = i;
			while (j < text.length && text[j] === "`") j++;
			const ticks = j - i;
			let k = j;
			let closed = -1;
			while (k < text.length) {
				if (text[k] === "\n" && text[k + 1] === "\n") break;
				if (text[k] === "`") {
					let l = k;
					while (l < text.length && text[l] === "`") l++;
					if (l - k === ticks) {
						closed = l;
						break;
					}
					k = l;
					continue;
				}
				k++;
			}
			if (closed !== -1) {
				ranges.push([i, closed]);
				i = closed;
				continue;
			}
			i = j;
			continue;
		}
		i++;
	}
	return ranges;
}

function insideCode(pos: number, ranges: Array<[number, number]>): boolean {
	return ranges.some(([a, b]) => pos >= a && pos < b);
}

function findTrailingNext(
	raw: string,
	ranges: Array<[number, number]>,
	opts: { allowUnclosed?: boolean; stripBrokenTag?: boolean } = {},
): { start: number; inner: string; complete: boolean } | null {
	const lower = raw.toLowerCase();
	const openTag = "<next>";
	const closeTag = "</next>";
	let idx = lower.lastIndexOf(openTag);
	while (idx !== -1 && insideCode(idx, ranges)) {
		idx = lower.lastIndexOf(openTag, idx - 1);
	}
	if (idx === -1) return null;

	const openEnd = idx + openTag.length;
	const closeIdx = lower.indexOf(closeTag, openEnd);
	if (closeIdx !== -1 && !insideCode(closeIdx, ranges)) {
		const after = raw.slice(closeIdx + closeTag.length);
		if (/^\s*$/.test(after)) {
			return { start: idx, inner: raw.slice(openEnd, closeIdx), complete: true };
		}
		return null;
	}

	// Belum ditutup: dipakai saat streaming atau bila terlihat seperti blok rusak di ujung (awal baris / menempel tanda baca).
	if (opts.allowUnclosed) {
		const after = raw.slice(openEnd);
		if (!/\n\s*\n/.test(after)) return { start: idx, inner: after, complete: false };
		return null;
	}
	if (opts.stripBrokenTag) {
		const before = idx > 0 ? raw[idx - 1]! : "\n";
		const after = raw.slice(openEnd);
		const looksBroken = (before === "\n" || /^[.!?]$/.test(before)) && !/\n\s*\n/.test(after) && after.length > 0 && !/^\s/.test(after);
		if (looksBroken) return { start: idx, inner: after, complete: false };
	}
	return null;
}

function trimWsBefore(text: string, pos: number): number {
	let i = pos;
	while (i > 0 && /\s/.test(text[i - 1]!)) i--;
	return i;
}

/** Membuang blok `<next>…</next>` TERAKHIR di ujung jawaban dan mengambil 1–3 saran bersih yang bebas rahasia. */
export function parseNextBlock(raw: string): { clean: string; suggestions: string[] } {
	const ranges = codeRanges(raw);
	const found = findTrailingNext(raw, ranges, { allowUnclosed: false, stripBrokenTag: false });
	if (!found || !found.complete) {
		return { clean: raw.trimEnd(), suggestions: [] };
	}
	const clean = raw.slice(0, trimWsBefore(raw, found.start)).trimEnd();
	const lines = found.inner
		.split("\n")
		.map((l) => plainText(l).replace(/^[-*•\d.)\s]+/, "").trim())
		.filter((l) => l.length >= 2 && l.length <= 160 && findSecrets(l).length === 0);
	return { clean, suggestions: [...new Set(lines)].slice(0, 3) };
}

/** Menghapus blok `<next>…</next>` terakhir di ujung teks tanpa menyentuh penyebutan lain atau kode. */
export function stripNextBlock(raw: string, opts: { unclosed?: boolean } = {}): string {
	const ranges = codeRanges(raw);
	const found = findTrailingNext(raw, ranges, { allowUnclosed: opts.unclosed, stripBrokenTag: true });
	if (!found) return raw.trimEnd();
	return raw.slice(0, trimWsBefore(raw, found.start)).trimEnd();
}

/**
 * Prefiks aman untuk siaran langsung: menahan blok `<next>` terakhir (termasuk tag pembuka yang terbelah
 * di dua potongan, seperti `<ne` lalu `xt>`), tetapi membiarkan penyebutan di dalam kode atau teks biasa.
 */
export function safeStreamPrefix(raw: string): string {
	if (!raw) return "";
	const lower = raw.toLowerCase();
	const openTag = "<next>";
	const hasOpen = lower.lastIndexOf(openTag) !== -1;
	if (!hasOpen) {
		for (let len = openTag.length - 1; len >= 1; len--) {
			if (lower.endsWith(openTag.slice(0, len))) {
				const ranges = codeRanges(raw);
				const pos = raw.length - len;
				return insideCode(pos, ranges) ? raw : raw.slice(0, pos);
			}
		}
		return raw;
	}
	const ranges = codeRanges(raw);
	const found = findTrailingNext(raw, ranges, { allowUnclosed: true });
	if (found) {
		return raw.slice(0, trimWsBefore(raw, found.start));
	}
	for (let len = openTag.length - 1; len >= 1; len--) {
		const part = openTag.slice(0, len);
		if (lower.endsWith(part)) {
			const pos = raw.length - len;
			if (!insideCode(pos, ranges)) {
				return raw.slice(0, pos);
			}
		}
	}
	return raw;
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
