/** Angka, durasi, dan tanggal seperti di app (isi-app-griphub 5.4). */

import { formatCredits, RUPIAH_PER_CREDIT } from "@griphub-code/core";
import type { Lang } from "./text.ts";

const number = (lang: Lang, digits: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits });

export const credits = formatCredits;

/** Harga dan batas: angka di bawah 1 tidak dibulatkan menjadi 0. */
export const plain = (n: number, lang: Lang): string => number(lang, n >= 100 ? 0 : n >= 1 ? 2 : 4).format(n);

export function tokens(n: number, lang: Lang): string {
	const million = lang === "id" ? "jt" : "M";
	if (n >= 10_000_000) return `${number(lang, 0).format(n / 1e6)}${million}`;
	if (n >= 999_500) return `${number(lang, 2).format(n / 1e6)}${million}`;
	return n >= 1_000 ? `${Math.round(n / 1_000)}k` : String(Math.round(n));
}

/** Kecepatan jawaban: bilangan bulat di >= 100 (`1.580 tok/s`), satu desimal di < 100 (`4,2 tok/s`). */
export function speed(tps: number, lang: Lang): string {
	const digits = tps >= 100 ? 0 : 1;
	const value = new Intl.NumberFormat(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(tps >= 100 ? Math.round(tps) : tps);
	return `${value} tok/s`;
}

export function duration(ms: number, lang: Lang): string {
	const id = lang === "id";
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return id ? `${s} dtk` : `${s}s`;
	const m = Math.floor(s / 60);
	if (m < 60) return id ? `${m} mnt${s % 60 ? ` ${s % 60} dtk` : ""}` : `${m}m${s % 60 ? ` ${s % 60}s` : ""}`;
	const h = Math.floor(m / 60);
	return id ? `${h} j${m % 60 ? ` ${m % 60} mnt` : ""}` : `${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
}

/** Satu desimal, untuk perintah: `12,3 dtk`. */
export const seconds = (ms: number, lang: Lang): string => (ms >= 60_000 ? duration(ms, lang) : `${new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.max(0.1, ms / 1000))}${lang === "id" ? " dtk" : "s"}`);

export function ago(at: number, lang: Lang, now = Date.now()): string {
	const id = lang === "id";
	const m = Math.floor((now - at) / 60_000);
	if (m < 1) return id ? "baru saja" : "just now";
	if (m < 60) return id ? `${m} mnt lalu` : `${m}m ago`;
	if (m < 1_440) return id ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 60)}h ago`;
	const d = Math.floor(m / 1_440);
	if (d < 30) return id ? `${d} hari lalu` : `${d}d ago`;
	return date(at, lang);
}

export const date = (at: number | string, lang: Lang): string => new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(at));

export const rupiah = (n: number): string => `Rp ${new Intl.NumberFormat("id", { maximumFractionDigits: 0 }).format(n * RUPIAH_PER_CREDIT)}`;

export function bytes(n: number): string {
	return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`;
}
