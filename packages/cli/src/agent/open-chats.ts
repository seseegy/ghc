/**
 * Chat mana yang sedang dibuka, per proses. Riwayat chat ditambah baris demi baris, jadi menghapus berkasnya selagi
 * terminal lain memakainya meninggalkan potongan tanpa awal. Penanda ini yang mencegahnya.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname, uptime } from "node:os";
import { join } from "node:path";
import { isObject } from "@griphub-code/core";

/** Mesin lain (folder home bersama, container) tidak bisa ditanya; penandanya dipercaya selama ini. */
const FOREIGN_MS = 24 * 3_600_000;

export class OpenChats {
	private readonly dir: string;
	private readonly mine: string;
	private readonly by: "server" | undefined;
	/** [by]: chatnya sedang dikerjakan layanan, bukan terminal. */
	constructor(cacheDir: string, by?: "server") {
		this.by = by;
		this.dir = join(cacheDir, "open");
		this.mine = join(this.dir, `${hostname().replace(/[^\w.-]/g, "_")}.${process.pid}.json`);
	}

	/** Chat yang dibuka proses ini; undefined bila tidak ada. */
	set(chat: string | undefined): void {
		if (!chat) return rmSync(this.mine, { force: true });
		mkdirSync(this.dir, { recursive: true, mode: 0o700 });
		writeFileSync(this.mine, JSON.stringify({ pid: process.pid, host: hostname(), chat, ...(this.by && { by: this.by }) }), { mode: 0o600 });
	}

	/** Dibuka proses lain yang masih hidup. */
	elsewhere(chat: string): boolean {
		return this.holder(chat) !== null;
	}

	/** Siapa yang sedang membuka chat ini di proses lain. */
	holder(chat: string): "server" | "terminal" | null {
		return this.all().get(chat) ?? null;
	}

	/** Semua chat yang dibuka proses lain. Penanda yang ditinggalkan dibersihkan sekalian. */
	all(): Map<string, "server" | "terminal"> {
		const out = new Map<string, "server" | "terminal">();
		let names: string[];
		try {
			names = readdirSync(this.dir);
		} catch {
			return out;
		}
		for (const n of names) {
			const file = join(this.dir, n);
			if (file === this.mine) continue;
			try {
				const at = statSync(file).mtimeMs;
				const v: unknown = JSON.parse(readFileSync(file, "utf8"));
				if (!isObject(v) || typeof v.pid !== "number") continue;
				const here = v.host === hostname();
				// Setelah mesin dinyalakan ulang, nomor proses lama bisa milik program lain.
				const live = here ? at > Date.now() - uptime() * 1000 - 5_000 && alive(v.pid) : Date.now() - at < FOREIGN_MS;
				if (!live) rmSync(file, { force: true });
				else if (typeof v.chat === "string" && out.get(v.chat) !== "terminal") out.set(v.chat, v.by === "server" ? "server" : "terminal");
			} catch {
				// Baru saja ditutup, atau belum selesai ditulis.
			}
		}
		return out;
	}
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "EPERM";
	}
}
