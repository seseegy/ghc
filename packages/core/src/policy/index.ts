/**
 * Keputusan izin untuk perintah shell dan tool berkas. Ini pertanyaan sebelum tindakan berisiko, bukan pagar keamanan:
 * perintah yang diizinkan tetap berjalan dengan hak penuh pengguna (rancangan 8.1, docs/keamanan.md).
 */

import { analyze, Invocation, isDynamic } from "./analyze.ts";
import { COMMANDS } from "./commands.ts";
import { DEFINES_SCRIPTS } from "./paths.ts";
import { definitionOf, type PolicyRule, ruleMatches, suggestRule } from "./rules.ts";
import type { Analysis, Finding, PolicyContext, Unit } from "./types.ts";

export { isInside, isSecretLine, isSecretName, isSecretPath, realTarget } from "./paths.ts";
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


const reads = (u: Unit) => !u.writes && u.findings.length === 0;

/** [listed]: perintah yang disebut satu per satu untuk giliran ini saja; berlaku juga di mode yang menanyakan semuanya. */
export function judge(analysis: Analysis, mode: Mode, rules: PolicyRule[], project: string, listed: PolicyRule[] = []): Verdict {
	const { units, redact } = analysis;
	const base = { mode, redact: redact && mode !== "bypass", writes: units.some((u) => u.writes || u.findings.length > 0) };
	const forbidden = rules.find((r) => r.effect === "deny" && units.some((u) => ruleMatches(r, u, project)));
	if (forbidden) return { ...base, decision: "deny", concerns: units.filter((u) => ruleMatches(forbidden, u, project)), always: [], forbidden };
	if (mode === "bypass") return { ...base, decision: "allow", concerns: [], always: [] };
	// Isi skrip yang disetujui dibaca sekarang. Bila perintah sebelumnya di baris yang sama bisa mengubahnya, persetujuan
	// itu tidak berlaku: `echo … > package.json && npm test`.
	const rewritten = (u: Unit) =>
		units.some((b, i) => b !== u && b.touches.some((t) => (t === "*" && (i < units.indexOf(u) || u.repeats)) || DEFINES_SCRIPTS.test(t) || u.argv?.some((a) => a.split(/[/=]/).at(-1) === t.split("/").at(-1))));
	const approvedBy = (list: PolicyRule[]) => (u: Unit) => u.findings.every((f) => f.always) && list.some((r) => r.effect === "allow" && ruleMatches(r, u, project) && !(rewritten(u) && definitionOf(u.argv ?? [], project, u.at) !== undefined));
	if (mode === "plan" || mode === "ask_all") {
		const named = approvedBy(listed);
		const concerns = units.filter((u) => !reads(u) && !(mode === "ask_all" && named(u)));
		return { ...base, decision: concerns.length ? (mode === "plan" ? "deny" : "ask") : "allow", concerns, always: [] };
	}
	const approved = approvedBy(listed.length ? [...rules, ...listed] : rules);
	const concerns = units.filter((u) => u.findings.length > 0 && !approved(u));
	if (!concerns.length) return { ...base, decision: "allow", concerns: [], always: [] };
	const suggested = concerns.map((u) => suggestRule(u, project));
	const always = suggested.every((r) => r !== null) ? suggested : [];
	return { ...base, decision: mode === "script" ? "deny" : "ask", concerns, always };
}

export function checkCommand(command: string, ctx: PolicyContext, mode: Mode = "ask_risky", rules: PolicyRule[] = [], listed: PolicyRule[] = []): Verdict {
	return judge(analyze(command, ctx), mode, rules, ctx.project, listed);
}

const READ_TOOLS = new Set(["read", "grep", "find", "ls"]);
const WRITE_TOOLS = new Set(["write", "edit"]);

/**
 * Semua path yang mungkin dibuka tool berkas pi untuk satu masukan. pi 1.11 memakai path persis seperti ditulis, lalu saat
 * membaca mencoba ejaan lain (spasi Unicode, NFC/NFD, kutip lengkung); pi 1.10 membuang `@` di depan. Semuanya dinilai.
 */
export function toolPaths(raw: unknown, home: string): string[] {
	const written = String(raw ?? "");
	const plain = (p: string) => p.replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
	const spellings = [written, plain(written)].flatMap((p) => (p.startsWith("@") ? [p, p.slice(1)] : [p]));
	const forms = spellings.flatMap((p) => [p, p.normalize("NFC"), p.normalize("NFD"), p.replace(/[\u2018\u2019]/g, "'")]);
	const placed = forms.map((p) => {
		if (p === "~" || p.startsWith("~/")) return home + p.slice(1);
		if (!/^file:\/\//i.test(p)) return p;
		try {
			return decodeURIComponent(new URL(p).pathname);
		} catch {
			return "";
		}
	});
	return [...new Set(placed)];
}

/** Keputusan untuk satu panggilan tool. Tool yang tidak dikenal, termasuk `powershell` dan MCP, selalu ditanyakan. */
export function checkTool(tool: string, input: Record<string, unknown>, ctx: PolicyContext, mode: Mode = "ask_risky", rules: PolicyRule[] = [], listed: PolicyRule[] = []): Verdict {
	if (tool === "bash") return checkCommand(String(input.command ?? ""), ctx, mode, rules, listed);
	const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
	const units: Unit[] = [];
	let redact = false;
	const known = READ_TOOLS.has(tool) || WRITE_TOOLS.has(tool);
	for (const path of known ? toolPaths(input.path, ctx.home) : []) {
		if (READ_TOOLS.has(tool) && tool !== "read" && tool !== "grep") continue;
		const command = tool === "read" ? `cat -- ${quote(path)}` : tool === "grep" ? `grep -rn x ${quote(path || ".")}` : `tee -- ${quote(path)}`;
		const a = analyze(command, ctx);
		units.push(...a.units.map((u) => ({ ...u, source: `${tool} ${path || "."}`, argv: undefined }) as Unit));
		if (READ_TOOLS.has(tool)) redact ||= a.redact;
	}
	if (!known) {
		const finding: Finding = { category: "unknown", reason: "unknown_tool", detail: tool, always: false };
		units.push({ source: tool, redirects: [], env: [], findings: [finding], writes: true, touches: [] });
	}
	return judge({ units, redact }, mode, rules, ctx.project);
}

/** Jumlah perintah yang punya aturan sendiri; dipakai di laporan dan dokumentasi. */
export const KNOWN_COMMANDS = Object.keys(COMMANDS).length;
export { analyze, Invocation, isDynamic };
