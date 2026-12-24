/**
 * Batas kredit per chat dan per hari. Diperiksa sebelum setiap permintaan, termasuk saat meringkas.
 *
 * Yang dijanjikan: tidak ada permintaan baru setelah batas tercapai. Yang tidak bisa dijanjikan: permintaan yang sedang
 * berjalan bisa melewati batas, karena router baru menyebut jumlahnya setelah selesai. Karena itu permintaan yang
 * perkiraannya sudah melewati sisa batas juga ditahan lebih dulu.
 */

export type Scope = "session" | "daily";

export interface Gauge {
	scope: Scope;
	used: number;
	limit: number;
}

export type BudgetCheck = { state: "ok" } | ({ state: "warn" | "over" | "stop"; next: number } & Gauge);

export const WARN_AT = 0.9;
const LOG_LAG_MS = 15_000;
const sum = (all: { credits: number }[]) => all.reduce((n, x) => n + x.credits, 0);

export class Budget {
	private limits: Record<Scope, number>;
	private readonly accepted: Partial<Record<Scope, number>> = {};
	private session = 0;
	/** Total hari ini menurut server, dan tambahan lokal sejak itu. */
	private today = 0;
	private sinceToday = 0;
	/** Pemakaian di sini sejak angka server terakhir, dan pemakaian proses lain, beserta waktunya. */
	private recent: { at: number; credits: number }[] = [];
	private outside: { at: number; credits: number }[] = [];

	constructor(limits: Record<Scope, number>) {
		this.limits = { ...limits };
	}

	limit(scope: Scope): number {
		return this.limits[scope];
	}

	setLimit(scope: Scope, credits: number): void {
		this.limits[scope] = Math.max(0, credits);
		delete this.accepted[scope];
	}

	used(scope: Scope): number {
		return scope === "session" ? this.session : this.today + this.sinceToday + Math.max(0, sum(this.outside));
	}

	/** Biaya chat yang dilanjutkan. */
	startSession(credits: number): void {
		this.session = credits;
		delete this.accepted.session;
	}

	spend(credits: number, at = Date.now()): void {
		this.session += credits;
		this.sinceToday += credits;
		this.recent.push({ at, credits });
	}

	/** Pemakaian proses lain di akun yang sama. Hanya batas harian yang ikut; bisa negatif bila perkiraannya dibetulkan. */
	addOutside(credits: number, at = Date.now()): void {
		this.outside.push({ at, credits });
	}

	/** Perkiraan diganti angka log router. */
	correct(estimated: number, actual: number, at = Date.now()): void {
		this.recent.push({ at, credits: actual - estimated });
		this.session = Math.max(0, this.session + actual - estimated);
		this.sinceToday = Math.max(0, this.sinceToday + actual - estimated);
	}

	/**
	 * Angka server untuk seluruh akun, seperti saat [at]. [pending] adalah biaya lokal yang belum tercatat di sana. Yang
	 * terpakai sesudah [at] tetap dihitung; angka dari simpanan tidak boleh menghapusnya.
	 */
	setToday(credits: number, pending = 0, at = Date.now()): void {
		this.today = credits;
		this.recent = this.recent.filter((x) => x.at > at);
		this.sinceToday = Math.max(0, pending, sum(this.recent));
		// Log router terlambat sebentar; lebih baik terhitung dua kali beberapa detik daripada tidak sama sekali.
		this.outside = this.outside.filter((x) => x.at > at - LOG_LAG_MS);
	}

	/** Pengguna memilih lanjut pada peringatan 90%: tidak ditanya lagi sampai batasnya tercapai. */
	accept(scope: Scope): void {
		this.accepted[scope] = this.limits[scope];
	}

	/** [next] adalah perkiraan permintaan berikutnya; 0 bila tidak diketahui. */
	check(next = 0): BudgetCheck {
		let found: BudgetCheck = { state: "ok" };
		for (const scope of ["daily", "session"] as const) {
			const limit = this.limits[scope];
			if (limit <= 0) continue;
			const used = this.used(scope);
			const gauge = { scope, used, limit, next };
			// Sisa di bawah pembulatan dianggap habis: kalau tidak, permintaan terakhir terus lolos.
			if (used >= limit - 1e-9) return { state: "stop", ...gauge };
			if (used + next > limit) found = { state: "over", ...gauge };
			else if (found.state !== "over" && used >= limit * WARN_AT && this.accepted[scope] !== limit) found = { state: "warn", ...gauge };
		}
		return found;
	}
}

// --- saldo ----------------------------------------------------------------------------------------------------------

export type BalanceLevel = "ok" | "low" | "empty";

const DAY = 24 * 3_600_000;

/** Berapa hari lagi saldo cukup, menurut rata-rata tujuh hari terakhir; null bila belum cukup data. */
export function daysLeft(balance: number, daily: Record<string, number>, today: string): number | null {
	const days = Object.entries(daily).filter(([d, n]) => d < today && n > 0).sort(([a], [b]) => b.localeCompare(a)).slice(0, 7);
	if (!days.length) return null;
	const pace = days.reduce((n, [, v]) => n + v, 0) / days.length;
	return pace > 0 ? balance / pace : null;
}

export function balanceLevel(
	a: { balance: number; granted: number; suspended: boolean; batches: { remaining: number; expiresAt: string | null }[] },
	daily: Record<string, number>,
	today: string,
	now: number,
): { level: BalanceLevel; why?: "suspended" | "share" | "pace" | "expiring"; days?: number; expiring?: { credits: number; at: string } } {
	if (a.suspended) return { level: "empty", why: "suspended" };
	if (a.balance <= 0) return { level: "empty" };
	const soon = a.batches.find((b) => b.remaining > 0 && b.expiresAt && Date.parse(b.expiresAt) - now <= 7 * DAY && Date.parse(b.expiresAt) > now);
	const days = daysLeft(a.balance, daily, today);
	if (a.granted > 0 && a.balance < a.granted * 0.1) return { level: "low", why: "share", ...(days !== null && { days }) };
	if (days !== null && days < 2) return { level: "low", why: "pace", days };
	if (soon) return { level: "low", why: "expiring", expiring: { credits: soon.remaining, at: soon.expiresAt! } };
	return { level: "ok" };
}
