/** Potongan berkas yang paling mirip dengan teks yang dicari, untuk menolong agent saat `edit` tidak menemukan teksnya. */

export interface Nearest {
	/** Nomor baris, mulai dari 1. */
	from: number;
	to: number;
	text: string;
	/** 0 sampai 1. */
	score: number;
}

const pairs = (s: string): Map<string, number> => {
	const out = new Map<string, number>();
	for (let i = 0; i < s.length - 1; i++) out.set(s.slice(i, i + 2), (out.get(s.slice(i, i + 2)) ?? 0) + 1);
	return out;
};

/** Kemiripan Dice dari pasangan huruf. */
function similar(a: Map<string, number>, na: number, line: string): number {
	if (!na || line.length < 2) return 0;
	let same = 0;
	for (const [k, n] of pairs(line)) same += Math.min(n, a.get(k) ?? 0);
	return (2 * same) / (na + line.length - 1);
}

const MAX_LINES = 40_000;

export function nearest(file: string, wanted: string, around = 2): Nearest | null {
	const lines = file.split("\n");
	const want = wanted.replace(/^\n+|\n+$/g, "").split("\n");
	if (!wanted.trim() || lines.length > MAX_LINES) return null;
	const keys = want.map((l) => ({ text: l.trim(), map: pairs(l.trim()) }));
	// Baris terpanjang paling khas, jadi dijadikan jangkar.
	const anchor = keys.reduce((best, k, i) => (k.text.length > keys[best]!.text.length ? i : best), 0);
	const a = keys[anchor]!;
	const spots = lines
		.map((l, i) => ({ i, score: similar(a.map, a.text.length - 1, l.trim().slice(0, 500)) }))
		.filter((x) => x.score > 0.4)
		.sort((x, y) => y.score - x.score)
		.slice(0, 8);
	let best: { start: number; score: number } | null = null;
	for (const s of spots) {
		const start = s.i - anchor;
		let sum = 0;
		let weight = 0;
		for (const [k, key] of keys.entries()) {
			if (key.text.length < 2) continue;
			// Baris bisa bergeser satu karena sisipan.
			const at = [0, -1, 1].map((d) => lines[start + k + d]).filter((l): l is string => l !== undefined);
			sum += key.text.length * Math.max(0, ...at.map((l) => similar(key.map, key.text.length - 1, l.trim().slice(0, 500))));
			weight += key.text.length;
		}
		const score = weight ? sum / weight : 0;
		if (!best || score > best.score) best = { start, score };
	}
	if (!best || best.score < 0.5) return null;
	const from = Math.max(0, best.start - around);
	const to = Math.min(lines.length, best.start + want.length + around, from + 60);
	return { from: from + 1, to, text: lines.slice(from, to).join("\n"), score: best.score };
}
