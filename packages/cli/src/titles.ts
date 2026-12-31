/** Nama kegiatan agent dalam kata-kata, tanpa bergantung pada tampilan mana pun: layar terminal, ekspor, dan HP. */

import { plainText } from "@griphub-code/core";
import type { Lang, Text } from "./text.ts";
import { duration, seconds, tokens } from "./format.ts";
import { visible } from "./policy-check.ts";
import { atText } from "./schedule.ts";

export const short = (path: string, project: string) => {
	const p = String(path ?? "").replace(/\/+$/, "") || String(path ?? "");
	return visible(p === project ? "." : p.startsWith(`${project}/`) ? p.slice(project.length + 1) : p);
};

const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Perintah seperti yang ditampilkan: folder proyek tidak ditulis lagi, karena perintah berjalan di sana.
 * `cd <proyek> &&` di depan dibuang, `<proyek>/a.md` menjadi `a.md`, dan `<proyek>` sendiri menjadi `.`.
 * Hanya selama perintahnya masih di folder proyek: sesudah pindah folder (`cd`, `pushd`, `-C` ke tempat lain)
 * atau pindah mesin (`ssh`, `docker exec`, dan sejenisnya), path asli ditulis utuh, supaya tidak terbaca
 * sebagai berkas di tempat baru. Hanya tampilan; perintah yang dijalankan, dan yang disetujui di kartu izin, tetap utuh.
 */
export function shortCommand(command: string, project: string): string {
	const root = project.replace(/\/+$/, "");
	if (!root || !command.includes(root)) return command;
	const at = escapeRe(root);
	const start = "(^|[\\s=:'\"(])";
	const rest = command.replace(new RegExp(`^\\s*cd\\s+(['"]?)${at}/?\\1\\s*(?:&&|;)\\s*`), "");
	let cut = rest.length;
	const away = new RegExp(`(?:^|[\\s;&|('"\`])(?:(?:cd|pushd|popd)(?=$|[\\s;&|)'"\`])|(?:ssh|scp|sftp|rsync|mosh|docker|podman|kubectl|chroot|nsenter|su|sudo\\s+-[iu])\\s)`);
	const moved = away.exec(rest);
	if (moved) cut = moved.index;
	for (const m of rest.matchAll(/(^|\s)(?:-C|--chdir|--directory)(?:=|\s+)(['"]?)([^\s'";|&)]+)\2/g)) {
		const to = m[3] ?? "";
		if (to.replace(/\/+$/, "") !== root && to !== ".") cut = Math.min(cut, m.index);
	}
	const head = rest
		.slice(0, cut)
		.replace(new RegExp(`${start}${at}/(?=\\S)`, "g"), "$1")
		.replace(new RegExp(`${start}${at}/?(?=$|[\\s'";|&)])`, "g"), "$1.");
	return head + rest.slice(cut);
}

/** `Membaca src/a.ts`, `$ npm test`, dan seterusnya. Dipakai di layar dan di ekspor. */
export function toolTitle(c: { name: string; args: any; details?: any }, text: Text, project: string, n: (x: string) => string = (x) => x): string {
	const t = text.tool;
	const a = c.args;
	const p = short(a.path ?? "", project);
	switch (c.name) {
		case "read":
			return t.read(n(p + (a.offset ? `:${a.offset}${a.limit ? `-${Number(a.offset) + Number(a.limit) - 1}` : ""}` : "")));
		case "edit":
			return t.edit(n(p));
		case "write":
			return t.write(n(p));
		case "grep":
			return t.grep(n(visible(String(a.pattern ?? ""))));
		case "find":
			if (a.pattern) return t.find(n(visible(String(a.pattern))));
			return short(a.path ?? ".", project) === "." ? t.list(t.here) : t.list(n(short(a.path ?? ".", project)));
		case "bash":
			return t.bash(n(visible(shortCommand(String(a.command ?? "").trim(), project))));
		case "web_search":
			return text.web.search(n(visible(String(a.query ?? ""))));
		case "web_fetch":
			return text.web.fetch(n(visible(String(a.url ?? "").replace(/^https:\/\/(?:www\.)?/, "").replace(/\/$/, ""))));
		case "job":
			return a.action === "start" || !a.action ? text.jobs.starting(n(visible(String(a.command ?? a.title ?? "").trim()))) : a.action === "stop" ? text.jobs.stopping(String(a.id ?? "")) : text.jobs.reading(String(a.id ?? ""));
		case "remember":
			return `${text.memory.name} · ${n(visible(String(a.fact ?? "")))}`;
		case "remind":
			return `${text.remind.name} · ${n(visible(String(a.text ?? "")))}`;
		case "automation":
			return `${text.automation.name} · ${n(visible(String(a.name || a.task || a.command || "")))}`;
		case "subagent":
			return `${n(visible(String(c.details?.as ?? text.agents.name)))} · ${n(visible(String(a.title ?? c.details?.title ?? "")))}`;
		default: {
			const m = /^mcp__(.+?)__(.+)$/.exec(c.name);
			return m ? `${visible(c.details?.server ?? m[1])} · ${n(visible(c.details?.tool ?? m[2]))}` : t.other(n(visible(c.name)));
		}
	}
}

/** Angka di samping nama kegiatan yang sudah selesai, sebagai tulisan biasa: `+24 -6`, `14 temuan`, `12,3 dtk`. */
export function toolSide(c: { name: string; args: any; details?: any; ok: boolean }, text: Text, lang: Lang): string {
	const t = text.tool;
	const d = c.details ?? {};
	if (c.name === "bash") {
		const code = d.ended === "timeout" ? t.timeout : d.code ? t.code(d.code) : "";
		return [code, d.blocked ? text.sandbox.blocked : "", d.ms >= 100 ? seconds(d.ms, lang) : ""].filter(Boolean).join(" · ");
	}
	if (c.name === "automation") return c.ok && d.next ? text.automation.next(atText(d.next, lang)) : "";
	if (c.name === "subagent") return d.ms >= 1_000 ? duration(d.ms, lang) : "";
	if (!c.ok) return "";
	if (c.name === "web_search") return text.web.sources(d.sources?.length ?? 0);
	if (c.name === "web_fetch") return d.moved ? text.web.moved : text.web.chars(tokens(d.chars ?? 0, lang));
	if (c.name === "grep") return t.hits(d.matches ?? 0);
	if (c.name === "find") return t.files(d.files ?? 0);
	const n = changedLines(c);
	return n ? `+${n[0]}${c.name === "edit" ? ` -${n[1]}` : ""}` : "";
}

/** Baris yang ditambah dan dibuang oleh satu `edit` atau `write`. */
export function changedLines(c: { name: string; args: any; details?: any }): [number, number] | null {
	if (c.name === "write") return [String(c.args?.content ?? "").replace(/\n$/, "").split("\n").length, 0];
	if (c.name !== "edit" || typeof c.details?.diff !== "string") return null;
	const rows = c.details.diff.split("\n") as string[];
	return [rows.filter((l) => l.startsWith("+")).length, rows.filter((l) => l.startsWith("-")).length];
}

/** Isi yang sedang ditulis model di dalam panggilannya, untuk ditampilkan selagi panggilannya belum lengkap. */
export function drafted(name: string, args: any): string {
	const text = (x: unknown) => (typeof x === "string" ? x : "");
	if (name === "write") return plainText(text(args?.content));
	if (name === "edit") return plainText(Array.isArray(args?.edits) ? args.edits.map((e: any) => text(e?.newText)).filter(Boolean).join("\n") : text(args?.newText));
	return "";
}

/** Panggilan yang baru ditulis sebagian sudah punya sesuatu untuk disebut: berkas, perintah, atau pola. */
export const drafting = (args: any): boolean => typeof args === "object" && args !== null && Object.values(args).some((x) => typeof x === "string" && x.trim() !== "");
