/** Waktu yang dipilih pengguna untuk jadwal dan pengingat: sekali, atau berulang. Selalu menurut WIB. */

import { wibDay } from "./account.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const WIB_MS = 7 * 60 * MINUTE;

export type When = { kind: "once"; at: number } | { kind: "daily" | "workdays"; time: string } | { kind: "weekly"; time: string; day: number };
export const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Hari dalam minggu menurut WIB; 0 = Minggu. */
export const wibWeekday = (at: number): number => new Date(at + WIB_MS).getUTCDay();
/** Awal hari WIB dari [at]. */
export const wibMidnight = (at: number): number => Date.parse(`${wibDay(at)}T00:00:00Z`) - WIB_MS;

/** Waktu berikutnya yang tepat sesudah [after], atau null bila tidak ada lagi. */
export function nextOf(when: When, after: number): number | null {
	if (when.kind === "once") return when.at > after ? when.at : null;
	const [, h, m] = CLOCK.exec(when.time)!;
	const start = wibMidnight(after);
	for (let i = 0; i <= 7; i++) {
		const at = start + i * DAY + Number(h) * 60 * MINUTE + Number(m) * MINUTE;
		if (at <= after) continue;
		const day = wibWeekday(at);
		if (when.kind === "daily" || (when.kind === "workdays" && day >= 1 && day <= 5) || (when.kind === "weekly" && day === when.day)) return at;
	}
	return null;
}
