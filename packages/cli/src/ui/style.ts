/**
 * Warna dan simbol. Makna tidak pernah hanya lewat warna: selalu ada simbol atau kata di sebelahnya.
 *
 * Satu warna satu arti:
 *   accent   ungu     model dan pikirannya, juga merek dan pilihan aktif
 *   accent2  biru     waktu, dan yang sedang berjalan
 *   name     toska    yang bisa dibuka atau diketik: berkas, perintah, kode, tombol
 *   ok       hijau    selesai, baris ditambah
 *   warn     oranye   butuh perhatian
 *   bad      merah    gagal, baris dihapus, saldo habis
 *   dim      redup    keterangan
 * Angka kredit dan saldo memakai warna teks biasa, supaya menonjol di antara yang redup.
 *
 * Urutan pemilihan (rancangan 5.8): `NO_COLOR` → setelan pengguna → truecolor → 256 warna → 16 warna.
 */

export type Depth = 0 | 16 | 256 | 24;
export type Role = "accent" | "accent2" | "name" | "ok" | "warn" | "bad" | "dim";
type Paint = (s: string) => string;

const DARK = { accent: "#9E8CFC", accent2: "#7B93FF", name: "#5CC8D7", ok: "#3DD68C", warn: "#FF8B3E", bad: "#FF6369", dim: "#9E9EA6", surface: "#17171A", border: "#4A4A52" };
const LIGHT = { accent: "#6E56CF", accent2: "#3E63DD", name: "#0E7490", ok: "#18794E", warn: "#C2410C", bad: "#CE2C31", dim: "#5F5F67", surface: "#F5F5F7", border: "#B4B4BC" };
/** Di 256 warna, biru dan ungu dibulatkan ke warna yang hampir sama, jadi birunya dipilih sendiri. */
const BLUE_256 = { dark: 75, light: 26 };
/** Di 256 warna, campuran yang berdekatan bisa jatuh ke warna yang sama, jadi keempatnya dipilih sendiri. */
const HEAT_256 = { dark: [23, 29, 36, 78], light: [151, 108, 65, 29] };
const HEAT_MIX = [0.3, 0.55, 0.8, 1];
/** Palet 16 warna milik terminal; latar permukaan tidak dicat karena tidak ada warna yang pasti terbaca. */
const BASIC_DARK: Record<Role, number> = { accent: 95, accent2: 94, name: 96, ok: 32, warn: 33, bad: 91, dim: 90 };
const BASIC_LIGHT: Record<Role, number> = { accent: 35, accent2: 34, name: 36, ok: 32, warn: 33, bad: 31, dim: 90 };

export function colorDepth(env: NodeJS.ProcessEnv = process.env): Depth {
	if (env.NO_COLOR) return 0;
	const term = env.TERM ?? "";
	if (term === "dumb" || !term) return 0;
	if (/^(?:truecolor|24bit)$/i.test(env.COLORTERM ?? "") || /-(?:direct|truecolor)$/.test(term) || env.TERM_PROGRAM === "iTerm.app" || env.WT_SESSION || /^(?:xterm-kitty|xterm-ghostty|alacritty|foot)/.test(term)) return 24;
	return /256/.test(term) ? 256 : 16;
}

/** Terminal yang jelas bukan UTF-8 mendapat simbol tanpa Unicode. */
export function unicodeTerminal(env: NodeJS.ProcessEnv = process.env): boolean {
	if (env.TERM === "linux" || env.TERM === "dumb") return false;
	const locale = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
	// Tanpa setelan bahasa sama sekali (umum di container dan SSH), hampir semua terminal sekarang tetap UTF-8.
	return !locale || /utf-?8/i.test(locale) || (!!env.SSH_CONNECTION && /^(?:C|POSIX)$/.test(locale));
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

function to256([r, g, b]: [number, number, number]): number {
	const level = (v: number) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
	const step = [0, 95, 135, 175, 215, 255];
	const [i, j, k] = [level(r), level(g), level(b)];
	const gray = Math.round((r + g + b) / 3);
	const shade = Math.max(0, Math.min(23, Math.round((gray - 8) / 10)));
	const far = (x: number, y: number, z: number) => (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2;
	const v = 8 + shade * 10;
	return far(v, v, v) < far(step[i]!, step[j]!, step[k]!) ? 232 + shade : 16 + 36 * i + 6 * j + k;
}

const wrap = (open: string, close: string): Paint => (s) => (s ? `\x1b[${open}m${s.replaceAll(`\x1b[${close}m`, `\x1b[${close}m\x1b[${open}m`)}\x1b[${close}m` : s);
const none: Paint = (s) => s;

export interface Symbols {
	ok: string;
	fail: string;
	run: string;
	wait: string;
	stop: string;
	ask: string;
	auto: string;
	think: string;
	prompt: string;
	dot: string;
	up: string;
	down: string;
	more: string;
	line: string;
	pick: string;
	box: [string, string, string, string, string, string];
	spinner: string[];
	arrow: string;
	minus: string;
}

export const UNICODE: Symbols = {
	ok: "✓", fail: "✗", run: "◐", wait: "○", stop: "■", ask: "?", auto: "✦", think: "◆", prompt: "›", dot: "·", up: "↑", down: "↓", more: "…", line: "│", pick: "›",
	box: ["╭", "╮", "╰", "╯", "─", "│"], spinner: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], arrow: "→", minus: "−",
};
export const ASCII: Symbols = {
	ok: "ok", fail: "x", run: "...", wait: "-", stop: "stop", ask: "?", auto: "auto", think: "*", prompt: ">", dot: "|", up: "^", down: "v", more: "...", line: "|", pick: ">",
	box: ["+", "+", "+", "+", "-", "|"], spinner: ["|", "/", "-", "\\"], arrow: "->", minus: "-",
};

export interface Style extends Record<Role, Paint> {
	depth: Depth;
	appearance: "dark" | "light";
	border: Paint;
	surface: Paint;
	/** Empat hijau untuk kotak aktivitas, dari yang paling pudar. Di 16 warna semuanya sama; bedakan dengan karakternya. */
	heat: Paint[];
	bold: Paint;
	italic: Paint;
	underline: Paint;
	strike: Paint;
	inverse: Paint;
	sym: Symbols;
	unicode: boolean;
	animate: boolean;
}

export interface StyleOptions {
	depth: Depth;
	appearance: "dark" | "light";
	/** Hanya 16 warna milik terminal. */
	basic?: boolean;
	unicode: boolean;
	animate: boolean;
	/** Bukan terminal: tanpa kode apa pun, tebal pun tidak. */
	bare?: boolean;
}

export function makeStyle(o: StyleOptions): Style {
	const attr = o.bare ? () => none : wrap;
	const depth: Depth = o.basic && o.depth > 16 ? 16 : o.depth;
	const p = o.appearance === "light" ? LIGHT : DARK;
	const basic = o.appearance === "light" ? BASIC_LIGHT : BASIC_DARK;
	const fg = (hex: string, code: number): Paint => (depth === 0 ? none : depth === 16 ? wrap(String(code), "39") : wrap(depth === 24 ? `38;2;${rgb(hex).join(";")}` : `38;5;${to256(rgb(hex))}`, "39"));
	return {
		depth,
		appearance: o.appearance,
		accent: fg(p.accent, basic.accent),
		accent2: depth === 256 ? wrap(`38;5;${BLUE_256[o.appearance]}`, "39") : fg(p.accent2, basic.accent2),
		name: fg(p.name, basic.name),
		ok: fg(p.ok, basic.ok),
		warn: fg(p.warn, basic.warn),
		bad: fg(p.bad, basic.bad),
		dim: fg(p.dim, basic.dim),
		border: fg(p.border, basic.dim),
		surface: depth <= 16 ? none : wrap(depth === 24 ? `48;2;${rgb(p.surface).join(";")}` : `48;5;${o.appearance === "light" ? 255 : 234}`, "49"),
		heat: HEAT_MIX.map((n, i) => {
			if (depth <= 16) return fg(p.ok, basic.ok);
			if (depth === 256) return wrap(`38;5;${HEAT_256[o.appearance][i]}`, "39");
			const [from, to] = [rgb(p.border), rgb(p.ok)];
			return wrap(`38;2;${from.map((v, k) => Math.round(v + (to[k]! - v) * n)).join(";")}`, "39");
		}),
		bold: attr("1", "22"),
		italic: attr("3", "23"),
		underline: attr("4", "24"),
		strike: attr("9", "29"),
		inverse: attr("7", "27"),
		sym: o.unicode ? UNICODE : ASCII,
		unicode: o.unicode,
		animate: o.animate,
	};
}

/** Terang bila latarnya terang; dipakai untuk warna yang dilaporkan terminal. */
export const isLight = (c: { r: number; g: number; b: number }): boolean => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255 > 0.5;

/** `COLORFGBG=15;0`: angka terakhir adalah latar. */
export function appearanceFromEnv(env: NodeJS.ProcessEnv = process.env): "dark" | "light" | null {
	const bg = Number((env.COLORFGBG ?? "").split(";").at(-1) || Number.NaN);
	return Number.isInteger(bg) ? (bg === 7 || bg === 15 ? "light" : "dark") : null;
}
