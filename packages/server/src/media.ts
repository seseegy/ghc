/**
 * Gambar, berkas, dan tautan dari satu chat, terbaru lebih dulu. Dibaca dari cabang aktifnya, termasuk bagian sebelum
 * ringkasan, jadi yang belum pernah dimuat app ikut terdaftar. Hanya membaca, dan tidak memuat mesin chatnya.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { checkUrl } from "@griphub-code/core";
import type { Phone } from "@griphub-code/link/hp";
import { visible } from "../../cli/src/policy-check.ts";
import { changedLines } from "../../cli/src/titles.ts";
import { textOf, typed } from "./tampil.ts";

/** Letaknya di chat: entrinya, langkahnya bila dari tool, dan pesan pengguna yang memulai giliran itu. */
interface Letak {
	e: string;
	call?: string;
	u?: string;
	at: number;
}
export type Media =
	| (Letak & { key: string; i: number })
	| (Letak & { key: string; path: string; plus: number; minus: number; gone?: true })
	| (Letak & { key: string; name: string; size: number; gone?: true })
	| (Letak & { key: string; url: string; label?: string });

const PAGE = 60;
/** Yang lebih lama dari ini tidak dicari lagi untuk berkas dan tautan. */
const MOST = 500;

const UPLOAD = /<attached-file path="([^"]*\/hp-[0-9a-f]{8}-([^"/]+))" kind="upload" size="(\d+)">/g;
/** Tautan Markdown, atau alamat telanjang. Gambar Markdown dikenali supaya bisa dilewati. */
const LINK = /(!?)\[([^\]\n]{0,300})\]\((https?:\/\/(?:[^\s<>()]|\([^\s<>()]*\))+)(?:\s+"[^"\n]*")?\)|(https?:\/\/(?:[^\s<>"'`()\]}|]|\([^\s<>()]*\))+)/gi;
const FENCE = /^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|(?![\s\S]))/gm;

/** Alamat yang bisa dibuka dari HP. Yang memuat rahasia, kata sandi, atau menuju jaringan sendiri tidak didaftar. */
export function linksIn(text: string, known: string[] = []): { url: string; label?: string }[] {
	const out: { url: string; label?: string }[] = [];
	for (const m of text.replace(FENCE, "\n").matchAll(LINK)) {
		if (m[1]) continue;
		const url = m[3] ?? m[4]!.replace(/[.,;:!?*_~]+$/, "");
		try {
			checkUrl(url.replace(/^http:/i, "https:"), known);
		} catch {
			continue;
		}
		const label = m[2] === undefined ? "" : visible(m[2].replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim());
		out.push({ url, ...(label && label !== url && { label }) });
	}
	return out;
}

export function media(branch: any[], m: Pick<Phone<"media">, "kind" | "after" | "limit">, o: { project: string; known?: string[] }): { items: Media[]; more: boolean } {
	const all = [...LIST[m.kind](branch, o)];
	// Yang terakhir diterima app bisa sudah hilang karena undo; daftarnya lalu berakhir, dan app memuatnya dari awal.
	const from = m.after === undefined ? 0 : all.findIndex((x) => x.key === m.after) + 1 || all.length;
	const to = from + (m.limit ?? PAGE);
	return { items: all.slice(from, to), more: to < all.length };
}

/** Entri pesan di cabang ini, terbaru lebih dulu, beserta letaknya. */
function* messages(branch: any[]): Generator<{ m: any; at: Letak }> {
	const starts = new Map<number, string>();
	let u: string | undefined;
	for (const [i, e] of branch.entries()) {
		if (e.type !== "message") continue;
		if (e.message.role === "user") u = e.id;
		if (u) starts.set(i, u);
	}
	for (let i = branch.length - 1; i >= 0; i--) {
		const e = branch[i];
		if (e.type !== "message") continue;
		const start = starts.get(i);
		yield { m: e.message, at: { e: e.id, ...(e.message.role === "toolResult" && { call: String(e.message.toolCallId) }), ...(start && start !== e.id && { u: start }), at: Date.parse(e.timestamp) || 0 } };
	}
}

const LIST: Record<Phone<"media">["kind"], (branch: any[], o: { project: string; known?: string[] }) => Iterable<Media>> = {
	*image(branch) {
		for (const { m, at } of messages(branch)) {
			const n = Array.isArray(m.content) ? m.content.filter((c: any) => c?.type === "image").length : 0;
			for (let i = n - 1; i >= 0; i--) yield { ...at, key: `${at.call ?? at.e}:${i}`, i };
		}
	},
	file(branch, { project }) {
		const args = new Map<string, any>();
		for (const e of branch) if (e.type === "message" && e.message.role === "assistant") for (const c of e.message.content ?? []) if (c.type === "toolCall") args.set(c.id, c.arguments);
		const out = new Map<string, Media>();
		for (const { m, at } of messages(branch)) {
			if (out.size >= MOST) break;
			if (m.role === "user") {
				for (const [n, x] of [...textOf(m.content).matchAll(UPLOAD)].entries()) out.set(`s:${at.e}:${n}`, { ...at, key: `s:${at.e}:${n}`, name: visible(x[2]!), size: Number(x[3]), ...(!existsSync(x[1]!) && { gone: true }) });
			} else if (m.role === "toolResult" && !m.isError && (m.toolName === "edit" || m.toolName === "write")) {
				const a = args.get(m.toolCallId), n = changedLines({ name: m.toolName, args: a, details: m.details });
				if (typeof a?.path !== "string" || !n) continue;
				const full = a.path.startsWith("~/") ? join(homedir(), a.path.slice(2)) : resolve(project, a.path), near = relative(project, full);
				const path = near && !isAbsolute(near) && near !== ".." && !near.startsWith(`..${sep}`) ? near : full;
				const key = `p:${path}`, old = out.get(key);
				// Berkas yang sama diubah beberapa kali: satu baris, dengan jumlah semuanya, di tempat perubahan terakhirnya.
				if (old && "plus" in old) {
					old.plus += n[0];
					old.minus += n[1];
				} else out.set(key, { ...at, key, path: visible(path) || basename(full), plus: n[0], minus: n[1], ...(!existsSync(full) && { gone: true }) });
			}
		}
		return out.values();
	},
	link(branch, { known }) {
		const out = new Map<string, Media>();
		for (const { m, at } of messages(branch)) {
			if (out.size >= MOST) break;
			if (m.role !== "user" && m.role !== "assistant") continue;
			for (const x of linksIn(m.role === "user" ? typed(m) : textOf(m.content), known).reverse()) {
				const old = out.get(x.url);
				if (!old) out.set(x.url, { ...at, key: x.url, ...x });
				else if (x.label && "url" in old && !old.label) old.label = x.label;
			}
		}
		return out.values();
	},
};
