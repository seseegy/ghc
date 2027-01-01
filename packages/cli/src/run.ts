/** `griphub -p`: sekali jalan tanpa layar (rancangan 9). Tidak pernah bertanya dan tidak pernah menunggu masukan. */

import { realpathSync } from "node:fs";
import {
	AUTO_MODEL, formatCredits, type Mode, parseRule, type PolicyRule, readProjectSettings, redactKeys, RouterFailure, type Settings, type Thinking, trustContent, trustState, type Verdict, withProject,
} from "@griphub-code/core";
import { attach } from "./attach.ts";
import { type BudgetAnswer, Engine, type EngineEvent, type TurnSummary } from "./agent/engine.ts";
import { cleanPass } from "./agent/verify.ts";
import { loadPi } from "./agent/pi.ts";
import { errorText, limitText, noModelText, testLine } from "./messages.ts";
import { visible } from "./policy-check.ts";
import { reasons } from "./policy-check.ts";
import { kindSource } from "./kinds.ts";
import { mcpFiles, type Services } from "./services.ts";
import { TEXT } from "./text.ts";
import { spinner } from "./wait.ts";

export interface RunOptions {
	prompt: string;
	services: Services;
	model?: string | undefined;
	thinking?: Thinking | undefined;
	json: boolean;
	noSession: boolean;
	trust: boolean;
	allow: string[];
	maxCredits?: number | undefined;
	maxTurns?: number | undefined;
	/** Prompt tambahan untuk chat ini; kosong berarti menghapus yang terbawa. */
	sessionPrompt?: string | undefined;
	/** Lanjutkan chat terakhir. */
	resume?: boolean;
	/** Hanya untuk tes. */
	settleDelays?: number[];
}

export type RunStatus = "completed" | "completed_with_denials" | "failed" | "misuse" | "invalid_key" | "credits_exhausted" | "limit_reached" | "untrusted_folder" | "interrupted";

const EXIT: Record<Exclude<RunStatus, "interrupted">, number> = {
	completed: 0,
	failed: 1,
	misuse: 2,
	completed_with_denials: 3,
	invalid_key: 4,
	credits_exhausted: 5,
	limit_reached: 6,
	untrusted_folder: 7,
};

/** Kategori izin dalam kata yang pendek dan tetap, untuk dibaca skrip. */
const denial = (v: Verdict) => [...new Set(v.concerns.flatMap((u) => u.findings.map((f) => f.category)))].join(",") || "write";

export async function run(o: RunOptions): Promise<number> {
	const { services: s } = o;
	const t = TEXT[s.lang];
	// Jeda di antara langkah bisa lama. Di terminal, yang sedang berjalan terlihat; untuk skrip dan --json tidak ada.
	const spin = o.json ? null : spinner(t.loading.working, s.lang);
	const say = (message: string) => {
		const write = () => void process.stderr.write(`${message}\n`);
		if (spin) spin.above(write);
		else write();
	};
	const emit = (e: Record<string, unknown>) => {
		if (o.json) process.stdout.write(`${JSON.stringify({ v: 1, ...e })}\n`);
	};
	let closed = false;
	/** Satu-satunya jalan keluar: kode keluar selalu diturunkan dari peristiwa penutup. */
	const close = (status: RunStatus, extra: Record<string, unknown> = {}, signal?: "SIGINT" | "SIGTERM"): number => {
		const code = status === "interrupted" ? (signal === "SIGTERM" ? 143 : 130) : EXIT[status];
		if (!closed) emit({ type: "turn.completed", status, exit_code: code, ...extra });
		closed = true;
		spin?.stop();
		return code;
	};
	const misuse = (message: string) => {
		say(message);
		return close("misuse", { error: message });
	};

	if (!o.prompt.trim()) return misuse(t.noPrompt);
	const project = realpathSync(process.cwd());
	const rules: PolicyRule[] = [];
	for (const text of o.allow) {
		const r = parseRule(text, project);
		if (typeof r === "string") return misuse(t.badAllow(visible(text), r));
		rules.push(r);
	}
	if (o.maxCredits !== undefined && !(o.maxCredits > 0)) return misuse(t.badNumber("--max-credits"));
	if (o.maxCredits !== undefined && s.isCustom()) say(t.noCredits);
	if (o.maxTurns !== undefined && !(Number.isInteger(o.maxTurns) && o.maxTurns > 0)) return misuse(t.badNumber("--max-turns"));

	const content = trustContent(project);
	const trust = trustState(s.paths.trust, project, content);
	const trusted = o.trust || trust === "trusted" || trust === "none";
	if (!trusted && trust !== "declined") {
		say(t.untrusted(content!.items.filter((i) => i.kind !== "unused").map((i) => i.path)));
		return close("untrusted_folder", { files: content!.items.map((i) => i.path) });
	}
	const info = s.keyInfo();
	if (!info || info === "locked") {
		say(info === "locked" ? t.keyLocked : t.noKey);
		return close("invalid_key", { error: info === "locked" ? "keychain_locked" : "no_key" });
	}
	try {
		// Bersamaan, dan dari simpanan bila masih segar: pembukaan tidak menunggu jaringan dua kali.
		await Promise.all([s.models.refresh(), s.account.refresh(5 * 60_000)]);
	} catch (e) {
		const failure = e instanceof RouterFailure ? e.info : null;
		if (failure?.kind === "invalid_key") {
			say(errorText(failure, "", s.lang, s.isCustom()));
			return close("invalid_key", { error: "invalid_key" });
		}
		if (!s.models.snapshot().models.length) {
			const message = failure ? errorText(failure, "", s.lang, s.isCustom()) : t.routerFailed(redactKeys((e as Error).message));
			say(message);
			return close("failed", { error: failure?.kind ?? "network" });
		}
	}

	const fromProject = trusted ? readProjectSettings(project) : null;
	const base = withProject(s.settings, fromProject?.settings);
	const settings: Settings = { ...base, ...(o.model && { model: o.model }), ...(o.thinking && { thinking: o.thinking }), ...(o.maxCredits !== undefined && { sessionLimit: o.maxCredits }) };
	if (settings.model !== AUTO_MODEL && !s.models.snapshot().models.some((m) => m.id === settings.model && m.endpoint !== "images")) return misuse(t.unknownModel(visible(settings.model)));

	const pi = await loadPi(s.paths.agent);
	const mode: Mode = "script";
	const box: { summary: TurnSummary | null; settled: TurnSummary | null } = { summary: null, settled: null };
	const calls = new Map<string, { tool: string; shown: Record<string, unknown> }>();
	const deniedBy = new Map<string, Verdict>();
	const onEvent = (e: EngineEvent) => {
		if (e.type === "turn") box.summary = e.summary;
		else if (e.type === "settled") box.settled = e.summary;
		else if (e.type === "decision" && e.answer === "auto-denied") deniedBy.set(e.id, e.verdict);
		else if (e.type === "tests" && e.state === "done") {
			const { status, command, ms, counts, shift, round, byAgent } = e.outcome;
			if (command) say(`${cleanPass(e.outcome) ? t.sym.ok : status === "passed" ? "!" : ["failed", "timeout"].includes(status) ? t.sym.fail : "?"} ${testLine(e.outcome, s.lang)}`);
			emit({ type: "verify.completed", status, command, ms, ...(counts && { tests: counts.total, failed: counts.failed, skipped: counts.skipped }), test_files: shift?.state ?? "unknown", ...(shift?.files.length && { changed_tests: shift.files }), round, by_agent: byAgent });
		} else if (e.type === "agent" && ["done", "partial", "stopped", "failed"].includes(e.agent.state)) {
			const { title, profile, state, model, ms, credits, calls } = e.agent;
			emit({ type: "agent.completed", title, profile, status: state, model, ms: Math.round(ms), credits: Number(credits.toFixed(6)), calls });
		} else if (e.type === "route") emit({ type: "model.selected", model: e.model, class: ["light", "medium", "heavy"][e.level], reasons: e.reasons });
		else if (e.type === "gateway" && e.event.type !== "resumed") {
			const g = e.event;
			say(g.type === "switch" ? t.switched(g.from, g.to, t.why[g.error.kind]) : t.retrying(t.why[g.error.kind], Math.max(1, Math.round((g.until - Date.now()) / 1000)), g.attempt, g.of));
			emit(g.type === "switch" ? { type: "model.switched", from: g.from, to: g.to, reason: g.error.kind } : { type: "request.retrying", reason: g.error.kind, attempt: g.attempt });
		} else if (e.type === "session") {
			const ev = e.event;
			if (ev.type === "tool_execution_start") {
				const a: any = ev.args ?? {};
				const tool = ev.toolName === "bash" ? "shell" : ev.toolName;
				spin?.label(`${tool} ${visible(String(a.command ?? a.path ?? a.pattern ?? a.query ?? a.url ?? "")).replace(/\s+/g, " ")}`.trim());
				calls.set(ev.toolCallId, { tool, shown: tool === "shell" ? { command: a.command } : { ...(a.path && { path: a.path }), ...(a.pattern && { pattern: a.pattern }) } });
			} else if (ev.type === "tool_execution_end") {
				spin?.label(t.loading.working);
				const c = calls.get(ev.toolCallId);
				const v = deniedBy.get(ev.toolCallId);
				const status = v ? "denied" : ev.isError ? "failed" : "completed";
				if (c && !["todo", "present_plan"].includes(c.tool)) {
					emit({ type: "tool.completed", tool: c.tool, ...c.shown, status, ...(v && { reason: denial(v) }) });
					if (!o.json) say(`${status === "completed" ? t.sym.ok : status === "denied" ? "?" : t.sym.fail} ${c.tool} ${visible(String(c.shown.command ?? c.shown.path ?? c.shown.pattern ?? "")).slice(0, 200)}${v ? ` (${t.deniedShort}: ${reasons(v.concerns, s.lang)})` : ""}`);
				}
			} else if (ev.type === "message_end" && (ev.message as any).role === "assistant") {
				const text = (ev.message as any).content.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n");
				if (text.trim()) emit({ type: "message.completed", text });
			}
		}
	};
	const engine = new Engine({
		project,
		services: s,
		settings,
		mode,
		script: true,
		extraRules: rules,
		skillDirs: trusted ? (content?.skillDirs ?? []) : [],
		mcpFiles: mcpFiles(s, trusted ? content : null),
		kinds: kindSource(s, project, trusted, content?.agents),
		...(o.maxTurns !== undefined && { maxTurns: o.maxTurns }),
		...(o.settleDelays && { settleDelays: o.settleDelays }),
		...(process.env.GRIPHUB_TEST_PACE && { pace: Number(process.env.GRIPHUB_TEST_PACE) }),
		host: {
			permission: async () => ({ choice: "deny" }),
			// Peringatan 90% tidak punya siapa-siapa untuk ditanya; yang akan melewati batas dihentikan.
			budget: async (c): Promise<BudgetAnswer> => ({ action: c.state === "warn" ? "continue" : "stop" }),
			loop: async () => ({ action: "stop" }),
			// Tool-nya tidak ditawarkan di mode skrip.
			question: async () => null,
			plan: async () => ({ action: "run" }),
			tests: async () => "skip",
			remember: async () => null,
		brake: async () => "continue",
			site: async () => "deny",
			secret: async () => "mask",
			mcp: async () => "deny",
			vision: async () => false,
			event: onEvent,
			errorText: (e, m) => errorText(e, m, s.lang, s.isCustom()),
			limitText: (c) => limitText(c, s.lang),
			noModelText: (r) => noModelText(r, s.lang),
		},
	});
	let signal: "SIGINT" | "SIGTERM" | undefined;
	const onSignal = (name: "SIGINT" | "SIGTERM") => {
		if (signal) process.exit(close("interrupted", {}, name));
		signal = name;
		engine.hurryUp();
		if (engine.isOpen) void engine.abort();
	};
	process.on("SIGINT", onSignal);
	process.on("SIGTERM", onSignal);
	try {
		await engine.load(pi);
		await engine.open(o.noSession ? { kind: "memory" } : o.resume ? { kind: "last" } : { kind: "new" });
		// Yang ditulis di baris perintah menang atas batas yang tersimpan di chat yang dilanjutkan.
		if (o.maxCredits !== undefined) engine.budget.setLimit("session", o.maxCredits);
		if (o.sessionPrompt !== undefined) {
			if (o.sessionPrompt !== (engine.instructions ?? "")) engine.setInstructions(o.sessionPrompt || null);
		} else if (engine.instructions) say(t.sessionPrompt.carried);
		emit({ type: "session.started", session: engine.session.sessionId, model: settings.model, mode: "deny_risky", credit_limit: engine.budget.limit("session") });
		if (engine.budget.limit("daily") > 0) await engine.refreshToday(0);
		const a = await attach(pi, project, s.paths.dir, o.prompt);
		for (const p of a.problems) say(t.attachProblem(visible(p.path), p.why));
		// Tool MCP harus sudah ada sebelum permintaan pertama; server yang lambat dilewati, dan itu disebutkan.
		if (engine.mcp.servers.size) await Promise.race([engine.mcp.start(), new Promise((r) => setTimeout(r, 15_000).unref())]);
		for (const m of engine.mcp.servers.values()) if (m.state !== "ready" && m.state !== "off") say(t.mcp.down(m.entry.name, m.state === "needs_login" ? t.mcp.needsLogin : m.problem || t.mcp.slow));
		if (signal) return close("interrupted", {}, signal);
		if (a.files.length) a.text = await engine.screen(a.text, a.files.map((f) => f.path).join(", "));
		await engine.send(a.text, a.images, "steer", o.prompt);
		const sum = box.settled ?? box.summary;
		const cost = { credits: Number((sum?.credits ?? 0).toFixed(6)), credits_source: sum?.settled ? "router" : sum?.unpriced ? "unknown" : "estimate", requests: sum?.requests ?? 0, ...(sum?.agents && { agent_credits: Number(sum.agents.toFixed(6)) }), session: engine.session.sessionId };
		const answer = engine.session.getLastAssistantText()?.trim();
		spin?.stop();
		if (!o.json && answer && !sum?.error) process.stdout.write(`${answer}\n`);
		if (sum?.requests && !s.isCustom()) say(sum.unpriced && !sum.settled ? t.costUnknown : t.cost(formatCredits(sum.credits, s.lang), sum.settled));
		if (signal) return close("interrupted", cost, signal);
		if (engine.stopped === "budget") {
			say(sum?.error?.text ?? "");
			if (sum?.error?.code === "limit_session") say(t.limitHint);
			return close("credits_exhausted", { ...cost, reason: "credit_limit" });
		}
		if (engine.stopped) {
			say(t.stoppedBy[engine.stopped]);
			return close("limit_reached", { ...cost, reason: engine.stopped });
		}
		if (sum?.error) {
			say(sum.error.text);
			const kind = sum.error.kind;
			return close(kind === "invalid_key" || kind === "forbidden" ? "invalid_key" : kind === "credits_exhausted" ? "credits_exhausted" : "failed", { ...cost, error: kind });
		}
		if (sum?.tests && ["failed", "timeout"].includes(sum.tests.status)) return close("failed", { ...cost, error: "tests_failed" });
		if (engine.denied.length) {
			say(t.denied(engine.denied.length));
			return close("completed_with_denials", { ...cost, denied: engine.denied.length });
		}
		return close("completed", cost);
	} catch (e) {
		s.log("run", e);
		say(t.bug(s.paths.log));
		return close("failed", { error: "bug" });
	} finally {
		process.off("SIGINT", onSignal);
		process.off("SIGTERM", onSignal);
		await engine.dispose().catch(() => {});
	}
}
