/**
 * Aturan per perintah. Setiap aturan hanya meloloskan bentuk yang dikenali; opsi yang tidak dikenal pada perintah yang
 * punya opsi berbahaya menjadi pertanyaan. Perintah yang tidak ada di sini jatuh ke [fallback]: ditanyakan.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Invocation, isDynamic, shown, SPLIT, UNKNOWN } from "./analyze.ts";
import {
	DOCKER, DOCKER_LOGS, DU, FD, FILE, GH, GH_API, GIT_OPTIONS, HELM, JOURNALCTL, JQ, KUBECTL, type Options, PYTHON_MODULES, READERS, SHOWS, SYSTEMCTL, TEE, TIME, TOOLS, TREE, TRUNCATE, UNIQ, WC, YQ,
} from "./options.ts";
import { DEFINES_SCRIPTS, gitWouldAdd, hasGlob, holdsSecretPlaces, isGitDir, isInside, isSecretName, isSecretPath, plainGlob, realTarget, remoteHoldsSecret, repoRoot, runsByItself } from "./paths.ts";
import type { Command, Word } from "./shell.ts";
import type { Category, Reason } from "./types.ts";

type Rule = (c: Invocation) => void;

// --- pembantu ---------------------------------------------------------------------------------------------------------

const ok: Rule = () => {};
const asks =
	(category: Category, reason: Reason, always = true): Rule =>
	(c) =>
		c.ask(category, reason, c.name, always);
const unknownOption = (c: Invocation, option: string) => c.ask("unknown", "unknown_option", `${c.name} ${option}`);

const VERSION = /^(?:--?version|-V|--?help|-h)$/;
const onlyVersion = (args: string[]) => args.length > 0 && args.every((a) => VERSION.test(a));
/** `-v` berarti versi hanya pada alat ini; pada alat tes artinya "tampilkan lebih banyak" dan tesnya tetap jalan. */
const SHORT_VERSION = /^(?:node|nodejs|npm|pnpm|yarn|bun|php|ruby|perl|docker|tsc|lua)$/;

interface Parsed {
	flags: Set<string>;
	values: Map<string, string[]>;
	operands: string[];
	/** Argumen sebelum `--`. */
	open: string[];
	unknown: string[];
}

/**
 * Memisahkan opsi dan argumen. [short]: huruf opsi, diikuti `:` bila punya nilai (`"rn:"`) atau `?` bila nilainya hanya
 * boleh menempel (`-M50`). [long]: sama untuk opsi panjang. Awalan opsi panjang yang disingkat (`--delet`) tidak ditebak:
 * hasilnya opsi tidak dikenal.
 */
function parse(args: string[], short: string, long: string[] = [], opts: { permute?: boolean } = {}): Parsed {
	const out: Parsed = { flags: new Set(), values: new Map(), operands: [], open: [], unknown: [] };
	const shorts = new Map([...short.matchAll(/([^:?])([:?]?)/g)].map((m) => [m[1]!, m[2]!]));
	const longs = new Map(long.map((l) => [l.replace(/[:?]$/, ""), l.endsWith(":")]));
	const value = (name: string, v: string) => out.values.set(name, [...(out.values.get(name) ?? []), v]);
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a === "--") {
			out.operands.push(...args.slice(i + 1));
			break;
		}
		if (a.startsWith("--")) {
			const eq = a.indexOf("=");
			const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
			const takes = longs.get(name);
			if (takes === undefined) out.unknown.push(plainGlob(a));
			else if (eq >= 0) value(name, a.slice(eq + 1));
			else if (takes) value(name, args[++i] ?? "");
			else out.flags.add(name);
		} else if (a.startsWith("-") && a.length > 1) {
			for (let k = 1; k < a.length; k++) {
				const takes = shorts.get(a[k] === UNKNOWN.number ? "0" : a[k]!);
				if (takes === undefined) {
					out.unknown.push(plainGlob(a));
					break;
				}
				if (takes === ":") {
					value(a[k]!, a.slice(k + 1) || (args[++i] ?? ""));
					break;
				}
				if (takes === "?" && k + 1 < a.length) {
					value(a[k]!, a.slice(k + 1));
					break;
				}
				out.flags.add(a[k]!);
			}
		} else {
			out.operands.push(a);
			out.open.push(a);
			if (opts.permute === false) {
				out.operands.push(...args.slice(i + 1));
				break;
			}
		}
	}
	return out;
}

/** Ada berkas proyek yang namanya memuat ` -` atau diawali `-`, sehingga daftar nama berkas bisa memuat opsi. */
function oddNames(c: Invocation): boolean {
	const queue = [c.project];
	let seen = 0;
	while (queue.length) {
		const d = queue.pop()!;
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(d, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			if (++seen > 50_000 || /^-|\s-/.test(e.name)) return true;
			if (e.isDirectory() && !SKIP_DIRS.has(e.name)) queue.push(join(d, e.name));
		}
	}
	return false;
}

/**
 * Argumen yang mungkin menjadi opsi saat berjalan. Angka dan sidik commit tidak bisa; nama berkas hanya bila ada nama yang
 * aneh di proyek ini. Nilai tanpa kutip bisa terpecah, jadi opsinya bisa muncul di tengah kata.
 */
const mayBeOption = (c: Invocation, a: string): boolean =>
	/^[\ue004\ue005\ue008]/.test(a) || (a.includes(SPLIT) && /[\ue005\ue008]/.test(a)) || (/^\ue009|\ue009.*\ue00a/s.test(a) && oddNames(c));
/** `*` yang cocok dengan berkas bernama `-x`: berkas itu terbaca sebagai opsi. */
const globsOption = (c: Invocation, a: string) => hasGlob(a) && /^[-\ue000-\ue003]/.test(a) && (c.targets(a) ?? []).some((t) => basename(t).startsWith("-"));

/**
 * Hanya opsi yang sudah ditinjau (options.ts); sisanya ditanyakan. [strict]: alat ini punya opsi berbahaya, jadi argumen
 * yang baru diketahui saat berjalan juga ditanyakan. `"output"` hanya untuk yang datang dari keluaran perintah lain.
 */
function known(c: Invocation, options: Options, strict: boolean | "output" = false, args = c.args, label = ""): Parsed {
	const p = parse(args, options.short, options.long);
	for (const u of p.unknown) unknownOption(c, `${label}${u}`);
	// Versi lain alat ini bisa menganggap opsinya tanpa nilai, sehingga "nilainya" menjadi opsi berikutnya.
	for (const v of [...p.values.values()].flat()) if (/^-[^\d-]|^--./.test(v) && args.includes(v)) unknownOption(c, `${label}${v}`);
	if (strict) {
		// Nilai opsi yang dikutip tetap nilai; tanpa kutip, sisanya bisa menjadi opsi berikutnya.
		const end = args.indexOf("--");
		const loose = [...p.open, ...(end < 0 ? args : args.slice(0, end)).filter((a) => a.includes(SPLIT))];
		if (loose.some((a) => (strict === "output" ? !a.startsWith(UNKNOWN.env) : true) && (mayBeOption(c, a) || globsOption(c, a)))) c.ask("unknown", "dynamic_path", undefined, false);
	}
	return p;
}
const only =
	(options: Options, strict: boolean | "output" = false): Rule =>
	(c) =>
		void (onlyVersion(c.args) || known(c, options, strict));
const VERSION_ONLY: Options = { short: "", long: ["version", "help"] };

/** Isi semua argumen dan nilai opsi ini mungkin dibaca. Angka dari `$((…))` atau `$#` bukan nama berkas. */
function readsAll(c: Invocation, p?: Parsed): void {
	for (const [i, a] of c.args.entries()) {
		if (/^[\ue007\ue009]/.test(a) && /^(?:-[nc]|--lines|--bytes)$/.test(c.args[i - 1] ?? "")) continue;
		const v = !a.startsWith("-") || a === "-" ? a : a.includes("=") ? a.slice(a.indexOf("=") + 1) : a.length > 2 && !a.startsWith("--") ? a.slice(2) : "";
		if (!v.startsWith(UNKNOWN.number) || v === a) c.reads(v);
	}
	// `-Cf../x`: nilai yang menempel di belakang huruf lain.
	for (const v of [...(p?.values.values() ?? [])].flat()) if (!isDynamic(v)) c.reads(v);
}

/** Perintah yang hanya membaca berkas yang disebut, dengan opsi yang sudah ditinjau. */
const reader =
	(options: Options): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		readsAll(c, known(c, options));
	};

/**
 * Nilai opsi pendek [short] dan panjang [long] (`-f x`, `-fx`, `-uf x`, `--file=x`, `--file x`). [takes] adalah huruf
 * opsi pendek lain yang juga memakai nilai, supaya `-dX` tidak dibaca sebagai `-d` lalu `-X`. Opsi panjang boleh
 * disingkat, seperti yang diterima getopt GNU: `--fil=x` sama dengan `--file=x`.
 */
function optionValues(args: string[], short: string, long: string[], takes = ""): string[] {
	const out: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a === "--") break;
		if (a.startsWith("--")) {
			const [name, value] = a.includes("=") ? [a.slice(2, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a.slice(2), undefined];
			if (name && long.some((l) => l.startsWith(name))) out.push(value ?? args[++i] ?? "");
			continue;
		}
		if (!/^-[^-]/.test(a)) continue;
		for (let j = 1; j < a.length; j++) {
			const letter = a[j]!;
			if (letter === short) {
				out.push(j + 1 < a.length ? a.slice(j + 1) : args[++i] ?? "");
				break;
			}
			if (takes.includes(letter)) {
				if (j + 1 === a.length) i++;
				break;
			}
		}
	}
	return out;
}

/** Seperti [known], untuk alat yang seluruh opsi panjangnya tertulis di options.ts, sehingga singkatannya bisa dikenali. */
const inFull = (c: Invocation, options: Options): Parsed => {
	const names = options.long.map((l) => l.replace(/[:?]$/, ""));
	const args = c.args.map((a) => {
		const m = /^--([^=]+)(.*)$/s.exec(a);
		const matches = m ? names.filter((n) => n.startsWith(m[1]!)) : [];
		return m && matches.length && !names.includes(m[1]!) ? `--${matches[0]}${m[2]}` : a;
	});
	return known(c, options, "output", args);
};

/** Berkas yang isinya dibaca lalu muncul di keluaran, termasuk di pesan galat: `date -f .env` mencetak setiap barisnya. */
const readsOption = (short: string, long: string[], takes = "", rest?: Rule): Rule => (c) => {
	c.reads(...optionValues(c.args, short, long, takes).filter((f) => f !== "-"));
	return rest?.(c);
};

/**
 * Dua folder dibandingkan dengan mencetak isi berkasnya. Dengan `-N`, berkas yang hanya ada di satu sisi ikut tercetak
 * utuh, jadi `diff -N . ~` sudah memuat `~/.netrc`, dan `diff -rN . ~` seluruh home. Folder diperiksa seperti pencarian.
 */
const diffRule: Rule = (c) => {
	reader(READERS.diff!)(c);
	// Juga `--from-file=folder` dan `--to-file=folder`.
	const named = c.args.map((a) => (a.startsWith("--") && a.includes("=") ? a.slice(a.indexOf("=") + 1) : a));
	const folders = named.filter((a) => !a.startsWith("-") && c.targets(a)?.some((t) => existsSync(t) && statSync(t).isDirectory()));
	if (folders.length) searchTree(c, folders, { hidden: true, named: false });
};

// --- pencarian ----------------------------------------------------------------------------------------------------------

const SKIP_DIRS = new Set(["node_modules", ".git", ".dart_tool", "target", ".gradle", ".venv", "venv"]);

/**
 * Apakah ada isi folder ini yang memenuhi [test]. Folder yang terlalu besar untuk diperiksa dianggap ada. Folder yang
 * dilewati tetap ditanyakan namanya, karena `.git` dan `.venv` sendiri sudah berarti.
 */
export function anyUnder(dir: string, hidden: boolean, test: (path: string, entry: import("node:fs").Dirent) => boolean, limit = 20_000): boolean {
	const queue = [dir];
	let seen = 0;
	while (queue.length) {
		const d = queue.pop()!;
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(d, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			if (++seen > limit) return true;
			if (!hidden && e.name.startsWith(".")) continue;
			if (e.isDirectory()) {
				if (!SKIP_DIRS.has(e.name)) queue.push(join(d, e.name));
				else if (test(join(d, e.name), e)) return true;
			} else if (test(join(d, e.name), e)) return true;
		}
	}
	return false;
}

const textOf = (w: Word): string => w.parts.map((p) => (p.t === "text" ? p.v : "\0")).join("");
const nameOf = (c: Command): string => (c.t === "simple" && c.words[0] ? textOf(c.words[0]) : "");
/** Opsi yang membiarkan setiap baris utuh. `grep -o`, `head -c`, dan `cat -n` memotong atau mendahului nama berkasnya. */
const KEEPS_LINES: Record<string, RegExp> = {
	...Object.fromEntries(["head", "tail"].map((n) => [n, /^-(?:n?\d*|n[-+]\d+|q)$|^--lines(?:=[-+]?\d+)?$/])),
	sort: /^-(?:[bdfgiMhnrVsu]+|[bdfgiMhnrVsu]*[kt].{0,12})$|^--(?:unique|reverse|key|field-separator)(?:=|$)/,
	uniq: /^-[ud]$/,
	...Object.fromEntries(["grep", "egrep", "fgrep", "rg"].map((n) => [n, /^-(?:[viEFPwxqcsla]+|e)$|^--(?:invert-match|ignore-case|count|quiet|fixed-strings|word-regexp)$/])),
	cat: /^-$/,
};
/** Tahap pipa ini meneruskan barisnya apa adanya, dan hanya dari pipa: tanpa berkas lain, tanpa pengalihan. */
const keepsLines = (c: Command): boolean => {
	const name = nameOf(c);
	if (c.t !== "simple" || !Object.hasOwn(KEEPS_LINES, name) || c.redirects.some((r) => !(r.op === ">&" || textOf(r.target) === "/dev/null"))) return false;
	const args = c.words.slice(1).map(textOf);
	if (args.some((a) => a[0] === "\0" || (a.startsWith("-") && !KEEPS_LINES[name]!.test(a)))) return false;
	// Nilai `-n 5`, `-k 2`, `-t :`, dan `-e pola` bukan berkas.
	const operands = args.filter((a, i) => !a.startsWith("-") && !/^-(?:n|[a-zA-Z]*[kte]|-lines|-key|-field-separator)$/.test(args[i - 1] ?? ""));
	return operands.length <= (/grep|^rg$/.test(name) && !args.includes("-e") ? 1 : 0);
};
/** Hanya jumlah yang keluar, jadi tidak ada baris berkas yang tersisa. */
const onlyCounts = (c: Command): boolean => {
	if (c.t !== "simple") return false;
	const name = nameOf(c);
	if (name === "wc") return !c.words.some((w) => textOf(w).startsWith("--files"));
	if (!/^(?:[ef]?grep|rg)$/.test(name)) return false;
	// Diurai, karena `-v -- -c` dan `rg -tc` bukan opsi `-c`.
	const args = c.words.slice(1).map(textOf);
	const p = name === "rg" ? parse(args, RG_SHORT, RG_LONG) : parse(args, GREP_SHORT, GREP_LONG);
	return !p.unknown.length && ["c", "q", "count", "quiet"].some((f) => p.flags.has(f));
};
/** Setiap baris hasil pencarian sampai ke hasil tool dengan nama berkasnya di depan, sehingga baris rahasia bisa disaring. */
const staysNamed = (c: Invocation): boolean => {
	for (const x of c.pipe.after) {
		if (onlyCounts(x)) return true;
		if (!keepsLines(x)) return false;
	}
	return !c.pipe.captured;
};

const wordsOf = (c: Command | undefined): string[] | null => {
	if (c?.t !== "simple" || c.assigns.length || c.redirects.some((r) => !(r.op === ">&" || textOf(r.target) === "/dev/null"))) return null;
	const words = c.words.map(textOf);
	return words.some((w) => w.includes("\0")) ? null : words;
};
/** Keluarannya satu angka atau satu sidik commit: tanpa spasi, dan tidak pernah diawali `-`. */
export function printsNumber(commands: Command[]): boolean {
	const last = commands.at(-1);
	// `wc -l < berkas`: masukannya boleh dari mana saja, yang keluar tetap angka.
	if (last?.t === "simple" && nameOf(last) === "wc" && !last.assigns.length && last.redirects.every((r) => r.op === "<" || r.op === ">&" || textOf(r.target) === "/dev/null") && last.words.slice(1).map(textOf).every((a) => /^-[lwcm]$/.test(a)) && last.words.length === 2) return true;
	const words = wordsOf(last);
	if (!words) return false;
	const [name, ...args] = words;
	if (name === "grep" && commands.length > 1) return args.length === 2 && /^-[icvEFwx]*c[icvEFwx]*$/.test(args[0]!);
	if (commands.length > 1) return false;
	if (name === "nproc" || (name === "id" && /^-[ug]$/.test(args.join(" ")))) return true;
	if (name === "date") return args.length === 1 && /^\+(?:%[sYmdHMSNjuVw])+$/.test(args[0]!);
	if (name !== "git") return false;
	const [sub, ...rest] = args;
	// `rev-parse .env` mencetak namanya kembali.
	if (rest.some((a) => /[:\s]/.test(a) || namesSecret(a))) return false;
	if (sub === "rev-list") return rest.includes("--count");
	if (sub === "merge-base") return rest.every((a) => !a.startsWith("-"));
	if (sub === "describe") return rest.every((a) => !a.startsWith("-") || /^--(?:tags|always|dirty|abbrev=\d+|exact-match|long)$/.test(a));
	return (sub === "rev-parse" && rest.length > 0 && rest.every((a) => !a.startsWith("-") || /^--(?:short|verify|abbrev-ref|quiet)$/.test(a)) && rest.some((a) => !a.startsWith("-"))) || (sub === "branch" && rest.join() === "--show-current");
}

/**
 * Keluaran perintah-perintah ini berupa nama berkas atau path, jadi tidak bisa menjadi opsi bagi perintah berikutnya:
 * `git ls-files | xargs wc -l`, `du -sh $(pwd)`.
 */
export function listsNames(commands: Command[]): boolean {
	const words = wordsOf(commands[0]);
	if (!words || !commands.slice(1).every(keepsLines) || words.some((w) => /\s-|^-.*\s/.test(w))) return false;
	const [name, ...args] = words;
	const dashed = args.filter((a) => a.startsWith("-"));
	const all = (re: RegExp) => dashed.every((a) => re.test(a));
	switch (name) {
		case "find":
			return !args.some((a) => /^-(?:f?printf|exec|ok)/.test(a));
		case "fd":
		case "fdfind":
			return !args.some((a) => /^-[^-]*[xX]|^--(?:exec|format)/.test(a));
		case "rg": {
			const p = parse(args, RG_SHORT, RG_LONG);
			return !p.unknown.length && ["l", "files", "files-with-matches"].some((f) => p.flags.has(f)) && !p.flags.has("json");
		}
		case "grep": {
			const p = parse(args, GREP_SHORT, GREP_LONG);
			return !p.unknown.length && ["l", "L", "files-with-matches", "files-without-match"].some((f) => p.flags.has(f));
		}
		case "ls":
			return all(/^-[1traAS]+$/);
		case "pwd":
		case "which":
		case "mktemp":
			return all(/^-[ad]$/);
		case "realpath":
		case "dirname":
			return !dashed.length;
		case "basename":
			return !args.some((a) => /(?:^|\/)-/.test(a));
		case "command":
			return dashed.length === 1 && args[0] === "-v";
		case "seq":
			return args.every((a) => /^\d+$/.test(a));
		case "git":
			if (args[0] === "ls-files") return !dashed.some((a) => a.startsWith("--format"));
			if (args[0] === "diff") return args.includes("--name-only");
			return args[0] === "rev-parse" && args.join(" ") === "rev-parse --show-toplevel";
	}
	return false;
}

const linkTarget = (path: string) => realTarget(path) ?? "/";
/** Ada berkas rahasia di sini, termasuk symlink yang menuju ke sana. */
const holdsSecretFiles = (c: Invocation, dir: string, hidden: boolean): boolean =>
	anyUnder(dir, hidden, (path, e) => isSecretName(e.name) || (e.isSymbolicLink() && (isSecretPath(linkTarget(path), c.places) || holdsSecretPlaces(linkTarget(path), c.places))));
const linksOutside = (dir: string, project: string): boolean => anyUnder(dir, true, (path, e) => e.isSymbolicLink() && !isInside(linkTarget(path), project));

/**
 * Pencarian yang menelusuri folder. Bila di dalamnya ada berkas rahasia, baris dari berkas itu harus disaring dari
 * hasilnya, dan itu hanya mungkin selama nama berkasnya masih ada di awal baris.
 */
function searchTree(c: Invocation, roots: string[], opts: { hidden: boolean; named: boolean; only?: string[]; follow?: boolean }): void {
	if (!opts.follow && opts.only?.length && opts.only.every(safePattern) && !secretWithEnding(c, roots, opts.only.map(ending))) return;
	for (const root of roots) {
		const targets = c.targets(root);
		if (!targets) {
			c.ask("unknown", "dynamic_path", root, false);
			continue;
		}
		for (const t of targets) {
			// `.*` atau `src/*` bisa cocok dengan berkas.
			if (existsSync(t) && statSync(t).isFile()) {
				if (isSecretPath(t, c.places)) c.ask("secret", "secret_read", c.show(t));
			} else if ((!isInside(t, c.project) && holdsSecretPlaces(t, c.places)) || (opts.follow && linksOutside(t, t))) c.ask("secret", "secret_search", c.show(t));
			else if (holdsSecretFiles(c, t, opts.hidden)) {
				if (opts.named && staysNamed(c)) c.searchesFiles();
				else c.ask("secret", "secret_search", c.show(t));
			}
		}
	}
}

/** Akhiran kode dan dokumen. Untuk yang lain, `*.local` atau `*.production` bisa cocok dengan `.env.local`. */
const ORDINARY = /^(?:[cm]?[jt]sx?|py|pyi|rs|go|java|kts?|swift|[ch](?:pp|xx|c|h)?|cs|m|mm|dart|rb|php|lua|sh|bash|sql|r|scala|ex|exs|erl|hs|clj|vue|svelte|astro|html?|s?css|less|svg|md|mdx|rst|adoc|tex|json[5c]?|ya?ml|toml|xml|gradle|txt|csv|tsv|log|lock|graphql|proto|snap|map|png|jpe?g|gif|webp|ico|pdf)$/i;
const ending = (pattern: string): string => plainGlob(pattern).slice(plainGlob(pattern).lastIndexOf(".")).toLowerCase();
/** `.env.ts` cocok dengan `*.ts`, dan symlink bernama `x.ts` bisa menuju berkas rahasia. */
const secretWithEnding = (c: Invocation, roots: string[], endings: string[]): boolean =>
	roots.some((r) => c.targets(r)?.some((t) => anyUnder(t, true, (path, e) => endings.some((x) => e.name.toLowerCase().endsWith(x)) && (isSecretName(e.name) || (e.isSymbolicLink() && isSecretPath(linkTarget(path), c.places))))) ?? true);
/** Pola nama (`*.ts`) yang tidak mungkin cocok dengan berkas rahasia. */
function safePattern(pattern: string): boolean {
	const m = /^[^/]*\.([A-Za-z0-9]+)$/.exec(plainGlob(pattern));
	if (!m || isDynamic(pattern) || !ORDINARY.test(m[1]!)) return false;
	return !["credentials", "secrets", "service-account", "auth", "x", "id_rsa"].some((n) => isSecretName(`${n}.${m[1]}`));
}

/** Nilai yang seharusnya angka. Di macOS `--context` tidak punya nilai, sehingga "nilainya" adalah polanya. */
const numeric = (c: Invocation, p: Parsed): void => {
	for (const name of ["A", "B", "C", "m", "after-context", "before-context", "context", "max-count"]) {
		for (const v of p.values.get(name) ?? []) if (!/^-?\d+$/.test(v) && !isDynamic(v)) unknownOption(c, `--${name}`);
	}
};
/** Nama berkas tidak lagi di awal setiap baris, atau diselipi warna dan karakter nol. */
const breaksNames = (p: Parsed): boolean =>
	["h", "no-filename", "Z", "z", "0", "null", "null-data", "heading", "pretty", "json", "I", "p", "path-separator"].some((f) => p.flags.has(f)) || ["color", "colour", "colors"].some((n) => p.values.get(n)?.some((v) => !/^(?:never|auto)$/.test(v)));

const GREP_LONG = [
	"recursive", "dereference-recursive", "ignore-case", "no-ignore-case", "line-number", "files-with-matches", "files-without-match", "count", "invert-match", "word-regexp",
	"line-regexp", "extended-regexp", "fixed-strings", "perl-regexp", "basic-regexp", "only-matching", "quiet", "silent", "no-messages", "with-filename", "no-filename", "null",
	"color?", "colour?", "text", "regexp:", "file:", "include:", "exclude:", "exclude-dir:", "exclude-from:", "max-count:", "after-context:", "before-context:", "context:", "binary-files:", "byte-offset", "initial-tab", "null-data",
];
/** `-I` dan `-p` pada grep berarti lain daripada pada rg. */
const grepBreaks = (p: Parsed): boolean => breaksNames({ ...p, flags: new Set([...p.flags].filter((f) => f !== "I" && f !== "p")) });
const GREP_SHORT = "rRinlLcvwxEFPGoqshHaZzbTUIyA:B:C:m:e:f:d:D:0123456789";
const grep: Rule = (c) => {
	const p = parse(c.args, GREP_SHORT, GREP_LONG);
	// `grep $(echo -rh) KEY .`
	if (p.open.some((a) => mayBeOption(c, a)) || c.args.some((a) => a.includes(SPLIT) && mayBeOption(c, a))) c.ask("unknown", "dynamic_path", undefined, false);
	for (const u of p.unknown) unknownOption(c, u);
	numeric(c, p);
	c.reads(...(p.values.get("f") ?? []), ...(p.values.get("file") ?? []), ...(p.values.get("exclude-from") ?? []));
	const files = p.values.has("e") || p.values.has("regexp") || p.values.has("f") || p.values.has("file") ? p.operands : p.operands.slice(1);
	const recursive = ["r", "R", "recursive", "dereference-recursive"].some((f) => p.flags.has(f)) || p.values.get("d")?.includes("recurse");
	if (!recursive) return c.reads(...files);
	const dirs: string[] = [];
	for (const f of files.length ? files : ["."]) (c.targets(f)?.every((t) => existsSync(t) && statSync(t).isFile()) ? (x: string) => c.reads(x) : (x: string) => dirs.push(x))(f);
	const silent = ["l", "L", "c", "q", "files-with-matches", "files-without-match", "count", "quiet"].some((f) => p.flags.has(f));
	if (!silent) searchTree(c, dirs, { hidden: true, named: !grepBreaks(p), only: p.values.get("include") ?? [], follow: p.flags.has("R") || p.flags.has("dereference-recursive") });
};

const RG_LONG = [
	"ignore-case", "smart-case", "case-sensitive", "line-number", "no-line-number", "files-with-matches", "files-without-match", "count", "count-matches", "invert-match", "word-regexp", "line-regexp",
	"fixed-strings", "pcre2", "multiline", "multiline-dotall", "only-matching", "quiet", "with-filename", "no-filename", "heading", "no-heading", "column", "no-column", "hidden", "no-ignore", "no-ignore-vcs", "no-ignore-parent", "unrestricted",
	"files", "json", "stats", "trim", "vimgrep", "null", "text", "follow", "no-messages", "no-config", "version", "type-list", "passthru", "crlf", "pretty", "debug", "one-file-system", "byte-offset", "sort-files", "auto-hybrid-regex",
	"glob:", "iglob:", "type:", "type-not:", "max-count:", "max-depth:", "maxdepth:", "max-filesize:", "max-columns:", "max-columns-preview", "after-context:", "before-context:", "context:", "context-separator:", "regexp:", "file:", "color:", "colors:", "sort:", "sortr:", "replace:", "threads:", "encoding:", "engine:", "regex-size-limit:", "dfa-size-limit:", "ignore-file:", "no-require-git",
];
/** `!.env` di berkas abaikan membuat rg membaca berkas itu walau tersembunyi. */
const unhides = (c: Invocation): boolean =>
	[c.project, c.cwd ?? c.project].flatMap((d) => [".ignore", ".rgignore", ".gitignore"].map((f) => join(d, f))).some((file) => {
		try {
			return readFileSync(file, "utf8").split("\n").some((l) => l.startsWith("!") && !l.trimEnd().endsWith("/") && (/(?:^!|\/)\*+\s*$/.test(l) || namesSecret(l.slice(1).trim())));
		} catch {
			return false;
		}
	});
const RG_SHORT = "iSsnNlcvwxFPUoqHI.uz0apLhVbg:t:T:m:d:A:B:C:e:f:M:r:j:E:";
const rg: Rule = (c) => {
	// `--pre` menjalankan program untuk setiap berkas: tidak ada di daftar, jadi ditanyakan.
	const p = parse(c.args, RG_SHORT, RG_LONG);
	for (const u of p.unknown) unknownOption(c, u);
	if (p.open.some((a) => mayBeOption(c, a)) || c.args.some((a) => a.includes(SPLIT) && mayBeOption(c, a))) c.ask("unknown", "dynamic_path", undefined, false);
	const vals = (...names: string[]) => names.flatMap((n) => p.values.get(n) ?? []);
	c.reads(...vals("f", "file", "ignore-file"));
	const pattern = !p.flags.has("files") && !["e", "f", "regexp", "file"].some((v) => p.values.has(v));
	const roots = pattern ? p.operands.slice(1) : p.operands;
	const dirs: string[] = [];
	for (const f of roots.length ? roots : ["."]) (c.targets(f)?.every((t) => existsSync(t) && statSync(t).isFile()) ? (x: string) => c.reads(x) : (x: string) => dirs.push(x))(f);
	if (!roots.length && c.pipe.before.length && !c.pipe.redirected) return;
	const silent = !p.flags.has("json") && ["l", "c", "q", "files", "files-with-matches", "files-without-match", "count", "count-matches", "quiet", "type-list", "version"].some((f) => p.flags.has(f));
	const only = vals("g", "glob", "iglob").filter((g) => !g.startsWith("!"));
	const types = vals("t", "type");
	const code = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "py", "pyi", "rs", "go", "java", "kt", "kts", "swift", "c", "h", "cpp", "hpp", "cc", "css", "scss", "html", "htm", "md", "dart", "rb", "php", "sh", "bash", "zsh", "svelte"].map((x) => `.${x}`);
	const typed = types.length > 0 && !only.length && !secretWithEnding(c, dirs, code) && types.every((t) => /^(?:ts|js|py|rust|go|java|kotlin|swift|c|cpp|css|html|md|dart|ruby|php|sh|vue|svelte)$/.test(t));
	// Baris baru di teks pengganti memisahkan isinya dari nama berkasnya.
	const splits = vals("r", "replace").some((r) => /\n/.test(r) || isDynamic(r));
	if (!silent && !typed) searchTree(c, dirs, { hidden: ["hidden", ".", "u", "unrestricted"].some((f) => p.flags.has(f)) || p.values.has("ignore-file") || unhides(c), named: !breaksNames(p) && !splits, only, follow: p.flags.has("L") || p.flags.has("follow") });
};

const FIND_TESTS = /^-(?:name|iname|path|ipath|wholename|iwholename|regex|iregex|type|xtype|size|mtime|atime|ctime|mmin|amin|cmin|newer|anewer|cnewer|newer[aBcm][aBcmt]|maxdepth|mindepth|user|group|uid|gid|perm|links|inum|samefile|fstype|regextype|printf|used)$/;
const FIND_FLAGS = /^(?:-(?:print|print0|ls|empty|prune|not|and|or|o|a|follow|xdev|mount|depth|daystart|noleaf|readable|writable|executable|true|false|quit|nouser|nogroup|H|L|P|E|s|x)|!|\(|\)|,)$/;

/** Berkas yang dihasilkan `find` ini dijamin bukan rahasia: setiap cabang menyaring nama dengan pola yang aman. */
function findIsSafe(c: Invocation, args: string[]): boolean {
	const roots: string[] = [];
	let i = 0;
	while (i < args.length && !/^[-!(]/.test(args[i]!)) roots.push(args[i++]!);
	if (!roots.length) roots.push(".");
	if (!roots.every((r) => c.targets(r)?.every((t) => isInside(t, c.project)))) return false;
	// Setiap `-name` menjadi satu tanda, dan kelompok `( -name a -o -name b )` juga.
	const names: string[] = [];
	const tokens: string[] = [];
	for (; i < args.length; i++) {
		const a = args[i]!;
		if (/^(?:!|-not)$/.test(a) && /^-i?(?:path|name|wholename)$/.test(args[i + 1] ?? "")) i += 2;
		else if (a === "-name" || a === "-iname") {
			const pattern = args[++i] ?? "";
			names.push(pattern);
			tokens.push(safePattern(pattern) ? "N" : "x");
		} else if (/^-(?:exec|execdir|ok|okdir)$/.test(a)) {
			tokens.push("E");
			while (i < args.length && args[i] !== ";" && !(args[i] === "+" && args[i - 1] === "{}")) i++;
		} else if (a === "-o" || a === "-or") tokens.push("|");
		else if (a === "(" || a === ")") tokens.push(a);
		else if (/^-(?:printf|fprint|fls|L|H|follow|regex|iregex)/.test(a) || /^(?:!|-not|,)$/.test(a)) return false;
		else if (FIND_TESTS.test(a)) i++;
	}
	const line = tokens.join("").replace(/\(N(?:\|N)*\)/g, "N");
	if (/[()]/.test(line) || !line.split("|").every((branch) => /^[^E]*N/.test(branch))) return false;
	return !secretWithEnding(c, roots, names.map(ending));
}

const find: Rule = (c) => {
	const a = c.args;
	for (let i = 0; i < a.length; i++) {
		const x = a[i]!;
		if (mayBeOption(c, x)) c.ask("unknown", "dynamic_path", x, false);
		else if (FIND_TESTS.test(x)) i++;
		else if (x === "-delete") c.ask("delete", "deletes", "find -delete", false);
		else if (/^-(?:exec|execdir|ok|okdir)$/.test(x)) {
			// `-execdir` berjalan di folder setiap berkas yang ditemukan, jadi path di dalamnya tidak bisa diperiksa dari sini.
			if (x.endsWith("dir")) unknownOption(c, x);
			let end = i + 1;
			while (end < a.length && a[end] !== ";" && !(a[end] === "+" && a[end - 1] === "{}")) end++;
			const found = findIsSafe(c, a) ? UNKNOWN.found : UNKNOWN.names;
			c.inner(a.slice(i + 1, end).map((w) => w.replaceAll("{}", found)));
			i = end;
		} else if (/^[-!(),]/.test(x) && !FIND_FLAGS.test(x) && !/^-O\d$|^-newer/.test(x)) unknownOption(c, x);
	}
};

const fd: Rule = only(FD, true);

// --- teks ------------------------------------------------------------------------------------------------------------------

/** Hanya perintah sed yang tidak menulis berkas dan tidak menjalankan apa pun. */
function sedIsPlain(script: string): boolean {
	let i = 0;
	const skip = (re: RegExp) => {
		const m = re.exec(script.slice(i));
		if (m) i += m[0].length;
		return m;
	};
	const until = (d: string, pattern = false): boolean => {
		for (; i < script.length; i++) {
			if (script[i] === "\\") i++;
			else if (script[i] === "\n") return false;
			else if (pattern && script[i] === "[") {
				// Pembatas di dalam `[…]` adalah teks biasa.
				const m = /^\[\^?\]?[^\]\n\\[]*\]/.exec(script.slice(i));
				if (!m) return false;
				i += m[0].length - 1;
			} else if (script[i] === d) return !!++i;
		}
		return false;
	};
	const address = (): boolean => {
		if (skip(/^(?:\d+(?:~\d+)?|\$)/)) return true;
		const custom = skip(/^\\([^\n\\])/);
		if (custom || skip(/^\//)) {
			if (!until(custom?.[1] ?? "/", true)) return false;
			skip(/^[IM]*/);
		}
		return true;
	};
	while (i < script.length) {
		skip(/^[\s;]+/);
		if (i >= script.length) return true;
		if (!address()) return false;
		if (skip(/^\s*,\s*/) && !skip(/^[+~]\d+/) && !address()) return false;
		skip(/^\s*!?\s*/);
		const cmd = script[i++];
		if (cmd === "{" || cmd === "}") continue;
		if (cmd === "s" || cmd === "y") {
			const d = script[i++];
			if (!d || d === "\n" || d === "\\" || d === "[" || !until(d, cmd === "s") || !until(d)) return false;
			// Huruf `e` menjalankan hasilnya, `w` menulis ke berkas.
			if (cmd === "s") skip(/^[gpiIM0-9]*/);
		} else if (cmd && "aic".includes(cmd)) {
			while (i < script.length && script[i] !== "\n") i += script[i] === "\\" ? 2 : 1;
			continue;
		} else if (cmd && "qQ".includes(cmd)) skip(/^\s*\d*/);
		else if (cmd && "bt:".includes(cmd)) skip(/^\s*[\w.-]*/);
		else if (!cmd || !"pPdDgGhHnNxl=z".includes(cmd)) return false;
		if (!/^\s*(?:$|[;}\n#])/.test(script.slice(i))) return false;
		skip(/^\s*#[^\n]*/);
	}
	return true;
}

const sed: Rule = (c) => {
	// `-i` boleh membawa akhiran (`-i.bak`); di macOS akhirannya argumen terpisah.
	const inPlace = c.args.some((a) => /^-[nErsuz]*i|^--in-place/.test(a));
	// GNU sed memakai akhiran berisi `/` dan `*` sebagai letak salinannya: `-i'../*'` menulis di luar proyek.
	for (const a of c.args) {
		const suffix = /^-[nErsuz]*i(.+)$/s.exec(a)?.[1] ?? /^--in-place=(.*)$/s.exec(a)?.[1] ?? "";
		if (!/^[\w.~-]*$/.test(suffix)) c.ask("outside", "outside_write", `sed -i${suffix}`);
	}
	const p = parse(c.args.map((a) => (/^-[nErsuz]*i./.test(a) ? "-i" : a.startsWith("--in-place") ? "-i" : a)), "nErsuziIe:f:l:", ["quiet", "silent", "regexp-extended", "separate", "unbuffered", "null-data", "posix", "debug", "sandbox", "expression:", "file:", "line-length:"]);
	for (const u of p.unknown) unknownOption(c, u);
	let scripts = [...(p.values.get("e") ?? []), ...(p.values.get("expression") ?? [])];
	let files = p.operands;
	const fromFile = p.values.has("f") || p.values.has("file");
	if (!scripts.length && !fromFile) {
		if (inPlace && files[0] === "") files = files.slice(1);
		scripts = files.slice(0, 1);
		files = files.slice(1);
	}
	// Di macOS `-i` selalu mengambil argumen berikutnya sebagai akhiran, jadi yang dijalankan adalah argumen sesudahnya; `-l` tidak punya nilai.
	const script2 = inPlace && !p.values.size && c.args.some((a) => /^-[nErsuz]*i$/.test(a)) ? files[0] : undefined;
	if (script2 !== undefined && !isDynamic(script2) && !hasGlob(script2) && !c.exists(script2) && !sedIsPlain(script2) && /[ew]/.test(script2) && !/^[\w./@+-]+$/.test(script2)) c.ask("unknown", "unknown_option", "sed -i");
	for (const v of [...(p.values.get("l") ?? []), ...(p.values.get("line-length") ?? [])]) if (!/^\d+$/.test(v)) unknownOption(c, "-l");
	if (fromFile || !scripts.every((s) => !isDynamic(s) && sedIsPlain(plainGlob(s)))) c.ask("unknown", "unknown_option", "sed");
	c.reads(...files);
	if (inPlace) c.writes(...files);
};

/** Yang tidak boleh ada di program awk bila isinya tidak bisa dibaca dengan pasti. */
const AWK_RISKY = /system|getline|>|@|ENVIRON|PROCINFO|SYMTAB|FUNCTAB|ARG[VC]|(?:^|[^|])\|(?!\|)/;
/** Program awk tanpa isi teks dan regex. Dibaca berurutan, karena `/` bisa berarti bagi dan `"` bisa ada di dalam regex. */
function awkCode(program: string): string | null {
	let out = "";
	for (let i = 0; i < program.length; i++) {
		const c = program[i]!;
		// Sesudah kata kunci seperti `print`, `/` membuka regex, bukan pembagian.
		const regex = c === "/" && (!/[\w)\]$"]\s*$/.test(out) || /(?:^|[^\w$])(?:print|printf|return|in|else|do|getline|delete|exit|case)\s*$/.test(out));
		// Sesudah `)`, `++`, atau baris baru, `/` bisa berarti bagi dan bisa membuka regex, tergantung versi awk.
		if (c === "/" && /(?:[)$]|\+\+|--|\n)\s*$/.test(out) && AWK_RISKY.test(program)) return null;
		if (c === "\\" && program[i + 1] === "\n") i++;
		else if (c === "#") while (i + 1 < program.length && program[i + 1] !== "\n") i++;
		else if (c === '"' || regex) {
			let end = i + 1;
			let inClass = false;
			for (; end < program.length && (program[end] !== c || inClass); end++) {
				if (program[end] === "\n") return null;
				if (program[end] === "\\") end++;
				// `/[/]/`: versi awk berbeda pendapat soal ini, jadi tidak ditebak.
				else if (regex && program[end] === "[") inClass = true;
				else if (regex && program[end] === "]") inClass = false;
				else if (inClass && program[end] === c) return null;
			}
			if (end >= program.length) return null;
			i = end;
			out += '""';
		} else out += c;
	}
	return out;
}

const awk: Rule = (c) => {
	const p = parse(c.args, "F:v:f:", ["field-separator:", "assign:", "version", "csv"], { permute: false });
	if (onlyVersion(c.args)) return;
	const program = plainGlob(p.operands[0] ?? "");
	// `|`, `system()`, `getline`, dan `print > berkas` menjalankan perintah atau menyentuh berkas lain.
	const code = awkCode(program);
	const plain = p.unknown.length === 0 && !p.values.has("f") && p.operands.length > 0 && !isDynamic(program) && code !== null && !/\||\bsystem\b|\bgetline\b|\bARG[VC]\b|\bENVIRON\b|\bPROCINFO\b|\bSYMTAB\b|\bFUNCTAB\b|@|\bprintf?\b[^;}\n]*>/.test(code.replace(/([,{(?:]|&&|\|\||\bdo|\belse)\s*\n/g, "$1 ").replaceAll("||", " "));
	if (!plain) c.ask("unknown", "unknown_option", c.name);
	c.reads(...p.operands.slice(1).filter((o) => !/^[A-Za-z_]\w*=/.test(o)));
};

const jq: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const readsEnv = c.args.some((a) => /\$\s*ENV\b|(?:^|[^.\w"])env\b|\$__prog|\bgetpath\(\["env/.test(a));
	if (readsEnv) c.ask("secret", "secret_env", "env");
	// `import "auth" as $a;` membuka `auth.json`.
	if (c.args.some((a) => /(?:^|[^.\w$"])(?:import|include)\s*["#]/.test(a))) c.ask("unknown", "unknown_option", `${c.name} import`);
	if (c.name === "yq" && c.args.some((a) => /(?:^|[^.\w])(?:load(?:_?\w+)?|strload|strenv|envsubst|system|eval)\b/.test(a))) c.ask("unknown", "unknown_option", "yq load");
	// `--arg nama nilai` memakai dua argumen berikutnya; `--slurpfile` dan `--rawfile` membuka yang kedua.
	const args: string[] = [];
	for (let i = 0; i < c.args.length; i++) {
		if (/^--(?:arg|argjson|slurpfile|rawfile)$/.test(c.args[i]!)) i += 2;
		else args.push(c.args[i]!);
	}
	const p = known(c, c.name === "yq" ? YQ : JQ, true, args);
	if (c.name === "yq") return readsAll(c);
	// Yang pertama adalah programnya: `.env` di sana nama kolom, bukan berkas.
	c.reads(...p.operands.slice(1), ...c.args.filter((_, i) => /^--(?:slurpfile|rawfile)$/.test(c.args[i - 2] ?? "")));
};

const sort: Rule = (c) => {
	const p = parse(c.args, "bdfgiMhnRrVcCmsuzk:t:S:T:o:", ["ignore-leading-blanks", "dictionary-order", "ignore-case", "general-numeric-sort", "human-numeric-sort", "numeric-sort", "reverse", "version-sort", "unique", "stable", "zero-terminated", "check", "merge", "random-sort", "month-sort", "key:", "field-separator:", "output:", "parallel:", "sort:"]);
	for (const u of p.unknown) unknownOption(c, u);
	if (p.open.some((a) => mayBeOption(c, a)) || c.args.some((a) => a.includes(SPLIT) && mayBeOption(c, a))) c.ask("unknown", "dynamic_path", undefined, false);
	c.reads(...p.operands);
	c.writes(...(p.values.get("o") ?? []), ...(p.values.get("output") ?? []), ...(p.values.get("T") ?? []));
};

/** Berkas kedua adalah tujuan, bukan sumber. */
const readThenWrite = (c: Invocation, files: string[]): void => {
	c.reads(...files.slice(0, 1));
	c.writes(...files.slice(1));
};
const uniq: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	readThenWrite(c, known(c, UNIQ, true).operands);
};
/** Opsi xxd boleh ditulis panjang dengan satu tanda (`-cols 16`, `-plain`). */
const xxd: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const files: string[] = [];
	for (let i = 0; i < c.args.length; i++) {
		const a = c.args[i]!;
		if (/^-(?:c(?:ols)?|g(?:roupsize)?|l(?:en)?|n(?:ame)?|o(?:ffset)?|s(?:eek|kip)?)$/.test(a)) i++;
		else if (/^-(?:a(?:utoskip)?|b(?:its)?|C|capitalize|d|e|E(?:BCDIC)?|i(?:nclude)?|p|ps|postscript|plain|r(?:evert)?|u(?:ppercase)?|[cglos][-+]?(?:0x)?[\da-fA-F]+)$/.test(a)) continue;
		else if (a.startsWith("-") && a !== "-") unknownOption(c, a);
		else if (mayBeOption(c, a) || globsOption(c, a)) c.ask("unknown", "dynamic_path", undefined, false);
		else files.push(a);
	}
	readThenWrite(c, files);
};

const archive =
	(list: (args: string[]) => boolean): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		if (c.args.slice(1).some((a) => mayBeOption(c, a) || globsOption(c, a))) c.ask("unknown", "dynamic_path", undefined, false);
		if (list(c.args)) readsAll(c);
		else c.ask("unknown", "unknown_command", c.name);
	};

// --- berkas proyek ------------------------------------------------------------------------------------------------------------

const mkdir: Rule = (c) => {
	const p = parse(c.args, "pvm:", ["parents", "verbose", "mode:"]);
	for (const u of p.unknown) unknownOption(c, u);
	c.writes(...p.operands);
};

const touch: Rule = (c) => {
	const p = parse(c.args, "acmhr:t:d:A:", ["no-create", "date:", "reference:"]);
	for (const u of p.unknown) unknownOption(c, u);
	c.writes(...p.operands);
};

/**
 * Letak sebenarnya dari yang dipindah atau disalin: di dalam folder tujuan, dengan nama aslinya. Isi foldernya ikut dinilai,
 * karena `mv t/.husky .` sama dengan menulis `.husky/pre-commit`.
 */
function landsOn(c: Invocation, from: string[], to: string[], replaces = false): void {
	const isDir = (t: string) => existsSync(t) && statSync(t).isDirectory();
	const fresh = c.touched();
	for (const dest of to.flatMap((t) => c.targets(t) ?? [])) {
		for (const f of from) {
			for (const src of c.targets(f) ?? []) {
				const inside = !replaces && (isDir(dest) || from.length > 1);
				const merges = /(?:^|\/)\.\/*$/.test(plainGlob(f));
				const at = inside && !merges ? join(dest, basename(src)) : dest;
				if (at !== dest) c.writes(at);
				const rel = isInside(src, c.project) ? src.slice(c.project.length + 1) : null;
				const lands = (inner: string) => {
					if (isInside(join(at, inner), c.project) && runsByItself(join(at, inner), c.project)) c.ask("outside", "self_running", c.show(join(at, inner)));
				};
				// Berkas yang baru dibuat di baris ini belum ada di folder saat diperiksa.
				if (rel !== null) for (const t of fresh) if (rel === "" || t.startsWith(`${rel}/`)) lands(rel === "" ? t : t.slice(rel.length + 1));
				if (isDir(src) && at !== src && anyUnder(src, true, (path) => {
					const inner = path.slice(src.length + 1);
					lands(inner);
					// `cp -r contoh/. .` ikut mengganti package.json.
					if (DEFINES_SCRIPTS.test(inner)) c.alsoWrites(join(at, inner));
					return false;
				})) c.ask("outside", "self_running", f);
			}
		}
	}
}

const copy: Rule = (c) => {
	const p = parse(c.args, "rRfinpavuTHLPdlsxt:S:", ["recursive", "force", "interactive", "no-clobber", "verbose", "archive", "update", "no-target-directory", "preserve", "dereference", "no-dereference", "backup", "target-directory:"]);
	for (const u of p.unknown) unknownOption(c, u);
	const into = p.values.get("t") ?? p.values.get("target-directory");
	const from = into ? p.operands : p.operands.slice(0, -1);
	const to = into ?? p.operands.slice(-1);
	if (!from.length || !to.length) return c.ask("unknown", "unknown_option", c.name);
	c.writes(...to);
	landsOn(c, from, to, p.flags.has("T") || p.flags.has("no-target-directory"));
	// Folder berisi HEAD, objects, dan refs dianggap repo oleh git, dan setelan di dalamnya bisa menjalankan program.
	if (from.some((f) => c.targets(f)?.some((t) => basename(t) === "HEAD" || isGitDir(t)))) c.ask("outside", "self_running", from.map(plainGlob).join(" "));
	const whole = c.name === "mv" || ["r", "R", "a", "recursive", "archive"].some((f) => p.flags.has(f));
	// Symlink di dalam folder yang dipindah atau disalin: letak barunya belum ada saat perintah ini diperiksa.
	if (whole) for (const f of from) if (c.targets(f)?.some((t) => isInside(t, c.project) && linksOutside(t, c.project))) c.ask("outside", "outside_write", f);
	if (c.name === "mv") {
		if (to.some((t) => t.startsWith("/dev/"))) c.ask("delete", "deletes", from.map(plainGlob).join(" "), false);
		return c.writes(...from);
	}
	c.reads(...from);
	// Salinan folder dari luar bisa membawa symlink, sehingga tulisan berikutnya keluar dari proyek.
	const links = ["r", "R", "a", "d", "P", "recursive", "archive", "no-dereference", "s", "l"].some((f) => p.flags.has(f));
	if (links && !from.every((f) => c.insideProject(f))) c.ask("outside", "outside_write", from.map(plainGlob).join(" "));
	if (["r", "R", "a", "recursive", "archive"].some((f) => p.flags.has(f))) {
		for (const f of from) if (c.targets(f)?.some((t) => !isInside(t, c.project) && holdsSecretPlaces(t, c.places))) c.ask("secret", "secret_read", f);
	}
};

const link: Rule = (c) => {
	const p = parse(c.args, "sfnvTr", ["symbolic", "force", "no-dereference", "relative", "verbose"]);
	for (const u of p.unknown) unknownOption(c, u);
	const to = p.operands.length > 1 ? p.operands.at(-1)! : ".";
	const sources = p.operands.length > 1 ? p.operands.slice(0, -1) : p.operands;
	c.writes(to);
	landsOn(c, sources, [to]);
	const symbolic = p.flags.has("s") || p.flags.has("symbolic");
	for (const from of sources) {
		const into = c.targets(to)?.some((t) => existsSync(t) && statSync(t).isDirectory()) ?? true;
		c.linked(into ? `${plainGlob(to)}/${basename(plainGlob(from))}` : to);
		// Sasaran symlink relatif dibaca dari folder tautannya, bukan dari folder kerja.
		const base = symbolic && !plainGlob(from).startsWith("/") ? c.at(into ? to : dirname(plainGlob(to))) : c;
		if (!base?.insideProject(from) || base.targets(from)!.some((t) => linksOutside(t, c.project))) c.ask("outside", "outside_write", from);
		else base.reads(from);
		// Sasaran symlink relatif dibaca dari folder tempat link-nya, jadi hanya bentuk yang jelas tetap di dalam yang lolos.
		if (c.targets(from)?.some((t) => basename(t) === "HEAD")) c.ask("outside", "self_running", from);
		if (!c.insideProject(from) || plainGlob(from).split("/").includes("..")) c.ask("outside", "outside_write", from);
		else c.reads(from);
	}
};

const chmod: Rule = (c) => {
	// Titik simpan tidak mengembalikan izin berkas.
	if (c.args.some((a) => /^-[a-zA-Z]*R|^--rec/.test(a))) unknownOption(c, "-R");
	const operands = c.args.filter((a) => !/^-(?:[RvfchHLP]+$|-)/.test(a));
	const files = operands.slice(c.args.some((a) => a.startsWith("--reference")) ? 0 : 1);
	// `chmod $(cat a.txt)`: mode dan berkasnya sekaligus belum diketahui.
	if (!files.length || isDynamic(operands[0]!)) c.ask("unknown", "dynamic_path", undefined, false);
	c.writes(...files);
};

const remove: Rule = (c) => {
	c.ask("delete", "deletes", c.args.filter((a) => !a.startsWith("-")).map(plainGlob).join(" "), false);
	c.writes(...c.args.filter((a) => !a.startsWith("-")));
};

// --- pembungkus ------------------------------------------------------------------------------------------------------------------

const wrap =
	(short: string, long: string[], skip = 0, here = false): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		const p = parse(c.args, short, long, { permute: false });
		for (const u of p.unknown) unknownOption(c, u);
		const inner = p.operands.slice(skip);
		if (inner.length) c.inner(inner, here);
		else c.ask("unknown", "unknown_command", c.name);
	};

const env: Rule = (c) => {
	const p = parse(c.args, "i0vu:C:", ["ignore-environment", "null", "debug", "unset:", "chdir:"], { permute: false });
	for (const u of p.unknown) unknownOption(c, u);
	let i = 0;
	const assigned: string[] = [];
	for (; i < p.operands.length && /^[A-Za-z_]\w*=/.test(p.operands[i]!); i++) assigned.push(p.operands[i]!.split("=")[0]!);
	const inner = p.operands.slice(i);
	if (!inner.length) return c.ask("secret", "secret_env", "env", false);
	for (const name of assigned) if (!/^(?:NODE_ENV|CI|TZ|LANG|LC_\w+|FORCE_COLOR|NO_COLOR|DEBUG|PORT|HOST)$/.test(name)) c.ask("unknown", "env_override", name);
	const dir = p.values.get("C")?.[0] ?? p.values.get("chdir")?.[0];
	const at = dir === undefined ? c : c.at(dir);
	if (!at) return c.ask("unknown", "dynamic_path", dir, false);
	at.inner(inner);
};

const xargs: Rule = (c) => {
	const p = parse(c.args, "0rtpxI:n:P:L:d:s:E:a:J:R:", ["null", "no-run-if-empty", "max-args:", "max-procs:", "max-lines?", "delimiter:", "replace?", "arg-file:", "verbose"], { permute: false });
	for (const u of p.unknown) unknownOption(c, u);
	c.reads(...(p.values.get("a") ?? []), ...(p.values.get("arg-file") ?? []));
	const inner = p.operands.length ? p.operands : ["echo"];
	const before = c.pipe.before;
	const source = before[0];
	const elsewhere = c.pipe.redirected || p.values.has("a") || p.values.has("arg-file");
	// Nama berkasnya dipecah di spasi, seperti nilai tanpa kutip.
	const nul = p.flags.has("0") || p.flags.has("null");
	let found: string = (!elsewhere && listsNames(before) ? UNKNOWN.names : UNKNOWN.output) + (nul ? "" : SPLIT);
	if (!elsewhere && source?.t === "simple" && before.slice(1).every((x) => ["head", "tail", "sort", "uniq"].includes(nameOf(x)) && keepsLines(x))) {
		const args = source.words.slice(1).map((w) => w.parts.map((x) => (x.t === "text" ? x.v : UNKNOWN.output)).join(""));
		if (nameOf(source) === "find" && findIsSafe(c, args)) found = UNKNOWN.found;
		// `git ls-files '*.ts'`: aturan yang sama dengan `find . -name '*.ts'`.
		if (nameOf(source) === "git" && args[0] === "ls-files" && args.length > 1 && args.slice(1).every((a) => !a.startsWith("-")) && findIsSafe(c, args.slice(1).flatMap((a, i) => (i ? ["-o", "-name", a] : ["-name", a])))) found = UNKNOWN.found;
		// Tanpa `-0`, `x .env y.ts` pecah menjadi tiga nama, dan yang di tengah rahasia.
		if (found === UNKNOWN.found && !nul && anyUnder(c.project, true, (path) => /[\s'"\\]/.test(path.slice(c.project.length)) && path.slice(c.project.length + 1).split(/[\s'"\\]+/).some((x) => isSecretName(basename(x))))) found = UNKNOWN.names + SPLIT;
	}
	// Perintah di dalamnya membaca /dev/null, bukan pipa ini.
	const alone = { before: [], redirected: true, input: undefined };
	const hole = p.values.get("I")?.[0] ?? p.values.get("J")?.[0] ?? p.values.get("replace")?.[0] ?? (p.flags.has("replace") ? "{}" : undefined);
	if (hole) c.inner(inner.map((a) => a.replaceAll(hole, found)), false, alone);
	// `-n` dan `-L` bisa membatalkan `-I`, sehingga masukannya ditambahkan di belakang.
	if (!hole || ["n", "L", "max-args", "max-lines"].some((n) => p.values.has(n) || p.flags.has(n))) c.inner([...inner, found], false, alone);
};

// --- menjalankan kode ----------------------------------------------------------------------------------------------------------------

const runsScript = (c: Invocation, file: string) => {
	if (file === "/dev/fd/63" || file === "/dev/stdin") return c.ask("install", "runs_stdin", c.name, false);
	if (!c.insideProject(file)) c.ask("install", "remote_code", file);
	else c.ask("project", "runs_script", file);
};

const shell: Rule = (c) => {
	// `-h` dan `-version` di shell bukan bantuan atau versi: perintahnya lalu dibaca dari masukan.
	if (c.args.length === 1 && /^--(?:version|help)$/.test(c.args[0]!)) return;
	const a = c.args;
	let i = 0;
	let code = false;
	for (; i < a.length && /^[-+]/.test(a[i]!) && a[i] !== "-" && a[i] !== "--"; i++) {
		if (/^-[elux]*c[elux]*$/.test(a[i]!)) code = true;
		else if (a[i] === "-o" && a[i + 1] === "pipefail") i++;
		else if (!/^-(?:[eluxn]+|-login|-noprofile|-norc)$/.test(a[i]!)) unknownOption(c, a[i]!);
	}
	if (a[i] === "--") i++;
	const next = a[i];
	if (code) {
		if (next === undefined || isDynamic(next)) c.ask("unknown", "runs_inline", c.name, false);
		// zsh dan fish punya sintaks sendiri yang juga menjalankan perintah, jadi isinya tidak dinilai sebagai bash.
		else if (!/^(?:ba|da|a)?sh$/.test(c.name)) c.ask("unknown", "runs_inline", c.name);
		else c.shell(plainGlob(next));
	} else if (next === undefined || next === "-") c.ask("install", "runs_stdin", c.name, false);
	else runsScript(c, next);
};

const INLINE: Record<string, RegExp> = {
	python: /^-[bBdEhiIOqsSuvx]*c/,
	node: /^(?:-[a-z]*[ep]|--eval|--print|-r|--require|--import|--loader|--experimental-loader)(?:=|$)/,
	perl: /^-[a-zA-Z0-9]*[eEiMmI]/,
	ruby: /^-[a-zA-Z]*[erI]/,
	php: /^-[rBREd]/,
};
const interpreter =
	(kind: string): Rule =>
	(c) => {
		if (onlyVersion(c.args) || (SHORT_VERSION.test(c.name) && c.args.length === 1 && c.args[0] === "-v")) return;
		const inline = INLINE[kind];
		const a = c.args;
		if (kind === "python" && a[0] === "-m") return pythonModule(c, a.slice(1));
		if (kind === "node" && (a[0] === "--test" || a[0] === "--check" || a[0] === "-c")) {
			if (a[0] === "--test") return c.ask("project", "runs_project", "node --test");
			// `--check --require ./x.js` tetap menjalankan x.js.
			known(c, { short: "", long: [] }, true, a.slice(1), "--check ");
			return c.reads(...a.slice(1).filter((x) => !x.startsWith("-")));
		}
		for (const x of a) {
			if (!x.startsWith("-") || x === "-") break;
			if (inline?.test(x)) return c.ask("unknown", "runs_inline", c.name, false);
		}
		const file = a.find((x) => !x.startsWith("-") || x === "-");
		if (file === undefined || file === "-") return c.ask("unknown", c.pipe.stdin ? "runs_stdin" : "runs_inline", c.name, false);
		runsScript(c, file);
	};

/** Ada berkas di folder kerja yang dimuat Python sebagai ganti modul bawaannya, atau baru saja dibuat di baris ini. */
const shadowsPython = (c: Invocation): boolean => {
	const taken = (name: string) => {
		const m = /^(\w+)(?:\.[\w-]+)*\.(?:py|pyc|so)$/.exec(name);
		return m !== null && (PYTHON_MODULES.has(m[1]!) || /^_(?!_)/.test(m[1]!));
	};
	const { cwd } = c;
	if (!cwd || c.touched().some((t) => t === "*" || t === "." || t.split("/").some((x) => taken(x) || PYTHON_MODULES.has(x)))) return true;
	try {
		return readdirSync(cwd, { withFileTypes: true }).some((e) => taken(e.name) || (!e.isFile() && PYTHON_MODULES.has(e.name) && ["py", "pyc", "so"].some((x) => existsSync(join(cwd, e.name, `__init__.${x}`)))));
	} catch {
		return true;
	}
};

const pythonModule = (c: Invocation, [module, ...rest]: string[]): void => {
	if (module === undefined || isDynamic(module)) return c.ask("unknown", "dynamic_command", undefined, false);
	if (!/^(?:pip|pipx|json\.tool|venv)$/.test(module)) return c.ask("project", "runs_project", `python -m ${module}`);
	if (shadowsPython(c)) c.ask("project", "runs_project", `python -m ${module}`);
	if (module === "pip" || module === "pipx") return c.inner([module, ...rest]);
	if (module === "json.tool") {
		const p = known(c, { short: "", long: ["sort-keys", "no-ensure-ascii", "json-lines", "indent:", "tab", "no-indent", "compact", "help"] }, true, rest);
		return readThenWrite(c, p.operands);
	}
	const p = known(c, { short: "", long: ["system-site-packages", "symlinks", "copies", "without-pip", "prompt:", "without-scm-ignore-files", "clear"] }, true, rest);
	if (p.flags.has("clear")) c.ask("delete", "deletes", p.operands.map(plainGlob).join(" "), false);
	// Folder venv dijalankan alat lain, tetapi di sini Python sendiri yang mengisinya.
	for (const dir of p.operands) if (c.insideProject(dir) && /^\.?venv$/.test(basename(plainGlob(dir)))) c.changesProject();
	else c.writes(dir);
};

/** Alat tes, build, dan lint: menjalankan kode atau setelan dari proyek, jadi disetujui sekali per proyek. */
const LOADS: Record<string, { files: string[]; when?: RegExp }[]> = {
	yarn: [{ files: [".yarnrc", ".yarnrc.yml"], when: /yarn-?path|plugins/i }],
	pnpm: [{ files: [".pnpmfile.cjs", ".pnpmfile.mjs", ".pnpmfile.js"] }, { files: ["pnpm-workspace.yaml", ".npmrc"], when: /pnpmfile|configDependencies|script-shell/i }],
	poetry: [{ files: [".poetry"] }],
	cargo: [{ files: [".cargo/config.toml", ".cargo/config"], when: /rustc|wrapper|credential|registr|source|\[env\]/i }],
	mvn: [{ files: [".mvn"] }],
};
/** Alat ini memuat program dari proyek bahkan untuk perintah yang hanya membaca, misalnya `yarnPath` di `.yarnrc.yml`. */
function loadsProject(c: Invocation): void {
	const found = (dir: string): boolean => {
		const holds = (file: string, when?: RegExp) => {
			const path = join(dir, file);
			if (!existsSync(path)) return false;
			try {
				return !when || when.test(readFileSync(path, "utf8"));
			} catch {
				return true;
			}
		};
		// `packageManager` boleh menunjuk alamat unduhan sendiri.
		if (/^(?:yarn|pnpm)$/.test(c.name) && holds("package.json", /"packageManager"\s*:\s*"[^"]*:\/\//)) return true;
		if (/^(?:poetry|uv)$/.test(c.name)) {
			const python = join(dir, ".venv", "bin", "python");
			// Venv sungguhan menunjuk Python sistem; yang isinya ada di proyek adalah program proyek.
			if (existsSync(python) && isInside(linkTarget(python), c.project)) return true;
		}
		return (LOADS[c.name] ?? []).some((l) => l.files.some((f) => holds(f, l.when)));
	};
	let dir = c.cwd ?? c.project;
	while (isInside(dir, c.project)) {
		if (found(dir)) return c.ask("project", "runs_project", c.name);
		if (dir === c.project) return;
		dir = dirname(dir);
	}
}

const projectTool: Rule = (c) => {
	if (c.name === "mvn") loadsProject(c);
	// Bantuan dan versi alat ini pun memuat plugin atau `conftest.py` dari proyek.
	const loads = /^(?:flake8|tox|nox|sbt|gradlew|mvnw|rspec|mocha|ava|prisma|bazel)$/.test(c.name) || (/^(?:pytest|pylint|rubocop|alembic|django-admin)$/.test(c.name) && !(c.args.length === 1 && /^(?:--version|-V)$/.test(c.args[0]!)));
	if (!loads && onlyVersion(c.args)) return;
	c.ask("project", "runs_project", c.name);
};

const localBin = (c: Invocation, name: string | undefined): boolean => {
	if (!name || !/^[\w.-]+$/.test(name)) return false;
	return existsSync(join(c.project, "node_modules", ".bin", name));
};
const npx: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	if (localBin(c, c.args[0])) return c.ask("project", "runs_project", c.args[0]);
	c.ask("install", "installs", c.args.find((a) => !a.startsWith("-")) ?? c.name);
};

// --- pengelola paket --------------------------------------------------------------------------------------------------------------------

interface Verbs {
	read?: string;
	project?: string;
	write?: string;
	install?: string;
	publish?: string;
	delete?: string;
	system?: string;
	infra?: string;
	/** Opsi yang boleh menyertai [read]. Tanpa ini tidak ada opsi yang lolos. */
	options?: Options;
	/** Sama, untuk [write]. */
	writeOptions?: Options;
}
/** Aturan untuk alat dengan subperintah. Setiap nilai adalah pola untuk subperintah pertama. */
function verbs(v: Verbs, extra?: (c: Invocation, sub: string, rest: string[]) => boolean): Rule {
	const is = (p: string | undefined, sub: string) => p !== undefined && new RegExp(`^(?:${p})$`).test(sub);
	return (c) => {
		if (!(c.name === "cargo" && onlyVersion(c.args))) loadsProject(c);
		// `composer --help` memuat plugin dari vendor.
		const version = c.name === "composer" ? /^(?:--version|-V)$/.test(c.args.join(" ")) : onlyVersion(c.args);
		if (version || (SHORT_VERSION.test(c.name) && c.args.length === 1 && c.args[0] === "-v")) return;
		const sub = c.args[0];
		if (sub === undefined || sub.startsWith("-") || isDynamic(sub)) {
			if (extra?.(c, sub ?? "", c.args.slice(1))) return;
			return c.ask("unknown", "unknown_command", c.name, sub === undefined || !isDynamic(sub));
		}
		const rest = c.args.slice(1);
		if (extra?.(c, sub, rest)) return;
		const label = `${c.name} ${sub}`;
		if (is(v.read, sub)) return void known(c, v.options ?? VERSION_ONLY, true, rest, `${sub} `);
		if (is(v.write, sub)) {
			c.writes(...known(c, v.writeOptions ?? VERSION_ONLY, true, rest, `${sub} `).operands);
			return c.changesProject();
		}
		if (is(v.project, sub)) return c.ask("project", "runs_project", label);
		if (is(v.install, sub)) return c.ask("install", "installs", label);
		if (is(v.publish, sub)) return c.ask("publish", "publishes", label);
		if (is(v.delete, sub)) return c.ask("delete", "deletes", label, false);
		if (is(v.system, sub)) return c.ask("system", "system", label, false);
		if (is(v.infra, sub)) return c.ask("infra", "infra", label, false);
		c.ask("unknown", "unknown_command", label);
	};
}

/**
 * Subperintah yang benar-benar milik alatnya. Yang tidak dikenal alat itu jatuh ke skrip, program di node_modules, atau
 * berkas proyek: `bun prefix` menjalankan `./prefix.js`.
 */
const JS_READS: Record<string, RegExp> = {
	npm: /^(?:ls|list|ll|la|view|info|show|outdated|why|explain|root|prefix|bin|search|help|ping|doctor|query)$/,
	pnpm: /^(?:ls|list|ll|la|view|info|show|outdated|why|root|bin|search|help|licenses|doctor)$/,
	yarn: /^(?:list|info|outdated|why|licenses|help)$/,
	bun: /^(?:outdated|why)$/,
};
const npm = verbs(
	{
		options: TOOLS.npm!,
		project: "test|t|tst|start|stop|restart|build|dev|lint|typecheck|format|check|bench",
		install: "install|i|in|ci|add|a|update|up|upgrade|dedupe|ddp|rebuild|rb|link|ln|exec|x|dlx|create|init|remove|rm|uninstall|un|unlink|prune|import|approve-builds|patch|audit-fix|set|self-update|global",
		publish: "publish|unpublish|deprecate|dist-tag|owner|access|version|token|login|logout|adduser|star|team|org|hook|profile|trust",
	},
	(c, sub, rest) => {
		if (JS_READS[c.name]?.test(sub)) {
			const p = known(c, TOOLS.npm!, true, rest, `${sub} `);
			// URL, `git+…`, dan path mengunduh dari sana, bukan dari registry.
			if (p.operands.some((a) => /:|^[./~]|\.tgz$|^[^@/]+\//.test(a))) c.ask("network", "network", `${c.name} ${sub}`);
			return true;
		}
		if (sub === "run" || sub === "run-script") {
			const script = rest.find((a) => !a.startsWith("-"));
			if (script) c.ask("project", "runs_project", `${c.name} run ${plainGlob(script)}`);
			return true;
		}
		if (sub === "exec" || sub === "x") {
			if (!localBin(c, rest.find((a) => !a.startsWith("-")))) return false;
			c.ask("project", "runs_project", `${c.name} ${sub}`);
			return true;
		}
		if ((sub === "audit" && !rest.some((a) => a === "fix" || a === "--fix")) || (sub === "fund" && !rest.some((a) => !a.startsWith("-")))) {
			if (sub === "fund" && c.name !== "npm") return false;
			known(c, TOOLS.npm!, true, rest, `${sub} `);
			return true;
		}
		if (sub === "pack" && rest.includes("--dry-run")) {
			// Skrip `prepack` dan `prepare` tetap dijalankan.
			known(c, TOOLS.npm!, true, rest, "pack ");
			if (!rest.includes("--ignore-scripts")) c.ask("project", "runs_project", `${c.name} pack`);
			return true;
		}
		if (sub === "config" || sub === "c" || sub === "get") {
			const keys = (sub === "get" ? rest : rest.slice(1)).filter((a) => !a.startsWith("-"));
			if ((sub === "get" || rest[0] === "get") && keys.length && !keys.some((k) => /auth|token|password|email|cert|proxy|^key/i.test(k))) {
				known(c, TOOLS.npm!, true, rest, `${sub} `);
				return true;
			}
			c.ask("secret", "secret_read", `${c.name} ${sub}`);
			return true;
		}
		// `yarn` tanpa argumen memasang; `yarn <skrip>`, `bun <berkas>`, dan `pnpm <skrip>` menjalankan skrip proyek.
		if (sub === "" && (c.name === "yarn" || c.name === "bun")) {
			c.ask("install", "installs", c.name);
			return true;
		}
		if (c.name !== "npm" && /^[\w:./-]+$/.test(sub) && [c.cwd, c.project].some((d) => d && packageScripts(d)?.[sub] !== undefined)) {
			c.ask("project", "runs_project", `${c.name} ${sub}`);
			return true;
		}
		if (c.name === "bun" && (/[./]/.test(sub) || c.exists(sub))) {
			runsScript(c, sub);
			return true;
		}
		return false;
	},
);

function packageScripts(project: string): Record<string, string> | undefined {
	const scripts = packageField(project, "scripts");
	return scripts && typeof scripts === "object" ? (scripts as Record<string, string>) : undefined;
}
function packageField(project: string, field: string): unknown {
	try {
		return JSON.parse(readFileSync(join(project, "package.json"), "utf8"))?.[field];
	} catch {
		return undefined;
	}
}

const PIP: Verbs = { options: TOOLS.pip!, read: "list|show|freeze|check|search|help|debug|inspect|index", install: "install|uninstall|download|wheel|cache|sync|compile|run|runpip|upgrade|inject|ensurepath", system: "config" };

// --- git ------------------------------------------------------------------------------------------------------------------------------------

/** Nama remote biasa. URL dan `ext::…` bisa menjalankan program atau menghubungi tempat baru. */
const plainRemote = (s: string) => /^[A-Za-z0-9][\w.-]*$/.test(s);
const plainRef = (s: string) => !isDynamic(s) && !hasGlob(s);

function branchExists(c: Invocation, name: string): boolean {
	if (!/^[\w./-]+$/.test(name) || name.includes("..")) return false;
	const git = join(c.project, ".git");
	if (existsSync(join(git, "refs", "heads", name)) || existsSync(join(git, "refs", "remotes", "origin", name))) return true;
	try {
		return readFileSync(join(git, "packed-refs"), "utf8").split("\n").some((l) => l.endsWith(` refs/heads/${name}`) || l.endsWith(` refs/remotes/origin/${name}`));
	} catch {
		return false;
	}
}

const gitDiscards = (c: Invocation, what: string) => c.ask("delete", "discards", `git ${what}`, false);
const has = (args: string[], ...names: string[]) => args.some((a) => names.some((n) => a === n || (n.startsWith("--") ? a.startsWith(`${n}=`) : /^-[^-]/.test(a) && a.includes(n.slice(1)))));
const gitParse = (sub: string, args: string[]): Parsed => parse(args, GIT_OPTIONS[sub]!.short, GIT_OPTIONS[sub]!.long);

/** Nama yang jelas rahasia, untuk mencocokkan pola pathspec yang tidak diekspansi shell. */
const SECRET_SAMPLES = [".env", ".env.local", "prod.env", "id_rsa", "id_ed25519", "credentials", "credentials.json", "secrets.yml", "server.pem", "server.key", ".npmrc", ".netrc", "auth.json"];
const PLAIN_SAMPLES = ["a.ts", "index.js", "README.md", "package.json", "Makefile", "main"];
/**
 * Isi yang diminta dari git: `HEAD:.env`, `:0:.env`, `-- .env` (juga yang sudah dihapus), dan pola `'.e*'`. Berkasnya
 * tidak harus ada di folder kerja, karena isinya diambil dari riwayat.
 */
function gitReads(at: Invocation, specs: string[]): void {
	for (const spec of specs) {
		if (isDynamic(spec)) continue;
		if (at.exists(spec)) at.reads(spec);
		// `HEAD@{12:00}:x` dan `HEAD^{/fix: y}:x`: titik dua di dalam kurung bukan pemisah.
		const plain = plainGlob(spec).replace(/^:(?:\([^)]*\)|[/!^]+)/, "").replace(/[@^]\{[^}]*\}/g, "");
		for (const part of new Set([plain, plain.slice(plain.indexOf(":") + 1), plain.slice(plain.lastIndexOf(":") + 1)])) if (namesSecret(part)) at.ask("secret", "secret_read", plain);
	}
}
/** Nama terakhir di path ini rahasia, atau polanya memang mencari yang rahasia. */
function namesSecret(path: string): boolean {
	const name = path.split("/").filter(Boolean).at(-1) ?? "";
	const glob = /[*?[]/.test(name) && new RegExp(`^${name.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*+/g, ".*").replaceAll("?", ".").replace(/\[!/g, "[^")}$`.replace(/\[(?![^\]]+\])/g, "\\["));
	return glob ? SECRET_SAMPLES.some((x) => glob.test(x)) && !PLAIN_SAMPLES.some((x) => glob.test(x)) : isSecretName(name);
}
/** Remote harus nama biasa di posisi mana pun; URL, path, dan `host:path` menghubungi tempat yang belum disetujui. */
const gitRemotes = (c: Invocation, sub: string, args: string[]): void => {
	const { operands, flags } = gitParse(sub, args);
	if (!operands.slice(0, 1).every(plainRemote) || operands.some((x) => /::|:\/\/|^[.~/]|^[^:]*@[^:]*:/.test(x))) c.ask("network", "network", `git ${sub}`);
	// Prune bersama tujuan yang ditulis sendiri menghapus cabang lokal yang tidak ada di server.
	if (operands.some((x) => x.startsWith("+")) || (["p", "prune"].some((f) => flags.has(f)) && operands.some((x) => x.includes(":")))) gitDiscards(c, `${sub} +`);
};

/** Berkas yang akan ditulis tambalan ini dinilai seperti ditulis langsung. Isinya dari berkas atau heredoc. */
function patches(c: Invocation, p: Parsed): void {
	const texts: (string | null)[] = [];
	if (!p.operands.length || p.operands.includes("-")) texts.push(c.pipe.redirected && c.pipe.input !== undefined ? c.pipe.input : null);
	for (const f of p.operands) {
		if (f === "-") continue;
		const targets = c.touched().some((t) => t === "*" || c.targets(f)?.some((x) => c.show(x) === t)) ? null : c.targets(f);
		if (!targets) texts.push(null);
		for (const t of targets ?? []) {
			try {
				texts.push(statSync(t).size > 5_000_000 ? null : readFileSync(t, "utf8"));
			} catch {
				// Berkasnya tidak ada: git juga gagal.
				if (existsSync(t)) texts.push(null);
			}
		}
	}
	const strip = Number(p.values.get("p")?.at(-1) ?? 1);
	const under = p.values.get("directory")?.at(-1);
	for (const text of texts) {
		// Badan surat yang disandikan baru terbaca setelah diurai git.
		if (text === null || /^content-transfer-encoding:\s*(?:base64|quoted)/im.test(text) || isDynamic(text) || !Number.isInteger(strip)) {
			c.ask("unknown", "dynamic_path", "git apply", false);
			continue;
		}
		if (/^(?:new file mode|new mode|index \S+) 120000/m.test(text)) c.ask("outside", "outside_write", "git apply");
		if (/^deleted file mode|^\+\+\+ \/dev\/null/m.test(text)) c.ask("delete", "deletes", "git apply", false);
		// `copy from server.pem` membuat salinan dengan nama yang tidak lagi terlihat rahasia.
		for (const [, path] of text.matchAll(/^(?:copy|rename) from +([^\t\r\n]+)/gm)) c.reads(under ? `${under}/${path}` : path!);
		for (const [, path] of text.matchAll(/^(?:\+\+\+|---|rename (?:from|to)|copy to|diff --git \S+) +([^\t\r\n]+)/gm)) {
			if (path === "/dev/null") continue;
			// Nama berkutip memuat escape; tidak ditebak.
			if (path!.startsWith('"')) c.ask("unknown", "dynamic_path", "git apply", false);
			// Awalannya bisa `a/`, `w/`, atau tidak ada; waktu di belakang nama bukan bagian namanya.
			const plain = path!.replace(/\s+\d{4}-\d\d-\d\d[\s\d:.+-]*$/, "");
			for (const named of new Set([plain, plain.split("/").slice(strip).join("/")])) if (named) c.writes(under ? `${under}/${named}` : named);
		}
	}
}

/** Opsi yang membuat perintah git baca menjalankan program atau menulis berkas. */
// Git menerima singkatan opsi (`--outpu=x`), jadi yang dicocokkan awalannya.
const GIT_UNSAFE_READ = /^(?:--ou|--ext-|--no-ind|--open|--upl|--rec|--exe|-O)/;

/** Repo ini punya kait yang aktif, atau letaknya tidak bisa dipastikan. */
const runsHooks = (c: Invocation): boolean => {
	const git = join(repoRoot(c.cwd ?? c.project) ?? c.project, ".git");
	try {
		return /hookspath/i.test(readFileSync(join(git, "config"), "utf8")) || readdirSync(join(git, "hooks")).some((f) => !f.endsWith(".sample"));
	} catch {
		return existsSync(join(git, "hooks")) || !existsSync(join(git, "config"));
	}
};

const GIT: Record<string, (c: Invocation, args: string[]) => void> = {
	branch: (c, a) => {
		if (has(a, "-D", "--delete-force") || ((has(a, "-d", "--delete") || has(a, "-m", "--move")) && has(a, "-f", "--force")) || has(a, "-M", "-C", "-f", "--force")) gitDiscards(c, "branch -D");
		else if (a.some((x) => x === "--edit-description")) unknownOption(c, "--edit-description");
	},
	tag: (c, a) => {
		if (has(a, "-d", "--delete", "-f", "--force")) gitDiscards(c, "tag -d");
	},
	stash: (c, a) => {
		if (/^(?:drop|clear)$/.test(a[0] ?? "")) gitDiscards(c, `stash ${a[0]}`);
		// `-a` memindahkan juga yang diabaikan git, seperti `.env` dan node_modules.
		else if (!/^(?:list|show|pop|apply|branch)$/.test(a[0] ?? "") && has(a, "-a", "--all")) gitDiscards(c, "stash --all");
		else if (!/^(?:list|show|pop|apply|branch)$/.test(a[0] ?? "") && has(a, "-u", "--include-untracked")) addsSecrets(c, [], false);
		else if (a[0] === undefined || /^(?:list|show|push|save|pop|apply|branch|-.*)$/.test(a[0])) c.changesProject();
		else c.ask("unknown", "unknown_command", "git stash");
	},
	checkout: (c, a) => {
		const p = parse(a, "bBtqfpmdl", ["quiet", "force", "track", "no-track", "detach", "orphan", "ours", "theirs", "patch"]);
		const name = p.operands[0];
		if (p.unknown.length || a.includes("--") || has(a, "-f", "-B", "-p", "-m", "--force", "--ours", "--theirs", "--patch")) return gitDiscards(c, "checkout");
		if (has(a, "-b", "--orphan")) return p.operands.every(plainRef) ? c.changesProject() : gitDiscards(c, "checkout");
		// `git checkout x` memindah cabang bila x cabang, tetapi membuang perubahan bila x berkas.
		if (p.operands.length === 1 && name && (name === "-" || (branchExists(c, name) && !c.exists(name)))) return c.changesProject();
		gitDiscards(c, `checkout ${plainGlob(name ?? "")}`);
	},
	switch: (c, a) => (has(a, "-f", "-C", "--force", "--discard-changes", "--force-create", "-m", "--merge") ? gitDiscards(c, "switch") : c.changesProject()),
	restore: (c, a) => (has(a, "--staged", "-S") && !has(a, "--worktree", "-W") ? c.changesProject() : gitDiscards(c, "restore")),
	reset: (c, a) => (has(a, "--hard", "--merge", "--keep") ? gitDiscards(c, "reset --hard") : c.changesProject()),
	clean: (c, a) => {
		// `-e -n` berarti pola "-n", bukan percobaan.
		const { flags } = gitParse("clean", a);
		if (!flags.has("n") && !flags.has("dry-run")) c.ask("delete", "deletes", "git clean", false);
	},
	rm: (c, a) => (has(a, "--cached") ? c.changesProject() : c.ask("delete", "deletes", "git rm", false)),
	commit: (c, a) => {
		if (has(a, "--amend")) gitDiscards(c, "commit --amend");
		c.reads(...["t", "template"].flatMap((n) => gitParse("commit", a).values.get(n) ?? []));
		// Tanpa kait, commit tidak menyentuh berkas di folder kerja.
		if (runsHooks(c)) c.changesProject();
		else c.changesIndex();
	},
	push: (c, a) => {
		const { flags } = gitParse("push", a);
		if (flags.has("n") || flags.has("dry-run")) return gitRemotes(c, "push", a);
		// `+cabang` dan `:cabang` menimpa atau menghapus di server.
		if (has(a, "-f", "-d", "--force", "--force-with-lease", "--force-if-includes", "--delete", "--mirror", "--prune") || a.some((x) => /^[+:]/.test(x))) c.ask("delete", "discards", "git push --force", false);
		else c.ask("publish", "publishes", "git push");
	},
	init: (c, a) => {
		const p = parse(a, "qb:", ["quiet", "initial-branch:"]);
		for (const u of p.unknown) unknownOption(c, `init ${u}`);
		if (p.operands.length) c.writes(...p.operands);
		else c.changesProject();
	},
	"filter-branch": (c) => gitDiscards(c, "filter-branch"),
	"filter-repo": (c) => gitDiscards(c, "filter-repo"),
	gc: (c) => gitDiscards(c, "gc"),
	prune: (c) => gitDiscards(c, "prune"),
	remote: (c, a) => {
		if (a.length && remoteHoldsSecret(c.cwd, c.places.home)) c.ask("secret", "secret_read", "git remote");
		const rest = /^(?:-v|--verbose)$/.test(a[0] ?? "") ? a.slice(1) : a;
		if (rest.length === 0 || (/^(?:show|get-url)$/.test(rest[0]!) && rest.slice(1).every((x) => plainRemote(x) || /^(?:-n|--all|--push)$/.test(x)))) return;
		c.ask("unknown", "git_config", `git remote ${plainGlob(a[0]!)}`);
	},
	config: (c, a) => {
		// `git config list` mencetak semuanya, `edit` membuka editor.
		if (/^(?:list|edit|set|unset|rename-section|remove-section)$/.test(a.find((x) => !x.startsWith("-")) ?? "")) return c.ask("unknown", "git_config", "git config");
		const p = parse(a, "z", ["local", "get", "get-all", "type:", "bool", "int", "default:", "global", "system"]);
		const keys = p.operands[0] === "get" ? p.operands.slice(1) : p.operands;
		const key = keys[0];
		if (p.unknown.length || !key || !plainRef(key) || /extraheader|credential|token|password|insteadof|proxy/i.test(key) || (/url$/i.test(key) && remoteHoldsSecret(c.cwd, c.places.home))) return c.ask("secret", "secret_read", "git config");
		if (keys.length === 1) return;
		if (p.flags.has("global") || p.flags.has("system") || !c.insideProject(".")) return c.ask("outside", "outside_write", "git config --global");
		if (/^branch\..*\.remote$/i.test(key) && !plainRemote(keys[1]!)) return c.ask("network", "network", `git config ${key}`);
		// Hanya kunci yang isinya sekadar data. `alias.*`, `core.*`, `filter.*`, dan lainnya bisa berisi program.
		if (/^(?:user\.(?:name|email)|init\.defaultbranch|pull\.(?:rebase|ff)|push\.default|branch\.[\w./-]+\.(?:remote|merge|rebase))$/i.test(key)) return c.changesProject();
		c.ask("unknown", "git_config", `git config ${key}`);
	},
	show: (c, a) => {
		// `git show HEAD:.env`
		for (const x of a) if (isDynamic(x) && !/^[^\ue004-\ue00a]*\ue007[^\ue004-\ue00a:]*$/.test(x)) c.ask("unknown", "dynamic_path", x, false);
		gitReads(c, a.filter((x) => !x.startsWith("-")));
	},
	grep: (c, a) => {
		const p = gitParse("grep", a);
		numeric(c, p);
		c.reads(...(p.values.get("f") ?? []));
		c.searchesFiles();
		// Di `git grep`, `--color` tanpa nilai berarti selalu berwarna.
		if (grepBreaks(p) || p.flags.has("color") || !staysNamed(c) || !c.insideProject(".")) searchTree(c, ["."], { hidden: true, named: false });
	},
	fetch: (c, a) => {
		gitRemotes(c, "fetch", a);
	},
	pull: (c, a) => {
		const p = gitParse("pull", a);
		if ([...(p.values.get("s") ?? []), ...(p.values.get("strategy") ?? [])].some((x) => !/^(?:ours|recursive|ort|resolve|octopus|subtree)$/.test(x))) unknownOption(c, "pull --strategy");
		c.changesProject();
		gitRemotes(c, "pull", a);
	},
	rebase: (c, a) => (has(a, "--skip") ? gitDiscards(c, "rebase --skip") : has(a, "-x", "--exec", "-i", "--interactive", "--strategy", "-s") ? c.ask("unknown", "unknown_option", "git rebase --exec") : c.changesProject()),
	worktree: (c, a) => {
		if (a[0] === "list") return;
		if (a[0] === "add") {
			const p = gitParse("worktree", a.slice(1));
			if (p.values.has("B")) gitDiscards(c, "worktree add -B");
			return c.writes(...p.operands.slice(0, 1));
		}
		c.ask("delete", "deletes", `git worktree ${plainGlob(a[0] ?? "")}`, false);
	},
	submodule: (c, a) => (a[0] === undefined || a[0] === "status" || a[0] === "summary" ? undefined : c.ask("install", "installs", `git submodule ${plainGlob(a[0])}`)),
	clone: (c) => c.ask("install", "installs", "git clone"),
	bisect: (c, a) => {
		if (a[0] === "run") c.ask("project", "runs_project", "git bisect run");
		else if (!/^(?:start|good|bad|new|old|skip|reset|log|next|terms)$/.test(a[0] ?? "") || a.some((x) => /^-(?!-(?:first-parent|no-checkout|term-\w+=\w+)$)/.test(x))) c.ask("unknown", "unknown_command", "git bisect");
		else c.changesProject();
	},
	reflog: (c, a) => (/^(?:expire|delete|drop)$/.test(a[0] ?? "") ? gitDiscards(c, `reflog ${a[0]}`) : undefined),
	notes: (c, a) => {
		if (a[0] === undefined || a[0] === "list" || a[0] === "show") return;
		if (!/^(?:add|append|copy|get-ref)$/.test(a[0]) || has(a, "-f", "--force")) gitDiscards(c, `notes ${plainGlob(a[0])}`);
		else c.changesProject();
	},
	mv: (c, a) => {
		const { operands } = gitParse("mv", a);
		if (operands.length < 2) return c.ask("unknown", "unknown_option", "git mv");
		c.writes(...operands);
		landsOn(c, operands.slice(0, -1), operands.slice(-1));
	},
	var: (c, a) => {
		// `git var -l` mencetak seluruh setelan, termasuk token di dalamnya.
		if (!a.every((x) => /^[A-Z_]+$/.test(x))) c.ask("secret", "secret_read", "git var");
	},
	help: (c, a) => {
		if (!a.every((x) => /^(?:-a|-g|--all|--guides|[\w-]+)$/.test(x) && !/^-[^ag-]/.test(x))) unknownOption(c, "help");
	},
	apply: (c, a) => {
		if (has(a, "--unsafe-paths")) unknownOption(c, "--unsafe-paths");
		const p = gitParse("apply", a);
		c.reads(...p.operands);
		if (!["check", "stat", "numstat", "summary"].some((f) => p.flags.has(f)) || p.flags.has("apply")) patches(c, p);
		if (!has(a, "--check", "--stat", "--numstat", "--summary") || has(a, "--apply")) c.changesProject();
	},
};
const GIT_READ = /^(?:status|diff|log|rev-parse|rev-list|blame|annotate|ls-files|ls-tree|describe|shortlog|show-ref|show-branch|for-each-ref|merge-base|cat-file|name-rev|diff-tree|diff-index|diff-files|whatchanged|cherry|count-objects|check-ignore|check-attr|symbolic-ref|version|range-diff|verify-commit|verify-tag|fsck|stripspace)$/;
/** Hanya menyebut nama berkas atau sidiknya, bukan isinya. */
const GIT_NAMES = /^(?:status|ls-files|ls-tree|check-ignore|check-attr|rev-parse|describe|merge-base|show-ref|for-each-ref|name-rev|symbolic-ref)$/;
/** Dua folder yang salah satunya di luar repo dibandingkan isinya, seperti `diff -r`. */
const gitDiffFolders = (c: Invocation, args: string[]): void => {
	// Di luar repo git, folder di dalam proyek pun dibandingkan isinya.
	const bare = repoRoot(c.cwd ?? c.project) === null;
	const folders = args.filter((a) => !a.startsWith("-") && c.targets(a)?.some((t) => (bare || !isInside(t, c.project)) && existsSync(t) && statSync(t).isDirectory()));
	if (folders.length) searchTree(c, folders, { hidden: true, named: false });
};
/**
 * Folder yang dianggap git sebagai repo tanpa `.git`: ada HEAD, objects, dan refs di dalamnya. Setelannya datang bersama
 * isi proyek, dan `git status` di sana bisa menjalankan program yang disebutnya.
 */
const inBareRepo = (c: Invocation): boolean => {
	const { cwd } = c;
	if (cwd === null) return false;
	if (!existsSync(cwd)) return c.copiedHere();
	for (let d = realTarget(cwd) ?? cwd; isInside(d, c.project) && !d.split("/").includes(".git"); d = dirname(d)) {
		if (existsSync(join(d, ".git"))) return false;
		if (isGitDir(d)) return true;
		if (d === dirname(d)) break;
	}
	return false;
};
/** Folder yang ditambahkan ke git memuat berkas rahasia yang belum dilacak dan tidak diabaikan. */
const addsSecrets = (c: Invocation, operands: string[], flag: boolean): void => {
	// ghc bisa dibuka di subfolder repo, sedangkan `git add -A` mencakup seluruh repo.
	const here = c.cwd ?? c.project;
	const root = c.startsRepo() ? here : (repoRoot(here) ?? here);
	// `.gitignore` yang baru diubah di baris ini belum terbaca.
	const force = flag || c.touched().some((t) => /(?:^|\/)\.gitignore$/.test(t));
	for (const x of operands.length ? operands : [root]) {
		// Pola pathspec (`'*'`) dibaca git sendiri, dari folder kerja ke bawah.
		// `:/`, `:!folder`, dan nama yang baru diketahui saat berjalan bisa berarti seluruh proyek.
		const targets = isDynamic(x) || x.startsWith(":") ? [root] : c.exists(x) ? c.targets(x) : /[*?[]/.test(plainGlob(x)) ? c.targets(".") : [];
		for (const t of targets ?? []) {
			let first = "";
			if (existsSync(t) && statSync(t).isDirectory() && anyUnder(t, true, (path, e) => e.isFile() && isSecretName(e.name) && gitWouldAdd(path, root, c.places.home, force) && !!(first = path), 100_000)) c.ask("secret", "secret_read", c.show(first || t));
		}
	}
};
const GIT_LOCAL = /^(?:add|stage|merge|cherry-pick|revert|am|update-index|write-tree)$/;

const git: Rule = (c) => {
	let i = 0;
	let at: Invocation | null = c;
	for (; i < c.args.length && c.args[i]!.startsWith("-"); i++) {
		const a = c.args[i]!;
		if (a === "-C") at = at?.at(c.args[++i] ?? "") ?? null;
		else if (/^(?:--no-pager|-P|--no-optional-locks|--literal-pathspecs|--no-replace-objects)$/.test(a)) continue;
		else if (/^(?:--version|--help|-v|-h)$/.test(a)) {
			// `git --help --web log` membuka browser.
			if (c.args.slice(i + 1).some((x) => x.startsWith("-"))) unknownOption(c, a);
			return;
		}
		else if (a === "-c" && /^(?:color\.[\w.]+=(?:false|never|auto)|core\.quotepath=\w+|advice\.\w+=\w+|log\.\w+=\w+|diff\.(?:noprefix|mnemonicprefix|context|renames)=\w+)$/i.test(c.args[i + 1] ?? "")) i++;
		// `-c alias.x=!perintah`, `--exec-path`, `--git-dir`: menentukan program apa yang dijalankan git.
		else return c.ask("unknown", "git_config", `git ${plainGlob(a)}`);
	}
	if (!at) return c.ask("unknown", "dynamic_path", "git -C", false);
	const sub = c.args[i];
	const args = c.args.slice(i + 1);
	if (sub === undefined) return;
	if (isDynamic(sub)) return c.ask("unknown", "dynamic_command", undefined, false);
	if (sub !== "submodule" && args.some((a) => GIT_UNSAFE_READ.test(a))) return c.ask("unknown", "unknown_option", `git ${sub}`);
	{
		// Hanya `--` di depan nilainya yang membuatnya pasti bukan opsi.
		const known = Object.hasOwn(GIT_OPTIONS, sub) ? gitParse(sub, args) : parse(args, "");
		const end = args.indexOf("--");
		const loose = [...known.open, ...(end < 0 ? args : args.slice(0, end)).filter((a) => a.includes(SPLIT))];
		if (loose.some((a) => mayBeOption(c, a) || globsOption(c, a))) return c.ask("unknown", "unknown_option", `git ${sub}`, false);
	}
	if (inBareRepo(at)) c.ask("unknown", "git_config", "git", false);
	const spec = Object.hasOwn(GIT_OPTIONS, sub) ? GIT_OPTIONS[sub] : undefined;
	if (spec) {
		const p = parse(args, spec.short, spec.long);
		for (const u of p.unknown) unknownOption(c, `${sub} ${u}`);
		// Isi berkas ini masuk ke commit, tag, atau pesan galat.
		at.reads(...["pathspec-from-file", "ignore-revs-file", "file", ...(sub === "grep" || sub === "add" || sub === "stage" || sub === "log" ? [] : ["F"])].flatMap((n) => p.values.get(n) ?? []));
	}
	const outside = !at.insideProject(".");
	if (Object.hasOwn(GIT, sub)) {
		if (outside && !/^(?:show|remote|config|grep|reflog|clean|var|help)$/.test(sub)) c.ask("outside", "outside_write", `git -C`);
		return GIT[sub]!(at, args);
	}
	if (GIT_READ.test(sub)) {
		const operands = args.filter((a) => !a.startsWith("-"));
		// `git diff .env`, `git log -p -- .env`, `git log -L1,9:.env`
		if (!GIT_NAMES.test(sub)) gitReads(at, [...operands, ...(spec ? (parse(args, spec.short, spec.long).values.get("L") ?? []) : [])]);
		if (sub === "diff") gitDiffFolders(at, args);
		if (sub === "symbolic-ref" && operands.length > 1) {
			if (outside) c.ask("outside", "outside_write", "git -C");
			c.changesProject();
		}
		if (sub === "cat-file") GIT.show!(at, args);
		return;
	}
	if (GIT_LOCAL.test(sub)) {
		if (outside) c.ask("outside", "outside_write", "git -C");
		// Berkas rahasia yang masuk ke git lalu terlihat di setiap diff.
		const staged = gitParse(sub, args);
		if (/^(?:add|stage)$/.test(sub) || (sub === "update-index" && staged.flags.has("add"))) for (const x of staged.operands) if (!isDynamic(x) && namesSecret(plainGlob(x))) at.ask("secret", "secret_read", x);
		if (/^(?:add|stage)$/.test(sub) && !["u", "update", "n", "dry-run", "refresh"].some((f) => staged.flags.has(f))) addsSecrets(at, staged.operands, ["f", "force"].some((f) => staged.flags.has(f)));
		if (staged.flags.has("skip")) gitDiscards(c, `${sub} --skip`);
		if (sub === "am" && !has(args, "--abort", "--continue", "--skip", "--quit", "--resolved")) patches(at, gitParse("am", args));
		if (sub === "merge" && [...(gitParse(sub, args).values.get("s") ?? []), ...(gitParse(sub, args).values.get("strategy") ?? [])].some((x) => !/^(?:ours|recursive|ort|resolve|octopus|subtree)$/.test(x))) unknownOption(c, "merge --strategy");
		return /^(?:add|stage|update-index|write-tree)$/.test(sub) ? c.changesIndex() : c.changesProject();
	}
	c.ask("unknown", "unknown_command", `git ${sub}`);
};

// --- layanan luar ------------------------------------------------------------------------------------------------------------------------------

const GH_READ = /^(?:(?:pr|issue|run|repo|release|workflow|gist|label|project|ruleset|cache) (?:view|list|diff|checks|status|watch)|auth status|status|search \w+)$/;
/** Membuang opsi yang hanya menunjuk sasarannya beserta nilainya, misalnya `-n prod`, supaya subperintahnya terbaca. */
const withoutTarget = (args: string[], option: RegExp): string[] => {
	const out: string[] = [];
	for (let i = 0; i < args.length; i++) {
		if (option.test(args[i]!)) i++;
		else if (!option.test(args[i]!.replace(/=.*$/, "")) || !args[i]!.includes("=")) out.push(args[i]!);
	}
	return out;
};

const gh: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const args = withoutTarget(c.args, /^(?:-R|--repo)$/);
	// Repo berbentuk `host/pemilik/nama` atau URL menghubungi host itu, dengan token yang tersimpan untuknya.
	const repos = c.args.flatMap((a, i) => (/^(?:-R|--repo)$/.test(c.args[i - 1] ?? "") ? [a] : /^(?:-R.|--repo=)/.test(a) ? [a.replace(/^(?:-R=?|--repo=)/, "")] : []));
	const foreign = (a: string) => !/^(?:https:\/\/)?github\.com\//.test(a) && (/:\/\//.test(a) || /^[^/\s]+\.[^/\s]+\/[^/\s]+\/[^/\s]+/.test(a));
	if (repos.some((r) => !/^(?:github\.com\/)?[\w.-]+\/[\w.-]+$/.test(r)) || args.slice(2).some((a) => !a.startsWith("-") && foreign(a) && args[0] !== "api")) return c.ask("network", "network", "gh");
	const words = args.filter((a) => !a.startsWith("-"));
	const pair = words.slice(0, 2).map(plainGlob).join(" ");
	if (words[0] === "auth" && (words[1] === "token" || has(c.args, "--show-token", "-t"))) return c.ask("secret", "secret_read", "gh auth token");
	const jqEnv = (p: Parsed) => ["q", "jq"].some((n) => p.values.get(n)?.some((v) => /\$ENV\b|\benv\b/.test(v)));
	// `gh pr --body view merge 1` menjalankan `pr merge`: nilai opsi di depan bukan subperintah.
	const plain = args.slice(0, words[0] === "status" ? 1 : 2).every((a) => !a.startsWith("-"));
	if (plain && GH_READ.test(pair)) {
		const p = known(c, /^run list$/.test(pair) ? { ...GH, short: `${GH.short}w:` } : GH, true, args.slice(words[0] === "status" ? 1 : 2), `${pair} `);
		if (jqEnv(p)) c.ask("secret", "secret_env", "env");
		return;
	}
	if (args[0] === "api") {
		const p = known(c, GH_API, true, args.slice(1), "api ");
		if (jqEnv(p)) c.ask("secret", "secret_env", "env");
		const methods = [...(p.values.get("X") ?? []), ...(p.values.get("method") ?? [])].map((m) => m.replace(/^=/, "").toUpperCase());
		// `-F isi=@.env` membaca berkasnya.
		c.reads(...(p.values.get("input") ?? []), ...["F", "field"].flatMap((n) => p.values.get(n) ?? []).flatMap((v) => (/=@/.test(v) ? [v.slice(v.indexOf("=@") + 2)] : [])));
		const sends = ["f", "F", "field", "raw-field", "input"].some((n) => p.values.has(n));
		if ([...(p.values.get("H") ?? []), ...(p.values.get("header") ?? [])].some((h) => /method-override/i.test(h))) unknownOption(c, "api -H");
		if (p.operands.some((x) => x.includes("://"))) c.ask("network", "network", "gh api");
		if (methods.length ? methods.every((m) => m === "GET") && !p.values.has("input") : !sends) return;
		return methods.includes("DELETE") ? c.ask("delete", "deletes", "gh api -X DELETE", false) : c.ask("publish", "publishes", "gh api");
	}
	if (/ (?:delete|remove|archive|purge)$/.test(` ${pair}`)) return c.ask("delete", "deletes", `gh ${pair}`, false);
	c.ask("publish", "publishes", `gh ${pair}`);
};

const LOCAL_URL = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?(?:[/?#]|$)/i;
const curl: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const p = parse(c.args, "sSfLiIkvgGN46o:OJRw:H:X:m:A:e:u:b:c:d:F:T:x:K:E:", [
		"silent", "show-error", "fail", "fail-with-body", "location", "include", "head", "insecure", "verbose", "compressed", "get", "http1.1", "http2", "no-progress-meter", "no-buffer",
		"output:", "write-out:", "header:", "request:", "max-time:", "connect-timeout:", "retry:", "retry-delay:", "user-agent:", "url:", "data:", "data-raw:", "data-binary:", "data-urlencode:", "json:", "form:", "upload-file:", "user:", "cookie:", "referer:", "remote-name",
	]);
	const urls = [...p.operands, ...(p.values.get("url") ?? [])];
	const get = (...names: string[]) => names.flatMap((n) => p.values.get(n) ?? []);
	const body = get("d", "data", "data-raw", "data-binary", "data-urlencode", "json", "F", "form", "T", "upload-file");
	for (const b of [...body, ...get("H", "header")]) if (/@/.test(b.slice(0, 1)) || /=@|=</.test(b)) c.reads(b.replace(/^.*?[@<]/, "").replace(/;.*/, ""));
	c.reads(...get("T", "upload-file", "K", "E"), ...get("b", "cookie").filter((b) => !b.includes("=")), ...get("w", "write-out").filter((w) => w.startsWith("@")).map((w) => w.slice(1)));
	c.writes(...get("o", "output"), ...get("c"));
	if (p.flags.has("J")) unknownOption(c, "-J");
	// `{a,../b}` di alamat ikut menentukan nama berkasnya.
	if (urls.some((u) => /[{[]/.test(plainGlob(u).replace("//[::1]", ""))) && (p.flags.has("O") || p.flags.has("remote-name") || get("o", "output").some((o) => /#\d/.test(o)))) unknownOption(c, "-o #1");
	if (p.flags.has("O") || p.flags.has("remote-name")) c.writes(...urls.map((u) => plainGlob(u).replace(/[?#].*$/, "").split("/").at(-1) || "."));
	// `%output{berkas}` di `-w` menulis berkas.
	if (get("w", "write-out").some((w) => /%output\{/.test(plainGlob(w)) || isDynamic(w))) unknownOption(c, "-w");
	const url = urls.map(plainGlob).join(" ").slice(0, 200);
	const method = get("X", "request")[0]?.toUpperCase();
	// Server pengembangan di mesin ini: membaca saja.
	if (!p.unknown.length && urls.length && urls.every((u) => LOCAL_URL.test(u) && !isDynamic(u)) && !body.length && (method === undefined || method === "GET" || method === "HEAD") && !get("x", "K").length) return;
	c.ask("network", body.length || (method && !/^(?:GET|HEAD)$/.test(method)) ? "upload" : "network", url || c.name, !urls.some(isDynamic));
};

const wget: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const out = c.args.flatMap((a, i) => (a === "-O" || a === "-P" || a === "-o" ? [c.args[i + 1] ?? ""] : /^--(?:output-document|directory-prefix|output-file)=/.test(a) ? [a.slice(a.indexOf("=") + 1)] : []));
	c.writes(...out.filter((o) => o !== "-"));
	c.ask("network", c.args.some((a) => /^--(?:post|body)-/.test(a)) ? "upload" : "network", c.args.filter((a) => /:\/\//.test(a)).map(plainGlob).join(" ") || c.name);
};

const DOCKER_READ = /^(?:ps|images|version|info|logs|top|stats|port|(?:image|container|volume|network|compose|buildx) (?:ls|ps|version))$/;
const docker: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const words = c.args.filter((a) => !a.startsWith("-"));
	const compose = c.name === "docker-compose" ? c.args : c.args[0] === "compose" ? c.args.slice(1) : null;
	const composeFiles = parse(compose ?? [], "f:p:", ["file:", "project-name:", "profile:"], { permute: false });
	if (["f", "file"].some((n) => composeFiles.values.get(n)?.some((v) => /:/.test(v)))) return c.ask("infra", "infra", "docker compose -f", false);
	c.reads(...["f", "file"].flatMap((n) => composeFiles.values.get(n) ?? []));
	const inCompose = compose && withoutTarget(compose, /^(?:-f|--file|-p|--project-name|--profile)$/);
	if (inCompose && /^(?:logs|ps|ls|images|top|port|version)$/.test(inCompose[0] ?? "")) return void known(c, inCompose[0] === "logs" ? DOCKER_LOGS : DOCKER, true, inCompose.slice(1), `${inCompose[0]} `);
	// `docker image --format ls rm x` menjalankan `image rm`: subperintahnya harus di depan.
	const size = !compose && DOCKER_READ.test(c.args[0] ?? "") ? 1 : !compose && DOCKER_READ.test(c.args.slice(0, 2).join(" ")) ? 2 : 0;
	if (size) {
		known(c, c.args[0] === "logs" ? DOCKER_LOGS : DOCKER, true, c.args.slice(size), `${c.args.slice(0, size).join(" ")} `);
		// Sesudah nama container, `top` menerima opsi `ps`, dan `ps e` menampilkan environment.
		if (c.args[0] === "top" && c.args.length > 2) c.ask("secret", "secret_env", "docker top");
		return;
	}
	c.ask("infra", "infra", `${c.name} ${words.slice(0, 2).map(plainGlob).join(" ")}`.trim(), false);
};

/** Yang isinya tidak memuat rahasia. Nama jenis tidak peka huruf besar, dan `-o yaml` menampilkan environment pod. */
const kubectl: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const p = parse(c.args, KUBECTL.short, KUBECTL.long);
	const [verb = "", kind = "", ...rest] = p.operands.map(plainGlob);
	const outputs = [...(p.values.get("o") ?? []), ...(p.values.get("output") ?? [])];
	const plain = /^[\w][\w./:,-]*$/;
	const looks =
		(verb === "get" && plain.test(kind) && !/(?:^|[,/])(?:secrets?|configmaps?|cm|all)(?:$|[,./])/i.test(kind) && rest.every((a) => plain.test(a) && !/^(?:secrets?|configmaps?|cm)\//i.test(a)) && outputs.every((x) => /^(?:wide|name)$/.test(x))) ||
		(verb === "logs" && plain.test(kind || "x") && rest.every((a) => plain.test(a)) && !outputs.length) ||
		(/^(?:version|api-resources|cluster-info)$/.test(verb) && !kind && outputs.every((x) => /^(?:json|yaml|wide|name)$/.test(x))) ||
		(verb === "explain" && plain.test(kind) && !rest.length) ||
		(verb === "config" && kind === "current-context");
	if (!looks || p.unknown.length || c.args.some(isDynamic)) return c.ask("infra", "infra", `kubectl ${shown(c.args.join(" "))}`.slice(0, 80), false);
	known(c, KUBECTL, true);
};

const HELM_READ = /^(?:list|ls|status|history|version|lint|template|search)$/;
const helm: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const [sub = ""] = c.args;
	if (!HELM_READ.test(sub)) return c.ask("infra", "infra", `helm ${c.args.map(plainGlob).join(" ")}`.slice(0, 80), false);
	const p = known(c, HELM, true, c.args.slice(1), `${sub} `);
	if (c.args.some((a) => /:\/\//.test(a))) c.ask("network", "network", "helm");
	// Dengan json atau yaml, seluruh nilai rilisnya ikut tercetak.
	if (sub === "status" && [...(p.values.get("o") ?? []), ...(p.values.get("output") ?? [])].some((o) => o !== "table")) c.ask("secret", "secret_read", "helm status -o");
	const values = [...(p.values.get("f") ?? []), ...(p.values.get("values") ?? [])].flatMap((v) => v.split(","));
	c.reads(...values, ...(p.values.get("set-file") ?? []).flatMap((v) => v.split(",").map((x) => x.slice(x.indexOf("=") + 1))));
};

/** Melihat layanan. Tanpa `-H` dan `-M`, yang bertanya ke mesin lain. */
const SYSTEMCTL_READ = /^(?:status|is-active|is-enabled|is-failed|is-system-running|list-units|list-timers|list-unit-files|list-dependencies)$/;
const systemctl: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const p = parse(c.args, SYSTEMCTL.short, SYSTEMCTL.long);
	const read = !c.args.some(isDynamic) && SYSTEMCTL_READ.test(p.operands[0] ?? "") && c.args.every((a, i) => i >= c.args.indexOf(p.operands[0]!) || /^--(?:user|no-pager|all|failed|plain)$/.test(a));
	if (!read) return c.ask("system", "system", c.name, false);
	known(c, SYSTEMCTL, true);
};
const journalctl: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	if (c.args.some(isDynamic) || parse(c.args, JOURNALCTL.short, JOURNALCTL.long).unknown.length) c.ask("system", "system", c.name);
	else known(c, JOURNALCTL, true);
};

/** Alat sistem yang boleh dipakai untuk melihat keadaan; selain [look] ditanyakan. */
const reads =
	(look: RegExp, always = false): Rule =>
	(c) => {
		if (onlyVersion(c.args) || (!c.args.some(isDynamic) && look.test(c.args.map(plainGlob).join(" ")))) return;
		c.ask("system", "system", c.name, always);
	};

const infra =
	(read: RegExp): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		const words = c.args.map(plainGlob).join(" ");
		if (read.test(words)) return;
		c.ask("infra", "infra", `${c.name} ${words}`.slice(0, 80), false);
	};

const SQL_CHANGES = /\b(?:insert|update|delete|drop|truncate|alter|create|grant|revoke|merge|replace|copy|call|do|vacuum|reindex|set|lock|flushall|flushdb|del|hdel|config|eval|script|shutdown|dropdatabase|deletemany|deleteone|updatemany|updateone|insertmany|insertone|remove)\b|\\!|\binto\s+(?:out|dump)file\b|pg_(?:read|write|ls|terminate)|\battach\b|\.(?:shell|system|import|output|once|read|restore|save)\b/i;
const database: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	const text = c.args.map(plainGlob).join(" ");
	const inspects = !c.pipe.stdin && !c.args.some(isDynamic) && !SQL_CHANGES.test(text) && /\b(?:select|show|explain|describe|get|keys|info|ttl|type|find|count)\b/i.test(text);
	c.ask("infra", "database", c.name, inspects);
};

// --- proses --------------------------------------------------------------------------------------------------------------------------------------

const kill: Rule = (c) => {
	if (c.name === "kill" && c.args.length && c.args.every((a) => /^-l$|^%\d*$/.test(a))) return;
	c.ask("system", "processes", shown(c.args.join(" ")) || c.name, c.name === "kill" ? false : true);
};

const ps: Rule = (c) => {
	// `ps e` dan `ps eww` menampilkan environment setiap proses. Argumen tanpa tanda hubung adalah opsi gaya BSD.
	// Satu argumen yang tidak dikenal membuat ps di Linux membaca ulang semuanya sebagai gaya BSD, termasuk `e` di `-auxe`.
	const every = c.args.some((a) => /^-[a-zA-Z]*e/.test(a) && !/^-[a-df-zA-Z]*[oOpC]/.test(a));
	const bad = c.args.some((a, i) => {
		if (/environ/i.test(a) || a.includes(SPLIT)) return true;
		if (every && a === "-u" && /^(?:root|\d+|\ue004)$/.test(c.args[i + 1] ?? "")) return false;
		if (every && /^-[^-]/.test(a)) return !/^-[AadefFjlLyHcMmTwVZ]*(?:[oOpC].*)?$/.test(a);
		if (a.startsWith("-")) return /^-[A-Za-z]*E/.test(a);
		const before = c.args[i - 1] ?? "";
		// Pengguna atau grup yang tidak ada membuat ps membaca nilainya sebagai opsi gaya BSD.
		if (/^(?:-[^-oOpCuUGgtsq]*[uUGgtspq]|--(?:[Uu]ser|[Gg]roup|tty|sid|p?pid)|[auxwjf]*[pU])$/.test(before)) return a.includes("e") && /^[acefghjklmnoprstuvwxACEHLMNOSTUVXZ]+$/.test(a);
		if (/^(?:-[^-oOpCuUGgtsq]*[oOC]|--(?:sort|format|cols|columns|width|lines|rows)|[auxwjf]*[oOk])$/.test(before)) return false;
		return !/^(?:[aAuxwfjlrhSTmcnv]+[oOpUkt]?|[aAuxwf]*k[-+%a-z,]+|\d+(?:,\d+)*|[\ue007\d]+)$/.test(a) || (every && /^[a-zA-Z]/.test(a));
	});
	if (bad) c.ask("secret", "secret_env", "ps e");
};

const exportRule: Rule = (c) => {
	if (!c.args.length || c.args.every((a) => /^-[pfx]+$/.test(a))) return c.ask("secret", "secret_env", c.name, false);
	const values: Record<string, string> = {};
	const frozen: string[] = [];
	const exports = c.name === "export" || c.args.some((a) => /^-[rg]*x/.test(a));
	for (const a of c.args.filter((x) => !/^-[xrg]+$/.test(x))) {
		const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(a);
		const name = m?.[1] ?? a;
		if (exports && /^\w+$/.test(name)) c.exports(name);
		// Ekspor mengubah environment perintah-perintah berikutnya di baris yang sama.
		if (m) values[m[1]!] = plainGlob(m[2]!);
		else if (!/^[A-Za-z_]\w*$/.test(a)) return c.ask("unknown", "unknown_option", c.name, false);
		if (c.name === "readonly" || c.args.some((x) => /^-[xg]*r/.test(x))) frozen.push(name);
	}
	c.sets(values);
	for (const name of frozen) c.fixes(name);
};

const read: Rule = (c) => {
	const p = parse(c.args, "rsea:d:n:N:p:t:u:i:");
	if (p.unknown.length || p.values.has("a") || p.operands.some((n) => !/^[A-Za-z_]\w*$/.test(n))) return c.ask("unknown", "unknown_option", "read");
	c.sets(Object.fromEntries((p.operands.length ? p.operands : ["REPLY"]).map((n) => [n, c.readsNames ? UNKNOWN.names : UNKNOWN.line])));
};

const cd: Rule = (c) => {
	const dirs = c.args.filter((a) => !/^-[LPe@]+$/.test(a) && a !== "--");
	if (dirs.length > 1) return c.ask("unknown", "unknown_option", "cd");
	c.cd(dirs[0] === undefined ? c.places.home : dirs[0] === "-" ? UNKNOWN.env : dirs[0]);
};

const setRule: Rule = (c) => {
	if (!c.args.length) return c.ask("secret", "secret_env", "set", false);
	const opts = c.args.filter((a, i) => !(c.args[i - 1]?.match(/^[-+][a-z]*o$/) && /^(?:pipefail|errexit|nounset|xtrace)$/.test(a)));
	if (!opts.every((a) => /^[-+][euxo]+$/.test(a))) c.ask("unknown", "unknown_option", "set");
};

const testRule: Rule = (c) => {
	// `[ -v 'a[$(perintah)]' ]` menjalankan isinya.
	if (c.args.includes("-v") || c.args.includes("-R")) c.ask("unknown", "unknown_option", "test -v", false);
	// Tanpa kutip, isinya bisa terpecah menjadi `-v` dan argumennya; sebagai operator, ia bisa langsung `-v`.
	const args = c.args.at(-1) === "]" ? c.args.slice(0, -1) : c.args;
	const open = (a: string) => /[\ue005\ue008]/.test(a);
	if (args.some((a, i) => open(a) && (a.includes(SPLIT) || (args.length > i + 1 && !/^(?:=|==|!=|<|>|-[a-z]{2}|-[ao])$/.test(args[i + 1]!) && !/^(?:-[a-z]|=|==|!=|<|>|-[a-z]{2})$/.test(args[i - 1] ?? ""))))) c.ask("unknown", "dynamic_path", undefined, false);
};

/** `jobs -x` menjalankan perintah, dan `wait -p` mengisi variabel yang namanya bisa memuat perintah. */
const jobs: Rule = (c) => {
	if (c.args.some((a) => /^-[a-z]*x/.test(a))) return c.ask("unknown", "runs_inline", "jobs -x", false);
	const p = known(c, { short: "lnprs", long: [] }, true);
	if (p.operands.some((a) => !/^(?:%[\w%+?-]*|[\ue007\d]+)$/.test(a) && !isDynamic(a))) unknownOption(c, c.name);
};
const wait: Rule = (c) => {
	// Isi variabel dari luar bukan buatan agent; yang datang dari perintah lain atau dari berkas bisa memuat `-p`.
	const p = known(c, { short: "nf", long: [] }, "output");
	if (p.operands.some((a) => !/^(?:%[\w%+?-]*|[\ue007\d]+)$/.test(a) && !isDynamic(a))) unknownOption(c, c.name);
};
/** Di macOS `arch -x86_64 perintah` menjalankan perintahnya. */
const arch: Rule = (c) => {
	if (onlyVersion(c.args)) return;
	let i = 0;
	while (/^-(?:32|64|i386|x86_64h?|arm64e?)$/.test(c.args[i] ?? "")) i++;
	const inner = c.args.slice(i);
	if (inner[0]?.startsWith("-")) unknownOption(c, inner[0]);
	else if (inner.length) c.inner(inner);
};
/** `init` dan `reset` menjalankan program yang disebut deskripsi terminal, dan `-S` membaca perintahnya dari masukan. */
const tput: Rule = (c) => {
	if (!c.args.every((a) => /^(?:-V|[a-z][a-z0-9]*|\d+|\ue007)$/.test(a) && !/^(?:init|reset|i[sf]\d?|r[sf]\d?|iprog)$/.test(a))) unknownOption(c, "tput");
};

const printf: Rule = (c) => {
	if (c.args[0]?.startsWith("-v")) c.ask("unknown", "unknown_option", "printf -v");
	// `printf $x 'a[$(perintah)]'` dengan isi x "-v".
	else if (c.args[0] !== undefined && mayBeOption(c, c.args[0]) && (c.args.length > 1 || c.args[0].includes(SPLIT))) c.ask("unknown", "dynamic_path", undefined, false);
};

/** Path ke program di dalam atau di luar proyek, atau perintah yang memang tidak dikenal. */
export const fallback: Rule = (c) => {
	if (c.name === "") return;
	if (/^mkfs\./.test(c.name)) return c.ask("system", "system", c.name, false);
	// Program tidak dikenal yang menerima isi dari pipa: yang disetujui hari ini bukan yang datang besok.
	if (!c.name.includes("/")) return c.ask("unknown", "unknown_command", c.name, !c.pipe.stdin);
	const target = c.targets(c.name)?.[0];
	if (target && isInside(target, c.project)) {
		if (/(?:^|\/)node_modules\/\.bin\/[^/]+$/.test(c.name) || /(?:^|\/)(?:gradlew|mvnw)$/.test(c.name)) return c.ask("project", "runs_project", c.name);
		return c.ask("project", "runs_script", c.name);
	}
	c.ask("install", "remote_code", c.name);
};

// --- daftar ---------------------------------------------------------------------------------------------------------------------------------------

const table = (rule: Rule, names: string): Record<string, Rule> => Object.fromEntries(names.split(/\s+/).map((n) => [n, rule]));

export const COMMANDS: Record<string, Rule> = {
	// Argumennya tidak pernah dibaca sebagai opsi yang berarti.
	...table(ok, ": true false echo"),
	// Bash menolak selain angka di sini.
	...table(ok, "break continue exit return shift"),
	...Object.fromEntries(Object.entries(SHOWS).map(([name, options]) => [name, only(options, name === "ss" || name === "pgrep")])),
	jobs,
	wait,
	arch,
	tput,
	getconf: (c) => (c.args.every((a) => /^(?:-a|--version|[A-Za-z_]\w*|\/|\.)$/.test(a)) ? undefined : unknownOption(c, "getconf")),
	sw_vers: (c) => (c.args.every((a) => /^--?[pP]roduct(?:Name|Version|VersionExtra)$|^--?buildVersion$/.test(a)) ? undefined : unknownOption(c, "sw_vers")),
	man: (c) => (c.args.every((a) => /^[\w.+-]+$/.test(a) && (!a.startsWith("-") || /^-[kf]$/.test(a))) ? undefined : c.ask("unknown", "unknown_option", "man")),
	// Mengubah arti perintah berikutnya, atau menunda perintah lain.
	...table(asks("unknown", "runs_inline", false), "alias unalias trap shopt enable hash bind complete mapfile readarray let"),
	...Object.fromEntries(Object.entries(READERS).map(([name, options]) => [name, reader(options)])),
	// `strings @berkas` membaca argumennya dari berkas itu, lalu membuka setiap nama di dalamnya.
	strings: (c) => (c.args.some((a) => a.startsWith("@")) ? unknownOption(c, "strings @") : reader(READERS.strings!)(c)),
	// Hanya jumlah yang keluar, bukan isi berkasnya. Tanpa `--files0-from`, yang mencetak isinya di pesan galat.
	wc: only(WC, "output"),
	printf,
	"[": testRule,
	test: testRule,
	hostname: (c) => (c.args.every((a) => /^-[fsidAIy]+$/.test(a)) ? undefined : c.ask("system", "system", "hostname", false)),
	diff: diffRule,
	date: readsOption("f", ["file"], "dIrs", (c) => {
		const p = inFull(c, TIME);
		if (p.values.has("s") || p.values.has("set") || p.flags.has("set") || (!p.flags.has("j") && p.operands.some((a) => /^\d+(?:\.\d+)?$/.test(a)))) c.ask("system", "system", "date", false);
	}),
	file: readsOption("f", ["files-from"], "mFeP", readsOption("m", ["magic-file"], "fFeP", (c) => {
		// `-m a:b` membuka kedua berkas.
		const p = inFull(c, FILE);
		c.reads(...["m", "magic-file"].flatMap((n) => p.values.get(n) ?? []).flatMap((v) => v.split(":")).filter(Boolean));
	})),
	du: readsOption("\0", ["files0-from"], "", (c) => void inFull(c, DU)),
	command: (c) => (/^-[vV]$/.test(c.args[0] ?? "") ? undefined : wrap("p", [], 0, true)(c)),
	builtin: wrap("", [], 0, true),
	exec: wrap("", []),
	time: wrap("plv", ["verbose", "portability"], 0, true),
	nohup: wrap("", []),
	setsid: wrap("fw", ["fork", "wait"]),
	nice: wrap("n:0123456789", ["adjustment:"]),
	ionice: wrap("c:n:t", []),
	stdbuf: wrap("i:o:e:", ["input:", "output:", "error:"]),
	unbuffer: wrap("p", []),
	timeout: wrap("s:k:vfp", ["signal:", "kill-after:", "preserve-status", "foreground", "verbose"], 1),
	gtimeout: wrap("s:k:vfp", ["signal:", "kill-after:", "preserve-status", "foreground"], 1),
	env,
	xargs,
	export: exportRule,
	declare: exportRule,
	local: exportRule,
	typeset: exportRule,
	readonly: exportRule,
	unset: (c) => (c.args.includes("-f") && c.args.every((a) => /^(?:-f|[\w:.-]+)$/.test(a)) ? undefined : c.args.every((a) => /^(?:-v|[A-Za-z_]\w*)$/.test(a)) ? c.sets(Object.fromEntries(c.args.filter((a) => !a.startsWith("-")).map((n) => [n, ""]))) : c.ask("unknown", "unknown_option", "unset")),
	read,
	cd,
	set: setRule,
	printenv: (c) => (c.args.length && c.args.every((a) => /^(?:HOME|PATH|USER|SHELL|LANG|PWD|TERM|NODE_ENV|CI|TZ|LC_\w+)$/.test(a)) ? undefined : c.ask("secret", "secret_env", c.args[0] ?? "printenv", false)),
	ps,
	...table(kill, "kill killall pkill"),
	// Nilai `-i` dan `-s` menempel (`-ti:3000`, `-sTCP:LISTEN`). Tanpa `-D`, yang menulis berkas.
	lsof: (c) => {
		const bad = c.args.find((a) => (/^[-+]/.test(a) && !/^-(?:[nPtalRUwOVvhb]*(?:[iscpudFgr].*)?)$/.test(a)) || a.includes("@") || mayBeOption(c, a));
		if (bad !== undefined) unknownOption(c, bad);
	},
	ss: (c) => (c.args.some((a) => /^-[a-zA-Z]*K|^--kill/.test(a)) ? c.ask("system", "processes", "ss -K", false) : c.args.some((a) => /^[^-].*[a-z][\w-]*\.[a-z]{2,}/i.test(a)) ? c.ask("network", "network", "ss") : only(SHOWS.ss!, true)(c)),
	top: (c) => (c.args.some((a) => /^-[bl]/.test(a)) ? only(SHOWS.top!)(c) : c.ask("unknown", "unknown_command", "top")),

	grep, egrep: grep, fgrep: grep, zgrep: grep,
	rg,
	find,
	fd, fdfind: fd,
	// tree membaca `-Lo 2 berkas` sebagai `-L 2 -o berkas`, jadi huruf itu ditolak di mana pun ia menempel.
	tree: (c) => (c.args.some((a) => /^-[a-zA-Z]*[oR]|^-[^-]*L[^\d]|^-[^-]*L\d+\D/.test(a)) ? unknownOption(c, "-o") : only(TREE, true)(c)),
	sed, gsed: sed,
	awk, gawk: awk, mawk: awk, nawk: awk,
	jq, yq: jq,
	sort, gsort: sort,
	uniq,
	xxd,
	tar: archive((a) => /^(?:-?[fvzjJaO]*t[fvzjJaO]*|--list)$/.test(a[0] ?? "") && a.slice(1).every((x) => !x.includes(":") && (!x.startsWith("-") || /^-[fvzjJaC]+$|^--(?:file|gzip|bzip2|xz|zstd|verbose|wildcards)(?:=|$)/.test(x)))),
	unzip: archive((a) => /^-(?:l|lv|v|lq|Z1?)$/.test(a[0] ?? "") && a.slice(1).every((x) => !x.startsWith("-") || x === "-x")),
	bat: (c) => {
		if (c.args.some((a) => /^--paging/.test(a) && a !== "--paging=never")) unknownOption(c, "--paging");
		// `bat cache --build --target x` menulis ke x.
		if (c.args.includes("cache")) unknownOption(c, "cache");
		reader(READERS.bat!)(c);
	},
	less: (c) => (c.args.some((a) => /^[+]/.test(a) || (a.startsWith("-") && !/^-(?:[NRSFXIiEeMmnqsgGJwfrcu]*(?:[xjyz]\d+(?:,\d+)*)?|\d+)$/.test(a))) ? unknownOption(c, c.name) : readsAll(c)),
	more: (c) => (c.args.some((a) => /^[+-]/.test(a)) ? unknownOption(c, c.name) : readsAll(c)),

	mkdir,
	touch,
	cp: copy, mv: copy,
	ln: link,
	chmod,
	tee: (c) => c.writes(...known(c, TEE, true).operands),
	truncate: (c) => c.writes(...known(c, TRUNCATE, true).operands),
	...table(remove, "rm rmdir unlink shred srm trash"),

	...table(shell, "sh bash zsh dash ksh ash fish"),
	eval: (c) => (c.args.some(isDynamic) || !c.args.length ? c.ask("unknown", "runs_inline", "eval", false) : c.shell(c.args.map(plainGlob).join(" "), true)),
	source: (c) => runsScript(c, c.args[0] ?? ""),
	".": (c) => runsScript(c, c.args[0] ?? ""),
	...table(interpreter("python"), "python python2 python3 python3.10 python3.11 python3.12 python3.13 python3.14 pypy3"),
	...table(interpreter("node"), "node nodejs tsx ts-node"),
	deno: verbs({ options: TOOLS.deno!, read: "types", project: "doc|info|lint|test|task|check|bench|run|fmt", install: "install|add|remove|cache|upgrade|x", publish: "publish|deploy" }),
	perl: interpreter("perl"),
	ruby: interpreter("ruby"),
	php: interpreter("php"),
	lua: interpreter("node"),
	Rscript: interpreter("node"),
	...table(npx, "npx bunx pnpx uvx pipx"),

	...table(npm, "npm pnpm yarn bun"),
	...table(verbs(PIP, (c, sub, rest) => {
		// `-f` berarti berkas di `pip show`, tetapi alamat unduhan di yang lain.
		if (sub !== "show" && rest.some((a) => /^-[a-z]*f/.test(a))) unknownOption(c, `${sub} -f`);
		return false;
	}), "pip pip3"),
	// Tanpa `--frozen`, `uv tree` menghitung ulang kuncinya dengan menjalankan skrip build paket.
	uv: verbs({ options: TOOLS.uv!, read: "tree|help", project: "run|build|version", install: "add|remove|sync|lock|pip|tool|python|venv|init|self", publish: "publish" }, (c, sub, rest) => {
		if (sub === "tree" && !rest.includes("--frozen")) c.ask("project", "runs_project", "uv tree");
		return sub === "version" && !rest.length;
	}),
	poetry: verbs({ options: TOOLS.poetry!, read: "show|check|about|list|search|help", project: "run|build", install: "install|add|remove|update|lock|init|new|self|env", publish: "publish", system: "config" }),
	pipenv: verbs({ options: TOOLS.pipenv!, read: "graph|verify", project: "run|check", install: "install|uninstall|update|lock|sync|shell|clean" }),
	conda: verbs({ options: TOOLS.conda!, read: "list|info|search", install: "install|create|update|remove|env|activate|clean", project: "run", system: "config" }, (c, sub, rest) => {
		if (sub !== "search" || !rest.some((a) => /:/.test(a))) return false;
		c.ask("network", "network", "conda search");
		return true;
	}),
	gem: verbs({ options: TOOLS.gem!, read: "list|search|info|environment|outdated|help", install: "install|uninstall|update|cleanup", publish: "push|yank|owner|signin" }),
	// Gemfile adalah kode Ruby, dan composer.json bisa memuat skrip serta plugin: membacanya berarti menjalankannya.
	bundle: verbs({ project: "exec|list|show|info|outdated|check|platform", install: "install|update|add|remove|lock|clean", system: "config" }),
	composer: verbs({ project: "show|info|outdated|validate|licenses|why|depends|status|diagnose|test|run-script|run|exec|dump-autoload", install: "install|update|require|remove|create-project|global|self-update", system: "config" }),
	cargo: verbs({ options: TOOLS.cargo!, writeOptions: { short: "qvp:", long: ["all", "check", "quiet", "verbose", "package:"] }, read: "tree|metadata|search|info|help|locate-project|pkgid|verify-project", project: "check|c|build|b|test|t|run|r|clippy|bench|doc|d|nextest|miri", write: "fmt", install: "add|remove|rm|update|install|uninstall|fetch|init|new|vendor|generate-lockfile", publish: "publish|yank|login|logout|owner|package", delete: "clean" }, (c, sub, rest) => {
		// `cargo fmt --all -- --check` hanya memeriksa.
		const end = rest.indexOf("--");
		if (sub !== "fmt" || end < 0 || !rest.slice(end + 1).every((a) => a === "--check")) return false;
		known(c, { short: "qvp:", long: ["all", "check", "quiet", "verbose", "package:"] }, true, rest.slice(0, end), "fmt ");
		return true;
	}),
	go: verbs({ read: "version|list|doc|help", project: "build|test|vet|run|generate|tool|fix", write: "fmt", writeOptions: { short: "nx", long: [] }, install: "get|install|mod|work", delete: "clean" }, (c, sub, rest) => {
		if (rest.some((a) => /^--?(?:toolexec|exec|overlay|modfile|C)\b/.test(a))) {
			unknownOption(c, `${sub} -toolexec`);
			return true;
		}
		if (sub === "env" && rest.every((a) => /^(?:-json|-changed|[A-Z]\w*)$/.test(a))) return true;
		if (/^(?:list|version|doc)$/.test(sub)) {
			for (const a of rest) if (/^-/.test(a) && !/^--?(?:m|f|json|deps|test|u|c|versions|e|find|retracted|mod|tags|all|short|src|cmd|v)(?:=|$)/.test(a)) unknownOption(c, `${sub} ${a}`);
			if (rest.some((a) => mayBeOption(c, a))) c.ask("unknown", "dynamic_path", undefined, false);
			// `go list -m host/x@latest` bertanya langsung ke host itu.
			if (sub === "list" && rest.some((a) => /@/.test(a))) c.ask("network", "network", "go list -m");
			return true;
		}
		return sub === "mod" && /^(?:graph|why|verify)$/.test(rest[0] ?? "");
	}),
	flutter: verbs({ options: TOOLS.flutter!, read: "doctor|devices|--version|help", project: "test|analyze|build|run|drive|gen-l10n", install: "pub|create|upgrade|downgrade|precache|install|config", delete: "clean" }),
	dart: verbs({ read: "info|help", project: "test|analyze|run|compile|fix|doc", write: "format", writeOptions: { short: "l:o:", long: ["line-length:", "page-width:", "output:", "set-exit-if-changed", "show:"] }, install: "pub|create" }),
	dotnet: verbs({ read: "help", project: "list|build|test|run|watch|msbuild|vstest|format", install: "add|remove|restore|new|tool|workload", publish: "nuget|publish|pack", delete: "clean" }),
	swift: verbs({ read: "--version|help", project: "build|test|run", install: "package" }),
	rustup: verbs({ options: TOOLS.rustup!, read: "show|which|help|check", install: ".*" }),
	...table(verbs({ options: TOOLS.brew!, read: "list|ls|info|search|deps|leaves|outdated|config|doctor|desc", install: "install|reinstall|upgrade|update|uninstall|remove|tap|untap|cleanup|autoremove|link|unlink|cask|bundle|pin", system: "services" }, (c, sub, rest) => {
		// Berkas formula adalah kode Ruby, dan `pemilik/tap/formula` mengunduhnya dulu.
		if (!/^(?:list|ls|info|search|deps|desc|outdated)$/.test(sub) || rest.every((a) => !/[/]|\.rb$/.test(a))) return false;
		c.ask("install", "remote_code", `${c.name} ${sub}`);
		return true;
	}), "brew port"),
	...table(verbs({ options: TOOLS.apt!, read: "list|show|search|policy|depends|info|query|repolist|provides", system: ".*" }), "apt apt-get apt-cache dnf yum zypper pacman apk pkg snap flatpak"),
	nix: asks("install", "installs"),
	...table(projectTool, "make gmake just task cmake ninja meson bazel gradle gradlew mvn mvnw ant sbt xcodebuild pod fastlane rake tox nox pytest jest vitest mocha ava karma cypress playwright tsc eslint prettier biome oxlint stylelint tslint ruff black isort flake8 pylint mypy pyright rspec rubocop phpunit phpstan pest golangci-lint gofmt rustfmt rustc clang-format clang-tidy gcc g++ clang cc c++ javac java kotlinc kotlin scalac vite webpack rollup esbuild turbo nx lerna next nuxt astro remix svelte-kit storybook prisma drizzle-kit alembic django-admin shellcheck hadolint markdownlint dart_style ktlint detekt swiftlint swiftformat protoc buf"),

	git,
	gh,
	glab: asks("publish", "publishes"),
	...table(asks("publish", "publishes"), "vercel netlify wrangler firebase flyctl fly heroku railway surge eas expo twine cargo-release goreleaser semantic-release changeset np release-it ng-packagr gsutil"),
	curl,
	wget,
	...table(asks("network", "network"), "http https xh httpie aria2c ssh scp sftp rsync ftp telnet dig nslookup host whois ping traceroute mosh"),
	...table(asks("network", "network", false), "nc ncat netcat socat ngrok cloudflared localtunnel lt tailscale"),

	...table(docker, "docker podman nerdctl docker-compose"),
	kubectl,
	helm,
	terraform: infra(/^(?:version|validate|fmt -check(?: -(?:recursive|no-color|list=\w+))*(?: [\w.][\w./-]*)?|providers)$/),
	tofu: infra(/^(?:version|validate|fmt -check(?: -(?:recursive|no-color|list=\w+))*(?: [\w.][\w./-]*)?|providers)$/),
	...table(infra(/^$/), "aws gcloud az doctl pulumi ansible ansible-playbook ansible-vault vagrant packer eksctl minikube kind k3d oc nomad consul vault cdk sam serverless sls supabase planetscale pscale mongorestore mongodump pg_dump pg_restore mysqldump createdb dropdb"),
	...table(database, "psql mysql mariadb sqlite3 redis-cli mongosh mongo cqlsh clickhouse-client duckdb sqlcmd usql"),

	// Layanan, perangkat, dan kunci milik pengguna: agent yang bisa memakainya bisa menyetujui permintaannya sendiri.
	...table(reads(/^(?:help|balance|saldo|models?|doctor|policy check .*)$/), "griphub"),
	systemctl,
	service: reads(/^(?:[\w@.-]+ status|--status-all)$/),
	crontab: reads(/^-l$/),
	journalctl,
	...table(asks("system", "system", false), "sudo doas su pkexec runas at batch launchctl shutdown reboot halt poweroff mount umount mkfs fdisk parted diskutil dd iptables nft ufw firewall-cmd useradd userdel usermod groupadd passwd chpasswd visudo chown chgrp chattr setfacl setcap sysctl modprobe insmod rmmod swapoff losetup update-alternatives ldconfig osascript defaults tccutil xattr spctl csrutil scutil networksetup pmset nvram softwareupdate open xdg-open automator shortcuts loginctl hostnamectl timedatectl chroot unshare nsenter gdb strace ltrace dtrace"),
	...table(asks("secret", "secret_read", false), "security pbpaste xclip xsel wl-paste secret-tool pass op bw gpg age ssh-add ssh-keygen keyctl history"),
	dmesg: asks("system", "system"),
};
