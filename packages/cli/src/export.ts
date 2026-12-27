/**
 * Chat menjadi Markdown atau HTML untuk dibagikan. Semua teks disaring dari rahasia dan folder home, dan HTML-nya tidak
 * memuat skrip maupun apa pun dari luar.
 */

import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { maskSecrets, plainText, redactKeys } from "@griphub-code/core";
import { ENTRY, type JobDetails, userText } from "./agent/engine.ts";
import { stripNextBlock } from "./agent/suggestions.ts";
import type { TestOutcome } from "./agent/verify.ts";
import { duration } from "./format.ts";
import type { Lang, Text } from "./text.ts";
import { toolTitle } from "./titles.ts";
import { testLine } from "./messages.ts";

export type ExportFormat = "md" | "html";

export interface ExportItem {
	kind: "user" | "answer" | "tool" | "note";
	text: string;
	/** Keluaran tool atau tes, dilipat. */
	output?: string;
	bad?: boolean;
}

const MAX_OUTPUT = 4_000;

export function exportItems(entries: any[], o: { project: string; t: Text; lang: Lang }): { items: ExportItem[]; hidden: number } {
	let hidden = 0;
	const home = homedir();
	const clean = (raw: string): string => {
		const known = redactKeys(plainText(raw));
		const m = maskSecrets(known, (k) => o.t.secret[k]);
		hidden += m.count + (known === plainText(raw) ? 0 : 1);
		return home.length > 1 ? m.text.replaceAll(`${home}/`, "~/") : m.text;
	};
	const cut = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT / 2)}\n${o.t.export.cut(s.length - MAX_OUTPUT)}\n${s.slice(-MAX_OUTPUT / 2)}` : s);
	const items: ExportItem[] = [];
	const calls = new Map<string, { item: ExportItem; name: string; args: any }>();
	const texts = (c: unknown) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n") : "");
	for (const e of entries) {
		if (e.type === "compaction") items.push({ kind: "note", text: o.t.ui.compacted });
		else if (e.type === "custom" && e.customType === ENTRY.tests) {
			const r = e.data as TestOutcome;
			items.push({ kind: "note", text: clean(testLine(r, o.lang)), ...(r.tail && { output: clean(r.tail) }), bad: r.status === "failed" });
		} else if (e.type === "custom_message" && e.customType === "griphub.job") {
			const j = e.details as JobDetails;
			items.push({ kind: "note", text: clean(`${o.t.jobs.name}: ${j.title} (${j.state === "failed" && j.code !== null ? o.t.tool.code(j.code) : o.t.jobs.state[j.state]}, ${duration(j.ms, o.lang)})`), bad: j.state === "failed" });
		} else if (e.type === "custom" && e.customType === ENTRY.ask && Array.isArray(e.data?.answers)) {
			const head = o.lang === "id" ? "Agent bertanya" : "Agent asked";
			const lines = e.data.cancelled
				? `${head}: (${o.lang === "id" ? "tidak dijawab" : "unanswered"})`
				: `${head}:\n${e.data.answers.map((x: any) => `- ${x.question} → ${[...(x.selected ?? []), ...(x.custom ? [x.custom] : [])].join(", ")}`).join("\n")}`;
			items.push({ kind: "note", text: clean(lines) });
		}
		if (e.type !== "message") continue;
		const m = e.message;
		if (m.role === "user") {
			const n = Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "image").length : 0;
			items.push({ kind: "user", text: [clean(userText(m)), n ? `(${o.t.ui.images(n)})` : ""].filter(Boolean).join("\n\n") });
		} else if (m.role === "assistant") {
			for (const c of m.content) {
				if (c.type === "text" && c.text.trim()) {
					const stripped = stripNextBlock(c.text.trim());
					if (stripped) items.push({ kind: "answer", text: clean(stripped) });
				}
				else if (c.type === "toolCall" && c.name === "present_plan") items.push({ kind: "answer", text: clean(String(c.arguments?.plan ?? "")) });
				else if (c.type === "toolCall" && c.name !== "todo") {
					const item: ExportItem = { kind: "tool", text: clean(toolTitle({ name: c.name, args: c.arguments ?? {} }, o.t, o.project)) };
					items.push(item);
					calls.set(c.id, { item, name: c.name, args: c.arguments });
				}
			}
		} else if (m.role === "toolResult") {
			const c = calls.get(m.toolCallId);
			if (!c) continue;
			c.item.bad = m.isError === true;
			// Isi berkas yang dibaca tidak ikut: panjang, dan biasanya sudah ada di repo.
			const body = c.name === "edit" && m.details?.diff ? String(m.details.diff) : c.name === "read" && !m.isError ? "" : c.name === "write" && !m.isError ? "" : texts(m.content);
			if (body.trim()) c.item.output = cut(clean(body.trim()));
		} else if (m.role === "bashExecution" && !m.excludeFromContext) items.push({ kind: "tool", text: `$ ${clean(m.command)}`, ...(m.output?.trim() && { output: cut(clean(m.output.trim())) }), bad: Boolean(m.exitCode) });
	}
	return { items, hidden };
}

export interface ExportMeta {
	title: string;
	/** Baris kecil di bawah judul. */
	facts: string[];
}

const fence = (s: string) => {
	const longest = Math.max(2, ...[...s.matchAll(/`{3,}/g)].map((m) => m[0].length));
	const f = "`".repeat(longest + 1);
	return `${f}\n${s}\n${f}`;
};

export function toMarkdown(items: ExportItem[], meta: ExportMeta, t: Text): string {
	const out = [`# ${meta.title.replace(/\n/g, " ")}`, meta.facts.join(" · ")];
	for (const i of items) {
		if (i.kind === "user") out.push(`## ${t.export.you}`, i.text.replace(/^/gm, "> "));
		else if (i.kind === "answer") out.push(i.text);
		else {
			const line = `${i.bad ? "✗" : "✓"} ${i.text.replace(/\s*\n\s*/g, " ").replace(/([\\`*_<>[\]])/g, "\\$1")}`;
			out.push(i.output ? `<details>\n<summary>${escape(`${i.bad ? "✗" : "✓"} ${i.text.replace(/\s*\n\s*/g, " ")}`)}</summary>\n\n${fence(i.output)}\n\n</details>` : line);
		}
	}
	return `${out.join("\n\n")}\n`;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Markdown secukupnya: blok kode, judul, daftar, tebal, dan kode di baris. Semuanya di-escape lebih dulu. */
function prose(md: string): string {
	const inline = (s: string) => escape(s).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
	const out: string[] = [];
	let list: "ul" | "ol" | null = null;
	const close = () => {
		if (list) out.push(`</${list}>`);
		list = null;
	};
	const lines = md.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i]!;
		const open = /^\s*(`{3,}|~{3,})/.exec(l);
		if (open) {
			close();
			const code: string[] = [];
			while (++i < lines.length && !lines[i]!.trim().startsWith(open[1]!)) code.push(lines[i]!);
			out.push(`<pre><code>${escape(code.join("\n"))}</code></pre>`);
			continue;
		}
		const item = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/.exec(l);
		if (item) {
			const kind = item[1] ? "ul" : "ol";
			if (list !== kind) {
				close();
				out.push(kind === "ol" && item[2] !== "1" ? `<ol start="${Number(item[2])}">` : `<${kind}>`);
				list = kind;
			}
			out.push(`<li>${inline(item[3]!)}</li>`);
			continue;
		}
		if (!l.trim()) continue;
		close();
		const h = /^(#{1,6})\s+(.*)$/.exec(l);
		if (h) out.push(`<h3>${inline(h[2]!)}</h3>`);
		else if (/^\s*\|.*\|\s*$/.test(l)) {
			const rows = [l];
			while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1]!)) rows.push(lines[++i]!);
			const cells = rows.filter((r) => !/^[\s|:-]+$/.test(r)).map((r) => r.trim().slice(1, -1).split(/(?<!\\)\|/));
			out.push(`<table>${cells.map((c, n) => `<tr>${c.map((x) => (n ? `<td>${inline(x.trim())}</td>` : `<th>${inline(x.trim())}</th>`)).join("")}</tr>`).join("")}</table>`);
		} else out.push(`<p>${inline(l)}</p>`);
	}
	close();
	return out.join("\n");
}

const CSS = `:root{color-scheme:light dark;--ink:#1c2320;--dim:#65716b;--line:#dde3df;--soft:#f3f6f4;--accent:#0f766e;--bad:#b42318}
@media(prefers-color-scheme:dark){:root{--ink:#e5ebe8;--dim:#93a09a;--line:#2c3531;--soft:#1a211e;--accent:#5eead4;--bad:#f97066}}
*{box-sizing:border-box}body{margin:0;background:Canvas;color:var(--ink);font:16px/1.6 system-ui,sans-serif}
main{max-width:46rem;margin:0 auto;padding:2.5rem 1.1rem 5rem}h1{font-size:1.5rem;line-height:1.3;margin:0}.facts{color:var(--dim);margin:.3rem 0 2.2rem;font-size:.9rem}
.user{margin:2.4rem 0 1rem;padding:.8rem 1rem;background:var(--soft);border-radius:.5rem;white-space:pre-wrap;overflow-wrap:anywhere}
h3{font-size:1.05rem;margin:1.4rem 0 .4rem}p{margin:.6rem 0;overflow-wrap:anywhere}li{overflow-wrap:anywhere}
.tool{color:var(--dim);font-size:.9rem;margin:.35rem 0;overflow-wrap:anywhere}.bad{color:var(--bad)}summary{cursor:pointer}summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
pre{background:var(--soft);padding:.8rem 1rem;border-radius:.4rem;overflow-x:auto;font-size:.85rem;line-height:1.5}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}pre code{font-size:inherit}
table{border-collapse:collapse;display:block;overflow-x:auto;font-size:.92rem}th,td{border:1px solid var(--line);padding:.35rem .6rem;text-align:left}`;

export function toHtml(items: ExportItem[], meta: ExportMeta, lang: Lang): string {
	const body = items.map((i) => {
		if (i.kind === "user") return `<div class="user">${escape(i.text)}</div>`;
		if (i.kind === "answer") return prose(i.text);
		const line = `<span${i.bad ? ' class="bad"' : ""}>${i.bad ? "✗" : "✓"}</span> ${escape(i.text)}`;
		return i.output ? `<details class="tool"><summary>${line}</summary><pre><code>${escape(i.output)}</code></pre></details>` : `<div class="tool">${line}</div>`;
	});
	return `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">\n<title>${escape(meta.title)}</title>\n<style>${CSS}</style>\n</head>\n<body>\n<main>\n<h1>${escape(meta.title)}</h1>\n<p class="facts">${meta.facts.map(escape).join(" · ")}</p>\n${body.join("\n")}\n</main>\n</body>\n</html>\n`;
}

const slug = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "") || "chat";

/** `/export`, `/export html`, `/export catatan/hasil.html`. Berkas yang sudah ada tidak pernah ditimpa. */
export function exportTarget(args: string, project: string, title: string): { file: string; format: ExportFormat } | null {
	const arg = args.trim().replace(/^(["'])(.*)\1$/, "$2");
	const format: ExportFormat = /^html$/i.test(arg) || /\.html?$/i.test(arg) ? "html" : "md";
	const named = arg && !/^(?:md|markdown|html)$/i.test(arg) ? arg : `chat-${slug(title)}.${format}`;
	if (!/^\.(?:md|markdown|html?)$/i.test(extname(named))) return null;
	const wanted = named.startsWith("~/") ? join(homedir(), named.slice(2)) : isAbsolute(named) ? named : resolve(project, named);
	const ext = extname(wanted);
	for (let n = 1; ; n++) {
		const file = n === 1 ? wanted : join(dirname(wanted), `${basename(wanted, ext)}-${n}${ext}`);
		if (!existsSync(file)) return { file, format };
	}
}

export function writeExport(file: string, text: string): number {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text, { flag: "wx", mode: 0o600 });
	return statSync(file).size;
}
