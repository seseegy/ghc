/** Waktu yang dipilih pengguna untuk jadwal dan pengingat: sekali, atau berulang. Selalu menurut WIB. */

import { wibDay } from "./account.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const WIB_MS = 7 * 60 * MINUTE;

export type When = { kind: "once"; at: number } | { kind: "daily"; time: string } | { kind: "workdays"; time: string } | { kind: "weekly"; time: string; day: number };
/** Tiap sekian menit, di antara dua jam bila disebut; `to` sebelum `from` berarti melewati tengah malam. `days` menurut hari mulainya. */
export type Every = { kind: "every"; every: number; from?: string; to?: string; days?: number[] };
/** Beberapa hari dan beberapa jam sekaligus. */
export type Days = { kind: "days"; days: number[]; times: string[] };
/** Yang bisa dipakai otomasi; pengingat hanya mengenal [When]. */
export type Rhythm = When | Every | Days;
export const MIN_EVERY = 5;
export const MAX_EVERY = 24 * 60;
export const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Hari dalam minggu menurut WIB; 0 = Minggu. */
export const wibWeekday = (at: number): number => new Date(at + WIB_MS).getUTCDay();
/** Awal hari WIB dari [at]. */
export const wibMidnight = (at: number): number => Date.parse(`${wibDay(at)}T00:00:00Z`) - WIB_MS;

const minuteOf = (time: string): number => {
	const [, h, m] = CLOCK.exec(time)!;
	return Number(h) * 60 + Number(m);
};

/** Menit ke berapa saja dalam satu putaran, dihitung dari awal harinya. Jarak ke putaran berikutnya tidak pernah lebih rapat. */
function slots(w: Every): number[] {
	const from = w.from === undefined ? 0 : minuteOf(w.from);
	const long = w.from === undefined || w.to === undefined ? MAX_EVERY : (minuteOf(w.to) - from + MAX_EVERY) % MAX_EVERY || MAX_EVERY;
	const out: number[] = [];
	for (let k = 0; k === 0 || (k <= long && k <= MAX_EVERY - w.every); k += w.every) out.push(from + k);
	return out;
}

/** Berapa kali jalan dalam satu hari yang berlaku. */
export const timesPerDay = (w: Rhythm): number => (w.kind === "every" ? slots(w).length : w.kind === "days" ? w.times.length : 1);

/** Waktu berikutnya yang tepat sesudah [after], atau null bila tidak ada lagi. */
export function nextOf(when: Rhythm, after: number): number | null {
	if (when.kind === "once") return when.at > after ? when.at : null;
	const minutes = when.kind === "every" ? slots(when) : when.kind === "days" ? when.times.map(minuteOf).sort((a, b) => a - b) : [minuteOf(when.time)];
	const days = when.kind === "workdays" ? [1, 2, 3, 4, 5] : when.kind === "weekly" ? [when.day] : when.kind === "daily" ? undefined : when.days;
	const start = wibMidnight(after);
	// Mulai dari kemarin: putaran yang melewati tengah malam masih berjalan pagi ini.
	for (let i = -1; i <= 7; i++) {
		const day = start + i * DAY;
		if (days && !days.includes(wibWeekday(day))) continue;
		for (const m of minutes) if (day + m * MINUTE > after) return day + m * MINUTE;
	}
	return null;
}
