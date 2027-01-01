/**
 * Berkas cadangan: tar di dalam gzip, jadi yang tidak dienkripsi bisa dibuka dengan `tar -xzf` tanpa griphub. Isi
 * pertamanya selalu `manifest.json`: versi format, versi griphub, tanggal, dan daftar isi beserta sha256.
 *
 * Pembacanya hanya mengenal berkas biasa, menolak nama di luar yang terdaftar, dan memeriksa setiap isi terhadap
 * manifest. Tidak ada yang diserahkan ke pemanggil sebelum sidiknya cocok.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { createGunzip, createGzip } from "node:zlib";
import { isObject } from "@griphub-code/core";
import { BackupError } from "./error.ts";
import { isSealed, seal, unseal } from "./seal.ts";

/**
 * 2: ada percakapan subagent. 3: ada subagent buatan sendiri. Yang ditulis selalu nomor terkecil yang cukup, supaya
 * griphub lama bisa membacanya.
 */
export const FORMAT = 3;
const KIND = "griphub-backup";
const MANIFEST = "manifest.json";
const MAX_MANIFEST = 64 * 1024 * 1024;
/** Satu berkas dipegang utuh di memori saat diperiksa. */
export const MAX_FILE = 1024 ** 3;

export interface FileRow {
	path: string;
	size: number;
	sha256: string;
	/** Detik, supaya urutan chat tetap sama setelah dipulihkan. */
	mtime: number;
}

export interface ProjectRow {
	folder: string;
	/** `git:github.com/pemilik/repo`: mengenali proyek yang sama di mesin lain. */
	key: string;
}

export interface Manifest {
	kind: typeof KIND;
	format: number;
	griphub: string;
	at: string;
	/** Folder home mesin asal, untuk memetakan folder proyek. */
	home: string;
	keys: boolean;
	checkpoints: boolean;
	/** Rahasia yang diganti penanda. */
	masked: number;
	projects: ProjectRow[];
	files: FileRow[];
}

export const sha256 = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

// --- tar ------------------------------------------------------------------------------------------------------------

const BLOCK = 512;
const pad = (n: number) => (BLOCK - (n % BLOCK)) % BLOCK;

function head(name: string, size: number, mtime: number, type: "0" | "x"): Buffer {
	const b = Buffer.alloc(BLOCK);
	b.write(name, 0, 100, "utf8");
	b.write("0000600\0", 100, "latin1");
	b.write("0000000\0", 108, "latin1");
	b.write("0000000\0", 116, "latin1");
	b.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1");
	b.write(`${Math.max(0, Math.floor(mtime)).toString(8).padStart(11, "0")}\0`, 136, "latin1");
	b.write("        ", 148, "latin1");
	b.write(type, 156, "latin1");
	b.write("ustar\x0000", 257, "latin1");
	b.write(`${b.reduce((n, x) => n + x, 0).toString(8).padStart(6, "0")}\0 `, 148, "latin1");
	return b;
}

/** `<panjang> path=<nama>\n`, dengan panjang yang menghitung dirinya sendiri. */
function paxPath(name: string): Buffer {
	const rest = Buffer.byteLength(` path=${name}\n`);
	let n = rest + 1;
	while (rest + String(n).length !== n) n = rest + String(n).length;
	return Buffer.from(`${n} path=${name}\n`, "utf8");
}

export function* tarEntry(name: string, data: Buffer, mtime: number): Generator<Buffer> {
	if (Buffer.byteLength(name) > 100) {
		const p = paxPath(name);
		yield head("PaxHeader", p.length, mtime, "x");
		yield p;
		yield Buffer.alloc(pad(p.length));
	}
	yield head(Buffer.byteLength(name) > 100 ? "nama-panjang" : name, data.length, mtime, "0");
	yield data;
	yield Buffer.alloc(pad(data.length));
}

const text = (b: Buffer, at: number, n: number) => {
	const s = b.subarray(at, at + n);
	const end = s.indexOf(0);
	return s.subarray(0, end < 0 ? n : end).toString("utf8");
};

export async function* readTar(source: AsyncIterable<Buffer>): AsyncGenerator<{ name: string; data: Buffer; mtime: number }> {
	const input = source[Symbol.asyncIterator]();
	let held: Buffer[] = [];
	let have = 0;
	const take = async (n: number): Promise<Buffer> => {
		while (have < n) {
			const r = await input.next();
			if (r.done) throw new BackupError("damaged", "short");
			held.push(r.value);
			have += r.value.length;
		}
		const all = held.length === 1 ? held[0]! : Buffer.concat(held);
		held = [all.subarray(n)];
		have = all.length - n;
		return all.subarray(0, n);
	};
	let long: string | null = null;
	for (;;) {
		const h = await take(BLOCK);
		if (h.every((x) => x === 0)) {
			// Dua blok kosong menutup tar. Tanpa keduanya, berkasnya terpotong tepat di batas isi.
			if (!(await take(BLOCK)).every((x) => x === 0)) throw new BackupError("damaged", "end");
			// Membaca sampai habis: di sinilah gzip dan enkripsi memastikan ujungnya sendiri.
			while (!(await input.next()).done);
			return;
		}
		const sum = Number.parseInt(text(h, 148, 8).trim(), 8);
		const real = h.reduce((n, x, i) => n + (i >= 148 && i < 156 ? 32 : x), 0);
		const size = Number.parseInt(text(h, 124, 12).trim(), 8);
		if (sum !== real || !Number.isInteger(size) || size < 0) throw new BackupError("damaged", "header");
		if (size > MAX_FILE) throw new BackupError("too_large");
		const type = text(h, 156, 1);
		const data = Buffer.from(await take(size));
		await take(pad(size));
		if (type === "x") {
			long = /^\d+ path=([^\n]*)\n$/.exec(data.toString("utf8"))?.[1] ?? null;
			if (long === null) throw new BackupError("damaged", "name");
			continue;
		}
		if (type !== "0") throw new BackupError("damaged", `type ${type}`);
		// Nama yang dibelah dua, seperti yang ditulis `tar` lain saat berkasnya dibungkus ulang.
		const front = text(h, 257, 6) === "ustar" && !text(h, 257, 8).startsWith("ustar ") ? text(h, 345, 155) : "";
		yield { name: long ?? (front ? `${front}/${text(h, 0, 100)}` : text(h, 0, 100)), data, mtime: Number.parseInt(text(h, 136, 12).trim(), 8) || 0 };
		long = null;
	}
}

// --- menulis --------------------------------------------------------------------------------------------------------

/** [read] dipanggil sekali per baris manifest, urut, dan isinya harus persis yang sudah dihitung sidiknya. */
export async function writeArchive(file: string, m: Manifest, read: (row: FileRow) => Buffer, passphrase?: string): Promise<number> {
	async function* tar() {
		const at = Date.parse(m.at) / 1000;
		yield* tarEntry(MANIFEST, Buffer.from(`${JSON.stringify(m, null, 1)}\n`, "utf8"), at);
		for (const row of m.files) {
			const data = read(row);
			if (data.length !== row.size || sha256(data) !== row.sha256) throw new BackupError("changing", row.path);
			yield* tarEntry(row.path, data, row.mtime);
		}
		yield Buffer.alloc(BLOCK * 2);
	}
	const zip = createGzip();
	const packed = Readable.from(tar(), { objectMode: true }).on("error", (e) => zip.destroy(e)).pipe(zip) as AsyncIterable<Buffer>;
	const out = await open(file, "wx", 0o600);
	let size = 0;
	try {
		for await (const b of passphrase === undefined ? packed : seal(packed, passphrase)) {
			await out.writeFile(b);
			size += b.length;
		}
		await out.sync();
	} finally {
		await out.close();
	}
	return size;
}

// --- membaca --------------------------------------------------------------------------------------------------------

export async function sealed(file: string): Promise<boolean> {
	const f = await open(file, "r");
	try {
		const b = Buffer.alloc(32);
		const { bytesRead } = await f.read(b, 0, 32, 0);
		return isSealed(b.subarray(0, bytesRead));
	} finally {
		await f.close();
	}
}

function parseManifest(data: Buffer): Manifest {
	let v: any;
	try {
		v = JSON.parse(data.toString("utf8"));
	} catch {
		throw new BackupError("damaged", MANIFEST);
	}
	if (!isObject(v) || v.kind !== KIND || typeof v.format !== "number") throw new BackupError("damaged", MANIFEST);
	// Diperiksa sebelum yang lain: format baru boleh berbentuk apa pun, dan tidak dibaca setengah.
	if (v.format > FORMAT) throw new BackupError("newer", String(v.griphub ?? ""));
	const m = v as unknown as Manifest;
	const row = (f: any) => isObject(f) && typeof f.path === "string" && Number.isInteger(f.size) && /^[0-9a-f]{64}$/.test(String(f.sha256)) && typeof f.mtime === "number";
	const project = (p: any) => isObject(p) && typeof p.folder === "string" && typeof p.key === "string";
	if (typeof m.home !== "string" || typeof m.at !== "string" || Number.isNaN(Date.parse(m.at)) || typeof m.griphub !== "string" || !Array.isArray(m.files) || !m.files.every(row) || !Array.isArray(m.projects) || !m.projects.every(project)) throw new BackupError("damaged", MANIFEST);
	return m;
}

/**
 * Membaca seluruh berkas dari awal. [each] menerima isi yang sidiknya sudah cocok, urut menurut manifest. Kembali hanya
 * bila semua yang dijanjikan manifest memang ada dan tidak ada tambahan.
 */
export async function readArchive(file: string, passphrase: string | undefined, each: (row: FileRow, data: Buffer) => void | Promise<void> = () => {}): Promise<Manifest> {
	const raw = createReadStream(file, { highWaterMark: 1 << 18 }) as AsyncIterable<Buffer>;
	const locked = await sealed(file);
	if (locked && passphrase === undefined) throw new BackupError("needs_passphrase");
	const unzip = createGunzip();
	const plain = Readable.from(locked ? unseal(raw, passphrase!) : raw, { objectMode: true });
	plain.on("error", (e) => unzip.destroy(e)).pipe(unzip);
	let m: Manifest | null = null;
	let n = 0;
	try {
		for await (const e of readTar(unzip as AsyncIterable<Buffer>)) {
			if (!m) {
				if (e.name !== MANIFEST || e.data.length > MAX_MANIFEST) throw new BackupError("damaged", MANIFEST);
				m = parseManifest(e.data);
				continue;
			}
			const row = m.files[n++];
			if (!row || row.path !== e.name || row.size !== e.data.length || row.sha256 !== sha256(e.data)) throw new BackupError("damaged", e.name);
			await each(row, e.data);
		}
	} catch (e) {
		// Galat zlib berarti berkasnya bukan cadangan, rusak, atau terpotong.
		if (typeof (e as NodeJS.ErrnoException).code === "string" && /^(?:Z_|ERR_STREAM_PREMATURE)/.test((e as NodeJS.ErrnoException).code!)) throw new BackupError("damaged", (e as Error).message);
		throw e;
	} finally {
		plain.destroy();
		unzip.destroy();
	}
	if (!m || n !== m.files.length) throw new BackupError("damaged", "missing files");
	return m;
}
