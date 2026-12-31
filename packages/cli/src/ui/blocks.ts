/** Isi chat: pesan, satu baris per kegiatan, dan baris akhir giliran. Setiap blok menyimpan hasil gambarnya per lebar. */

import { type Component, type Markdown, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { failureExcerpt, plainText, withoutNotes } from "@griphub-code/core";
import type { AgentNews } from "../agent/agent-log.ts";
import type { JobDetails, ThoughtTime, TurnSummary } from "../agent/engine.ts";
import { credits, duration, seconds, speed, tokens } from "../format.ts";
import type { Asked } from "../agent/ask.ts";
import type { AgentStep, AgentView } from "../agent/subagents.ts";
import { cleanPass, type TestOutcome } from "../agent/verify.ts";
import { testLine, testNotes } from "../messages.ts";
import { visible } from "../policy-check.ts";
import { short, toolTitle } from "../titles.ts";
import { atText } from "../schedule.ts";
import type { Lang, Text } from "../text.ts";
import { makeMarkdown } from "./markdown.ts";
import type { Style } from "./style.ts";

export { shortCommand, toolTitle } from "../titles.ts";

export interface View {
	style: () => Style;
	t: () => Text;
	lang: () => Lang;
	/** Ctrl+O: detail dibuka di semua blok. */
	open: () => boolean;
	project: string;
	/** Tinggi layar. */
	rows: () => number;
	/** Endpoint khusus: biaya dalam kredit tidak diketahui, jadi tidak ditulis. */
	custom: () => boolean;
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
	protected get spaced(): boolean {
		return this.gap;
	}
	/** Blok yang tidak menggambar apa pun selama detail dilipat; langkah di kedua sisinya tetap satu rangkaian. */
	get blank(): boolean {
		return false;
	}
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
		const out = lines.length && this.spaced ? ["", ...lines] : lines;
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
	override get blank(): boolean {
		return this.empty;
	}
	protected draw(width: number): string[] {
		if (this.empty) return [];
		const s = this.v.style();
		if (!this.md || this.look !== s) {
			this.md = makeMarkdown(this.text, s);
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
		const ms = all.reduce((n, p) => n + p.ms, 0);
		// Tanda "<" hanya bila bagian yang tidak terukur memang bisa mengubah angkanya.
		const loose = all.reduce((n, p) => n + (p.atMost ? p.ms : 0), 0);
		return { ms, ...(loose > ms * 0.2 && { atMost: true as const }) };
	}
}

/**
 * Isi pikiran model. Selama mengalir: waktu berjalan dan tiga baris yang terus bergulir, dengan tinggi tetap. Sebagian model
 * mengirim seluruh pikirannya dalam sekejap; isinya tetap digulirkan sampai habis selagi jawabannya berjalan. Setelah itu
 * dilipat menjadi satu baris per giliran berisi lamanya; bagian lain di giliran yang sama ikut terhitung di sana.
 *
 * Tidak memakai huruf miring: di sebagian terminal HP huruf miring di kolom terakhir tidak tergambar.
 */
/** Kecepatan bergulir dalam huruf per detik, paling lama sekian setelah modelnya selesai berpikir, lalu jeda sebelum dilipat. */
const ROLL = { pace: 260, most: 4_000, rest: 700 };

export class ThinkingBlock extends Block {
	readonly thought: Thought;
	private readonly message: number;
	private readonly first: boolean;
	private text = "";
	/** Sudah digulirkan sampai huruf ke berapa, dan kapan terakhir maju. `null`: tidak sedang digulirkan. */
	private roll: { shown: number; at: number; end: number | null } | null = null;
	constructor(v: View, thought: Thought, message: number, first: boolean) {
		super(v);
		this.thought = thought;
		this.message = message;
		this.first = first;
	}
	set(text: string): void {
		// Judul ringkasan dari model GPT datang sebagai **tebal**.
		this.text = plainText(text).replaceAll("**", "").trim();
		this.touch();
	}
	/** Tidak ada isi pikiran: tidak tergambar, juga saat detail dibuka. */
	get empty(): boolean {
		return !this.text;
	}
	private get running(): boolean {
		return this.thought.live?.block === this;
	}
	override get blank(): boolean {
		return !this.first;
	}
	/** Mulai digulirkan, dan [close] saat modelnya selesai berpikir. */
	begin(): void {
		this.roll ??= { shown: 0, at: Date.now(), end: null };
		this.roll.end = null;
	}
	close(): void {
		if (this.roll && this.roll.end === null) this.roll.end = Date.now() + Math.min(ROLL.most, ((this.text.length - this.roll.shown) / ROLL.pace) * 1_000);
	}
	/** Dilipat saat itu juga: dihentikan, atau pikiran berikutnya sudah mulai. */
	finish(): void {
		this.roll = null;
		this.touch();
	}
	/** Masih ada yang digulirkan, atau baru saja habis dan masih sempat dibaca. */
	get rolling(): boolean {
		if (!this.roll) return false;
		if (this.roll.end !== null && Date.now() >= this.roll.end + ROLL.rest) this.finish();
		return this.roll !== null;
	}
	private advance(animate: boolean): string {
		const r = this.roll!;
		const now = Date.now();
		const left = this.text.length - r.shown;
		const pace = r.end === null ? Math.max(ROLL.pace, left) : left / Math.max(0.001, (r.end - r.at) / 1_000);
		r.shown = !animate || (r.end !== null && now >= r.end) ? this.text.length : Math.min(this.text.length, r.shown + Math.max(0, (pace * (now - r.at)) / 1_000));
		r.at = now;
		return this.text.slice(0, Math.ceil(r.shown));
	}
	/** Bagian lain di giliran ini menambah lamanya, jadi yang pertama digambar ulang selama ada yang berjalan. */
	protected override live(): boolean {
		return this.running || this.first || this.rolling;
	}

	private title({ ms, atMost }: ThoughtTime, open: boolean, width: number, s: Style): string {
		const t = this.v.t().chat;
		const mark = this.running ? s.accent(s.animate ? s.sym.spinner[Math.floor(Date.now() / 100) % s.sym.spinner.length]! : s.sym.run) : s.accent(s.sym.think);
		const lang = this.v.lang();
		// Pikiran yang tiba sekaligus hanya diketahui sejak permintaannya dikirim. Bila lama, hampir semuanya memang
		// berpikir, jadi "~23 dtk". Bila sebentar, jaringanlah yang dominan, jadi batas atasnya: "<2 dtk".
		const time = this.running ? duration(ms, lang) : atMost ? (ms >= 5_000 ? `~${duration(ms, lang)}` : `<${duration((Math.floor(ms / 1_000) + 1) * 1_000, lang)}`) : (ms < 10_000 ? seconds : duration)(ms, lang);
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
		if (this.running || (this.rolling && !open)) {
			const head = p + this.title(this.running ? { ms: own.ms + Date.now() - this.thought.live!.since } : own, open, inner, s);
			if (open) return [head, ...wrapped(this.text).map((l) => bar(l))];
			const rows = this.v.rows() >= 20 ? 3 : this.v.rows() >= 14 ? 2 : 1;
			// Paragraf dilipat dari awalnya, supaya baris yang sudah tampil tidak bergeser saat teksnya bertambah.
			const seen = this.roll ? this.advance(s.animate) : this.text;
			const tail = wrapped(seen.split("\n").filter((l) => l.trim()).slice(-rows).join("\n")).slice(-rows);
			// Selama masih ditulis tingginya tetap, supaya layar tidak naik turun. Sesudahnya yang pendek tidak perlu baris kosong.
			return [head, ...Array.from({ length: this.running ? rows : Math.min(rows, wrapped(this.text.split("\n").filter((l) => l.trim()).join("\n")).length) }, (_, i) => bar(tail[i] ?? "", i === tail.length - 1 ? (x) => x : s.dim))];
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

/** Pertanyaan agent beserta jawabannya. */
export class AskBlock extends Block {
	private readonly d: Asked;
	constructor(v: View, d: Asked) {
		super(v);
		this.d = d;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t().question;
		const p = pad(width);
		const room = Math.max(8, width - p.length - 4);
		const row = (mark: string, text: string) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, room)).map((l, i) => `  ${i ? "  " : mark}${l}`);
		const reply = (text: string, on = true) => row(on ? s.ok(`${s.sym.prompt} `) : s.dim(`${s.sym.prompt} `), on ? s.bold(visible(text)) : s.dim(text));
		const whole = this.d.said !== undefined || this.d.none;
		return [
			`${s.warn("?")} ${t.name}`,
			...this.d.asked.flatMap((x) => [...row("", s.dim(visible(x.q))), ...(whole ? [] : x.a.length || x.own ? [...x.a, ...(x.own ? [x.own] : [])].flatMap((a) => reply(a)) : reply(t.skipped, false))]),
			...(this.d.said !== undefined ? reply(this.d.said) : this.d.none ? reply(t.none, false) : this.d.auto ? row("", s.dim(t.auto)) : []),
		].map((l) => p + l);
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
	/** Panggilannya masih ditulis model. */
	draft?: boolean;
}

/** `1 mnt 5 dtk · ~0,12 kredit`, atau keadaannya bila tidak selesai biasa. */
export function agentFacts(v: AgentView, t: Text, lang: Lang, s: Style): string {
	const state = v.state === "done" || v.state === "running" ? "" : t.agents.state[v.state];
	const paint = v.state === "failed" ? s.bad : v.state === "waiting" || v.state === "stopped" || v.state === "sent" ? s.dim : s.warn;
	return [state && paint(state), v.ms >= 1_000 && s.accent2(duration(v.ms, lang)), v.credits > 0 && s.dim(t.chat.cost(`${v.estimated ? "~" : ""}${credits(v.credits, lang)}`))].filter(Boolean).join(s.dim(` ${s.sym.dot} `));
}

/**
 * Langkah dan hasilnya di satu baris, hasilnya langsung di belakang nama: `✓ Melihat isi folder ini · 218 berkas`.
 * Bila tidak muat, judulnya yang dipotong; hasilnya selalu terlihat.
 */
export function behind(title: string, result: string, width: number, s: Style): string {
	if (!result) return truncateToWidth(title, width, s.sym.more);
	const dot = s.dim(` ${s.sym.dot} `);
	const room = width - visibleWidth(result) - visibleWidth(dot);
	const cut = room >= Math.min(8, visibleWidth(title)) ? truncateToWidth(title, room, s.sym.more) : truncateToWidth(title, Math.min(8, Math.max(1, width - 4)), s.sym.more);
	return truncateToWidth(cut + dot + result, width, s.sym.more);
}
const folder = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".");

/** Diff pi (`+12 teks`, `-12 teks`, ` 12 teks`) menjadi baris bernomor. */
export function diffLines(diff: string, width: number, s: Style, whole = false): { lines: string[]; plus: number; minus: number } {
	const rows = plainText(diff).split("\n").map((l) => /^([+\- ])\s*(\d*) ?(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null);
	const digits = Math.max(2, ...rows.map((m) => m[2]!.length));
	let plus = 0;
	let minus = 0;
	const lines = rows.flatMap((m) => {
		const [, sign, n, text] = m;
		if (sign === "+") plus++;
		if (sign === "-") minus++;
		if (!n && /^\.{3}/.test(text!)) return s.dim(`${" ".repeat(digits)} ${s.sym.line} ${s.sym.more}`);
		const room = Math.max(4, width - digits - 5);
		const code = text!.replaceAll("\t", "  ");
		const paint = sign === "+" ? s.ok : sign === "-" ? s.bad : s.dim;
		const parts = whole ? wrapTextWithAnsi(code, room) : [truncateToWidth(code, room, s.sym.more)];
		return (parts.length ? parts : [""]).map((body, i) => paint(`${(i ? "" : n!).padStart(digits)} ${s.sym.line} ${i ? " " : sign} ${body}`));
	});
	return { lines, plus, minus };
}

/** Yang tetap terlihat setelah langkah-langkahnya dilipat: perubahan, yang disimpan, dan semua yang tidak berjalan mulus. */
const keeps = (c: Call): boolean => c.state !== "done" || ["edit", "write", "remember", "job", "automation"].includes(c.name) || (c.name === "subagent" && c.details?.state !== undefined && !["done", "sent"].includes(c.details.state));

/** `utuh`: detail dibuka. `ringkas`: sudah dilipat, jadi satu baris saja. `langkah`: di layar subagent. */
type Look = "biasa" | "utuh" | "ringkas" | "langkah";

/** Satu baris per kegiatan. Bacaan yang beruntun digabung: "Membaca 3 berkas". */
export class ToolBlock extends Block {
	private readonly calls: Call[] = [];
	private readonly now: () => number;
	/** Rangkaian langkah yang dilipat bersama setelah gilirannya selesai; ringkasannya digambar oleh yang pertama. */
	private group: ToolBlock[] | null = null;
	constructor(v: View, now: () => number = Date.now) {
		super(v);
		this.now = now;
	}

	/** Apakah [name] bisa digabung ke blok ini. */
	accepts(name: string): boolean {
		return this.calls.length > 0 && !this.group && name === "read" && this.calls.every((c) => c.name === "read" && c.state !== "denied" && c.state !== "asking");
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
		if (this.group?.[0] !== this) this.group?.[0]!.touch();
	}
	/** Panggilan yang ditulis setengah lalu terputus: tidak pernah dijalankan, jadi tidak meninggalkan jejak. */
	drop(id: string): void {
		const i = this.calls.findIndex((x) => x.id === id);
		if (i < 0) return;
		this.calls.splice(i, 1);
		this.touch();
	}
	drafts(id: string): boolean {
		return this.calls.find((x) => x.id === id)?.draft === true;
	}
	override get blank(): boolean {
		return !this.calls.length;
	}
	state(id: string): ToolState | undefined {
		return this.calls.find((x) => x.id === id)?.state;
	}
	/** Yang belum selesai saat giliran berhenti. */
	stop(): void {
		for (const c of this.calls) if (c.state === "running" || c.state === "asking") this.update(c.id, { state: "stopped" });
	}
	get folded(): boolean {
		return this.group !== null;
	}
	static fold(group: ToolBlock[]): void {
		for (const b of group) {
			b.group = group;
			b.touch();
		}
	}
	protected override live(): boolean {
		return this.calls.some((c) => c.state === "running");
	}
	/**
	 * Baris kosong di atas langkah ini saat detail dibuka (Ctrl+O). Bisa berbeda dari [gap]: pikiran di antara dua langkah
	 * hanya tergambar saat detail dibuka, jadi saat dilipat kedua langkah tetap rapat.
	 */
	gapOpen: boolean | undefined;
	/** Di dalam lipatan, baris yang tersisa merapat ke ringkasannya. */
	protected override get spaced(): boolean {
		const open = this.v.open();
		return (open ? (this.gapOpen ?? this.gap) : this.gap) && (!this.group || this.group[0] === this || open);
	}
	/** Untuk baris kerja di bawah. */
	get active(): Call | undefined {
		return this.calls.findLast((c) => c.state === "running");
	}

	private right(c: Call, s: Style): string {
		const t = this.v.t().tool;
		const lang = this.v.lang();
		if (c.state === "asking") return s.warn(t.asking);
		if (c.state === "denied") return s.warn(t.denied);
		if (c.state === "stopped") return s.dim(t.stopped);
		if (c.name === "subagent" && c.details?.state) {
			const v: AgentView = c.details;
			return agentFacts(c.state === "running" && ["running", "closing"].includes(v.state) ? { ...v, ms: this.now() - c.started } : v, this.v.t(), lang, s);
		}
		const ms = (c.ended ?? this.now()) - c.started;
		// Semua yang menunggu lama (perintah, web, server MCP) memperlihatkan bahwa ia masih berjalan.
		if (c.state === "running" && c.draft && (c.name === "write" || c.name === "edit")) return c.output ? s.ok(`+${c.output.replace(/\n$/, "").split("\n").length}`) : "";
		if (c.state === "running") return ms >= 1_000 ? s.accent2(duration(ms, lang)) : "";
		if (c.name === "bash") {
			const code = c.details?.ended === "timeout" ? t.timeout : c.details?.code ? t.code(c.details.code) : "";
			return [code && s.bad(code), c.details?.blocked ? s.warn(this.v.t().sandbox.blocked) : "", ms >= 100 ? s.accent2(seconds(c.details?.ms ?? ms, lang)) : ""].filter(Boolean).join(` ${s.dim(s.sym.dot)} `);
		}
		if (c.state !== "done") return "";
		if (c.name === "automation") return c.details?.next ? s.ok(this.v.t().automation.next(atText(c.details.next, lang))) : "";
		if (c.name === "web_search") return s.dim(this.v.t().web.sources(c.details?.sources?.length ?? 0));
		if (c.name === "web_fetch") return c.details?.moved ? s.dim(this.v.t().web.moved) : s.dim(this.v.t().web.chars(tokens(c.details?.chars ?? 0, lang)));
		if (c.name === "grep") return s.dim(t.hits(c.details?.matches ?? 0));
		if (c.name === "find") return s.dim(t.files(c.details?.files ?? 0));
		if (c.name === "write") return s.ok(`+${c.details?.plus ?? String(c.args.content ?? "").replace(/\n$/, "").split("\n").length}`);
		if (c.name === "edit" && c.details?.plus !== undefined) return `${s.ok(`+${c.details.plus}`)} ${s.bad(`${s.sym.minus}${c.details.minus}`)}`;
		return "";
	}

	private mark(state: ToolState, s: Style): string {
		return { running: s.accent2(s.sym.run), asking: s.warn(s.sym.ask), done: s.ok(s.sym.ok), failed: s.bad(s.sym.fail), denied: s.warn(s.sym.stop), stopped: s.dim(s.sym.stop) }[state];
	}

	private one(c: Call, width: number, s: Style, look: Look = this.v.open() ? "utuh" : "biasa"): string[] {
		const p = look === "langkah" ? "" : pad(width);
		const t = this.v.t();
		const mark = this.mark(c.state, s);
		const indent = p + " ".repeat(visibleWidth(mark) + 1);
		const inner = Math.max(8, width - indent.length);
		let right = this.right(c, s);
		const under: string[] = [];
		const open = look === "utuh";
		const brief = look === "ringkas";
		// Kode keluar sudah tampil di kanan; kalimatnya ditulis untuk model.
		const output = c.name === "bash" && c.output ? withoutNotes(c.output) : c.output;
		if (c.name === "edit" && c.state === "done" && c.details?.diff) {
			const d = diffLines(c.details.diff, inner, s, open);
			right = `${s.ok(`+${d.plus}`)} ${s.bad(`${s.sym.minus}${d.minus}`)}`;
			const max = brief ? 0 : open ? 400 : 10;
			under.push(...d.lines.slice(0, max));
			if (!brief && d.lines.length > max) under.push(s.dim(t.chat.moreLines(d.lines.length - max)));
		} else if (c.name === "write" && open && c.state === "done") under.push(...clip(String(c.args.content ?? ""), 60, inner, s, t));
		else if (c.state === "denied" && c.why) under.push(...wrapTextWithAnsi(s.dim(c.why), inner));
		else if (look === "langkah" && c.state === "failed" && c.why) under.push(...clip(c.why, 4, inner, s, t, "end"));
		// Yang sedang ditulis atau dijalankan: beberapa baris terakhirnya, setinggi tetap supaya layar tidak naik turun.
		else if (c.state === "running" && c.output?.trim() && look !== "ringkas" && ["write", "edit", "bash"].includes(c.name)) {
			const last = plainText(c.output).trimEnd().split("\n").slice(-(open ? 20 : 3));
			under.push(...last.map((l) => s.dim(`${s.sym.line} ${truncateToWidth(l.replaceAll("\t", "  "), Math.max(8, inner - 2), s.sym.more)}`)));
		} else if (c.state === "failed" && c.details?.problem && t.web.failed[c.details.problem as keyof typeof t.web.failed]) under.push(...wrapTextWithAnsi(s.dim(t.web.failed[c.details.problem as keyof typeof t.web.failed]), inner));
		else if (c.state === "failed" && output) under.push(...clip(output, open ? 200 : brief ? 3 : 8, inner, s, t, "end"));
		else if ((open || look === "langkah") && output && c.name !== "edit") under.push(...clip(output, open ? 60 : 3, inner, s, t));
		const title = toolTitle(c, this.v.t(), this.v.project, s.name);
		// Path dan perintah panjang ditampilkan utuh saat detail dibuka, dan keterangannya tidak hilang.
		const whole = open || look === "langkah";
		let head: string[];
		const dot = s.dim(` ${s.sym.dot} `);
		if (whole && visibleWidth(title) > inner - (right ? visibleWidth(right) + visibleWidth(dot) : 0)) {
			head = wrapTextWithAnsi(title, inner);
			if (right) {
				const last = head.at(-1)!;
				if (visibleWidth(last) + visibleWidth(dot) + visibleWidth(right) <= inner) head[head.length - 1] = last + dot + right;
				else head.push(right);
			}
		} else head = [behind(title, right, inner, s)];
		return [...head.map((l, i) => (i ? indent : `${p}${mark} `) + l), ...under.map((l) => indent + l)];
	}

	/** Satu langkah subagent, dengan bentuk yang sama seperti di chat. */
	static step(v: View, x: Extract<AgentStep, { kind: "tool" }>, output: string, width: number, elapsed: number): string[] {
		const b = new ToolBlock(v, () => elapsed);
		// Isi berkas yang dibaca tidak ditampilkan: judulnya sudah cukup, dan panjangnya menenggelamkan langkah lain.
		return b.one({ id: "", name: x.name, args: x.args, state: x.state, started: 0, ...(x.state !== "running" && { ended: x.ms ?? 0 }), details: x.details ?? {}, ...(x.why && { why: x.why }), ...(output && x.name === "bash" && { output }) }, width, v.style(), "langkah");
	}

	/** `✓ 9 langkah · 23 berkas dibaca · 1 perintah · 1 subagent` */
	private summary(hidden: Call[], width: number, s: Style): string[] {
		const t = this.v.t().tool.folded;
		const count = (...names: string[]) => hidden.filter((c) => names.includes(c.name)).length;
		const known = ["read", "grep", "find", "bash", "web_search", "web_fetch", "subagent"];
		const kinds = [
			[t.read, new Set(hidden.filter((c) => c.name === "read").map((c) => c.args.path)).size],
			[t.search, count("grep", "find")],
			[t.bash, count("bash")],
			[t.web, count("web_search", "web_fetch")],
			[t.agent, count("subagent")],
			[t.other, hidden.filter((c) => !known.includes(c.name)).length],
		] as const;
		const parts = kinds.filter(([, n]) => n > 0).map(([say, n]) => say(n));
		if (parts.length > 1) parts.unshift(t.steps(hidden.length));
		const p = pad(width);
		const mark = s.ok(s.sym.ok);
		const indent = p + " ".repeat(visibleWidth(mark) + 1);
		const inner = Math.max(8, width - indent.length);
		const dot = s.dim(` ${s.sym.dot} `);
		// Tempat tombolnya disisihkan dulu, supaya cara membukanya selalu terlihat.
		const lines = wrapFacts(parts, dot, Math.max(8, inner - 8));
		lines[0] = sides(lines[0]!, s.dim("Ctrl+O"), inner, "");
		return lines.map((l, i) => (i ? indent : `${p}${mark} `) + l);
	}

	protected draw(width: number): string[] {
		const s = this.v.style();
		if (this.group && !this.v.open()) {
			const hidden = this.group.flatMap((b) => b.calls).filter((c) => !keeps(c));
			const mine = this.calls.filter(keeps);
			// Satu langkah saja tidak menjadi lebih pendek bila diringkas.
			if (hidden.length < 2) return this.calls.flatMap((c) => this.one(c, width, s, "ringkas"));
			return [...(this.group[0] === this ? this.summary(hidden, width, s) : []), ...mine.flatMap((c) => this.one(c, width, s, "ringkas"))];
		}
		if (this.calls.length > 1 && !this.v.open() && this.calls.every((c) => c.name === "read" && (c.state === "done" || c.state === "running"))) {
			const running = this.calls.some((c) => c.state === "running");
			const p = pad(width);
			const mark = this.mark(running ? "running" : "done", s);
			const paths = [...new Set(this.calls.map((c) => short(c.args.path, this.v.project)))];
			const folders = [...new Set(paths.map(folder))];
			const where = folders.length === 1 && folders[0] === "." ? paths.join(", ") : folders.join(", ");
			const inner = width - p.length - visibleWidth(mark) - 1;
			const title = this.v.t().tool.reads(paths.length);
			return [`${p}${mark} ${behind(title, s.name(truncateToWidth(where, Math.max(1, inner - visibleWidth(title) - 3), s.sym.more)), inner, s)}`];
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

/** Pekerjaan latar yang berakhir. */
export class JobBlock extends Block {
	private readonly job: JobDetails;
	constructor(v: View, job: JobDetails) {
		super(v);
		this.job = job;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t();
		const { state, code, ms, title } = this.job;
		const p = pad(width);
		const mark = state === "done" ? s.ok(s.sym.ok) : state === "stopped" ? s.dim(s.sym.stop) : s.bad(s.sym.fail);
		const right = [state === "failed" ? s.bad(code === null ? t.jobs.state.failed : t.tool.code(code)) : state === "done" ? "" : s.dim(t.jobs.state[state]), s.accent2(duration(ms, this.v.lang()))].filter(Boolean).join(s.dim(` ${s.sym.dot} `));
		const left = `${t.jobs.name} ${s.dim(s.sym.dot)} ${visible(title)}`;
		const indent = p.length + visibleWidth(mark) + 1;
		const room = width - indent;
		// Kode keluarnya tidak boleh hilang di layar sempit.
		if (visibleWidth(left) + visibleWidth(right) + 2 > room) return [`${p}${mark} ${truncateToWidth(left, room, s.sym.more)}`, " ".repeat(indent) + right];
		return [`${p}${mark} ${sides(left, right, room, s.sym.more)}`];
	}
}

/** Laporan subagent yang tidak ditunggu: satu baris masing-masing, dengan awal laporannya di bawahnya. */
export class AgentsBlock extends Block {
	private readonly news: AgentNews;
	constructor(v: View, news: AgentNews) {
		super(v);
		this.news = news;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t();
		const lang = this.v.lang();
		const p = pad(width);
		const { items } = this.news;
		const facts = (x: { ms: number; credits: number }) => [s.accent2(duration(x.ms, lang)), x.credits > 0 && s.dim(t.chat.cost(credits(x.credits, lang)))].filter(Boolean).join(s.dim(` ${s.sym.dot} `));
		const mark = (state: AgentView["state"]) => (state === "done" || state === "partial" ? s.ok(s.sym.ok) : state === "stopped" ? s.dim(s.sym.stop) : s.bad(s.sym.fail));
		const inner = `${p}  `;
		const room = width - inner.length;
		const said = (x: AgentNews["items"][number]) => (x.line ? [inner + truncateToWidth(s.dim(visible(x.line)), room, s.sym.more)] : []);
		const one = (x: AgentNews["items"][number], name: string) => [`${p}${mark(x.state)} ${sides(`${name}${visible(x.title)}`, facts(x), room, s.sym.more)}`, ...said(x)];
		if (items.length === 1) return one(items[0]!, `${t.agents.news(1)} ${s.dim(s.sym.dot)} `);
		const total = { ms: Math.max(...items.map((x) => x.ms)), credits: items.reduce((n, x) => n + x.credits, 0) };
		return [`${p}${s.ok(s.sym.ok)} ${sides(t.agents.news(items.length), facts(total), room, s.sym.more)}`, ...items.flatMap((x) => [inner + truncateToWidth(`${mark(x.state)} ${visible(x.title)}`, room, s.sym.more), ...said(x).map((l) => `  ${truncateToWidth(l, width - 2, s.sym.more)}`)])];
	}
}

/** Tes proyek: berjalan, lalu hasilnya. Kegagalan terbuka, keberhasilan satu baris. */
export class TestBlock extends Block {
	private readonly command: string;
	private readonly started = Date.now();
	private tail = "";
	private done: { outcome: TestOutcome; more: boolean } | null;
	constructor(v: View, command: string, done: TestBlock["done"] = null) {
		super(v);
		this.command = command;
		this.done = done;
	}
	output(tail: string): void {
		this.tail = tail;
		this.touch();
	}
	finish(outcome: TestOutcome, more: boolean): void {
		this.done = { outcome, more };
		this.touch();
	}
	get running(): boolean {
		return !this.done;
	}
	protected override live(): boolean {
		return !this.done;
	}
	protected draw(width: number): string[] {
		const s = this.v.style();
		const t = this.v.t();
		const lang = this.v.lang();
		const p = pad(width);
		const o = this.done?.outcome;
		const mark = !o ? s.accent2(s.sym.run) : cleanPass(o) ? s.ok(s.sym.ok) : o.status === "failed" || o.status === "timeout" ? s.bad(s.sym.fail) : o.status === "stopped" ? s.dim(s.sym.stop) : s.warn("!");
		const indent = p + " ".repeat(visibleWidth(mark) + 1);
		const inner = Math.max(8, width - indent.length);
		const ms = o ? o.ms : Date.now() - this.started;
		const right = ms >= 100 ? s.dim(o ? seconds(ms, lang) : duration(ms, lang)) : "";
		const title = o ? testLine(o, lang) : `${t.tests.running} · ${visible(this.command)}`;
		const room = inner - visibleWidth(right) - 2;
		const rows = visibleWidth(title) > room ? wrapTextWithAnsi(title, inner) : [sides(title, right, inner, s.sym.more)];
		const under: string[] = o ? testNotes(o, lang).flatMap((l) => wrapTextWithAnsi(s.warn(l), inner)) : [];
		const text = o ? o.tail : this.tail;
		if (text.trim() && (this.v.open() || (o && ["failed", "timeout", "missing", "empty"].includes(o.status)))) under.push(...(this.v.open() || !o ? clip(text, 200, inner, s, t, "end") : failureExcerpt(text).map((l) => s.dim(`${s.sym.line} `) + s.dim(truncateToWidth(l.replaceAll("\t", "  "), inner - 2, s.sym.more)))));
		if (this.done?.more && o && o.status !== "stopped") under.push(s.dim(t.tests.repairing(o.round + 1, o.rounds)));
		return [...rows.map((l, i) => (i ? indent : `${p}${mark} `) + l), ...under.map((l) => indent + l)];
	}
}

/** `✓ Selesai · 1 mnt 15 dtk · 82,4 tok/s   ✦ gpt-6.1-terra · 24k token · ~0,42 kredit` */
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
		const cost = u.unpriced && !u.settled ? t.costUnknown : t.cost(`${u.settled ? "" : "~"}${credits(u.credits - u.agents, lang)}`) + (u.agents ? ` (+${credits(u.agents, lang)} ${this.v.t().agents.short})` : "");
		const model = u.models.length ? `${u.auto ? `${s.accent(s.sym.auto)} ` : ""}${s.accent(u.models.join(` ${s.sym.arrow} `))}` : "";
		const dot = s.dim(` ${s.sym.dot} `);
		// Pekerjaan yang tidak diuji tidak boleh terlihat sama dengan yang lulus.
		const tested = !u.tests || u.error || u.aborted ? "" : u.tests.status === "failed" || u.tests.status === "timeout" ? s.bad(this.v.t().tests.stillFailing) : u.tests.status === "passed" ? "" : s.dim(this.v.t().tests.untested);
		const left = `${state}${dot}${s.accent2((u.ms < 10_000 ? seconds : duration)(u.ms, lang))}${u.written ? dot + s.dim(t.speed(speed(u.written, lang))) : ""}${tested ? dot + tested : ""}${u.scheduled ? dot + s.dim(t.scheduled) : ""}`;
		const facts = [model, u.tokens ? s.dim(t.tokens(tokens(u.tokens, lang))) : "", !this.v.custom() && (u.requests || u.credits) ? cost : ""].filter(Boolean);
		const one = `${left}${facts.length ? `   ${facts.join(dot)}` : ""}`;
		const lines = visibleWidth(one) + p.length <= width ? [one] : [left, ...wrapFacts(facts, dot, width - p.length)];
		if (this.v.open() && u.requests) {
			lines.push(s.dim(t.requests(u.requests, u.floored)));
			if (u.auto && u.route) lines.push(...wrapTextWithAnsi(s.dim(t.route(u.route.level, u.route.reasons.map((r) => t.routeWhy[r]).filter(Boolean).join(", "))), Math.max(8, width - p.length)));
		}
		return lines.map((l) => p + l);
	}
}

export function wrapFacts(facts: string[], dot: string, width: number): string[] {
	const out: string[] = [];
	for (const f of facts) {
		const now = out.at(-1);
		if (now !== undefined && visibleWidth(now) + visibleWidth(dot) + visibleWidth(f) <= width) out[out.length - 1] = now + dot + f;
		else out.push(truncateToWidth(f, width, ""));
	}
	return out;
}
