/** Isi chat: pesan, satu baris per kegiatan, dan baris akhir giliran. Setiap blok menyimpan hasil gambarnya per lebar. */

import { type Component, Markdown, type MarkdownTheme, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { plainText } from "@griphub-code/core";
import type { ThoughtTime, TurnSummary } from "../agent/engine.ts";
import { credits, duration, seconds, tokens } from "../format.ts";
import { visible } from "../policy-check.ts";
import type { Lang, Text } from "../text.ts";
import type { Style } from "./style.ts";

export interface View {
	style: () => Style;
	t: () => Text;
	lang: () => Lang;
	/** Ctrl+O: detail dibuka di semua blok. */
	open: () => boolean;
	project: string;
	/** Tinggi layar. */
	rows: () => number;
}

export abstract class Block implements Component {
	protected readonly v: View;
	private cache: { key: string; lines: string[] } | null = null;
	private version = 0;
	constructor(v: View) {
		this.v = v;
	}
	/** Baris kosong di atas blok ini. */
	gap = true;
	invalidate(): void {
		this.cache = null;
	}
	protected touch(): void {
		this.version++;
	}
	/** Blok yang masih berjalan digambar ulang setiap kali. */
	protected live(): boolean {
		return false;
	}
	protected abstract draw(width: number): string[];
	render(width: number): string[] {
		const key = `${width}|${this.version}|${this.v.open()}`;
		if (this.cache?.key === key && !this.live()) return this.cache.lines;
		const lines = this.draw(width);
		const out = lines.length && this.gap ? ["", ...lines] : lines;
		this.cache = { key, lines: out };
		return out;
	}
}

const pad = (width: number) => (width >= 60 ? "  " : width >= 40 ? " " : "");

/** Kiri dan kanan di satu baris; yang kanan dibuang lebih dulu bila tidak muat. */
export function sides(left: string, right: string, width: number, more: string): string {
	const room = width - visibleWidth(right) - 2;
	if (!right || room < Math.min(24, visibleWidth(left))) return truncateToWidth(left, width, more);
	const cut = truncateToWidth(left, room, more);
	return cut + " ".repeat(Math.max(2, width - visibleWidth(cut) - visibleWidth(right))) + right;
}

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

export class UserBlock extends Block {
	private readonly text: string;
	private readonly note: string;
	constructor(v: View, text: string, note = "") {
		super(v);
		this.text = plainText(text);
		this.note = note;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const inner = Math.max(8, width - 3);
		const lines = this.text.split("\n").flatMap((l) => wrapTextWithAnsi(l, inner));
		const max = this.v.open() ? Number.POSITIVE_INFINITY : 12;
		const shown = lines.length > max ? [...lines.slice(0, max - 1), s.dim(this.v.t().chat.moreLines(lines.length - max + 1))] : lines;
		if (this.note) shown.push(s.dim(this.note));
		return shown.map((l, i) => {
			const row = `${i ? "  " : `${s.accent(s.sym.prompt)} `}${l}`;
			return s.surface(row + " ".repeat(Math.max(0, width - visibleWidth(row))));
		});
	}
}

export class TextBlock extends Block {
	private md: Markdown | null = null;
	private look: Style | null = null;
	private text = "";
	set(text: string): void {
		const clean = plainText(text).trimEnd();
		if (clean === this.text) return;
		this.text = clean;
		this.md?.setText(clean);
		this.touch();
	}
	get empty(): boolean {
		return !this.text.trim();
	}
	protected draw(width: number): string[] {
		if (this.empty) return [];
		const s = this.v.style();
		if (!this.md || this.look !== s) {
			this.md = new Markdown(this.text, 0, 0, markdownTheme(s));
			this.look = s;
		}
		const p = pad(width);
		// Satu kolom di kanan dibiarkan kosong: huruf miring di kolom terakhir tidak tergambar di sebagian terminal HP.
		return this.md.render(Math.max(8, width - p.length - 1)).map((l) => (l.trim() ? p + l : ""));
	}
}

/** Lama berpikir di satu giliran, dijumlahkan dari setiap jawaban model di dalamnya. */
export class Thought {
	private readonly parts = new Map<number, ThoughtTime>();
	/** Blok yang sedang diisi, dan sejak kapan. */
	live: { block: ThinkingBlock; since: number } | null = null;

	add(message: number, time: ThoughtTime): void {
		this.parts.set(message, time);
	}
	of(message: number): ThoughtTime {
		return this.parts.get(message) ?? { ms: 0 };
	}
	get total(): ThoughtTime {
		const all = [...this.parts.values()];
		return { ms: all.reduce((n, p) => n + p.ms, 0), ...(all.some((p) => p.atMost) && { atMost: true as const }) };
	}
}

/**
 * Isi pikiran model. Selama mengalir: waktu berjalan dan beberapa baris terakhir, dengan tinggi tetap. Setelah selesai
 * dilipat menjadi satu baris per giliran berisi lamanya; bagian lain di giliran yang sama ikut terhitung di sana.
 *
 * Tidak memakai huruf miring: di sebagian terminal HP huruf miring di kolom terakhir tidak tergambar.
 */
export class ThinkingBlock extends Block {
	readonly thought: Thought;
	private readonly message: number;
	private readonly first: boolean;
	private text = "";
	constructor(v: View, thought: Thought, message: number, first: boolean) {
		super(v);
		this.thought = thought;
		this.message = message;
		this.first = first;
	}
	set(text: string): void {
		this.text = plainText(text).trim();
		this.touch();
	}
	private get running(): boolean {
		return this.thought.live?.block === this;
	}
	/** Bagian lain di giliran ini menambah lamanya, jadi yang pertama digambar ulang selama ada yang berjalan. */
	protected override live(): boolean {
		return this.running || this.first;
	}

	private title({ ms, atMost }: ThoughtTime, open: boolean, width: number, s: Style): string {
		const t = this.v.t().chat;
		const mark = this.running ? s.accent(s.animate ? s.sym.spinner[Math.floor(Date.now() / 100) % s.sym.spinner.length]! : s.sym.run) : s.accent(s.sym.think);
		const lang = this.v.lang();
		// Batas atas ditulis "<2 dtk": detik penuh berikutnya, supaya tidak terbaca sebagai angka terukur.
		const time = this.running ? duration(ms, lang) : atMost ? `<${duration((Math.floor(ms / 1_000) + 1) * 1_000, lang)}` : (ms < 10_000 ? seconds : duration)(ms, lang);
		const head = `${mark} ${s.bold(s.accent(t.thinking))}${time ? ` ${s.accent2(time)}` : ""}`;
		if (!this.first) return truncateToWidth(head, width, "");
		const key = `${head}${s.dim(` ${s.sym.dot} `)}${s.name("Ctrl+O")}`;
		const full = `${key} ${s.dim(open ? t.toFold : t.toView)}`;
		return [full, key, head].find((l) => visibleWidth(l) <= width) ?? truncateToWidth(head, width, "");
	}

	protected draw(width: number): string[] {
		if (!this.text) return [];
		const s = this.v.style();
		const p = pad(width);
		const inner = width - p.length;
		const open = this.v.open();
		const own = this.thought.of(this.message);
		const bar = (l: string, paint: (x: string) => string = s.dim) => `${p}${s.accent(s.sym.line)} ${paint(l)}`;
		const wrapped = (text: string) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, Math.max(8, inner - 3)));
		if (this.running) {
			const head = p + this.title({ ms: own.ms + Date.now() - this.thought.live!.since }, open, inner, s);
			if (open) return [head, ...wrapped(this.text).map((l) => bar(l))];
			const rows = this.v.rows() >= 20 ? 3 : this.v.rows() >= 14 ? 2 : 1;
			// Paragraf dilipat dari awalnya, supaya baris yang sudah tampil tidak bergeser saat teksnya bertambah.
			const tail = wrapped(this.text.split("\n").filter((l) => l.trim()).slice(-rows).join("\n")).slice(-rows);
			return [head, ...Array.from({ length: rows }, (_, i) => bar(tail[i] ?? "", i === tail.length - 1 ? (x) => x : s.dim))];
		}
		if (open) return [p + this.title(own, true, inner, s), ...wrapped(this.text).map((l) => bar(l))];
		return this.first ? [p + this.title(this.thought.total, false, inner, s)] : [];
	}
}

export type NoteTone = "info" | "ok" | "warn" | "bad";

export class NoteBlock extends Block {
	private readonly text: string;
	private readonly tone: NoteTone;
	constructor(v: View, text: string, tone: NoteTone = "info") {
		super(v);
		this.text = text;
		this.tone = tone;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const p = pad(width);
		const mark = { info: s.dim(s.sym.dot), ok: s.ok(s.sym.ok), warn: s.warn("!"), bad: s.bad(s.sym.fail) }[this.tone];
		const paint = { info: s.dim, ok: (x: string) => x, warn: (x: string) => x, bad: (x: string) => x }[this.tone];
		const indent = " ".repeat(visibleWidth(mark) + 1);
		return this.text.split("\n").flatMap((l) => wrapTextWithAnsi(paint(l), Math.max(8, width - p.length - indent.length))).map((l, i) => p + (i ? indent : `${mark} `) + l);
	}
}

/** Kepala layar: disusun ulang setiap kali, karena saldo dan pengumumannya bisa berubah. */
export class LinesBlock extends Block {
	private readonly make: (width: number, s: Style) => string[];
	constructor(v: View, make: (width: number, s: Style) => string[]) {
		super(v);
		this.make = make;
	}
	protected override live(): boolean {
		return true;
	}
	protected draw(width: number): string[] {
		const p = pad(width);
		return this.make(Math.max(8, width - p.length), this.v.style()).map((l) => (l ? p + l : ""));
	}
}

// --- kegiatan --------------------------------------------------------------------------------------------------------

type ToolState = "running" | "asking" | "done" | "failed" | "denied" | "stopped";

interface Call {
	id: string;
	name: string;
	args: any;
	state: ToolState;
	started: number;
	ended?: number;
	output?: string;
	details?: any;
	tail?: string;
	why?: string;
}

const short = (path: string, project: string) => {
	const p = String(path ?? "");
	return visible(p.startsWith(`${project}/`) ? p.slice(project.length + 1) : p);
};
const folder = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".");

/** Diff pi (`+12 teks`, `-12 teks`, ` 12 teks`) menjadi baris bernomor. */
export function diffLines(diff: string, width: number, s: Style): { lines: string[]; plus: number; minus: number } {
	const rows = plainText(diff).split("\n").map((l) => /^([+\- ])\s*(\d*) ?(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null);
	const digits = Math.max(2, ...rows.map((m) => m[2]!.length));
	let plus = 0;
	let minus = 0;
	const lines = rows.map((m) => {
		const [, sign, n, text] = m;
		if (sign === "+") plus++;
		if (sign === "-") minus++;
		if (!n && /^\.{3}/.test(text!)) return s.dim(`${" ".repeat(digits)} ${s.sym.line} ${s.sym.more}`);
		const body = truncateToWidth(text!.replaceAll("\t", "  "), Math.max(4, width - digits - 5), s.sym.more);
		const row = `${n!.padStart(digits)} ${s.sym.line} ${sign} ${body}`;
		return sign === "+" ? s.ok(row) : sign === "-" ? s.bad(row) : s.dim(row);
	});
	return { lines, plus, minus };
}

/** Satu baris per kegiatan. Bacaan yang beruntun digabung: "Membaca 3 berkas". */
export class ToolBlock extends Block {
	private readonly calls: Call[] = [];
	private readonly now: () => number;
	constructor(v: View, now: () => number = Date.now) {
		super(v);
		this.now = now;
	}

	/** Apakah [name] bisa digabung ke blok ini. */
	accepts(name: string): boolean {
		return this.calls.length > 0 && name === "read" && this.calls.every((c) => c.name === "read" && c.state !== "denied" && c.state !== "asking");
	}
	has(id: string): boolean {
		return this.calls.some((c) => c.id === id);
	}
	start(id: string, name: string, args: any): void {
		this.calls.push({ id, name, args: args ?? {}, state: "running", started: this.now() });
		this.touch();
	}
	update(id: string, change: Partial<Call>): void {
		const c = this.calls.find((x) => x.id === id);
		if (!c) return;
		Object.assign(c, change);
		if (change.state && change.state !== "running" && change.state !== "asking") c.ended ??= this.now();
		this.touch();
	}
	state(id: string): ToolState | undefined {
		return this.calls.find((x) => x.id === id)?.state;
	}
	/** Yang belum selesai saat giliran berhenti. */
	stop(): void {
		for (const c of this.calls) if (c.state === "running" || c.state === "asking") this.update(c.id, { state: "stopped" });
	}
	protected override live(): boolean {
		return this.calls.some((c) => c.state === "running" && c.name === "bash");
	}
	/** Untuk baris kerja di bawah. */
	get active(): Call | undefined {
		return this.calls.findLast((c) => c.state === "running");
	}

	private title(c: Call, s: Style): string {
		const t = this.v.t().tool;
		const a = c.args;
		const p = short(a.path ?? "", this.v.project);
		const n = s.name;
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
				return a.pattern ? t.find(n(visible(String(a.pattern)))) : t.list(n(short(a.path ?? ".", this.v.project)));
			case "bash":
				return t.bash(n(visible(String(a.command ?? "").trim())));
			default:
				return t.other(n(visible(c.name)));
		}
	}

	private right(c: Call, s: Style): string {
		const t = this.v.t().tool;
		const lang = this.v.lang();
		if (c.state === "asking") return s.warn(t.asking);
		if (c.state === "denied") return s.warn(t.denied);
		if (c.state === "stopped") return s.dim(t.stopped);
		if (c.name === "bash") {
			const ms = (c.ended ?? this.now()) - c.started;
			if (c.state === "running") return ms >= 1_000 ? s.accent2(duration(ms, lang)) : "";
			const code = c.details?.ended === "timeout" ? t.timeout : c.details?.code ? t.code(c.details.code) : "";
			return [code && s.bad(code), ms >= 100 ? s.accent2(seconds(c.details?.ms ?? ms, lang)) : ""].filter(Boolean).join(` ${s.dim(s.sym.dot)} `);
		}
		if (c.state !== "done") return "";
		if (c.name === "grep") return s.dim(t.hits(c.details?.matches ?? 0));
		if (c.name === "find") return s.dim(t.files(c.details?.files ?? 0));
		if (c.name === "write") return s.ok(`+${String(c.args.content ?? "").replace(/\n$/, "").split("\n").length}`);
		return "";
	}

	private mark(state: ToolState, s: Style): string {
		return { running: s.accent2(s.sym.run), asking: s.warn(s.sym.ask), done: s.ok(s.sym.ok), failed: s.bad(s.sym.fail), denied: s.warn(s.sym.stop), stopped: s.dim(s.sym.stop) }[state];
	}

	private one(c: Call, width: number, s: Style): string[] {
		const p = pad(width);
		const t = this.v.t();
		const mark = this.mark(c.state, s);
		const indent = p + " ".repeat(visibleWidth(mark) + 1);
		const inner = Math.max(8, width - indent.length);
		let right = this.right(c, s);
		const under: string[] = [];
		const open = this.v.open();
		// Kode keluar sudah tampil di kanan; kalimatnya ditulis untuk model.
		const output = c.name === "bash" ? c.output?.replace(/\n*Command (?:exited with code \d+|timed out after \d+ seconds and was stopped)\.$/, "") : c.output;
		if (c.name === "edit" && c.state === "done" && c.details?.diff) {
			const d = diffLines(c.details.diff, inner, s);
			right = `${s.ok(`+${d.plus}`)} ${s.bad(`${s.sym.minus}${d.minus}`)}`;
			const changed = d.lines;
			const max = open ? 400 : 10;
			under.push(...changed.slice(0, max));
			if (changed.length > max) under.push(s.dim(t.chat.moreLines(changed.length - max)));
		} else if (c.name === "write" && open && c.state === "done") under.push(...clip(String(c.args.content ?? ""), 60, inner, s, t));
		else if (c.state === "denied" && c.why) under.push(...wrapTextWithAnsi(s.dim(c.why), inner));
		else if (c.state === "failed" && output) under.push(...clip(output, open ? 200 : 8, inner, s, t, "end"));
		else if (open && output && c.name !== "edit") under.push(...clip(output, 60, inner, s, t));
		// Perintah panjang ditampilkan utuh saat detail dibuka.
		const title = this.title(c, s);
		const head = open && visibleWidth(title) > inner - visibleWidth(right) - 2 ? wrapTextWithAnsi(title, inner).map((l, i) => (i ? indent : `${p}${mark} `) + l) : [`${p}${mark} ${sides(title, right, inner, s.sym.more)}`];
		return [...head, ...under.map((l) => indent + l)];
	}

	protected draw(width: number): string[] {
		const s = this.v.style();
		if (this.calls.length > 1 && !this.v.open() && this.calls.every((c) => c.name === "read" && (c.state === "done" || c.state === "running"))) {
			const running = this.calls.some((c) => c.state === "running");
			const p = pad(width);
			const mark = this.mark(running ? "running" : "done", s);
			const paths = [...new Set(this.calls.map((c) => short(c.args.path, this.v.project)))];
			const folders = [...new Set(paths.map(folder))];
			const where = folders.length === 1 && folders[0] === "." ? paths.join(", ") : folders.join(", ");
			const inner = width - p.length - visibleWidth(mark) - 1;
			const title = this.v.t().tool.reads(paths.length);
			return [`${p}${mark} ${sides(title, s.name(truncateToWidth(where, Math.max(0, inner - visibleWidth(title) - 4), s.sym.more)), inner, s.sym.more)}`];
		}
		return this.calls.flatMap((c) => this.one(c, width, s));
	}
}

function clip(text: string, max: number, width: number, s: Style, t: Text, from: "start" | "end" = "start"): string[] {
	const lines = plainText(text).trimEnd().split("\n").flatMap((l) => wrapTextWithAnsi(l.replaceAll("\t", "  "), Math.max(8, width - 2)));
	const bar = (l: string) => s.dim(`${s.sym.line} `) + s.dim(l);
	if (lines.length <= max) return lines.map(bar);
	const rest = s.dim(t.chat.moreLines(lines.length - max));
	return from === "end" ? [rest, ...lines.slice(-max).map(bar)] : [...lines.slice(0, max).map(bar), rest];
}

/** `!perintah` milik pengguna. */
export class ShellBlock extends Block {
	private readonly command: string;
	private readonly silent: boolean;
	private output = "";
	private done: { code: number | null; ms: number; ended: string } | null = null;
	private readonly started = Date.now();
	constructor(v: View, command: string, silent: boolean) {
		super(v);
		this.command = command;
		this.silent = silent;
	}
	set(output: string, done: ShellBlock["done"] = null): void {
		this.output = output;
		this.done = done;
		this.touch();
	}
	protected override live(): boolean {
		return !this.done;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t();
		const p = pad(width);
		const lang = this.v.lang();
		const mark = !this.done ? s.accent2(s.sym.run) : this.done.code === 0 ? s.ok(s.sym.ok) : s.bad(s.sym.fail);
		const right = !this.done ? s.accent2(duration(Date.now() - this.started, lang)) : [this.done.code ? s.bad(t.tool.code(this.done.code)) : "", this.silent ? s.dim(t.chat.notShared) : ""].filter(Boolean).join(s.dim(` ${s.sym.dot} `));
		const indent = p + " ".repeat(visibleWidth(mark) + 1);
		return [`${p}${mark} ${sides(`${s.dim("$")} ${s.name(visible(this.command))}`, right, width - indent.length, s.sym.more)}`, ...(this.output.trim() ? clip(this.output, this.v.open() ? 400 : 20, width - indent.length, s, t, "end").map((l) => indent + l) : [])];
	}
}

/** `✓ Selesai · 1 mnt 15 dtk   ✦ gpt-6.1-terra · 24k token · ~0,42 kredit` */
export class TurnBlock extends Block {
	private sum: TurnSummary;
	constructor(v: View, sum: TurnSummary) {
		super(v);
		this.sum = sum;
	}
	set(sum: TurnSummary): void {
		this.sum = sum;
		this.touch();
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t().chat;
		const lang = this.v.lang();
		const u = this.sum;
		const p = pad(width);
		const limited = u.error?.code?.startsWith("limit_") === true;
		const state = u.error && !limited ? s.bad(`${s.sym.fail} ${t.failed}`) : u.aborted || limited ? s.dim(`${s.sym.stop} ${t.stopped}`) : s.ok(`${s.sym.ok} ${t.done}`);
		const cost = u.unpriced && !u.settled ? t.costUnknown : t.cost(`${u.settled ? "" : "~"}${credits(u.credits, lang)}`);
		const model = u.models.length ? `${u.auto ? `${s.accent(s.sym.auto)} ` : ""}${s.accent(u.models.join(` ${s.sym.arrow} `))}` : "";
		const dot = s.dim(` ${s.sym.dot} `);
		const left = `${state}${dot}${s.accent2((u.ms < 10_000 ? seconds : duration)(u.ms, lang))}`;
		const facts = [model, u.tokens ? s.dim(t.tokens(tokens(u.tokens, lang))) : "", u.requests || u.credits ? cost : ""].filter(Boolean);
		const one = `${left}${facts.length ? `   ${facts.join(dot)}` : ""}`;
		const lines = visibleWidth(one) + p.length <= width ? [one] : [left, ...wrapFacts(facts, dot, width - p.length)];
		if (this.v.open() && u.requests) lines.push(s.dim(t.requests(u.requests, u.floored)));
		return lines.map((l) => p + l);
	}
}

function wrapFacts(facts: string[], dot: string, width: number): string[] {
	const out: string[] = [];
	for (const f of facts) {
		const now = out.at(-1);
		if (now !== undefined && visibleWidth(now) + visibleWidth(dot) + visibleWidth(f) <= width) out[out.length - 1] = now + dot + f;
		else out.push(truncateToWidth(f, width, ""));
	}
	return out;
}
