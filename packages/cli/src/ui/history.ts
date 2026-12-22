/** Pesan yang pernah dikirim di proyek ini, untuk panah atas dan `Ctrl+R`. Disimpan di folder data, tidak di repo. */

import { createHash } from "node:crypto";
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { isObject, plainText, readStore, redactKeys, type StoreSpec, updateStore } from "@griphub-code/core";
import { userText } from "../agent/engine.ts";

const KEPT = 200;
const MAX_CHARS = 20_000;

export class History {
	private readonly spec: StoreSpec<{ items: string[] }>;
	items: string[];
	constructor(cacheDir: string, project: string) {
		const id = createHash("sha256").update(project).digest("hex").slice(0, 16);
		this.spec = { file: join(cacheDir, "history", `${id}.json`), version: 1, empty: () => ({ items: [] }), valid: (v) => isObject(v) && Array.isArray(v.items) && v.items.every((x: unknown) => typeof x === "string") };
		this.items = readStore(this.spec).items;
	}
	add(text: string): void {
		const clean = redactKeys(text).slice(0, MAX_CHARS);
		if (!clean.trim() || this.items.at(-1) === clean) return;
		const put = (all: string[]) => [...all.filter((x) => x !== clean), clean].slice(-KEPT);
		this.items = put(this.items);
		void updateStore(this.spec, (s) => ({ items: put(s.items) })).catch(() => {});
	}
}

export interface RecentChat {
	path: string;
	title: string;
	at: number;
}

/** Chat terbaru tanpa memuat pi: hanya awal berkasnya yang dibaca, supaya layar awal langsung tampil. */
export function recentChats(dir: string, count: number): RecentChat[] {
	let files: { path: string; at: number }[];
	try {
		files = readdirSync(dir)
			.filter((f) => f.endsWith(".jsonl"))
			.map((f) => ({ path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
			.sort((a, b) => b.at - a.at);
	} catch {
		return [];
	}
	const out: RecentChat[] = [];
	for (const f of files.slice(0, 30)) {
		if (out.length >= count) break;
		const title = firstMessage(f.path);
		if (title) out.push({ ...f, title });
	}
	return out;
}

function firstMessage(file: string): string | null {
	const fd = openSync(file, "r");
	try {
		const b = Buffer.alloc(128 * 1024);
		const lines = b.toString("utf8", 0, readSync(fd, b, 0, b.length, 0)).split("\n");
		for (const l of lines) {
			if (!l.includes('"user"')) continue;
			try {
				const e = JSON.parse(l);
				if (e.type === "message" && e.message?.role === "user") return plainText(userText(e.message)).replace(/\s+/g, " ").trim() || null;
			} catch {}
		}
		return null;
	} finally {
		closeSync(fd);
	}
}
