/**
 * Tool milik agent. `read`, `edit`, dan `write` memakai buatan pi; sisanya ditulis di sini supaya hasilnya dipotong di
 * awal dan akhir, tidak butuh `rg` atau `fd`, dan tidak mewarisi kunci.
 */

import { type Asked, looseQuestions, MAX_CHOICES, MAX_QUESTIONS } from "./ask.ts";
import { JOB_MINUTES, MAX_JOBS } from "./jobs.ts";
import type { ProposeCall } from "./propose.ts";
import { type AgentView, MAX_AGENTS } from "./subagents.ts";
import type { BashOperations, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { COMMAND_TIMEOUT_S, failureNote, globToRegex, looksBlocked, grepFiles, headTail, listFiles, plainText, saveOutput, searchPaths } from "@griphub-code/core";

type Tool = ToolDefinition<any, any, any>;
type Pi = typeof import("@earendil-works/pi-coding-agent");

export interface Step {
	text: string;
	state: "todo" | "active" | "done";
}

export interface ToolHost {
	project: string;
	/** Environment untuk perintah: tanpa kunci GripHub, dengan variabel pengguna yang disembunyikan dari pi. */
	env: () => NodeJS.ProcessEnv;
	/** Ada sandbox di perangkat ini dan tidak dimatikan. */
	sandboxed: boolean;
	/** Mengurung perintah menurut isinya. [note] ditambahkan ke hasil yang tampaknya terhalang. */
	confine: (command: string, outside: boolean) => Promise<{ command: string; note: string }>;
	outputDir: () => string;
	/** Berkas yang isinya tidak boleh muncul di hasil pencarian. */
	secret: (path: string) => boolean;
	steps: (steps: Step[]) => void;
	/** Menampilkan rencana dan menunggu keputusan; teksnya dibaca model. */
	plan: (plan: string, signal: AbortSignal | undefined) => Promise<string>;
}

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const object = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", properties, required, additionalProperties: false }) as any;
const text = (t: string) => [{ type: "text" as const, text: t }];

const cutNote = (file: string) => (lines: number, bytes: number) => `[... ${lines} lines (${Math.round(bytes / 1024)} KB) left out here. Full output: ${file} — read or grep that file if you need the middle ...]`;

const MAX_CAPTURE = 32 * 1024 * 1024;

/** Menjalankan satu perintah dan mengumpulkan keluarannya. Dipakai tool `bash` dan `!perintah`. */
export async function runShell(
	ops: BashOperations,
	o: { command: string; cwd: string; env: NodeJS.ProcessEnv; timeout: number; signal?: AbortSignal | undefined; onData?: (tail: string) => void; /** Menerima cara membaca seluruh keluarannya selagi berjalan. */ peek?: (read: () => string) => void },
): Promise<{ output: string; code: number | null; ended: "exit" | "timeout" | "aborted"; ms: number }> {
	const chunks: Buffer[] = [];
	let size = 0;
	let dropped = 0;
	let last = 0;
	const started = performance.now();
	const onData = (b: Buffer) => {
		if (size < MAX_CAPTURE) {
			chunks.push(b);
			size += b.length;
		} else dropped += b.length;
		if (o.onData && performance.now() - last > 150) {
			last = performance.now();
			o.onData(plainText(Buffer.concat(chunks.slice(-20)).toString("utf8")).slice(-2_000));
		}
	};
	// Baris yang ditimpa dengan \r (bilah kemajuan) hanya menyisakan yang terakhir.
	const whole = () => plainText(Buffer.concat(chunks).toString("utf8").replace(/\r\n/g, "\n").replace(/[^\n]*\r(?!\n)/g, "")) + (dropped ? `\n[${dropped} more bytes were not kept]` : "");
	o.peek?.(whole);
	let code: number | null = null;
	let ended: "exit" | "timeout" | "aborted" = "exit";
	try {
		code = (await ops.exec(o.command, o.cwd, { onData, timeout: o.timeout, env: o.env, ...(o.signal && { signal: o.signal }) })).exitCode;
	} catch (e) {
		const message = String((e as Error)?.message ?? e);
		if (message === "aborted") ended = "aborted";
		else if (message.startsWith("timeout:")) ended = "timeout";
		else throw e;
	}
	return { output: whole(), code, ended, ms: performance.now() - started };
}

const OUTSIDE = { type: "boolean", description: "Only after the sandbox stopped this same command: ask the user to run it without the sandbox" };

function bashTool(ops: BashOperations, h: ToolHost): Tool {
	return {
		name: "bash",
		label: "bash",
		description: `Run a bash command in the project folder. Returns stdout and stderr. Long output keeps its beginning and end, and the full text is saved to a file whose path is given. Commands stop after ${COMMAND_TIMEOUT_S} seconds unless timeout is lower. Start servers in the background with output redirected to a file.${h.sandboxed ? " Commands run in a sandbox: they can write only inside the project, the temp folder and package caches." : ""}`,
		parameters: object({ command: str("The command"), timeout: num(`Seconds before it is stopped, at most ${COMMAND_TIMEOUT_S}`), ...(h.sandboxed && { unsandboxed: OUTSIDE }) }, ["command"]),
		async execute(_id, { command, timeout, unsandboxed }: { command: string; timeout?: number; unsandboxed?: boolean }, signal, onUpdate) {
			const box = await h.confine(command, unsandboxed === true);
			const seconds = timeout && timeout > 0 ? Math.min(timeout, COMMAND_TIMEOUT_S) : COMMAND_TIMEOUT_S;
			const r = await runShell(ops, { command: box.command, cwd: h.project, env: h.env(), timeout: seconds, signal, onData: (tail) => onUpdate?.({ content: text(tail), details: undefined }) });
			const blocked = r.ended === "exit" && Boolean(r.code) && box.note !== "" && looksBlocked(r.output);
			let file: string | undefined;
			const cut = headTail(r.output.trimEnd(), (l, b) => cutNote((file ??= saveOutput(h.outputDir(), r.output)))(l, b));
			const status =
				r.ended === "aborted" ? "Command stopped by the user." : r.ended === "timeout" ? `Command timed out after ${seconds} seconds and was stopped.` : r.code ? `Command exited with code ${r.code}.` : "";
			return {
				content: text([cut.text || (status ? "" : "(no output)"), r.ended === "exit" && r.code && !blocked ? failureNote(command, r.output) : "", status, blocked ? box.note : ""].filter(Boolean).join("\n\n")),
				details: { code: r.code, ended: r.ended, ...(blocked && { blocked }), ms: Math.round(r.ms), lines: r.output.trimEnd() ? r.output.trimEnd().split("\n").length : 0, ...(file && { file }) },
				isError: r.ended !== "exit" || r.code !== 0,
			};
		},
	};
}

function grepTool(h: ToolHost): Tool {
	return {
		name: "grep",
		label: "grep",
		description: "Search file contents in the project with a regular expression. Respects .gitignore. Returns path:line: text.",
		annotations: { readOnlyHint: true },
		parameters: object(
			{
				pattern: str("JavaScript regular expression, or plain text when literal is true"),
				path: str("File or folder to search in (default: the whole project)"),
				glob: str("Only files matching this glob, e.g. *.ts or src/**/*.tsx"),
				literal: { type: "boolean", description: "Treat pattern as plain text" },
				ignoreCase: { type: "boolean", description: "Ignore upper and lower case" },
				context: num("Lines of context around each match, at most 10"),
				limit: num("Maximum matches (default 100)"),
			},
			["pattern"],
		),
		async execute(_id, p: any, signal) {
			const r = await grepFiles(h.project, {
				pattern: p.pattern,
				literal: p.literal === true,
				ignoreCase: p.ignoreCase === true,
				...(p.path && { under: p.path }),
				...(p.glob && { glob: p.glob }),
				context: p.context ?? 0,
				limit: Math.min(500, Math.max(1, p.limit ?? 100)),
				...(signal && { signal }),
				skip: h.secret,
			});
			const lines: string[] = [];
			let last: { path: string; line: number } | null = null;
			for (const hit of r.hits) {
				if (last && (p.context ?? 0) > 0 && (hit.path !== last.path || hit.line > last.line + 1)) lines.push("--");
				lines.push(`${hit.path}${hit.context ? "-" : ":"}${hit.line}${hit.context ? "-" : ":"} ${hit.text}`);
				last = hit;
			}
			if (r.more) lines.push(`[stopped at ${r.matches} matches; narrow the pattern, path or glob for the rest]`);
			const body = lines.length ? plainText(lines.join("\n")) : "No matches.";
			let file: string | undefined;
			const cut = headTail(body, (l, b) => cutNote((file ??= saveOutput(h.outputDir(), body)))(l, b));
			return { content: text(cut.text), details: { matches: r.matches, files: r.files, more: r.more } };
		},
	};
}

function findTool(h: ToolHost): Tool {
	return {
		name: "find",
		label: "find",
		description: "List project files. Respects .gitignore. With a glob (*.ts, src/**/test_*.py) returns matching paths; with plain text finds similar names; without a pattern lists everything.",
		annotations: { readOnlyHint: true },
		parameters: object({ pattern: str("Glob, or part of a file name"), path: str("Folder to list (default: the whole project)"), limit: num("Maximum results (default 300)") }, []),
		async execute(_id, p: any) {
			const { files, more } = await listFiles(h.project);
			const under = String(p.path ?? "").replace(/^\.\/?|\/+$/g, "");
			const inside = under ? files.filter((f) => f.startsWith(`${under}/`)) : files;
			const limit = Math.min(2_000, Math.max(1, p.limit ?? 300));
			let hits = inside;
			if (p.pattern) {
				const re = /[*?[{]/.test(p.pattern) ? globToRegex(p.pattern) : null;
				hits = re ? inside.filter((f) => re.test(f) || (under !== "" && re.test(f.slice(under.length + 1)))) : searchPaths(p.pattern, inside, limit);
			}
			const shown = hits.slice(0, limit);
			const note = hits.length > shown.length ? `\n[${hits.length - shown.length} more; narrow the pattern]` : more ? "\n[the project is very large; this list is incomplete]" : "";
			return { content: text(shown.length ? plainText(shown.join("\n")) + note : p.pattern && /\.\*|\\\w|\\\.|\||\^|\$$/.test(p.pattern) ? "No files found. This pattern is a glob or part of a name, not a regular expression." : "No files found."), details: { files: hits.length } };
		},
	};
}

/** Memaklumi bentuk yang sering salah: daftar sebagai teks JSON, nama field lain, dan status dengan kata lain. */
export function parseSteps(raw: unknown): Step[] {
	let list: unknown = raw;
	if (typeof list === "string") {
		try {
			list = JSON.parse(list);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(list)) return [];
	let active = false;
	return list.slice(0, 30).flatMap((item): Step[] => {
		const o: any = typeof item === "string" ? { text: item } : (item ?? {});
		const label = plainText(String(o.text ?? o.content ?? o.title ?? o.step ?? "")).replace(/\s+/g, " ").trim();
		if (!label || /^(?:none|null|undefined)$/i.test(label)) return [];
		const s = String(o.state ?? o.status ?? "todo").toLowerCase();
		let state: Step["state"] = /^(?:done|complete)/.test(s) ? "done" : /^(?:active|in.?progress|doing|current)/.test(s) ? "active" : "todo";
		if (state === "active" && active) state = "todo";
		active ||= state === "active";
		return [{ text: label.slice(0, 200), state }];
	});
}

function todoTool(h: ToolHost): Tool {
	return {
		name: "todo",
		label: "todo",
		description: "Show the user the steps of a multi-step task. Send the whole list every time; it replaces the previous one. Exactly one step is active while you work.",
		parameters: object(
			{
				steps: {
					type: "array",
					items: object({ text: str("The step, short"), state: { type: "string", enum: ["todo", "active", "done"] } }, ["text", "state"]),
				},
			},
			["steps"],
		),
		prepareArguments: (a: any) => ({ steps: parseSteps(a?.steps ?? a?.todos ?? a) }),
		async execute(_id, p: any) {
			const steps = parseSteps(p.steps);
			h.steps(steps);
			const done = steps.filter((s) => s.state === "done").length;
			return { content: text(steps.length ? `Steps saved: ${done} of ${steps.length} done.` : "The list is empty."), details: { steps } };
		},
	};
}

function planTool(h: ToolHost): Tool {
	return {
		name: "present_plan",
		label: "present_plan",
		description: "Only in plan mode: show the finished plan to the user and wait for their decision. Write it as a short numbered Markdown list.",
		executionMode: "sequential",
		parameters: object({ plan: str("The numbered plan in Markdown") }, ["plan"]),
		async execute(_id, p: any, signal) {
			const answer = await h.plan(plainText(String(p.plan)), signal);
			return { content: text(answer), details: { plan: p.plan } };
		},
	};
}

export interface AgentCall {
	title: string;
	task: string;
	profile: "read" | "full";
	/** Melanjutkan subagent dengan nomor ini. */
	id?: number;
	background?: boolean;
	/** Subagent bernama; menentukan sendiri profil, model, dan batasnya. */
	agent?: string;
}

/** [background]: hanya di layar interaktif; mode skrip selesai bersama jawabannya, jadi tidak ada yang menerima laporannya. */
export function subagentTool(run: (id: string, o: AgentCall, signal: AbortSignal | undefined) => Promise<{ text: string; view: AgentView | null }>, background: boolean): Tool {
	const parameters = object(
		{
			title: str("What it does, in at most six words, in the user's language"),
			task: str("The whole task. The subagent sees nothing of this chat, so include every fact, path and constraint it needs, and say what the report must contain. With id: only the new question or step"),
			profile: { type: "string", enum: ["read", "full"], description: "read (default): only looks, on a cheap model. full: may also change files and run commands, with the same approvals as you. Ignored with id or agent" },
			agent: { type: "string", description: "Name of a prepared subagent from the list in your instructions; it brings its own role, profile and limits. Ignored with id" },
			id: { type: "number", description: "The number at the end of an earlier report: continue that subagent, also after it was interrupted" },
			...(background && { background: { type: "boolean", description: "true: do not wait; you are called with its report. Only with the read profile" } }),
		},
		["title", "task"],
	);
	return {
		name: "subagent",
		label: "subagent",
		description: `Give one self-contained task to a subagent with its own context. Only its report comes back. Up to ${MAX_AGENTS} run at the same time, all in this same folder: when several change files, name in each task the files that are its own. It remembers its work: for a follow-up on the same subject, call it again with its id${background ? "" : ". Every call waits for its report"}.`,
		parameters,
		prepareArguments: (a: unknown) => lenient(a, parameters),
		async execute(id, p: any, signal) {
			const title = plainText(String(p.title ?? "")).replace(/\s+/g, " ").trim().slice(0, 80) || "subagent";
			const r = await run(id, { title, profile: p.profile === "full" ? "full" : "read", task: String(p.task), ...(p.id !== undefined && p.id !== null && { id: Number(p.id) }), ...(background && p.background === true && { background: true }), ...(typeof p.agent === "string" && p.agent.trim() && { agent: p.agent.trim().toLowerCase() }) }, signal);
			return { content: text(r.text), details: r.view ?? undefined, isError: r.view === null || r.view.state === "failed" };
		},
	};
}

/** Hanya untuk agent utama di layar interaktif: di mode skrip dan subagent tidak ada yang menjawab. */
export function askTool(run: (questions: unknown, signal: AbortSignal | undefined) => Promise<{ text: string; ok: boolean; details?: Asked }>): Tool {
	const option = object(
		{
			label: str("The choice, in at most six words"),
			description: str("One sentence: what choosing it means"),
			recommended: { type: "boolean", description: "The one you would choose; at most one per question" },
		},
		["label", "description"],
	);
	return {
		name: "ask",
		label: "ask",
		description: `Ask the user to decide something, with options they can press, and wait for the answer in this same turn. Only when the answer changes the result and you cannot find it out yourself in the project. Put everything you need to know into one call: 1 to ${MAX_QUESTIONS} questions, each with 2 to ${MAX_CHOICES} options. The user can always write their own answer, so do not add an option like "other". Write it in the user's language. Not for permission: risky actions already have their own approval card.`,
		executionMode: "sequential",
		// Batas jumlahnya diperiksa sendiri, supaya penolakannya menyebut apa yang harus dilakukan.
		parameters: object(
			{
				questions: {
					type: "array",
					items: object({ question: str("The question, complete on its own"), header: str("One or two words naming the subject"), options: { type: "array", items: option }, multiple: { type: "boolean", description: "Several options may be chosen together" } }, ["question", "options"]),
				},
			},
			["questions"],
		),
		prepareArguments: (a: any) => ({ questions: looseQuestions(a?.questions ?? a) }),
		async execute(_id, p: any, signal) {
			const r = await run(p.questions, signal);
			return { content: text(r.text), details: r.details, isError: !r.ok };
		},
	};
}

export interface JobCall {
	action: "start" | "output" | "stop";
	title?: string;
	command?: string;
	id?: number;
	unsandboxed?: boolean;
}

/** Hanya untuk layar interaktif: proses skrip berakhir bersama jawabannya. */
export function jobTool(sandboxed: boolean, run: (call: string, o: JobCall) => Promise<{ text: string; ok: boolean; details?: unknown }>): Tool {
	const parameters = object(
		{
			action: { type: "string", enum: ["start", "output", "stop"], description: "start a command, read the latest output of a job, or stop a job" },
			title: str("For start: what it is, in at most six words, in the user's language"),
			command: str("For start: the bash command"),
			id: num("For output and stop: the job number"),
			...(sandboxed && { unsandboxed: OUTSIDE }),
		},
		["action"],
	);
	return {
		name: "job",
		label: "job",
		description: `Run a long command in the background: a slow test suite, a build, an install, a dev server. It keeps running while you work, and you are called with its result when it ends, so never wait for it or poll it. At most ${MAX_JOBS} at a time, ${JOB_MINUTES} minutes each. Jobs end when the chat closes.`,
		parameters,
		prepareArguments: (a: unknown) => lenient(a, parameters),
		async execute(id, p: any) {
			const r = await run(id, p);
			return { content: text(r.text), details: r.details, isError: !r.ok };
		},
	};
}

export function rememberTool(run: (o: { fact: string; scope: "user" | "project"; replaces?: string }, signal: AbortSignal | undefined) => Promise<{ text: string; ok: boolean }>): Tool {
	const parameters = object(
		{
			fact: str("One short sentence in the user's language that still makes sense in a new chat, at most 400 characters"),
			scope: { type: "string", enum: ["project", "user"], description: "project: only true for this project. user: about the user, in every project" },
			replaces: str("The exact remembered fact this one corrects, if any"),
		},
		["fact", "scope"],
	);
	return {
		name: "remember",
		label: "remember",
		description: "Propose one lasting fact for memory; the user decides on a card. Use it when the user asks you to remember something, or states a lasting preference or project rule that is not written in the repository. Not for the current task, not for what the code already shows, and never for secrets.",
		executionMode: "sequential",
		parameters,
		prepareArguments: (a: unknown) => lenient(a, parameters),
		async execute(_id, p: any, signal) {
			const r = await run({ fact: String(p.fact ?? ""), scope: p.scope === "user" ? "user" : "project", ...(p.replaces && { replaces: String(p.replaces) }) }, signal);
			return { content: text(r.text), details: undefined, isError: !r.ok };
		},
	};
}

export function remindTool(run: (o: { text: string; at: string; repeat: string }, signal: AbortSignal | undefined) => Promise<{ text: string; ok: boolean }>): Tool {
	const parameters = object(
		{
			text: str("What to remind them of, short and in the user's language"),
			at: str('When, in WIB (UTC+7), as "YYYY-MM-DD HH:MM"; for a repeating reminder, its first time'),
			repeat: { type: "string", enum: ["once", "daily", "workdays", "weekly"], description: "once unless the user asked for it to repeat" },
		},
		["text", "at"],
	);
	return {
		name: "remind",
		label: "remind",
		description: "Set a reminder that shows up as a notification on the user's phone; they approve it on a card first. Only when the user asks to be reminded of something. It only shows the text: it does not start any work.",
		executionMode: "sequential",
		parameters,
		prepareArguments: (a: unknown) => lenient(a, parameters),
		async execute(_id, p: any, signal) {
			const r = await run({ text: String(p.text ?? ""), at: String(p.at ?? ""), repeat: String(p.repeat ?? "once") }, signal);
			return { content: text(r.text), details: undefined, isError: !r.ok };
		},
	};
}

export function automationTool(run: (o: ProposeCall, signal: AbortSignal | undefined) => Promise<{ text: string; ok: boolean; details?: unknown }>): Tool {
	const parameters = object(
		{
			name: str("Short name in the user's language"),
			task: str("What the agent does each run, complete in itself: every run is a new chat that sees nothing of this one. Leave out to only run command"),
			repeat: { type: "string", enum: ["once", "daily", "workdays", "weekly", "every"] },
			at: str('In WIB (UTC+7). once: "YYYY-MM-DD HH:MM"; daily, workdays, weekly: "07:00" or "07:00,18:00"'),
			days: str('weekly, or to narrow every: "monday,thursday"'),
			every: str('For every: "30m", "2h", or with hours "30m 08:00-22:00"; at least 5m'),
			command: str("A command run first, without a model and without credits; the task only starts when on matches, so quiet runs are free"),
			on: { type: "string", enum: ["failed", "ok", "changed", "always"], description: "Result of command that starts the task, or without a task, that the user is told about" },
			agent: str("Name of the prepared subagent that must do the task"),
			credits: { type: "number", description: "Limit per run; leave out for the user's usual limit" },
			per_day: { type: "number", description: "Limit for all runs in one day" },
			read_only: { type: "boolean", description: "true when the task only reads and reports" },
			allow: { type: "array", items: { type: "string" }, description: "Exact commands the task needs that would ask for permission. Nobody is there to approve, so anything else is skipped" },
		},
		["name", "repeat"],
	);
	return {
		name: "automation",
		label: "automation",
		description: "Propose an automation: a task or command that griphub runs later or repeatedly in this project, also while the user is away. Only when the user asks for something to happen later or regularly. The user sees everything on a card and is the only one who can turn it on.",
		executionMode: "sequential",
		parameters,
		prepareArguments: (a: unknown) => lenient(a, parameters),
		async execute(_id, p: any, signal) {
			const s = (v: unknown) => String(v ?? "");
			const r = await run({ name: s(p.name), task: s(p.task), repeat: s(p.repeat), at: s(p.at), days: s(p.days), every: s(p.every), command: s(p.command), on: s(p.on), agent: s(p.agent), credits: Number(p.credits) || 0, perDay: Number(p.per_day) || 0, readOnly: p.read_only === true, allow: Array.isArray(p.allow) ? p.allow.map(String) : [] }, signal);
			return { content: text(r.text), details: r.details, isError: !r.ok };
		},
	};
}

const EMPTY = /^(?:none|null|undefined|nil|)$/i;

/** Sebagian model mengisi parameter opsional dengan "None" atau mengirim angka sebagai teks. Dirapikan sebelum divalidasi. */
export function lenient(args: unknown, schema: any): unknown {
	if (!args || typeof args !== "object" || Array.isArray(args) || !schema?.properties) return args;
	const out: Record<string, unknown> = { ...(args as Record<string, unknown>) };
	// Dari chat lama, saat sandbox-nya masih menyala.
	if (!("unsandboxed" in schema.properties)) delete out.unsandboxed;
	const required = new Set<string>(schema.required ?? []);
	for (const [k, prop] of Object.entries<any>(schema.properties)) {
		const v = out[k];
		if (v === null && !required.has(k)) delete out[k];
		if (typeof v !== "string") continue;
		if (!required.has(k) && EMPTY.test(v.trim())) delete out[k];
		else if ((prop.type === "number" || prop.type === "integer") && v.trim() !== "" && Number.isFinite(Number(v))) out[k] = Number(v);
		else if (prop.type === "boolean" && /^(?:true|false)$/i.test(v.trim())) out[k] = /^true$/i.test(v.trim());
	}
	return out;
}

export function agentTools(pi: Pi, h: ToolHost): Tool[] {
	const ops = pi.createLocalBashOperations();
	const base: Tool[] = [pi.createReadToolDefinition(h.project), pi.createEditToolDefinition(h.project), pi.createWriteToolDefinition(h.project)];
	return [...base, bashTool(ops, h), grepTool(h), findTool(h), todoTool(h), planTool(h)].map((t) => {
		const prepare = t.prepareArguments?.bind(t);
		return { ...t, prepareArguments: (a: unknown) => (prepare ? prepare(lenient(a, t.parameters)) : lenient(a, t.parameters)) } as Tool;
	});
}
