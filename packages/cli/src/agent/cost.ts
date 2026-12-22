/** Mencocokkan permintaan yang baru selesai dengan barisnya di log router. */

import type { RequestRow, Usage } from "@griphub-code/core";
import { totalTokens } from "@griphub-code/core";

export interface PendingCost {
	model: string;
	usage: Usage;
	/** Saat jawabannya selesai. */
	at: number;
}

const SKEW = 5 * 60_000;
const same = (a: string, b: string) => a.toLowerCase().replace(/[.\-_]/g, "") === b.toLowerCase().replace(/[.\-_]/g, "");

/** Baris log untuk satu permintaan: model dan jumlah token sama persis, waktunya berdekatan, dan belum dipakai permintaan lain. */
export function matchRow(p: PendingCost, rows: RequestRow[], used: ReadonlySet<number>): RequestRow | undefined {
	const input = totalTokens(p.usage) - p.usage.output;
	return rows
		.filter((r) => r.ok && r.credits !== null && !used.has(r.id) && same(r.model, p.model) && r.outputTokens === p.usage.output && r.inputTokens === input && Math.abs(r.at - p.at) < SKEW)
		.sort((a, b) => Math.abs(a.at - p.at) - Math.abs(b.at - p.at))[0];
}
