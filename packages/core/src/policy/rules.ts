/**
 * Aturan "Selalu" (rancangan 8.4): disimpan per proyek di folder data pengguna, dibandingkan dengan hasil penguraian, dan
 * tidak pernah dengan awalan teks. Aturan melarang menang atas aturan mengizinkan.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { isObject, type StoreSpec } from "../storage.ts";
import { anyUnder } from "./commands.ts";
import { DEFINES_SCRIPTS, gitIgnores, isInside, realTarget, repoRoot } from "./paths.ts";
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

/** Program yang menjalankan skrip dari package.json, Makefile, dan sejenisnya. */
const RUNS_SCRIPTS = /^(?:npm|pnpm|yarn|bun|npm-run-all2?|run-[sp]|turbo|nx|lerna|corepack|concurrently|wireit|wsrun|make|gmake|just|task|deno|composer|lint-staged)$/;
/** Di sini nama sesudahnya adalah paket, bukan program: `pip install make`. */
const NAMES_PACKAGES = /^(?:install|add|remove|uninstall|update|upgrade|info|show|search|require)$/;

/**
 * Sidik jari semua skrip di proyek, untuk perintah yang menjalankannya. Yang dihitung semuanya, bukan hanya yang disebut:
 * `npm test` bisa memanggil `lint`, `make`, atau paket lain di monorepo. Kosong bila proyeknya belum punya
 * skrip. Null bila tidak bisa dipastikan, misalnya karena
 * perintahnya menunjuk folder di luar proyek; perintah seperti itu tidak bisa disetujui untuk seterusnya.
 */
export function definitionOf(argv: string[], project: string, at = ""): string | null | undefined {
	const program = (word: string): string => word.split("/").at(-1)!;
	// Di belakang pembungkus apa pun: `timeout 60 npm test`, `uv run make x`, `npx -c 'npm test'`.
	const words = argv.flatMap((a) => a.split(/\s+/));
	const node = words.some((a) => /^--run(?:=|$)/.test(a));
	const start = words.findIndex((a, i) => (RUNS_SCRIPTS.test(program(a)) || (node && /^node(?:js)?$/.test(program(a)))) && (i === 0 || !NAMES_PACKAGES.test(argv[1] ?? "")));
	if (start < 0) return undefined;
	const [name, args] = [program(words[start]!), words.slice(start + 1)];
	const folder = join(project, at);
	const outside = (value: string): boolean => value.startsWith("~") || !isInside(realTarget(resolve(folder, value)) ?? "/", project);
	const found: string[] = [];
	const chosen = at ? [folder] : [];
	for (const [i, a] of args.entries()) {
		const value = /^--[\w-]+=(.*)$/s.exec(a)?.[1] ?? /^-[a-zA-Z]+((?:\.\.(?:\/|$)|\/|~).*)$/s.exec(a)?.[1] ?? /^-[a-zA-Z](.+)$/s.exec(a)?.[1];
		// `make -sC ../lain`, `npm --prefix=../lain`, dan `just ../lain/build`.
		if (value !== undefined ? outside(value) : !a.startsWith("-") && (name === "just" || /^-./.test(args[i - 1] ?? "")) && outside(a)) return null;
		// `make -f aturan.txt`: nama berkasnya tidak harus lazim.
		const file = resolve(folder, value ?? a);
		if (file !== project) chosen.push(file);
		if (/^(?:g?make|just|task)$/.test(name) && (value !== undefined || /^-./.test(args[i - 1] ?? "")) && existsSync(file) && statSync(file).isFile()) found.push(file);
	}
	const hash = createHash("sha256");
	let empty = true;
	const root = repoRoot(project) ?? project;
	const many = anyUnder(project, true, (path, e) => {
		// Hasil build yang diabaikan git datang dan pergi; hanya dihitung bila foldernya disebut.
		if (!e.isDirectory() && DEFINES_SCRIPTS.test(path) && (chosen.some((d) => isInside(path, d)) || !gitIgnores(path, root, "/"))) found.push(path);
		return false;
	}, 100_000);
	if (many) return null;
	for (const path of [...new Set(found)].sort()) {
		let text: string;
		try {
			text = readFileSync(path, "utf8");
		} catch {
			return null;
		}
		if (/(?:package|composer|deno)\.jsonc?$/i.test(path)) {
			// Hanya bagian yang memuat perintah, supaya memasang paket tidak menggugurkan persetujuan.
			try {
				const { scripts, tasks, wireit, nx, husky, "lint-staged": staged } = JSON.parse(text);
				if (![scripts, tasks, wireit, nx, husky, staged].some(Boolean)) continue;
				text = JSON.stringify([scripts, tasks, wireit, nx, husky, staged]);
			} catch {}
		}
		empty = false;
		hash.update(`${relative(project, path)}\0${text}\0`);
	}
	return empty ? "" : hash.digest("hex").slice(0, 16);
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
	if (definition === null) return null;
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

const sameDefinition = (saved: string | undefined, now: string | null | undefined): boolean => now !== null && (saved ?? "") === (now ?? "");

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
		sameDefinition(rule.definition, definitionOf(unit.argv, project, unit.at))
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
