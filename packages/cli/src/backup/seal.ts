/**
 * Cadangan yang dienkripsi: passphrase → scrypt → AES-256-GCM, hanya dari `node:crypto`.
 *
 * Isinya dipotong per 1 MiB dan setiap potong punya tandanya sendiri (susunan STREAM). Jadi tidak ada satu byte pun yang
 * dipakai sebelum terbukti asli, passphrase yang salah ketahuan di potong pertama, dan potong terakhir ditandai, supaya
 * berkas yang terpotong tidak pernah terbaca sebagai berkas yang utuh.
 */

import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { BackupError } from "./error.ts";

const MAGIC = "GRIPHUB-BACKUP-";
const VERSION = 1;
const CHUNK = 1 << 20;
const TAG = 16;
/** Tanda, satu byte versi, tiga byte biaya scrypt, garam, dan awalan nonce. */
const HEADER = MAGIC.length + 1 + 3 + 16 + 7;
/** 128 MB memori per tebakan: mahal untuk penebak, dan masih muat di server 1 GB. */
const COST = { n: 17, r: 8, p: 1 };

export const MIN_PASSPHRASE = 12;

/** Berkas diawali tanda ini berarti terenkripsi; selain itu gzip biasa. */
export const isSealed = (start: Buffer): boolean => start.subarray(0, MAGIC.length).toString("latin1") === MAGIC;

function derive(passphrase: string, salt: Buffer, c: typeof COST): Promise<Buffer> {
	const N = 2 ** c.n;
	return new Promise((done, fail) => scrypt(passphrase.normalize("NFKC"), salt, 32, { N, r: c.r, p: c.p, maxmem: 256 * N * c.r }, (e, key) => (e ? fail(e) : done(key))));
}

function nonce(prefix: Buffer, count: number, last: boolean): Buffer {
	const out = Buffer.alloc(12);
	prefix.copy(out);
	out.writeUInt32BE(count, 7);
	out[11] = last ? 1 : 0;
	return out;
}

/** [cost] hanya untuk tes: turunan yang sungguhan sengaja lambat. */
export async function* seal(source: AsyncIterable<Buffer>, passphrase: string, cost = COST): AsyncGenerator<Buffer> {
	const [salt, prefix] = [randomBytes(16), randomBytes(7)];
	const header = Buffer.concat([Buffer.from(MAGIC, "latin1"), Buffer.from([VERSION, cost.n, cost.r, cost.p]), salt, prefix]);
	const key = await derive(passphrase, salt, cost);
	yield header;
	let count = 0;
	const box = (data: Buffer, last: boolean): Buffer => {
		const c = createCipheriv("aes-256-gcm", key, nonce(prefix, count++, last));
		c.setAAD(header);
		const body = Buffer.concat([c.update(data), c.final()]);
		const size = Buffer.alloc(4);
		size.writeUInt32BE(body.length);
		return Buffer.concat([size, body, c.getAuthTag()]);
	};
	let held: Buffer[] = [];
	let size = 0;
	for await (const b of source) {
		held.push(b);
		size += b.length;
		if (size <= CHUNK) continue;
		let all = Buffer.concat(held);
		// Yang terakhir selalu ditahan: baru setelah sumbernya habis diketahui bahwa itu memang yang terakhir.
		while (all.length > CHUNK) {
			yield box(all.subarray(0, CHUNK), false);
			all = all.subarray(CHUNK);
		}
		held = [Buffer.from(all)];
		size = all.length;
	}
	yield box(Buffer.concat(held), true);
}

/** Melempar `passphrase` bila potong pertama tidak terbuka, `damaged` bila rusak atau terpotong sesudahnya. */
export async function* unseal(source: AsyncIterable<Buffer>, passphrase: string): AsyncGenerator<Buffer> {
	let held: Buffer = Buffer.alloc(0);
	const input = source[Symbol.asyncIterator]();
	/** Mengambil tepat [n] byte, atau null bila sumbernya habis lebih dulu. */
	const take = async (n: number): Promise<Buffer | null> => {
		const parts = [held];
		let have = held.length;
		while (have < n) {
			const r = await input.next();
			if (r.done) return null;
			parts.push(r.value);
			have += r.value.length;
		}
		const all = parts.length > 1 ? Buffer.concat(parts) : held;
		held = all.subarray(n);
		return all.subarray(0, n);
	};
	const header = await take(HEADER);
	if (!header || !isSealed(header)) throw new BackupError("damaged");
	const at = MAGIC.length;
	if (header[at]! > VERSION) throw new BackupError("newer");
	const cost = { n: header[at + 1]!, r: header[at + 2]!, p: header[at + 3]! };
	// Kepala berkas belum terbukti asli: biaya yang mengada-ada tidak boleh menghabiskan memori.
	if (header[at] !== VERSION || cost.n < 1 || cost.n > 20 || cost.r < 1 || cost.r > 16 || cost.p < 1 || cost.p > 4) throw new BackupError("damaged");
	const prefix = header.subarray(HEADER - 7);
	const key = await derive(passphrase, header.subarray(at + 4, at + 20), cost);
	const open = (body: Buffer, tag: Buffer, count: number, last: boolean): Buffer | null => {
		try {
			const d = createDecipheriv("aes-256-gcm", key, nonce(prefix, count, last), { authTagLength: TAG });
			d.setAAD(header);
			d.setAuthTag(tag);
			return Buffer.concat([d.update(body), d.final()]);
		} catch {
			return null;
		}
	};
	for (let count = 0; ; count++) {
		const size = (await take(4))?.readUInt32BE() ?? -1;
		if (size < 0 || size > CHUNK) throw new BackupError("damaged");
		const box = await take(size + TAG);
		if (!box) throw new BackupError("damaged");
		const [body, tag] = [box.subarray(0, size), box.subarray(size)];
		const more = open(body, tag, count, false);
		if (more) {
			yield more;
			continue;
		}
		const last = open(body, tag, count, true);
		if (!last) throw new BackupError(count === 0 ? "passphrase" : "damaged");
		if (await take(1)) throw new BackupError("damaged");
		yield last;
		return;
	}
}
