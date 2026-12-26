/**
 * Akun GripHub: saldo, tarif, log permintaan, dan total harian, dengan simpanan yang aman untuk beberapa terminal.
 *
 * Penguraian jawaban diadaptasi dari `agent/src/router.ts` di repo griphub (MIT). Yang sengaja tidak pernah disalin dari
 * jawaban server: email, nama, foto, notifikasi pembayaran, id transaksi, dan nama kunci.
 *
 * Endpoint `/api/user-usage*` milik portal dan tidak terdokumentasi, jadi setiap field dibaca hati-hati. Bila gagal,
 * urutannya `/v1/credits` lalu simpanan terakhir; 0 tidak pernah ditampilkan seolah-olah nyata.
 */

import type { RouterClient } from "./client.ts";
import { keyTag } from "./credentials.ts";
import { RouterFailure } from "./errors.ts";
import { EMPTY_BOOK, type Estimate, estimate, type PriceBook, type Rate, type Usage } from "./pricing.ts";
import { isObject, readStore, type StoreProblem, type StoreSpec, updateStore } from "./storage.ts";

export interface CreditBatch {
	/** Kredit yang masih tersisa di batch ini. */
	remaining: number;
	/** true bila server tidak mengirim sisa, sehingga angkanya adalah jumlah awal batch. */
	initial?: true;
	expiresAt: string | null;
}

export interface Account {
	balance: number;
	granted: number;
	used: number;
	suspended: boolean;
	/** Batch aktif, yang paling cepat kedaluwarsa lebih dulu. */
	batches: CreditBatch[];
	tier?: string;
	discount: number;
	source: "user-usage" | "credits";
	fetchedAt: number;
}

export interface RequestRow {
	id: number;
	model: string;
	endpoint: string;
	ok: boolean;
	at: number;
	/** Seluruh token masuk seperti dihitung router, cache termasuk. */
	inputTokens: number;
	cacheTokens: number;
	outputTokens: number;
	/** Kredit yang benar-benar ditagih; null bila router tidak menyebutnya. */
	credits: number | null;
	/** Minimum model, bila permintaan ini kena minimum. */
	floor: number | null;
}

export interface DayTotal {
	day: string;
	credits: number;
	requests: number;
	fetchedAt: number;
}

export interface AccountCache {
	/** Penanda kunci pemilik data ini, supaya ganti akun tidak mencampur saldo dan log. */
	owner: string | null;
	account: Account | null;
	book: PriceBook;
	/** Menurut server; true = model hidup. */
	modelUp: Record<string, boolean>;
	lastRequestId: number | null;
	/** Terbaru lebih dulu. */
	requests: RequestRow[];
	/** Kredit per hari WIB. */
	daily: Record<string, number>;
	today: DayTotal | null;
}

const REQUESTS_KEPT = 300;
const DAYS_KEPT = 60;
const PAGE = 200;

const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** Tanggal (YYYY-MM-DD) di Asia/Jakarta, dasar batas harian. */
export const wibDay = (ts: number): string => new Date(ts + 7 * 3_600_000).toISOString().slice(0, 10);

/** Saat hari WIB itu mulai, untuk `?since=`. */
export const wibDayStart = (ts: number): string => new Date(Date.parse(`${wibDay(ts)}T00:00:00Z`) - 7 * 3_600_000).toISOString();

export function parseRates(body: any): Record<string, Rate> {
	const out: Record<string, Rate> = {};
	for (const r of list(body?.pricing?.rates)) {
		const id = str(r?.target);
		const credits = numOrNull(r?.creditsPerMillion);
		if (!id || credits === null || credits < 0) continue;
		const rate: Rate = { credits };
		const floor = numOrNull(r.floorCredits);
		if (floor !== null && floor >= 0) rate.floor = floor;
		const normal = numOrNull(r.listCreditsPerMillion);
		if (normal !== null && normal !== credits) rate.list = normal;
		if (str(r.promoName)) rate.promo = r.promoName;
		if (str(r.promoEndsAt)) rate.promoEndsAt = r.promoEndsAt;
		if (r.unit === "image" || r.targetType === "image") rate.perImage = true;
		if (str(r.displayName)) rate.name = r.displayName;
		if (str(r.stockStatus)) rate.stock = r.stockStatus;
		out[id] = rate;
	}
	return out;
}

function parseBatches(v: unknown): CreditBatch[] {
	return list(v)
		.filter((b) => b?.status === undefined || b.status === "active")
		.map((b): CreditBatch => {
			const left = numOrNull(b?.remaining);
			return { remaining: left ?? num(b?.credits), ...(left === null && { initial: true as const }), expiresAt: str(b?.expiresAt) ?? null };
		})
		.sort((a, b) => (a.expiresAt ?? "9").localeCompare(b.expiresAt ?? "9"));
}

export function parseUserUsage(body: any, now: number) {
	const a = body?.account;
	if (!isObject(a) || numOrNull(a.creditsBalance) === null) throw new RouterFailure({ kind: "server", recovery: "retry", message: "unexpected /api/user-usage response" });
	const quota: any = isObject(body.quota) ? body.quota : {};
	const tier = str(body.loyalty?.tier?.label);
	const discount = Math.min(1, Math.max(0, num(body.loyalty?.discountRate ?? body.loyalty?.tier?.discountRate)));
	const account: Account = {
		balance: num(quota.remaining, num(a.creditsBalance)),
		granted: num(quota.limit, num(a.creditsGranted)),
		used: num(quota.used, num(a.creditsUsed)),
		suspended: !!a.policySuspension,
		batches: parseBatches(a.creditBatches),
		...(tier && { tier }),
		discount,
		source: "user-usage",
		fetchedAt: now,
	};
	const modelUp: Record<string, boolean> = {};
	if (isObject(body.modelStatus)) for (const [k, v] of Object.entries(body.modelStatus)) if (typeof v === "boolean") modelUp[k] = v;
	const spent = list(body.usageByModel).reduce((s: number, m) => s + num(m?.creditsUsed), 0);
	return { account, rates: parseRates(body), modelUp, totals: { requests: num(body.usage?.requests), credits: spent } };
}

export function parseCredits(body: any, now: number, last?: Account | null): Account {
	const b = body?.balance;
	if (!isObject(b) || numOrNull(b.remaining) === null) throw new RouterFailure({ kind: "server", recovery: "retry", message: "unexpected /v1/credits response" });
	const a: any = isObject(body.account) ? body.account : {};
	return {
		balance: num(b.remaining),
		granted: num(b.limit, num(a.creditsGranted)),
		used: num(b.used, num(a.creditsUsed)),
		suspended: a.suspended === true,
		batches: parseBatches(a.batches),
		// Endpoint ini tidak menyebut tier: yang terakhir diketahui tetap dipakai, bukan dianggap 0.
		...(last?.tier && { tier: last.tier }),
		discount: last?.discount ?? 0,
		source: "credits",
		fetchedAt: now,
	};
}

export function parseRequests(body: any): RequestRow[] {
	return list(body?.items)
		.filter((x) => typeof x?.id === "number" && str(x.model))
		.map((x) => {
			const at = Date.parse(x.timestamp);
			return {
				id: x.id,
				model: x.model,
				endpoint: str(x.endpoint) ?? "",
				ok: x.status === "success",
				at: Number.isFinite(at) ? at : 0,
				inputTokens: num(x.inputTokens),
				cacheTokens: num(x.cacheTokens) + num(x.cacheCreationTokens),
				outputTokens: num(x.outputTokens),
				credits: numOrNull(x.creditsCharged),
				floor: numOrNull(x.floor?.minimum),
			};
		});
}

/** Akun sintetis untuk endpoint khusus: tidak ada saldo kredit GripHub yang bisa dilaporkan. */
const customAccount = (now: number): Account => ({
	balance: 0,
	granted: 0,
	used: 0,
	suspended: false,
	batches: [],
	discount: 0,
	source: "credits",
	fetchedAt: now,
});

const emptyCache = (): AccountCache => ({
	owner: null,
	account: null,
	book: structuredClone(EMPTY_BOOK),
	modelUp: {},
	lastRequestId: null,
	requests: [],
	daily: {},
	today: null,
});

export function accountStore(file: string, onProblem?: (p: StoreProblem) => void): StoreSpec<AccountCache> {
	return {
		file,
		version: 1,
		empty: emptyCache,
		valid: (v) => isObject(v) && isObject(v.book) && isObject((v.book as any).rates) && Array.isArray(v.requests) && isObject(v.daily),
		...(onProblem && { onProblem }),
	};
}

/**
 * Menambahkan baris log baru. Dipanggil dengan isi simpanan terbaru di bawah kunci, jadi baris yang sudah dihitung
 * terminal lain (id ≤ lastRequestId) tidak dijumlahkan dua kali.
 */
export function absorb(c: AccountCache, rows: RequestRow[]): AccountCache {
	const first = c.lastRequestId === null;
	const fresh = rows.filter((r) => first || r.id > c.lastRequestId!);
	if (!fresh.length) return c;
	const learnedFloors = { ...c.book.learnedFloors };
	const daily = { ...c.daily };
	for (const r of [...fresh].sort((a, b) => a.id - b.id)) {
		if (r.floor !== null && r.floor > 0) learnedFloors[r.model] = r.floor;
		// Halaman pertama hanya sebagian dari hari-hari itu, jadi tidak dijadikan total.
		if (!first && r.ok && r.credits !== null) daily[wibDay(r.at)] = (daily[wibDay(r.at)] ?? 0) + r.credits;
	}
	const days = Object.keys(daily).sort();
	for (const d of days.slice(0, Math.max(0, days.length - DAYS_KEPT))) delete daily[d];
	return {
		...c,
		book: { ...c.book, learnedFloors },
		daily,
		lastRequestId: Math.max(c.lastRequestId ?? 0, ...fresh.map((r) => r.id)),
		requests: [...fresh, ...c.requests].sort((a, b) => b.id - a.id).slice(0, REQUESTS_KEPT),
	};
}

export class AccountService {
	private readonly client: RouterClient;
	private readonly spec: StoreSpec<AccountCache>;
	private cache: AccountCache;

	constructor(client: RouterClient, file: string, onProblem?: (p: StoreProblem) => void) {
		this.client = client;
		this.spec = accountStore(file, onProblem);
		this.cache = this.mine(readStore(this.spec));
	}

	/** Simpanan milik kunci lain hanya meninggalkan tarif dan minimum, yang sama untuk semua akun. */
	private mine(c: AccountCache): AccountCache {
		const key = this.client.key();
		const owner = key ? keyTag(key) : null;
		if (!owner || c.owner === owner) return c;
		return { ...emptyCache(), owner, book: { ...c.book, discount: 0 }, modelUp: c.modelUp };
	}

	private async save(change: (c: AccountCache) => AccountCache): Promise<AccountCache> {
		this.cache = await updateStore(this.spec, (c) => change(this.mine(c)));
		return this.cache;
	}

	/** Isi simpanan, tanpa jaringan. */
	snapshot(): AccountCache {
		return this.cache;
	}

	estimate(model: string, u: Usage, ok = true): Estimate | null {
		return estimate(this.cache.book, model, u, { ok, now: this.client.now() });
	}

	/** Saldo, tarif, tier, dan status model. [maxAgeMs] memakai simpanan yang masih segar. */
	async refresh(maxAgeMs = 0): Promise<Account> {
		// Endpoint khusus tidak punya portal akun GripHub; saldo dan tarif tidak ditanyakan.
		if (this.client.isCustom()) return this.cache.account ?? (await this.save((c) => ({ ...c, account: customAccount(this.client.now()) }))).account!;
		const have = this.cache.account;
		if (have && this.client.now() - have.fetchedAt < maxAgeMs) return have;
		let full: ReturnType<typeof parseUserUsage> | null = null;
		let basic: unknown;
		try {
			full = parseUserUsage(await this.client.get("/api/user-usage"), this.client.now());
		} catch (e) {
			// Kunci ditolak dan batas laju tidak ditutupi dengan cadangan.
			if (e instanceof RouterFailure && (e.info.kind === "invalid_key" || e.info.kind === "rate_limit")) throw e;
			basic = await this.client.get("/v1/credits");
		}
		const now = this.client.now();
		const next = await this.save((c) => {
			if (!full) return { ...c, account: parseCredits(basic, now, c.account) };
			const live = Object.keys(full.rates).length > 0;
			return {
				...c,
				account: full.account,
				modelUp: full.modelUp,
				book: { ...c.book, discount: full.account.discount, ...(live && { rates: full.rates, ratesAt: now }) },
			};
		});
		return next.account!;
	}

	/** Total hari ini (WIB) untuk seluruh akun, jadi pemakaian HP ikut terhitung. */
	async refreshToday(maxAgeMs = 0): Promise<DayTotal> {
		const now = this.client.now();
		if (this.client.isCustom()) return { day: wibDay(now), credits: 0, requests: 0, fetchedAt: now };
		const day = wibDay(now);
		const have = this.cache.today;
		if (have && have.day === day && now - have.fetchedAt < maxAgeMs) return have;
		const { totals } = parseUserUsage(await this.client.get(`/api/user-usage?since=${encodeURIComponent(wibDayStart(now))}`), now);
		const today: DayTotal = { day, ...totals, fetchedAt: now };
		await this.save((c) => ({ ...c, today, daily: { ...c.daily, [day]: totals.credits } }));
		return today;
	}

	/**
	 * Baris log sejak yang terakhir dilihat. [complete] false berarti halamannya penuh: mungkin ada baris yang terlewat,
	 * sehingga total harian dari log tidak boleh dianggap lengkap.
	 */
	async refreshRequests(): Promise<{ rows: RequestRow[]; complete: boolean }> {
		if (this.client.isCustom()) return { rows: [], complete: true };
		const after = this.cache.lastRequestId;
		const q = new URLSearchParams({ limit: String(PAGE), ...(after !== null && { afterId: String(after) }) });
		const rows = parseRequests(await this.client.get(`/api/user-usage/requests?${q}`)).filter((r) => after === null || r.id > after);
		await this.save((c) => absorb(c, rows));
		return { rows, complete: after !== null && rows.length < PAGE };
	}
}
