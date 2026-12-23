/** Langkah-langkah serah terima, di mesin mana pun: lewat SSH ke server, atau langsung di mesin ini. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, isObject } from "@griphub-code/core";
import { helperScript } from "./helper.ts";
import { type Session, parseSession, serialize, sessionFileName, sessionFolder, sha256 } from "./session.ts";
import { runProcess, type RunResult } from "./ssh.ts";

/** Siapa pun yang bisa menjalankan skrip `sh`: server lewat SSH, atau mesin ini. */
export interface Runner {
	run(script: string, opts?: { input?: Buffer | string; timeoutMs?: number }): Promise<RunResult>;
}

export const localRunner: Runner = { run: (script, opts) => runProcess("sh", ["-c", script], opts) };

/** Letak data agent di server, sama dengan `griphub-hostd.service`. */
export const SERVER_AGENT_DIR = "~/.pi/agent";
export const SERVER_WORKSPACE = "~/workspace";

export class HandoffError extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.code = code;
	}
}

async function call<T>(runner: Runner, op: Record<string, unknown>, input?: Buffer): Promise<T> {
	const r = await runner.run(helperScript(op), { input, timeoutMs: 10 * 60_000 });
	const text = r.stdout.toString("utf8").trim();
	const last = text.slice(text.lastIndexOf("\n") + 1);
	let v: any;
	try {
		v = JSON.parse(last);
	} catch {
		const { explainClose } = await import("./client.ts");
		if (r.code === 255 || /ssh:|permission denied|host key/i.test(r.stderr)) throw explainClose(r.code, r.stderr);
		throw new HandoffError("helper", (r.stderr || text || "no answer").trim().split("\n").slice(-3).join(" "));
	}
	if (!isObject(v) || v.ok !== true) throw new HandoffError(String(v?.code ?? "helper"), String(v?.message ?? "failed"));
	return v as T;
}

export interface ChatInfo {
	path: string;
	id: string | null;
	cwd: string | null;
	version: number;
	name: string | null;
	first: string | null;
	messages: number;
	modified: number;
	size: number;
}

export async function listChats(runner: Runner, agentDir: string, limit = 100): Promise<{ chats: ChatInfo[]; now: number }> {
	return call(runner, { op: "list", agentDir, limit });
}

export async function readChat(runner: Runner, agentDir: string, path: string): Promise<{ session: Session; text: string }> {
	const r = await call<{ sha256: string; data: string }>(runner, { op: "read", agentDir, path });
	const buf = Buffer.from(r.data, "base64");
	// Rancangan sinkron G14: salinan yang tidak cocok dibuang, yang lama tetap utuh.
	if (sha256(buf) !== r.sha256) throw new HandoffError("corrupt", "the chat arrived damaged");
	const text = buf.toString("utf8");
	return { session: parseSession(text), text };
}

export interface RepoInfo {
	exists: boolean;
	git?: boolean;
	top?: string;
	rel?: string;
	remote?: string | null;
	key?: string | null;
	head?: string | null;
	branch?: string | null;
	dirty?: boolean;
}

export const repoInfo = (runner: Runner, dir: string): Promise<RepoInfo> => call(runner, { op: "info", dir });
export const findProject = (runner: Runner, workspace: string, key: string): Promise<{ hits: string[]; workspace: string }> => call(runner, { op: "find", workspace, key });
export const cloneRepo = (runner: Runner, url: string, dir: string, branch?: string | null): Promise<{ dir: string }> => call(runner, { op: "clone", url, dir, branch: branch ?? undefined });

export interface Snapshot {
	head: string;
	work: string;
	changed: boolean;
	/** Berkas rahasia yang tidak ikut. */
	secrets: string[];
	bundle: Buffer;
	full: boolean;
}

export async function snapshot(runner: Runner, dir: string, id: string, base?: string | null): Promise<Snapshot> {
	const r = await call<{ head: string; work: string; changed: boolean; secrets: string[]; bundle: string; sha256: string; full: boolean }>(runner, { op: "snapshot", dir, id, base: base ?? undefined });
	const bundle = Buffer.from(r.bundle, "base64");
	if (sha256(bundle) !== r.sha256) throw new HandoffError("corrupt", "the code changes arrived damaged");
	return { head: r.head, work: r.work, changed: r.changed, secrets: r.secrets, bundle, full: r.full };
}

export interface Applied {
	mode: "same" | "applied" | "worktree";
	dir: string;
	branch?: string;
	reason?: "dirty" | "other_commit";
}

export const applySnapshot = (runner: Runner, dir: string, id: string, base: string, bundle: Buffer): Promise<Applied> =>
	call(runner, { op: "apply", dir, id, base, sha256: sha256(bundle) }, bundle);

export const cloneFromBundle = (runner: Runner, dir: string, id: string, bundle: Buffer): Promise<{ dir: string }> =>
	call(runner, { op: "cloneBundle", dir, id, sha256: sha256(bundle) }, bundle);

export async function writeChat(runner: Runner, agentDir: string, session: Session): Promise<string> {
	const text = serialize(session);
	const r = await call<{ path: string }>(runner, { op: "write", agentDir, folder: sessionFolder(session.header.cwd), name: sessionFileName(session), sha256: sha256(text) }, Buffer.from(text));
	return r.path;
}

export async function chatExists(runner: Runner, agentDir: string, id: string): Promise<boolean> {
	const r = await call<{ found: string[] }>(runner, { op: "exists", agentDir, ids: [id] });
	return r.found.includes(id);
}

// --- catatan serah terima -----------------------------------------------------------------------------------------

export interface HandoffRecord {
	id: string;
	to: "server" | "phone";
	at: number;
	/** Id chat di tujuan (sama, atau baru bila fork). */
	targetId: string;
	where: string;
}

/** Chat lokal yang sudah diserahkan: ghc menandainya supaya pesan baru di sini tidak dikira sampai ke HP. */
export function readHandoffs(dir: string): Record<string, HandoffRecord> {
	try {
		const v = JSON.parse(readFileSync(join(dir, "handoffs.json"), "utf8"));
		return isObject(v) ? (v as Record<string, HandoffRecord>) : {};
	} catch {
		return {};
	}
}

export function recordHandoff(dir: string, rec: HandoffRecord) {
	const all = readHandoffs(dir);
	all[rec.id] = rec;
	atomicWrite(join(dir, "handoffs.json"), `${JSON.stringify(all, null, 2)}\n`);
}
