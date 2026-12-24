/** Tautan `griphub-code://sambung?…`, isi kode QR dari `griphub hp`. Memuat kunci sekali pakai, jadi berlaku 10 menit. */

export interface Tautan {
	/** Nama atau alamat yang bisa dicapai HP. */
	address: string;
	port: number;
	user: string;
	/** Jenis kunci server dan sidiknya, `ssh-ed25519` dan base64 tanpa `=`. App menolak server yang sidiknya lain. */
	hostType: string;
	hostPrint: string;
	name: string;
	/** Detik Unix. */
	until: number;
	/** Benih 32 byte kunci Ed25519 sekali pakai. */
	seed: Buffer;
}

export const LINK_SCHEME = "griphub-code://sambung?";
const VERSION = "1";
const TYPES = /^(?:ssh-ed25519|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521|ssh-rsa)$/;
const PRINT = /^[A-Za-z0-9+/]{43}$/;

/** Nama host, IPv4, atau IPv6 tanpa kurung. */
export const isAddress = (s: string): boolean => s.length <= 253 && (/^(?=.*[A-Za-z0-9])[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(s) || /^(?=.*:.*:)[0-9A-Fa-f:.]{2,45}$/.test(s));
const isUser = (s: string) => /^[^\s\0-\x1f\x7f@:/-][^\s\0-\x1f\x7f@:/]{0,63}$/.test(s);

const url64 = (s: string) => s.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const from64 = (s: string) => s.replaceAll("-", "+").replaceAll("_", "/");

export function makeLink(t: Tautan): string {
	const q = [
		["v", VERSION], ["a", t.address], ["p", String(t.port)], ["u", t.user], ["h", t.hostType], ["f", url64(t.hostPrint)], ["t", String(t.until)], ["k", url64(t.seed.toString("base64"))], ["n", t.name],
	];
	const link = LINK_SCHEME + q.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&");
	if (!readLink(link)) throw new Error("bad link");
	return link;
}

/** Null: bukan tautan pairing, terpotong, atau dari versi yang belum dikenal. Batas waktunya diperiksa pemanggil. */
export function readLink(text: string): Tautan | null {
	// Terminal dan papan klip sering menyisipkan baris baru di tengah tautan panjang.
	const s = text.replace(/\s+/g, "");
	if (!s.startsWith(LINK_SCHEME) || s.length > 2_000) return null;
	const q = new URLSearchParams(s.slice(LINK_SCHEME.length));
	const one = (k: string) => (q.getAll(k).length === 1 ? q.get(k)! : "");
	const port = /^\d{1,5}$/.test(one("p")) ? Number(one("p")) : 0;
	const until = /^\d{9,11}$/.test(one("t")) ? Number(one("t")) : 0;
	const seed = Buffer.from(from64(one("k")), "base64");
	const t = { address: one("a"), port, user: one("u"), hostType: one("h"), hostPrint: from64(one("f")), name: one("n").slice(0, 100), until, seed };
	const ok = one("v") === VERSION && isAddress(t.address) && port >= 1 && port <= 65_535 && isUser(t.user) && TYPES.test(t.hostType) && PRINT.test(t.hostPrint) && until > 0 && seed.length === 32 && /^[\w-]{43}$/.test(one("k"));
	return ok ? t : null;
}
