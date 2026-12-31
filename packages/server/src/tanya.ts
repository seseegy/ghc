/**
 * Pertanyaan yang sedang terbuka di satu chat. Paling banyak satu, karena mesin menanyakannya berurutan. Jawaban pertama
 * yang tiba berlaku; sesudahnya semua perangkat diberi tahu siapa yang menjawab.
 */

import { type Card, cardSeen, HpError, type Question, type Server } from "@griphub-code/link/hp";
import type { QuestionKind } from "@griphub-code/link/hp";
import type { Lang } from "../../cli/src/text.ts";
import type { Settings } from "@griphub-code/core";
import type { EngineHost } from "../../cli/src/agent/engine.ts";
import type { AskPick } from "../../cli/src/agent/ask.ts";
import * as kartu from "./kartu.ts";
import { type Tanya, Tolak } from "./kartu.ts";

export interface By {
	device: string;
	name: string;
}

interface Terbuka {
	q: string;
	kind: QuestionKind;
	at: number;
	until?: number;
	cards: Record<Lang, Card>;
	seen: Set<string>;
	/** Mengembalikan nama jawabannya, bila bukan nama tombolnya. */
	take: (choice: string, note: string | undefined, answers: AskPick[] | undefined) => (lang: Lang) => string | null;
	stop: () => void;
	end: (value: any) => void;
}

export interface TanyaHost {
	/** Kartunya berbeda per bahasa. */
	opened: (q: { q: string; kind: QuestionKind; at: number; until?: number }, cards: Record<Lang, Card>) => void;
	closed: (m: (lang: Lang) => Omit<Server<"question.closed">, "t" | "chat">) => void;
	text: (code: "closed" | "changed" | "choice", lang: Lang) => string;
}

export class Pertanyaan {
	private readonly h: TanyaHost;
	private now: Terbuka | null = null;
	private count = 0;
	/** Paling lama pertanyaan berikutnya ditunggu; null berarti selamanya. */
	patience: number | null = null;
	private readonly mark: string;

	/** [mark]: awalan nomor pertanyaan, berbeda setiap kali prosesnya dibuka, supaya jawaban lama tidak pernah cocok. */
	constructor(h: TanyaHost, mark: string) {
		this.h = h;
		this.mark = mark;
	}

	get kind(): QuestionKind | null {
		return this.now?.kind ?? null;
	}

	/** Sejak kapan pertanyaannya terbuka. */
	get at(): number | null {
		return this.now?.at ?? null;
	}

	open(lang: Lang): Question | null {
		const o = this.now;
		return o && { q: o.q, kind: o.kind, at: o.at, ...(o.until && { until: o.until }), card: o.cards[lang] };
	}

	ask<T>(kind: QuestionKind, t: Tanya<T>, signal: AbortSignal | undefined): Promise<T> {
		if (signal?.aborted) return Promise.resolve(t.cut);
		// Mesin tidak pernah bertanya dua kali sekaligus; kalau terjadi, yang lama dijawab dengan yang paling aman.
		this.now?.stop();
		return new Promise<T>((done) => {
			const cards = { id: t.card("id"), en: t.card("en") };
			const q = `q_${this.mark}${++this.count}`;
			const end = (value: T) => {
				signal?.removeEventListener("abort", stop);
				this.now = null;
				done(value);
			};
			const stop = () => {
				if (this.now?.q !== q) return;
				end(t.cut);
				this.h.closed(() => ({ q, choice: null }));
			};
			const take: Terbuka["take"] = (choice, note, answers) => {
				const a = t.answer(choice, note, answers);
				end(a);
				return (lang) => t.said?.(a, lang) ?? null;
			};
			const at = Date.now();
			this.now = { q, kind, at, ...(this.patience !== null && { until: at + this.patience }), cards, seen: new Set([cardSeen(cards.id), cardSeen(cards.en)]), stop, end, take };
			signal?.addEventListener("abort", stop, { once: true });
			this.h.opened({ q, kind, at, ...(this.now.until && { until: this.now.until }) }, cards);
		});
	}

	/** Jawaban dari satu perangkat. Melempar [HpError] bila tidak bisa dipakai; pertanyaannya tetap terbuka. */
	answer(m: { q: string; choice: string; note?: string | undefined; answers?: AskPick[] | undefined; seen: string }, by: By, lang: Lang): void {
		const o = this.now;
		if (!o || o.q !== m.q) throw new HpError("closed", this.h.text("closed", lang));
		if (!o.seen.has(m.seen)) throw new HpError("changed", this.h.text("changed", lang), { question: this.open(lang) });
		const at = o.cards[lang].options.findIndex((x) => x.id === m.choice);
		const option = o.cards[lang].options[at];
		if (!option) throw new HpError("choice", this.h.text("choice", lang));
		if (option.note?.needed && !m.note?.trim() && !(o.kind === "ask" && m.answers)) throw new HpError("choice", option.note.title);
		let said: (lang: Lang) => string | null;
		try {
			said = o.take(m.choice, option.note ? m.note : undefined, m.answers);
		} catch (e) {
			if (e instanceof Tolak) throw new HpError("choice", e.say(lang));
			throw e;
		}
		this.h.closed((l) => ({ q: o.q, choice: m.choice, label: said(l) ?? o.cards[l].options[at]!.label, by }));
	}

	/** Menutup yang terbuka tanpa jawaban, misalnya saat dihentikan atau sudah dijawab di chat lain. */
	stop(): boolean {
		if (!this.now) return false;
		this.now.stop();
		return true;
	}

	/** Pengguna sudah memutuskan hal yang sama di chat lain. */
	settle(kind: QuestionKind, choice: string, value: unknown): void {
		const o = this.now;
		if (o?.kind !== kind || !o.cards.id.options.some((x) => x.id === choice)) return;
		o.end(value);
		this.h.closed(() => ({ q: o.q, choice }));
	}
}

export interface Isian {
	project: string;
	settings: () => Settings;
	model: () => string;
	balance: () => number | null;
}

/** Semua pertanyaan mesin, dijawab lewat [p]. */
export function questions(p: Pertanyaan, o: Isian): Omit<EngineHost, "event" | "errorText" | "limitText" | "termsText" | "noModelText"> {
	return {
		permission: (r, signal) => p.ask("permission", kartu.permission(r, o.project), signal),
		budget: (c, cheaper, signal) => p.ask("budget", kartu.budget(c, cheaper, o.settings()[c.scope === "session" ? "sessionLimit" : "dailyLimit"], o.balance()), signal),
		loop: (tool, input, signal) => p.ask("loop", kartu.loop(tool, input), signal),
		plan: (plan, signal) => p.ask("plan", kartu.plan(plan, o.settings().mode), signal),
		question: (all, signal) => p.ask("ask", kartu.ask(all), signal),
		site: (url, agent, signal) => p.ask("site", kartu.site(url, agent), signal),
		mcp: (r, signal) => p.ask("mcp", kartu.mcp(r), signal),
		secret: (kinds, where, signal) => p.ask("secret", kartu.secret(kinds, where), signal),
		vision: (reader, cost, images, signal) => p.ask("vision", kartu.vision(o.model(), reader, cost, images), signal),
		brake: (spent, average, signal) => p.ask("brake", kartu.brake(spent, average), signal),
		remember: (fact, scope, replaces, signal) => p.ask("remember", kartu.remember(fact, scope, replaces), signal),
		remind: (text, when, signal) => p.ask("remind", kartu.remind(text, when), signal),
		automation: (x, signal) => p.ask("automation", kartu.automation(x), signal),
		tests: (cmd, signal) => p.ask("tests", kartu.tests(cmd), signal),
		empty: (cheaper, signal) => p.ask("empty", kartu.empty(cheaper), signal),
	};
}
