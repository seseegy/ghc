/**
 * Membaca berkas chat tanpa memuat mesin, untuk chat yang hanya dilihat atau sedang dibuka di terminal. Berkasnya hanya
 * pernah ditambah di belakang, jadi pembacaan berikutnya cukup melanjutkan dari letak terakhir.
 */

import { closeSync, fstatSync, openSync, readSync } from "node:fs";

const CHUNK = 1 << 20;

export class BerkasChat {
	readonly path: string;
	header: any = null;
	private all = new Map<string, any>();
	private leaf: string | null = null;
	private at = 0;
	private rest: Buffer = Buffer.alloc(0);
	private inode = 0;

	constructor(path: string) {
		this.path = path;
	}

	/** Membaca yang baru. `reset`: berkasnya ditulis ulang, jadi yang lama tidak berlaku. */
	read(): { added: any[]; reset: boolean } {
		const added: any[] = [];
		let reset = false;
		const fd = openSync(this.path, "r");
		try {
			const st = fstatSync(fd);
			if (st.size < this.at || (this.inode && st.ino !== this.inode)) {
				reset = true;
				this.all.clear();
				this.leaf = null;
				this.at = 0;
				this.rest = Buffer.alloc(0);
				this.header = null;
			}
			this.inode = st.ino;
			const parts: Buffer[] = [this.rest];
			while (this.at < st.size) {
				const b = Buffer.alloc(Math.min(CHUNK, st.size - this.at));
				const n = readSync(fd, b, 0, b.length, this.at);
				if (!n) break;
				this.at += n;
				parts.push(b.subarray(0, n));
			}
			const data = parts.length > 1 ? Buffer.concat(parts) : this.rest;
			let start = 0;
			for (let nl = data.indexOf(10); nl >= 0; nl = data.indexOf(10, start)) {
				const e = parse(data.toString("utf8", start, nl));
				start = nl + 1;
				if (!e) continue;
				if (e.type === "session") {
					this.header = e;
					continue;
				}
				if (typeof e.id !== "string") continue;
				this.all.set(e.id, e);
				this.leaf = e.id;
				added.push(e);
			}
			// Baris yang belum selesai ditulis dilanjutkan lain kali.
			this.rest = Buffer.from(data.subarray(start));
		} finally {
			closeSync(fd);
		}
		return { added, reset };
	}

	get size(): number {
		return this.at;
	}

	/** Cabang aktif, dari akar sampai entri terakhir di berkas; sama seperti pi. */
	branch(): any[] {
		const out: any[] = [];
		const seen = new Set<string>();
		for (let id = this.leaf; id !== null && !seen.has(id); ) {
			seen.add(id);
			const e = this.all.get(id);
			if (!e) break;
			out.push(e);
			id = e.parentId ?? null;
		}
		return out.reverse();
	}

	name(): string | null {
		let name: string | null = null;
		for (const e of this.all.values()) if (e.type === "session_info") name = typeof e.name === "string" && e.name.trim() ? e.name.trim() : null;
		return name;
	}
}

function parse(line: string): any {
	if (!line.trim()) return null;
	try {
		const e = JSON.parse(line);
		// Isi gambar tidak pernah dikirim ke HP dari sini; cukup ukurannya.
		if (e?.type === "message" && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c?.type === "image" && typeof c.data === "string") Object.assign(c, { size: Math.floor((c.data.length * 3) / 4), data: "" });
		return e && typeof e === "object" ? e : null;
	} catch {
		return null;
	}
}
