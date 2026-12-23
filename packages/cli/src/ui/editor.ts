/** Kolom tulis: editor pi-tui di dalam kotak, dengan pelengkapan `/` dan `@`, dan tempelan panjang yang dilipat. */

import { type AutocompleteItem, type AutocompleteProvider, CURSOR_MARKER, Editor, matchesKey, type TUI, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { listFiles, searchPaths } from "@griphub-code/core";
import type { Text } from "../text.ts";
import { frame } from "./card.ts";
import type { Style } from "./style.ts";

export interface SlashItem {
	name: string;
	description: string;
	aliases?: string[];
}

const FILES_FRESH_MS = 15_000;

/** Perintah di awal pesan, dan `@berkas` di mana pun. */
export class Completion implements AutocompleteProvider {
	triggerCharacters = ["@"];
	private files: { at: number; list: Promise<string[]> } | null = null;
	private readonly project: string;
	private readonly slash: () => SlashItem[];

	constructor(project: string, slash: () => SlashItem[]) {
		this.project = project;
		this.slash = slash;
	}

	private list(): Promise<string[]> {
		if (!this.files || Date.now() - this.files.at > FILES_FRESH_MS) this.files = { at: Date.now(), list: listFiles(this.project).then((r) => r.files, () => []) };
		return this.files.list;
	}

	/** Perintah yang cocok dengan [before] (`/` dan awal namanya). Yang pertama adalah yang dijalankan Enter. */
	commands(before: string): AutocompleteItem[] {
		const q = before.slice(1).toLowerCase();
		return (
			this.slash()
				.flatMap((c) => [c.name, ...(c.aliases ?? [])].map((name) => ({ name, c, main: name === c.name })))
				.filter((x) => (q ? x.name.startsWith(q) : x.main))
				// Alias hanya muncul bila diketik; perintah yang sama tidak ditawarkan dua kali.
				.filter((x, i, all) => all.findIndex((y) => y.c === x.c) === i)
				// Yang diketik utuh didahulukan: `/mode` lalu Enter bukan `/model`.
				.sort((a, b) => Number(b.name === q) - Number(a.name === q))
				.map(({ name, c }): AutocompleteItem => ({ value: name, label: `/${name}`, description: c.description }))
		);
	}

	async getSuggestions(lines: string[], row: number, col: number, o: { signal: AbortSignal; force?: boolean }) {
		const before = (lines[row] ?? "").slice(0, col);
		if (row === 0 && COMMAND.test(before)) {
			const items = this.commands(before);
			return items.length ? { items, prefix: before } : null;
		}
		const at = /(?:^|[\s(])(@(?:"[^"]*|[^\s"]*))$/.exec(before)?.[1];
		if (at === undefined || at.includes("#L")) return null;
		const files = await this.list();
		if (o.signal.aborted) return null;
		const items = searchPaths(at.replace(/^@"?/, ""), files).map((path): AutocompleteItem => ({ value: path, label: path }));
		return items.length ? { items, prefix: at } : null;
	}

	applyCompletion(lines: string[], row: number, col: number, item: AutocompleteItem, prefix: string) {
		const line = lines[row] ?? "";
		const start = col - prefix.length;
		const after = line.slice(col);
		const isFile = prefix.startsWith("@");
		const spaced = isFile && /\s/.test(item.value);
		// Folder tidak ditutup spasi, supaya isinya bisa langsung dicari.
		const folder = isFile && item.value.endsWith("/");
		const value = isFile ? (spaced ? `@"${item.value}${folder ? "" : '"'}` : `@${item.value}`) : `/${item.value}`;
		const text = value + (folder || after.startsWith(" ") ? "" : " ");
		const next = [...lines];
		next[row] = line.slice(0, start) + text + after;
		return { lines: next, cursorLine: row, cursorCol: start + text.length };
	}

	shouldTriggerFileCompletion(): boolean {
		return false;
	}
}

const COMMAND = /^\/[\w:-]*$/;
const PASTE = /\[paste #\d+ (?:\+(\d+) lines|(\d+) chars)\]/g;

export class PromptEditor extends Editor {
	/** Mengganti riwayat `Ctrl+P`, terlama lebih dulu. */
	resetHistory(items: string[]): void {
		// pi-tui tidak punya cara mengosongkannya; dikunci oleh tes hapus chat.
		(this as unknown as { history: string[] }).history = [];
		for (const x of items) this.addToHistory(x);
	}

	private readonly env: { style: () => Style; t: () => Text; placeholder: () => string; tone: () => "accent" | "warn" | "bad" };
	constructor(tui: TUI, env: PromptEditor["env"]) {
		const s = () => env.style();
		super(
			tui,
			{
				borderColor: (x) => x,
				selectList: { selectedPrefix: (x) => s().accent(x), selectedText: (x) => s().accent(x), description: (x) => s().dim(x), scrollInfo: (x) => s().dim(x), noMatch: (x) => s().dim(x) },
			},
			{ paddingX: 0, autocompleteMaxVisible: 8 },
		);
		this.env = env;
	}

	/** Tombol milik app, diperiksa lebih dulu. Mengembalikan true bila sudah dipakai. */
	intercept: ((data: string) => boolean) | undefined;

	/** Benar bila PgUp dan PgDn bukan untuk menggulir chat. */
	captures: (() => boolean) | undefined;
	/** Pesannya lebih dari satu baris di layar, jadi ↑ dan ↓ berarti memindahkan kursor. */
	tall = false;

	override handleInput(data: string): void {
		if (this.intercept?.(data)) return;
		if (matchesKey(data, "enter")) this.catchUp();
		super.handleInput(data);
	}

	private commandsFor: ((before: string) => AutocompleteItem[]) | undefined;
	override setAutocompleteProvider(provider: AutocompleteProvider): void {
		super.setAutocompleteProvider(provider);
		if (provider instanceof Completion) this.commandsFor = (before) => provider.commands(before);
	}

	/**
	 * Menu `/` dihitung menyusul ketikan. Bila Enter datang lebih dulu, menunya masih untuk ketikan yang lama dan pi-tui
	 * akan menjalankan pilihannya, misalnya `/help` untuk `/agents`. Menu itu ditutup dan pilihannya dihitung ulang.
	 */
	private catchUp(): void {
		// Bagian dalam pi-tui; dikunci oleh tes perintah yang diketik cepat.
		const menu = this as unknown as { autocompletePrefix: string; cancelAutocomplete(): void };
		const typed = this.getText();
		if (!this.isShowingAutocomplete() || !COMMAND.test(typed) || menu.autocompletePrefix === typed) return;
		menu.cancelAutocomplete();
		const first = this.commandsFor?.(typed)[0];
		if (first) this.setText(`/${first.value}`);
	}

	override get capturesViewportInput(): boolean {
		return super.capturesViewportInput || this.captures?.() === true;
	}

	/** Pesan sebelumnya atau berikutnya, dengan aturan ↑ dan ↓ milik pi-tui. */
	recall(by: -1 | 1): void {
		super.handleInput(by < 0 ? "\x1b[A" : "\x1b[B");
	}

	get empty(): boolean {
		return this.getText() === "";
	}

	/** Penanda tempelan milik pi-tui diganti teks kita dengan lebar yang sama, supaya letak kursor tetap benar. */
	private label(line: string): string {
		const t = this.env.t();
		return line.replace(PASTE, (all, lines, chars) => {
			const text = lines ? t.chat.pasted(Number(lines)) : t.chat.pastedChars(Number(chars));
			return visibleWidth(text) <= all.length ? text + " ".repeat(all.length - visibleWidth(text)) : all;
		});
	}

	protected override renderTopBorder(_width: number, hidden: number): string {
		return `\x00${hidden}`;
	}
	protected override renderBottomBorder(_width: number, hidden: number): string {
		return `\x00${hidden}`;
	}

	override render(width: number): string[] {
		const s = this.env.style();
		const boxed = width >= 40;
		// Kotak: 2 kolom di tiap sisi, dan 2 kolom untuk tanda `›`.
		const inner = Math.max(6, boxed ? width - 6 : width - 2);
		const raw = super.render(inner);
		const end = raw.findIndex((l, i) => i > 0 && l.startsWith("\x00"));
		const text = raw.slice(1, end).map((l) => this.label(l));
		const menu = raw.slice(end + 1);
		if (this.empty) text[0] = `${this.focused ? CURSOR_MARKER : ""}${s.dim(truncateToWidth(this.env.placeholder(), inner, s.sym.more))}`;
		const lines = text.map((l, i) => `${i ? "  " : `${s[this.env.tone()](s.sym.prompt)} `}${l}`);
		const above = Number(raw[0]!.slice(1));
		const below = Number(raw[end]!.slice(1));
		this.tall = text.length > 1;
		if (above) lines[0] = `  ${s.dim(`${s.sym.up} ${this.env.t().chat.moreLines(above)}`)}`;
		if (below) lines[lines.length - 1] = `  ${s.dim(`${s.sym.down} ${this.env.t().chat.moreLines(below)}`)}`;
		const list = menu.map((l) => `  ${truncateToWidth(l, width - 2, "")}`);
		if (!boxed) return [...lines.map((l) => truncateToWidth(l, width, "")), ...list];
		const tone = this.env.tone();
		return [...frame(lines, { width, s, tone: tone === "accent" ? s.border : s[tone] }), ...list];
	}
}
