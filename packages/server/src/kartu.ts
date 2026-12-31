/**
 * Semua pertanyaan sebagai kartu untuk HP. Kalimatnya sama dengan terminal. Isinya selalu utuh: yang disetujui harus
 * bisa dibaca seluruhnya, jadi perintah dan isi berkas tidak pernah dipotong di sini tanpa disebutkan.
 */

import { homedir } from "node:os";
import { basename } from "node:path";
import { type BudgetCheck, cleanFact, MAX_FACT, type MemoryScope, plainText, type Reason, type SecretKind, siteOf, type TestCommand, type TrustContent, type When } from "@griphub-code/core";
import type { Card, CardLine, CardOption } from "@griphub-code/link/hp";
import type { Proposal, ProposalAnswer } from "../../cli/src/agent/propose.ts";
import { proposalText } from "../../cli/src/proposal.ts";
import type { AskAnswer, AskPick, AskQuestion } from "../../cli/src/agent/ask.ts";
import type { BudgetAnswer, LoopAnswer, McpRequest, PermissionAnswer, PermissionRequest, PlanAnswer } from "../../cli/src/agent/engine.ts";
import type { TestAnswer } from "../../cli/src/agent/verify.ts";
import { credits } from "../../cli/src/format.ts";
import { balanceText, raisedLimit, raiseLabel } from "../../cli/src/messages.ts";
import { reasons, ruleText, visible } from "../../cli/src/policy-check.ts";
import { whenText } from "../../cli/src/schedule.ts";
import { agentLines, onlyAgents } from "../../cli/src/kinds.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import { TEKS } from "./teks.ts";

/** Satu pertanyaan: kartunya per bahasa, arti setiap pilihannya, dan jawaban bila diputus. */
export interface Tanya<T> {
	card: (lang: Lang) => Card;
	/** Melempar [Tolak] bila tulisannya tidak bisa dipakai. */
	answer: (choice: string, note: string | undefined, answers?: AskPick[]) => T;
	/** Nama jawabannya untuk perangkat lain, bila bukan nama tombolnya. */
	said?: (answer: T, lang: Lang) => string | null;
	cut: T;
}

/** Jawaban yang ditolak dengan alasan untuk pengguna; kartunya tetap terbuka. */
export class Tolak extends Error {
	readonly say: (lang: Lang) => string;
	constructor(say: (lang: Lang) => string) {
		super(say("id"));
		this.say = say;
	}
}

const MAX_LINES = 4_000;
const MAX_CHARS = 400_000;
/** Baris yang lebih panjang dipecah, bukan dipotong. */
const MAX_LINE = 20_000;

/** Tidak bisa dikembalikan dengan undo, jadi tombolnya ditahan. */
const LASTING = new Set<Reason>(["infra", "discards", "publishes", "database", "system", "outside_write", "upload", "processes", "remote_code"]);
const HOLD = new Set<Reason>([...LASTING, "deletes"]);

export const home = (path: string): string => {
	const h = homedir();
	return visible(path === h ? "~" : path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path);
};

const rows = (text: unknown, key: "code" | "add" | "del" | "dim"): CardLine[] =>
	plainText(String(text ?? "")).split("\n").flatMap((l) => (visible(l).match(new RegExp(`[^]{1,${MAX_LINE}}`, "g")) ?? [""]).map((x) => ({ [key]: x }) as CardLine));
const visibleLines = (s: string) => s.split("\n").map(visible).join("\n").slice(0, 1_000);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Yang tidak muat disebutkan jumlahnya, dan kartunya ditandai supaya tidak disetujui sambil lalu. */
function whole(lines: CardLine[], lang: Lang): CardLine[] {
	let [n, size] = [0, 0];
	while (n < lines.length && n < MAX_LINES && (size += JSON.stringify(lines[n]).length) < MAX_CHARS) n++;
	return n < lines.length ? [...lines.slice(0, n), { warn: TEKS[lang].card.more(lines.length - n) }] : lines;
}

function requested(r: PermissionRequest, project: string, lang: Lang): CardLine[] {
	const i: any = r.input;
	if (r.tool === "bash") return [...rows(i.command, "code"), { dim: TEKS[lang].card.at(home(project)) }];
	const path: CardLine = { path: visible(String(i.path ?? project)) };
	if (r.tool === "edit") {
		const edits: any[] = Array.isArray(i.edits) ? i.edits : [{ oldText: i.oldText, newText: i.newText }];
		return [path, ...edits.flatMap((e) => [...rows(e?.oldText, "del"), ...rows(e?.newText, "add")])];
	}
	if (r.tool === "write") return [path, ...rows(i.content, "add")];
	return [path];
}

export function permission(r: PermissionRequest, project: string): Tanya<PermissionAnswer> {
	const found = r.verdict.concerns.flatMap((u) => u.findings.map((f) => f.reason));
	const lasting = r.unsandboxed === true || r.noUndo !== undefined || found.some((f) => LASTING.has(f));
	const hold = lasting || found.some((f) => HOLD.has(f));
	const always = hold || r.noUndo || r.unsandboxed ? [] : r.verdict.always;
	return {
		cut: { choice: "stop" },
		answer: (choice, note) => (choice === "deny" ? { choice, ...(note?.trim() && { note: note.trim() }) } : ({ choice } as PermissionAnswer)),
		card: (lang) => {
			const all = TEXT[lang];
			const t = all.perm;
			const u = TEKS[lang].card;
			const what = r.background ? all.jobs.ask : r.tool === "bash" ? t.command : r.tool === "edit" || r.tool === "write" ? t.change : t.read;
			const why = r.verdict.concerns.length ? reasons(r.verdict.concerns, lang) : "";
			const effect = r.unsandboxed ? [all.sandbox.effect, why].filter(Boolean).join("; ") : why || all.changesFiles;
			return {
				title: r.agent === undefined ? what : `${all.agents.name} "${visible(r.agent)}" · ${what}`,
				tone: "warn",
				body: [
					...whole(requested(r, project, lang), lang),
					...(r.background ? [{ dim: all.jobs.askNote }] : []),
					...(r.noUndo ? [{ warn: r.noUndo === "huge" ? t.noUndoHuge : t.noUndo }] : []),
				],
				facts: [
					[t.effect, effect],
					...(r.reason ? [[t.reason, t.fromAgent(cut(visible(r.reason), 4_000))] as [string, string]] : []),
					...(lasting ? [[u.undo, u.noUndo, "warn"] as [string, string, "warn"]] : []),
				],
				options: [
					{ id: "once", label: t.once, main: true, ...(hold && { hold: true }) },
					...(always.length ? [{ id: "always", label: cut(t.always(always.map((x) => ruleText(x, lang)).join(" · ")).replace(/ {2,}/g, " "), 2_000) }] : []),
					{ id: "deny", label: t.deny, note: { title: t.denyTitle, hint: t.denyHint } },
					{ id: "stop", label: u.stop, stop: true },
				],
			};
		},
	};
}

export function budget(c: Exclude<BudgetCheck, { state: "ok" }>, cheaper: string | null, step: number, balance: number | null): Tanya<BudgetAnswer> {
	const to = raisedLimit(c, step);
	return {
		cut: { action: "stop" },
		answer: (choice) => (choice === "raise" ? { action: "raise", to } : { action: choice as "continue" | "cheaper" | "stop" }),
		card: (lang) => {
			const all = TEXT[lang];
			const t = all.budget;
			const n = (v: number) => credits(v, lang);
			return {
				title: t.title[c.state](all.limit.scope[c.scope]),
				tone: "warn",
				body: [{ text: t.body(n(c.used), n(c.limit)) + (balance === null ? "" : ` ${balanceText(c, to, balance, lang)}`) }, ...(c.state === "over" ? [{ text: t.next(n(c.next)) }] : [])],
				options: [
					{ id: "raise", label: raiseLabel(c, to, lang), detail: t.raiseTo(n(to)), main: true, unlock: true },
					...(c.state === "warn" ? [{ id: "continue", label: t.continue }] : []),
					...(cheaper ? [{ id: "cheaper", label: t.cheaper(visible(cheaper)) }] : []),
					{ id: "stop", label: t.stop, stop: true },
				],
			};
		},
	};
}

export function loop(tool: string, input: Record<string, unknown>): Tanya<LoopAnswer> {
	return {
		cut: { action: "stop" },
		answer: (choice, note) => (choice === "direct" ? { action: "direct", note: note!.trim() } : { action: choice as "continue" | "stop" }),
		card: (lang) => {
			const t = TEXT[lang].loop;
			return {
				title: t.title, tone: "warn",
				body: [{ text: t.body }, { code: visible(String(input.command ?? input.path ?? input.pattern ?? tool)) }],
				options: [{ id: "direct", label: t.direct, main: true, note: { title: TEKS[lang].card.direction, needed: true } }, { id: "continue", label: t.continue }, { id: "stop", label: t.stop, stop: true }],
			};
		},
	};
}

/** [mode]: mode yang dipakai setelah rencananya disetujui. */
export function plan(text: string, mode: "ask_all" | "ask_risky"): Tanya<PlanAnswer> {
	return {
		cut: { action: "exit" },
		answer: (choice, note) => (choice === "change" ? { action: "change", note: note!.trim() } : { action: choice as "run" | "exit" }),
		card: (lang) => {
			const all = TEXT[lang];
			const t = all.plan;
			return {
				title: t.title, body: text ? [{ md: plainText(text).trim() }] : [],
				options: [{ id: "run", label: t.run, detail: t.runDetail(all.mode[mode]), main: true }, { id: "change", label: t.change, note: { title: t.change, hint: t.changeHint, needed: true } }, { id: "exit", label: t.exit }],
			};
		},
	};
}

/**
 * Pertanyaan agent. Satu pertanyaan menjadi tombol biasa; lebih dari satu, atau yang boleh dipilih beberapa, dijawab
 * sekaligus lewat `answers`. App yang belum mengenalnya menjawab dengan satu tulisan.
 */
export function ask(all: AskQuestion[]): Tanya<AskAnswer> {
	const one = all.length === 1 && !all[0]!.multiple ? all[0]! : null;
	const bad = () => new Tolak((lang) => TEKS[lang].card.badAnswer);
	return {
		cut: null,
		answer: (choice, note, answers) => {
			const own = note?.trim();
			if (choice === "skip") return null;
			if (choice === "own") return { answers: [{ picked: [], own: own! }] };
			if (one) return { answers: [{ picked: [Number(choice.slice(1))] }] };
			if (!answers) return { said: own! };
			if (answers.length !== all.length) throw bad();
			return {
				answers: answers.map((p, i) => {
					const q = all[i]!;
					const mine = p.own?.trim();
					if (p.picked.some((n) => n >= q.options.length) || (!q.multiple && p.picked.length + Number(Boolean(mine)) > 1)) throw bad();
					return { picked: p.picked, ...(mine && { own: mine }) };
				}),
			};
		},
		said: (a, lang) => {
			if (a === null) return null;
			if ("said" in a) return cut(visible(a.said).replace(/\s+/g, " "), 200);
			const words = a.answers.flatMap((p, i) => [...p.picked.map((n) => all[i]!.options[n]!.label), ...(p.own ? [p.own] : [])]);
			return cut(visible(words.join(", ")).replace(/\s+/g, " "), 200) || TEXT[lang].question.skipped;
		},
		card: (lang) => {
			const t = TEXT[lang].question;
			const about = (o: AskQuestion["options"][number]) => [o.recommended ? t.recommended : "", visible(o.description)].filter(Boolean).join(" · ");
			const lines = (q: AskQuestion, lead = ""): CardLine[] => q.question.split("\n").map((l, n) => ({ text: (n ? "" : lead) + visible(l) }));
			return {
				title: t.name, tone: "warn",
				body: one ? lines(one) : all.flatMap((q, i) => [...lines(q, all.length > 1 ? `${i + 1}. ` : ""), ...(q.multiple ? [{ dim: t.pickMany }] : []), ...q.options.map((o) => ({ dim: `• ${visible(o.label)}${about(o) ? ` · ${about(o)}` : ""}` }))]),
				options: [
					...(one ? one.options.map((o, n): CardOption => ({ id: `o${n}`, label: visible(o.label), ...(about(o) && { detail: about(o) }) })) : []),
					one ? { id: "own", label: t.own, note: { title: visible(one.question.split("\n")[0]!).slice(0, 500), hint: t.ownHint, needed: true } } : { id: "send", label: TEKS[lang].card.answerAll, main: true, note: { title: TEKS[lang].card.answerAll, hint: t.ownHint, needed: true } },
					{ id: "skip", label: TEKS[lang].card.skip },
				],
				ask: all.map((q) => ({
					question: visibleLines(q.question), ...(q.header && { header: visible(q.header) }), ...(q.multiple && { multiple: true }),
					options: q.options.map((o) => ({ label: visible(o.label).slice(0, 200), ...(o.description && { detail: visible(o.description).slice(0, 500) }), ...(o.recommended && { recommended: true }) })),
				})),
			};
		},
	};
}

/** `!perintah` yang diketik pengguna di HP. Selalu ditahan: yang memegang HP-nya belum tentu pemiliknya. */
export function shell(command: string, silent: boolean, project: string): Tanya<boolean> {
	return {
		cut: false,
		answer: (choice) => choice === "run",
		card: (lang) => {
			const t = TEKS[lang].run;
			return {
				title: t.title, tone: "warn",
				body: [...whole(rows(command, "code"), lang), { path: TEKS[lang].card.at(home(project)) }, { text: t.body }, { dim: silent ? t.silent : t.seen }],
				options: [{ id: "run", label: t.yes, main: true, hold: true }, { id: "no", label: t.no }],
			};
		},
	};
}

const who = (agent: string | null, lang: Lang) => (agent === null ? "" : `${TEXT[lang].agents.name} "${visible(agent)}" · `);

export function site(url: string, agent: string | null): Tanya<"allow" | "deny" | "stop"> {
	return {
		cut: "stop",
		answer: (choice) => choice as "allow" | "deny" | "stop",
		card: (lang) => {
			const t = TEXT[lang].web;
			// Alamatnya utuh: yang dikirim ke situs itu adalah semua yang tertulis di sini.
			return { title: who(agent, lang) + t.askTitle(visible(siteOf(url))), body: [{ code: visible(url) }, { text: t.askBody }], options: [{ id: "allow", label: t.allow, main: true }, { id: "deny", label: t.deny }, { id: "stop", label: TEKS[lang].card.stop, stop: true }] };
		},
	};
}

export function mcp(r: McpRequest): Tanya<"once" | "always" | "deny" | "stop"> {
	return {
		cut: "stop",
		answer: (choice) => choice as "once" | "always" | "deny" | "stop",
		card: (lang) => {
			const all = TEXT[lang];
			const t = all.mcp;
			const body = Object.entries(r.input).flatMap(([k, v]) => [{ dim: visible(k) }, ...rows(typeof v === "string" ? v : JSON.stringify(v), "code")]);
			return {
				title: t.askTitle(visible(r.server), visible(r.tool)), tone: "warn",
				body: [...whole(body, lang), ...(r.description ? [{ dim: t.says(visible(r.description)) }] : [])],
				options: [{ id: "once", label: all.perm.once, main: true }, ...(r.always ? [{ id: "always", label: t.always }] : []), { id: "deny", label: t.deny }, { id: "stop", label: TEKS[lang].card.stop, stop: true }],
			};
		},
	};
}

export function secret(kinds: SecretKind[], where: string): Tanya<"mask" | "send"> {
	return {
		cut: "mask",
		answer: (choice) => choice as "mask" | "send",
		card: (lang) => {
			const t = TEXT[lang].secrets;
			return { title: t.title, tone: "warn", body: [{ text: t.body(visible(where), kinds.map((k) => TEXT[lang].secret[k]).join(", ")) }], options: [{ id: "mask", label: t.mask, detail: t.maskDetail, main: true }, { id: "send", label: t.send }] };
		},
	};
}

export function vision(model: string, reader: string, cost: number | null, images: number): Tanya<boolean> {
	return {
		cut: false,
		answer: (choice) => choice === "yes",
		card: (lang) => {
			const t = TEXT[lang].vision;
			return { title: t.title(visible(model)), body: [{ text: t.body(visible(reader), images, cost === null ? null : credits(cost, lang)) }], options: [{ id: "yes", label: t.yes, main: true }, { id: "no", label: t.no }] };
		},
	};
}

export function brake(spent: number, average: number): Tanya<"continue" | "stop"> {
	return {
		cut: "stop",
		answer: (choice) => choice as "continue" | "stop",
		card: (lang) => {
			const t = TEXT[lang].agents;
			return { title: t.brakeTitle, tone: "warn", body: [{ text: t.brakeBody(credits(spent, lang), credits(average, lang)) }], options: [{ id: "continue", label: t.brakeGo, main: true }, { id: "stop", label: t.brakeStop, stop: true }] };
		},
	};
}

export function remember(fact: string, scope: MemoryScope, replaces: string | null): Tanya<string | null> {
	return {
		cut: null,
		answer: (choice, note) => {
			if (choice === "no") return null;
			if (choice === "save") return fact;
			const c = cleanFact(note ?? "");
			if (!c.ok) throw new Tolak((lang) => TEXT[lang].memory.problem[c.why](MAX_FACT));
			return c.text;
		},
		card: (lang) => {
			const t = TEXT[lang].memory;
			return {
				title: t.ask, body: [{ text: visible(fact) }, { dim: t.where[scope] }, ...(replaces ? [{ dim: t.replaces(visible(replaces)) }] : [])],
				options: [{ id: "save", label: t.save, main: true }, { id: "edit", label: t.edit, note: { title: t.edit, text: fact, needed: true } }, { id: "no", label: t.no }],
			};
		},
	};
}

export function remind(text: string, when: When): Tanya<boolean> {
	return {
		cut: false,
		answer: (choice) => choice === "yes",
		card: (lang) => {
			const t = TEXT[lang].remind;
			return { title: t.ask, body: [{ text: visible(text) }, { dim: t.when(whenText(when, lang)) }], options: [{ id: "yes", label: t.yes, main: true }, { id: "no", label: t.no }] };
		},
	};
}

export function automation(p: Proposal): Tanya<ProposalAnswer> {
	return {
		cut: { do: "no" },
		answer: (choice, note) => (choice === "yes" ? { do: "yes" } : choice === "edit" ? { do: "edit", note: note!.trim() } : { do: "no" }),
		card: (lang) => {
			const t = TEXT[lang].automation;
			const x = proposalText(p, lang);
			return {
				title: t.ask, tone: "warn",
				body: [{ text: x.name }, ...whole([...(x.task?.match(new RegExp(`[^]{1,${MAX_LINE}}`, "g")) ?? []).map((l): CardLine => ({ text: l })), ...(x.command === null ? [] : [{ dim: t.runs }, ...rows(x.command, "code")])], lang)],
				facts: x.facts,
				options: [
					{ id: "yes", label: t.yes, main: true },
					{ id: "edit", label: t.edit, note: { title: t.editTitle, hint: t.editHint, needed: true } },
					{ id: "no", label: t.no },
				],
			};
		},
	};
}

export function tests(cmd: TestCommand): Tanya<TestAnswer> {
	return {
		cut: "skip",
		answer: (choice) => choice as TestAnswer,
		card: (lang) => {
			const t = TEXT[lang].tests;
			return {
				title: t.askTitle,
				body: [...rows(cmd.command, "code"), ...(cmd.runs !== cmd.command ? rows(cmd.runs, "dim") : []), { text: t.askBody(visible(cmd.from)) }],
				options: [{ id: "always", label: t.always, main: true }, { id: "once", label: t.once }, { id: "never", label: t.never }],
			};
		},
	};
}

export function trust(content: TrustContent, changed: boolean, project: string): Tanya<boolean | null> {
	return {
		cut: null,
		answer: (choice) => choice === "yes",
		card: (lang) => {
			const t = TEXT[lang].trust;
			const only = onlyAgents(content);
			const items = content.items.flatMap((i): CardLine[] => [{ path: visible(i.path) }, { dim: t.kind[i.kind] }, ...agentLines(i, lang).map((x): CardLine => (x.dim ? { dim: x.text } : { text: x.text })), ...(i.detail ? rows(i.detail, "code") : []), ...(i.variables?.length ? [{ dim: t.variables(i.variables.map(visible).join(", ")) }] : [])]);
			return {
				title: changed ? t.changed : only ? t.agents(only, visible(basename(project))) : t.title, tone: "warn",
				body: [{ dim: home(project) }, { text: only ? t.agentsBody : t.body }, ...whole(items, lang)],
				options: [{ id: "no", label: t.no, detail: t.noDetail }, { id: "yes", label: only ? t.agentsYes : t.yes, detail: t.yesDetail }],
			};
		},
	};
}

export function empty(cheaper: string | null): Tanya<"cheaper" | "stop"> {
	return {
		cut: "stop",
		answer: (choice) => choice as "cheaper" | "stop",
		card: (lang) => {
			const all = TEXT[lang];
			const options: CardOption[] = [...(cheaper ? [{ id: "cheaper", label: all.budget.cheaper(visible(cheaper)) }] : []), { id: "stop", label: all.empty.stop, stop: true }];
			return { title: all.empty.title, tone: "bad", body: [{ text: all.empty.body }], options };
		},
	};
}
