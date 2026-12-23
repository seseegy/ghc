/**
 * Bingkai protokol agent GripHub: satu objek JSON per baris, dipisah LF saja (readline juga memotong di U+2028/U+2029,
 * yang sah di dalam JSON).
 *
 * Cara menahan baris yang belum selesai mengikuti `LineBuffer` di `agent/src/transport.ts` repo griphub (MIT, lihat
 * LICENSES/griphub-MIT.txt): potongan disimpan apa adanya dan baru digabung saat LF-nya tiba, supaya pesan besar
 * (foto dari HP) tidak dicari ulang dari awal pada setiap potongan.
 */

export const MAX_LINE = 64 * 1024 * 1024;

export class LineTooLong extends Error {
	constructor() {
		super("line too long");
	}
}

export class LineBuffer {
	private pending: string[] = [];
	private size = 0;

	private readonly maxLine: number;

	constructor(maxLine = MAX_LINE) {
		this.maxLine = maxLine;
	}

	/** Memasukkan satu potongan dan mengembalikan baris utuh yang tidak kosong. */
	push(chunk: string): string[] {
		const out: string[] = [];
		let start = 0;
		for (let nl = chunk.indexOf("\n"); nl >= 0; nl = chunk.indexOf("\n", start)) {
			let line = this.pending.length ? this.pending.join("") + chunk.slice(start, nl) : chunk.slice(start, nl);
			this.pending = [];
			this.size = 0;
			if (line.endsWith("\r")) line = line.slice(0, -1);
			if (line.trim()) out.push(line);
			start = nl + 1;
		}
		if (start < chunk.length) {
			const rest = start === 0 ? chunk : chunk.slice(start);
			this.pending.push(rest);
			this.size += rest.length;
		}
		if (this.size > this.maxLine) {
			this.pending = [];
			this.size = 0;
			throw new LineTooLong();
		}
		return out;
	}
}

/** Satu record sebagai baris; `JSON.stringify` tidak pernah menghasilkan LF mentah. */
export const encode = (record: object): string => `${JSON.stringify(record)}\n`;

export function parseRecord(line: string): Record<string, any> | null {
	try {
		const v = JSON.parse(line);
		return v && typeof v === "object" && !Array.isArray(v) ? v : null;
	} catch {
		return null;
	}
}
