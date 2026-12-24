/**
 * Berganti versi tanpa mengganggu chat. `pasang.sh` memasang versi baru di samping yang lama dan memindahkan tautan
 * `aktif`. Layanan dan jembatannya memakai tautan sendiri, `layanan`, yang baru dipindahkan setelah versi baru itu lulus
 * diperiksa. Jadi versi yang rusak tidak menggantikan yang jalan, juga setelah mesin dihidupkan ulang.
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { installRoot, launcher } from "./program.ts";

export interface Pasangan {
	root: string;
	/** Folder versi yang sedang jalan. */
	mine: string;
}

export const LINK = "layanan";
const CHECK_MS = 60_000;

export const versionOf = (folder: string): string => {
	try {
		return String(JSON.parse(readFileSync(join(folder, "package.json"), "utf8")).version ?? "?").slice(0, 60);
	} catch {
		return "?";
	}
};

/** Versi sebelum layanan ada akan mengira `server cek` adalah pesan untuk agent, jadi tidak pernah dijalankan. */
export const hasService = (folder: string): boolean => existsSync(join(folder, "dist", "sambung.js"));

const real = (path: string): string | null => {
	try {
		return realpathSync(path);
	} catch {
		return null;
	}
};

/** Memindahkan satu tautan tanpa saat kosong di antaranya. */
export function point(root: string, link: string, folder: string): void {
	const at = join(root, link);
	const next = `${at}.${process.pid}`;
	rmSync(next, { force: true });
	symlinkSync(folder, next);
	renameSync(next, at);
}

/** Folder versi yang terpasang selain [but], yang terbaru lebih dulu. Namanya `<versi>-<detik>`. */
export function versions(root: string, but: string): string[] {
	return readdirSync(root).filter((f) => /^\d.*-\d+$/.test(f)).map((f) => join(root, f)).filter((f) => real(f) !== but && existsSync(join(f, "bin", "griphub.js")) && statSync(f).isDirectory())
		.sort((a, b) => Number(/-(\d+)$/.exec(basename(b))![1]) - Number(/-(\d+)$/.exec(basename(a))![1]));
}

export class Pembaruan {
	private readonly at: ReturnType<typeof installRoot>;
	private checking = false;
	private judged: string | null = null;
	/** Sudah lulus, menunggu semua chat diam. */
	ready: { folder: string; version: string } | null = null;
	/** Gagal diperiksa, jadi yang lama tetap dipakai. */
	failed: { version: string; why: string } | null = null;
	private readonly log: (what: string, data: Record<string, string>) => void;
	private readonly env: () => NodeJS.ProcessEnv;

	constructor(o: { log: (what: string, data: Record<string, string>) => void; env: () => NodeJS.ProcessEnv }) {
		this.log = o.log;
		this.env = o.env;
		this.at = installRoot();
		// Yang sedang jalan dan sehat adalah yang dinyalakan lagi berikutnya.
		if (this.at && launcher() && real(join(this.at.root, LINK)) !== this.at.mine) point(this.at.root, LINK, this.at.mine);
	}

	/** Melihat apakah `aktif` sudah menunjuk versi lain. [changed] dipanggil setelah hasilnya diketahui. */
	look(changed: () => void): void {
		if (!this.at || this.checking) return;
		const next = real(this.at.active);
		if (!next || next === this.judged) return;
		this.judged = next;
		this.ready = this.failed = null;
		if (next === this.at.mine) return;
		const version = versionOf(next);
		const done = (why: string | null) => {
			this.checking = false;
			if (why === null) this.ready = { folder: next, version };
			else this.failed = { version, why };
			this.log("update", { versi: version, result: why ?? "ok" });
			changed();
		};
		this.checking = true;
		if (!hasService(next)) return done("no service");
		const child = spawn(process.execPath, [...process.execArgv, join(next, "bin", "griphub.js"), "server", "cek"], { cwd: next, stdio: "ignore", detached: true, env: this.env() });
		const late = setTimeout(() => {
			try {
				process.kill(-child.pid!, "SIGKILL");
			} catch {}
		}, CHECK_MS);
		let over = false;
		const end = (why: string | null) => {
			if (over) return;
			over = true;
			clearTimeout(late);
			done(why);
		};
		child.on("error", () => end("spawn"));
		child.on("exit", (code, signal) => end(code === 0 ? null : `exit ${signal ?? code}`));
	}

	/** Dipanggil saat semua chat diam. Benar bila layanan boleh berhenti dan versi barunya akan dinyalakan. */
	take(): boolean {
		if (!this.at || !this.ready) return false;
		// Pengguna bisa memasang versi lain lagi selagi menunggu.
		if (real(this.at.active) !== this.ready.folder) {
			this.judged = null;
			this.ready = null;
			return false;
		}
		point(this.at.root, LINK, this.ready.folder);
		return true;
	}
}
