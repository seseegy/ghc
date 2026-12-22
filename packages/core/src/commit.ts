/** Yang dibutuhkan `/commit`: membaca perubahan di repo pengguna, menyiapkan bahan pesan, dan membuat commit-nya. */

import { spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { git, splitZ } from "./files.ts";

export interface Change {
	/** Relatif ke akar repo. */
	path: string;
	kind: "new" | "changed" | "deleted" | "conflict";
	/** Sudah di-stage pengguna. */
	staged: boolean;
	/** Sebagian isinya di-stage, sebagian tidak. */
	partial: boolean;
	untracked: boolean;
}

export interface RepoState {
	root: string;
	/** Letak proyek di dalam repo, "" bila sama. */
	prefix: string;
	branch: string | null;
	/** Sedang di tengah merge, rebase, atau cherry-pick. */
	busy: "merge" | "rebase" | "cherry-pick" | "revert" | null;
	hasCommits: boolean;
	changes: Change[];
}

/** Tree kosong milik git, untuk repo yang belum punya commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const say = (b: Buffer) => b.toString("utf8").replace(/\n$/, "");

/** null bila folder ini bukan repo git. */
export async function repoState(project: string): Promise<RepoState | null> {
	const run = (args: string[]) => git(args, { cwd: project, userConfig: true, timeoutMs: 30_000 });
	const top = await run(["rev-parse", "--show-toplevel", "--show-prefix", "--absolute-git-dir"]);
	if (top.code !== 0) return null;
	const [root, prefix, dir] = say(top.out).split("\n") as [string, string, string];
	const [branch, head, status] = await Promise.all([run(["symbolic-ref", "--short", "-q", "HEAD"]), run(["rev-parse", "-q", "--verify", "HEAD"]), run(["status", "--porcelain=v1", "-z", "--no-renames", "-uall", "--", "."])]);
	if (status.code !== 0) throw new Error(status.err || "git status failed");
	const exists = (f: string) => {
		try {
			statSync(join(dir, f));
			return true;
		} catch {
			return false;
		}
	};
	const busy = exists("MERGE_HEAD") ? "merge" : exists("rebase-merge") || exists("rebase-apply") ? "rebase" : exists("CHERRY_PICK_HEAD") ? "cherry-pick" : exists("REVERT_HEAD") ? "revert" : null;
	const changes = splitZ(status.out).map((row): Change => {
		const [x, y] = [row[0]!, row[1]!];
		const untracked = x === "?";
		const conflict = x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D");
		return {
			path: row.slice(3),
			kind: conflict ? "conflict" : untracked || x === "A" ? (y === "D" ? "deleted" : "new") : x === "D" || y === "D" ? "deleted" : "changed",
			staged: !untracked && x !== " ",
			partial: !untracked && x !== " " && y !== " ",
			untracked,
		};
	});
	return { root, prefix, branch: branch.code === 0 ? say(branch.out) : null, busy, hasCommits: head.code === 0, changes: changes.sort((a, b) => a.path.localeCompare(b.path)) };
}

/** Diff yang akan masuk commit, dipotong per berkas supaya satu berkas besar tidak menghabiskan semuanya. */
export async function commitDiff(repo: RepoState, paths: string[], maxChars = 24_000): Promise<string> {
	const files = repo.changes.filter((c) => paths.includes(c.path));
	const share = Math.max(600, Math.floor(maxChars / Math.max(1, files.length)));
	const out: string[] = [];
	let room = maxChars;
	for (const c of files) {
		if (room <= 0) {
			out.push(`... and ${files.length - out.length} more files`);
			break;
		}
		let text: string;
		if (c.untracked) {
			let body: Buffer;
			try {
				body = readFileSync(join(repo.root, c.path));
			} catch {
				continue;
			}
			text = body.subarray(0, 8_000).includes(0) ? `new binary file ${c.path}` : `new file ${c.path}\n${body.toString("utf8", 0, share * 4).split("\n").map((l) => `+${l}`).join("\n")}`;
		} else {
			const r = await git(["diff", repo.hasCommits ? "HEAD" : EMPTY_TREE, "--no-ext-diff", "--no-textconv", "--no-color", "--", `:(top,literal)${c.path}`], { cwd: repo.root, userConfig: true, timeoutMs: 30_000, maxBytes: 32 * 1024 * 1024 });
			text = r.code === 0 ? r.out.toString("utf8") : `${c.kind} ${c.path}`;
		}
		const cut = text.length > share ? `${text.slice(0, share)}\n[... ${text.length - share} more characters]` : text;
		out.push(cut);
		room -= cut.length;
	}
	return out.join("\n");
}

/** Judul commit terakhir, supaya gaya pesannya sama. */
export async function recentSubjects(repo: RepoState, n = 8): Promise<string[]> {
	if (!repo.hasCommits) return [];
	const r = await git(["log", `-${n}`, "--no-merges", "--format=%s"], { cwd: repo.root, userConfig: true, timeoutMs: 10_000 });
	return r.code === 0 ? say(r.out).split("\n").filter(Boolean) : [];
}

/** Merapikan jawaban model: tanpa pagar kode, tanda kutip, atau pengantar. */
export function cleanMessage(raw: string): string {
	let t = raw.trim();
	const fence = /```[\w-]*\n([\s\S]*?)```/.exec(t);
	if (fence) t = fence[1]!.trim();
	t = t.replace(/^(?:commit message|pesan commit)\s*:\s*/i, "").replace(/^(["'`])([\s\S]*)\1$/, "$2");
	const [first = "", ...rest] = t.split("\n").map((l) => l.trimEnd());
	const body = rest.join("\n").replace(/\n{3,}/g, "\n\n").trim();
	const subject = first.trim().replace(/^#+\s*/, "");
	return body ? `${subject}\n\n${body}` : subject;
}

export interface CommitResult {
	ok: boolean;
	/** Id pendek commit baru. */
	id?: string;
	output: string;
	ended?: "timeout" | "aborted";
}

/** git atas nama pengguna: setelan, hook, dan tanda tangannya berlaku, dan tidak pernah menunggu masukan. */
function asUser(args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; input?: string; signal?: AbortSignal | undefined; timeoutMs: number }): Promise<{ code: number; out: string; ended?: "timeout" | "aborted" }> {
	return new Promise((done) => {
		const child = spawn("git", args, { cwd: o.cwd, env: { ...o.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" }, stdio: ["pipe", "pipe", "pipe"], detached: true });
		let out = "";
		let ended: "timeout" | "aborted" | undefined;
		const kill = (why: "timeout" | "aborted") => {
			ended ??= why;
			try {
				process.kill(-child.pid!, "SIGTERM");
			} catch {}
		};
		const timer = setTimeout(() => kill("timeout"), o.timeoutMs);
		const onAbort = () => kill("aborted");
		o.signal?.addEventListener("abort", onAbort, { once: true });
		const add = (b: Buffer) => {
			if (out.length < 200_000) out += b.toString("utf8");
		};
		child.stdout.on("data", add);
		child.stderr.on("data", add);
		child.stdin.on("error", () => {});
		child.stdin.end(o.input ?? "");
		const finish = (code: number, extra = "") => {
			clearTimeout(timer);
			o.signal?.removeEventListener("abort", onAbort);
			done({ code, out: (out + extra).trim(), ...(ended && { ended }) });
		};
		child.on("error", (e) => finish(127, e.message));
		child.on("close", (code) => finish(code ?? 1));
	});
}

/**
 * Membuat commit berisi tepat [paths]. Yang sudah di-stage pengguna di luar daftar itu tetap di-stage dan tidak ikut. Bila
 * daftarnya sama dengan yang di-stage, isi stage dipakai apa adanya, jadi `git add -p` tetap dihormati.
 */
export async function commitFiles(repo: RepoState, paths: string[], message: string, o: { env: NodeJS.ProcessEnv; signal?: AbortSignal | undefined; timeoutMs?: number }): Promise<CommitResult> {
	const run = (args: string[], input?: string) => asUser(args, { cwd: repo.root, env: o.env, signal: o.signal, timeoutMs: o.timeoutMs ?? 300_000, ...(input !== undefined && { input }) });
	const picked = repo.changes.filter((c) => paths.includes(c.path));
	const staged = repo.changes.filter((c) => c.staged);
	const asStaged = picked.length === staged.length && picked.every((c) => c.staged);
	const spec = picked.map((c) => `:(top,literal)${c.path}`).join("\0");
	const fresh = picked.filter((c) => c.untracked);
	if (!asStaged && fresh.length) {
		const r = await run(["add", "--pathspec-from-file=-", "--pathspec-file-nul"], fresh.map((c) => `:(top,literal)${c.path}`).join("\0"));
		if (r.code !== 0) return { ok: false, output: r.out, ...(r.ended && { ended: r.ended }) };
	}
	const args = ["commit", "-q", "-m", message, ...(asStaged ? [] : ["--only", "--pathspec-from-file=-", "--pathspec-file-nul"])];
	const r = await run(args, asStaged ? undefined : spec);
	if (r.code !== 0) {
		// Berkas baru yang kita stage dikembalikan, supaya kegagalan tidak meninggalkan jejak.
		if (!asStaged && fresh.length) await git(["reset", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"], { cwd: repo.root, env: { GIT_OPTIONAL_LOCKS: "1" }, input: fresh.map((c) => `:(top,literal)${c.path}`).join("\0") });
		return { ok: false, output: r.out, ...(r.ended && { ended: r.ended }) };
	}
	const id = await git(["rev-parse", "--short", "HEAD"], { cwd: repo.root });
	return { ok: true, id: say(id.out), output: r.out };
}
