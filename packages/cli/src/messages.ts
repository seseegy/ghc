/** Galat dan batas dalam kalimat: apa yang terjadi, apa yang aman, apa yang bisa dilakukan (rancangan 5.12). */

import type { BudgetCheck, Rejection, RouterError } from "@griphub-code/core";
import { credits } from "./format.ts";
import { type Lang, TEXT } from "./text.ts";

export function errorText(e: RouterError, model: string, lang: Lang): string {
	const t = TEXT[lang].error;
	if (e.code?.startsWith("limit_") || e.code === "max_turns") return e.code === "max_turns" ? TEXT[lang].stoppedBy.turns : e.message;
	switch (e.kind) {
		case "credits_exhausted":
			return t.credits;
		case "invalid_key":
			return t.key;
		case "network":
			return t.network;
		case "rate_limit":
			return t.rate;
		case "model_capacity":
			return t.capacity(model);
		case "context_too_long":
			return t.context(model);
		case "content_policy":
			return t.policy(model);
		case "not_found":
			return t.notFound(model);
		case "server":
			return t.server(model, e.status);
		case "aborted":
			return TEXT[lang].stopped;
		default:
			return t.request(e.message);
	}
}

export function limitText(c: Exclude<BudgetCheck, { state: "ok" }>, lang: Lang): string {
	const t = TEXT[lang].limit;
	const n = (v: number) => credits(v, lang);
	if (c.state === "over") return t.over(t.scope[c.scope], n(c.used), n(c.limit), n(c.next));
	return t.reached(t.scope[c.scope], n(c.used), n(c.limit));
}

export function noModelText(rejected: Partial<Record<Rejection, number>>, lang: Lang): string {
	const t = TEXT[lang];
	const why = (Object.entries(rejected) as [Rejection, number][])
		.filter(([k]) => k !== "image_model")
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([k, n]) => `${n} ${t.rejected[k]}`);
	return t.noModelFits(why.join(", "));
}
