/**
 * Daftar chat semua proyek. Yang disimpan hanya letak, judul, dan waktunya; isi chat tetap di berkasnya sendiri, dan
 * daftar ini selalu bisa dibangun ulang dari sana.
 */

import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { atomicWrite, isObject, plainText } from "@griphub-code/core";
import { userText } from "../../cli/src/agent/entries.ts";
import { withoutCalls } from "../../cli/src/agent/next.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { BerkasChat } from "./berkas.ts";
import { drawBranch, Gambar } from "./tampil.ts";

const VERSION = 1;
const SAVE_MS = 1_000;
/** Berkas yang dibaca berturut-turut sebelum memberi jalan bagi pekerjaan lain. */
const BATCH_MS = 20;

export interface Baris {
	id: string;
	/** Relatif ke folder sesi; kosong untuk chat yang belum punya berkas. */
	file: string;
	folder: string;
	title: string;
	/** Waktu entri terlihat terakhir. */
	at: number;
	tip: string | null;
	messages: number;
	size: number;
	mtime: number;
	archived?: true;
	/** Perangkat → waktu terakhir ia melihat chat ini. */
	seen?: Record<string, number>;
	/** Perangkat yang tidak mau diberi tahu tentang chat ini. */
	muted?: Record<string, true>;
}

const short = (s: string, n: number) => {
	const one = visible(plainText(s).replace(/\s+/g, " ").trim());
	return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

const count = (b: Buffer, what: string) => {
	let n = 0;
	for (let i = b.indexOf(what); i >= 0; i = b.indexOf(what, i + what.length)) n++;
	return n;
};
const parse = (b: Buffer, from: number, to: number): any => {
	try {
		return JSON.parse(b.toString("utf8", from, to));
	} catch {
		return null;
	}
};

export interface Ringkas {
	id: string;
	folder: string;
	title: string;
	at: number;
	tip: string | null;
	messages: number;
	line: string;
}

/**
 * Ringkasan satu berkas chat. Hanya beberapa baris yang diurai: kepalanya, pesan pertama, namanya, dan ekornya mundur
 * sampai entri terlihat. Tanda kutip di dalam isi pesan selalu ditulis `\"`, jadi pencarian mentahnya tidak pernah
 * tertipu oleh isinya.
 */
export function summary(path: string): Ringkas | null {
	const b = readFileSync(path);
	const end = b.indexOf(10);
	const head = parse(b, 0, end < 0 ? b.length : end);
	if (head?.type !== "session" || typeof head.id !== "string" || typeof head.cwd !== "string") return null;
	let title = "";
	const named = b.lastIndexOf('"type":"session_info"');
	if (named >= 0) {
		const e = parse(b, b.lastIndexOf(10, named) + 1, b.indexOf(10, named) < 0 ? b.length : b.indexOf(10, named));
		if (typeof e?.name === "string") title = short(e.name, 200);
	}
	for (let i = b.indexOf('"role":"user"'); i >= 0 && !title; ) {
		const to = b.indexOf(10, i) < 0 ? b.length : b.indexOf(10, i);
		const e = parse(b, b.lastIndexOf(10, i) + 1, to);
		if (e?.type === "message" && e.message?.role === "user") title = short(userText(e.message), 200);
		i = b.indexOf('"role":"user"', to);
	}
	// Dari ekor, mengikuti induknya: entri di cabang yang ditinggalkan dilewati.
	const g = new Gambar("id", head.cwd);
	let [tip, at, line] = [null as string | null, 0, ""];
	let want: string | null | undefined;
	let odd = false;
	for (let to = b.length, n = 0; to > end && n < 2_000; ) {
		const from = b.lastIndexOf(10, to - 1) + 1;
		const e = from < to ? parse(b, from, to) : null;
		to = from - 1;
		if (typeof e?.id !== "string" || (want !== undefined && e.id !== want)) continue;
		n++;
		want = e.parentId ?? null;
		if (tip === null) {
			if (e.type === "model_change") odd = true;
			else if (g.draw(e).length) [tip, at] = [e.id, Date.parse(e.timestamp) || 0];
		}
		if (!line && e.type === "message" && e.message?.role === "assistant") line = short((e.message.content ?? []).filter((c: any) => c.type === "text").map((c: any) => withoutCalls(String(c.text))).join(" "), 200);
		if (want === null || (tip !== null && line)) break;
	}
	if (odd) {
		// Pergantian model hanya terlihat bila memang berganti setelah ada percakapan; itu baru diketahui dari seluruh cabangnya.
		const f = new BerkasChat(path);
		f.read();
		const last = drawBranch(f.branch(), new Gambar("id", head.cwd)).at(-1);
		if (last) [tip, at] = [last.e, last.at];
	}
	return { id: head.id, folder: head.cwd, title, at: at || Date.parse(head.timestamp) || 0, tip, messages: count(b, '"type":"message"'), line };
}

/** Cabang git sebuah folder, dibaca langsung dari berkasnya: menjalankan git untuk setiap baris terlalu lambat. */
export function gitBranch(folder: string): string | null {
	try {
		for (let dir = folder; ; dir = dirname(dir)) {
			let at = join(dir, ".git");
			if (existsSync(at)) {
				if (statSync(at).isFile()) {
					const to = /^gitdir: (.+)$/m.exec(readFileSync(at, "utf8"))?.[1]?.trim();
					if (!to) return null;
					at = isAbsolute(to) ? to : resolve(dir, to);
				}
				const head = readFileSync(join(at, "HEAD"), "utf8").trim();
				return head.startsWith("ref: refs/heads/") ? visible(head.slice(16)) : head.slice(0, 7);
			}
			if (dirname(dir) === dir) return null;
		}
	} catch {
		return null;
	}
}

export interface Saring {
	q?: string | undefined;
	folder?: string | undefined;
	archived?: boolean | undefined;
	after?: string | undefined;
	limit?: number | undefined;
}

export class Indeks {
	private readonly dir: string;
	private readonly store: string;
	private rows = new Map<string, Baris>();
	private byFile = new Map<string, string>();
	private lines = new Map<string, string>();
	/** Berkas yang bukan chat, supaya tidak dibaca ulang setiap kali. */
	private bad = new Map<string, number>();
	private timer: NodeJS.Timeout | null = null;
	private scanning: Promise<string[]> | null = null;
	/** Chat yang berubah di disk, untuk dikabarkan. */
	onChange: (ids: string[]) => void = () => {};
	onError: (e: unknown) => void = () => {};

	constructor(o: { sessions: string; store: string }) {
		this.dir = o.sessions;
		this.store = o.store;
		try {
			const v = JSON.parse(readFileSync(this.store, "utf8"));
			if (isObject(v) && v.version === VERSION && Array.isArray(v.data)) for (const r of v.data as Baris[]) if (typeof r?.id === "string" && typeof r.file === "string") this.put(r);
		} catch {
			// Belum ada atau rusak: dibangun ulang dari berkas chatnya.
		}
	}

	private put(r: Baris): void {
		const old = this.rows.get(r.id);
		if (old && old.file !== r.file) this.byFile.delete(old.file);
		this.rows.set(r.id, r);
		if (r.file) this.byFile.set(r.file, r.id);
	}

	get size(): number {
		return this.rows.size;
	}

	get(id: string): Baris | null {
		return this.rows.get(id) ?? null;
	}

	path(id: string): string | null {
		const r = this.rows.get(id);
		return r?.file ? join(this.dir, r.file) : null;
	}

	/** Semua berkas chat di disk beserta ukuran dan waktunya. */
	private files(): Map<string, { size: number; mtime: number }> {
		const out = new Map<string, { size: number; mtime: number }>();
		let dirs: string[] = [];
		try {
			dirs = readdirSync(this.dir);
		} catch {
			return out;
		}
		for (const d of dirs) {
			let names: string[];
			try {
				names = readdirSync(join(this.dir, d));
			} catch {
				continue;
			}
			for (const n of names) {
				if (!n.endsWith(".jsonl")) continue;
				try {
					const st = statSync(join(this.dir, d, n));
					if (st.isFile()) out.set(join(d, n), { size: st.size, mtime: st.mtimeMs });
				} catch {}
			}
		}
		return out;
	}

	private read(file: string, st: { size: number; mtime: number }): string | null {
		try {
			const s = summary(join(this.dir, file));
			if (!s || !s.messages) {
				this.bad.set(file, st.mtime);
				return null;
			}
			const old = this.rows.get(s.id);
			const { line, ...rest } = s;
			this.put({ ...rest, title: s.title || old?.title || "", file, size: st.size, mtime: st.mtime, ...(old?.archived && { archived: true }), ...(old?.seen && { seen: old.seen }), ...(old?.muted && { muted: old.muted }) });
			this.lines.set(s.id, line);
			return s.id;
		} catch (e) {
			this.onError(e);
			this.bad.set(file, st.mtime);
			return null;
		}
	}

	/** Mencocokkan daftar dengan isi disk. Yang terbaru dibaca lebih dulu, sambil memberi jalan. */
	scan(): Promise<string[]> {
		return (this.scanning ??= this.look().finally(() => {
			this.scanning = null;
		}));
	}

	private async look(): Promise<string[]> {
		const disk = this.files();
		const changed: string[] = [];
		for (const r of [...this.rows.values()]) {
			if (!r.file || disk.has(r.file)) continue;
			this.drop(r.id);
			changed.push(r.id);
		}
		const work = [...disk].filter(([f, st]) => {
			const r = this.rows.get(this.byFile.get(f) ?? "");
			return r ? r.size !== st.size || r.mtime !== st.mtime : this.bad.get(f) !== st.mtime;
		}).sort((a, b) => b[1].mtime - a[1].mtime);
		let since = performance.now();
		let told = changed.length;
		for (const [f, st] of work) {
			const id = this.read(f, st);
			if (id) changed.push(id);
			if (performance.now() - since > BATCH_MS) {
				if (changed.length > told) this.onChange(changed.slice(told));
				told = changed.length;
				await new Promise((r) => setImmediate(r));
				since = performance.now();
			}
		}
		if (changed.length > told) this.onChange(changed.slice(told));
		if (changed.length) this.later();
		return changed;
	}

	/** Membaca ulang satu chat yang baru berubah. */
	refresh(path: string): string | null {
		try {
			const st = statSync(path);
			const id = this.read(join(basename(dirname(path)), basename(path)), { size: st.size, mtime: st.mtimeMs });
			if (id) this.later();
			return id;
		} catch {
			return null;
		}
	}

	/** Chat baru yang berkasnya belum ada. */
	begin(id: string, folder: string, title: string): void {
		if (this.rows.has(id)) return;
		this.put({ id, file: "", folder, title: short(title, 200), at: Date.now(), tip: null, messages: 0, size: 0, mtime: 0 });
		this.later();
	}

	private drop(id: string): void {
		const r = this.rows.get(id);
		if (r?.file) this.byFile.delete(r.file);
		this.rows.delete(id);
		this.lines.delete(id);
	}

	/** Hanya barisnya; berkasnya dihapus pemanggil. */
	remove(id: string): void {
		this.drop(id);
		this.later();
	}

	archive(id: string, on: boolean): void {
		const r = this.rows.get(id);
		if (!r) return;
		if (on) r.archived = true;
		else delete r.archived;
		this.later();
	}

	saw(id: string, device: string, at = Date.now()): void {
		const r = this.rows.get(id);
		if (!r) return;
		r.seen = { ...r.seen, [device]: at };
		this.later();
	}

	/** Yang terjadi sesudah ini belum dibaca, juga di perangkat yang belum pernah membuka chat ini. */
	expect(id: string, devices: string[]): void {
		for (const d of devices) if (this.rows.get(id)?.seen?.[d] === undefined) this.saw(id, d);
	}

	/** Tanda milik satu perangkat. */
	mark(id: string, device: string, o: { mute?: boolean | undefined; unread?: boolean | undefined }): void {
		const r = this.rows.get(id);
		if (!r) return;
		if (o.unread !== undefined) r.seen = { ...r.seen, [device]: o.unread ? Math.max(0, r.at - 1) : Date.now() };
		if (o.mute !== undefined) {
			const { [device]: _, ...rest } = r.muted ?? {};
			r.muted = o.mute ? { ...rest, [device]: true } : rest;
			if (!Object.keys(r.muted).length) delete r.muted;
		}
		this.later();
	}

	unread(r: Baris, device: string): boolean {
		// Chat dari sebelum perangkatnya dikenal bukan kabar baru.
		return r.seen?.[device] !== undefined && r.at > r.seen[device]!;
	}

	forget(device: string): void {
		for (const r of this.rows.values()) {
			if (r.seen) delete r.seen[device];
			if (r.muted) delete r.muted[device];
		}
		this.later();
	}

	/** Cuplikan jawaban terakhir. Tidak disimpan, jadi dibaca saat barisnya pertama kali ditampilkan. */
	line(id: string): string {
		const have = this.lines.get(id);
		if (have !== undefined) return have;
		let line = "";
		try {
			const path = this.path(id);
			if (path) line = summary(path)?.line ?? "";
		} catch {}
		this.lines.set(id, line);
		return line;
	}

	folders(): Map<string, number> {
		const out = new Map<string, number>();
		for (const r of this.rows.values()) out.set(r.folder, Math.max(out.get(r.folder) ?? 0, r.at));
		return out;
	}

	/** [pinned]: nama berkas chat yang disematkan. Semuanya ikut di halaman pertama, seberapa pun lamanya. */
	list(o: Saring = {}, pinned: ReadonlySet<string> = new Set()): { rows: Baris[]; more: boolean; next?: string } {
		const words = (o.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
		const all = [...this.rows.values()]
			.filter((r) => (o.archived === true) === (r.archived === true) && (o.folder === undefined || r.folder === o.folder) && words.every((w) => r.title.toLowerCase().includes(w) || r.folder.toLowerCase().includes(w)))
			.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
		let from = 0;
		if (o.after) {
			const [at, id] = [Number(o.after.split(":")[0]), o.after.slice(o.after.indexOf(":") + 1)];
			from = all.findIndex((r) => r.at < at || (r.at === at && r.id < id));
			if (from < 0) from = all.length;
		}
		const rows = all.slice(from, from + (o.limit ?? 50));
		const last = rows.at(-1);
		const more = from + rows.length < all.length;
		if (!o.after) for (const r of all.slice(rows.length)) if (r.file && pinned.has(basename(r.file))) rows.push(r);
		return { rows, more, ...(more && last && { next: `${last.at}:${last.id}` }) };
	}

	private later(): void {
		this.timer ??= setTimeout(() => this.save(), SAVE_MS).unref();
	}

	save(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		try {
			atomicWrite(this.store, `${JSON.stringify({ version: VERSION, data: [...this.rows.values()] })}\n`);
		} catch (e) {
			this.onError(e);
		}
	}

	/** Berkas chat dan barisnya hilang. */
	erase(id: string): void {
		const path = this.path(id);
		if (path) rmSync(path, { force: true });
		this.remove(id);
	}
}
