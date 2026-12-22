/**
 * Keputusan izin untuk perintah shell dan tool berkas. Ini pertanyaan sebelum tindakan berisiko, bukan pagar keamanan:
 * perintah yang diizinkan tetap berjalan dengan hak penuh pengguna (rancangan 8.1, docs/keamanan.md).
 */

import { analyze, Invocation, isDynamic } from "./analyze.ts";
import { COMMANDS } from "./commands.ts";
import { type PolicyRule, ruleMatches, suggestRule } from "./rules.ts";
import type { Analysis, Finding, PolicyContext, Unit } from "./types.ts";

export { isSecretName, isSecretPath } from "./paths.ts";
export * from "./rules.ts";
export type * from "./types.ts";

/** `script`: tanpa manusia (`-p`), jadi yang seharusnya ditanya ditolak. */
export type Mode = "plan" | "ask_all" | "ask_risky" | "bypass" | "script";
export const MODES: readonly Mode[] = ["plan", "ask_all", "ask_risky", "bypass", "script"];
export type Decision = "allow" | "ask" | "deny";

export interface Verdict {
	decision: Decision;
	mode: Mode;
	/** Perintah yang membuat keputusannya bukan "jalan", beserta alasannya. */
	concerns: Unit[];
	/** Aturan yang akan disimpan bila pengguna memilih "Selalu"; kosong berarti pilihan itu tidak ditawarkan. */
	always: PolicyRule[];
	/** Mengubah berkas proyek: buat titik simpan lebih dulu. */
	writes: boolean;
	/** Saring baris dari berkas rahasia sebelum hasilnya diberikan ke model. */
	redact: boolean;
	/** Ditolak karena larangan pengguna. */
	forbidden?: PolicyRule;
}

const DEFINES_SCRIPTS = /^(?:package\.json|(?:GNU)?[Mm]akefile|[Jj]ustfile)$/;

const reads = (u: Unit) => !u.writes && u.findings.length === 0;

export function judge(analysis: Analysis, mode: Mode, rules: PolicyRule[], project: string): Verdict {
	const { units, redact } = analysis;
	const base = { mode, redact: redact && mode !== "bypass", writes: units.some((u) => u.writes || u.findings.length > 0) };
	const forbidden = rules.find((r) => r.effect === "deny" && units.some((u) => ruleMatches(r, u, project)));
	if (forbidden) return { ...base, decision: "deny", concerns: units.filter((u) => ruleMatches(forbidden, u, project)), always: [], forbidden };
	if (mode === "bypass") return { ...base, decision: "allow", concerns: [], always: [] };
	if (mode === "plan" || mode === "ask_all") {
		const concerns = units.filter((u) => !reads(u));
		return { ...base, decision: concerns.length ? (mode === "plan" ? "deny" : "ask") : "allow", concerns, always: [] };
	}
	// Isi skrip yang disetujui dibaca sekarang. Bila perintah sebelumnya di baris yang sama bisa mengubahnya, persetujuan
	// itu tidak berlaku: `echo … > package.json && npm test`.
	const rewritten = (u: Unit) => units.slice(0, units.indexOf(u)).some((b) => b.touches.some((t) => t === "*" || DEFINES_SCRIPTS.test(t)));
	const approved = (u: Unit) => u.findings.every((f) => f.always) && rules.some((r) => r.effect === "allow" && ruleMatches(r, u, project) && !(r.definition && rewritten(u)));
	const concerns = units.filter((u) => u.findings.length > 0 && !approved(u));
	if (!concerns.length) return { ...base, decision: "allow", concerns: [], always: [] };
	const suggested = concerns.map((u) => suggestRule(u, project));
	const always = suggested.every((r) => r !== null) ? suggested : [];
	return { ...base, decision: mode === "script" ? "deny" : "ask", concerns, always };
}

export function checkCommand(command: string, ctx: PolicyContext, mode: Mode = "ask_risky", rules: PolicyRule[] = []): Verdict {
	return judge(analyze(command, ctx), mode, rules, ctx.project);
}

const READ_TOOLS = new Set(["read", "grep", "find", "ls"]);
const WRITE_TOOLS = new Set(["write", "edit"]);

/** Path seperti dibuka tool pi: spasi Unicode menjadi spasi, satu `@` di depan dibuang, `~` dan `file://` dikenali. */
function toolPath(raw: unknown, home: string): string {
	let p = String(raw ?? "").replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
	if (p.startsWith("@")) p = p.slice(1);
	if (p === "~" || p.startsWith("~/")) p = home + p.slice(1);
	if (/^file:\/\//i.test(p)) {
		try {
			p = decodeURIComponent(new URL(p).pathname);
		} catch {
			return "";
		}
	}
	return p;
}

/** Keputusan untuk satu panggilan tool. Tool yang tidak dikenal, termasuk `powershell` dan MCP, selalu ditanyakan. */
export function checkTool(tool: string, input: Record<string, unknown>, ctx: PolicyContext, mode: Mode = "ask_risky", rules: PolicyRule[] = []): Verdict {
	if (tool === "bash") return checkCommand(String(input.command ?? ""), ctx, mode, rules);
	const path = toolPath(input.path, ctx.home);
	const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
	const from = (command: string): Unit[] => analyze(command, ctx).units.map((u) => ({ ...u, source: `${tool} ${path || "."}`, argv: undefined }) as Unit);
	const units: Unit[] = [];
	let redact = false;
	if (READ_TOOLS.has(tool)) {
		if (tool === "read" || tool === "grep") {
			const a = analyze(tool === "read" ? `cat -- ${quote(path)}` : `grep -rn x ${quote(path || ".")}`, ctx);
			units.push(...a.units.map((u) => ({ ...u, source: `${tool} ${path || "."}`, argv: undefined }) as Unit));
			redact = a.redact;
		}
	} else if (WRITE_TOOLS.has(tool)) units.push(...from(`tee -- ${quote(path)}`));
	else {
		const finding: Finding = { category: "unknown", reason: "unknown_tool", detail: tool, always: false };
		units.push({ source: tool, redirects: [], env: [], findings: [finding], writes: true, touches: [] });
	}
	return judge({ units, redact }, mode, rules, ctx.project);
}

/** Jumlah perintah yang punya aturan sendiri; dipakai di laporan dan dokumentasi. */
export const KNOWN_COMMANDS = Object.keys(COMMANDS).length;
export { analyze, Invocation, isDynamic };
