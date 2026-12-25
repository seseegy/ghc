/**
 * Nempel, tokoh kecil GripHub Code: besar di layar pembuka, kecil di baris kerja di atas kolom tulis.
 *
 * Gambarnya piksel: dua baris piksel menjadi satu baris terminal (`▀` dengan warna depan di atas dan warna latar di
 * bawah). Hanya digambar bila terminalnya bisa: Unicode dan paling sedikit 16 warna. Tanpa itu, yang lama tetap dipakai.
 * Gerak dikurangi (setelan animasi mati) membuat Nempel diam di gambar pertamanya.
 */
import type { Style } from "./style.ts";
import { ARRIVE, MINI, PUDDLE, RING } from "./nempel-bentuk.ts";
import { BIG, PALETTE } from "./nempel-data.ts";

export { BIG };

/** Lama satu gambar; satu putaran 24 gambar = 2,4 detik. */
export const FRAME_MS = 100;
export const BIG_COLUMNS = 14;
export const BIG_ROWS = 6;

type Key = keyof (typeof PALETTE)["gelap"];
const BODY = "12345678";

/** Di 256 warna, biru dan ungu dibulatkan ke warna yang hampir sama, jadi urutannya dipilih sendiri. */
const C256: Record<"dark" | "light", Record<Key, number>> = {
	dark: { 1: 33, 2: 69, 3: 63, 4: 63, 5: 99, 6: 99, 7: 135, 8: 171, T: 189, G: 159, W: 231, P: 17, F: 61, c: 219, S: 147, E: 231, Z: 231 },
	light: { 1: 26, 2: 62, 3: 62, 4: 98, 5: 98, 6: 92, 7: 128, 8: 128, T: 147, G: 38, W: 231, P: 17, F: 55, c: 170, S: 105, E: 17, Z: 172 },
};
/** 16 warna milik terminal: separuh biru, separuh ungu. */
const C16: Record<"dark" | "light", Record<Key, number>> = {
	dark: { 1: 94, 2: 94, 3: 94, 4: 94, 5: 95, 6: 95, 7: 95, 8: 95, T: 97, G: 96, W: 97, P: 30, F: 34, c: 95, S: 97, E: 97, Z: 93 },
	light: { 1: 34, 2: 34, 3: 34, 4: 34, 5: 35, 6: 35, 7: 35, 8: 35, T: 37, G: 36, W: 97, P: 30, F: 34, c: 35, S: 94, E: 30, Z: 33 },
};

/** Bisa digambar di terminal ini. */
export const drawable = (s: Style): boolean => s.unicode && s.depth > 0;

function paint(s: Style, key: string, back: boolean): string {
	const k = key as Key;
	if (s.depth === 24) {
		const hex = PALETTE[s.appearance === "light" ? "terang" : "gelap"][k];
		const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(";");
		return `${back ? 48 : 38};2;${rgb}`;
	}
	if (s.depth === 256) return `${back ? 48 : 38};5;${C256[s.appearance][k]}`;
	return String(C16[s.appearance][k] + (back ? 10 : 0));
}

/**
 * Baris terminal dari gambar piksel. Kode warna hanya dikirim bila berubah dari sel sebelumnya, supaya setiap gambar
 * kecil saat dikirim lewat SSH.
 */
export function cells(pixels: readonly string[], s: Style): string[] {
	const out: string[] = [];
	for (let y = 0; y < pixels.length; y += 2) {
		const top = pixels[y]!;
		const bottom = pixels[y + 1] ?? ".".repeat(top.length);
		let line = "";
		let fg = "";
		let bg = "";
		for (let x = 0; x < top.length; x++) {
			const a = top[x]!;
			const b = bottom[x]!;
			let ch: string;
			let wantFg = "";
			let wantBg = "";
			if (a === "." && b === ".") ch = " ";
			else if (a === "." || b === "." || a === b) {
				ch = a === b ? "█" : a === "." ? "▄" : "▀";
				wantFg = paint(s, a === "." ? b : a, false);
			} else {
				ch = "▀";
				wantFg = paint(s, a, false);
				wantBg = paint(s, b, true);
			}
			const codes: string[] = [];
			if (ch !== " " && wantFg !== fg) {
				codes.push(wantFg);
				fg = wantFg;
			}
			if (wantBg !== bg) {
				codes.push(wantBg || "49");
				bg = wantBg;
			}
			line += (codes.length ? `\x1b[${codes.join(";")}m` : "") + ch;
		}
		const close = [fg ? "39" : "", bg ? "49" : ""].filter(Boolean);
		out.push(line + (close.length ? `\x1b[${close.join(";")}m` : ""));
	}
	return out;
}

/** Gambar ke berapa pada saat [now], dihitung dari [since]; diam di gambar pertama bila gerak dikurangi. */
export const frameAt = (s: Style, now: number, since = 0): number => (s.animate ? Math.floor(Math.max(0, now - since) / FRAME_MS) % 24 : 0);

/** Nempel besar untuk layar pembuka: 6 baris, 14 kolom. */
export const big = (s: Style, frame: number): string[] => cells(BIG[frame % BIG.length]!, s);

/** Lama Nempel besar tersusun dari pikselnya, sekali saat griphub dibuka. */
export const ARRIVE_MS = ARRIVE.length * FRAME_MS;
/** Nempel besar sejak [since]: pikselnya beterbangan lalu menempel, sesudah itu gerak biasa. */
export function opening(s: Style, now: number, since: number): string[] {
	const ms = Math.max(0, now - since);
	if (!s.animate || s.depth <= 16 || ms >= ARRIVE_MS) return big(s, frameAt(s, now, since + ARRIVE_MS));
	return cells(ARRIVE[Math.floor(ms / FRAME_MS)]!, s);
}

// --- Nempel kecil ----------------------------------------------------------------------------------------------------

/** Badan diwarnai dari biru di kiri atas ke ungu di kanan bawah, seperti Nempel besar. */
function shade(rows: string[]): string[] {
	const w = rows[0]!.length;
	const h = rows.length;
	return rows.map((r, y) => [...r].map((c, x) => (c === "B" ? BODY[Math.round(((x / (w - 1)) * 0.72 + (y / Math.max(1, h - 1)) * 0.28) * 7)]! : c)).join(""));
}

interface Pose {
	/** Kutub menyala. */
	glow?: boolean;
	/** Data jatuh di antara kutub: kolom dan baris pikselnya. */
	data?: [number, number];
	eyes?: "front" | "side" | "shut";
	step?: boolean;
}

/** Urutan gerak yang sama untuk kedua ukuran kecil: data masuk, kutub menyala, melirik, berkedip, melangkah. */
const POSES: Pose[] = [
	{},
	{},
	{ data: [3, 0] },
	{ data: [4, 0] },
	{ glow: true, data: [4, 1] },
	{ glow: true },
	{ glow: true, eyes: "side" },
	{ eyes: "side" },
	{ step: true },
	{ step: true },
	{},
	{ eyes: "shut" },
	{},
	{},
	{ data: [4, 0] },
	{ data: [3, 0] },
	{ glow: true, data: [3, 1] },
	{ glow: true },
	{ glow: true, eyes: "side" },
	{ eyes: "side" },
	{ step: true },
	{ step: true },
	{ eyes: "shut" },
	{},
];

function eyes(p: Pose): string {
	return p.eyes === "shut" ? "BSSBBSSB" : p.eyes === "side" ? "BPWBBPWB" : "BWPBBWPB";
}

/** Dua baris terminal, 8 kolom: kutub, kepala dengan mata, dan kaki. */
function tall(p: Pose): string[] {
	const pole = p.glow ? "G" : "T";
	const rows = [`.${pole}${pole}..${pole}${pole}.`, "BBBBBBBB", eyes(p), p.step ? "..F..F.." : ".F....F."].map((r) => [...r]);
	if (p.data) rows[p.data[1]]![p.data[0]] = "c";
	return shade(rows.map((r) => r.join("")));
}

/** Satu baris terminal, 8 kolom: kutub di sisi kepala, dan mata di bawahnya. */
function short(p: Pose): string[] {
	const pole = p.glow ? "G" : "T";
	const rows = [`${pole}.BBBB.${pole}`, eyes(p)].map((r) => [...r]);
	if (p.data) rows[0]![p.data[0] === 3 ? 1 : 6] = "c";
	return shade(rows.map((r) => r.join("")));
}

export const TALL = POSES.map(tall);
export const SHORT = POSES.map(short);
export const SMALL_COLUMNS = 8;

/** Nempel kecil: dua baris bila [rows] 2, satu baris bila 1. */
export const small = (s: Style, frame: number, rows: 1 | 2): string[] => cells((rows === 2 ? TALL : SHORT)[frame % 24]!, s);

// --- bentuk di baris kerja -------------------------------------------------------------------------------------------

/** Hanya bentuk yang terbaca di 8 × 4 piksel. Selebihnya tetap Nempel; tulisan di sampingnya yang menjelaskan. */
export type Shape = keyof typeof MINI | "ring";

const TOOL_SHAPE: Record<string, Shape> = { read: "kertas", grep: "pembesar", find: "pembesar", web_search: "pembesar", web_fetch: "pembesar", bash: "gir", job: "gir", subagent: "gir" };
export const shapeOfTool = (name: string | undefined): Shape => (name && Object.hasOwn(TOOL_SHAPE, name) ? TOOL_SHAPE[name]! : "nempel");

/** Keadaan harus bertahan selama ini sebelum bentuknya diikuti, dan setiap bentuk tampil paling sedikit selama ini. */
const HOLD_MS = 700;
const SHOW_MS = 1_500;
const BLINK_MS = 3_000;

/**
 * Bentuk Nempel di baris kerja dua baris. Waktunya datang dari pemanggil, jadi tidak ada jam di sini dan tidak ada
 * gambar tambahan yang dikirim: ia hanya menentukan isi gambar yang memang akan digambar.
 */
export class Shapes {
	private shown: Shape = "nempel";
	private from: Shape = "nempel";
	/** Saat perpindahan mulai; sesudah tiga gambar bentuknya sudah tiba. */
	private moved = Number.NEGATIVE_INFINITY;
	private want: Shape = "nempel";
	private asked = 0;

	/** Kerjaan baru selalu mulai sebagai Nempel. */
	reset(): void {
		this.shown = this.from = this.want = "nempel";
		this.moved = Number.NEGATIVE_INFINITY;
	}

	draw(s: Style, want: Shape, now: number, since: number): string[] {
		return cells(this.pixels(s, want, now, since), s);
	}

	pixels(s: Style, want: Shape, now: number, since: number): readonly string[] {
		// Cincin yang diam tidak berarti apa-apa.
		if (want === "ring" && !s.animate) want = "nempel";
		if (want !== this.want) {
			this.want = want;
			this.asked = now;
		}
		if (this.want !== this.shown && now - this.asked >= HOLD_MS && now - this.moved >= SHOW_MS) {
			this.from = this.shown;
			this.shown = this.want;
			this.moved = now;
		}
		const step = Math.floor((now - this.moved) / FRAME_MS);
		// Dengan 16 warna, genangannya hanya tampak seperti kotak: langsung berganti.
		if (step < 3 && s.animate && s.depth > 16) {
			const half = step === 0 ? this.from : step === 2 ? this.shown : null;
			if (half === null || (half === "ring" && step === 0)) return PUDDLE;
			if (half !== "ring") return MINI[half].half;
		}
		if (this.shown === "ring") return RING[Math.floor(now / FRAME_MS) % RING.length]!;
		if (this.shown === "nempel") return TALL[frameAt(s, now, since)]!;
		const still = MINI[this.shown].still;
		return s.animate && (now - this.moved) % BLINK_MS > BLINK_MS - 200 ? still.map((r) => r.replace("WPPW", "SSSS").replace("PTTP", "TTTT")) : still;
	}
}

// --- kata yang bergiliran ------------------------------------------------------------------------------------------

/** Kata selagi menunggu model, milik GripHub sendiri. */
export const WORDS: Record<"id" | "en", readonly string[]> = {
	id: ["Menempel", "Menarik data", "Menangkap", "Nyangkut sebentar", "Meracik", "Mengulik", "Meramu", "Ngoprek", "Menyeduh", "Merajut", "Menimbang", "Mencerna", "Merenung", "Menerawang"],
	en: ["Sticking around", "Latching on", "Gripping", "Fetching bits", "Snagging", "Mixing", "Poking around", "Untangling", "Steeping", "Knitting", "Weighing it up", "Digesting", "Gazing ahead", "Piecing it together"],
};

/** Satu kata bertahan dua putaran gerak (4,8 detik) dan hanya berganti di awal putaran, saat Nempel diam. */
export const WORD_MS = FRAME_MS * 24 * 2;

/**
 * Kata ke berapa selama pekerjaan yang mulai pada [since]. Urutannya diacak per pekerjaan, tanpa kata yang sama dua
 * kali berturut-turut.
 */
export function wordAt(lang: "id" | "en", since: number, now: number): string {
	const list = WORDS[lang];
	const turn = Math.floor(Math.max(0, now - since) / WORD_MS);
	// Langkah yang tidak membagi panjang daftar mengunjungi semua kata sebelum ada yang berulang.
	const n = list.length;
	const seed = Math.abs(Math.floor(since / 7)) % n;
	const steps = [3, 5, 9, 11].filter((k) => gcd(k, n) === 1);
	const step = steps[Math.abs(Math.floor(since / 13)) % steps.length] ?? 1;
	return list[(seed + turn * step) % n]!;
}

function gcd(a: number, b: number): number {
	return b ? gcd(b, a % b) : a;
}
