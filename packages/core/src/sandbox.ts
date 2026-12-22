/**
 * Sandbox sistem: lapisan kedua di bawah izin. Perintah agent hanya bisa menulis di proyek, folder sementara, dan simpanan
 * paket; folder rahasia tidak terlihat; dan perintah yang jalan tanpa ditanya tidak punya jaringan.
 *
 * Linux memakai bubblewrap, macOS memakai Seatbelt. Tidak ada yang dipasang sendiri; bila tidak tersedia, izin tetap
 * bekerja seperti biasa dan sebabnya ditampilkan.
 */

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isInside, realTarget, SECRET_DIRS, SECRET_FILES } from "./policy/paths.ts";
import type { Unit } from "./policy/types.ts";

export type SandboxKind = "bwrap" | "seatbelt";
export type SandboxOff = "setting" | "platform" | "missing" | "blocked";

export interface SandboxState {
	kind: SandboxKind | null;
	why?: SandboxOff;
}

/**
 * - `tight`: jalan tanpa ditanya. Tanpa jaringan.
 * - `open`: diizinkan pengguna, misalnya tes dan `npm ci`. Dengan jaringan.
 * - `none`: yang disetujui memang menyentuh luar proyek, rahasia, atau layanan lain (`git push`, `ssh`, `rm ~/lama`).
 */
export type SandboxProfile = "tight" | "open" | "none";

/** Butuh kunci atau soket milik pengguna, walaupun hanya membaca. */
const OWN_ACCESS = /^(?:gh|glab|docker|podman|kubectl|ssh|scp|sftp|adb)$/;
const GIT_REMOTE = /^(?:fetch|pull|push|clone|ls-remote|submodule|remote|lfs)$/;
const GIT_COMMITS = /^(?:commit|merge|rebase|cherry-pick|revert|am|tag)$/;
const FETCHES = /^(?:curl|wget|npm|pnpm|yarn|bun|npx|pip3?|uv|poetry|cargo|go|gem|bundle|composer|dart|flutter|dig|host|nslookup|ping|nc)$/;
const LOCAL_INSTALL = /^(?:npm|pnpm|yarn|bun|npx|pnpx|bunx|composer|bundle|poetry|uv|cargo|go|dart|flutter)$/;

const name = (u: Unit) => (u.argv?.[0] ?? "").replace(/^.*\//, "");
const gitCommand = (u: Unit) => (name(u) === "git" ? (u.argv!.slice(1).find((a, i, all) => !a.startsWith("-") && all[i - 1] !== "-C" && all[i - 1] !== "-c") ?? "") : "");

/**
 * Profil untuk satu baris perintah: yang paling longgar di antara perintah-perintahnya, karena semuanya satu proses.
 * [signs]: commit di repo ini ditandatangani, jadi butuh kunci di `~/.gnupg` atau `~/.ssh`.
 */
export function sandboxProfile(units: Unit[], signs = false): SandboxProfile {
	let out: SandboxProfile = "tight";
	for (const u of units) {
		if (OWN_ACCESS.test(name(u)) || GIT_REMOTE.test(gitCommand(u)) || (signs && GIT_COMMITS.test(gitCommand(u)))) return "none";
		for (const f of u.findings) {
			if (["publish", "infra", "system", "outside", "secret"].includes(f.category) || f.reason === "git_config") return "none";
			// `npm i -g` dan `pip install` menulis ke luar proyek.
			if (f.reason === "installs" && u.argv && (!LOCAL_INSTALL.test(name(u)) || u.argv.some((a) => /^(?:-g|--global|--location=global|install)$/.test(a) && (a !== "install" || /^(?:cargo|go)$/.test(name(u)))))) return "none";
			if (f.category === "network" && /^(?:rsync|ssh|scp|sftp)$/.test(name(u))) return "none";
		}
		if (u.findings.length || FETCHES.test(name(u)) || !u.argv) out = "open";
	}
	return out;
}

const run = (file: string, args: string[], timeout = 5_000) => new Promise<{ code: number; out: string }>((done) => execFile(file, args, { timeout, encoding: "utf8" }, (e, out) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: String(out) })));

const which = (program: string): string | null => {
	for (const d of (process.env.PATH ?? "").split(":")) if (d.startsWith("/") && existsSync(join(d, program))) return join(d, program);
	return null;
};

let known: Promise<SandboxState> | null = null;

/** Dicoba sungguhan, sekali per proses: terpasang belum tentu diizinkan, misalnya di dalam container. */
export function probeSandbox(): Promise<SandboxState> {
	return (known ??= (async (): Promise<SandboxState> => {
		if (process.platform === "darwin") {
			if (!existsSync("/usr/bin/sandbox-exec")) return { kind: null, why: "missing" };
			const r = await run("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]);
			return r.code === 0 ? { kind: "seatbelt" } : { kind: null, why: "blocked" };
		}
		if (process.platform !== "linux") return { kind: null, why: "platform" };
		const bwrap = which("bwrap");
		if (!bwrap) return { kind: null, why: "missing" };
		const r = await run(bwrap, ["--die-with-parent", "--unshare-pid", "--unshare-net", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "/bin/sh", "-c", "exit 0"]);
		return r.code === 0 ? { kind: "bwrap" } : { kind: null, why: "blocked" };
	})());
}

export interface SandboxPlaces {
	project: string;
	home: string;
	dataDir: string;
	/** Folder git di luar proyek: worktree, atau proyek di dalam repo yang lebih besar. */
	gitDirs: string[];
}

/** Folder git yang harus bisa ditulis walaupun letaknya di luar proyek, dan apakah commit-nya ditandatangani. */
export async function gitPlaces(project: string): Promise<{ dirs: string[]; signs: boolean }> {
	const git = (...args: string[]) => new Promise<string>((done) => execFile("git", ["-C", project, ...args], { timeout: 5_000, encoding: "utf8" }, (e, text) => done(e ? "" : text)));
	const [out, commit, tag] = await Promise.all([git("rev-parse", "--absolute-git-dir", "--git-common-dir"), git("config", "--type=bool", "commit.gpgsign"), git("config", "--type=bool", "tag.gpgsign")]);
	const dirs = [...new Set(out.split("\n").filter(Boolean).map((d) => realTarget(resolve(project, d)) ?? resolve(project, d)))];
	return { dirs, signs: /true/.test(commit + tag) };
}

const CACHES = [
	".cache", ".npm", ".local/share/pnpm", ".local/state/pnpm", ".yarn", ".bun/install/cache", ".cargo/registry", ".cargo/git", ".cargo/.package-cache", ".cargo/.package-cache-mutate", ".cargo/.global-cache",
	"go/pkg", ".gradle", ".m2/repository", ".pub-cache", ".dart-tool", ".dartServer", ".android/cache", ".android/build-cache", ".composer/cache", ".local/share/uv", ".local/share/virtualenv", ".nuget", ".dotnet",
	"Library/Caches", "Library/pnpm",
];
const SOCKETS = ["/run/docker.sock", "/var/run/docker.sock", "/run/podman/podman.sock"];

interface Layout {
	/** Boleh ditulis. */
	write: string[];
	hideDirs: string[];
	hideFiles: string[];
	/** Di dalam tempat yang boleh ditulis, tetapi tetap hanya dibaca. */
	keep: string[];
}

function layout(p: SandboxPlaces, profile: "tight" | "open"): Layout {
	const real = (x: string) => realTarget(x) ?? x;
	const project = real(p.project);
	const home = real(p.home);
	const there = (x: string) => {
		try {
			return statSync(x);
		} catch {
			return null;
		}
	};
	const temp = ["/tmp", "/var/tmp", process.env.TMPDIR ?? ""].filter((d) => d.startsWith("/") && there(d)).map(real);
	if (profile === "open" && !there(join(home, ".npm"))) {
		// npm berhenti bila foldernya belum ada dan tidak bisa dibuat.
		try {
			mkdirSync(join(home, ".npm"), { recursive: true });
		} catch {}
	}
	const flutter = process.env.FLUTTER_ROOT ?? (which("flutter") ? dirname(dirname(real(which("flutter")!))) : null);
	const caches = [...CACHES.map((c) => join(home, c)), ...(flutter ? [join(flutter, "bin/cache"), join(flutter, "packages/flutter_tools")] : [])].filter(there).map(real);
	const write = [...new Set([...temp, ...caches, ...p.gitDirs, project])];
	const secret = [...SECRET_DIRS.map((d) => join(home, d)), p.dataDir].filter(there).map(real).filter((d) => !isInside(project, d));
	const runtime = "/run/user";
	const hideDirs = [...new Set([...secret.filter((d) => there(d)?.isDirectory()), ...(there(runtime)?.isDirectory() && !isInside(project, runtime) ? [runtime] : [])])];
	const files = SECRET_FILES.filter((f) => f !== ".gitconfig").map((f) => join(home, f)).filter((f) => there(f)?.isFile());
	// Tanpa token, `.npmrc` hanya berisi alamat registry dan memang dibutuhkan.
	const hideFiles = [...files.filter((f) => !f.endsWith("/.npmrc") || /_authToken|_auth|_password/i.test(readText(f))), ...SOCKETS.filter(there)].map(real);
	// Hook dan setelan git dijalankan nanti di luar sandbox, oleh pengguna sendiri.
	const roots = p.gitDirs.length ? p.gitDirs : [join(project, ".git")];
	const keep = profile === "tight" ? [...new Set(roots.flatMap((g) => [join(g, "hooks"), join(g, "config")]))].filter(there) : [];
	return { write, hideDirs, hideFiles: [...new Set(hideFiles)].filter((f) => !hideDirs.some((d) => isInside(f, d))), keep };
}

const readText = (f: string) => {
	try {
		return readFileSync(f, "utf8");
	} catch {
		return "";
	}
};

export const shellQuote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/** Perintah shell yang menjalankan [command] di dalam sandbox. */
export function sandboxCommand(kind: SandboxKind, command: string, places: SandboxPlaces, profile: "tight" | "open"): string {
	const l = layout(places, profile);
	const shell = `env -u SSH_AUTH_SOCK -u SSH_AGENT_PID -u GPG_AGENT_INFO bash -c ${shellQuote(command)}`;
	if (kind === "seatbelt") return `exec /usr/bin/sandbox-exec -p ${shellQuote(seatbelt(l, profile))} ${shell}`;
	const args = [
		"--die-with-parent", "--unshare-pid", ...(profile === "tight" ? ["--unshare-net"] : []),
		"--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
		...l.write.flatMap((d) => ["--bind", d, d]),
		...l.hideDirs.flatMap((d) => ["--tmpfs", d]),
		...l.hideFiles.flatMap((f) => ["--ro-bind", "/dev/null", f]),
		...l.keep.flatMap((d) => ["--ro-bind", d, d]),
		"--chdir", places.project,
	];
	return `exec bwrap ${args.map(shellQuote).join(" ")} -- ${shell}`;
}

function seatbelt(l: Layout, profile: "tight" | "open"): string {
	const q = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
	const sub = (all: string[]) => all.map((d) => `(subpath ${q(d)})`).join(" ");
	const lit = (all: string[]) => all.map((d) => `(literal ${q(d)})`).join(" ");
	return [
		"(version 1)", "(allow default)", "(deny file-write*)", `(allow file-write* (subpath "/dev") ${sub(l.write)})`,
		l.hideDirs.length ? `(deny file-read* file-write* ${sub(l.hideDirs)})` : "",
		l.hideFiles.length ? `(deny file-read* file-write* ${lit(l.hideFiles)})` : "",
		l.keep.length ? `(deny file-write* ${sub(l.keep)})` : "",
		// Aturan terakhir yang cocok menang, jadi pengecualian untuk perangkat ini sendiri ditulis sesudahnya.
		profile === "tight" ? `(deny network*) (allow network* (local ip "localhost:*")) (allow network-outbound (remote ip "localhost:*"))` : "",
	].filter(Boolean).join("\n");
}

const BLOCKED = /read-only file system|operation not permitted|permission denied|could not resolve|name or service not known|temporary failure in name resolution|network is unreachable|no route to host|\b(?:EROFS|EPERM|EACCES|ENETUNREACH|EAI_AGAIN|ENOTFOUND)\b/i;

/** Tampaknya gagal karena sandbox, bukan karena perintahnya. */
export const looksBlocked = (output: string): boolean => BLOCKED.test(output.slice(-20_000));
