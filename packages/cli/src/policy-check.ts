/** `griphub policy check`: menunjukkan keputusan izin tanpa menjalankan apa pun. */

import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { checkCommand, dataPaths, type Mode, MODES, PACKAGE, permissionStore, type PolicyRule, readStore, type Unit, type Verdict } from "@griphub-code/core";
import { type Lang, TEXT } from "./text.ts";

/** Kode kontrol dan penanda arah teks tidak boleh sampai ke terminal: perintah bisa menyamarkan dirinya sendiri. */
export const visible = (s: string): string => s.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, (c) => (c === "\n" ? "⏎ " : c === "\t" ? " " : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));

export function reasons(units: Unit[], lang: Lang): string {
	const t = TEXT[lang];
	const all = units.flatMap((u) => (u.findings.length ? u.findings.map((f) => t.reason[f.reason]) : [t.changesFiles]));
	return [...new Set(all)].join(", ");
}

/** Aturan seperti tertulis di terminal. "<paket>" adalah penanda di berkas izin, jadi hanya tampilannya yang diterjemahkan. */
export const ruleText = (r: PolicyRule, lang: Lang): string => {
	const text = visible([...r.env, ...r.argv.map((a) => (/^[\w@%+=:,./<>*-]+$/.test(a) ? a : JSON.stringify(a))), ...r.redirects].join(" "));
	return lang === "en" ? text.replaceAll(PACKAGE, "<package>") : text;
};

export function savedRules(project: string): PolicyRule[] {
	return readStore(permissionStore(dataPaths().permissions))[project] ?? [];
}

function describe(v: Verdict, lang: Lang): string {
	const t = TEXT[lang];
	const out = [`${t.decision[v.decision]}  (${t.mode[v.mode]})`];
	for (const u of v.concerns) {
		out.push(`  $ ${visible(u.source)}`);
		if (!u.findings.length) out.push(`    - ${t.changesFiles}`);
		for (const f of u.findings) out.push(`    - ${t.reason[f.reason]}${f.detail ? `: ${visible(f.detail)}` : ""}`);
	}
	if (v.forbidden) out.push(t.forbidden);
	else if (v.always.length) out.push(`${t.always}: ${v.always.map((r) => ruleText(r, lang)).join(" · ")}`);
	else if (v.decision !== "allow" && (v.mode === "ask_risky" || v.mode === "script")) out.push(t.neverAlways);
	if (v.decision !== "deny" && v.writes && v.mode !== "plan") out.push(t.checkpoint);
	if (v.decision !== "deny" && v.redact) out.push(t.redact);
	return out.join("\n");
}

export function policyCheck(command: string, opts: { mode?: string | undefined; cwd?: string | undefined; json?: boolean; lang: Lang }): number {
	const t = TEXT[opts.lang];
	const mode = (opts.mode ?? "ask_risky") as Mode;
	if (!MODES.includes(mode)) {
		console.error(t.badMode(visible(mode), MODES.join(", ")));
		return 2;
	}
	let project: string;
	try {
		project = realpathSync(resolve(opts.cwd ?? "."));
		if (!statSync(project).isDirectory()) throw new Error();
	} catch {
		console.error(t.badFolder(visible(opts.cwd ?? ".")));
		return 2;
	}
	const v = checkCommand(command, { project, home: homedir(), dataDir: dataPaths().dir }, mode, savedRules(project));
	if (opts.json) {
		const { decision, writes, redact } = v;
		const units = v.concerns.map((u) => ({ command: u.source, findings: u.findings.map(({ category, reason, detail }) => ({ category, reason, ...(detail !== undefined && { detail }) })) }));
		console.log(JSON.stringify({ v: 1, command, mode, decision, writes, redact, concerns: units, always: v.always.map(({ argv, redirects, env, at }) => ({ argv, redirects, env, at })) }));
	} else console.log(describe(v, opts.lang));
	return v.decision === "allow" ? 0 : 3;
}
