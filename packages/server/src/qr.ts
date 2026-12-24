/** Membuat matriks QR dari teks apa pun: mode byte, koreksi galat tingkat L, versi 1 sampai 20 (858 byte). */

/** Per versi: byte koreksi per blok, lalu jumlah blok. */
const EC = [[7, 1], [10, 1], [15, 1], [20, 1], [26, 1], [18, 2], [20, 2], [24, 2], [30, 2], [18, 4], [20, 4], [24, 4], [26, 4], [30, 4], [22, 6], [24, 6], [28, 6], [30, 6], [28, 7], [28, 8]] as const;

/** Modul yang tersisa untuk data dan koreksinya, setelah pola tetap. */
function capacity(v: number): number {
	let n = (16 * v + 128) * v + 64;
	if (v >= 2) {
		const a = Math.floor(v / 7) + 2;
		n -= (25 * a - 10) * a - 55;
		if (v >= 7) n -= 36;
	}
	return n;
}

const EXP = new Uint8Array(255);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
	EXP[i] = x;
	LOG[x] = i;
	x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0);

function remainder(data: number[], degree: number): number[] {
	let gen = [1];
	for (let i = 0; i < degree; i++) {
		const next = new Array<number>(gen.length + 1).fill(0);
		for (const [j, g] of gen.entries()) {
			next[j] = next[j]! ^ g;
			next[j + 1] = next[j + 1]! ^ mul(g, EXP[i]!);
		}
		gen = next;
	}
	const rest = new Array<number>(degree).fill(0);
	for (const b of data) {
		const f = b ^ rest.shift()!;
		rest.push(0);
		for (let i = 0; i < degree; i++) rest[i] = rest[i]! ^ mul(gen[i + 1]!, f);
	}
	return rest;
}

/** Semua byte, data lalu koreksi, dengan blok-bloknya diselang-seling. */
function codewords(data: Buffer, v: number): number[] {
	const [ec, blocks] = EC[v - 1]!;
	const total = Math.floor(capacity(v) / 8);
	const room = total - ec * blocks;
	const bits: number[] = [];
	const put = (value: number, n: number) => {
		for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
	};
	put(4, 4);
	put(data.length, v < 10 ? 8 : 16);
	for (const b of data) put(b, 8);
	put(0, Math.min(4, room * 8 - bits.length));
	while (bits.length % 8) bits.push(0);
	const bytes = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => a * 2 + b, 0));
	for (let pad = 0xec; bytes.length < room; pad ^= 0xec ^ 0x11) bytes.push(pad);
	const short = blocks - (total % blocks);
	const len = Math.floor(total / blocks) - ec;
	const parts: number[][] = [];
	for (let i = 0, at = 0; i < blocks; i++) {
		const n = len + (i < short ? 0 : 1);
		parts.push(bytes.slice(at, at + n));
		at += n;
	}
	const fix = parts.map((p) => remainder(p, ec));
	const out: number[] = [];
	for (let i = 0; i <= len; i++) for (const p of parts) if (i < p.length) out.push(p[i]!);
	for (let i = 0; i < ec; i++) for (const p of fix) out.push(p[i]!);
	return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
	(x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
	(x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Makin besar makin sulit dibaca pemindai: deret sewarna, kotak 2×2, pola mirip penanda sudut, dan warna yang berat sebelah. */
function penalty(m: boolean[][]): number {
	const n = m.length;
	let sum = 0;
	const like = [true, false, true, true, true, false, true];
	for (const flip of [false, true]) {
		const at = (i: number, j: number) => (flip ? m[j]![i]! : m[i]![j]!);
		for (let i = 0; i < n; i++) {
			for (let j = 0, run = 0; j < n; j++) {
				run = j && at(i, j) === at(i, j - 1) ? run + 1 : 1;
				if (run === 5) sum += 3;
				else if (run > 5) sum++;
			}
			for (let j = -4; j <= n - 7 + 4; j++) {
				if (!like.every((d, k) => (at0(i, j + k) ?? false) === d)) continue;
				const quiet = (from: number) => [0, 1, 2, 3].every((k) => !(at0(i, from + k) ?? false));
				if (quiet(j - 4) || quiet(j + 7)) sum += 40;
			}
			function at0(a: number, b: number) {
				return b < 0 || b >= n ? undefined : at(a, b);
			}
		}
	}
	for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (m[y]![x] === m[y]![x - 1] && m[y]![x] === m[y - 1]![x] && m[y]![x] === m[y - 1]![x - 1]) sum += 3;
	const dark = m.flat().filter(Boolean).length / (n * n);
	return sum + Math.floor(Math.abs(dark - 0.5) * 20) * 10;
}

/** `true` = modul gelap. Melempar bila teksnya terlalu panjang. */
export function makeQr(text: string): boolean[][] {
	const data = Buffer.from(text, "utf8");
	let v = 1;
	while (v <= 20 && data.length + (v < 10 ? 2 : 3) > Math.floor(capacity(v) / 8) - EC[v - 1]![0] * EC[v - 1]![1]) v++;
	if (v > 20) throw new Error("too long for a QR code");
	const n = 17 + 4 * v;
	const m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
	const fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
	const set = (x: number, y: number, dark: boolean) => {
		if (x < 0 || y < 0 || x >= n || y >= n) return;
		m[y]![x] = dark;
		fixed[y]![x] = true;
	};
	for (let i = 0; i < n; i++) {
		set(6, i, i % 2 === 0);
		set(i, 6, i % 2 === 0);
	}
	for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const) {
		for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
			const d = Math.max(Math.abs(dx), Math.abs(dy));
			set(cx + dx, cy + dy, d !== 2 && d !== 4);
		}
	}
	const count = v === 1 ? 0 : Math.floor(v / 7) + 2;
	const step = count ? Math.ceil((n - 13) / (count * 2 - 2)) * 2 : 0;
	const spots = Array.from({ length: count }, (_, i) => (i ? n - 7 - (count - 1 - i) * step : 6));
	for (const [i, cy] of spots.entries()) for (const [j, cx] of spots.entries()) {
		if ((i === 0 && j === 0) || (i === 0 && j === count - 1) || (i === count - 1 && j === 0)) continue;
		for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
	}
	if (v >= 7) {
		let r = v;
		for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
		const bits = (v << 12) | r;
		for (let i = 0; i < 18; i++) {
			const [a, b] = [n - 11 + (i % 3), Math.floor(i / 3)];
			set(a, b, ((bits >>> i) & 1) === 1);
			set(b, a, ((bits >>> i) & 1) === 1);
		}
	}
	const format = (mask: number) => {
		const d = (1 << 3) | mask;
		let r = d;
		for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
		const bits = ((d << 10) | r) ^ 0x5412;
		const bit = (i: number) => ((bits >>> i) & 1) === 1;
		for (let i = 0; i <= 5; i++) set(8, i, bit(i));
		set(8, 7, bit(6));
		set(8, 8, bit(7));
		set(7, 8, bit(8));
		for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
		for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
		for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
		set(8, n - 8, true);
	};
	format(0);
	const all = codewords(data, v);
	let i = 0;
	for (let right = n - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let k = 0; k < n; k++) for (let j = 0; j < 2; j++) {
			const x = right - j;
			const y = ((right + 1) & 2) === 0 ? n - 1 - k : k;
			if (fixed[y]![x]) continue;
			if (i < all.length * 8) m[y]![x] = ((all[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
			i++;
		}
	}
	const flip = (mask: number) => {
		for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y]![x] && MASKS[mask]!(x, y)) m[y]![x] = !m[y]![x];
	};
	let best = 0;
	let least = Number.POSITIVE_INFINITY;
	for (let k = 0; k < 8; k++) {
		format(k);
		flip(k);
		const p = penalty(m);
		if (p < least) [least, best] = [p, k];
		flip(k);
	}
	format(best);
	flip(best);
	return m;
}
