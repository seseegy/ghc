/**
 * Hitungan pairing, sama di app dan di layanan.
 *
 * App mengirim sidik dari angka acak dan kunci publiknya lebih dulu, layanan membalas dengan angka acaknya sendiri, lalu
 * app membuka miliknya. Karena keduanya sudah terkunci sebelum angka lawannya terlihat, tidak ada pihak di tengah yang
 * bisa mencari angka yang menghasilkan empat kata yang sama; ia hanya punya satu tebakan, satu banding 2 pangkat 44.
 *
 * Semua bagian berupa teks ASCII yang dipisah satu baris baru, supaya hitungannya sama di bahasa mana pun.
 */

import { createHash } from "node:crypto";
import { KATA_PAIRING } from "./kata.ts";

const sha = (parts: string[]) => createHash("sha256").update(parts.join("\n"), "utf8").digest();

/** Sidik kunci server seperti yang ditampilkan `ssh`, tanpa awalan `SHA256:`. */
export const fingerprint = (keyBase64: string): string => createHash("sha256").update(Buffer.from(keyBase64, "base64")).digest("base64").replace(/=+$/, "");

/** [nonce] 64 huruf heksadesimal kecil, [key] kunci publik HP dalam bentuk `ecdsa-sha2-nistp256 AAAA…`. */
export const commitment = (nonce: string, key: string): string => sha(["griphub-ikat-1", nonce, key]).toString("hex");

export interface BahanKata {
	/** `ssh-ed25519 <sidik>`: jenis dan sidik kunci server yang benar-benar dilihat app. */
	host: string;
	/** Kunci publik sekali pakai, `ssh-ed25519 AAAA…`. */
	once: string;
	phone: string;
	noncePhone: string;
	nonceServer: string;
}

/** Empat kata dari 44 bit pertama. */
export function fourWords(b: BahanKata): string[] {
	const h = sha(["griphub-kata-1", b.host, b.once, b.phone, b.noncePhone, b.nonceServer]);
	const bits = h.readBigUInt64BE(0) >> 20n;
	return [33n, 22n, 11n, 0n].map((at) => KATA_PAIRING[Number((bits >> at) & 2047n)]!);
}
