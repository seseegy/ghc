/**
 * Berkas keadaan milik ghc: ditulis utuh atau tidak sama sekali, tidak pernah dianggap kosong bila rusak, dan aman
 * dipakai beberapa terminal sekaligus.
 *
 * Tulis atomik, salinan cadangan, dan karantina diadaptasi dari `agent/src/state.ts` di repo griphub (MIT, lihat
 * LICENSES/griphub-MIT.txt). Yang ditambahkan di sini:
 *   - kunci antarproses: tulis atomik mencegah berkas rusak, tetapi tidak mencegah dua terminal saling menimpa;
 *   - berkas dari versi ghc yang lebih baru dibiarkan utuh, bukan dikarantina;
 *   - symlink (dotfiles) ditulis di sasarannya, bukan diganti menjadi berkas biasa.
 */

import { randomBytes } from "node:crypto";
import {
	closeSync,
	copyFileSync,
	existsSync,
	fsyncSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

// --- letak ----------------------------------------------------------------------------------------------------------

/** Folder data ghc: `~/.griphub-code`. `~/.griphub` milik agent server dan tidak pernah disentuh. */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
	return env.GRIPHUB_CODE_HOME ? resolve(env.GRIPHUB_CODE_HOME) : join(homedir(), ".griphub-code");
}

export function dataPaths(dir = dataDir()) {
	return {
		dir,
		settings: join(dir, "settings.json"),
		permissions: join(dir, "permissions.json"),
		credentials: join(dir, "credentials.json"),
		customCredentials: join(dir, "credentials-custom.json"),
		agent: join(dir, "agent"),
		cache: join(dir, "cache"),
		account: join(dir, "cache", "account.json"),
		models: join(dir, "cache", "models.json"),
		activity: join(dir, "cache", "aktivitas.json"),
		checkpoints: join(dir, "checkpoints"),
		memory: join(dir, "memory"),
		logs: join(dir, "logs"),
	};
}

const ensureDir = (dir: string) => mkdirSync(dir, { recursive: true, mode: 0o700 });

/** Berkas sebenarnya di balik symlink, supaya `rename` tidak mengganti symlink-nya. */
function realTarget(file: string): string {
	try {
		return realpathSync(file);
	} catch {
		return file;
	}
}

const tempName = (file: string) => `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;

// --- tulis atomik ---------------------------------------------------------------------------------------------------

export function atomicWrite(path: string, data: string | Buffer, mode = 0o600): void {
	ensureDir(dirname(path));
	const file = realTarget(path);
	const tmp = tempName(file);
	let fd = -1;
	try {
		fd = openSync(tmp, "wx", mode);
		const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
		for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at);
		fsyncSync(fd);
		closeSync(fd);
		fd = -1;
		renameSync(tmp, file);
	} catch (e) {
		if (fd >= 0) closeSync(fd);
		rmSync(tmp, { force: true });
		throw e;
	}
	// Rename-nya sendiri juga dipastikan sampai ke disk; sebagian sistem berkas tidak mengizinkan membuka folder.
	try {
		const dir = openSync(dirname(file), "r");
		try {
			fsyncSync(dir);
		} finally {
			closeSync(dir);
		}
	} catch {}
}

// --- kunci antarproses ----------------------------------------------------------------------------------------------

export interface LockOptions {
	/** Berapa lama menunggu sebelum menyerah. */
	timeoutMs?: number;
	/** Umur kunci milik mesin lain (folder home bersama, container) sebelum dianggap ditinggalkan. */
	foreignStaleMs?: number;
}

export class LockTimeout extends Error {
	readonly file: string;
	constructor(file: string) {
		super(`lock timeout: ${file}`);
		this.name = "LockTimeout";
		this.file = file;
	}
}

interface LockOwner {
	pid: number;
	host: string;
	nonce: string;
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const errorCode = (e: unknown) => (e as NodeJS.ErrnoException)?.code;

function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return errorCode(e) === "EPERM";
	}
}

function readOwner(lock: string): { owner: LockOwner | null; ageMs: number } | null {
	try {
		const ageMs = Date.now() - statSync(lock).mtimeMs;
		let owner: LockOwner | null = null;
		try {
			const v = JSON.parse(readFileSync(lock, "utf8"));
			if (typeof v?.pid === "number" && typeof v.host === "string" && typeof v.nonce === "string") owner = v;
		} catch {
			// Belum selesai ditulis, atau terpotong: dinilai dari umurnya.
		}
		return { owner, ageMs };
	} catch {
		return null;
	}
}

function abandoned(lock: string, foreignStaleMs: number): boolean {
	const seen = readOwner(lock);
	if (!seen) return false;
	if (!seen.owner) return seen.ageMs > 5_000;
	if (seen.owner.host === hostname()) return !pidAlive(seen.owner.pid);
	return seen.ageMs > foreignStaleMs;
}

function createExclusive(file: string, owner: LockOwner): boolean {
	let fd: number;
	try {
		fd = openSync(file, "wx", 0o600);
	} catch (e) {
		if (errorCode(e) === "EEXIST") return false;
		throw e;
	}
	try {
		writeSync(fd, JSON.stringify(owner));
	} finally {
		closeSync(fd);
	}
	return true;
}

/**
 * Menyingkirkan kunci yang ditinggalkan prosesnya. Dijaga kunci kedua dan diperiksa ulang di dalamnya: tanpa itu dua
 * proses bisa sama-sama melihat kunci lama, dan yang terlambat menghapus kunci baru milik yang lebih dulu.
 */
function breakAbandoned(lock: string, me: LockOwner, foreignStaleMs: number): void {
	const breaker = `${lock}.break`;
	if (!createExclusive(breaker, me)) {
		if (abandoned(breaker, foreignStaleMs)) rmSync(breaker, { force: true });
		return;
	}
	try {
		if (abandoned(lock, foreignStaleMs)) rmSync(lock, { force: true });
	} finally {
		rmSync(breaker, { force: true });
	}
}

/** Menjalankan [run] selagi memegang `<file>.lock`. Bagian terkunci harus pendek: jangan menunggu jaringan di dalamnya. */
export async function withLock<T>(file: string, run: () => T | Promise<T>, opts: LockOptions = {}): Promise<T> {
	const { timeoutMs = 10_000, foreignStaleMs = 60_000 } = opts;
	ensureDir(dirname(file));
	const lock = `${realTarget(file)}.lock`;
	const me: LockOwner = { pid: process.pid, host: hostname(), nonce: randomBytes(8).toString("hex") };
	const deadline = Date.now() + timeoutMs;
	while (!createExclusive(lock, me)) {
		if (abandoned(lock, foreignStaleMs)) breakAbandoned(lock, me, foreignStaleMs);
		if (Date.now() > deadline) throw new LockTimeout(file);
		await sleep(5 + Math.random() * 20);
	}
	try {
		return await run();
	} finally {
		// Hanya kunci milik sendiri yang dilepas.
		if (readOwner(lock)?.owner?.nonce === me.nonce) {
			try {
				unlinkSync(lock);
			} catch {}
		}
	}
}

// --- berkas JSON berversi -------------------------------------------------------------------------------------------

export interface StoreProblem {
	file: string;
	/** `recovered`: salinan cadangan dipakai. `quarantined`: mulai kosong. `newer`: ditulis ghc yang lebih baru, dibiarkan. */
	kind: "recovered" | "quarantined" | "newer";
	/** Ke mana berkas yang rusak dipindah. */
	moved?: string;
}

/** Berkas ditulis ghc yang lebih baru: boleh dibaca sebagai "tidak ada", tidak boleh ditimpa. */
export class NewerStore extends Error {
	readonly file: string;
	constructor(file: string) {
		super(`written by a newer version: ${file}`);
		this.name = "NewerStore";
		this.file = file;
	}
}

export interface StoreSpec<T> {
	file: string;
	version: number;
	/** Isi saat berkas belum ada. */
	empty: () => T;
	/** Benar bila bentuknya dikenal. */
	valid: (v: unknown) => boolean;
	onProblem?: (p: StoreProblem) => void;
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const KEEP_CORRUPT = 3;
export const backupOf = (file: string) => `${file}.bak`;

type Read<T> = { kind: "ok"; value: T } | { kind: "missing" | "newer" | "bad" };

function readVersioned<T>(file: string, spec: StoreSpec<T>): Read<T> {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (e) {
		// Tidak boleh dibaca bukan berarti kosong: galatnya diteruskan, bukan ditimpa.
		if (errorCode(e) === "ENOENT") return { kind: "missing" };
		throw e;
	}
	try {
		const v = JSON.parse(text);
		if (!isObject(v) || typeof v.version !== "number") return { kind: "bad" };
		if (v.version > spec.version) return { kind: "newer" };
		return spec.valid(v.data) ? { kind: "ok", value: v.data as T } : { kind: "bad" };
	} catch {
		return { kind: "bad" };
	}
}

function quarantine(file: string): string | undefined {
	const moved = `${file}.corrupt-${Date.now()}`;
	try {
		renameSync(file, moved);
	} catch {
		return undefined;
	}
	try {
		const prefix = `${basename(file)}.corrupt-`;
		const old = readdirSync(dirname(file)).filter((f) => f.startsWith(prefix)).sort();
		for (const f of old.slice(0, Math.max(0, old.length - KEEP_CORRUPT))) rmSync(join(dirname(file), f), { force: true });
	} catch {}
	return moved;
}

function load<T>(spec: StoreSpec<T>, repair: boolean): { value: T; newer: boolean } {
	const now = readVersioned(spec.file, spec);
	if (now.kind === "ok") return { value: now.value, newer: false };
	if (now.kind === "missing") return { value: spec.empty(), newer: false };
	if (now.kind === "newer") {
		spec.onProblem?.({ file: spec.file, kind: "newer" });
		return { value: spec.empty(), newer: true };
	}
	const back = existsSync(backupOf(spec.file)) ? readVersioned(backupOf(spec.file), spec) : null;
	const moved = repair ? quarantine(spec.file) : undefined;
	if (back?.kind === "ok") {
		if (repair) copyFileSync(backupOf(spec.file), spec.file);
		spec.onProblem?.({ file: spec.file, kind: "recovered", ...(moved && { moved }) });
		return { value: back.value, newer: false };
	}
	spec.onProblem?.({ file: spec.file, kind: "quarantined", ...(moved && { moved }) });
	return { value: spec.empty(), newer: false };
}

/** Isi berkas sekarang. Berkas rusak tidak disentuh di sini; perbaikannya terjadi di [updateStore], di bawah kunci. */
export const readStore = <T>(spec: StoreSpec<T>): T => load(spec, false).value;

/**
 * Baca, ubah, tulis di bawah kunci. [change] menerima isi terbaru di disk, bukan salinan lama milik proses ini, dan
 * mengembalikan isi baru.
 */
export function updateStore<T>(spec: StoreSpec<T>, change: (now: T) => T, opts?: LockOptions): Promise<T> {
	return withLock(
		spec.file,
		() => {
			const { value, newer } = load(spec, true);
			if (newer) throw new NewerStore(spec.file);
			const next = change(value);
			if (existsSync(spec.file)) {
				const tmp = tempName(backupOf(spec.file));
				copyFileSync(spec.file, tmp);
				renameSync(tmp, backupOf(spec.file));
			}
			atomicWrite(spec.file, `${JSON.stringify({ version: spec.version, data: next }, null, 2)}\n`);
			return next;
		},
		opts,
	);
}
