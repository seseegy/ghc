/** Galat dan batas dalam kalimat: apa yang terjadi, apa yang aman, apa yang bisa dilakukan (rancangan 5.12). */

import type { BudgetCheck, Rejection, RouterError } from "@griphub-code/core";
import { credits } from "./format.ts";
import { type Lang, TEXT } from "./text.ts";
import { visible } from "./policy-check.ts";
import { cleanPass, type TestOutcome } from "./agent/verify.ts";

export function errorText(e: RouterError, model: string, lang: Lang): string {
	const t = TEXT[lang].error;
	if (e.code?.startsWith("limit_") || e.code === "max_turns") return e.code === "max_turns" ? TEXT[lang].stoppedBy.turns : e.message;
	switch (e.kind) {
		case "credits_exhausted":
			return e.code === "key_limit" ? t.keyLimit : t.credits;
		case "invalid_key":
			return t.key;
		case "forbidden":
			return t.forbidden(e.recovery === "switch_model" ? model : "", e.message);
		case "network":
			return e.code === "timeout" ? t.timeout : t.network;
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

/** Batas baru yang ditawarkan: naik per [step], sampai benar-benar memberi ruang untuk permintaan berikutnya. */
export function raisedLimit(c: Exclude<BudgetCheck, { state: "ok" }>, step: number): number {
	const by = step > 0 ? step : c.limit;
	let to = c.limit + by;
	while (to <= c.used + c.next) to += by;
	return to;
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

/** `Tes lulus · npm test · 48 tes`. Tidak pernah menyebut lulus untuk yang tidak dijalankan. */
export function testLine(o: TestOutcome, lang: Lang): string {
	const t = TEXT[lang].tests;
	const n = o.counts;
	const flawed = o.status === "passed" && !cleanPass(o);
	return [
		flawed ? (o.redefined ? t.redefined : t.weakened) : t.status[o.status],
		o.command && visible(o.command),
		n && n.total > 0 && (n.failed ? t.failedOf(n.failed, n.total) : t.count(n.total - n.skipped, n.skipped)),
		o.byAgent && t.byAgent,
	].filter(Boolean).join(" · ");
}

/** Yang perlu diketahui tentang tesnya sendiri; kosong bila tidak ada yang berubah. */
export function testNotes(o: TestOutcome, lang: Lang): string[] {
	const t = TEXT[lang].tests;
	const s = o.shift;
	const out: string[] = [];
	const names = (files: string[]) => files.slice(0, 4).map(visible).join(", ") + (files.length > 4 ? ` +${files.length - 4}` : "");
	if (o.redefined && o.status !== "passed") out.push(t.redefined);
	if (s?.state === "weakened") {
		const lost = [s.tests && t.lostTests(s.tests), s.checks && t.lostChecks(s.checks), s.skips && t.newSkips(s.skips)].filter(Boolean).join(", ");
		out.push(s.files.length ? `${lost}: ${names(s.files)}` : lost);
	} else if (s?.state === "changed") out.push(t.changed(names(s.files)));
	else if (!s && o.status === "passed" && !o.byAgent) out.push(t.unknownShift);
	return out;
}
