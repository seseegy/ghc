/** Isi kartu usul otomasi, sama untuk terminal dan HP. */

import { credits, rupiah } from "./format.ts";
import { visible } from "./policy-check.ts";
import type { Proposal } from "./agent/propose.ts";
import { agentText, SCHEDULE, whenText } from "./schedule.ts";
import { type Lang, TEXT } from "./text.ts";
import { timesPerDay } from "@griphub-code/core";

const upper = (s: string) => s.replace(/^\p{Ll}/u, (x) => x.toUpperCase());

export interface ProposalText {
	name: string;
	/** Tugas untuk agent, utuh. */
	task: string | null;
	/** Perintah yang akan jalan tanpa ditanya, utuh. */
	command: string | null;
	facts: ([string, string] | [string, string, "warn"])[];
}

export function proposalText(p: Proposal, lang: Lang): ProposalText {
	const { row: r } = p;
	const t = TEXT[lang].automation;
	const s = SCHEDULE[lang];
	const times = r.when.kind === "once" ? 1 : timesPerDay(r.when);
	const limit: ProposalText["facts"][number] =
		r.only ? [t.row.limit, t.free] : p.most === null ? [t.row.limit, s.minutes(r.minutes)] : [t.row.limit, t.most(credits(r.credits, lang), credits(p.most, lang), rupiah(p.most), r.when.kind !== "once"), "warn"];
	return {
		name: visible(r.name),
		task: r.only ? null : r.text.split("\n").map(visible).join("\n"),
		command: r.check ? r.check.command.split("\n").map(visible).join("\n") : null,
		facts: [
			[t.row.when, upper(`${whenText(r.when, lang)}${times > 1 ? ` (${t.times(times)})` : ""}`)],
			...(r.check ? [[r.only ? t.row.tell : t.row.check, r.only ? s.ui.tells[r.check.on as "always"] : s.ui.checks[r.check.on as "ok"]] as [string, string]] : []),
			...(r.agent ? [[t.row.by, upper(agentText(r, lang))] as [string, string]] : []),
			limit,
			...(r.only ? [] : [[t.row.perm, t.perm[r.perm as "ask"]] as [string, string]]),
			...(r.allow.length ? [[t.row.allow, r.allow.map(visible).join("\n")] as [string, string]] : []),
		],
	};
}
