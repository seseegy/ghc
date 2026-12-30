/**
 * Titik simpan: isi proyek sebelum dan sesudah setiap giliran, di repo git bayangan milik ghc di luar proyek. Berfungsi
 * untuk folder tanpa git, dan tidak pernah menyentuh `.git` milik pengguna.
 *
 * Gagasannya dari `agent/src/checkpoints.ts` di repo griphub (MIT). Yang berbeda di sini:
 *   - undo hanya menyentuh berkas yang berubah di giliran itu, jadi pekerjaan pengguna sesudahnya tidak hilang diam-diam;
 *   - isi dikembalikan byte demi byte: tanpa konversi akhir baris, filter, atau LFS, dan izin seperti 0600 ikut kembali;
 *   - berkas yang diabaikan git ikut disimpan selama kecil; folder build dan paket dilewati dan disebutkan;
 *   - repo di dalam proyek (submodule atau klon) disimpan isinya, bukan hanya penunjuk commit;
 *   - berkas yang diubah lewat tool ubah dan tulis selalu disimpan, di folder mana pun.
 */

import { createHash, randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { git, HEAVY, splitZ } from "./files.ts";
import { realTarget } from "./policy/paths.ts";
import { atomicWrite } from "./storage.ts";

/** Keadaan satu berkas: isinya di repo bayangan, atau null bila berkasnya tidak ada. */
export type FileState = { blob: string; mode: number; link?: true } | null;

/** Satu titik: isi folder (per repo di dalamnya) dan berkas yang disimpan satu per satu. */
export interface Point {
	/** Folder relatif ("" untuk proyek) → tree git. Kosong bila folder terlalu besar untuk disimpan utuh. */
	trees: Record<string, string>;
	/** Path absolut → keadaan. Berisi berkas yang disentuh tool ubah dan tulis. */
	files: Record<string, FileState>;
	/** Izin yang tidak bisa disimpan git (selain 644 dan 755), relatif ke proyek. */
	modes: Record<string, number>;
	/** Folder kosong, supaya bisa dibuat lagi. */
	emptyDirs: string[];
	/** Yang tidak ikut disimpan, relatif ke proyek. */
	skipped: string[];
}

export interface Turn {
	/** Pesan pengguna yang memulai giliran ini, dipotong. */
	label: string;
	before: Point;
	after: Point | null;
}

export interface UndoItem {
	/** Relatif ke proyek bila di dalamnya, selain itu absolut. */
	path: string;
	action: "restore" | "delete" | "recreate";
	/** Berkas berubah lagi setelah giliran agent selesai. */
	touchedSince: boolean;
}

/** Satu berkas yang berubah sejak giliran pertama, dibandingkan dengan isinya sekarang. */
export interface ReviewItem {
	/** Relatif ke proyek bila di dalamnya, selain itu absolut. */
	path: string;
	action: "created" | "changed" | "deleted";
	plus: number;
	minus: number;
	binary: boolean;
	/** Berubah bila isinya berubah lagi; dasar tanda "sudah ditinjau". */
	id: string;
	/** Berkas berubah lagi setelah giliran agent selesai. */
	touchedSince: boolean;
	before: FileState;
	after: FileState;
}

export interface UndoPlan {
	items: UndoItem[];
	skipped: string[];
	/** Dibaca oleh [Checkpoints.apply]. */
	targets: { file: string; want: FileState }[];
	emptyDirs: string[];
}

const EMPTY_POINT = (): Point => ({ trees: {}, files: {}, modes: {}, emptyDirs: [], skipped: [] });
const IGNORED_FILE_MAX = 5 * 1024 * 1024;
const IGNORED_DIR_FILES = 2_000;
const IGNORED_DIR_BYTES = 20 * 1024 * 1024;

export class CheckpointError extends Error {
	override name = "CheckpointError";
}

export class Checkpoints {
	readonly project: string;
	private readonly dir: string;
	private readonly full: boolean;
	private readonly index: string;
	private queue: Promise<unknown> = Promise.resolve();
	private ready = false;

	/** [full] false untuk folder terlalu besar: hanya berkas yang disentuh tool ubah dan tulis yang disimpan. */
	constructor(root: string, project: string, full = true) {
		this.project = resolve(project);
		this.full = full;
		this.dir = join(root, createHash("sha256").update(this.project).digest("hex").slice(0, 16));
		// Indeks per proses: dua terminal di proyek yang sama tidak saling mengunci.
		this.index = join(this.dir, `index.${process.pid}.${randomBytes(3).toString("hex")}`);
	}

	get isFull(): boolean {
		return this.full;
	}

	/** Berurutan: panggilan tool berjalan bersamaan, sedangkan indeksnya satu. */
	private serial<T>(run: () => Promise<T>): Promise<T> {
		const next = this.queue.then(run, run);
		this.queue = next.catch(() => {});
		return next;
	}

	private async run(args: string[], cwd: string, index?: string, input?: string | Buffer): Promise<Buffer> {
		const env = { GIT_DIR: this.dir, GIT_WORK_TREE: cwd, ...(index && { GIT_INDEX_FILE: index }) };
		const r = await git(args, { cwd, env, ...(input !== undefined && { input }) });
		if (r.code !== 0) throw new CheckpointError(r.err || `git ${args[0]} exited with ${r.code}`);
		return r.out;
	}

	/**
	 * Beberapa proses bisa membuka folder yang sama pada saat yang sama: terminal, layanan, dan chat dari HP. Jadi yang baru
	 * disusun di tempat lain lalu dipindahkan utuh, dan yang sudah benar tidak ditulis lagi.
	 */
	private async init(): Promise<void> {
		if (this.ready) return;
		if (!existsSync(join(this.dir, "HEAD"))) {
			const fresh = `${this.dir}.${process.pid}.${randomBytes(3).toString("hex")}`;
			mkdirSync(fresh, { recursive: true, mode: 0o700 });
			try {
				const r = await git(["init", "-q", "--bare", fresh], { cwd: this.project });
				if (r.code !== 0) throw new CheckpointError(r.err || "git init failed");
				writeFileSync(join(fresh, "gc"), "");
				await this.prepare(fresh);
				// Folder kosong sisa pembuatan yang terputus boleh ditimpa; yang sudah berisi milik proses lain tidak.
				if (existsSync(this.dir) && !existsSync(join(this.dir, "HEAD"))) rmSync(this.dir, { recursive: true, force: true });
				renameSync(fresh, this.dir);
			} catch (e) {
				rmSync(fresh, { recursive: true, force: true });
				if (!existsSync(join(this.dir, "HEAD"))) throw e;
			}
		}
		await this.prepare(this.dir);
		this.ready = true;
	}

	private async prepare(dir: string): Promise<void> {
		mkdirSync(join(dir, "info"), { recursive: true });
		const put = (name: string, text: string) => {
			const file = join(dir, name);
			if (!existsSync(file) || readFileSync(file, "utf8") !== text) atomicWrite(file, text);
		};
		// info/attributes mengalahkan .gitattributes proyek: tidak ada konversi atau filter yang boleh mengubah isi.
		put("info/attributes", "* -text -eol -filter -ident -working-tree-encoding -diff\n");
		put("info/exclude", "");
		put("project", `${this.project}\n`);
		const now = new Map((await git(["config", "--file", join(dir, "config"), "--list", "-z"], { cwd: this.project })).out.toString().split("\0").map((l) => l.split("\n") as [string, string]));
		// pack.threads: berjalan di latar selagi pengguna mulai bekerja, jadi tidak boleh memakai semua inti.
		for (const [key, value] of [["core.bare", "false"], ["core.autocrlf", "false"], ["core.untrackedCache", "true"], ["gc.auto", "0"], ["pack.threads", "1"]] as const) {
			if (now.get(key.toLowerCase()) === value) continue;
			for (let left = 40; ; left--) {
				const r = await git(["config", "--file", join(dir, "config"), key, value], { cwd: this.project });
				if (r.code === 0) break;
				if (left === 0 || !/could not lock/.test(r.err)) throw new CheckpointError(r.err || "git config failed");
				await new Promise((ok) => setTimeout(ok, 25));
			}
		}
	}

	private indexFor(sub: string): string {
		return sub ? `${this.index}.${createHash("sha256").update(sub).digest("hex").slice(0, 8)}` : this.index;
	}

	/** Isi satu folder, dan repo di dalamnya, sebagai tree. */
	private async tree(sub: string, point: Point): Promise<void> {
		const cwd = join(this.project, sub);
		const index = this.indexFor(sub);
		const shared = join(this.dir, `index${sub ? `.${createHash("sha256").update(sub).digest("hex").slice(0, 8)}` : ""}.last`);
		// Indeks terakhir menyimpan ukuran dan waktu berkas, jadi yang tidak berubah tidak dibaca ulang.
		if (!existsSync(index) && existsSync(shared)) copyFileSync(shared, index);
		// Aturan abaikan berubah, atau berkas jadi terabaikan: indeks lama tidak boleh mempertahankannya diam-diam.
		const bare = await this.addAll(cwd, index, sub, point);
		const ignored = splitZ(await this.run(["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"], cwd, index));
		const extra: string[] = [];
		for (const entry of ignored) {
			const name = entry.replace(/\/$/, "").split("/").at(-1)!;
			const shown = join(sub, entry);
			if (entry.endsWith("/")) {
				if (HEAVY.has(name) || entry.split("/").some((p) => HEAVY.has(p))) {
					point.skipped.push(shown);
					continue;
				}
				const inside = splitZ(await this.run(["ls-files", "-o", "-z", "--", entry], cwd, index));
				const bytes = inside.length > IGNORED_DIR_FILES ? Number.POSITIVE_INFINITY : inside.reduce((n, f) => n + sizeOf(join(cwd, f)), 0);
				if (bytes > IGNORED_DIR_BYTES) point.skipped.push(shown);
				else extra.push(...inside);
			} else if (sizeOf(join(cwd, entry)) > IGNORED_FILE_MAX) point.skipped.push(shown);
			else extra.push(entry);
		}
		if (extra.length) await this.run(["add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], cwd, index, extra.map((f) => `:(literal)${f}`).join("\0"));
		// Folder berat yang tidak diabaikan proyek (tanpa .gitignore) juga tidak disimpan.
		const staged = splitZ(await this.run(["ls-files", "-s", "-z"], cwd, index));
		const heavyDirs = new Set<string>();
		const nested: string[] = [...bare];
		for (const row of staged) {
			const at = row.indexOf("\t");
			const path = row.slice(at + 1);
			if (row.startsWith("160000 ")) nested.push(path);
			const parts = path.split("/");
			const h = parts.slice(0, -1).findIndex((p) => HEAVY.has(p) && !TRACKED_ANYWAY.has(p));
			if (h >= 0) heavyDirs.add(`${parts.slice(0, h + 1).join("/")}/`);
		}
		for (const d of heavyDirs) {
			await this.run(["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", `:(literal)${d.slice(0, -1)}`], cwd, index);
			point.skipped.push(join(sub, d));
		}
		for (const row of staged) {
			const path = row.slice(row.indexOf("\t") + 1);
			try {
				const st = lstatSync(join(cwd, path));
				const mode = st.mode & 0o7777;
				if (st.isFile() && mode !== 0o644 && mode !== 0o755) point.modes[join(sub, path)] = mode;
			} catch {}
		}
		point.emptyDirs.push(...splitZ(await this.run(["ls-files", "-o", "--directory", "-z"], cwd, index)).filter((d) => d.endsWith("/") && isEmptyTree(join(cwd, d))).map((d) => join(sub, d)));
		point.trees[sub] = (await this.run(["write-tree"], cwd, index)).toString().trim();
		const keep = `${shared}.${process.pid}`;
		copyFileSync(index, keep);
		renameSync(keep, shared);
		for (const n of nested) if (existsSync(join(cwd, n))) await this.tree(join(sub, n), point);
	}

	/**
	 * `git add -A`, tanpa menyerah pada satu isi yang tidak bisa dibaca git. Repo di dalam proyek yang belum punya commit
	 * dikembalikan supaya disimpan sendiri; berkas yang tidak boleh dibaca dilewati dan disebutkan.
	 */
	private async addAll(cwd: string, index: string, sub: string, point: Point): Promise<string[]> {
		const bare: string[] = [];
		const env = { GIT_DIR: this.dir, GIT_WORK_TREE: cwd, GIT_INDEX_FILE: index };
		for (;;) {
			const args = ["add", "-A", "--", ".", ...bare.map((d) => `:(exclude,literal)${d}`)];
			const r = await git(args, { cwd, env });
			if (r.code === 0) return bare;
			const more = [...r.err.matchAll(/^error: '(.+?)\/?' does not have a commit checked out$/gm)].map((m) => m[1]!).filter((d) => !bare.includes(d));
			if (more.length) {
				bare.push(...more);
				continue;
			}
			if (!/Permission denied|unable to (?:index|read)|short read/i.test(r.err)) throw new CheckpointError(r.err || `git add exited with ${r.code}`);
			await git(["add", "--ignore-errors", ...args.slice(1)], { cwd, env });
			for (const m of r.err.matchAll(/open\("(.+?)"\): Permission denied/g)) point.skipped.push(join(sub, m[1]!));
			return bare;
		}
	}

	/** Menahan objek dari pembersihan dan mencatat kapan dibuat. */
	private async pin(point: Point): Promise<void> {
		for (const tree of Object.values(point.trees)) {
			const env = { GIT_AUTHOR_NAME: "ghc", GIT_AUTHOR_EMAIL: "ghc@localhost", GIT_COMMITTER_NAME: "ghc", GIT_COMMITTER_EMAIL: "ghc@localhost" };
			const r = await git(["commit-tree", tree, "-m", "titik simpan"], { cwd: this.project, env: { GIT_DIR: this.dir, ...env } });
			if (r.code !== 0) throw new CheckpointError(r.err);
			await this.run(["update-ref", `refs/ghc/${Date.now()}-${randomBytes(4).toString("hex")}`, r.out.toString().trim()], this.project);
		}
	}

	/** Isi proyek sekarang. */
	take(): Promise<Point> {
		return this.serial(async () => {
			await this.init();
			const point = EMPTY_POINT();
			if (this.full) {
				await this.tree("", point);
				await this.pin(point);
			}
			point.skipped = [...new Set(point.skipped)].sort();
			return point;
		});
	}

	/** Menyimpan satu berkas ke [point], bila belum ada di sana. Untuk berkas di luar jangkauan [take]. */
	keep(point: Point, path: string): Promise<void> {
		return this.serial(async () => {
			await this.init();
			const file = this.placed(path);
			if (Object.hasOwn(point.files, file)) return;
			point.files[file] = await this.stateOf(file);
		});
	}

	/**
	 * Letak sebenarnya dari folder berkas itu, nama berkasnya sendiri tidak diikuti. Folder symlink milik pengguna, misalnya
	 * `shared -> packages/docs`, tidak boleh ada di jalur yang dipulihkan: undo akan menggantinya dengan folder biasa.
	 */
	private placed(path: string): string {
		const file = resolve(this.project, path);
		const dir = realTarget(dirname(file));
		if (!dir) return file;
		// Proyek sendiri bisa berada di balik symlink (`/tmp` di macOS); berkas di dalamnya tetap ditulis relatif ke proyek.
		const rel = relative(realTarget(this.project) ?? this.project, dir);
		return join(rel === "" || (!rel.startsWith("..") && !isAbsolute(rel)) ? join(this.project, rel) : dir, basename(file));
	}

	private async stateOf(file: string): Promise<FileState> {
		let st: import("node:fs").Stats;
		try {
			st = lstatSync(file);
		} catch {
			return null;
		}
		if (!st.isFile() && !st.isSymbolicLink()) return null;
		const link = st.isSymbolicLink();
		const body = link ? Buffer.from(readlinkSync(file)) : readFileSync(file);
		const blob = (await this.run(["hash-object", "-w", "--no-filters", "--stdin"], this.project, undefined, body)).toString().trim();
		// Objek lepas tanpa ref: ditahan lewat pembersihan yang hanya membuang objek berumur 30 hari.
		return { blob, mode: st.mode & 0o7777, ...(link && { link: true as const }) };
	}

	private async inTree(point: Point, file: string): Promise<FileState | undefined> {
		const rel = relative(this.project, file).split(sep).join("/");
		if (rel.startsWith("..")) return undefined;
		// Repo terdalam yang memuat berkas ini.
		const sub = Object.keys(point.trees).filter((s) => s === "" || rel.startsWith(`${s}/`)).sort((a, b) => b.length - a.length)[0];
		if (sub === undefined) return undefined;
		const inside = sub ? rel.slice(sub.length + 1) : rel;
		if (point.skipped.some((s) => rel === s || rel.startsWith(s.endsWith("/") ? s : `${s}/`))) return undefined;
		const row = splitZ(await this.run(["ls-tree", "-z", point.trees[sub]!, "--", inside], this.project))[0];
		if (!row) return null;
		const [mode, type, blob] = row.slice(0, row.indexOf("\t")).split(" ") as [string, string, string];
		if (type !== "blob") return undefined;
		return { blob, mode: point.modes[rel] ?? (mode === "100755" ? 0o755 : 0o644), ...(mode === "120000" && { link: true as const }) };
	}

	private async changed(a: Point, b: Point): Promise<string[]> {
		const out: string[] = [];
		for (const sub of new Set([...Object.keys(a.trees), ...Object.keys(b.trees)])) {
			const [from, to] = [a.trees[sub], b.trees[sub]];
			if (from === to || (from === undefined && to === undefined)) continue;
			const list = from && to ? splitZ(await this.run(["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to], this.project)) : splitZ(await this.run(["ls-tree", "-r", "-z", "--name-only", (from ?? to)!], this.project));
			out.push(...list.map((f) => join(this.project, sub, f)));
		}
		for (const rel of new Set([...Object.keys(a.modes), ...Object.keys(b.modes)])) if (a.modes[rel] !== b.modes[rel]) out.push(join(this.project, rel));
		return out;
	}

	/** Berkas yang berubah di satu giliran, relatif ke proyek. */
	changes(turn: Turn): Promise<string[]> {
		return this.serial(async () => {
			const after = turn.after;
			if (!after) return [];
			const list = new Set(await this.changed(turn.before, after));
			for (const [f, was] of Object.entries(turn.before.files)) if (!sameState(was, after.files[f] ?? (await this.stateOf(f)))) list.add(f);
			return [...list].map((f) => this.shown(f)).sort();
		});
	}

	private shown(file: string): string {
		const rel = relative(this.project, file);
		return rel.startsWith("..") ? file : rel;
	}

	/**
	 * Apa yang terjadi bila kembali ke sebelum giliran pertama di [turns] (berurutan, yang terlama dulu). Hanya berkas yang
	 * berubah di giliran-giliran itu yang masuk.
	 */
	plan(turns: Turn[]): Promise<UndoPlan> {
		return this.serial(async () => {
			const items: UndoItem[] = [];
			const targets: UndoPlan["targets"] = [];
			for (const c of await this.compare(turns)) {
				items.push({ path: this.shown(c.file), action: c.was === null ? "delete" : c.now === null ? "recreate" : "restore", touchedSince: c.touchedSince });
				targets.push({ file: c.file, want: c.was });
			}
			const order = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);
			return { items: items.sort(order), targets, skipped: [...new Set(turns.flatMap((t) => t.before.skipped))].sort(), emptyDirs: turns[0]?.before.emptyDirs ?? [] };
		});
	}

	/** Berkas yang disentuh [turns] dan sekarang berbeda dari sebelum giliran pertama. */
	private async compare(turns: Turn[]): Promise<{ file: string; was: FileState; now: FileState; touchedSince: boolean }[]> {
		await this.init();
		const now = EMPTY_POINT();
		if (this.full) await this.tree("", now);
		const want = new Map<string, FileState>();
		const lastAfter = new Map<string, FileState | undefined>();
		for (const t of turns) {
			const after = t.after ?? now;
			const files = new Set([...(await this.changed(t.before, after)), ...Object.keys(t.before.files)]);
			for (const f of files) {
				if (!want.has(f)) {
					const state = Object.hasOwn(t.before.files, f) ? t.before.files[f]! : await this.inTree(t.before, f);
					if (state === undefined) continue;
					want.set(f, state);
				}
				lastAfter.set(f, Object.hasOwn(after.files, f) ? after.files[f]! : await this.inTree(after, f));
			}
		}
		const out: Awaited<ReturnType<Checkpoints["compare"]>> = [];
		for (const [file, was] of want) {
			const current = await this.stateOf(file);
			if (sameState(current, was)) continue;
			const last = lastAfter.get(file);
			out.push({ file, was, now: current, touchedSince: last !== undefined && !sameState(current, last) });
		}
		return out;
	}

	/** Seperti [review], tanpa menghitung diff. */
	states(turns: Turn[]): Promise<{ path: string; was: FileState; now: FileState }[]> {
		return this.serial(async () => (await this.compare(turns)).map((c) => ({ path: this.shown(c.file), was: c.was, now: c.now })));
	}

	/** Perubahan bersih dari semua [turns], untuk ditinjau. */
	review(turns: Turn[]): Promise<ReviewItem[]> {
		return this.serial(async () => {
			const out: ReviewItem[] = [];
			for (const c of await this.compare(turns)) {
				const [a, b] = [await this.blobOf(c.was), await this.blobOf(c.now)];
				const binary = (await this.isBinary(a)) || (await this.isBinary(b));
				// Bukan --numstat: atribut `-diff` di atas membuatnya selalu menjawab "-", walaupun dengan --text.
				const body = binary ? [] : await this.hunks(a, b, 0);
				const count = (sign: string) => body.filter((l) => l[0] === sign).length;
				out.push({
					path: this.shown(c.file),
					action: c.was === null ? "created" : c.now === null ? "deleted" : "changed",
					plus: count("+"),
					minus: count("-"),
					binary,
					id: createHash("sha256").update(JSON.stringify([c.was, c.now])).digest("hex").slice(0, 16),
					touchedSince: c.touchedSince,
					before: c.was,
					after: c.now,
				});
			}
			return out.sort((x, y) => x.path.localeCompare(y.path));
		});
	}

	/** Isi satu berkas di titik simpan; null bila tidak ada, biner, atau lebih dari 2 MB. */
	text(state: FileState): Promise<string | null> {
		return this.serial(async () => {
			if (!state) return null;
			const body = await this.run(["cat-file", "blob", state.blob], this.project);
			return body.length > 2 * 1024 * 1024 || body.subarray(0, 8_000).includes(0) ? null : body.toString("utf8");
		});
	}

	/** Diff satu berkas: baris `@@`, ` `, `+`, dan `-`, tanpa kepala. */
	patch(item: ReviewItem, context = 3): Promise<string[]> {
		return this.serial(async () => this.hunks(await this.blobOf(item.before), await this.blobOf(item.after), context));
	}

	private async hunks(a: string, b: string, context: number): Promise<string[]> {
		const out = await this.run(["diff", `-U${context}`, "--no-ext-diff", "--no-textconv", "--no-color", "--text", a, b], this.project);
		const lines = out.toString("utf8").split("\n");
		const at = lines.findIndex((l) => l.startsWith("@@"));
		return at < 0 ? [] : lines.slice(at).filter((l, i, all) => i < all.length - 1 || l !== "");
	}

	private emptyBlob: string | null = null;
	private async blobOf(state: FileState): Promise<string> {
		if (state) return state.blob;
		return (this.emptyBlob ??= (await this.run(["hash-object", "-w", "--no-filters", "--stdin"], this.project, undefined, "")).toString().trim());
	}

	private async isBinary(blob: string): Promise<boolean> {
		return (await this.run(["cat-file", "blob", blob], this.project)).subarray(0, 8_000).includes(0);
	}

	/** Menjalankan [plan]. Keadaan sebelumnya disimpan dulu dan dikembalikan, untuk `/redo`. */
	async apply(plan: UndoPlan): Promise<Point> {
		const saved = await this.take();
		for (const t of plan.targets) await this.keep(saved, t.file);
		return this.serial(async () => {
			// Semua isi dibaca sebelum satu pun berkas disentuh: objek yang hilang tidak boleh meninggalkan proyek setengah kembali.
			const bodies = new Map<string, Buffer>();
			for (const t of plan.targets) if (t.want) bodies.set(t.file, await this.run(["cat-file", "blob", t.want.blob], this.project));
			for (const t of plan.targets) {
				if (t.want === null) {
					rmSync(t.file, { force: true });
					removeEmptyParents(dirname(t.file), this.project);
				}
			}
			for (const t of plan.targets) {
				if (!t.want) continue;
				const body = bodies.get(t.file)!;
				clearWay(t.file, this.project);
				mkdirSync(dirname(t.file), { recursive: true });
				if (t.want.link) {
					rmSync(t.file, { force: true });
					symlinkSync(body.toString(), t.file);
					continue;
				}
				// Symlink yang menggantikan berkas dibuang dulu, supaya isinya tidak ditulis ke sasarannya.
				if (existsSync(t.file) && lstatSync(t.file).isSymbolicLink()) rmSync(t.file);
				atomicWrite(t.file, body, t.want.mode);
				chmodSync(t.file, t.want.mode);
			}
			for (const d of plan.emptyDirs) mkdirSync(join(this.project, d), { recursive: true });
			return saved;
		});
	}

	/** Membuang titik simpan lama. Dipanggil setiap griphub dibuka; pemadatannya, yang berat, paling sering sekali sehari. */
	prune(maxAgeMs = 30 * 24 * 3_600_000, now = Date.now()): Promise<void> {
		return this.serial(async () => {
			if (!existsSync(join(this.dir, "HEAD"))) return;
			await this.init();
			const refs = (await this.run(["for-each-ref", "--format=%(refname)", "refs/ghc/"], this.project)).toString().split("\n").filter(Boolean);
			const old = refs.filter((r) => now - Number(r.split("/")[2]?.split("-")[0]) > maxAgeMs);
			if (old.length) await this.run(["update-ref", "--stdin"], this.project, undefined, old.map((r) => `delete ${r}\n`).join(""));
			const stamp = join(this.dir, "gc");
			if (!old.length && existsSync(stamp) && now - statSync(stamp).mtimeMs < 24 * 3_600_000) return;
			// Ditandai lebih dulu: terminal lain, atau pembukaan berikutnya bila ini terputus, tidak mengulang dari awal.
			writeFileSync(stamp, "");
			await this.run(["gc", "-q", `--prune=${Math.round(maxAgeMs / 86_400_000)}.days.ago`], this.project);
		});
	}

	dispose(): void {
		rmSync(this.index, { force: true });
	}
}

/** Nama yang juga lazim dipakai untuk kode sumber: tetap disimpan bila tidak diabaikan proyek. */
const TRACKED_ANYWAY = new Set(["build", "dist", "out", "target", "coverage", ".cache"]);

const sameState = (a: FileState, b: FileState) => (a === null || b === null ? a === b : a.blob === b.blob && !!a.link === !!b.link && (!!a.link || a.mode === b.mode));

function sizeOf(file: string): number {
	try {
		return lstatSync(file).size;
	} catch {
		return 0;
	}
}

function isEmptyTree(dir: string): boolean {
	try {
		return readdirSync(dir).length === 0;
	} catch {
		return false;
	}
}

function removeEmptyParents(from: string, stop: string): void {
	for (let d = from; d !== stop && d.startsWith(`${stop}${sep}`); d = dirname(d)) {
		try {
			rmdirSync(d);
		} catch {
			return;
		}
	}
}

/** Folder yang menempati nama berkas, atau berkas yang menempati nama folder induknya, dibuat agent; keduanya disingkirkan. */
function clearWay(file: string, project: string): void {
	for (let d = dirname(file); d.startsWith(`${project}${sep}`); d = dirname(d)) {
		if (existsSync(d) && !lstatSync(d).isDirectory()) rmSync(d);
	}
	if (existsSync(file) && lstatSync(file).isDirectory()) rmdirSync(file);
}
