/**
 * Tiga belas pertanyaan sebagai kartu untuk HP. Kalimatnya sama dengan terminal. Isinya selalu utuh: yang disetujui harus
 * bisa dibaca seluruhnya, jadi perintah dan isi berkas tidak pernah dipotong di sini tanpa disebutkan.
 */

import { homedir } from "node:os";
import { type BudgetCheck, cleanFact, MAX_FACT, type MemoryScope, plainText, type Reason, type SecretKind, siteOf, type TestCommand, type TrustContent } from "@griphub-code/core";
import type { Card, CardLine, CardOption } from "@griphub-code/link/hp";
import type { BudgetAnswer, LoopAnswer, McpRequest, PermissionAnswer, PermissionRequest, PlanAnswer } from "../../cli/src/agent/engine.ts";
import type { TestAnswer } from "../../cli/src/agent/verify.ts";
import { credits } from "../../cli/src/format.ts";
import { balanceText, raisedLimit, raiseLabel } from "../../cli/src/messages.ts";
import { reasons, ruleText, visible } from "../../cli/src/policy-check.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import { TEKS } from "./teks.ts";

/** Satu pertanyaan: kartunya per bahasa, arti setiap pilihannya, dan jawaban bila diputus. */
export interface Tanya<T> {
	card: (lang: Lang) => Card;
	/** Melempar [Tolak] bila tulisannya tidak bisa dipakai. */
	answer: (choice: string, note: string | undefined) => T;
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
			const items = content.items.flatMap((i): CardLine[] => [{ path: visible(i.path) }, { dim: t.kind[i.kind] }, ...(i.detail ? rows(i.detail, "code") : []), ...(i.variables?.length ? [{ dim: t.variables(i.variables.map(visible).join(", ")) }] : [])]);
			return {
				title: changed ? t.changed : t.title, tone: "warn",
				body: [{ dim: home(project) }, { text: t.body }, ...whole(items, lang)],
				options: [{ id: "no", label: t.no, detail: t.noDetail }, { id: "yes", label: t.yes, detail: t.yesDetail }],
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

/** Kartu untuk tool `ask`: pilihan agent ditambah "Tulis sendiri" dari sistem. */
export function ask(questions: import("../../cli/src/agent/tools.ts").AskQuestion[]): Tanya<import("../../cli/src/agent/tools.ts").AskAnswer> {
	const first = questions[0]!;
	return {
		cut: { cancelled: true },
		answer: (choice, note) => {
			if (choice === "cancel") return { cancelled: true };
			if (choice === "custom") {
				const text = note?.trim() ?? "";
				if (!text) return { cancelled: true };
				return { cancelled: false, answers: [{ question: first.question, ...(first.header && { header: first.header }), selected: [], custom: text }] };
			}
			const idx = Number.parseInt(choice.replace(/^opt_/, ""), 10);
			const chosen = first.options[idx];
			if (!chosen) return { cancelled: true };
			return { cancelled: false, answers: [{ question: first.question, ...(first.header && { header: first.header }), selected: [chosen.label] }] };
		},
		card: (lang) => {
			const head = lang === "id" ? "Agent bertanya" : "Agent asks";
			const body: CardLine[] = [];
			questions.forEach((q, qi) => {
				if (questions.length > 1) body.push({ dim: `${qi + 1}/${questions.length}${q.header ? ` · ${visible(q.header)}` : ""}` });
				body.push({ text: visible(q.question) });
				if (q.multiple) body.push({ dim: lang === "id" ? "Bisa pilih lebih dari satu lewat Tulis sendiri." : "You can list multiple choices via Write your own." });
				if (qi > 0) for (const o of q.options) body.push({ dim: `· ${visible(o.label)}${o.description ? ` — ${visible(o.description)}` : ""}` });
			});
			const options: CardOption[] = [
				...first.options.map((o, i): CardOption => ({
					id: `opt_${i}`,
					label: `${o.recommended ? "✦ " : ""}${visible(o.label)}`,
					...(o.description && { detail: visible(o.description) }),
					...(o.recommended && { main: true }),
				})),
				{
					id: "custom",
					label: lang === "id" ? "Tulis sendiri…" : "Write your own…",
					note: { title: lang === "id" ? "Jawabanmu" : "Your answer", hint: lang === "id" ? "Ketik jawaban atau arahan…" : "Type your answer…", needed: true },
				},
				{ id: "cancel", label: lang === "id" ? "Batal" : "Cancel", stop: true },
			];
			return {
				title: questions.length > 1 ? `${head} (${questions.length})` : `${head}${first.header ? ` · ${visible(first.header)}` : ""}`,
				tone: "warn",
				body,
				options,
			};
		},
	};
}
