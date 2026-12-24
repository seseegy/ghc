/** QR untuk alamat portal. Isinya tetap, jadi matriksnya disimpan jadi; tes memastikan ia masih terbaca sebagai alamat itu. */

import type { Style } from "./style.ts";

export const QR_URL = "https://griphubrouter.web.id";
const SIZE = 29;
/** Satu baris per angka heksadesimal; bit 1 = modul gelap. */
const ROWS = "1fd8007f 104c1b41 174abf5d 175f765d 1750d55d 105ee341 1fd5557f 164e00 117efaf9 2b9047f 563e1a1 122cb9eb 6c98fa2 e04dcff 9e5144d 190f4973 17f0fa82 172b0c7b 648e9f5 38abda3 1c678bf9 1ad511 1fd11f5d 104a4b13 175ff7fb 17440ca2 1744270f 1046b1db 1fd0017a".split(" ");

export function qrMatrix(): boolean[][] {
	return ROWS.map((r) => [...BigInt(`0x${r}`).toString(2).padStart(SIZE, "0")].map((c) => c === "1"));
}

/** Dua baris modul per baris terminal, dengan tepi terang 2 modul. Bawaannya alamat portal. Tanpa Unicode tidak ada QR yang bisa dipercaya. */
export function qrLines(s: Pick<Style, "unicode" | "depth">, m = qrMatrix()): string[] | null {
	if (!s.unicode) return null;
	const edge = 2;
	const n = m.length + edge * 2;
	const dark = (y: number, x: number) => m[y - edge]?.[x - edge] === true;
	const out: string[] = [];
	for (let y = 0; y < n; y += 2) {
		let row = "";
		for (let x = 0; x < n; x++) {
			const [a, b] = [dark(y, x), y + 1 < n && dark(y + 1, x)];
			// Dengan warna: hitam di atas putih. Tanpa warna: modul terang yang digambar, dengan anggapan latar gelap.
			row += s.depth ? (a ? (b ? "█" : "▀") : b ? "▄" : " ") : a ? (b ? " " : "▄") : b ? "▀" : "█";
		}
		out.push(s.depth ? `\x1b[30;107m${row}\x1b[0m` : row);
	}
	return out;
}
