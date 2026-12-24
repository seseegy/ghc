/**
 * Kotak masuk satu chat. Pesan dari HP ditulis dan dipaksa ke disk sebelum HP diberi tahu "tersimpan", dan setiap `ref`
 * diingat 30 hari, jadi mengirim ulang setelah putus tidak pernah menggandakan pesan.
 */

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { atomicWrite, isObject } from "@griphub-code/core";
import type { Masuk } from "./antar.ts";

const KEEP_MS = 30 * 24 * 3_600_000;
/** Tulisan pesan yang sudah dibaca dibuang dari sini; isinya sudah ada di berkas chat. */
const STALE = 20;

export type Tahap = "saved" | "read" | "returned";
interface Catatan {
	at: number;
	stage: Tahap;
	e?: string;
	/** Hanya selama belum dibaca. */
	item?: Masuk;
}

export class KotakMasuk {
	readonly file: string;
	private all = new Map<string, Catatan>();
	private stale = 0;

	constructor(dir: string, now = Date.now()) {
		this.file = join(dir, "kotak-masuk.jsonl");
		if (!existsSync(this.file)) return;
		const raw = readFileSync(this.file, "utf8");
		for (const line of raw.split("\n")) {
			let v: any;
			try {
				v = JSON.parse(line);
			} catch {
				// Baris terakhir bisa terpotong saat listrik padam; pesannya belum pernah dinyatakan tersimpan.
				continue;
			}
			if (!isObject(v) || typeof v.ref !== "string" || typeof v.at !== "number") continue;
			const x: any = v;
			if (x.item) this.all.set(x.ref, { at: x.at, stage: "saved", item: x.item });
			else this.settle(x.ref, x.stage, x.e, x.at);
		}
		for (const [ref, c] of this.all) if (c.stage !== "saved" && now - c.at > KEEP_MS) this.all.delete(ref);
		// Baris terpotong di ujung akan menyatu dengan pesan berikutnya, jadi berkasnya dirapikan dulu.
		if (this.stale || (raw && !raw.endsWith("\n"))) this.compact();
	}

	private settle(ref: string, stage: Tahap, e: string | undefined, at: number): void {
		const c = this.all.get(ref);
		if (c?.item) this.stale++;
		this.all.set(ref, { at: c?.at ?? at, stage, ...(e && { e }) });
	}

	private write(record: object, sure: boolean): void {
		const fresh = !existsSync(this.file);
		if (fresh) mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
		const fd = openSync(this.file, "a", 0o600);
		try {
			const b = Buffer.from(`${JSON.stringify(record)}\n`, "utf8");
			for (let at = 0; at < b.length; ) at += writeSync(fd, b, at);
			if (sure) fsyncSync(fd);
		} catch (e) {
			// Baris yang hanya tertulis sebagian tidak boleh menyatu dengan pesan berikutnya.
			try {
				writeSync(fd, "\n");
			} catch {}
			throw e;
		} finally {
			closeSync(fd);
		}
		if (fresh && sure) {
			try {
				const dir = openSync(dirname(this.file), "r");
				try {
					fsyncSync(dir);
				} finally {
					closeSync(dir);
				}
			} catch {}
		}
	}

	get(ref: string): { stage: Tahap; e?: string } | null {
		const c = this.all.get(ref);
		return c ? { stage: c.stage, ...(c.e && { e: c.e }) } : null;
	}

	/** Setelah ini kembali, pesannya selamat dari listrik padam. */
	add(item: Masuk, at = Date.now()): void {
		this.write({ ref: item.ref, at, item }, true);
		this.all.set(item.ref, { at, stage: "saved", item });
	}

	stage(ref: string, stage: "read" | "returned", e?: string): void {
		if (this.all.get(ref)?.stage === stage) return;
		const at = Date.now();
		this.settle(ref, stage, e, at);
		this.write({ ref, at, stage, ...(e && { e }) }, false);
		if (this.stale >= STALE) this.compact();
	}

	/** Tersimpan tetapi belum dibaca agent, urut. */
	unread(): Masuk[] {
		return [...this.all.values()].flatMap((c) => (c.stage === "saved" && c.item ? [c.item] : []));
	}

	refs(): string[] {
		return [...this.all.keys()];
	}

	compact(): void {
		this.stale = 0;
		const lines = [...this.all].map(([ref, c]) => JSON.stringify(c.item ? { ref, at: c.at, item: c.item } : { ref, at: c.at, stage: c.stage, ...(c.e && { e: c.e }) }));
		atomicWrite(this.file, lines.length ? `${lines.join("\n")}\n` : "");
	}
}
