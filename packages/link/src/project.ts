/**
 * Mengenali proyek yang sama di HP, server, dan laptop, yang path-nya berbeda (rancangan sinkron 9.1):
 *   1. `git:<host>/<owner>/<repo>` dari `origin`: ssh dan https menghasilkan kunci yang sama, tanpa kredensial;
 *   2. `name:<folder>` bila tanpa remote;
 *   3. `chat:` untuk chat biasa (folder `.chats` di workspace app).
 * Subfolder di dalam repo disimpan sebagai `rel`.
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, relative } from "node:path";
import { atomicWrite, isObject } from "@griphub-code/core";

export interface ProjectId {
	key: string;
	rel: string;
	/** Akar repo git, atau folder itu sendiri. */
	root: string;
	remote: string | null;
	branch: string | null;
}

/** Alamat remote tanpa kredensial, seperti `withoutCredentials` di sync app. */
export const withoutCredentials = (url: string): string => url.replace(/^(https?:\/\/)[^@/]+@/, "$1");

/** `git@github.com:Acme/Site.git`, `ssh://git@github.com:22/acme/site`, `https://tok@github.com/acme/site.git` → `git:github.com/acme/site`. */
export function keyFromRemote(url: string): string | null {
	const u = url.trim();
	let host: string | undefined;
	let path: string | undefined;
	let m = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(u);
	if (m) [host, path] = [m[1], m[2]];
	else {
		m = /^(?:ssh|https?|git):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(u);
		if (m) [host, path] = [m[1], m[2]];
	}
	if (!host || !path) return null;
	path = path.replace(/\/+$/, "").replace(/\.git$/i, "").replace(/^\/+/, "");
	if (!path || path.includes("..")) return null;
	return `git:${host.toLowerCase()}/${path.toLowerCase()}`;
}

function git(cwd: string, args: string[]): string | null {
	const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
	return r.status === 0 ? r.stdout.trim() : null;
}

export function identify(dir: string, chatFolder?: string): ProjectId {
	if (chatFolder && relative(chatFolder, dir) === "") return { key: "chat:", rel: "", root: dir, remote: null, branch: null };
	const top = git(dir, ["rev-parse", "--show-toplevel"]);
	if (top) {
		const remote = git(top, ["remote", "get-url", "origin"]);
		const branch = git(top, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
		const key = remote ? keyFromRemote(remote) : null;
		// Dari git, bukan dihitung dari [dir]: git mengembalikan akar tanpa symlink, sedangkan [dir] bisa lewat symlink.
		const rel = (git(dir, ["rev-parse", "--show-prefix"]) ?? "").replace(/\/$/, "");
		return { key: key ?? `name:${basename(top)}`, rel, root: top, remote: remote ? withoutCredentials(remote) : null, branch };
	}
	return { key: `name:${basename(dir)}`, rel: "", root: dir, remote: null, branch: null };
}

/** Folder lokal untuk tiap kunci proyek, diingat setelah pengguna memilihnya sekali. */
export function readProjectMap(file: string): Record<string, string> {
	try {
		const v = JSON.parse(readFileSync(file, "utf8"));
		if (!isObject(v)) return {};
		return Object.fromEntries(Object.entries(v).filter(([, p]) => typeof p === "string")) as Record<string, string>;
	} catch {
		return {};
	}
}

export function rememberProject(file: string, key: string, dir: string) {
	const map = readProjectMap(file);
	map[key] = dir;
	atomicWrite(file, `${JSON.stringify(map, null, 2)}\n`);
}
