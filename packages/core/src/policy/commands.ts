/**
 * Aturan per perintah. Setiap aturan hanya meloloskan bentuk yang dikenali; opsi yang tidak dikenal pada perintah yang
 * punya opsi berbahaya menjadi pertanyaan. Perintah yang tidak ada di sini jatuh ke [fallback]: ditanyakan.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Invocation, isDynamic, UNKNOWN } from "./analyze.ts";
import { hasGlob, holdsSecretPlaces, isInside, isSecretName, isSecretPath, plainGlob, realTarget } from "./paths.ts";
import type { Command } from "./shell.ts";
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
	unknown: string[];
}

/**
 * Memisahkan opsi dan argumen. [short]: huruf opsi, diikuti `:` bila punya nilai (`"rn:"`). [long]: sama untuk opsi
 * panjang. Awalan opsi panjang yang disingkat (`--delet`) tidak ditebak: hasilnya opsi tidak dikenal.
 */
function parse(args: string[], short: string, long: string[] = [], opts: { permute?: boolean } = {}): Parsed {
	const out: Parsed = { flags: new Set(), values: new Map(), operands: [], unknown: [] };
	const shorts = new Map([...short.matchAll(/([^:])(:?)/g)].map((m) => [m[1]!, m[2] === ":"]));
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
				const takes = shorts.get(a[k]!);
				if (takes === undefined) {
					out.unknown.push(plainGlob(a));
					break;
				}
				if (takes) {
					value(a[k]!, a.slice(k + 1) || (args[++i] ?? ""));
					break;
				}
				out.flags.add(a[k]!);
			}
		} else {
			out.operands.push(a);
			if (opts.permute === false) {
				out.operands.push(...args.slice(i + 1));
				break;
			}
		}
	}
	return out;
}

/** Argumen yang mungkin menjadi opsi saat berjalan. */
const mayBeOption = (a: string) => /^[\ue004-\ue006]/.test(a);

/** Perintah yang hanya membaca berkas yang disebut. Opsi apa pun boleh; nilai opsi ikut diperiksa sebagai path. */
const reader: Rule = (c) => {
	for (const a of c.args) {
		if (!a.startsWith("-") || a === "-") c.reads(a);
		else if (a.includes("=")) c.reads(a.slice(a.indexOf("=") + 1));
		else if (a.length > 2 && !a.startsWith("--")) c.reads(a.slice(2));
	}
};

const writer: Rule = (c) => c.writes(...c.args.filter((a) => !a.startsWith("-")));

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
	reader(c);
	// Juga `--from-file=folder` dan `--to-file=folder`.
	const named = c.args.map((a) => (a.startsWith("--") && a.includes("=") ? a.slice(a.indexOf("=") + 1) : a));
	const folders = named.filter((a) => !a.startsWith("-") && c.targets(a)?.some((t) => existsSync(t) && statSync(t).isDirectory()));
	if (folders.length) searchTree(c, folders, { hidden: true, named: false });
};

// --- pencarian ----------------------------------------------------------------------------------------------------------

const SKIP_DIRS = new Set(["node_modules", ".git", ".dart_tool", "target", ".gradle", ".venv", "venv"]);

/** Apakah ada isi folder ini yang memenuhi [test]. Folder yang terlalu besar untuk diperiksa dianggap ada. */
function anyUnder(dir: string, hidden: boolean, test: (path: string, entry: import("node:fs").Dirent) => boolean): boolean {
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
			if (++seen > 20_000) return true;
			if (!hidden && e.name.startsWith(".")) continue;
			if (e.isDirectory()) {
				if (!SKIP_DIRS.has(e.name)) queue.push(join(d, e.name));
			} else if (test(join(d, e.name), e)) return true;
		}
	}
	return false;
}

const linkTarget = (path: string) => realTarget(path) ?? "/";
/** Ada berkas rahasia di sini, termasuk symlink yang menuju ke sana. */
const holdsSecretFiles = (c: Invocation, dir: string, hidden: boolean): boolean =>
	anyUnder(dir, hidden, (path, e) => isSecretName(e.name) || (e.isSymbolicLink() && (isSecretPath(linkTarget(path), c.places) || holdsSecretPlaces(linkTarget(path), c.places))));
const linksOutside = (dir: string, project: string): boolean => anyUnder(dir, true, (path, e) => e.isSymbolicLink() && !isInside(linkTarget(path), project));

/** Perintah setelah pipa yang membiarkan awalan nama berkas di setiap baris. */
const KEEPS_LINES = new Set(["head", "tail", "sort", "uniq", "grep", "egrep", "fgrep", "rg", "wc", "cat", "less", "more", "tee"]);
const nameOf = (c: Command): string => (c.t === "simple" ? (c.words[0]?.parts.map((p) => (p.t === "text" ? p.v : "\0")).join("") ?? "") : "");

/**
 * Pencarian yang menelusuri folder. Bila di dalamnya ada berkas rahasia, baris dari berkas itu harus disaring dari
 * hasilnya, dan itu hanya mungkin selama nama berkasnya masih ada di awal baris.
 */
function searchTree(c: Invocation, roots: string[], opts: { hidden: boolean; named: boolean; only?: string[]; follow?: boolean }): void {
	if (!opts.follow && opts.only?.length && opts.only.every(safePattern)) return;
	for (const root of roots) {
		const targets = c.targets(root);
		if (!targets) {
			c.ask("unknown", "dynamic_path", root, false);
			continue;
		}
		for (const t of targets) {
			if ((!isInside(t, c.project) && holdsSecretPlaces(t, c.places)) || (opts.follow && linksOutside(t, t))) c.ask("secret", "secret_search", c.show(t));
			else if (holdsSecretFiles(c, t, opts.hidden)) {
				if (opts.named && c.pipe.after.every((x) => KEEPS_LINES.has(nameOf(x)))) c.searchesFiles();
				else c.ask("secret", "secret_search", c.show(t));
			}
		}
	}
}

/** Pola nama (`*.ts`) yang tidak mungkin cocok dengan berkas rahasia. */
function safePattern(pattern: string): boolean {
	const m = /^[^/]*\.([A-Za-z0-9]+)$/.exec(plainGlob(pattern));
	if (!m || isDynamic(pattern)) return false;
	return !["credentials", "secrets", "service-account", "auth", "x", "id_rsa"].some((n) => isSecretName(`${n}.${m[1]}`)) && m[1] !== "env";
}

const GREP_LONG = [
	"recursive", "dereference-recursive", "ignore-case", "no-ignore-case", "line-number", "files-with-matches", "files-without-match", "count", "invert-match", "word-regexp",
	"line-regexp", "extended-regexp", "fixed-strings", "perl-regexp", "basic-regexp", "only-matching", "quiet", "silent", "no-messages", "with-filename", "no-filename", "null",
	"color", "colour", "text", "color:", "regexp:", "file:", "include:", "exclude:", "exclude-dir:", "exclude-from:", "max-count:", "after-context:", "before-context:", "context:", "binary-files:", "byte-offset", "initial-tab", "null-data",
];
const grep: Rule = (c) => {
	const p = parse(c.args, "rRinlLcvwxEFPGoqshHaZzbTUIyA:B:C:m:e:f:d:D:0123456789", GREP_LONG);
	for (const u of p.unknown) unknownOption(c, u);
	c.reads(...(p.values.get("f") ?? []), ...(p.values.get("file") ?? []), ...(p.values.get("exclude-from") ?? []));
	const files = p.values.has("e") || p.values.has("regexp") || p.values.has("f") || p.values.has("file") ? p.operands : p.operands.slice(1);
	const recursive = ["r", "R", "recursive", "dereference-recursive"].some((f) => p.flags.has(f)) || p.values.get("d")?.includes("recurse");
	if (!recursive) return c.reads(...files);
	const dirs: string[] = [];
	for (const f of files.length ? files : ["."]) (c.targets(f)?.every((t) => existsSync(t) && statSync(t).isFile()) ? (x: string) => c.reads(x) : (x: string) => dirs.push(x))(f);
	const silent = ["l", "L", "c", "q", "files-with-matches", "files-without-match", "count", "quiet"].some((f) => p.flags.has(f));
	if (!silent) searchTree(c, dirs, { hidden: true, named: !p.flags.has("h") && !p.flags.has("no-filename"), only: p.values.get("include") ?? [], follow: p.flags.has("R") || p.flags.has("dereference-recursive") });
};

const RG_LONG = [
	"ignore-case", "smart-case", "case-sensitive", "line-number", "no-line-number", "files-with-matches", "files-without-match", "count", "count-matches", "invert-match", "word-regexp", "line-regexp",
	"fixed-strings", "pcre2", "multiline", "multiline-dotall", "only-matching", "quiet", "with-filename", "no-filename", "heading", "no-heading", "column", "no-column", "hidden", "no-ignore", "no-ignore-vcs", "no-ignore-parent", "unrestricted",
	"files", "json", "stats", "trim", "vimgrep", "null", "text", "follow", "no-messages", "no-config", "version", "type-list", "passthru", "crlf", "pretty", "debug", "one-file-system", "byte-offset", "sort-files", "auto-hybrid-regex",
	"glob:", "iglob:", "type:", "type-not:", "max-count:", "max-depth:", "maxdepth:", "max-filesize:", "max-columns:", "max-columns-preview", "after-context:", "before-context:", "context:", "context-separator:", "regexp:", "file:", "color:", "colors:", "sort:", "sortr:", "replace:", "threads:", "encoding:", "engine:", "path-separator:", "regex-size-limit:", "dfa-size-limit:", "ignore-file:", "no-require-git",
];
const rg: Rule = (c) => {
	// `--pre` menjalankan program untuk setiap berkas: tidak ada di daftar, jadi ditanyakan.
	const p = parse(c.args, "iSsnNlcvwxFPUoqHI.uz0apLhVbg:t:T:m:d:A:B:C:e:f:M:r:j:E:", RG_LONG);
	for (const u of p.unknown) unknownOption(c, u);
	if (c.args.some(mayBeOption)) c.ask("unknown", "dynamic_path", undefined, false);
	c.reads(...(p.values.get("f") ?? []), ...(p.values.get("file") ?? []), ...(p.values.get("ignore-file") ?? []));
	const pattern = !p.flags.has("files") && !["e", "f", "regexp", "file"].some((v) => p.values.has(v));
	const roots = pattern ? p.operands.slice(1) : p.operands;
	const dirs: string[] = [];
	for (const f of roots.length ? roots : ["."]) (c.targets(f)?.every((t) => existsSync(t) && statSync(t).isFile()) ? (x: string) => c.reads(x) : (x: string) => dirs.push(x))(f);
	if (!roots.length && c.pipe.stdin) return;
	const silent = ["l", "c", "q", "files", "files-with-matches", "files-without-match", "count", "count-matches", "quiet", "type-list", "version"].some((f) => p.flags.has(f));
	const only = [...(p.values.get("g") ?? []), ...(p.values.get("glob") ?? [])].filter((g) => !g.startsWith("!"));
	const typed = (p.values.get("t") ?? p.values.get("type") ?? []).every((t) => /^(?:ts|js|py|rust|go|java|kotlin|swift|c|cpp|css|html|md|dart|ruby|php|sh|vue|svelte)$/.test(t)) && (p.values.has("t") || p.values.has("type"));
	if (!silent && !typed) searchTree(c, dirs, { hidden: p.flags.has("hidden") || p.flags.has(".") || p.flags.has("u") || p.flags.has("unrestricted"), named: !p.flags.has("I") && !p.flags.has("no-filename") && !p.flags.has("json"), only, follow: p.flags.has("L") || p.flags.has("follow") });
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
	const names = args.flatMap((a, k) => (a === "-name" || a === "-iname" ? [args[k + 1] ?? ""] : []));
	const branches = args.filter((a) => a === "-o" || a === "-or").length + 1;
	if (args.some((a) => a === "!" || a === "-not" || a === "," || a === "-L" || a === "-follow") || names.length < branches || !names.every(safePattern)) return false;
	// `x.ts` bisa saja symlink ke berkas rahasia.
	const extensions = names.map((n) => plainGlob(n).slice(plainGlob(n).lastIndexOf(".")).toLowerCase());
	return !roots.some((r) => c.targets(r)!.some((t) => anyUnder(t, true, (path, e) => e.isSymbolicLink() && extensions.some((x) => e.name.toLowerCase().endsWith(x)) && isSecretPath(linkTarget(path), c.places))));
}

const find: Rule = (c) => {
	const a = c.args;
	for (let i = 0; i < a.length; i++) {
		const x = a[i]!;
		if (mayBeOption(x)) c.ask("unknown", "dynamic_path", x, false);
		else if (FIND_TESTS.test(x)) i++;
		else if (x === "-delete") c.ask("delete", "deletes", "find -delete", false);
		else if (/^-(?:exec|execdir|ok|okdir)$/.test(x)) {
			let end = i + 1;
			while (end < a.length && a[end] !== ";" && !(a[end] === "+" && a[end - 1] === "{}")) end++;
			const found = findIsSafe(c, a) ? UNKNOWN.found : UNKNOWN.output;
			c.inner(a.slice(i + 1, end).map((w) => w.replaceAll("{}", found)));
			i = end;
		} else if (/^[-!(),]/.test(x) && !FIND_FLAGS.test(x) && !/^-O\d$|^-newer/.test(x)) unknownOption(c, x);
	}
};

const fd: Rule = (c) => {
	if (c.args.some((a) => /^(?:-[^-]*[xX]|--exec|--exec-batch)/.test(a) || mayBeOption(a))) c.ask("unknown", "unknown_option", `${c.name} --exec`);
};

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
	if (fromFile || !scripts.every((s) => !isDynamic(s) && sedIsPlain(plainGlob(s)))) c.ask("unknown", "unknown_option", "sed");
	c.reads(...files);
	if (inPlace) c.writes(...files);
};

/** Program awk tanpa isi teks dan regex. Dibaca berurutan, karena `/` bisa berarti bagi dan `"` bisa ada di dalam regex. */
function awkCode(program: string): string | null {
	let out = "";
	for (let i = 0; i < program.length; i++) {
		const c = program[i]!;
		const regex = c === "/" && !/[\w)\]$"]\s*$/.test(out);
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
	const plain = p.unknown.length === 0 && !p.values.has("f") && p.operands.length > 0 && !isDynamic(program) && code !== null && !/\||\bsystem\b|\bgetline\b|\bARG[VC]\b|\bENVIRON\b|\bPROCINFO\b|@|\bprintf?\b[^;}\n]*>/.test(code.replaceAll("||", " "));
	if (!plain) c.ask("unknown", "unknown_option", c.name);
	c.reads(...p.operands.slice(1).filter((o) => !/^[A-Za-z_]\w*=/.test(o)));
};

const jq: Rule = (c) => {
	const env = c.args.some((a) => /\$ENV\b|\benv\b|\$__prog|\bgetpath\(\["env/.test(a));
	if (env) c.ask("secret", "secret_env", "env");
	if (c.name === "yq" && c.args.some((a) => /^(?:-[a-zA-Z]*i|--inplace|-s|--split-exp)/.test(a) || /\bload(?:_\w+)?\(|strenv|envsubst/.test(a))) c.ask("unknown", "unknown_option", "yq");
	reader(c);
};

const sort: Rule = (c) => {
	const p = parse(c.args, "bdfgiMhnRrVcCmsuzk:t:S:T:o:", ["ignore-leading-blanks", "dictionary-order", "ignore-case", "general-numeric-sort", "human-numeric-sort", "numeric-sort", "reverse", "version-sort", "unique", "stable", "zero-terminated", "check", "merge", "random-sort", "month-sort", "key:", "field-separator:", "output:", "parallel:", "sort:"]);
	for (const u of p.unknown) unknownOption(c, u);
	if (c.args.some(mayBeOption)) c.ask("unknown", "dynamic_path", undefined, false);
	c.reads(...p.operands);
	c.writes(...(p.values.get("o") ?? []), ...(p.values.get("output") ?? []), ...(p.values.get("T") ?? []));
};

/** Berkas kedua adalah tujuan, bukan sumber. */
const readThenWrite: Rule = (c) => {
	const files = c.args.filter((a) => !a.startsWith("-") && !/^\d+$/.test(a));
	c.reads(...files.slice(0, 1));
	c.writes(...files.slice(1));
};

const archive =
	(list: (args: string[]) => boolean): Rule =>
	(c) => {
		if (list(c.args)) reader(c);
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

const copy: Rule = (c) => {
	const p = parse(c.args, "rRfinpavuTHLPdlsxt:S:", ["recursive", "force", "interactive", "no-clobber", "verbose", "archive", "update", "no-target-directory", "preserve", "dereference", "no-dereference", "parents", "backup", "target-directory:"]);
	for (const u of p.unknown) unknownOption(c, u);
	const into = p.values.get("t") ?? p.values.get("target-directory");
	const from = into ? p.operands : p.operands.slice(0, -1);
	const to = into ?? p.operands.slice(-1);
	if (!from.length || !to.length) return c.ask("unknown", "unknown_option", c.name);
	c.writes(...to);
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
	c.writes(to);
	for (const from of p.operands.length > 1 ? p.operands.slice(0, -1) : p.operands) {
		// Sasaran symlink relatif dibaca dari folder tempat link-nya, jadi hanya bentuk yang jelas tetap di dalam yang lolos.
		if (!c.insideProject(from) || plainGlob(from).split("/").includes("..")) c.ask("outside", "outside_write", from);
		else c.reads(from);
	}
};

const chmod: Rule = (c) => {
	// Titik simpan tidak mengembalikan izin berkas.
	if (c.args.some((a) => /^-[a-zA-Z]*R|^--recursive/.test(a))) unknownOption(c, "-R");
	const operands = c.args.filter((a) => !/^-(?:[RvfchHLP]+$|-)/.test(a));
	c.writes(...operands.slice(c.args.some((a) => a.startsWith("--reference")) ? 0 : 1));
};

const remove: Rule = (c) => {
	c.ask("delete", "deletes", c.args.filter((a) => !a.startsWith("-")).map(plainGlob).join(" "), false);
	c.writes(...c.args.filter((a) => !a.startsWith("-")));
};

// --- pembungkus ------------------------------------------------------------------------------------------------------------------

const wrap =
	(short: string, long: string[], skip = 0): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		const p = parse(c.args, short, long, { permute: false });
		for (const u of p.unknown) unknownOption(c, u);
		const inner = p.operands.slice(skip);
		if (inner.length) c.inner(inner);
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
	const p = parse(c.args, "0rtpxI:n:P:L:d:s:E:a:J:R:", ["null", "no-run-if-empty", "max-args:", "max-procs:", "max-lines:", "delimiter:", "replace:", "arg-file:", "verbose"], { permute: false });
	for (const u of p.unknown) unknownOption(c, u);
	c.reads(...(p.values.get("a") ?? []), ...(p.values.get("arg-file") ?? []));
	const inner = p.operands.length ? p.operands : ["echo"];
	const before = c.pipe.before;
	const source = before[0];
	let found: string = UNKNOWN.output;
	if (source?.t === "simple" && before.slice(1).every((x) => ["head", "tail", "sort", "uniq"].includes(nameOf(x)))) {
		const args = source.words.slice(1).map((w) => w.parts.map((x) => (x.t === "text" ? x.v : UNKNOWN.output)).join(""));
		if (nameOf(source) === "find" && findIsSafe(c, args)) found = UNKNOWN.found;
		// `git ls-files '*.ts'`: aturan yang sama dengan `find . -name '*.ts'`.
		if (nameOf(source) === "git" && args[0] === "ls-files" && args.length > 1 && args.slice(1).every((a) => !a.startsWith("-")) && findIsSafe(c, args.slice(1).flatMap((a, i) => (i ? ["-o", "-name", a] : ["-name", a])))) found = UNKNOWN.found;
	}
	const hole = p.values.get("I")?.[0] ?? p.values.get("J")?.[0] ?? p.values.get("replace")?.[0];
	c.inner(hole ? inner.map((a) => a.replaceAll(hole, found)) : [...inner, found]);
};

// --- menjalankan kode ----------------------------------------------------------------------------------------------------------------

const runsScript = (c: Invocation, file: string) => {
	if (file === "/dev/fd/63" || file === "/dev/stdin") return c.ask("install", "runs_stdin", c.name, false);
	if (!c.insideProject(file)) c.ask("install", "remote_code", file);
	else c.ask("project", "runs_script", file);
};

const shell: Rule = (c) => {
	if (onlyVersion(c.args)) return;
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
		if (kind === "node" && (a[0] === "--test" || a[0] === "--check" || a[0] === "-c")) return a[0] === "--test" ? c.ask("project", "runs_project", "node --test") : c.reads(...a.slice(1));
		for (const x of a) {
			if (!x.startsWith("-") || x === "-") break;
			if (inline?.test(x)) return c.ask("unknown", "runs_inline", c.name, false);
		}
		const file = a.find((x) => !x.startsWith("-") || x === "-");
		if (file === undefined || file === "-") return c.ask("unknown", c.pipe.stdin ? "runs_stdin" : "runs_inline", c.name, false);
		runsScript(c, file);
	};

const pythonModule = (c: Invocation, [module, ...rest]: string[]): void => {
	if (module === "pip" || module === "pipx") return c.inner([module, ...rest]);
	if (module === "json.tool") {
		const files = rest.filter((a) => !a.startsWith("-"));
		c.reads(...files.slice(0, 1));
		return c.writes(...files.slice(1));
	}
	if (module === "venv") return c.writes(...rest.filter((a) => !a.startsWith("-")));
	if (module === undefined || isDynamic(module)) return c.ask("unknown", "dynamic_command", undefined, false);
	c.ask("project", "runs_project", `python -m ${module}`);
};

/** Alat tes, build, dan lint: menjalankan kode atau setelan dari proyek, jadi disetujui sekali per proyek. */
const projectTool: Rule = (c) => {
	if (onlyVersion(c.args)) return;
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
}
/** Aturan untuk alat dengan subperintah. Setiap nilai adalah pola untuk subperintah pertama. */
function verbs(v: Verbs, extra?: (c: Invocation, sub: string, rest: string[]) => boolean): Rule {
	const is = (p: string | undefined, sub: string) => p !== undefined && new RegExp(`^(?:${p})$`).test(sub);
	return (c) => {
		if (onlyVersion(c.args) || (SHORT_VERSION.test(c.name) && c.args.length === 1 && c.args[0] === "-v")) return;
		const sub = c.args[0];
		if (sub === undefined || sub.startsWith("-") || isDynamic(sub)) {
			if (extra?.(c, sub ?? "", c.args.slice(1))) return;
			return c.ask("unknown", "unknown_command", c.name, sub === undefined || !isDynamic(sub));
		}
		const rest = c.args.slice(1);
		if (extra?.(c, sub, rest)) return;
		const label = `${c.name} ${sub}`;
		if (is(v.read, sub)) return;
		if (is(v.write, sub)) {
			c.writes(...rest.filter((a) => !a.startsWith("-")));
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

const npm = verbs(
	{
		read: "ls|list|ll|la|view|info|show|outdated|why|explain|root|prefix|bin|search|help|ping|licenses|doctor|fund|query",
		project: "test|t|tst|start|stop|restart|build|dev|lint|typecheck|format|check|bench",
		install: "install|i|in|ci|add|a|update|up|upgrade|dedupe|ddp|rebuild|rb|link|ln|exec|x|dlx|create|init|remove|rm|uninstall|un|unlink|prune|import|approve-builds|patch|audit-fix|set|self-update|global",
		publish: "publish|unpublish|deprecate|dist-tag|owner|access|version|token|login|logout|adduser|star|team|org|hook|profile|trust",
	},
	(c, sub, rest) => {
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
		if (sub === "audit" && !rest.some((a) => a === "fix" || a === "--fix")) return true;
		if (sub === "pack" && rest.includes("--dry-run")) return true;
		if (sub === "config" || sub === "c" || sub === "get") {
			const key = sub === "get" ? rest[0] : rest[1];
			if ((sub === "get" || rest[0] === "get") && key && !/auth|token|password|email|cert|^key/i.test(key)) return true;
			c.ask("secret", "secret_read", `${c.name} ${sub}`);
			return true;
		}
		// `yarn` tanpa argumen memasang; `yarn <skrip>`, `bun <berkas>`, dan `pnpm <skrip>` menjalankan skrip proyek.
		if (sub === "" && (c.name === "yarn" || c.name === "bun")) {
			c.ask("install", "installs", c.name);
			return true;
		}
		if (c.name !== "npm" && /^[\w:./-]+$/.test(sub) && packageScripts(c.project)?.[sub] !== undefined) {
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

export function packageScripts(project: string): Record<string, string> | undefined {
	try {
		const scripts = JSON.parse(readFileSync(join(project, "package.json"), "utf8"))?.scripts;
		return scripts && typeof scripts === "object" ? scripts : undefined;
	} catch {
		return undefined;
	}
}

const PIP: Verbs = { read: "list|show|freeze|check|search|help|debug|inspect|index", install: "install|uninstall|download|wheel|cache|sync|compile|run|runpip|upgrade|inject|ensurepath", system: "config" };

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
const has = (args: string[], ...names: string[]) => args.some((a) => names.some((n) => a === n || (n.startsWith("--") ? a.startsWith(`${n}=`) : /^-[A-Za-z]+$/.test(a) && a.includes(n.slice(1)))));

/** Opsi yang membuat perintah git baca menjalankan program atau menulis berkas. */
// Git menerima singkatan opsi (`--outpu=x`), jadi yang dicocokkan awalannya.
const GIT_UNSAFE_READ = /^(?:--ou|--ext|--no-ind|--open|--upl|--rec|--exec-|-O)/;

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
		if (!has(a, "-n", "--dry-run")) c.ask("delete", "deletes", "git clean", false);
	},
	rm: (c, a) => (has(a, "--cached") ? c.changesProject() : c.ask("delete", "deletes", "git rm", false)),
	commit: (c, a) => {
		if (has(a, "--amend")) gitDiscards(c, "commit --amend");
		c.reads(...parse(a.filter((x) => /^(?:-F|--file)/.test(x)), "F:", ["file:"]).operands);
		const file = a[a.findIndex((x) => x === "-F" || x === "--file") + 1];
		if (a.some((x) => x === "-F" || x === "--file") && file) c.reads(file);
		c.changesProject();
	},
	push: (c, a) => {
		if (has(a, "-n", "--dry-run")) return;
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
		if (a.length === 0 || /^(?:-v|--verbose|show|get-url)$/.test(a[0]!)) return;
		c.ask("unknown", "git_config", `git remote ${plainGlob(a[0]!)}`);
	},
	config: (c, a) => {
		const p = parse(a, "z", ["local", "get", "get-all", "type:", "bool", "int", "default:", "global", "system"]);
		const keys = p.operands[0] === "get" ? p.operands.slice(1) : p.operands;
		const key = keys[0];
		if (p.unknown.length || !key || !plainRef(key) || /extraheader|credential|token|password|insteadof/i.test(key)) return c.ask("secret", "secret_read", "git config");
		if (keys.length === 1) return;
		if (p.flags.has("global") || p.flags.has("system")) return c.ask("outside", "outside_write", "git config --global");
		// Hanya kunci yang isinya sekadar data. `alias.*`, `core.*`, `filter.*`, dan lainnya bisa berisi program.
		if (/^(?:user\.(?:name|email)|init\.defaultbranch|pull\.(?:rebase|ff)|push\.default|branch\.[\w./-]+\.(?:remote|merge|rebase))$/i.test(key)) return c.changesProject();
		c.ask("unknown", "git_config", `git config ${key}`);
	},
	show: (c, a) => {
		// `git show HEAD:.env`
		for (const x of a) {
			const file = /^[^:]*:(.+)$/.exec(plainGlob(x))?.[1];
			if (file && isSecretName(file.split("/").at(-1)!)) c.ask("secret", "secret_read", file);
			if (isDynamic(x)) c.ask("unknown", "dynamic_path", x, false);
		}
	},
	grep: (c, a) => {
		if (a.some((x) => /^-[a-zA-Z]*O/.test(x))) unknownOption(c, "grep -O");
		c.searchesFiles();
		if (has(a, "-h", "--no-filename") || !c.pipe.after.every((x) => KEEPS_LINES.has(nameOf(x)))) searchTree(c, ["."], { hidden: true, named: false });
	},
	fetch: (c, a) => {
		if (!a.filter((x) => !x.startsWith("-")).slice(0, 1).every(plainRemote)) c.ask("network", "network", "git fetch");
	},
	pull: (c, a) => {
		c.changesProject();
		if (!a.filter((x) => !x.startsWith("-")).slice(0, 1).every(plainRemote)) c.ask("network", "network", "git pull");
	},
	rebase: (c, a) => (has(a, "-x", "--exec", "-i", "--interactive", "--strategy", "-s") ? c.ask("unknown", "unknown_option", "git rebase --exec") : c.changesProject()),
	worktree: (c, a) => {
		if (a[0] === "list") return;
		if (a[0] === "add") return c.writes(...a.slice(1).filter((x) => !x.startsWith("-")).slice(0, 1));
		c.ask("delete", "deletes", `git worktree ${plainGlob(a[0] ?? "")}`, false);
	},
	submodule: (c, a) => (a[0] === undefined || a[0] === "status" || a[0] === "summary" ? undefined : c.ask("install", "installs", `git submodule ${plainGlob(a[0])}`)),
	clone: (c) => c.ask("install", "installs", "git clone"),
	bisect: (c, a) => (a[0] === "run" ? c.ask("project", "runs_project", "git bisect run") : c.changesProject()),
	reflog: (c, a) => (/^(?:expire|delete|drop)$/.test(a[0] ?? "") ? gitDiscards(c, `reflog ${a[0]}`) : undefined),
	notes: (c, a) => (a[0] === undefined || a[0] === "list" || a[0] === "show" ? undefined : c.changesProject()),
	apply: (c, a) => {
		if (has(a, "--unsafe-paths")) unknownOption(c, "--unsafe-paths");
		c.reads(...a.filter((x) => !x.startsWith("-")));
		if (!has(a, "--check", "--stat")) c.changesProject();
	},
};
const GIT_READ = /^(?:status|diff|log|rev-parse|rev-list|blame|annotate|ls-files|ls-tree|describe|shortlog|show-ref|show-branch|for-each-ref|merge-base|cat-file|name-rev|diff-tree|diff-index|diff-files|whatchanged|cherry|count-objects|check-ignore|check-attr|symbolic-ref|var|version|help|range-diff|verify-commit|verify-tag|fsck|stripspace)$/;
const GIT_LOCAL = /^(?:add|stage|mv|merge|cherry-pick|revert|am|update-index|write-tree)$/;

const git: Rule = (c) => {
	let i = 0;
	let at: Invocation | null = c;
	for (; i < c.args.length && c.args[i]!.startsWith("-"); i++) {
		const a = c.args[i]!;
		if (a === "-C") at = at?.at(c.args[++i] ?? "") ?? null;
		else if (/^(?:--no-pager|-P|--no-optional-locks|--literal-pathspecs|--no-replace-objects)$/.test(a)) continue;
		else if (/^(?:--version|--help|-v|-h)$/.test(a)) return;
		// `-c alias.x=!perintah`, `--exec-path`, `--git-dir`: menentukan program apa yang dijalankan git.
		else return c.ask("unknown", "git_config", `git ${plainGlob(a)}`);
	}
	if (!at) return c.ask("unknown", "dynamic_path", "git -C", false);
	const sub = c.args[i];
	const args = c.args.slice(i + 1);
	if (sub === undefined) return;
	if (isDynamic(sub)) return c.ask("unknown", "dynamic_command", undefined, false);
	if (args.some((a) => GIT_UNSAFE_READ.test(a)) || (args.some(mayBeOption) && !args.includes("--") && sub !== "commit")) return c.ask("unknown", "unknown_option", `git ${sub}`);
	const outside = !at.insideProject(".");
	if (Object.hasOwn(GIT, sub)) {
		if (outside && !/^(?:show|remote|config|grep|reflog|clean)$/.test(sub)) c.ask("outside", "outside_write", `git -C`);
		return GIT[sub]!(at, args);
	}
	if (GIT_READ.test(sub)) {
		// `git diff .env`, `git log -p -- .env`
		at.reads(...args.filter((a) => !a.startsWith("-") && !isDynamic(a) && at.exists(a)));
		if (sub === "symbolic-ref" && args.filter((a) => !a.startsWith("-")).length > 1) c.changesProject();
		if (sub === "cat-file") GIT.show!(at, args);
		return;
	}
	if (GIT_LOCAL.test(sub)) {
		if (outside) c.ask("outside", "outside_write", "git -C");
		if (has(args, "--exec", "--strategy")) unknownOption(c, sub);
		return c.changesProject();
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
	const words = withoutTarget(c.args, /^(?:-R|--repo)$/).filter((a) => !a.startsWith("-"));
	const pair = words.slice(0, 2).map(plainGlob).join(" ");
	if (words[0] === "auth" && (words[1] === "token" || has(c.args, "--show-token", "-t"))) return c.ask("secret", "secret_read", "gh auth token");
	if (GH_READ.test(pair) && !has(c.args, "--web")) return;
	if (words[0] === "api") {
		const method = /(?:-X|--method)[= ]?(\w+)/.exec(c.args.join(" "))?.[1]?.toUpperCase();
		const sends = has(c.args, "-f", "-F", "--field", "--raw-field", "--input");
		if ((method === undefined && !sends) || method === "GET") return;
		return method === "DELETE" ? c.ask("delete", "deletes", "gh api -X DELETE", false) : c.ask("publish", "publishes", "gh api");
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
	c.reads(...get("T", "upload-file", "K", "E"), ...get("w", "write-out").filter((w) => w.startsWith("@")).map((w) => w.slice(1)));
	c.writes(...get("o", "output"), ...get("c"));
	if (p.flags.has("O") || p.flags.has("remote-name")) c.changesProject();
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
	if (compose && /^(?:logs|ps|ls|images|top|port|version)$/.test(withoutTarget(compose, /^(?:-f|--file|-p|--project-name|--profile)$/)[0] ?? "")) return;
	if (c.args[0]?.startsWith("-") !== true && (DOCKER_READ.test(words[0] ?? "") || DOCKER_READ.test(words.slice(0, 2).join(" ")))) return;
	c.ask("infra", "infra", `${c.name} ${words.slice(0, 2).map(plainGlob).join(" ")}`.trim(), false);
};

/** Alat sistem yang boleh dipakai untuk melihat keadaan; selain [look] ditanyakan. */
const reads =
	(look: RegExp, always = false): Rule =>
	(c) => {
		if (onlyVersion(c.args) || (!c.args.some(isDynamic) && look.test(c.args.map(plainGlob).join(" ")))) return;
		c.ask("system", "system", c.name, always);
	};

const infra =
	(read: RegExp, target?: RegExp): Rule =>
	(c) => {
		if (onlyVersion(c.args)) return;
		const words = (target ? withoutTarget(c.args, target) : c.args).map(plainGlob).join(" ");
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
	c.ask("system", "processes", c.args.map(plainGlob).join(" ").replace(/[\ue004-\ue006]/g, "…") || c.name, c.name === "kill" ? false : true);
};

const ps: Rule = (c) => {
	// `ps e` dan `ps eww` menampilkan environment setiap proses.
	if (c.args.some((a) => /^[a-z]*e[a-z]*$/i.test(a) && !a.startsWith("-")) || c.args.some((a) => /^-[A-Za-z]*E/.test(a))) c.ask("secret", "secret_env", "ps e");
};

const exportRule: Rule = (c) => {
	if (!c.args.length || c.args.every((a) => /^-[pfx]+$/.test(a))) return c.ask("secret", "secret_env", c.name, false);
	const values: Record<string, string> = {};
	for (const a of c.args.filter((x) => !/^-[xrg]+$/.test(x))) {
		const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(a);
		// Ekspor mengubah environment perintah-perintah berikutnya di baris yang sama.
		if (m) values[m[1]!] = plainGlob(m[2]!);
		else if (!/^[A-Za-z_]\w*$/.test(a)) return c.ask("unknown", "unknown_option", c.name, false);
	}
	c.sets(values);
};

const read: Rule = (c) => {
	const p = parse(c.args, "rsea:d:n:N:p:t:u:i:");
	if (p.unknown.length || p.values.has("a") || p.operands.some((n) => !/^[A-Za-z_]\w*$/.test(n))) return c.ask("unknown", "unknown_option", "read");
	c.sets(Object.fromEntries((p.operands.length ? p.operands : ["REPLY"]).map((n) => [n, UNKNOWN.output])));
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
};

const printf: Rule = (c) => {
	if (c.args[0]?.startsWith("-v")) c.ask("unknown", "unknown_option", "printf -v");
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
	...table(ok, ": true false echo pwd ls dir dirname basename realpath readlink df which whereis type whoami id groups uname uptime free nproc arch seq sleep cal tty locale sw_vers lscpu lsblk pgrep wait jobs break continue exit return shift tput clear getconf stat"),
	man: (c) => (c.args.every((a) => /^[\w.+-]+$/.test(a) && (!a.startsWith("-") || /^-[kf]$/.test(a))) ? undefined : c.ask("unknown", "unknown_option", "man")),
	// Mengubah arti perintah berikutnya, atau menunda perintah lain.
	...table(asks("unknown", "runs_inline", false), "alias unalias trap shopt enable hash bind complete mapfile readarray let"),
	...table(reader, "cat head tail nl tac rev cut paste join comm cmp fold fmt pr expand unexpand od hexdump hd strings column md5 md5sum sha1sum sha224sum sha256sum sha384sum sha512sum shasum b2sum cksum sum base64 base32 zcat gzcat bzcat xzcat zstdcat tr look tsort numfmt zipinfo"),
	// Hanya jumlah yang keluar, bukan isi berkasnya.
	wc: (c) => (c.args.some((a) => a.startsWith("--f")) ? unknownOption(c, "--files0-from") : undefined),
	printf,
	"[": testRule,
	test: testRule,
	hostname: (c) => (c.args.every((a) => /^-[fsidAIy]+$/.test(a)) ? undefined : c.ask("system", "system", "hostname", false)),
	diff: diffRule,
	date: readsOption("f", ["file"], "dIrs", (c) => (c.args.some((a) => /^-s|^--s/.test(a)) || c.args.some((a, i) => /^\d+$/.test(a) && !/^-[drvjf]/.test(c.args[i - 1] ?? "")) ? c.ask("system", "system", "date", false) : undefined)),
	file: readsOption("f", ["files-from"], "mFeP", readsOption("m", ["magic-file"], "fFeP")),
	du: readsOption("\0", ["files0-from"]),
	command: (c) => (/^-[vV]$/.test(c.args[0] ?? "") ? undefined : wrap("p", [])(c)),
	builtin: wrap("", []),
	exec: wrap("", []),
	time: wrap("plv", ["verbose", "portability"]),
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
	unset: (c) => (c.args.every((a) => /^(?:-[vf]|[A-Za-z_]\w*)$/.test(a)) ? c.sets(Object.fromEntries(c.args.filter((a) => !a.startsWith("-")).map((n) => [n, ""]))) : c.ask("unknown", "unknown_option", "unset")),
	read,
	cd,
	set: setRule,
	printenv: (c) => (c.args.length && c.args.every((a) => /^(?:HOME|PATH|USER|SHELL|LANG|PWD|TERM|NODE_ENV|CI|TZ|LC_\w+)$/.test(a)) ? undefined : c.ask("secret", "secret_env", c.args[0] ?? "printenv", false)),
	ps,
	...table(kill, "kill killall pkill"),
	lsof: (c) => (c.args.some((a) => /^-[a-zA-Z]*[+DX]/.test(a)) ? unknownOption(c, "lsof") : undefined),
	ss: (c) => (c.args.some((a) => /^-[a-zA-Z]*K|^--kill/.test(a)) ? c.ask("system", "processes", "ss -K", false) : undefined),
	netstat: ok,
	top: (c) => (c.args.some((a) => /^-[bl]/.test(a)) ? undefined : c.ask("unknown", "unknown_command", "top")),

	grep, egrep: grep, fgrep: grep, zgrep: grep,
	rg,
	find,
	fd, fdfind: fd,
	tree: (c) => (c.args.some((a) => /^-[a-zA-Z]*[oR]/.test(a)) ? unknownOption(c, "-o") : undefined),
	sed, gsed: sed,
	awk, gawk: awk, mawk: awk, nawk: awk,
	jq, yq: jq,
	sort, gsort: sort,
	uniq: readThenWrite,
	xxd: readThenWrite,
	tar: archive((a) => /^(?:-?[fvzjJaO]*t[fvzjJaO]*|--list)$/.test(a[0] ?? "") && a.slice(1).every((x) => !x.includes(":") && (!x.startsWith("-") || /^-[fvzjJaC]+$|^--(?:file|gzip|bzip2|xz|zstd|verbose|wildcards)(?:=|$)/.test(x)))),
	unzip: archive((a) => /^-(?:l|lv|v|lq|Z1?)$/.test(a[0] ?? "")),
	bat: (c) => (c.args.some((a) => /^--?(?:pager|paging|config|generate|diagnostic)/.test(a) && a !== "--paging=never") ? unknownOption(c, "--pager") : reader(c)),
	less: (c) => (c.args.some((a) => /^[+]|^-[a-zA-Z]*[okOKT]|^--/.test(a)) ? unknownOption(c, c.name) : reader(c)),
	more: (c) => (c.args.some((a) => /^[+-]/.test(a)) ? unknownOption(c, c.name) : reader(c)),

	mkdir,
	touch,
	cp: copy, mv: copy,
	ln: link,
	chmod,
	tee: writer,
	truncate: (c) => c.writes(...parse(c.args, "s:cor:", ["size:", "no-create", "reference:"]).operands),
	...table(remove, "rm rmdir unlink shred srm trash"),

	...table(shell, "sh bash zsh dash ksh ash fish"),
	eval: (c) => (c.args.some(isDynamic) || !c.args.length ? c.ask("unknown", "runs_inline", "eval", false) : c.shell(c.args.map(plainGlob).join(" "))),
	source: (c) => runsScript(c, c.args[0] ?? ""),
	".": (c) => runsScript(c, c.args[0] ?? ""),
	...table(interpreter("python"), "python python2 python3 python3.10 python3.11 python3.12 python3.13 python3.14 pypy3"),
	...table(interpreter("node"), "node nodejs tsx ts-node"),
	deno: verbs({ read: "info|doc|types|lint", project: "test|task|check|bench|run", write: "fmt", install: "install|add|remove|cache|upgrade|x", publish: "publish|deploy" }),
	perl: interpreter("perl"),
	ruby: interpreter("ruby"),
	php: interpreter("php"),
	lua: interpreter("node"),
	Rscript: interpreter("node"),
	...table(npx, "npx bunx pnpx uvx pipx"),

	...table(npm, "npm pnpm yarn bun"),
	...table(verbs(PIP), "pip pip3"),
	uv: verbs({ read: "tree|version|help", project: "run|build", install: "add|remove|sync|lock|pip|tool|python|venv|init|self", publish: "publish" }),
	poetry: verbs({ read: "show|check|about|list|search|help", project: "run|build", install: "install|add|remove|update|lock|init|new|self|env", publish: "publish", system: "config" }),
	pipenv: verbs({ read: "graph|check|verify", project: "run", install: "install|uninstall|update|lock|sync|shell|clean" }),
	conda: verbs({ read: "list|info|search", install: "install|create|update|remove|env|activate|clean", project: "run", system: "config" }),
	gem: verbs({ read: "list|search|info|environment|outdated|help", install: "install|uninstall|update|cleanup", publish: "push|yank|owner|signin" }),
	bundle: verbs({ read: "list|show|info|outdated|check|platform", project: "exec", install: "install|update|add|remove|lock|clean", system: "config" }),
	composer: verbs({ read: "show|info|outdated|validate|licenses|why|depends|status|diagnose", project: "test|run-script|run|exec|dump-autoload", install: "install|update|require|remove|create-project|global|self-update", system: "config" }),
	cargo: verbs({ read: "tree|metadata|search|info|help|locate-project|pkgid|verify-project", project: "check|c|build|b|test|t|run|r|clippy|bench|doc|d|nextest|miri", write: "fmt", install: "add|remove|rm|update|install|uninstall|fetch|init|new|vendor|generate-lockfile", publish: "publish|yank|login|logout|owner|package", delete: "clean" }),
	go: verbs({ read: "version|list|doc|help", project: "build|test|vet|run|generate|tool", write: "fmt|fix", install: "get|install|mod|work", delete: "clean" }, (c, sub, rest) => {
		if (rest.some((a) => /^--?(?:toolexec|exec|overlay|modfile|C)\b/.test(a))) {
			unknownOption(c, `${sub} -toolexec`);
			return true;
		}
		if (sub === "env" && !rest.some((a) => /^-[wu]/.test(a))) return true;
		return sub === "mod" && /^(?:graph|why|verify)$/.test(rest[0] ?? "");
	}),
	flutter: verbs({ read: "doctor|devices|--version|help", project: "test|analyze|build|run|drive|gen-l10n", install: "pub|create|upgrade|downgrade|precache|install|config", delete: "clean" }),
	dart: verbs({ read: "info|help", project: "test|analyze|run|compile|fix|doc", write: "format", install: "pub|create" }),
	dotnet: verbs({ read: "list|help|--info|--list-sdks", project: "build|test|run|watch|msbuild|vstest", write: "format", install: "add|remove|restore|new|tool|workload", publish: "nuget|publish|pack", delete: "clean" }),
	swift: verbs({ read: "--version|help", project: "build|test|run", install: "package" }),
	rustup: verbs({ read: "show|which|help|check", install: ".*" }),
	...table(verbs({ read: "list|ls|info|search|deps|leaves|outdated|config|doctor|--version|--prefix|desc|home", install: "install|reinstall|upgrade|update|uninstall|remove|tap|untap|cleanup|autoremove|link|unlink|cask|bundle|pin", system: "services" }), "brew port"),
	...table(verbs({ read: "list|show|search|policy|depends|info|query|repolist|provides", system: ".*" }), "apt apt-get apt-cache dnf yum zypper pacman apk pkg snap flatpak nix"),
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
	kubectl: infra(/^(?:get (?!secrets?\b|all\b|-|configmaps?\b|cm\b)[\w./-]+(?: (?:-A|-w|--all-namespaces|-n [\w-]+|-o wide|[\w.-]+))*|version.*|config current-context|cluster-info|api-resources|explain .*|logs(?: (?:-f|-p|--previous|--timestamps|--tail[= ]-?\d+|--since[= ]\w+|-[cl] [\w=,./-]+|[\w./-]+))+)$/, /^(?:-n|--namespace|--context)$/),
	helm: infra(/^(?:list|ls|status|history|version|lint|template|search)\b/),
	terraform: infra(/^(?:version|validate|fmt -check.*|providers)$/),
	tofu: infra(/^(?:version|validate|fmt -check.*|providers)$/),
	...table(infra(/^$/), "aws gcloud az doctl pulumi ansible ansible-playbook ansible-vault vagrant packer eksctl minikube kind k3d oc nomad consul vault cdk sam serverless sls supabase planetscale pscale mongorestore mongodump pg_dump pg_restore mysqldump createdb dropdb"),
	...table(database, "psql mysql mariadb sqlite3 redis-cli mongosh mongo cqlsh clickhouse-client duckdb sqlcmd usql"),

	// Layanan, perangkat, dan kunci milik pengguna: agent yang bisa memakainya bisa menyetujui permintaannya sendiri.
	...table(reads(/^(?:help|balance|saldo|models?|doctor|policy check .*)$/), "griphub"),
	systemctl: reads(/^(?:--(?:user|no-pager|all|failed|plain) )*(?:status|is-active|is-enabled|is-failed|is-system-running|list-units|list-timers|list-unit-files|list-dependencies)\b/),
	service: reads(/^(?:[\w@.-]+ status|--status-all)$/),
	crontab: reads(/^-l$/),
	journalctl: reads(/^(?!.*(?:--(?:vacuum|rotate|flush|sync|relinquish|smart-relinquish|setup-keys|update-catalog|cursor-file)|\ue004|\ue005|\ue006))/, true),
	...table(asks("system", "system", false), "sudo doas su pkexec runas at batch launchctl shutdown reboot halt poweroff mount umount mkfs fdisk parted diskutil dd iptables nft ufw firewall-cmd useradd userdel usermod groupadd passwd chpasswd visudo chown chgrp chattr setfacl setcap sysctl modprobe insmod rmmod swapoff losetup update-alternatives ldconfig osascript defaults tccutil xattr spctl csrutil scutil networksetup pmset nvram softwareupdate open xdg-open automator shortcuts loginctl hostnamectl timedatectl chroot unshare nsenter gdb strace ltrace dtrace"),
	...table(asks("secret", "secret_read", false), "security pbpaste xclip xsel wl-paste secret-tool pass op bw gpg age ssh-add ssh-keygen keyctl history"),
	dmesg: asks("system", "system"),
};
