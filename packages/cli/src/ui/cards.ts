/** Semua kartu: isinya, pilihannya, dan apa yang terjadi setelah dipilih. */

import { askEndpoint, useEndpoint } from "./onboarding.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
	AUTO_MODEL, probeSandbox, type BudgetCheck, type CatalogEntry, DEFAULTS, describeMcp, type Mode, plainText, type PolicyRule, type Scope, type SecretKind, type Settings, siteOf, type TestCommand, type Thinking, thinkingLevels, type TrustContent, VALID,
} from "@griphub-code/core";
import { answered, type AskAnswer, type AskPick, type AskQuestion } from "../agent/ask.ts";
import { type BudgetAnswer, EngineError, type LoopAnswer, type McpRequest, type PermissionAnswer, type PermissionRequest, type PlanAnswer } from "../agent/engine.ts";
import type { Job } from "../agent/jobs.ts";
import { type AgentRecord, type AgentStep, type AgentView, isLive } from "../agent/subagents.ts";
import type { Proposal, ProposalAnswer } from "../agent/propose.ts";
import type { TestAnswer } from "../agent/verify.ts";
import { agentFacts, ToolBlock, wrapFacts } from "./blocks.ts";
import { ago, credits, plain, tokens } from "../format.ts";
import { allModels, canOpenBrowser, healthWord, modelFacts, openBrowser, orderModels, type SortBy, sortModels, price, REPO_URL, report as makeReport, TOPUP_URL } from "../info.ts";
import { balanceText, raisedLimit, raiseLabel } from "../messages.ts";
import { reasons, ruleText, visible } from "../policy-check.ts";
import { agentLines, onlyAgents } from "../kinds.ts";
import { proposalText } from "../proposal.ts";
import { TEXT } from "../text.ts";
import type { App } from "./app.ts";
import type { Option } from "./card.ts";
import { manageKinds } from "./kinds.ts";
import { makeMarkdown } from "./markdown.ts";
import { job, jobFacts, readMarks } from "./more.ts";
import { lastTyped } from "./history.ts";
import { qrLines } from "./qr.ts";
import type { Style } from "./style.ts";

const padEnd = (x: string, n: number) => x + " ".repeat(Math.max(0, n - visibleWidth(x)));
const wrap = (text: string, width: number) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, width));

/** `Dampak   isi yang dibungkus di kolomnya sendiri`. */
function field(name: string, text: string, width: number, s: Style): string[] {
	const pad = width >= 50 ? 9 : 0;
	if (!pad) return [s.dim(name), ...wrap(text, width)];
	return wrap(text, width - pad).map((l, i) => s.dim((i ? "" : name).padEnd(pad)) + l);
}

// --- izin ------------------------------------------------------------------------------------------------------------

/** Isi yang akan dijalankan atau ditulis, utuh; kartu menggulirnya bila panjang. */
function requested(app: App, r: PermissionRequest, width: number, s: Style): string[] {
	const show = (text: unknown, mark: string, paint: (x: string) => string) =>
		plainText(String(text ?? "")).split("\n").flatMap((l) => wrap(paint(`${mark} ${visible(l)}`), width));
	const i: any = r.input;
	if (r.tool === "bash") return String(i.command ?? "").split("\n").flatMap((l, n) => wrap(`${s.dim(n ? " " : "$")} ${s.name(visible(l))}`, width));
	const path = `${s.bold(visible(String(i.path ?? app.project)))}`;
	if (r.tool === "edit") {
		const edits: any[] = Array.isArray(i.edits) ? i.edits : [{ oldText: i.oldText, newText: i.newText }];
		return [path, ...edits.flatMap((e) => [...show(e?.oldText, "-", s.bad), ...show(e?.newText, "+", s.ok)])];
	}
	if (r.tool === "write") return [path, ...show(i.content, "+", s.ok)];
	return [path];
}

export async function permission(app: App, r: PermissionRequest, signal: AbortSignal | undefined): Promise<PermissionAnswer> {
	const t = app.t.perm;
	const always = r.noUndo || r.unsandboxed ? [] : r.verdict.always;
	const options: Option<"once" | "always" | "deny">[] = [
		{ label: t.once, value: "once" },
		...(always.length ? [{ label: t.always(always.map((r) => ruleText(r, app.lang)).join(" · ")), value: "always" as const }] : []),
		{ label: t.deny, value: "deny" },
	];
	const what = r.background ? app.t.jobs.ask : r.tool === "bash" ? t.command : r.tool === "edit" || r.tool === "write" ? t.change : t.read;
	const title = r.agent === undefined ? what : `${app.t.agents.name} "${visible(r.agent)}" · ${what}`;
	const effects = r.unsandboxed ? [app.t.sandbox.effect, r.verdict.concerns.length ? reasons(r.verdict.concerns, app.lang) : ""].filter(Boolean).join("; ") : r.verdict.concerns.length ? reasons(r.verdict.concerns, app.lang) : app.t.changesFiles;
	const choice = await app.card(
		{
			title,
			tone: "warn",
			careful: true,
			armMs: 300,
			hint: t.hint,
			body: (width, s) => [
				...requested(app, r, width, s),
				"",
				...field(t.effect, effects, width, s),
				...(r.reason ? field(t.reason, t.fromAgent(visible(r.reason)), width, s) : []),
				...(r.background ? wrap(s.dim(app.t.jobs.askNote), width) : []),
				...(r.noUndo ? wrap(s.warn(`! ${r.noUndo === "huge" ? t.noUndoHuge : t.noUndo}`), width) : []),
			],
			options,
		},
		signal,
	);
	if (choice === null) return { choice: "stop" };
	if (choice !== "deny") return { choice };
	const note = await app.ask({ title: t.denyTitle, placeholder: t.denyHint }, signal);
	return note ? { choice: "deny", note } : { choice: "deny" };
}

export async function trust(app: App, content: TrustContent, changed: boolean): Promise<boolean | null> {
	const t = app.t.trust;
	const only = onlyAgents(content);
	const yes = await app.card<boolean>({
		title: changed ? t.changed : only ? t.agents(only, visible(basename(app.project))) : t.title,
		tone: "warn",
		body: (width, s) => [...wrap(only ? t.agentsBody : t.body, width), "", ...content.items.flatMap((i) => [`  ${visible(i.path)}  ${s.dim(t.kind[i.kind])}`, ...agentLines(i, app.lang).flatMap((x) => wrap(x.dim ? s.dim(x.text) : x.text, width - 4).map((l) => `    ${l}`)), ...(i.detail ? wrap(`$ ${visible(i.detail)}`, width - 4).map((l) => `    ${l}`) : []), ...(i.variables?.length ? wrap(s.dim(t.variables(i.variables.map(visible).join(", "))), width - 4).map((l) => `    ${l}`) : [])])],
		options: [
			{ label: t.no, detail: t.noDetail, value: false },
			{ label: only ? t.agentsYes : t.yes, detail: t.yesDetail, value: true },
		],
	});
	return yes;
}

export async function site(app: App, url: string, agent: string | null, signal: AbortSignal | undefined): Promise<"allow" | "deny" | "stop"> {
	const t = app.t.web;
	const a = await app.card<"allow" | "deny">(
		{
			title: `${agent === null ? "" : `${app.t.agents.name} "${visible(agent)}" · `}${t.askTitle(visible(siteOf(url)))}`,
			careful: true,
			armMs: 300,
			// Alamatnya utuh: yang dikirim ke situs itu adalah semua yang tertulis di sini.
			body: (width, s) => [...wrap(s.accent(visible(url)), width), "", ...wrap(t.askBody, width)],
			options: [
				{ label: t.allow, value: "allow" },
				{ label: t.deny, value: "deny" },
			],
		},
		signal,
	);
	return a ?? "stop";
}

/** Izin untuk satu tool MCP. Isinya utuh: nama tool tidak menjamin apa yang dilakukannya. */
export async function mcpTool(app: App, r: McpRequest, signal: AbortSignal | undefined): Promise<"once" | "always" | "deny" | "stop"> {
	const t = app.t.mcp;
	const a = await app.card<"once" | "always" | "deny">(
		{
			title: t.askTitle(visible(r.server), visible(r.tool)),
			tone: "warn",
			careful: true,
			armMs: 300,
			hint: app.t.perm.hint,
			body: (width, s) => [
				...Object.entries(r.input).flatMap(([k, v]) => wrap(`${s.accent(visible(k))} ${typeof v === "string" ? v.split("\n").map(visible).join("\n") : visible(JSON.stringify(v))}`, width)),
				...(r.description ? ["", ...wrap(s.dim(t.says(visible(r.description))), width)] : []),
			],
			options: [
				{ label: app.t.perm.once, value: "once" },
				...(r.always ? [{ label: t.always, value: "always" as const }] : []),
				{ label: t.deny, value: "deny" },
			],
		},
		signal,
	);
	return a ?? "stop";
}

/** `/mcp`: keadaan setiap server, dan menyambungkan ulang atau mematikannya. */
export async function mcp(app: App): Promise<void> {
	const t = app.t.mcp;
	const { mcp: m } = app.engine;
	for (;;) {
		const all = [...m.servers.values()];
		if (!all.length) return app.note(t.none, "info");
		const s = await app.card({ title: t.title, options: all.map((x) => ({ label: x.entry.name, 
			// Dibaca setiap kali digambar: server bisa selesai menyambung selagi daftarnya terbuka.
			get detail() {
				return x.state === "ready" ? t.tools(x.tools.length) : t.state[x.state];
			},
			value: x,
		})) });
		if (!s) return;
		const act = await app.card<"again" | "off" | "back">({
			title: s.entry.name,
			body: (width, st) => [
				...wrap(st.dim(visible(describeMcp(s.entry.raw))), width),
				...wrap(st.dim(s.entry.origin === "project" ? t.fromProject : t.fromUser), width),
				...(s.problem ? ["", ...wrap(st.warn(`! ${visible(s.problem)}`), width)] : s.state === "needs_login" ? ["", ...wrap(st.warn(`! ${t.needsLogin}`), width)] : []),
				...(s.tools.length ? ["", ...s.tools.flatMap((x) => wrap(`${visible(x.remote.name)}  ${st.dim(visible(plainText(x.remote.description ?? "").split("\n")[0]!.slice(0, 120)))}`, width))] : []),
			],
			options: [
				{ label: s.state === "off" ? t.connect : t.again, value: "again" },
				...(s.state === "off" ? [] : [{ label: t.turnOff, value: "off" as const }]),
				{ label: app.t.agents.back, value: "back" },
			],
		});
		if (act === "again") {
			const r = await app.fetching(app.t.loading.mcp(s.entry.name), () => m.connect(s));
			// Berhenti menunggu berarti servernya tidak jadi dipakai, bukan menyambung diam-diam.
			if (r.stopped) await m.turnOff(s);
			else app.say(s.state === "ready" ? t.tools(s.tools.length) : t.state[s.state]);
		} else if (act === "off") await m.turnOff(s);
		else if (act === null) return;
	}
}

export async function secret(app: App, kinds: SecretKind[], where: string, signal?: AbortSignal): Promise<"mask" | "send"> {
	const t = app.t.secrets;
	const a = await app.card<"mask" | "send">({
		title: t.title,
		tone: "warn",
		armMs: 300,
		body: (width) => wrap(t.body(visible(where), kinds.map((k) => app.t.secret[k]).join(", ")), width),
		options: [
			{ label: t.mask, detail: t.maskDetail, value: "mask" },
			{ label: t.send, value: "send" },
		],
	}, signal);
	return a ?? "mask";
}

export async function vision(app: App, reader: string, cost: number | null, images: number, signal?: AbortSignal): Promise<boolean> {
	const t = app.t.vision;
	const a = await app.card<boolean>({
		title: t.title(app.engine.currentModel()),
		careful: true,
		armMs: 300,
		body: (width) => wrap(t.body(reader, images, cost === null ? null : credits(cost, app.lang)), width),
		options: [
			{ label: t.yes, value: true },
			{ label: t.no, value: false },
		],
	}, signal);
	return a === true;
}

/** Pertanyaan agent: satu per layar, lalu ringkasannya sebelum dikirim. Null berarti tidak dijawab. */
export async function question(app: App, all: AskQuestion[], signal?: AbortSignal): Promise<AskAnswer> {
	const t = app.t.question;
	const many = all.length > 1;
	const said: AskPick[] = all.map(() => ({ picked: [] }));
	const words = (q: AskQuestion, p: AskPick) => [...p.picked.map((n) => q.options[n]!.label), ...(p.own ? [p.own] : [])].map(visible).join(", ");
	// Hanya kartu pertama yang bisa mengejutkan orang yang sedang mengetik.
	let first = true;
	let start: number | undefined;
	for (let i = 0; ; ) {
		if (i >= all.length) {
			const a = await app.card<"send" | "change">({
				title: t.ready,
				tone: "warn",
				body: (width, s) => all.flatMap((q, n) => [...(n ? [""] : []), ...wrap(s.dim(`${n + 1}. ${visible(q.question)}`), width), ...wrap(answered(said[n]) ? s.bold(words(q, said[n]!)) : s.warn(t.skipped), width - 3).map((l) => `   ${l}`)]),
				options: [
					{ label: t.send, value: "send" },
					{ label: t.change, value: "change" },
				],
				key: (data, card) => matchesKey(data, "left") && (card.choose("change"), true),
			}, signal);
			if (a === null) return null;
			if (a === "send") return { answers: said };
			i = 0;
			continue;
		}
		const q = all[i]!;
		const now = said[i]!;
		const own = q.options.length;
		const box = (on: boolean) => (q.multiple ? (on ? "[x] " : "[ ] ") : "");
		const toggle = (n: number) => (now.picked = now.picked.includes(n) ? now.picked.filter((x) => x !== n) : [...now.picked, n].sort((a, b) => a - b));
		const a = await app.card<number | "prev" | "next" | "done">({
			title: `? ${t.name}${many ? ` ${app.style.sym.dot} ${t.of(i + 1, all.length)}` : ""}`,
			...(q.header && { aside: visible(q.header) }),
			tone: "warn",
			below: true,
			careful: first,
			...(first && { armMs: 300 }),
			start: start ?? (q.multiple ? 0 : now.own ? own : Math.max(0, now.picked[0] ?? 0)),
			hint: q.multiple ? (many ? t.hintCheckMany : t.hintCheck) : many ? t.hintMany : t.hint,
			body: (width, s) => [...q.question.split("\n").flatMap((l) => wrap(s.bold(visible(l)), width)), ...(q.multiple ? wrap(s.dim(t.pickMany), width) : [])],
			options: [
				...q.options.map((o, n) => ({
					// Dibaca setiap kali digambar: centangnya berubah tanpa menutup kartu.
					get label() {
						return `${box(now.picked.includes(n))}${visible(o.label)}${o.recommended ? `  ${app.style.warn(`${app.style.sym.auto} ${t.recommended}`)}` : ""}`;
					},
					detail: visible(o.description),
					value: n,
					current: !q.multiple && now.picked[0] === n,
				})),
				{ label: box(Boolean(now.own)) + (now.own ? t.ownNow(visible(now.own)) : t.own), value: own, current: !q.multiple && Boolean(now.own) },
			],
			key: (data, card) => {
				if (many && matchesKey(data, "left")) return i > 0 && card.choose("prev"), true;
				if (many && matchesKey(data, "right")) return card.choose("next"), true;
				if (!q.multiple) return false;
				const at = /^[1-9]$/.test(data) ? Number(data) - 1 : data === " " || matchesKey(data, "enter") ? card.selected()?.value : undefined;
				if (typeof at !== "number" || at > own) return false;
				if (matchesKey(data, "enter")) {
					if (at === own && !now.own) card.choose(own);
					else if (answered(now)) card.choose("done");
					else app.say(t.first, 3_000);
				} else if (at === own) card.choose(own);
				else toggle(at);
				return true;
			},
		}, signal);
		first = false;
		start = undefined;
		if (a === null) return null;
		if (a === "prev") i--;
		else if (a === "next") i++;
		else if (a === "done") i++;
		else if (a === own) {
			const v = await app.ask({ title: t.own.replace("…", ""), body: (width, s) => wrap(s.dim(visible(q.question)), width), placeholder: t.ownHint, ...(now.own && { initial: now.own }) }, signal);
			if (signal?.aborted) return null;
			if (v === null) {
				start = own;
				continue;
			}
			if (v) now.own = v.slice(0, 20_000);
			else delete now.own;
			if (q.multiple || !v) {
				start = own;
				continue;
			}
			now.picked = [];
			i++;
		} else {
			now.picked = [a];
			delete now.own;
			i++;
		}
		if (!many && i === 1) return { answers: said };
	}
}

/** Izin pertama untuk perintah tes proyek. Isinya ditampilkan, karena namanya saja tidak mengatakan apa yang jalan. */
export async function tests(app: App, cmd: TestCommand, signal?: AbortSignal): Promise<TestAnswer> {
	const t = app.t.tests;
	const a = await app.card<TestAnswer>({
		title: t.askTitle,
		careful: true,
		armMs: 300,
		body: (width, s) => [
			...wrap(`${s.accent("$")} ${visible(cmd.command)}`, width),
			...(cmd.runs !== cmd.command ? cmd.runs.split("\n").flatMap((l) => wrap(s.dim(`  ${visible(l)}`), width)) : []),
			"",
			...wrap(t.askBody(visible(cmd.from)), width),
		],
		options: [
			{ label: t.always, value: "always" },
			{ label: t.once, value: "once" },
			{ label: t.never, value: "never" },
		],
	}, signal);
	return a ?? "skip";
}

// --- batas dan saldo -------------------------------------------------------------------------------------------------

export async function budget(app: App, c: Exclude<BudgetCheck, { state: "ok" }>, cheaper: string | null, signal?: AbortSignal): Promise<BudgetAnswer> {
	const t = app.t.budget;
	const n = (v: number) => credits(v, app.lang);
	const to = raisedLimit(c, app.settings[c.scope === "session" ? "sessionLimit" : "dailyLimit"]);
	const balance = app.s.account.snapshot().account?.balance;
	const a = await app.card<BudgetAnswer>({
		title: t.title[c.state](app.t.limit.scope[c.scope]),
		tone: "warn",
		careful: true,
		armMs: 300,
		body: (width) => [...wrap(t.body(n(c.used), n(c.limit)) + (balance === undefined ? "" : ` ${balanceText(c, to, balance, app.lang)}`), width), ...(c.state === "over" ? wrap(t.next(n(c.next)), width) : [])],
		options: [
			{ label: raiseLabel(c, to, app.lang), detail: t.raiseTo(n(to)), value: { action: "raise", to } },
			...(c.state === "warn" ? [{ label: t.continue, value: { action: "continue" } as const }] : []),
			...(cheaper ? [{ label: t.cheaper(cheaper), value: { action: "cheaper" } as const }] : []),
			{ label: t.stop, value: { action: "stop" } },
		],
	}, signal);
	return a ?? { action: "stop" };
}

/** Pesan yang sangat besar, biasanya tempelan log: biayanya ditunjukkan dulu, sebelum terkirim. */
export async function bigMessage(app: App, big: { tokens: number; model: string; credits: number | null; fits: boolean }): Promise<"send" | "back"> {
	const t = app.t.chat;
	const a = await app.card<"send" | "back">({
		title: t.bigTitle,
		tone: big.fits ? "warn" : "bad",
		careful: true,
		armMs: 300,
		body: (width) => wrap(t.bigBody(tokens(big.tokens, app.lang), big.model, big.credits === null ? null : credits(big.credits, app.lang), big.fits), width),
		options: [
			{ label: t.bigBack, value: "back" },
			{ label: t.bigSend, value: "send" },
		],
	});
	return a ?? "back";
}

/** Usul otomasi dari agent: semuanya terbaca di kartu, dan hanya tombol di sini yang menyalakannya. */
export async function automation(app: App, p: Proposal, signal?: AbortSignal): Promise<ProposalAnswer> {
	const t = app.t.automation;
	const x = proposalText(p, app.lang);
	const wide = Math.max(...x.facts.map(([l]) => l.length)) + 2;
	for (;;) {
		const a = await app.card<"yes" | "edit" | "no">({
			title: t.ask,
			tone: "warn",
			careful: true,
			armMs: 300,
			body: (w, s) => [
				...wrap(s.bold(x.name), w),
				...(x.task === null ? [] : x.task.split("\n").flatMap((l) => wrap(l, w))),
				...(x.command === null ? [] : ["", ...wrap(s.dim(t.runs), w), ...x.command.split("\n").flatMap((l) => wrap(l, w - 2)).map((l) => `  ${l}`)]),
				"",
				...x.facts.flatMap(([l, v, warn]) => v.split("\n").flatMap((y) => wrap(y, Math.max(10, w - wide))).map((y, i) => `${s.dim((i ? "" : l).padEnd(wide))}${warn ? s.warn(y) : y}`)),
			],
			options: [{ label: t.yes, value: "yes" }, { label: t.edit, value: "edit" }, { label: t.no, value: "no" }],
		}, signal);
		if (a === "yes") return { do: "yes" };
		if (a !== "edit") return { do: "no" };
		const note = (await app.ask({ title: t.editTitle, placeholder: t.editHint }, signal))?.trim();
		if (note) return { do: "edit", note };
	}
}

/** Rem per giliran: satu pertanyaan, sekali per giliran. */
export async function brake(app: App, spent: number, average: number, signal?: AbortSignal): Promise<"continue" | "stop"> {
	const t = app.t.agents;
	const a = await app.card<"continue" | "stop">({
		title: t.brakeTitle,
		tone: "warn",
		careful: true,
		armMs: 300,
		body: (width) => wrap(t.brakeBody(credits(spent, app.lang), credits(average, app.lang)), width),
		options: [
			{ label: t.brakeGo, value: "continue" },
			{ label: t.brakeStop, value: "stop" },
		],
	}, signal);
	return a ?? "stop";
}

/** `/agents`: semua subagent dan pekerjaan latar di chat ini, dan pekerjaan salah satunya bila dibuka. */
export async function agents(app: App, args = ""): Promise<void> {
	const t = app.t.agents;
	const live = (r: AgentRecord) => isLive(r.view);
	// Layarnya digambar beberapa kali per detik, sedangkan menyusun semua putarannya membaca seluruh riwayat chat.
	let seen: { id: string; at: number; view: AgentView } | null = null;
	const fresh = (r: AgentRecord): AgentView => {
		const a = app.engine.agents.all.get(r.view.id);
		if (!a) return r.view;
		if ((a.order.round ?? 1) === 1) return app.engine.agents.view(a);
		if (seen?.id !== r.view.id || Date.now() - seen.at > 500) seen = { id: r.view.id, at: Date.now(), view: app.engine.agentRecord(r.view.id)?.view ?? r.view };
		return seen.view;
	};
	/** Pesan atau tugas susulan. Subagent-nya tetap terbuka sesudahnya. */
	const send = (id: string, text: string | null) => {
		try {
			app.engine.sendAgent(id, text);
		} catch (e) {
			if (!(e instanceof EngineError) || !(e.code in t.problem)) throw e;
			app.say(t.problem[e.code as keyof typeof t.problem], 6_000);
		}
	};
	// Dari `Ctrl+T`: bila hanya satu yang berjalan, itulah yang ingin dilihat.
	const now = app.engine.agents.active;
	let open: AgentRecord | null = args && now.length === 1 ? (app.engine.agentRecord(now[0]!.view.id) ?? null) : null;
	const close = (data: string, card: { handleInput: (d: string) => void }) => data === "\x14" && (card.handleInput("\x1b"), true);
	for (;;) {
		if (!open) {
			const records = app.engine.agentRecords();
			const rank = (x: AgentRecord) => (x.view.state === "waiting" ? 1 : live(x) ? 0 : x.view.state === "cut" ? 2 : 3);
			// Yang masih bekerja tetap di urutan mulainya, supaya nomornya tidak berpindah saat ada yang baru.
			const all = [...[0, 1].flatMap((n) => records.filter((x) => rank(x) === n).reverse()), ...[2, 3].flatMap((n) => records.filter((x) => rank(x) === n))].slice(0, 30);
			const jobs = [...app.engine.jobs.all].reverse().slice(0, 20);
			const pick = await app.card<{ agent: AgentRecord } | { job: Job } | "again" | "kinds">({
				title: t.title,
				...(!all.length && !jobs.length && { body: (width: number, s: Style) => wrap(s.dim(t.none), width) }),
				yields: "again",
				key: close,
				options: [
					...jobs.map((j) => ({
						label: `${app.t.jobs.name} · ${visible(j.title)}`,
						get detail() {
							return jobFacts(app, j);
						},
						value: { job: j },
					})),
					...all.map((x) => ({
						label: visible(x.view.title),
						get detail() {
							const v = fresh(x);
							return [v.back && isLive(v) ? app.style.dim(t.back1) : "", agentFacts(v, app.t, app.lang, app.style)].filter(Boolean).join(app.style.dim(` ${app.style.sym.dot} `));
						},
						value: { agent: x },
					})),
					{ label: app.t.kinds.manage, value: "kinds" },
				],
			});
			if (!pick) return;
			if (pick === "again") continue;
			if (pick === "kinds") {
				await manageKinds(app);
				continue;
			}
			if ("job" in pick) {
				if ((await job(app, pick.job)) === "close") return;
				continue;
			}
			open = pick.agent;
		}
		// Putaran baru punya id sendiri; yang dibuka selalu subagent-nya, dengan semua putarannya.
		const { no } = open.view;
		const latest = app.engine.agentRecord((no === undefined ? undefined : app.engine.agentRecords().find((x) => x.view.no === no)?.view.id) ?? open.view.id) ?? open;
		const a = (open = latest);
		const running = app.engine.agents.all.get(a.view.id);
		const said = () => running?.report ?? a.report;
		const report = memoMarkdown(said);
		const act = await app.card<"wrap" | "kill" | "back" | "again" | "say" | "follow" | "on">({
			title: visible(a.view.title),
			reader: true,
			careful: true,
			yields: "again",
			key: close,
			follow: () => isLive(fresh(a)),
			pinned: (width, s) => {
				const v = fresh(a);
				const facts = agentFacts(v, app.t, app.lang, s);
				return wrap([v.state === "running" ? s.accent2(t.working) : "", facts, v.as ? visible(v.as) : s.dim(t.kind[v.profile]), v.model ? s.accent(v.model) : "", s.dim(t.calls(v.calls))].filter(Boolean).join(s.dim(` ${s.sym.dot} `)), width);
			},
			body: (width, s) => agentWork(app, { ...a, report: said() }, fresh(a), width, s, report),
			get options() {
				const v = running?.view ?? a.view;
				const on = isLive(v);
				return [
					...(!on && ["cut", "stopped", "partial"].includes(v.state) && no !== undefined ? [{ label: t.goOn, value: "on" as const }] : []),
					...(on && v.state !== "closing" ? [{ label: t.wrapUp, value: "wrap" as const }] : []),
					...(!on && no !== undefined ? [{ label: t.follow, value: "follow" as const }] : []),
					...(on ? [{ label: t.kill, value: "kill" as const }] : []),
					...(on && v.state !== "closing" ? [{ label: t.say, value: "say" as const }] : []),
					{ label: t.back, value: "back" as const },
				];
			},
		});
		if (act === "again") continue;
		if (act === "wrap" && running) app.engine.agents.wrapUp(running, "user");
		else if (act === "kill" && running) app.engine.agents.kill(running);
		else if (act === "on") send(a.view.id, null);
		else if (act === "say" || act === "follow") {
			const text = await app.ask({ title: act === "say" ? t.say : t.follow, hint: act === "say" ? t.sayHint : t.followHint });
			if (text?.trim()) send(a.view.id, text);
		} else if (act === null) return;
		if (act === "back") open = null;
	}
}

/** Laporan ditulis dalam Markdown; hasil uraiannya disimpan karena layarnya digambar terus. */
function memoMarkdown(text: () => string): (width: number, s: Style) => string[] {
	let made: { text: string; s: Style; md: ReturnType<typeof makeMarkdown> } | null = null;
	return (width, s) => {
		if (made?.text !== text() || made.s !== s) made = { text: text(), s, md: makeMarkdown(text(), s) };
		return [...made.md.render(width)];
	};
}

/** Tugas, langkah demi langkah, dan laporannya. Yang sudah selesai dibuka dari laporannya. */
function agentWork(app: App, a: AgentRecord, v: AgentView, width: number, s: Style, report: (width: number, s: Style) => string[]): string[] {
	const t = app.t.agents;
	const head = (x: string) => s.bold(s.accent(x));
	const task = wrap(s.dim(a.task), width);
	const elapsed = (at: number) => Math.max(0, v.ms - at);
	const sent = (x: Extract<AgentStep, { kind: "text" }>) => [`${s.accent(s.sym.prompt)} ${s.bold(x.follow ? t.follow : x.by === "user" ? t.fromYou : t.fromMain)}${x.read === false ? s.dim(` ${s.sym.dot} ${t.unread}`) : ""}`, ...wrap(x.text, Math.max(8, width - 2)).map((l) => `  ${l}`)];
	const steps = v.steps.flatMap((x) => (x.kind === "text" && x.by ? sent(x) : x.kind === "text" && x.report ? [s.dim(t.reportBefore), ...wrap(x.text, Math.max(8, width - 2)).map((l) => `${s.dim(s.sym.line)} ${l}`)] : x.kind === "text" ? wrap(x.text, Math.max(8, width - 2)).map((l) => `${s.dim(s.sym.line)} ${l}`) : ToolBlock.step(app.look, x, a.outputs.get(x) ?? "", width, elapsed(x.at))));
	const done = !isLive(v);
	const last = v.steps.at(-1);
	return [
		...(a.task ? [head(t.task), ...(done || task.length <= 6 ? task : [...task.slice(0, 5), s.dim(app.t.chat.moreLines(task.length - 5))]), ""] : []),
		...(done ? [head(t.report), ...(a.report ? report(width, s) : [s.dim(t.noReport)]), ""] : []),
		...(steps.length ? [head(t.steps(v.steps.length)), ...steps] : done ? [s.dim(t.noSteps)] : []),
		...(done || (last?.kind === "tool" && last.state === "running") ? [] : [`${s.accent2(s.sym.run)} ${s.dim(v.state === "waiting" ? t.state.waiting : v.state === "closing" ? t.state.closing : t.thinking)}`]),
	];
}

export function topup(app: App): void {
	const t = app.t.topup;
	const opened = canOpenBrowser() && openBrowser(TOPUP_URL);
	app.showPanel("topup", (width, s, room) => {
		const lines = (qr: string[] | null) => [...wrap(opened ? t.opened : qr ? t.link : t.linkOnly, width), s.underline(TOPUP_URL), ...(qr ? ["", ...qr] : []), "", ...wrap(s.dim(t.after), width)];
		// Kode yang terpotong tidak bisa dipindai, jadi hanya tampil bila muat utuh.
		const full = opened || width < 34 ? null : qrLines(s);
		return full && lines(full).length <= room ? lines(full) : lines(null);
	});
}

export async function empty(app: App, cheaper: string | null, signal?: AbortSignal): Promise<"cheaper" | "stop"> {
	const t = app.t.empty;
	const a = await app.card<"topup" | "cheaper" | "stop">({
		title: t.title,
		tone: "bad",
		body: (width) => wrap(t.body, width),
		options: [{ label: t.topup, value: "topup" }, ...(cheaper ? [{ label: app.t.budget.cheaper(cheaper), value: "cheaper" as const }] : []), { label: t.stop, value: "stop" }],
	}, signal);
	if (a === "topup") topup(app);
	if (a !== "cheaper") return "stop";
	app.say(app.t.ui.modelNow(cheaper!));
	return "cheaper";
}

/** Batas yang ditulis di layar harus jujur: satu permintaan yang sudah terkirim tidak bisa ditarik lagi. */
function ceilingNote(app: App): string {
	const worst = app.engine.worstRequest();
	return worst ? app.t.limits.ceiling(worst.model, plain(worst.credits, app.lang)) : app.t.limits.ceilingUnknown;
}

export async function setLimit(app: App, scope: Scope, value: number): Promise<void> {
	const t = app.t.limits;
	if (scope === "session") app.engine.setChatLimit(value);
	else {
		app.engine.budget.setLimit(scope, value);
		await app.saveSetting({ dailyLimit: value });
		// Tanpa jawabannya batas tetap berlaku; yang sudah terpakai hari ini terbaca sebelum giliran berikutnya.
		if (value > 0) await app.fetching(app.t.loading.today, () => app.engine.refreshToday(0)).catch((e) => app.note(app.failure(e), "warn"));
	}
	const n = plain(value, app.lang);
	const used = app.engine.budget.used(scope);
	app.note(value > 0 ? `${t.set[scope](n, credits(used, app.lang))} ${ceilingNote(app)}` : t.off[scope], "ok");
}

/** `20`, `harian 50`, `mati`. */
export function parseLimit(args: string): { scope: Scope; value: number } | null {
	const m = /^(?:(harian|daily|sesi|session)\s+)?(\d+(?:[.,]\d+)?|mati|off)$/i.exec(args.trim());
	if (!m) return null;
	const value = /^\d/.test(m[2]!) ? Number(m[2]!.replace(",", ".")) : 0;
	return value > 1_000_000 ? null : { scope: /^(?:harian|daily)$/i.test(m[1] ?? "") ? "daily" : "session", value };
}

export async function limit(app: App, args: string): Promise<void> {
	const t = app.t.limits;
	if (args) {
		const p = parseLimit(args);
		return p ? setLimit(app, p.scope, p.value) : app.say(t.usage, 8_000);
	}
	const now = (scope: Scope) => {
		const l = app.engine.budget.limit(scope);
		return l > 0 ? t.now(credits(app.engine.budget.used(scope), app.lang), plain(l, app.lang)) : t.none;
	};
	const scope = await app.card<Scope>({ title: t.title, options: [{ label: t.scope.session, detail: now("session"), value: "session" }, { label: t.scope.daily, detail: now("daily"), value: "daily" }] });
	if (!scope) return;
	const v = await app.ask({ title: t.scope[scope], body: (w) => wrap(t.askBody, w), placeholder: "20", check: (x) => (parseLimit(x) ? null : t.usage) });
	if (v) await setLimit(app, scope, parseLimit(v)!.value);
}

// --- agent -----------------------------------------------------------------------------------------------------------

export async function loop(app: App, tool: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<LoopAnswer> {
	const t = app.t.loop;
	const what = visible(String(input.command ?? input.path ?? input.pattern ?? tool));
	const a = await app.card<"direct" | "continue" | "stop">({
		title: t.title,
		tone: "warn",
		careful: true,
		armMs: 300,
		body: (width, s) => [...wrap(t.body, width), "", ...wrap(s.dim(what), width)],
		options: [{ label: t.direct, value: "direct" }, { label: t.continue, value: "continue" }, { label: t.stop, value: "stop" }],
	}, signal);
	if (a === "continue") return { action: "continue" };
	if (a !== "direct") return { action: "stop" };
	const note = await app.ask({ title: t.direct, placeholder: app.t.perm.denyHint }, signal);
	return note ? { action: "direct", note } : { action: "stop" };
}

export async function plan(app: App, signal?: AbortSignal): Promise<PlanAnswer> {
	const t = app.t.plan;
	for (;;) {
		const a = await app.card<"run" | "change" | "exit">(
			{ title: t.title, careful: true, armMs: 300, options: [{ label: t.run, detail: t.runDetail(app.t.mode[app.settings.mode]), value: "run" }, { label: t.change, value: "change" }, { label: t.exit, value: "exit" }] },
			signal,
		);
		if (a !== "change") return { action: a ?? "exit" };
		const note = await app.ask({ title: t.change, placeholder: t.changeHint }, signal);
		if (note) return { action: "change", note };
		if (signal?.aborted) return { action: "exit" };
	}
}

// --- model -----------------------------------------------------------------------------------------------------------


export async function model(app: App, args = ""): Promise<void> {
	const t = app.t.models;
	if (!allModels(app.s).length) {
		const r = await app.fetching(app.t.loading.models, () => app.s.models.refresh()).catch((e) => app.note(app.failure(e), "bad"));
		if (!r || r.stopped) return;
		app.engine.registerModels();
	}
	const all = allModels(app.s);
	if (args) {
		const wanted = args.toLowerCase() === "otomatis" ? AUTO_MODEL : args;
		const hit = wanted === AUTO_MODEL ? AUTO_MODEL : (all.find((m) => m.id === wanted)?.id ?? (all.filter((m) => m.id.includes(wanted)).length === 1 ? all.find((m) => m.id.includes(wanted))!.id : null));
		return hit ? useModel(app, hit) : app.say(app.t.unknownModel(visible(args)), 6_000);
	}
	const { book } = app.s.account.snapshot();
	const rank = app.s.models.snapshot().rank ?? {};
	const { ledger } = app.engine;
	const sorts: SortBy[] = ["recommended", "cheapest", ...(all.some((m) => m.health.ttftMs !== undefined) ? ["fastest" as const] : []), ...(all.some((m) => rank[m.id]) ? ["popular" as const] : [])];
	const turn = new Map(all.map((m) => [m.id, ledger.perTurn(book, m.id)]));
	const each = (m: CatalogEntry) => (turn.get(m.id) == null ? "" : t.perTurn(credits(turn.get(m.id)!, app.lang)));
	const eachWidth = Math.max(...all.map((m) => each(m).length), 0);
	let sort = 0;
	const now = app.engine.isAuto ? AUTO_MODEL : app.engine.currentModel();
	// Harga endpoint khusus tidak diketahui, jadi kolomnya tidak diisi.
	const priced = (m: CatalogEntry) => (app.s.isCustom() ? "" : price(m, app.lang));
	const priceWidth = Math.max(...all.map((m) => priced(m).length), 0);
	const can = (m: CatalogEntry) => [m.vision && t.can.vision, m.reasoning && t.can.thinking].filter(Boolean).join(" ");
	const state = (m: CatalogEntry) => (m.down ? app.style.bad(`${app.style.sym.fail} ${app.t.health.down}`) : m.health.state === "degraded" ? app.style.warn(`! ${app.t.health.degraded}`) : "");
	const stateWidth = Math.max(...all.map((m) => visibleWidth(state(m) || healthWord(m, app.lang))), 0);
	/** Huruf, bukan warna: `G` bisa membaca gambar, `P` bisa berpikir. Yang tidak disebut router dibiarkan kosong. */
	const marks = (m: CatalogEntry) => `${m.vision ? t.mark.vision : " "}${m.reasoning ? t.mark.thinking : " "}`;
	/** Hanya yang bisa membaca gambar. */
	let seeing = false;
	const options = (): Option<string>[] => {
		const list = sortModels(seeing ? all.filter((m) => m.vision) : all, sorts[sort]!, { perTurn: (id) => turn.get(id) ?? null, success: (id) => ledger.success(id), known: (id) => ledger.known(id), rank });
		return [
			...(seeing ? [] : [{ label: `${app.style.sym.auto} ${t.auto}`, detail: t.autoDetail, value: AUTO_MODEL, words: "auto otomatis pintar smart", current: now === AUTO_MODEL }]),
			...list.map((m) => ({
				label: m.id,
				detail: `${eachWidth ? `${each(m).padEnd(eachWidth)}  ` : ""}${priced(m).padEnd(priceWidth)}  ${(m.contextWindow ? tokens(m.contextWindow, app.lang) : "?").padStart(6)}  ${marks(m)}  ${padEnd(state(m) || healthWord(m, app.lang), stateWidth)}`,
				// Yang mati atau lambat tetap ditandai di lebar berapa pun; yang sehat boleh tanpa tanda.
				brief: [
					...(each(m) ? [[each(m), priced(m), marks(m), state(m)], [each(m), priced(m).split(" · ")[0]!, marks(m), state(m)]] : []),
					[priced(m), marks(m), state(m)],
					[priced(m).split(" · ")[0]!, marks(m), state(m)],
					[marks(m), state(m)],
					[state(m)],
				].map((x) => x.filter((p) => p.trim()).join("  ")),
				value: m.id,
				words: `${m.name} ${can(m)}`,
				current: now === m.id,
			})),
		];
	};
	let toThinking = false;
	const heading = () => `${t.title} · ${seeing ? t.onlyVision : t.sorted[sorts[sort]!]}`;
	const picked = await app.card<string>({
		title: heading(),
		search: true,
		hint: t.hint,
		keys: t.keys,
		empty: t.none,
		options: options(),
		about: (o, width, s, max) => modelAbout(app, all.find((m) => m.id === o.value), o.value === AUTO_MODEL, turn.get(o.value) ?? null, width, s, max),
		key: (data, card) => {
			if (data === "\t") {
				sort = (sort + 1) % sorts.length;
				card.setOptions(options());
				card.spec.title = heading();
				return true;
			}
			if (matchesKey(data, "left")) {
				seeing = !seeing;
				card.spec.keys = seeing ? t.keysAll : t.keys;
				card.spec.hint = seeing ? t.hintAll : t.hint;
				card.setOptions(options());
				card.spec.title = heading();
				return true;
			}
			if (data === "\x1b[C" || data === "\x1bOC") {
				toThinking = true;
				card.handleInput("\r");
				return true;
			}
			return false;
		},
	});
	if (!picked) return;
	await useModel(app, picked);
	if (toThinking) await thinking(app);
}

/** Keterangan model yang sedang disorot. Yang tidak disebut router ditulis belum diketahui, tidak ditebak dari namanya. */
function modelAbout(app: App, m: CatalogEntry | undefined, auto: boolean, turn: number | null, width: number, s: Style, max: number): string[] {
	const t = app.t.models;
	if (auto) return wrap(s.dim(t.aboutAuto), width).slice(0, max);
	if (!m) return [];
	const dot = s.dim(` ${s.sym.dot} `);
	const facts = modelFacts(m, app.lang);
	const say = (x: string) => s.dim(x);
	const warn = m.endpoint === "messages" ? wrap(s.warn(`! ${t.claude}`), width) : [];
	const rows = [
		...wrapFacts([`${say(t.fact.vision)} ${m.vision ? s.ok(facts.vision) : facts.vision}`, `${say(t.fact.thinking)} ${facts.thinking}`, `${say(t.fact.tools)} ${m.tools === false ? s.warn(facts.tools) : facts.tools}`, `${say("PDF")} ${facts.pdf}`, `${say(t.fact.search)} ${facts.search}`], dot, width),
		...wrapFacts([`${say(t.fact.context)} ${facts.context}`, `${say(t.fact.output)} ${facts.output}`, `${say(t.fact.price)} ${price(m, app.lang)}`, ...(turn === null ? [] : [t.perTurn(credits(turn, app.lang))])], dot, width),
		...wrapFacts([m.down ? s.bad(`${s.sym.fail} ${app.t.health.down}`) : m.health.state === "degraded" ? s.warn(`! ${app.t.health.degraded}`) : `${say(t.fact.health)} ${healthWord(m, app.lang)}`, ...facts.measured], dot, width),
	];
	// Di layar pendek peringatan biaya didahulukan: tanpanya tarifnya menyesatkan.
	const legend = s.dim(t.legend);
	const room = max - warn.length;
	if (room < 1) return warn.slice(0, max);
	return [...warn, ...rows.slice(0, room), ...(room > rows.length && visibleWidth(legend) <= width ? [legend] : [])];
}

async function useModel(app: App, id: string): Promise<void> {
	await app.engine.setModel(id);
	await app.saveSetting({ model: id });
	const m = allModels(app.s).find((x) => x.id === id);
	app.say(app.t.ui.modelNow(id === AUTO_MODEL ? app.t.models.auto : id), 5_000);
	if (m?.down) app.note(app.t.models.isDown(id), "warn");
	// Hasil uji: Claude Haiku ditagih jauh di atas yang dikirim, dan model Claude lain belum diuji.
	if (m?.endpoint === "messages") app.note(app.t.models.claude, "warn");
}

function levels(app: App): Thinking[] {
	const m = app.engine.isAuto ? null : allModels(app.s).find((x) => x.id === app.engine.currentModel());
	return m ? thinkingLevels(m) : ["off", "low", "medium", "high", "max"];
}

export async function thinking(app: App, args = ""): Promise<void> {
	const t = app.t.thinking;
	const all = levels(app);
	if (all.length < 2) return app.say(t.fixed(app.engine.currentModel()), 6_000);
	const now = app.engine.session.thinkingLevel;
	const byName = all.find((l) => l === args.toLowerCase() || TEXT.id.thinking.level[l].toLowerCase() === args.toLowerCase());
	if (args && !byName) return app.say(t.unknown(all.map((l) => t.level[l]).join(", ")), 6_000);
	const level = byName ?? (await app.card<Thinking>({ title: t.title, options: all.map((l) => ({ label: t.level[l], detail: t.detail[l], value: l, current: l === now })) }));
	if (!level) return;
	app.engine.setThinking(level);
	await app.saveSetting({ thinking: level });
	app.say(t.now(t.level[level]));
}

// --- mode ------------------------------------------------------------------------------------------------------------

export async function mode(app: App, args = ""): Promise<void> {
	const t = app.t.modes;
	const all: Exclude<Mode, "script">[] = ["plan", "ask_all", "ask_risky", "bypass"];
	const rules = app.engine.savedRules();
	const byName = all.find((m) => m === args.toLowerCase().replace(/[\s-]+/g, "_") || TEXT.id.mode[m].toLowerCase() === args.toLowerCase() || TEXT.en.mode[m].toLowerCase() === args.toLowerCase());
	if (args && !byName) return app.say(t.unknown, 6_000);
	const pick =
		byName ??
		(await app.card<Exclude<Mode, "script"> | "rules">({
			title: t.title,
			options: [...all.map((m) => ({ label: app.t.mode[m], detail: t.detail[m], value: m, current: app.mode === m })), { label: t.rules(rules.length), detail: t.rulesDetail, value: "rules" as const }],
		}));
	if (!pick) return;
	if (pick === "rules") return savedRules(app);
	if (pick === "bypass" && app.mode !== "bypass") {
		const sure = await app.card<boolean>({ title: t.bypassTitle, tone: "bad", careful: true, armMs: 300, body: (width) => wrap(t.bypassBody, width), options: [{ label: t.bypassNo, value: false }, { label: t.bypassYes, value: true }] });
		if (!sure) return;
	}
	app.setMode(pick);
}

async function savedRules(app: App): Promise<void> {
	const t = app.t.modes;
	for (;;) {
		const rules = app.engine.savedRules();
		const rule = await app.card<PolicyRule>({ title: t.rulesTitle, search: true, hint: t.rulesHint, empty: t.noRules, options: rules.map((r) => ({ label: ruleText(r, app.lang), value: r })) });
		if (!rule) return;
		await app.engine.removeRule(rule);
		app.say(t.ruleRemoved(ruleText(rule, app.lang)), 5_000);
	}
}

// --- chat ------------------------------------------------------------------------------------------------------------

export async function resume(app: App): Promise<void> {
	const t = app.t.chats;
	const marks = readMarks(app.s.paths.dir);
	const pinned = (path: string) => marks.pinned.includes(basename(path));
	let at = 0;
	for (let first = true; ; first = false) {
		const all = (await app.during(app.t.loading.chats, () => app.engine.chats())).sort((a, b) => Number(pinned(b.path)) - Number(pinned(a.path)));
		// Setelah chat terakhir dihapus tidak ada lagi yang bisa dipilih.
		if (!first && !all.length) return;
		const current = all.findIndex((c) => c.current);
		const pick = await app.card<{ path: string; remove?: true }>({
			title: t.title,
			search: true,
			hint: t.hint,
			keys: t.keys,
			empty: t.none,
			start: first ? Math.max(0, current) : Math.min(at, all.length - 1),
			options: all.map((c) => ({ label: c.title.slice(0, 200) || "?", detail: `${pinned(c.path) ? `${app.t.marks.pinned} · ` : ""}${ago(c.at, app.lang)}`, value: { path: c.path }, words: c.words, current: c.current })),
			key: (data, card) => {
				if (!matchesKey(data, "ctrl+x") && !matchesKey(data, "delete")) return false;
				const o = card.selected();
				if (o) card.choose({ ...o.value, remove: true });
				return true;
			},
		});
		if (!pick) return;
		if (!pick.remove) return app.openChat({ kind: "file", path: pick.path });
		at = all.findIndex((c) => c.path === pick.path);
		const chat = all[at]!;
		if ((await confirmRemove(app, chat)) && (await app.removeChat(chat.path))) app.say(chat.current ? t.removedCurrent : t.removed);
	}
}

async function confirmRemove(app: App, chat: { path: string; title: string; at: number }): Promise<boolean> {
	const t = app.t.chats;
	const last = lastTyped(chat.path);
	const yes = await app.card<boolean>({
		title: t.removeTitle,
		tone: "bad",
		start: 0,
		armMs: 300,
		body: (width, s) => [
			truncateToWidth(s.bold(visible(chat.title) || "?"), width, s.sym.more),
			...(last && last !== chat.title ? [truncateToWidth(s.dim(t.lastMessage(visible(last))), width, s.sym.more)] : []),
			s.dim(ago(chat.at, app.lang)),
			"",
			...wrap(t.removeBody, width),
		],
		options: [{ label: t.removeNo, value: false }, { label: t.removeYes, value: true }],
	});
	return yes === true;
}

/** `/hapus`: chat yang sedang terbuka. */
export async function removeCurrent(app: App): Promise<void> {
	const t = app.t.chats;
	const chat = (await app.during(app.t.loading.chats, () => app.engine.chats())).find((c) => c.current);
	if (!chat) return app.say(t.nothingToRemove);
	if ((await confirmRemove(app, chat)) && (await app.removeChat(chat.path))) app.say(t.removedCurrent);
}

export async function fork(app: App): Promise<void> {
	const t = app.t.chats;
	const all = app.engine.prompts().reverse();
	const entry = await app.card<string>({ title: t.forkTitle, search: true, empty: t.noPrompts, options: all.map((p) => ({ label: p.text.replace(/\s+/g, " ").slice(0, 200), detail: ago(p.at, app.lang), value: p.entry })) });
	if (!entry) return;
	const text = await app.during(app.t.loading.open, () => app.engine.fork(entry));
	if (text) app.editor.setText(text);
	app.note(t.forked, "ok");
}

export async function undo(app: App): Promise<void> {
	const t = app.t.undo;
	// Tugas langsung ke subagent disebut dengan namanya, supaya tidak terbaca sebagai pesan ke agent utama.
	const prompts = app.engine.undoPoints().map((p) => (p.task === undefined ? p : { ...p, text: `${visible(p.task ?? app.t.agents.name)}: ${visible(p.text.replace(/\s+/g, " "))}` }));
	let at = prompts.length - 1;
	if (at < 0) return app.say(t.nothing);
	for (;;) {
		const p = prompts[at]!;
		const plan = await app.during(app.t.loading.plan, () => app.engine.undoPlan(p.entry));
		const label = p.text.replace(/\s+/g, " ");
		const files = plan.items.length > 0;
		const touched = plan.items.some((i) => i.touchedSince);
		const pick = await app.card<"both" | "files" | "chat" | "other">({
			title: t.title(label.length > 40 ? `${label.slice(0, 39).trimEnd()}…` : label),
			careful: true,
			body: (width, s) => {
				const names = Math.min(Math.max(...plan.items.map((i) => i.path.length), 0), Math.max(10, width - 34));
				return [
					...(files ? [] : wrap(s.dim(t.noFiles), width)),
					...plan.items.flatMap((i) => wrap(`${visible(i.path).padEnd(names)}  ${s.dim(t.action[i.action])}${i.touchedSince ? s.warn(` ! ${t.touched}`) : ""}`, width)),
					...(files ? ["", ...wrap(s.dim(t.cannot), width)] : []),
					...(touched ? wrap(s.warn(`! ${t.touchedNote}`), width) : []),
					...(plan.skipped.length ? wrap(s.dim(t.skipped(plan.skipped.slice(0, 5).map(visible).join(", "), plan.skipped.length)), width) : []),
				];
			},
			options: [
				...(files ? [{ label: t.both, value: "both" as const }, { label: t.filesOnly, value: "files" as const }] : []),
				{ label: t.chatOnly, value: "chat" },
				...(prompts.length > 1 ? [{ label: t.other, value: "other" as const }] : []),
			],
		});
		if (!pick) return;
		if (pick === "other") {
			const entry = await app.card<string>({ title: t.pick, search: true, options: [...prompts].reverse().map((x) => ({ label: x.text.replace(/\s+/g, " ").slice(0, 200), detail: `${ago(x.at, app.lang)}${x.turn ? ` · ${t.changed}` : ""}`, value: x.entry })) });
			if (!entry) return;
			at = prompts.findIndex((x) => x.entry === entry);
			continue;
		}
		const text = await app.during(app.t.loading.restoring, () => app.engine.undo(p.entry, pick, plan));
		if (text !== null && app.editor.empty) app.editor.setText(text);
		app.note(pick === "chat" ? t.doneChat : t.done(plan.items.length), "ok");
		return;
	}
}

export async function history(app: App): Promise<void> {
	const t = app.t.chats;
	const pick = await app.card<string>({ title: t.historyTitle, search: true, empty: t.noHistory, // Perintah tanpa isi, seperti /cost, lebih cepat diketik daripada dicari.
		options: app.history.items.filter((x) => !/^\/[\w-]+\s*$/.test(x)).reverse().map((x) => ({ label: x.replace(/\s+/g, " ").slice(0, 200), value: x })) });
	if (pick) app.editor.setText(pick);
}

// --- setelan ---------------------------------------------------------------------------------------------------------

type Key = keyof Settings;

export async function settings(app: App): Promise<void> {
	const box = await app.during(app.t.loading.sandbox, () => probeSandbox());
	let at = 0;
	for (;;) {
		const t = app.t.settings;
		const words = (k: Key, v: unknown): string => {
			if (k === "dailyLimit" || k === "sessionLimit" || k === "agentCredits") return Number(v) > 0 ? app.t.ui.balanceShort(plain(Number(v), app.lang)).replace(/^\S+ /, "") : app.t.limits.none;
			if (k === "agentMinutes") return Number(v) ? app.t.agents.minutes(Number(v)) : app.t.limits.none;
			if (k === "verifyRounds") return t.rounds(Number(v));
			if (k === "testCommand") return String(v);
			if (k === "model") return v === AUTO_MODEL ? app.t.models.auto : String(v);
			if (k === "baseUrl") return app.s.endpointFromEnv ? `${app.s.baseUrl() ?? "?"} (GRIPHUB_BASE_URL)` : String(v) || "GripHub Router";
			if (k === "searxngUrl") return app.s.searxngEnv ? `${app.s.searxngEnv} (GRIPHUB_SEARXNG_URL)` : String(v) || t.searxngUrlOff;
			if (k === "thinking") return app.t.thinking.level[v as Thinking];
			if (k === "mode") return app.t.mode[v as Mode];
			if (k === "suggest") return (t.values.suggest as Record<string, string>)[String(v)] ?? String(v);
			if (k === "blockedModels") return t.count((v as string[]).length);
			return (t.values[k as keyof typeof t.values] as Record<string, string>)[String(v)] ?? String(v);
		};
		const keys: Key[] = ["language", "replyLanguage", "baseUrl", "searxngUrl", "model", "thinking", "smartMax", "blockedModels", "mode", "dailyLimit", "sessionLimit", "compaction", "theme", "animation", "symbols", "notify", "verify", "verifyRounds", "agentMinutes", "agentCredits", "askCostly", "askBig", "memory", "suggest", "sandbox"];
		// Batas dalam kredit tidak berlaku di endpoint khusus.
		if (app.s.isCustom()) for (const x of ["dailyLimit", "sessionLimit", "agentCredits", "askCostly"] as const) keys.splice(keys.indexOf(x), 1);
		const k = await app.card<Key>({ title: t.title, start: at, values: true, options: keys.map((x) => ({ label: t.names[x as keyof typeof t.names], detail: x === "sandbox" && app.s.settings.sandbox && box.why ? app.t.sandbox.off[box.why] : words(x, app.s.settings[x]), value: x })) });
		if (!k) return;
		at = keys.indexOf(k);
		if (k === "model") await model(app);
		else if (k === "baseUrl") {
			if (app.s.endpointFromEnv) {
				app.note(t.baseUrlFromEnv, "warn");
				continue;
			}
			const v = await askEndpoint(app);
			if (v !== null) await useEndpoint(app, v);
		}
		else if (k === "searxngUrl") {
			if (app.s.searxngEnv) {
				app.note(t.searxngUrlFromEnv, "warn");
				continue;
			}
			const v = await app.ask({
				title: t.names[k],
				body: (w) => wrap(t.searxngUrlBody, w),
				placeholder: "http://127.0.0.1:8888",
				initial: app.s.settings.searxngUrl,
				check: (x) => (x.trim() === "" || VALID.searxngUrl(x.trim()) ? null : t.searxngUrlBad),
			});
			if (v !== null) await app.saveSetting({ searxngUrl: v.trim() });
		}
		else if (k === "thinking") await thinking(app);
		else if (k === "blockedModels") await blockedModels(app);
		else if (k === "suggest") await suggest(app);
		else if (k === "dailyLimit") {
			const v = await app.ask({ title: t.names[k], body: (w) => wrap(app.t.limits.askBody, w), placeholder: "50", check: (x) => (parseLimit(x) ? null : app.t.limits.usage) });
			if (v) await setLimit(app, "daily", parseLimit(v)!.value);
		} else if (k === "sessionLimit") {
			const v = await app.ask({ title: t.names[k], body: (w) => wrap(t.sessionDefault, w), placeholder: String(DEFAULTS[k]), check: (x) => (parseLimit(x) ? null : app.t.limits.usage) });
			if (v) await app.saveSetting({ sessionLimit: parseLimit(v)!.value });
		} else if (k === "agentCredits" || k === "agentMinutes") {
			const v = await app.ask({ title: t.names[k], body: (w) => wrap(k === "agentCredits" ? app.t.agents.askCredits : app.t.agents.askMinutes, w), placeholder: String(DEFAULTS[k]), check: (x) => (parseLimit(x) && VALID[k](parseLimit(x)!.value) ? null : app.t.limits.usage) });
			if (v) await app.saveSetting({ [k]: parseLimit(v)!.value });
		} else {
			const choices: unknown[] = k === "smartMax" ? [0, 1, 2] : k === "verifyRounds" ? [0, 1, 2, 3, 5, 10, 20] : k === "animation" || k === "verify" || k === "askCostly" || k === "askBig" || k === "memory" || k === "sandbox" ? [true, false] : k === "mode" ? ["ask_risky", "ask_all"] : Object.keys(t.values[k as keyof typeof t.values]);
			const v = await app.card<{ v: unknown }>({ title: t.names[k as keyof typeof t.names], options: choices.map((c) => ({ label: words(k, c), value: { v: c }, current: app.s.settings[k] === c, ...(DEFAULTS[k] === c && { detail: t.default }) })) });
			if (!v || !VALID[k](v.v)) continue;
			await app.saveSetting({ [k]: v.v } as Partial<Settings>);
			if (k === "language") app.setLanguage();
			if (k === "mode") app.setMode(v.v as Mode);
			if (k === "replyLanguage") app.say(t.nextChat, 6_000);
			app.restyle();
		}
	}
}

/** Siapa yang menulis saran pesan berikutnya. */
async function suggest(app: App): Promise<void> {
	const t = app.t.settings;
	const now = app.s.settings.suggest;
	const all = ["session", "cheapest", "other", "off"] as const;
	const own = !["session", "cheapest", "off"].includes(now);
	const v = await app.card<(typeof all)[number]>({
		title: t.names.suggest,
		options: all.map((x) => ({ label: x === "other" && own ? `${t.values.suggest.other}: ${now}` : t.values.suggest[x], detail: t.suggestNote[x], value: x, current: x === "other" ? own : now === x })),
	});
	if (!v) return;
	if (v !== "other") return app.saveSetting({ suggest: v });
	const id = await app.card<string>({ title: t.values.suggest.other, search: true, options: orderModels(allModels(app.s)).map((m) => ({ label: m.id, detail: app.s.isCustom() ? "" : price(m, app.lang), value: m.id, current: now === m.id })) });
	if (id) await app.saveSetting({ suggest: id });
}

/** Model yang tidak boleh dipilih Router Pintar. */
async function blockedModels(app: App): Promise<void> {
	const t = app.t.settings;
	for (;;) {
		const blocked = app.s.settings.blockedModels;
		const id = await app.card<string>({ title: t.names.blockedModels, search: true, hint: t.blockedHint, options: orderModels(allModels(app.s)).map((m) => ({ label: m.id, detail: blocked.includes(m.id) ? t.blocked : price(m, app.lang), value: m.id, current: blocked.includes(m.id) })) });
		if (!id) return;
		await app.saveSetting({ blockedModels: blocked.includes(id) ? blocked.filter((x) => x !== id) : [...blocked, id] });
	}
}

// --- laporan ---------------------------------------------------------------------------------------------------------

export async function report(app: App): Promise<void> {
	const t = app.t.report;
	const r = await app.fetching(app.t.loading.report, () => makeReport(app.s, app.version, [`Model: ${app.engine.currentModel()}`, `Mode: ${app.mode}`]));
	if (r.stopped) return;
	const text = r.value;
	const save = await app.card<boolean>({ title: t.title, body: (width, s) => [...wrap(s.dim(t.body), width), "", ...wrap(text.trimEnd(), width)], options: [{ label: t.save, value: true }, { label: t.close, value: false }] });
	if (!save) return;
	mkdirSync(app.s.paths.logs, { recursive: true, mode: 0o700 });
	const file = join(app.s.paths.logs, `laporan-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.md`);
	writeFileSync(file, text, { mode: 0o600 });
	app.note(t.saved(file, `${REPO_URL}/issues/new`), "ok");
}
