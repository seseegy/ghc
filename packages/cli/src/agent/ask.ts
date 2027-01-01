/** Pertanyaan agent kepada pengguna: bentuknya, dan jawabannya sebagai teks untuk model. Sama untuk terminal dan HP. */

import { plainText } from "@griphub-code/core";

export const MAX_QUESTIONS = 10;
export const MAX_CHOICES = 5;
/** Lebih dari ini dalam satu giliran berarti agent bertanya, bukan bekerja. */
export const MAX_ASKS = 100;

export interface AskChoice {
	label: string;
	description: string;
	/** Disarankan agent. Tampil pertama, tetapi tidak pernah dipilih otomatis. */
	recommended?: true;
}

export interface AskQuestion {
	question: string;
	/** Judul pendek. */
	header: string;
	options: AskChoice[];
	multiple: boolean;
}

/** Jawaban satu pertanyaan: nomor pilihannya, tulisan sendiri, atau keduanya. Kosong berarti dilewati. */
export interface AskPick {
	picked: number[];
	own?: string;
}

/** [said]: satu tulisan untuk semua pertanyaan, dari app yang belum mengenal kartu ini. Null: tidak dijawab. */
export type AskAnswer = { answers: AskPick[] } | { said: string } | null;

/** Yang tersimpan di riwayat chat. */
export interface Asked {
	asked: { q: string; a: string[]; own?: string }[];
	said?: string;
	/** Dibatalkan tanpa jawaban. */
	none?: true;
	/** Tidak dijawab sampai waktunya habis, jadi yang disarankan dipakai. Hanya di jadwal yang memintanya. */
	auto?: true;
}

const line = (v: unknown, max: number) => plainText(String(v ?? "")).replace(/\s+/g, " ").trim().slice(0, max);

function listOf(raw: unknown): unknown[] {
	if (typeof raw === "string") {
		try {
			return listOf(JSON.parse(raw));
		} catch {
			return [];
		}
	}
	if (Array.isArray(raw)) return raw;
	return raw && typeof raw === "object" ? [raw] : [];
}

/** Memaklumi bentuk yang sering salah (teks JSON, pilihan berupa teks saja) sebelum skemanya diperiksa. */
export function looseQuestions(raw: unknown): unknown[] {
	const flag = (v: unknown) => v === true || v === "true";
	return listOf(raw).map((item) => {
		const o: any = item && typeof item === "object" ? item : { question: item };
		return {
			question: String(o.question ?? o.text ?? ""),
			...(o.header != null && { header: String(o.header) }),
			options: listOf(o.options ?? o.choices).map((x: any) => (x && typeof x === "object" ? { label: String(x.label ?? ""), description: String(x.description ?? ""), ...(flag(x.recommended) && { recommended: true }) } : { label: String(x), description: "" })),
			...(o.multiple != null && { multiple: flag(o.multiple) }),
		};
	});
}

/** Membaca pertanyaannya, atau mengembalikan alasan penolakan untuk model. */
export function parseQuestions(raw: unknown): AskQuestion[] | string {
	const all = listOf(raw);
	if (!all.length) return "Refused: send at least one question, each with 2 to 5 options.";
	if (all.length > MAX_QUESTIONS) return `Refused: ${all.length} questions are too many, at most ${MAX_QUESTIONS} in one call. Nothing was shown to the user. Keep only the ones whose answer changes the result, or split them.`;
	const out: AskQuestion[] = [];
	for (const [i, item] of all.entries()) {
		const o: any = item && typeof item === "object" ? item : {};
		const at = `question ${i + 1}`;
		const question = plainText(String(o.question ?? o.text ?? "")).trim().slice(0, 1_000);
		if (!question) return `Refused: ${at} has no text.`;
		const seen = new Set<string>();
		const options = listOf(o.options).flatMap((x: any): AskChoice[] => {
			const label = line(typeof x === "object" ? x?.label : x, 120);
			if (!label || seen.has(label)) return [];
			seen.add(label);
			return [{ label, description: typeof x === "object" ? line(x?.description, 300) : "", ...(x?.recommended === true && { recommended: true as const }) }];
		});
		if (options.length < 2) return `Refused: ${at} needs at least 2 different options. The user can always write their own answer, so do not add an option for that.`;
		if (options.length > MAX_CHOICES) return `Refused: ${at} has ${options.length} options, at most ${MAX_CHOICES}. Keep the ones that differ most; the user can always write their own answer.`;
		// Yang disarankan di depan, tanpa mengubah urutan yang lain.
		options.sort((a, b) => Number(b.recommended ?? false) - Number(a.recommended ?? false));
		out.push({ question, header: line(o.header, 30), options, multiple: o.multiple === true || o.multiple === "true" });
	}
	return out;
}

export const answered = (p: AskPick | undefined): boolean => Boolean(p && (p.picked.length || p.own));

export function asked(questions: AskQuestion[], a: AskAnswer): Asked {
	const picks = a && "answers" in a ? a.answers : [];
	return {
		asked: questions.map((q, i) => {
			const p = picks[i];
			return { q: q.question, a: [...new Set(p?.picked ?? [])].sort((x, y) => x - y).flatMap((n) => q.options[n]?.label ?? []), ...(p?.own && { own: p.own }) };
		}),
		...(a && "said" in a && { said: a.said }),
		...(a === null && { none: true as const }),
	};
}

/** Yang disarankan agent, untuk jadwal yang tidak menunggu jawaban. */
export const suggested = (questions: AskQuestion[]): AskAnswer => ({ answers: questions.map((q) => ({ picked: q.options.flatMap((o, i) => (o.recommended ? [i] : [])).slice(0, q.multiple ? undefined : 1) })) });

/** Dibaca model. */
export function askResult(d: Asked): string {
	if (d.none) return "The user did not answer. Go on with the safest assumption and say in your reply what you assumed, or, if nothing useful can be done without an answer, stop and say what is blocking you. Do not ask the same thing again.";
	const list = d.asked.map((x, i) => `${i + 1}. ${x.q}`);
	if (d.said !== undefined) return `You asked:\n${list.join("\n")}\n\nThe user answered in their own words:\n${d.said}`;
	return `${d.auto ? "The user did not answer in time. This schedule says to go on with what you recommended:" : "The user answered:"}\n${d.asked.map((x, i) => [list[i], ...x.a.map((a) => `   - ${a}`), ...(x.own ? [`   - in their own words: ${x.own}`] : []), ...(x.a.length || x.own ? [] : ["   - (skipped: decide yourself and say what you assumed)"])].join("\n")).join("\n")}`;
}

export const isAsked = (v: any): v is Asked => Array.isArray(v?.asked);

/** Pertanyaan dan jawabannya sebagai baris tulisan, untuk riwayat dan ekspor. */
export function askedText(d: Asked, t: { name: string; none: string; skipped: string; auto: string }): string {
	if (d.said !== undefined || d.none) return [t.name, ...d.asked.map((x) => x.q), `→ ${d.said ?? t.none}`].join("\n");
	return [t.name, ...d.asked.flatMap((x) => [x.q, `→ ${[...x.a, ...(x.own ? [x.own] : [])].join(", ") || t.skipped}`]), ...(d.auto ? [`(${t.auto})`] : [])].join("\n");
}
