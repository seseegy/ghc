/** Daftar, pencarian nama, dan pencarian isi berkas proyek. Menghormati `.gitignore` tanpa butuh `rg` atau `fd`. */

import { spawn } from "node:child_process";
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";

/** Folder yang isinya bisa dibuat ulang atau bukan milik proyek. Dilewati saat mencari dan saat membuat titik simpan. */
export const HEAVY = new Set([
	"node_modules", ".git", ".hg", ".svn", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".tox", ".gradle", ".dart_tool",
	".next", ".nuxt", ".turbo", ".cache", ".parcel-cache", "target", "build", "dist", "out", "coverage", "Pods", "DerivedData", ".terraform",
]);

export interface GitResult {
	code: number;
	out: Buffer;
	err: string;
}

/** git tanpa setelan pengguna yang bisa menjalankan program lain (hook, fsmonitor, pager, filter). */
export function git(args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; input?: string | Buffer; timeoutMs?: number; maxBytes?: number; /** Ikuti setelan git milik pengguna, misalnya daftar abaikan globalnya. */ userConfig?: boolean }): Promise<GitResult> {
	return new Promise((done) => {
		const base: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
		const child = spawn("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotepath=false", ...args], {
			cwd: opts.cwd,
			env: { ...base, ...(!opts.userConfig && { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C", ...opts.env },
			stdio: ["pipe", "pipe", "pipe"],
		});
		const chunks: Buffer[] = [];
		let size = 0;
		let err = "";
		let ended = false;
		const finish = (code: number) => {
			if (ended) return;
			ended = true;
			clearTimeout(timer);
			done({ code, out: Buffer.concat(chunks), err: err.trim() });
		};
		const timer = setTimeout(() => {
			err += "timeout";
			child.kill("SIGKILL");
			finish(124);
		}, opts.timeoutMs ?? 120_000);
		child.stdout.on("data", (c: Buffer) => {
			size += c.length;
			if (size > (opts.maxBytes ?? 512 * 1024 * 1024)) {
				err += "output too large";
				child.kill("SIGKILL");
				finish(125);
			} else chunks.push(c);
		});
		child.stderr.on("data", (c) => {
			if (err.length < 4000) err += c;
		});
		child.on("error", (e) => {
			err = (e as NodeJS.ErrnoException).code === "ENOENT" ? "git not found" : String(e.message);
			finish(127);
		});
		child.on("close", (code) => finish(code ?? 1));
		child.stdin.on("error", () => {});
		child.stdin.end(opts.input ?? "");
	});
}

export const splitZ = (b: Buffer): string[] => b.toString("utf8").split("\0").filter(Boolean);

const heavy = (path: string) => path.split("/").some((p) => HEAVY.has(p));

function walk(root: string, cap: number): { files: string[]; more: boolean } {
	const files: string[] = [];
	const queue = [""];
	for (let i = 0; i < queue.length; i++) {
		const at = queue[i]!;
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(join(root, at), { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			const path = at ? `${at}/${e.name}` : e.name;
			if (e.isDirectory()) {
				if (!HEAVY.has(e.name)) queue.push(path);
			} else {
				files.push(path);
				if (files.length >= cap) return { files, more: true };
			}
		}
	}
	return { files, more: false };
}

export interface FileList {
	files: string[];
	/** Ada lebih banyak berkas daripada yang disebut. */
	more: boolean;
}

/** Berkas proyek relatif ke [project]: menurut git bila bisa, selain itu dengan menelusuri folder. */
export async function listFiles(project: string, cap = 50_000): Promise<FileList> {
	const r = await git(["ls-files", "-co", "--exclude-standard", "-z", "--deduplicate"], { cwd: project, timeoutMs: 15_000, maxBytes: 64 * 1024 * 1024 });
	if (r.code !== 0) return walk(project, cap);
	const files = splitZ(r.out).filter((f) => !f.endsWith("/") && !heavy(f));
	return { files: files.slice(0, cap), more: files.length > cap };
}

/** Repo git di bawah [root], paling dalam tiga tingkat, tanpa folder tersembunyi. Untuk chat yang dibuka di folder rumah atau folder kumpulan proyek. */
export function gitProjects(root: string, max = 20): string[] {
	const found: string[] = [];
	const queue = [""];
	const until = Date.now() + 300;
	for (let i = 0; i < queue.length && i < 1_500 && Date.now() < until; i++) {
		const at = queue[i]!;
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(join(root, at), { withFileTypes: true });
		} catch {
			continue;
		}
		if (entries.some((e) => e.name === ".git")) {
			// Foldernya sendiri sudah sebuah proyek: tidak ada yang perlu didaftar.
			if (!at) return [];
			found.push(at);
			continue;
		}
		if (at.split("/").length >= 3) continue;
		for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && !HEAVY.has(e.name)) queue.push(at ? `${at}/${e.name}` : e.name);
	}
	return found.sort().slice(0, max);
}

// --- mencari nama ---------------------------------------------------------------------------------------------------

/** Skor kecocokan; lebih kecil lebih baik, null berarti tidak cocok. */
export function matchPath(query: string, path: string): number | null {
	if (!query) return path.split("/").length * 10 + path.length / 100;
	const q = query.toLowerCase();
	const p = path.toLowerCase();
	const name = p.slice(p.lastIndexOf("/") + 1);
	const size = path.length / 100;
	if (name === q) return size;
	if (name.startsWith(q)) return 10 + size;
	if (name.includes(q)) return 20 + size;
	if (p.includes(q)) return 30 + size;
	let at = -1;
	let gaps = 0;
	for (const c of q) {
		const next = p.indexOf(c, at + 1);
		if (next < 0) return null;
		if (at >= 0) gaps += next - at - 1;
		at = next;
	}
	return 40 + gaps + size;
}

export function searchPaths(query: string, files: string[], limit = 20): string[] {
	const folders = new Set<string>();
	for (const f of files) for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) folders.add(f.slice(0, i + 1));
	const hits: { path: string; score: number }[] = [];
	for (const path of [...folders, ...files]) {
		const score = matchPath(query.replace(/\/$/, ""), path.replace(/\/$/, ""));
		if (score !== null) hits.push({ path, score: path.endsWith("/") ? score + 0.5 : score });
	}
	return hits.sort((a, b) => a.score - b.score || a.path.localeCompare(b.path)).slice(0, limit).map((h) => h.path);
}

/** Pola glob menjadi RegExp: `*`, `**`, `?`, `[abc]`, `{a,b}`. Tanpa garis miring berarti nama berkas di folder mana pun. */
export function globToRegex(glob: string): RegExp {
	let g = glob.replace(/^\.\//, "").replace(/^\//, "");
	if (!g.includes("/")) g = `**/${g}`;
	let out = "";
	let depth = 0;
	for (let i = 0; i < g.length; i++) {
		const c = g[i]!;
		if (c === "*") {
			if (g[i + 1] === "*") {
				i++;
				if (g[i + 1] === "/") {
					i++;
					out += "(?:.*/)?";
				} else out += ".*";
			} else out += "[^/]*";
		} else if (c === "?") out += "[^/]";
		else if (c === "{") {
			depth++;
			out += "(?:";
		} else if (c === "}" && depth) {
			depth--;
			out += ")";
		} else if (c === "," && depth) out += "|";
		else if (c === "[") {
			const end = g.indexOf("]", i + 2);
			if (end < 0) out += "\\[";
			else {
				out += `[${g.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
				i = end;
			}
		} else out += c.replace(/[.+^$()|\\\]}]/g, "\\$&");
	}
	return new RegExp(`^${out}${")".repeat(depth)}$`);
}

// --- mencari isi ----------------------------------------------------------------------------------------------------

export interface GrepHit {
	path: string;
	line: number;
	text: string;
	/** Baris konteks, bukan kecocokan. */
	context?: true;
}

export interface GrepOptions {
	pattern: string;
	literal?: boolean;
	ignoreCase?: boolean;
	glob?: string;
	/** Berkas atau folder relatif ke proyek. */
	under?: string;
	context?: number;
	limit?: number;
	signal?: AbortSignal;
	/** Berkas yang tidak boleh dibaca, misalnya berkas rahasia. */
	skip?: (path: string) => boolean;
}

const MAX_FILE = 4 * 1024 * 1024;

function readText(file: string): string | null {
	try {
		const st = statSync(file);
		if (!st.isFile() || st.size > MAX_FILE) return null;
		const head = Buffer.alloc(Math.min(8192, st.size));
		const fd = openSync(file, "r");
		try {
			readSync(fd, head, 0, head.length, 0);
		} finally {
			closeSync(fd);
		}
		return head.includes(0) ? null : readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

export async function grepFiles(project: string, o: GrepOptions): Promise<{ hits: GrepHit[]; matches: number; files: number; more: boolean }> {
	const re = new RegExp(o.literal ? o.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : o.pattern, o.ignoreCase ? "i" : "");
	const base = resolve(project, o.under ?? ".");
	const inside = relative(project, base).split(sep).join("/");
	const wanted = o.glob ? globToRegex(o.glob) : null;
	let files: string[];
	let root = project;
	let isFile = false;
	try {
		isFile = statSync(base).isFile();
	} catch {
		throw new Error(`path not found: ${o.under}`);
	}
	if (isFile) files = [inside.startsWith("..") ? base : inside];
	else if (inside.startsWith("..") || inside.split("/").some((p) => HEAVY.has(p))) {
		root = base;
		files = (await listFiles(base)).files;
	} else files = (await listFiles(project)).files.filter((f) => !inside || f.startsWith(`${inside}/`));
	const limit = o.limit ?? 100;
	const around = Math.min(10, Math.max(0, o.context ?? 0));
	const hits: GrepHit[] = [];
	let matches = 0;
	let hitFiles = 0;
	for (const [n, path] of files.entries()) {
		if (n % 200 === 0) {
			await new Promise((r) => setImmediate(r));
			if (o.signal?.aborted) break;
		}
		const shown = root === project ? path : join(base, path);
		if ((wanted && !wanted.test(path)) || o.skip?.(shown)) continue;
		const body = readText(resolve(root, path));
		if (body === null) continue;
		const lines = body.split("\n");
		const marked = new Set<number>();
		const near = new Set<number>();
		for (const [i, line] of lines.entries()) {
			if (line.length > 20_000 || !re.test(line)) continue;
			if (matches >= limit) break;
			matches++;
			marked.add(i);
			for (let j = Math.max(0, i - around); j <= Math.min(lines.length - 1, i + around); j++) near.add(j);
		}
		if (marked.size) hitFiles++;
		for (const i of [...near].sort((a, b) => a - b)) hits.push({ path: shown, line: i + 1, text: lines[i]!.replace(/\r$/, "").slice(0, 500), ...(!marked.has(i) && { context: true as const }) });
		if (matches >= limit) return { hits, matches, files: hitFiles, more: true };
	}
	return { hits, matches, files: hitFiles, more: false };
}

// --- batas folder ---------------------------------------------------------------------------------------------------

export type FolderRisk = "home" | "root" | "huge" | null;

/** Folder yang tidak cocok dijadikan proyek: home, akar sistem, atau isinya terlalu banyak untuk titik simpan penuh. */
export async function folderRisk(project: string, home = homedir(), cap = 30_000): Promise<FolderRisk> {
	if (resolve(project) === resolve(home)) return "home";
	if (resolve(home).startsWith(`${resolve(project).replace(/\/$/, "")}/`) || project === "/") return "root";
	return (await listFiles(project, cap)).more ? "huge" : null;
}
