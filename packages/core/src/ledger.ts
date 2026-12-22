/**
 * Pemakaian yang benar-benar terlihat per model, disimpan antar pembukaan. Dasar perkiraan biaya, Router Pintar, dan
 * peringatan saat router menghitung token jauh di atas yang dikirim (docs/temuan.md, Haiku 4.5).
 */

import { estimate, type PriceBook } from "./pricing.ts";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

/** [taksiran token yang dikirim, token masuk menurut router, token keluar] */
export type Sample = [sent: number, billed: number, output: number];

export interface ModelUse {
	samples: Sample[];
	/** Permintaan per giliran di beberapa giliran terakhir. */
	turns: number[];
	/** Hasil tes setelah model ini mengubah kode: 1 lulus, 0 gagal. */
	checks?: number[];
}

type LedgerFile = Record<string, ModelUse>;

const KEEP = 24;

/** Taksiran token dari jumlah karakter. Kasar, karena itu selalu dikoreksi dengan [Ledger.input]. */
export const tokensOf = (chars: number): number => Math.ceil(chars / 3.8);

export class Ledger {
	private readonly spec: StoreSpec<LedgerFile>;
	private data: LedgerFile;
	private fresh: { model: string; sample?: Sample; turn?: number; check?: boolean }[] = [];

	constructor(file: string) {
		this.spec = {
			file,
			version: 1,
			empty: () => ({}),
			valid: (v) => isObject(v) && Object.values(v).every((m: any) => Array.isArray(m?.samples) && Array.isArray(m?.turns)),
		};
		this.data = readStore(this.spec);
	}

	private static add(data: LedgerFile, rows: Ledger["fresh"]): LedgerFile {
		const out = { ...data };
		for (const r of rows) {
			const m = out[r.model] ?? { samples: [], turns: [] };
			const checks = r.check === undefined ? m.checks : [...(m.checks ?? []), r.check ? 1 : 0].slice(-KEEP);
			out[r.model] = { samples: r.sample ? [...m.samples, r.sample].slice(-KEEP) : m.samples, turns: r.turn ? [...m.turns, r.turn].slice(-KEEP) : m.turns, ...(checks && { checks }) };
		}
		return out;
	}

	observe(model: string, sent: number, billed: number, output: number): void {
		this.push({ model, sample: [Math.round(sent), Math.round(billed), Math.round(output)] });
	}

	turn(model: string, requests: number): void {
		if (requests > 0) this.push({ model, turn: requests });
	}

	/** Hasil tes pertama setelah satu giliran yang mengubah kode. */
	checked(model: string, passed: boolean): void {
		this.push({ model, check: passed });
	}

	/**
	 * Peluang berhasil menurut tes, ditarik ke 1 selama contohnya sedikit. Dipakai Router Pintar: model murah yang sering
	 * gagal sebenarnya mahal, karena pekerjaannya diulang.
	 */
	success(model: string): number {
		const c = this.data[model]?.checks ?? [];
		return Math.max(0.3, (c.reduce((a, b) => a + b, 0) + 4) / (c.length + 4));
	}

	private push(row: Ledger["fresh"][number]): void {
		this.fresh.push(row);
		this.data = Ledger.add(this.data, [row]);
	}

	/** Menulis yang baru ke disk, digabung dengan catatan terminal lain. */
	async save(): Promise<void> {
		const rows = this.fresh;
		if (!rows.length) return;
		this.fresh = [];
		await updateStore(this.spec, (d) => Ledger.add(d, rows));
	}

	known(model: string): boolean {
		return (this.data[model]?.samples.length ?? 0) > 0;
	}

	/**
	 * Token masuk yang mungkin dihitung router untuk [sent] token. Tambahannya bisa tetap (instruksi sisipan) atau ikut
	 * membesar bersama isi, jadi dipakai garis lurus lewat contoh yang ada, dan tidak pernah di bawah [sent].
	 */
	input(model: string, sent: number): number {
		const s = this.data[model]?.samples ?? [];
		if (!s.length) return sent;
		const n = s.length;
		const mx = s.reduce((a, r) => a + r[0], 0) / n;
		const my = s.reduce((a, r) => a + r[1], 0) / n;
		const vx = s.reduce((a, r) => a + (r[0] - mx) ** 2, 0);
		const spread = Math.max(...s.map((r) => r[0])) > 2 * Math.min(...s.map((r) => r[0])) + 500;
		const slope = spread && vx > 0 ? Math.max(0.5, s.reduce((a, r) => a + (r[0] - mx) * (r[1] - my), 0) / vx) : 1;
		return Math.max(Math.round(sent * 0.5), Math.round(my + slope * (sent - mx)));
	}

	/** Rata-rata token jawaban, atau [fallback] bila belum pernah dipakai. */
	output(model: string, fallback: number): number {
		const s = this.data[model]?.samples ?? [];
		return s.length ? s.reduce((a, r) => a + r[2], 0) / s.length : fallback;
	}

	/** Median permintaan per giliran, atau null bila contohnya kurang dari tiga. */
	requests(model: string): number | null {
		const t = [...(this.data[model]?.turns ?? [])].sort((a, b) => a - b);
		return t.length >= 3 ? t[Math.floor(t.length / 2)]! : null;
	}

	/** Giliran yang biasa bagi pengguna ini, dari semua model: median token terkirim, jawaban, dan permintaannya. */
	typical(): { sent: number; output: number; requests: number } | null {
		const all = Object.values(this.data);
		const samples = all.flatMap((m) => m.samples);
		const turns = all.flatMap((m) => m.turns);
		if (samples.length < 5 || turns.length < 2) return null;
		const middle = (n: number[]) => n.sort((a, b) => a - b)[Math.floor(n.length / 2)]!;
		return { sent: middle(samples.map((s) => s[0])), output: middle(samples.map((s) => s[2])), requests: middle(turns) };
	}

	/** Perkiraan biaya satu giliran yang biasa dengan [model]; null selama pemakaiannya belum cukup untuk ditebak. */
	perTurn(book: PriceBook, model: string, now?: number): number | null {
		const t = this.typical();
		const one = t && this.credits(book, model, t.sent, this.output(model, t.output), now);
		return one === null ? null : one * (this.requests(model) ?? t!.requests);
	}

	/** Perkiraan biaya satu permintaan; null bila tarifnya belum diketahui. */
	credits(book: PriceBook, model: string, sent: number, output = this.output(model, 600), now?: number): number | null {
		return estimate(book, model, { input: this.input(model, sent), output, cacheRead: 0, cacheWrite: 0 }, { ...(now !== undefined && { now }) })?.credits ?? null;
	}
}

/** Router menghitung jauh di atas yang dikirim: lebih dari dua kali lipat, dan selisihnya terasa di tagihan. */
export const overcounted = (sent: number, billed: number): boolean => billed > sent * 2 && billed - sent > 8_000;
