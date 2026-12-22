/**
 * Markdown untuk jawaban agent. Penguraiannya milik pi-tui; yang diganti hanya tiga bentuk yang di sana tampil mentah atau
 * tidak terbaca di layar HP: blok kode, daftar tugas, dan tabel yang terlalu lebar.
 */

import { Markdown, type MarkdownTheme, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { highlight, paintOf } from "./highlight.ts";
import type { Style } from "./style.ts";

/** Nama bahasa yang tidak menambah keterangan apa pun. */
const NO_NAME = /^(?:|te?xt|plain(?:text)?|none|output|ascii)$/i;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function markdownTheme(s: Style): MarkdownTheme {
	return {
		heading: (x) => s.bold(s.accent(x)),
		link: s.underline,
		linkUrl: s.dim,
		code: s.name,
		codeBlock: (x) => x,
		codeBlockBorder: s.dim,
		quote: (x) => s.dim(x),
		quoteBorder: s.dim,
		hr: s.dim,
		listBullet: s.accent,
		bold: s.bold,
		italic: s.italic,
		strikethrough: s.strike,
		underline: s.underline,
	};
}

/**
 * Baris-baris satu blok kode, selebar [width]. Tanpa garis di tepinya, supaya yang disalin dari layar hanya kodenya:
 * bloknya dibedakan oleh latarnya, atau oleh jarak tepi bila warna tidak tersedia. Baris panjang dipotong tepat di batas
 * layar dan dilanjutkan di bawahnya; tidak ada satu huruf pun yang hilang, termasuk spasi.
 */
export function codeLines(code: string, lang: string, width: number, s: Style): string[] {
	const name = lang.trim().split(/[\s,{]/)[0] ?? "";
	const tinted = s.depth > 16;
	const indent = tinted ? "" : "  ";
	const room = Math.max(4, width - indent.length);
	const paint = paintOf(s);
	const rows: string[] = [];
	let row = "";
	let used = 0;
	const flush = () => {
		rows.push(tinted ? s.surface(row + " ".repeat(Math.max(0, room - used))) : row ? indent + row : "");
		row = "";
		used = 0;
	};
	for (const [text, kind] of highlight(code, name)) {
		for (const [n, line] of text.split("\n").entries()) {
			if (n) flush();
			let part = "";
			for (const { segment } of visibleWidth(line) + used <= room ? [{ segment: line }] : graphemes.segment(line)) {
				const w = visibleWidth(segment);
				if (used + w > room && used) {
					row += part && paint[kind](part);
					part = "";
					flush();
				}
				part += segment;
				used += w;
			}
			row += part && paint[kind](part);
		}
	}
	flush();
	return NO_NAME.test(name) ? rows : [s.dim(`${indent}${name}`), ...rows];
}

/** Tabel yang kolomnya akan menjadi beberapa huruf saja: satu catatan per baris, `Kepala: isi`. */
function records(md: any, token: any, width: number, context: any, theme: MarkdownTheme): string[] {
	const cell = (c: any) => md.renderInlineTokens(c?.tokens ?? [], context) as string;
	return token.rows.flatMap((row: any[], n: number) => [
		...(n ? [""] : []),
		...wrapTextWithAnsi(`${theme.quote(`${cell(token.header[0])}:`)} ${theme.bold(cell(row[0]))}`, width),
		...row.slice(1).flatMap((c, i) => {
			const text = cell(c);
			return text ? wrapTextWithAnsi(`${theme.quote(`${cell(token.header[i + 1])}:`)} ${text}`, Math.max(4, width - 2)).map((l) => `  ${l}`) : [];
		}),
	]);
}

export function makeMarkdown(text: string, s: Style): Markdown {
	const theme = markdownTheme(s);
	// Metode gambar pi-tui tidak dibuka untuk diperluas, jadi diganti di benda ini saja. Versi pi dikunci, dan
	// `test/markdown.test.ts` gagal bila bentuknya berubah.
	const md: any = new Markdown(text, 0, 0, theme);
	const token = md.renderToken.bind(md);
	const table = md.renderTable.bind(md);
	md.renderToken = (t: any, width: number, next: string | undefined, context: any): string[] => {
		if (t.type !== "code") return token(t, width, next, context);
		return [...codeLines(t.text, t.lang ?? "", width, s), ...(next && next !== "space" ? [""] : [])];
	};
	md.renderTable = (t: any, width: number, next: string | undefined, context: any): string[] => {
		const columns = t.header.length;
		const natural = t.header.reduce((n: number, h: any, i: number) => n + Math.max(...[h, ...t.rows.map((r: any[]) => r[i])].map((c) => visibleWidth(md.renderInlineTokens(c?.tokens ?? [], context)))), 0);
		if (columns < 3 || !t.rows.length || natural + columns * 3 + 1 <= width || (width - columns * 3 - 1) / columns >= 10) return table(t, width, next, context);
		return [...records(md, t, width, context, theme), ...(next && next !== "space" ? [""] : [])];
	};
	md.renderList = (t: any, depth: number, width: number, context: any): string[] => {
		const out: string[] = [];
		const indent = "    ".repeat(depth);
		const start = typeof t.start === "number" ? t.start : 1;
		for (const [i, item] of t.items.entries()) {
			const number = t.ordered ? `${start + i}. ` : "";
			const box = s.unicode ? (item.checked ? s.ok(`${s.sym.ok} `) : s.dim("□ ")) : item.checked ? "[x] " : "[ ] ";
			const plain = item.task ? number : number || "- ";
			const lead = `${plain ? theme.listBullet(plain) : ""}${item.task ? box : ""}`;
			const first = indent + lead + (context?.stylePrefix ?? "");
			const rest = indent + " ".repeat(visibleWidth(lead));
			const room = Math.max(1, width - visibleWidth(first));
			let any = false;
			for (const x of item.tokens) {
				if (x.type === "list") {
					out.push(...md.renderList(x, depth + 1, width, context));
					any = true;
					continue;
				}
				// Kotak daftar tugas sudah digambar di depan; sebagian versi pengurai juga menaruhnya di isinya.
				if (x.type === "checkbox") continue;
				for (const line of md.renderToken(x, room, undefined, context)) {
					for (const l of wrapTextWithAnsi(line, room)) {
						out.push((any ? rest : first) + l);
						any = true;
					}
				}
			}
			if (!any) out.push(first);
			if (t.loose && i < t.items.length - 1) out.push("");
		}
		return out;
	};
	return md;
}
