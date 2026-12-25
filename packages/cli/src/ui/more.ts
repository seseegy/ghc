/** Ingatan, isi konteks, antrean, nama dan sematan chat, ekspor, dan permintaan siap pakai. */

import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { atomicWrite, backupOf, changeFact, cleanFact, isObject, MAX_FACT, type MemoryScope, plainText, readFacts, readStore, type StoreSpec, tokensOf, updateStore } from "@griphub-code/core";
import type { ContextView } from "../agent/context.ts";
import { cleanInstructions, MAX_INSTRUCTIONS } from "../agent/entries.ts";
import type { Job } from "../agent/jobs.ts";
import { exportItems, exportTarget, toHtml, toMarkdown, writeExport } from "../export.ts";
import { bytes, credits, date, duration, tokens } from "../format.ts";
import { visible } from "../policy-check.ts";
import type { Text } from "../text.ts";
import type { App } from "./app.ts";
import { sides } from "./blocks.ts";
import type { Style } from "./style.ts";

const wrap = (text: string, width: number) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, width));

// --- ingatan ---------------------------------------------------------------------------------------------------------

const problemOf = (app: App) => (x: string) => {
	const c = cleanFact(x);
	return c.ok ? null : app.t.memory.problem[c.why](MAX_FACT);
};

/** Kartu usul dari agent. Mengembalikan teks yang disetujui. */
export async function propose(app: App, fact: string, scope: MemoryScope, replaces: string | null, signal: AbortSignal | undefined): Promise<string | null> {
	const t = app.t.memory;
	let text = fact;
	for (;;) {
		const now = text;
		const a = await app.card<"save" | "edit" | "no">(
			{
				title: t.ask,
				armMs: 300,
				body: (width, s) => [...wrap(s.bold(visible(now)), width), "", ...wrap(s.dim(t.where[scope]), width), ...(replaces ? wrap(s.dim(t.replaces(visible(replaces))), width) : [])],
				options: [
					{ label: t.save, value: "save" },
					{ label: t.edit, value: "edit" },
					{ label: t.no, value: "no" },
				],
			},
			signal,
		);
		if (a === "save") return now;
		if (a !== "edit") return null;
		const v = await app.ask({ title: t.edit, initial: now, check: problemOf(app) }, signal);
		if (v) {
			const c = cleanFact(v);
			if (c.ok) text = c.text;
		}
	}
}

export async function memory(app: App, args: string): Promise<void> {
	const t = app.t.memory;
	const files = app.engine.memoryFiles;
	const add = async (scope: MemoryScope, raw: string) => {
		const c = cleanFact(raw);
		if (!c.ok) return app.say(t.problem[c.why](MAX_FACT), 6_000);
		const done = await changeFact(files[scope], null, c.text, app.engine.memoryTitle(scope));
		app.note(done ? t.saved(visible(c.text)) : t.known, done ? "ok" : "info");
	};
	// `/memory pakai pnpm`: langsung disimpan untuk proyek ini.
	if (args) return add("project", args);
	for (let at = 0; ; ) {
		const facts = (["project", "user"] as const).flatMap((scope) => readFacts(files[scope]).map((text) => ({ scope, text })));
		type Pick = { do: "add" } | { do: "file"; scope: MemoryScope } | { do: "fact"; scope: MemoryScope; text: string };
		const left = app.engine.memory().left;
		const options = [
			...facts.map((f) => ({ label: visible(f.text), detail: t.scope[f.scope], value: { do: "fact", ...f } as Pick })),
			{ label: t.add, value: { do: "add" } as Pick },
			{ label: t.open, value: { do: "file", scope: "project" } as Pick },
		];
		const pick: Pick | null = await app.card<Pick>({
			title: t.title,
			start: Math.min(at, options.length - 1),
			body: (width, s) => [
				...wrap(s.dim(facts.length ? t.body : t.none), width),
				...(app.settings.memory ? [] : wrap(s.warn(`! ${t.off}`), width)),
				...(left && app.settings.memory ? wrap(s.warn(`! ${t.tooMany(left)}`), width) : []),
			],
			options,
		});
		if (!pick) return;
		at = options.findIndex((o) => o.value === pick);
		if (pick.do === "add") {
			const v = await app.ask({ title: t.add, placeholder: t.example, check: problemOf(app) });
			if (!v) continue;
			const scope = await app.card<MemoryScope>({ title: t.forWhat, options: [{ label: t.scope.project, detail: basename(app.project), value: "project" }, { label: t.scope.user, detail: t.everywhere, value: "user" }] });
			if (scope) await add(scope, v);
		} else if (pick.do === "file") {
			const scope = await app.card<MemoryScope>({ title: t.open, options: [{ label: t.scope.project, detail: tilde(files.project), value: "project" }, { label: t.scope.user, detail: tilde(files.user), value: "user" }] });
			if (!scope) continue;
			const file = files[scope];
			const text = app.editText(existsSync(file) ? readFileSync(file, "utf8") : `# ${app.engine.memoryTitle(scope)}\n\n- `);
			if (text !== null) atomicWrite(file, `${text.trimEnd()}\n`);
		} else {
			const a = await app.card<"edit" | "delete" | "back">({ title: t.scope[pick.scope], body: (width) => wrap(visible(pick.text), width), options: [{ label: t.edit, value: "edit" }, { label: t.remove, value: "delete" }, { label: app.t.agents.back, value: "back" }] });
			if (a === "delete") await changeFact(files[pick.scope], pick.text, null, "");
			else if (a === "edit") {
				const v = await app.ask({ title: t.edit, initial: pick.text, check: problemOf(app) });
				const c = v ? cleanFact(v) : null;
				if (c?.ok) await changeFact(files[pick.scope], pick.text, c.text, "");
			}
		}
	}
}

const tilde = (p: string) => (p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);

// --- prompt buatan pengguna ------------------------------------------------------------------------------------------

/** Memasang, mengganti, atau (dengan teks kosong) menghapus prompt untuk chat yang terbuka. */
export function usePrompt(app: App, raw: string): void {
	const t = app.t.sessionPrompt;
	const e = app.engine;
	const text = cleanInstructions(raw);
	const key = app.s.key();
	if (key && text.includes(key)) return app.say(app.t.ui.keyInMessage, 8_000);
	if (text.length > MAX_INSTRUCTIONS) return app.say(t.tooLong(text.length, MAX_INSTRUCTIONS), 8_000);
	if (text === (e.instructions ?? "")) return app.say(text ? t.same : t.nothing, 5_000);
	e.setInstructions(text || null);
	// Prompt berubah berarti simpanan router untuk isi chat ini tidak terpakai sekali.
	const fresh = e.prompts().length ? e.context().carry?.fresh : undefined;
	const reread = fresh === undefined ? "" : ` ${t.reread(credits(fresh, app.lang))}`;
	app.note(`${text ? t.set(tokens(tokensOf(text.length), app.lang)) : t.removed}${reread}`, "ok");
}

/** Prompt yang terbawa di chat yang dibuka selalu disebut: berkas chat bisa berasal dari perangkat lain. */
export function promptNote(app: App): void {
	const now = app.engine.instructions;
	if (now) app.note(app.t.sessionPrompt.active(short(visible(now))));
}

const short = (text: string) => (text.length > 160 ? `${text.slice(0, 160)}…` : text);

export async function prompt(app: App, args: string): Promise<void> {
	const t = app.t.sessionPrompt;
	if (/^(?:hapus|off|clear)$/i.test(args)) return usePrompt(app, "");
	if (args) return usePrompt(app, args);
	const now = app.engine.instructions;
	const pick = await app.card<"write" | "editor" | "remove">({
		title: t.title,
		body: (width, s) => {
			if (!now) return wrap(s.dim(t.none), width);
			const lines = now.split("\n").flatMap((l) => wrap(visible(l), width));
			return [...lines.slice(0, 12), ...(lines.length > 12 ? [s.dim(app.t.chat.moreLines(lines.length - 12))] : []), "", ...wrap(s.dim(t.rules), width)];
		},
		options: [{ label: now ? t.replace : t.write, value: "write" }, { label: t.editor, value: "editor" }, ...(now ? [{ label: t.remove, value: "remove" as const }] : [])],
	});
	if (pick === "remove") return usePrompt(app, "");
	if (pick === "editor") {
		const text = app.editText(now ?? "");
		if (text !== null) usePrompt(app, text);
	} else if (pick === "write") {
		// Kolomnya satu baris; yang berbaris-baris diubah di editor.
		const v = await app.ask({ title: t.title, placeholder: t.example, ...(now && !now.includes("\n") && { initial: now }), check: (x) => (x.length > MAX_INSTRUCTIONS ? t.tooLong(x.length, MAX_INSTRUCTIONS) : null) });
		if (v) usePrompt(app, v);
	}
}

// --- isi konteks -----------------------------------------------------------------------------------------------------

export function context(app: App): void {
	app.showPanel("context", (width, s) => contextLines(app.engine.context(), width, s, app.t, app.lang, app.engine.settings.compaction));
}

export function contextLines(v: ContextView, width: number, s: Style, t: Text, lang: "id" | "en", compaction: string): string[] {
	const x = t.context;
	const limit = v.compactAt ?? v.window;
	const pct = limit ? Math.min(100, (v.total / limit) * 100) : null;
	const out = wrap(`${s.bold(x.total(`${v.measured ? "" : "~"}${tokens(v.total, lang)}`, limit ? tokens(limit, lang) : null))}${s.dim(` ${s.sym.dot} ${v.model}`)}`, width);
	if (pct !== null) {
		const bar = Math.min(40, width - 6);
		const full = Math.max(v.total ? 1 : 0, Math.round((pct / 100) * bar));
		const paint = pct >= 80 ? s.warn : s.accent;
		out.push(`${paint((s.unicode ? "█" : "#").repeat(full))}${s.dim((s.unicode ? "░" : "-").repeat(bar - full))} ${Math.round(pct)}%`);
		if (v.compactAt && v.window && compaction !== "off") out.push(...wrap(s.dim(x.until(tokens(v.compactAt, lang), tokens(v.window, lang))), width));
	}
	out.push("");
	const all = v.parts.reduce((n, p) => n + p.tokens, 0) || 1;
	const name = Math.min(24, width - 14);
	// Bagian-bagiannya dihitung sendiri, jadi diskalakan ke angka router supaya jumlahnya cocok.
	const scale = v.measured ? v.total / all : 1;
	for (const p of v.parts) {
		const share = Math.round((p.tokens / all) * 100);
		out.push(`${visible(x.part[p.kind]).slice(0, name).padEnd(name)} ${tokens(Math.round(p.tokens * scale), lang).padStart(7)} ${s.dim(`${share < 1 ? "<1" : share}%`.padStart(4))}`);
	}
	if (v.carry) out.push("", ...wrap(v.carry.cached === v.carry.fresh ? x.carryFlat(credits(v.carry.cached, lang)) : x.carry(credits(v.carry.cached, lang), credits(v.carry.fresh, lang)), width), ...(v.carry.floored ? wrap(s.dim(x.floored), width) : []));
	if (v.largest.length) out.push("", s.dim(x.largest), ...v.largest.map((l) => sides(`${l.tool} ${visible(l.what.replace(/\s+/g, " "))}`, s.dim(tokens(l.tokens, lang)), width, s.sym.more)));
	out.push("", ...wrap(s.dim(compaction === "off" ? x.compactOff : x.compact), width));
	return out;
}

// --- antrean ---------------------------------------------------------------------------------------------------------

export async function queue(app: App): Promise<void> {
	const t = app.t.queue;
	for (;;) {
		const all = app.engine.queue();
		if (!all.length) return app.say(t.none, 5_000);
		const m = await app.card({ title: t.title, options: all.map((q) => ({ label: visible(q.text.replace(/\s+/g, " ")).slice(0, 200), detail: t.how[q.how], value: q })) });
		if (!m) return;
		const a = await app.card<"now" | "edit" | "remove" | "back">({
			title: t.how[m.how],
			body: (width) => wrap(visible(m.text), width),
			options: [...(m.how === "queue" ? [{ label: t.now, value: "now" as const }] : []), { label: t.edit, value: "edit" }, { label: t.remove, value: "remove" }, { label: app.t.agents.back, value: "back" }],
		});
		if (a === null) return;
		if (a === "back") continue;
		if (!(await app.engine.changeQueue(m, a === "now" ? "now" : "remove"))) app.say(t.gone, 5_000);
		else if (a === "edit") {
			app.editor.setText([m.text, app.editor.empty ? "" : app.editor.getExpandedText()].filter(Boolean).join("\n\n"));
			return;
		}
	}
}

// --- nama dan sematan ------------------------------------------------------------------------------------------------

export interface ChatMarks {
	pinned: string[];
	names: Record<string, string>;
}

/** Kunci setiap chat adalah nama berkasnya, yang unik di semua proyek. */
export const marksStore = (dir: string): StoreSpec<ChatMarks> => ({
	file: join(dir, "chats.json"),
	version: 1,
	empty: () => ({ pinned: [], names: {} }),
	valid: (v) => isObject(v) && Array.isArray(v.pinned) && v.pinned.every((x) => typeof x === "string") && isObject(v.names) && Object.values(v.names).every((x) => typeof x === "string"),
});

export const readMarks = (dir: string): ChatMarks => {
	try {
		return readStore(marksStore(dir));
	} catch {
		return { pinned: [], names: {} };
	}
};

const chatKey = (app: App): string | null => {
	const f = app.engine.session.sessionManager.getSessionFile();
	return f && app.engine.prompts().length ? basename(f) : null;
};

export async function rename(app: App, args: string): Promise<void> {
	const t = app.t.marks;
	const key = chatKey(app);
	if (!key) return app.say(t.empty, 5_000);
	const old = app.engine.chatName ?? "";
	const raw = args || (await app.ask({ title: t.rename, initial: old, placeholder: t.renameHint }));
	if (raw === null || raw === undefined) return;
	const name = plainText(raw).replace(/\s+/g, " ").trim().slice(0, 80);
	app.engine.rename(name);
	await updateStore(marksStore(app.s.paths.dir), (m) => {
		const names = { ...m.names };
		if (name) names[key] = name;
		else delete names[key];
		return { ...m, names };
	});
	app.say(name ? t.renamed(visible(name)) : t.unnamed, 5_000);
}

/** Nama yang diketik pengguna juga isi chat, jadi ikut hilang saat chat-nya dihapus. */
export async function forgetMarks(app: App, path: string): Promise<void> {
	const key = basename(path);
	const marks = readMarks(app.s.paths.dir);
	if (!marks.pinned.includes(key) && marks.names[key] === undefined) return;
	await updateStore(marksStore(app.s.paths.dir), (m) => {
		const { [key]: _, ...names } = m.names;
		return { pinned: m.pinned.filter((p) => p !== key), names };
	});
	const { file } = marksStore(app.s.paths.dir);
	copyFileSync(file, backupOf(file));
}

export async function pin(app: App): Promise<void> {
	const t = app.t.marks;
	const key = chatKey(app);
	if (!key) return app.say(t.empty, 5_000);
	const m = await updateStore(marksStore(app.s.paths.dir), (x) => ({ ...x, pinned: x.pinned.includes(key) ? x.pinned.filter((p) => p !== key) : [...x.pinned, key] }));
	app.say(m.pinned.includes(key) ? t.pinnedNow : t.unpinned, 5_000);
}

// --- ekspor ----------------------------------------------------------------------------------------------------------

export function exportChat(app: App, args: string): void {
	const t = app.t.export;
	const e = app.engine;
	const first = e.prompts()[0];
	if (!first) return app.say(app.t.marks.empty, 5_000);
	const { items, hidden } = exportItems(e.session.sessionManager.getBranch() as any[], { project: app.project, t: app.t, lang: app.lang });
	const title = e.chatName ?? items.find((i) => i.kind === "user")!.text.replace(/\s+/g, " ").slice(0, 80);
	const target = exportTarget(args, app.project, title);
	if (!target) return app.say(t.badName, 6_000);
	const meta = { title, facts: [basename(app.project), date(first.at, app.lang), t.by] };
	try {
		const size = writeExport(target.file, target.format === "html" ? toHtml(items, meta, app.lang) : toMarkdown(items, meta, app.t));
		const shown = target.file.startsWith(`${app.project}/`) ? target.file.slice(app.project.length + 1) : tilde(target.file);
		app.note(`${t.done(visible(shown), bytes(size))}${hidden ? ` ${t.hidden(hidden)}` : ""} ${t.check}`, "ok");
	} catch (err) {
		app.note(t.failed(plainText((err as Error).message)), "bad");
	}
}

// --- permintaan siap pakai -------------------------------------------------------------------------------------------

export const template = (app: App, name: "review" | "explain" | "fix" | "init", args: string): Promise<void> | void => {
	const t = app.t.templates;
	if (name === "init") return app.submit(t.init(existsSync(join(app.project, "AGENTS.md")), args), "steer");
	if (name === "explain" && !args) return app.say(t.explainUsage, 6_000);
	return app.submit(t[name](args), "steer");
};

// --- pekerjaan latar -------------------------------------------------------------------------------------------------

export const jobFacts = (app: App, j: Job): string => [j.state === "running" ? "" : j.state === "failed" && j.code !== null ? app.t.tool.code(j.code) : app.t.jobs.state[j.state], duration((j.ended ?? Date.now()) - j.started, app.lang)].filter(Boolean).join(" · ");

export async function job(app: App, j: Job): Promise<"back" | "close"> {
	const t = app.t.jobs;
	const a = await app.card<"stop" | "back">({
		title: visible(j.title),
		body: (width, s) => [...wrap(`${s.accent("$")} ${visible(j.command)}`, width), s.dim(jobFacts(app, j)), "", ...j.output.trimEnd().split("\n").slice(-12).flatMap((l) => wrap(s.dim(visible(l).slice(0, 500)), width))],
		options: [...(j.state === "running" ? [{ label: t.stop, value: "stop" as const }] : []), { label: app.t.agents.back, value: "back" }],
	});
	if (a === "stop") await app.engine.jobs.stop(j, "user");
	return a === null ? "close" : "back";
}

/** Menutup chat menghentikan pekerjaannya, jadi ditanyakan dulu. */
export async function leaveJobs(app: App): Promise<boolean> {
	const n = app.engine.jobs.active.length;
	if (!n) return true;
	const t = app.t.jobs;
	return (await app.card<boolean>({ title: t.leaveTitle(n), careful: true, body: (width) => [...app.engine.jobs.active.map((j) => `  ${visible(j.title)}`), "", ...wrap(t.leaveBody, width)], options: [{ label: t.stay, value: false }, { label: t.leave, value: true }] })) === true;
}

// --- skill dan salin -------------------------------------------------------------------------------------------------

export function skills(app: App): void {
	const all = app.engine.session.resourceLoader.getSkills().skills;
	app.showPanel("skills", (width, s) => {
		const t = app.t.skill;
		if (!all.length) return wrap(t.none, width);
		return [...all.flatMap((k) => [s.name(`/skill:${visible(k.name)}`), ...wrap(s.dim(plainText(k.description).replace(/\s+/g, " ").trim()), width - 2).slice(0, 3).map((l) => `  ${l}`)]), "", ...wrap(s.dim(t.how), width)];
	});
}

/** Blok kode terakhir di dalam pagar ```; null bila tidak ada. */
export const lastCode = (text: string): string | null => [...text.matchAll(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?^[ \t]*\2[ \t]*$/gm)].at(-1)?.[3] ?? null;

export function copy(app: App, args: string): void {
	const text = app.engine.session.getLastAssistantText()?.trim();
	if (!text) return app.say(app.t.ui.nothingToCopy, 5_000);
	const code = /^(?:code|kode)$/i.test(args.trim());
	const body = code ? lastCode(text) : text;
	if (body === null) return app.say(app.t.ui.noCode, 5_000);
	app.copy(plainText(body));
	app.say(code ? app.t.ui.copiedCode : app.t.ui.copiedAnswer, 6_000);
}
