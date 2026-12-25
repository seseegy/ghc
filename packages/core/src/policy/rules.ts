/**
 * Aturan "Selalu" (rancangan 8.4): disimpan per proyek di folder data pengguna, dibandingkan dengan hasil penguraian, dan
 * tidak pernah dengan awalan teks. Aturan melarang menang atas aturan mengizinkan.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isObject, type StoreSpec } from "../storage.ts";
import { anyUnder, packageField, packageScripts, parse } from "./commands.ts";
import type { Options } from "./options.ts";
import { isInside } from "./paths.ts";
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

/** Subperintah atau opsi yang memilih paket lain di dalam proyek, bukan yang ada di folder kerja. */
const OTHER_PACKAGE = /^(?:-C|-w|-F|-r|-ws|--(?:prefix|dir|cwd|workspaces?|recursive|filter|filter-prod))(?:=|$)|^-[CwF]./;
const JS = /^(?:npm|pnpm|yarn|bun)$/;
/** Menjalankan skrip dari package.json mana pun yang cocok. */
const JS_RUNNER = /^(?:npm-run-all2?|run-[sp]|turbo|nx|lerna|corepack|concurrently|wireit|wsrun)$/;
const MAKE: Options = { short: "BdeiknpqrRsStvwC:f:I:j?l?o:W:", long: ["always-make", "directory:", "environment-overrides", "file:", "makefile:", "ignore-errors", "include-dir:", "jobs", "keep-going", "load-average", "just-print", "dry-run", "recon", "no-builtin-rules", "no-builtin-variables", "silent", "quiet", "no-silent", "touch", "trace", "version", "print-directory", "no-print-directory", "output-sync", "warn-undefined-variables", "debug"] };
const RECIPES: Record<string, { files: string[]; options: Options; file: string[]; dir: string[] }> = {
	make: { files: ["GNUmakefile", "makefile", "Makefile"], options: MAKE, file: ["f", "file", "makefile"], dir: ["C", "directory"] },
	just: { files: ["justfile", "Justfile", ".justfile"], options: { short: "nqvyf:d:", long: ["dry-run", "quiet", "verbose", "yes", "justfile:", "working-directory:", "list", "summary"] }, file: ["f", "justfile"], dir: ["d", "working-directory"] },
	task: { files: ["Taskfile.yml", "taskfile.yml", "Taskfile.yaml", "taskfile.yaml", "Taskfile.dist.yml", "taskfile.dist.yml", "Taskfile.dist.yaml", "taskfile.dist.yaml"], options: { short: "abcfnpsvwyt:d:o:C:", long: ["taskfile:", "dir:", "force", "dry", "parallel", "silent", "verbose", "watch", "yes", "list", "list-all", "output:", "concurrency:"] }, file: ["t", "taskfile"], dir: ["d", "dir"] },
};
RECIPES.gmake = RECIPES.make!;
const runner = (word: string): string => word.split("/").at(-1)!;

/**
 * Isi skrip yang akan dijalankan `npm run x` atau `make x`, sebagai sidik jari. Null bila perintahnya menjalankan skrip
 * yang letaknya tidak bisa dipastikan: perintah seperti itu tidak bisa disetujui untuk seterusnya.
 */
export function definitionOf(argv: string[], project: string, at = ""): string | null | undefined {
	const hash = (v: unknown) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 16);
	// `timeout 60 npm test` dan `env CI=1 make x` menjalankan yang di dalamnya.
	const start = argv.findIndex((a) => JS.test(a) || JS_RUNNER.test(runner(a)) || Object.hasOwn(RECIPES, a) || a === "node");
	if (start < 0) return undefined;
	const [name = "", ...args] = argv.slice(start);
	const sub = args[0] ?? "";
	const folder = join(project, at);
	const above = (dir: string): string[] => (dir === project || !isInside(dir, project) ? [project] : [dir, ...above(dirname(dir))]);
	if (name === "node" && !args.some((a) => /^--run(?:=|$)/.test(a))) return undefined;
	if (!Object.hasOwn(RECIPES, name)) {
		const nearest = above(folder).find((d) => existsSync(join(d, "package.json")));
		const shared = existsSync(join(project, "pnpm-workspace.yaml")) || existsSync(join(project, "lerna.json")) || packageField(project, "workspaces") !== undefined;
		// `npm ci` di akar monorepo juga menjalankan skrip pemasangan setiap paketnya.
		const installs = !sub || /^(?:i|in|ins|inst|insta|instal|install|isntall.*|install-.*|ci|cit|it|clean-install.*|ic|add|a|rebuild|rb|update|up|upgrade|dedupe|ddp|prune|link|ln)$/.test(sub);
		if (JS_RUNNER.test(runner(name)) || sub.startsWith("-") || /^workspaces?$/.test(sub) || args.some((a) => OTHER_PACKAGE.test(a)) || (shared && installs)) {
			if (args.some((a) => /^(?:-[a-zA-Z]|[^=]*=)?(?:\/|~|\.\.(?:\/|$))/.test(a))) return null;
			// Paket mana yang dipakai tergantung opsinya, jadi perubahan skrip di paket mana pun membuatnya ditanyakan lagi.
			const all: [string, unknown][] = [];
			const many = anyUnder(project, true, (path, e) => {
				if (e.name === "package.json") all.push([relative(project, path), packageScripts(dirname(path)) ?? null]);
				return false;
			}, 100_000);
			return many ? null : hash(all.sort(([a], [b]) => (a < b ? -1 : 1)));
		}
		// Seluruh skripnya, bukan hanya yang disebut: `test` bisa memanggil `lint`, dan `install` memanggil `postinstall`.
		return nearest === undefined ? undefined : hash(packageScripts(nearest) ?? {});
	}
	const recipe = RECIPES[name]!;
	const p = parse(args, recipe.options.short, recipe.options.long);
	const one = (names: string[]): string[] => names.flatMap((n) => p.values.get(n) ?? []);
	const [dirs, files] = [one(recipe.dir), one(recipe.file)];
	// `just web/build` dan `just web::build` memakai justfile lain.
	if (p.unknown.length || dirs.length > 1 || files.length > 1 || (name === "just" && p.operands.some((o) => !o.includes("=") && /\/|::/.test(o)))) return null;
	const base = resolve(folder, dirs[0] ?? ".");
	const places = files.length ? [resolve(name === "make" || name === "gmake" ? base : folder, files[0]!)] : (/make$/.test(name) ? [base] : above(base)).flatMap((d) => recipe.files.map((f) => join(d, f)));
	for (const path of places) {
		if (!isInside(path, project)) return null;
		try {
			return hash(readFileSync(path, "utf8"));
		} catch {}
	}
	return files.length || dirs.length ? null : undefined;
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
