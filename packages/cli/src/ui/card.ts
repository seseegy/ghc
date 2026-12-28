/**
 * Kartu: satu pertanyaan yang menggantikan kolom tulis. Dipakai untuk izin, model, undo, batas, setelan, dan masuk,
 * supaya tombolnya selalu sama.
 */

import { type Component, CURSOR_MARKER, type Focusable, matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Text } from "../text.ts";
import type { Style } from "./style.ts";

export interface Option<T> {
	label: string;
	/** Keterangan redup di kanan, atau di bawahnya bila sempit. */
	detail?: string;
	/** Pengganti [detail] saat ia tidak muat di baris yang sama, dari yang terpanjang. */
	brief?: string[];
	value: T;
	/** Kata tambahan untuk pencarian. */
	words?: string;
	/** Ditandai sebagai yang sedang dipakai. */
	current?: boolean;
}

export interface CardSpec<T> {
	title: string;
	/** Isi di atas pilihan, sudah berwarna. Bisa digulir bila tidak muat. */
	body?: (width: number, s: Style) => string[];
	options: Option<T>[];
	/** Menyaring pilihan dengan mengetik. Tanpa ini, angka memilih langsung. */
	search?: boolean;
	/** Keterangannya berupa nilai pendek, jadi tetap sebaris dengan namanya selama muat. */
	values?: boolean;
	/** Keterangan selalu di bawah pilihannya, karena berupa kalimat. */
	below?: boolean;
	/** Tulisan redup di kanan judul. */
	aside?: string;
	/** Tidak ada pilihan yang aktif saat dibuka, jadi `Enter` tidak memilih apa pun. */
	careful?: boolean;
	/** Tombol diabaikan sekian milidetik setelah kartu tampil. */
	armMs?: number;
	/** Pilihan pertama yang aktif. */
	start?: number;
	/** Baris petunjuk; bawaannya sesuai jenis kartu. */
	hint?: string;
	/** Tombol yang harus tetap terlihat saat petunjuknya tidak muat di garis bawah. */
	keys?: string;
	/** Baris di atas isi yang tidak ikut tergulir. */
	pinned?: (width: number, s: Style) => string[];
	/** Isinya yang utama: panah menggulirnya, dan pilihan dijalankan dengan angka atau `Tab`. */
	reader?: boolean;
	/** Selama benar, bagian terbawah isinya selalu terlihat kecuali pengguna menggulir ke atas. */
	follow?: () => boolean;
	/** Untuk kartu yang hanya dibaca: jawabannya bila ada pertanyaan lain yang harus tampil. */
	yields?: T;
	/** Keterangan di bawah daftar untuk pilihan yang sedang disorot, paling banyak [max] baris. */
	about?: (o: Option<T>, width: number, s: Style, max: number) => string[];
	/** Tombol tambahan. Mengembalikan true bila dipakai. */
	key?: (data: string, card: Card<T>) => boolean;
	/** Nada judul. */
	tone?: "accent" | "warn" | "bad";
	empty?: string;
}

const stripAnsi = (x: string) => x.replace(/\x1b\[[\d;]*m/g, "");
const isDigit = (data: string) => /^[1-9]$/.test(data);

export class Card<T> implements Component, Focusable {
	focused = false;
	spec: CardSpec<T>;
	private readonly style: () => Style;
	private readonly t: () => Text;
	private readonly rows: () => number;
	private readonly close: (value: T | null) => void;
	private index: number;
	private query = "";
	private top = 0;
	private bodyRoom = 0;
	private bodyTotal = 0;
	private readonly armedAt: number;
	private paste: string | null = null;
	/** Mengikuti isi terbaru; berhenti begitu pengguna menggulir ke atas. */
	private stuck = true;
	private following = false;
	private aboutRoom = 0;

	constructor(spec: CardSpec<T>, env: { style: () => Style; t: () => Text; rows: () => number }, close: (value: T | null) => void) {
		this.spec = spec;
		this.style = env.style;
		this.t = env.t;
		this.rows = env.rows;
		this.close = close;
		this.index = spec.careful ? -1 : (spec.start ?? Math.max(0, spec.options.findIndex((o) => o.current)));
		this.armedAt = Date.now() + (spec.armMs ?? 0);
	}

	invalidate(): void {}

	/** PgUp dan PgDn untuk isi kartu yang tidak muat; kalau muat, untuk chat di atasnya. */
	get capturesViewportInput(): boolean {
		return this.bodyTotal > this.bodyRoom;
	}

	private shown(): Option<T>[] {
		if (!this.spec.search || !this.query) return this.spec.options;
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		return this.spec.options.filter((o) => {
			const hay = `${o.label} ${stripAnsi(o.detail ?? "")} ${o.words ?? ""}`.toLowerCase();
			return words.every((w) => hay.includes(w));
		});
	}

	choose(value: T): void {
		this.close(value);
	}

	selected(): Option<T> | undefined {
		return this.shown()[this.index];
	}

	setOptions(options: Option<T>[]): void {
		const at = this.selected();
		this.spec = { ...this.spec, options };
		const same = at ? this.shown().findIndex((o) => o.label === at.label) : -1;
		this.index = this.spec.careful && !at ? -1 : Math.max(0, same);
	}

	handleInput(data: string): void {
		if (Date.now() < this.armedAt) return;
		// Tempelan ke kartu tidak boleh terbaca sebagai pilihan: "1" di dalam teks bukan persetujuan.
		if (this.paste !== null || data.includes("\x1b[200~")) {
			this.paste = (this.paste ?? "") + data;
			const end = this.paste.indexOf("\x1b[201~");
			if (end < 0) return;
			const text = this.paste.slice(this.paste.indexOf("\x1b[200~") + 6, end);
			this.paste = null;
			if (this.spec.search) this.type(text.replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, 80));
			return;
		}
		if (this.spec.key?.(data, this)) return;
		const options = this.shown();
		const page = Math.max(1, this.bodyRoom - 1);
		const canScroll = this.bodyTotal > this.bodyRoom;
		if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) {
			if (this.query) {
				this.query = "";
				this.index = 0;
			} else this.close(null);
		} else if (this.spec.reader && (matchesKey(data, "up") || matchesKey(data, "down"))) this.scroll(matchesKey(data, "up") ? -1 : 1);
		else if (this.spec.reader && matchesKey(data, "home")) this.scroll(-this.bodyTotal);
		else if (this.spec.reader && matchesKey(data, "end")) this.scroll(this.bodyTotal);
		else if (this.spec.reader && matchesKey(data, "tab")) this.move(1, options.length);
		else if (matchesKey(data, "up") || matchesKey(data, "ctrl+p")) this.move(-1, options.length);
		else if (matchesKey(data, "down") || matchesKey(data, "ctrl+n")) this.move(1, options.length);
		else if (matchesKey(data, "pageUp") || (canScroll && !this.spec.search && data === "k")) this.scroll(-page);
		else if (matchesKey(data, "pageDown") || (canScroll && !this.spec.search && (data === "j" || data === " "))) this.scroll(page);
		else if (matchesKey(data, "enter")) {
			const o = options[this.index];
			if (o) this.close(o.value);
		} else if (this.spec.search) {
			if (matchesKey(data, "backspace")) {
				this.query = [...this.query].slice(0, -1).join("");
				this.index = 0;
			} else if (matchesKey(data, "ctrl+u")) this.type("", true);
			else if (!/[\x00-\x1f\x7f]/.test(data)) this.type(data);
		} else if (isDigit(data)) {
			const o = options[Number(data) - 1];
			if (o) this.close(o.value);
		}
	}

	private type(text: string, clear = false): void {
		this.query = clear ? "" : this.query + text;
		this.index = 0;
	}

	private move(by: number, count: number): void {
		if (count) this.index = this.index < 0 ? (by > 0 ? 0 : count - 1) : (this.index + by + count) % count;
	}

	private scroll(by: number): void {
		this.top = Math.max(0, Math.min(this.bodyTotal - this.bodyRoom, this.top + by));
		this.stuck = this.top >= this.bodyTotal - this.bodyRoom;
	}

	render(width: number): string[] {
		const s = this.style();
		const t = this.t();
		const boxed = width >= 40;
		const inner = Math.max(8, boxed ? width - 4 : width);
		const options = this.shown();
		const hint = width >= 60 ? (this.spec.hint ?? (this.spec.search ? t.card.searchHint : this.spec.reader ? t.card.readerHint : t.card.hint)) : "";
		const out: string[] = [];

		// Pilihan lebih dulu: tingginya menentukan sisa ruang untuk isi.
		const keys = this.spec.keys && (!hint || visibleWidth(hint) + 6 > width) ? wrapTextWithAnsi(s.dim(this.spec.keys), inner) : [];
		const roomy = Math.max(6, this.rows() - 6 - keys.length);
		const active = options[this.index];
		const about = active && this.spec.about ? this.spec.about(active, inner, s, roomy >= 22 ? 8 : roomy >= 14 ? 4 : roomy >= 9 ? 2 : 0) : [];
		// Tinggi daftarnya tidak ikut berubah saat sorotan berpindah, supaya barisnya tidak melompat.
		this.aboutRoom = Math.max(this.aboutRoom, about.length);
		const list = this.renderOptions(options, inner, s, Math.max(3, Math.min(this.spec.search ? 12 : 20, roomy - (this.spec.body ? 4 : 1) - (this.aboutRoom ? this.aboutRoom + 1 : 0))));
		const pinned = this.spec.pinned?.(inner, s) ?? [];
		if (pinned.length) out.push(...pinned, "");
		const body = this.spec.body?.(inner, s) ?? [];
		this.bodyTotal = body.length;
		this.bodyRoom = Math.max(3, roomy - list.length - 1 - out.length);
		if (body.length > this.bodyRoom) this.bodyRoom--;
		const following = this.spec.follow?.() === true;
		if (following && this.stuck) this.top = body.length;
		// Begitu selesai, yang dicari adalah hasilnya, dan itu ada di atas.
		else if (this.following && !following) this.top = 0;
		this.following = following;
		this.top = Math.max(0, Math.min(this.top, Math.max(0, body.length - this.bodyRoom)));
		out.push(...body.slice(this.top, this.top + this.bodyRoom));
		if (body.length > this.bodyRoom) {
			const below = body.length - this.top - this.bodyRoom;
			out.push(s.warn(below > 0 ? `${s.sym.down} ${t.card.below(below)}` : `${s.sym.up} ${t.card.above(this.top)}`));
		}
		if (body.length && list.length) out.push("");
		out.push(...list);
		if (this.aboutRoom && about.length) out.push("", ...about, ...Array<string>(Math.max(0, this.aboutRoom - about.length)).fill(""));
		out.push(...keys);

		const tone = s[this.spec.tone ?? "accent"];
		const cursor = this.focused ? CURSOR_MARKER : "";
		const search = this.spec.search ? `${t.card.search} ${this.query}${cursor}${s.inverse(" ")}` : "";
		const aside = this.spec.aside && visibleWidth(this.spec.aside) + visibleWidth(this.spec.title) + 9 <= width ? s.dim(this.spec.aside) : "";
		const right = search || aside;
		if (!boxed) return [tone(s.bold(truncateToWidth(this.spec.title, width, s.sym.more))), ...(search ? [truncateToWidth(search, width, "")] : []), ...out.map((l) => truncateToWidth(l, width, ""))];
		return frame(out, { width, s, title: tone(s.bold(truncateToWidth(this.spec.title, Math.max(8, width - 6 - (right ? visibleWidth(right) + 3 : 0)), s.sym.more))), right, hint });
	}

	private renderOptions(options: Option<T>[], width: number, s: Style, room: number): string[] {
		if (!options.length) return [s.dim(this.spec.options.length ? this.t().card.noMatch : (this.spec.empty ?? this.t().card.noMatch))];
		const numbered = !this.spec.search;
		const pad = numbered ? 5 : 2;
		const mark = (o: Option<T>) => (o.current ? ` ${s.sym.ok}` : "");
		const near = Math.max(0, this.index);
		/** Tinggi ruang dihitung per baris layar: satu pilihan bisa perlu beberapa baris di layar sempit. */
		const layout = (from: number, count: number): string[][] => {
			const visible = options.slice(from, from + count);
			const labels = Math.max(...visible.map((o) => visibleWidth(o.label)));
			const gap = visibleWidth(s.sym.ok) + 2;
			const column = (o: Option<T>) => !this.spec.below && pad + labels + gap + visibleWidth(o.detail ?? "") <= width;
			// Daftar yang tidak muat berkolom memakai tepi kanan, supaya nilainya tetap terlihat di setiap baris.
			const edge = (this.spec.search || this.spec.values) && !visible.every(column);
			return visible.map((o, n) => {
				const i = from + n;
				const active = i === this.index;
				const lead = `${active ? s.accent(s.sym.pick) : " "} ${numbered ? `${i < 9 ? i + 1 : " "}  ` : ""}`;
				const label = active ? s.accent(s.bold(o.label)) : o.label;
				const name = `${label}${o.current ? s.ok(mark(o)) : ""}`;
				if (o.detail && !edge && column(o)) return [`${lead}${name}${" ".repeat(labels - visibleWidth(o.label) + gap - visibleWidth(mark(o)))}${s.dim(o.detail)}`];
				const spare = width - pad - visibleWidth(o.label) - visibleWidth(mark(o)) - 2;
				const beside = edge ? [o.detail, ...(active && !this.spec.about ? [] : (o.brief ?? []))].find((d) => d && visibleWidth(d) <= spare) : undefined;
				if (beside) return [`${lead}${name}${" ".repeat(spare + 2 - visibleWidth(beside))}${s.dim(beside)}`];
				const lines = wrapTextWithAnsi(name, Math.max(6, width - pad)).map((l, k) => (k ? " ".repeat(pad) : lead) + l);
				if (o.detail && !this.spec.about && (active || !this.spec.search)) lines.push(...wrapTextWithAnsi(s.dim(o.detail), Math.max(6, width - pad)).map((l) => " ".repeat(pad) + l));
				return lines;
			});
		};
		for (let count = Math.min(room, options.length); ; count--) {
			const from = Math.max(0, Math.min(near - Math.floor(count / 2), options.length - count));
			const blocks = layout(from, count);
			const cut = count < options.length;
			if (count > 1 && blocks.reduce((n, b) => n + b.length, 0) + Number(cut && !this.spec.search) > room) continue;
			return [...blocks.flat(), ...(cut ? [s.dim(this.t().card.position(Math.max(1, this.index + 1), options.length))] : [])];
		}
	}

}

/** Kotak dengan judul di garis atas dan petunjuk di garis bawah. */
export function frame(lines: string[], o: { width: number; s: Style; title?: string; right?: string; hint?: string; tone?: (x: string) => string }): string[] {
	const { width, s } = o;
	const [tl, tr, bl, br, h, v] = s.sym.box;
	const line = o.tone ?? s.border;
	const inner = width - 4;
	const title = o.title ? ` ${o.title} ` : "";
	const right = o.right ? ` ${o.right} ` : "";
	const gap = Math.max(0, width - 3 - visibleWidth(title) - visibleWidth(right));
	const hint = o.hint && visibleWidth(o.hint) + 6 <= width ? ` ${s.dim(o.hint)} ` : "";
	const under = width - 2 - visibleWidth(hint);
	return [
		`${line(tl + h)}${title}${line(h.repeat(gap))}${right}${line(tr)}`,
		...lines.map((l) => {
			const cut = truncateToWidth(l, inner, s.sym.more);
			return `${line(v)} ${cut}${" ".repeat(Math.max(0, inner - visibleWidth(cut)))} ${line(v)}`;
		}),
		`${line(bl + h.repeat(Math.max(0, Math.floor(under / 2))))}${hint}${line(h.repeat(Math.max(0, Math.ceil(under / 2))) + br)}`,
	];
}

/** Kolom satu baris di dalam kartu: arahan setelah menolak, angka batas, atau kunci yang disamarkan. */
export class Ask implements Component, Focusable {
	focused = false;
	private value = "";
	private paste: string | null = null;
	private readonly o: { title: string; body?: (width: number, s: Style) => string[]; placeholder?: string; initial?: string; secret?: boolean; hint?: string; check?: (v: string) => string | null; submit?: (v: string) => Promise<string | null>; working?: string };
	private readonly env: { style: () => Style; t: () => Text };
	private readonly close: (value: string | null) => void;
	private problem = "";
	busy = "";

	constructor(o: Ask["o"], env: Ask["env"], close: Ask["close"]) {
		this.o = o;
		this.value = o.initial ?? "";
		this.env = env;
		this.close = close;
	}

	invalidate(): void {}

	fail(message: string): void {
		this.problem = message;
		this.busy = "";
		this.value = "";
	}

	handleInput(data: string): void {
		if (this.busy) {
			if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) this.close(null);
			return;
		}
		if (this.paste !== null || data.includes("\x1b[200~")) {
			this.paste = (this.paste ?? "") + data;
			const end = this.paste.indexOf("\x1b[201~");
			if (end < 0) return;
			const text = this.paste.slice(this.paste.indexOf("\x1b[200~") + 6, end);
			this.paste = null;
			this.add(text);
			return;
		}
		if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) this.close(null);
		else if (matchesKey(data, "enter")) {
			const problem = this.o.check?.(this.value.trim()) ?? null;
			if (problem) this.problem = problem;
			else if (this.o.submit) {
				const value = this.value.trim();
				this.busy = this.o.working ?? "";
				this.problem = "";
				void this.o.submit(value).then((bad) => (bad === null ? this.close(value) : this.fail(bad)));
			} else this.close(this.value.trim());
		} else if (matchesKey(data, "backspace")) this.value = [...this.value].slice(0, -1).join("");
		else if (matchesKey(data, "ctrl+u")) this.value = "";
		// Tanpa tempelan berkurung, beberapa terminal mengirim seluruh teks sekaligus.
		else if (!data.startsWith("\x1b")) this.add(data);
	}

	private add(text: string): void {
		this.problem = "";
		this.value += text.replace(/[\x00-\x1f\x7f]+/g, this.o.secret ? "" : " ");
	}

	render(width: number): string[] {
		const s = this.env.style();
		const t = this.env.t();
		const inner = Math.max(8, width >= 40 ? width - 4 : width);
		const chars = [...this.value].length;
		const shown = this.o.secret ? (chars ? `${(s.unicode ? "•" : "*").repeat(Math.min(chars, Math.max(4, inner - 20)))} ${s.dim(t.card.chars(chars))}` : "") : this.value;
		const cursor = `${this.focused ? CURSOR_MARKER : ""}${s.inverse(" ")}`;
		const tail = visibleWidth(shown) > inner - 4 && !this.o.secret ? [...shown].slice(-(inner - 6)).join("") : shown;
		const lines = [
			...(this.o.body?.(inner, s) ?? []),
			...(this.o.body ? [""] : []),
			this.busy ? s.accent2(`${s.sym.run} ${this.busy}`) : `${s.accent(s.sym.prompt)} ${this.o.secret ? `${tail}${chars ? "" : cursor}` : `${tail}${cursor}`}${chars ? "" : ` ${s.dim(this.o.placeholder ?? "")}`}`,
			...(this.problem ? wrapTextWithAnsi(s.bad(`${s.sym.fail} ${this.problem}`), inner) : []),
		];
		const title = s.accent(s.bold(this.o.title));
		if (width < 40) return [title, ...lines.map((l) => truncateToWidth(l, width, ""))];
		return frame(lines, { width, s, title, hint: width >= 60 ? (this.o.hint ?? t.card.askHint) : "" });
	}
}
