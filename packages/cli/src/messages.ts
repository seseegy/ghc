/** Galat dan batas dalam kalimat: apa yang terjadi, apa yang aman, apa yang bisa dilakukan (rancangan 5.12). */

import { type BudgetCheck, type Rejection, type RouterError, WARN_AT } from "@griphub-code/core";
import { credits } from "./format.ts";
import { type Lang, TEXT } from "./text.ts";
import { visible } from "./policy-check.ts";
import { cleanPass, type TestOutcome } from "./agent/verify.ts";

export function errorText(e: RouterError, model: string, lang: Lang, custom = false): string {
	if (!custom) return routerText(e, model, lang);
	const own = TEXT[lang].error;
	if (e.kind === "credits_exhausted" && !e.code) return own.customCredits;
	if (e.kind === "forbidden") return own.customForbidden(e.message);
	// Kalimat yang lain sama, hanya lawan bicaranya bukan GripHub Router.
	const text = routerText(e, model, lang);
	return text.replace(/\bRouter\b/g, "Endpoint").replace(/\brouter\b/g, "endpoint");
}

function routerText(e: RouterError, model: string, lang: Lang): string {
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

/**
 * Batas baru yang ditawarkan: naik per [step], atau per batasnya sendiri bila itu lebih kecil. Naiknya sampai ada ruang
 * untuk permintaan berikutnya dan tidak langsung bertanya lagi di 90%, juga di chat lama yang pemakaiannya jauh di atas batas.
 */
export function raisedLimit(c: Exclude<BudgetCheck, { state: "ok" }>, step: number): number {
	const by = step > 0 ? Math.min(step, c.limit) : c.limit;
	const need = Math.max(c.used + c.next, c.used / WARN_AT);
	return c.limit + by * Math.max(1, Math.floor((need - c.limit) / by) + 1);
}

/** Di chat yang sudah lewat batas, selisih batasnya bukan ruang yang didapat, jadi hanya batas barunya yang disebut. */
export function raiseLabel(c: Exclude<BudgetCheck, { state: "ok" }>, to: number, lang: Lang): string {
	const t = TEXT[lang].budget;
	return c.used > c.limit ? t.raiseOver : t.raise(credits(to - c.limit, lang));
}

/** Kalimat saldo di kartu batas. Saldo yang habis sebelum batas barunya disebut, supaya tambahannya tidak terbaca sebagai saldo. */
export function balanceText(c: Exclude<BudgetCheck, { state: "ok" }>, to: number, balance: number, lang: Lang): string {
	const t = TEXT[lang].budget;
	return (balance < to - c.used ? t.balanceShort : t.balance)(credits(balance, lang));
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
