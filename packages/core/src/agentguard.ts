/** Batas kerja agent per permintaan, rem berputar-putar, dan kapan konteks diringkas. Semuanya murni hitungan. */

import { createHash } from "node:crypto";

// --- batas per permintaan -------------------------------------------------------------------------------------------

export const MAX_TOOL_CALLS = 9_999;
export const COMMAND_TIMEOUT_S = 3_600;
/** Panggilan di atas batas yang hanya ditolak; sesudahnya giliran dihentikan. */
const GRACE = 5;

export type CallCheck = "ok" | "limit" | "end" | "loop";

export const LOOP_WARN = 3;
export const LOOP_STOP = 5;

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v) ?? "").digest("hex").slice(0, 16);

/** Lama dan jam berubah di setiap percobaan, walaupun hasilnya sama persis. */
const VOLATILE = /\b\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\b|\bduration_ms:?\s*[\d.]+|\b\d+(?:[.,]\d+)?\s?(?:ms|µs|ns|s|secs?|seconds?|m|mins?|minutes?)\b/gi;
const steady = (v: unknown) => JSON.stringify(v ?? null, (_, x) => (typeof x === "string" ? x.replace(VOLATILE, "#") : x));

/** Satu per prompt pengguna. */
export class RunGuard {
	private calls = 0;
	private readonly max: number;
	/** Panggilan identik → hasil terakhir dan berapa kali berturut-turut hasilnya sama. */
	private readonly seen = new Map<string, { result: string; times: number }>();

	constructor(max = MAX_TOOL_CALLS) {
		this.max = max;
	}

	get count(): number {
		return this.calls;
	}

	private key = (tool: string, input: unknown) => hash([tool, input]);

	/** Sebelum tool dijalankan. */
	before(tool: string, input: unknown): CallCheck {
		this.calls++;
		if (this.calls > this.max + GRACE) return "end";
		if (this.calls > this.max) return "limit";
		return (this.seen.get(this.key(tool, input))?.times ?? 0) >= LOOP_STOP - 1 ? "loop" : "ok";
	}

	/** Setelah tool selesai. Mengembalikan berapa kali panggilan dan hasil yang sama sudah terjadi. */
	after(tool: string, input: unknown, result: unknown, changed: boolean): number {
		// Berkas berubah: menjalankan perintah yang sama lagi masuk akal.
		if (changed) this.seen.clear();
		const key = this.key(tool, input);
		const r = hash(steady(result));
		const was = this.seen.get(key);
		const times = was?.result === r ? was.times + 1 : 1;
		this.seen.set(key, { result: r, times });
		return times;
	}

	/** Pengguna memilih melanjutkan setelah rem. */
	forgive(): void {
		this.seen.clear();
	}
}

// --- ringkas otomatis -----------------------------------------------------------------------------------------------

export type CompactionLevel = "saver" | "balanced" | "detail" | "off";

const AT = { saver: 80_000, balanced: 120_000, detail: 300_000 } as const;

/**
 * Jumlah token saat konteks diringkas: 80/120/300 ribu atau 65% jendela model, mana yang lebih dulu, tetapi tidak di bawah
 * titik impas, karena di bawahnya meringkas tidak menghemat apa pun. `off` tetap meringkas sebelum model menolak.
 */
export function compactAt(level: CompactionLevel, contextWindow: number, breakEven?: number | null): number {
	const hard = Math.floor(contextWindow * 0.9);
	if (level === "off") return hard;
	const wanted = Math.min(AT[level], Math.floor(contextWindow * 0.65));
	return Math.min(hard, Math.max(wanted, Math.ceil(breakEven ?? 0)));
}

/** Setelah gagal, mencoba lagi hanya bila konteks tumbuh 25%; setelah tiga kali gagal berhenti sampai diminta. */
export class CompactionGuard {
	private failures = 0;
	private failedAt = 0;

	threshold(base: number, contextWindow: number): number {
		if (this.failures >= 3) return Number.POSITIVE_INFINITY;
		if (!this.failures) return base;
		return Math.min(Math.max(base, Math.ceil(this.failedAt * 1.25)), Math.floor(contextWindow * 0.95));
	}

	failed(tokens: number): void {
		this.failures++;
		this.failedAt = tokens;
	}

	succeeded(): void {
		this.failures = 0;
	}

	get stopped(): boolean {
		return this.failures >= 3;
	}
}
