/** Pesan yang pernah dikirim di proyek ini, untuk panah atas dan `Ctrl+R`. Disimpan di folder data, tidak di repo. */

import { createHash } from "node:crypto";
import { closeSync, copyFileSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { backupOf, isObject, plainText, readStore, redactKeys, type StoreSpec, updateStore } from "@griphub-code/core";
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
	/** Membuang pesan milik chat yang dihapus. */
	async forget(texts: ReadonlySet<string>): Promise<void> {
		const gone = new Set([...texts].map((x) => redactKeys(x).slice(0, MAX_CHARS)));
		// Nama chat yang diketik tidak tercatat milik chat mana, dan tidak ada gunanya diulang, jadi semuanya dibuang.
		const keep = (all: string[]) => all.filter((x) => !gone.has(x) && !/^\/(?:rename|namai)\s/.test(x));
		this.items = keep(this.items);
		await updateStore(this.spec, (s) => ({ items: keep(s.items) }));
		// Salinan cadangan masih memuat isi sebelum ini.
		copyFileSync(this.spec.file, backupOf(this.spec.file));
	}
}

/** Yang diketik pengguna di satu chat, seperti tersimpan di riwayat pesan: pesan, `!perintah`, dan `!!perintah`. */
function typedIn(file: string): string[] {
	const out: string[] = [];
	for (const l of readFileSync(file, "utf8").split("\n")) {
		if (!l.includes('"user"') && !l.includes('"bashExecution"')) continue;
		try {
			const e = JSON.parse(l);
			if (e.type !== "message") continue;
			if (e.message.role === "user") out.push(userText(e.message));
			else if (e.message.role === "bashExecution") out.push(`!${e.message.command}`, `! ${e.message.command}`, `!!${e.message.command}`, `!! ${e.message.command}`);
		} catch {}
	}
	return out;
}

/** Pesan terakhir di satu chat. Cabang berjudul sama dengan asalnya, jadi judul saja tidak cukup untuk membedakan. */
export function lastTyped(file: string): string {
	try {
		return plainText(typedIn(file).at(-1) ?? "").replace(/\s+/g, " ").trim();
	} catch {
		return "";
	}
}

/** Pesan yang hanya ada di chat [file], tidak di chat lain maupun cabangnya. */
export function onlyIn(file: string): Set<string> {
	const mine = new Set(typedIn(file));
	for (const f of readdirSync(dirname(file))) {
		if (!f.endsWith(".jsonl") || join(dirname(file), f) === file) continue;
		try {
			for (const x of typedIn(join(dirname(file), f))) mine.delete(x);
		} catch {}
	}
	return mine;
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
