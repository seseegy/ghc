/**
 * Lampiran dari HP, sepotong demi sepotong. Potongannya langsung ditulis ke disk, jadi ukurannya hanya dibatasi ruang disk
 * server, bukan memori. Berkasnya baru memakai nama sidiknya setelah seluruh isinya cocok.
 */

import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync, writeSync } from "node:fs";
import { join } from "node:path";
import { LIMITS } from "@griphub-code/link/hp";
import { Galat, TEKS } from "./teks.ts";

/** Unggahan yang ditinggalkan di tengah jalan masih bisa dilanjutkan selama ini. */
const KEEP_PART_MS = 6 * 3_600_000;
/** Ruang yang tetap disisakan untuk chat dan catatannya. */
const SPARE = 200 * 1024 * 1024;

export async function hashOf(file: string): Promise<string> {
	const h = createHash("sha256");
	for await (const b of createReadStream(file, { highWaterMark: 1 << 20 })) h.update(b as Buffer);
	return h.digest("hex");
}

interface Potongan {
	size: number;
	/** Potongan pertama yang belum ada. */
	next: number;
	/** Yang datang mendahului [next]. */
	early: Set<number>;
	at: number;
}

export class Unggahan {
	private readonly dir: string;
	private readonly live = new Map<string, Potongan>();
	/** Yang sedang dicocokkan sidiknya; perangkat lain yang mengirim berkas sama ikut menunggu hasilnya. */
	private readonly closing = new Map<string, Promise<void>>();
	private readonly free: () => number;

	constructor(dir: string, free = () => {
		const s = statfsSync(dir);
		return Number(s.bavail) * Number(s.bsize);
	}) {
		this.dir = dir;
		this.free = free;
	}

	private part = (sha: string): string => join(this.dir, `${sha}.part`);

	/** Menyimpan satu potongan. `next`: potongan yang ditunggu; HP yang menyambung lagi melanjutkan dari sana. */
	async put(m: { sha: string; size: number; i: number; n: number; data: string }): Promise<{ have: boolean; next?: number }> {
		const file = join(this.dir, m.sha);
		await this.closing.get(m.sha)?.catch(() => {});
		if (existsSync(file)) {
			this.drop(m.sha);
			utimesSync(file, new Date(), new Date());
			return { have: true };
		}
		const { blobChunk } = LIMITS;
		if (m.i >= m.n || m.n !== Math.max(1, Math.ceil(m.size / blobChunk))) throw new Galat("bad_message", "bad_message");
		const data = Buffer.from(m.data, "base64");
		if (data.length !== Math.min(blobChunk, m.size - m.i * blobChunk)) throw new Galat("bad_message", "image");
		let p = this.live.get(m.sha);
		if (!p || p.size !== m.size) {
			mkdirSync(this.dir, { recursive: true, mode: 0o700 });
			if (m.size + SPARE > this.free()) throw new Galat("disk", (l) => TEKS[l].say.no_room(m.size));
			rmSync(this.part(m.sha), { force: true });
			this.live.set(m.sha, (p = { size: m.size, next: 0, early: new Set(), at: 0 }));
		}
		p.at = Date.now();
		if (m.i >= p.next && !p.early.has(m.i)) {
			const fd = openSync(this.part(m.sha), existsSync(this.part(m.sha)) ? "r+" : "w", 0o600);
			try {
				for (let at = 0; at < data.length; ) at += writeSync(fd, data, at, data.length - at, m.i * blobChunk + at);
			} catch (e) {
				this.drop(m.sha);
				throw e;
			} finally {
				closeSync(fd);
			}
			p.early.add(m.i);
			while (p.early.delete(p.next)) p.next++;
		}
		if (p.next < m.n) return { have: false, next: p.next };
		let done = this.closing.get(m.sha);
		if (!done) {
			done = this.close(m.sha, file).finally(() => this.closing.delete(m.sha));
			this.closing.set(m.sha, done);
		}
		await done;
		return { have: true };
	}

	/** Sidiknya dihitung sambil membaca, supaya berkas besar tidak menahan sambungan HP lain. */
	private async close(sha: string, file: string): Promise<void> {
		const good = (await hashOf(this.part(sha))) === sha;
		if (good) renameSync(this.part(sha), file);
		this.drop(sha);
		if (!good) throw new Galat("bad_message", "image");
	}

	private drop(sha: string): void {
		this.live.delete(sha);
		rmSync(this.part(sha), { force: true });
	}

	/** Membuang yang sudah lama tidak dipakai, dan unggahan yang tidak pernah selesai. */
	prune(days: number, now = Date.now()): void {
		for (const [sha, p] of this.live) if (now - p.at > KEEP_PART_MS) this.drop(sha);
		for (const f of readdirSync(this.dir)) {
			try {
				const file = join(this.dir, f);
				const part = f.endsWith(".part") ? f.slice(0, -5) : null;
				if (part !== null ? !this.live.has(part) : statSync(file).mtimeMs < now - days * 86_400_000) rmSync(file, { force: true });
			} catch {}
		}
	}
}
