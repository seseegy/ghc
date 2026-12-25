/**
 * Aturan "Selalu" (rancangan 8.4): disimpan per proyek di folder data pengguna, dibandingkan dengan hasil penguraian, dan
 * tidak pernah dengan awalan teks. Aturan melarang menang atas aturan mengizinkan.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, type StoreSpec } from "../storage.ts";
import { packageScripts } from "./commands.ts";
import type { Unit } from "./types.ts";

/** Satu kata yang bebas: nama paket biasa (tanpa URL atau path), atau argumen apa pun yang bukan opsi. */
export const PACKAGE = "<paket>";
export const ANY = "*";

export interface PolicyRule {
	effect: "allow" | "deny";
	/** Kata demi kata. [ANY] di akhir berarti satu atau lebih argumen yang bukan opsi. */
	argv: string[];
	redirects: string[];
	env: string[];
	/** Folder kerja relatif ke proyek. */
	at: string;
	/** Sidik jari isi skrip yang dijalankan; berubah berarti ditanyakan lagi. */
	definition?: string;
	createdAt?: number;
}

const PACKAGE_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:@[\w.^~<>=*-]+)?$/i;

/** Program yang argumennya adalah kode atau perintah lain: pola bebas di sini sama dengan mengizinkan semuanya. */
const RUNS_ANYTHING = new Set(
	"sh bash zsh dash ksh ash fish eval exec source . env command builtin nohup time timeout nice setsid stdbuf xargs find sudo doas su ssh python python2 python3 node nodejs tsx ts-node deno bun ruby perl php lua Rscript npx bunx pnpx uvx pipx awk gawk sed make just docker podman kubectl aws gcloud curl wget rm".split(" "),
);
const HAS_SUBCOMMANDS = new Set("git gh npm pnpm yarn bun pip pip3 uv poetry cargo go gem bundle composer brew flutter dart dotnet helm terraform".split(" "));
/** Subperintah yang menjalankan apa pun yang disebut sesudahnya. */
const RUNS_NEXT = /^(?:run|run-script|exec|x|dlx|create|init|script|tool)$/;

export type RuleProblem = "empty" | "too_broad";

export function ruleProblem(argv: string[]): RuleProblem | null {
	const [name, sub] = argv;
	if (!name) return "empty";
	const free = argv.some((a) => a === ANY || a === PACKAGE);
	if (!free) return null;
	if (name === ANY || name === PACKAGE || argv.slice(0, -1).includes(ANY)) return "too_broad";
	if (RUNS_ANYTHING.has(name.split("/").at(-1)!)) return "too_broad";
	if (HAS_SUBCOMMANDS.has(name) && (sub === ANY || sub === PACKAGE || RUNS_NEXT.test(sub ?? ""))) return "too_broad";
	return null;
}

/** Isi skrip yang akan dijalankan `npm run x` atau `make x`, sebagai sidik jari. */
export function definitionOf(argv: string[], project: string, at = ""): string | undefined {
	const hash = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 16);
	const [name, sub] = argv;
	const third = argv.slice(2).find((a) => !a.startsWith("-"));
	const folder = join(project, at);
	if (/^(?:npm|pnpm|yarn|bun)$/.test(name ?? "")) {
		const script = /^run(?:-script)?$/.test(sub ?? "") ? third : sub === "t" || sub === "tst" ? "test" : sub;
		const all = packageScripts(folder) ?? packageScripts(project);
		if (!script || !all) return undefined;
		return hash(JSON.stringify([`pre${script}`, script, `post${script}`, ...(script === "pack" ? ["prepare"] : [])].map((s) => all[s] ?? null)));
	}
	if (/^(?:make|gmake|just)$/.test(name ?? "")) {
		for (const file of name === "just" ? ["justfile", "Justfile"] : ["GNUmakefile", "makefile", "Makefile"]) {
			try {
				return hash(readFileSync(join(folder, file), "utf8"));
			} catch {}
		}
	}
	return undefined;
}

/** Aturan yang ditawarkan di pilihan "Selalu", atau null bila perintah ini tidak boleh atau tidak bisa diingat. */
export function suggestRule(unit: Unit, project: string): PolicyRule | null {
	if (!unit.argv || unit.at === undefined || !unit.findings.length || unit.findings.some((f) => !f.always)) return null;
	let argv = [...unit.argv];
	const [name, sub, pkg] = argv;
	// `npm install zod` ditawarkan sebagai `npm install <paket>`; bentuk lain tepat sama.
	const adds = /^(?:npm (?:install|i|add)|(?:pnpm|yarn|bun|cargo|uv|poetry|composer) (?:add|require)|(?:pip|pip3) install)$/.test(`${name} ${sub}`);
	if (adds && argv.length === 3 && PACKAGE_NAME.test(pkg!)) argv = [name!, sub!, PACKAGE];
	const definition = definitionOf(argv, project, unit.at);
	return { effect: "allow", argv, redirects: real(unit.redirects), env: unit.env, at: unit.at, ...(definition && { definition }) };
}

/**
 * Pengalihan yang hanya menggabung keluaran dan galat, atau membuangnya: `2>&1`, `2>/dev/null`. Perintahnya tetap sama dan
 * tidak ada berkas yang ditulis, jadi tidak ikut dibandingkan. Yang menulis ke tempat lain tetap harus sama persis.
 */
const HARMLESS = /^(?:>& [12]|(?:>|>>|>\||&>|&>>) \/dev\/null)$/;
const real = (redirects: string[]) => redirects.filter((r) => !HARMLESS.test(r));

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function argvMatches(pattern: string[], argv: string[]): boolean {
	const rest = pattern.at(-1) === ANY;
	const fixed = rest ? pattern.slice(0, -1) : pattern;
	if (rest ? argv.length <= fixed.length : argv.length !== fixed.length) return false;
	if (!fixed.every((p, i) => (p === PACKAGE ? PACKAGE_NAME.test(argv[i]!) : p === argv[i]))) return false;
	return !rest || argv.slice(fixed.length).every((a) => !a.startsWith("-"));
}

export function ruleMatches(rule: PolicyRule, unit: Unit, project: string): boolean {
	if (!unit.argv) return false;
	// Larangan berlaku di folder mana pun, dengan pengalihan atau environment apa pun.
	if (rule.effect === "deny") return argvMatches(rule.argv, unit.argv);
	return (
		ruleProblem(rule.argv) === null &&
		argvMatches(rule.argv, unit.argv) &&
		rule.at === unit.at &&
		sameList(real(rule.redirects), real(unit.redirects)) &&
		sameList(rule.env, unit.env) &&
		rule.definition === definitionOf(unit.argv, project, unit.at)
	);
}

/** Pola dari `--allow "npm run lint"`: kata dipisah spasi, tanpa tanda kutip atau operator. */
export function parseRule(text: string, project: string, effect: PolicyRule["effect"] = "allow"): PolicyRule | RuleProblem {
	const argv = text.trim().split(/\s+/).filter(Boolean).map((a) => (a === "<package>" ? PACKAGE : a));
	const problem = effect === "allow" ? ruleProblem(argv) : argv.length ? null : "empty";
	if (problem) return problem;
	const definition = definitionOf(argv, project);
	return { effect, argv, redirects: [], env: [], at: "", ...(definition && { definition }) };
}

/** Isi permissions.json: aturan per path proyek. */
export type PermissionFile = Record<string, PolicyRule[]>;

export function permissionStore(file: string): StoreSpec<PermissionFile> {
	return { file, version: 1, empty: () => ({}), valid: (v) => isObject(v) && Object.values(v).every((r) => Array.isArray(r)) };
}
