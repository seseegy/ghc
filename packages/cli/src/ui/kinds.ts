/** Subagent buatan sendiri di terminal: daftarnya, isinya, membuat, mengubah, dan memberi tugas. */

import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type AgentKind, KindError, type KindDraft, parseKind, slugOf, writeKind } from "@griphub-code/core";
import { EngineError } from "../agent/engine.ts";
import { dropKind, keepKind, kindFacts, listKinds, problemText, reviewTask, UntrustedFolder } from "../kinds.ts";
import { visible } from "../policy-check.ts";
import type { App } from "./app.ts";

const wrap = (text: string, width: number) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, width));

const place = (app: App, from: AgentKind["from"]) => (from === "folder" ? ({ from, project: app.project } as const) : ({ from: "mine" } as const));

/** Mengembalikan true bila subagent mulai bekerja, supaya daftarnya bisa langsung memperlihatkannya. */
export async function manageKinds(app: App): Promise<boolean> {
	const t = app.t.kinds;
	for (let at = 0; ; ) {
		const l = listKinds(app.s, app.project, app.lang);
		const options = [
			...l.kinds.map((k) => ({ label: visible(k.name), detail: [t.from[k.from], k.hidden ? t.hidden : visible(k.about)].join(" · "), value: k as AgentKind | "add" })),
			{ label: t.add, value: "add" as const },
		];
		const pick = await app.card<AgentKind | "add">({
			title: t.title,
			below: true,
			start: Math.min(at, options.length - 1),
			body: (width, s) => [
				...wrap(s.dim(t.body), width),
				...(l.folder === "ask" || l.folder === "declined" ? wrap(s.warn(`! ${l.folder === "ask" ? t.pending : t.declined}`), width) : []),
				...l.bad.flatMap((b) => wrap(s.warn(`! ${t.bad(visible(b.id), problemText(b, app.lang))}`), width)),
			],
			options,
		});
		if (!pick) return false;
		at = options.findIndex((o) => o.value === pick);
		if (pick === "add") await create(app);
		else if (await open(app, pick)) return true;
	}
}

async function open(app: App, k: AgentKind): Promise<boolean> {
	const t = app.t.kinds;
	const act = await app.card<"give" | "edit" | "remove" | "back">({
		title: visible(k.name),
		body: (width, s) => [
			...wrap(visible(k.about), width),
			...wrap(s.dim([t.from[k.from], ...kindFacts(k, app.lang)].join(` ${s.sym.dot} `)), width),
			...(k.commands.length ? ["", s.bold(t.commandsHead), ...k.commands.flatMap((c) => wrap(`  ${visible(c)}`, width))] : []),
			...(k.paths.length ? ["", s.bold(t.pathsHead), ...k.paths.flatMap((c) => wrap(`  ${visible(c)}`, width))] : []),
			...(k.text && k.from !== "builtin" ? ["", s.bold(t.textHead), ...wrap(visible(k.text), width)] : []),
		],
		options: [
			{ label: t.give, value: "give" },
			...(k.from === "builtin" ? [] : [{ label: t.edit, value: "edit" as const }, { label: t.remove, value: "remove" as const }]),
			{ label: app.t.agents.back, value: "back" },
		],
	});
	if (act === "give") return give(app, k);
	if (act === "edit") await write(app, k, k);
	if (act === "remove" && (await app.card<boolean>({ title: t.removeTitle(visible(k.name)), careful: true, body: (w) => wrap(t.removeBody, w), options: [{ label: app.t.agents.back, value: false }, { label: t.remove, value: true }] }))) {
		if (await guarded(app, () => dropKind(app.s, place(app, k.from), k.id))) app.say(t.removed(visible(k.name)), 5_000);
	}
	return false;
}

async function give(app: App, k: AgentKind): Promise<boolean> {
	const t = app.t.kinds;
	const review = k.from === "builtin" && k.id === "reviewer";
	const said = await app.ask({ title: t.giveTitle(visible(k.name)), hint: review ? t.reviewHint : t.giveHint, ...(review && { empty: true }) });
	if (said === null || (!said.trim() && !review)) return false;
	const key = app.s.key();
	if (key && said.includes(key)) return app.say(app.t.ui.keyInMessage, 8_000), false;
	try {
		app.engine.startAgent(k.id, said.trim() || (await reviewTask(app.engine, app.lang)));
		app.say(t.started(visible(k.name)), 5_000);
		return true;
	} catch (e) {
		if (!(e instanceof EngineError)) throw e;
		app.say(e.code === "agent_busy" ? t.busy : e.code === "agent_planned" ? t.planned : t.gone, 8_000);
		return false;
	}
}

async function create(app: App): Promise<void> {
	const t = app.t.kinds;
	const name = await app.ask({ title: t.name, placeholder: t.nameHint, check: (v) => (slugOf(v) ? null : t.problem.name()) });
	if (!name) return;
	const about = await app.ask({ title: t.about, placeholder: t.aboutHint });
	if (!about) return;
	const profile = await app.card<AgentKind["profile"]>({ title: t.may, options: (["read", "full"] as const).map((x) => ({ label: t.profile[x], detail: t.profileDetail[x], value: x })) });
	if (!profile) return;
	const from = await app.card<"mine" | "folder">({ title: t.where, options: [{ label: t.everywhere, value: "mine" }, { label: t.here, detail: t.hereDetail, value: "folder" }] });
	if (!from) return;
	await write(app, { name, about, profile, model: profile === "read" ? "hemat" : "chat", commands: [], paths: [], credits: null, minutes: null, text: t.start }, null, from);
}

/** Seluruh berkasnya dibuka di editor. Yang salah dijelaskan dan bisa diperbaiki tanpa kehilangan tulisannya. */
async function write(app: App, d: KindDraft, old: AgentKind | null, from: AgentKind["from"] = old?.from ?? "mine"): Promise<void> {
	const t = app.t.kinds;
	let text: string;
	try {
		text = writeKind(d).replace(/\n---\n/, `\n${t.hints.map((h) => `# ${h}`).join("\n")}\n---\n`);
	} catch (e) {
		if (!(e instanceof KindError)) throw e;
		return app.say(problemText(e, app.lang), 8_000);
	}
	for (;;) {
		const typed = app.editText(text);
		if (typed === null) return;
		text = typed;
		try {
			const kept = await keepKind(app.s, place(app, from), parseKind(text, old?.id ?? "baru", from), old?.id);
			return app.say(t.saved(visible(kept.name)), 5_000);
		} catch (e) {
			const why = e instanceof KindError ? problemText(e, app.lang) : e instanceof UntrustedFolder ? t.untrusted : null;
			if (why === null) throw e;
			const again = await app.card<boolean>({ title: t.badTitle, tone: "warn", body: (w) => wrap(why, w), options: [{ label: t.again, value: true }, { label: t.drop, value: false }] });
			if (!again) return;
		}
	}
}

async function guarded(app: App, act: () => Promise<unknown>): Promise<boolean> {
	try {
		await act();
		return true;
	} catch (e) {
		const why = e instanceof KindError ? problemText(e, app.lang) : e instanceof UntrustedFolder ? app.t.kinds.untrusted : null;
		if (why === null) throw e;
		app.say(why, 8_000);
		return false;
	}
}
