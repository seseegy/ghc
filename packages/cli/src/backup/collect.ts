/**
 * Memilih isi cadangan dan menyaring rahasianya.
 *
 * Aturannya:
 *   - kunci tidak pernah ikut tanpa diminta: berkas kunci, kunci milik sendiri yang tertulis di chat, dan token di
 *     konfigurasi MCP. Yang ikut selalu terenkripsi;
 *   - kunci SSH, daftar perangkat, log, dan cache tidak pernah ikut;
 *   - yang dibaca hanya nama yang dikenal, jadi berkas baru di folder data tidak bocor diam-diam ke cadangan.
 */

import { closeSync, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CUSTOM_KEY_ENV, dataPaths, findSecrets, isObject, KEY_ENV, loadKey, looksRandom, maskSecrets, type SecretHit, type SecretKind, systemKeychain } from "@griphub-code/core";
import { identify } from "@griphub-code/link";
import { type FileRow, type Manifest, MAX_FILE, sha256, writeArchive } from "./archive.ts";
import { BackupError } from "./error.ts";

export type Part = "chat" | "agent" | "kind" | "inbox" | "memory" | "settings" | "keys" | "checkpoint";

/** Setelan dan catatan kecil, semuanya berversi kecuali `mcp.json`. */
export const STORES = ["settings.json", "permissions.json", "trust.json", "mcp.json", "mcp-allowed.json", "tests.json", "chats.json"] as const;

/** Satu-satunya nama yang boleh ada di cadangan, saat dibuat maupun saat dipulihkan. */
const SHAPES: [Part, RegExp][] = [
	["chat", /^agent\/sessions\/[^/]+\/[^/]+\.jsonl$/],
	/** Percakapan subagent, satu folder per chat. */
	["agent", /^agent\/subagents\/[\w-]{1,100}\/[1-9]\d{0,5}\.jsonl$/],
	/** Subagent buatan sendiri. */
	["kind", /^agents\/[a-z0-9][a-z0-9-]{0,39}\.md$/],
	["inbox", /^server\/chat\/[\w-]+\/kotak-masuk\.jsonl$/],
	["memory", /^memory\/(?:proyek\/)?[^/]+\.md$/],
	["settings", new RegExp(`^(?:${STORES.join("|").replaceAll(".", "\\.")})$`)],
	["keys", /^(?:credentials|credentials-custom(?:-[0-9a-f]{12})?|agent\/auth)\.json$/],
	// Tanpa `config` dan `hooks`: isinya bisa membuat git menjalankan program, dan keduanya dibuat lagi oleh griphub.
	["checkpoint", /^checkpoints\/[0-9a-f]{16}\/(?:HEAD|project|packed-refs|refs\/[\w./-]+|objects\/(?:[0-9a-f]{2}\/[0-9a-f]{38,62}|pack\/pack-[0-9a-f]+\.(?:pack|idx|rev)|info\/packs))$/],
];

export function partOf(path: string): Part | null {
	if (/[\\\0]/.test(path) || path.split("/").some((p) => p === "" || p === "." || p === "..")) return null;
	return SHAPES.find(([, re]) => re.test(path))?.[0] ?? null;
}

/** Semua berkas biasa di [dir], relatif ke folder data. Symlink di dalamnya tidak diikuti. */
function walk(root: string, dir: string, out: string[] = []): string[] {
	let entries;
	try {
		entries = readdirSync(join(root, dir), { withFileTypes: true });
	} catch {
		return out;
	}
	for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
		if (e.isDirectory()) walk(root, `${dir}/${e.name}`, out);
		else if (e.isFile()) out.push(`${dir}/${e.name}`);
	}
	return out;
}

export function dataFiles(root: string, o: { keys?: boolean; checkpoints?: boolean } = {}): string[] {
	const small = STORES.filter((f) => exists(join(root, f)));
	const keys = o.keys && existsSync(root) ? [...readdirSync(root).filter((f) => partOf(f) === "keys"), ...(exists(join(root, "agent", "auth.json")) ? ["agent/auth.json"] : [])] : [];
	const all = [...small, ...keys, ...walk(root, "memory"), ...walk(root, "agents"), ...walk(root, "agent/sessions"), ...walk(root, "agent/subagents"), ...walk(root, "server/chat"), ...(o.checkpoints ? walk(root, "checkpoints") : [])];
	return all.filter((f) => partOf(f) !== null);
}

const exists = (file: string): boolean => {
	try {
		return lstatSync(realpathSync(file)).isFile();
	} catch {
		return false;
	}
};

/** Paling banyak [size] byte pertama: chat yang sedang jalan terus bertambah di belakang. */
function readUpTo(file: string, size: number): Buffer {
	const fd = openSync(file, "r");
	try {
		const b = Buffer.alloc(size);
		let at = 0;
		while (at < size) {
			const n = readSync(fd, b, at, size - at, at);
			if (n === 0) break;
			at += n;
		}
		return b.subarray(0, at);
	} finally {
		closeSync(fd);
	}
}

const sizeOf = (file: string): { size: number; mtime: number } => {
	const fd = openSync(file, "r");
	try {
		const st = fstatSync(fd);
		return { size: st.size, mtime: Math.floor(st.mtimeMs / 1000) };
	} finally {
		closeSync(fd);
	}
};

// --- rahasia --------------------------------------------------------------------------------------------------------

/** Deretan huruf tanpa jeda sepanjang ini (gambar, kode yang dipadatkan) diperiksa per potong: polanya lambat di sana. */
const RUN = /[\w.-]{4000,}/g;

export function secretHits(text: string): SecretHit[] {
	if (text.length < 4_000 || text.search(RUN) < 0) return findSecrets(text);
	const hits: SecretHit[] = [];
	const scan = (from: number, to: number) => hits.push(...findSecrets(text.slice(from, to)).map((h) => ({ ...h, start: h.start + from, end: h.end + from })));
	let at = 0;
	for (const m of text.matchAll(RUN)) {
		scan(at, m.index);
		for (let i = m.index; i < m.index + m[0].length; i += 1_600) scan(i, Math.min(i + 2_000, m.index + m[0].length));
		at = m.index + m[0].length;
	}
	scan(at, text.length);
	hits.sort((a, b) => a.start - b.start);
	return hits.filter((h, i) => i === 0 || h.start >= hits[i - 1]!.end);
}

export interface Found {
	count: number;
	kinds: Set<SecretKind>;
}
const none = (): Found => ({ count: 0, kinds: new Set() });

export class Masker {
	/** Kunci milik sendiri, yang bentuknya belum tentu dikenali pemindai. */
	private readonly known: string[];
	private readonly label: (k: SecretKind) => string;

	constructor(known: string[], label: (k: SecretKind) => string) {
		this.known = known.filter((k) => k.length >= 8);
		this.label = label;
	}

	text(raw: string, found: Found, onlyOwn = false): string {
		let s = raw;
		for (const k of this.known) {
			if (!s.includes(k)) continue;
			found.count += s.split(k).length - 1;
			found.kinds.add("api_key");
			s = s.replaceAll(k, `[${this.label("api_key")}]`);
		}
		if (onlyOwn) return s;
		const m = maskSecrets(s, this.label, secretHits(s));
		found.count += m.count;
		for (const k of m.kinds) found.kinds.add(k);
		return m.text;
	}

	/** Nilai JSON: setiap teks diperiksa sendiri, lalu sekali lagi bersama namanya (`"token": "…"`). */
	value(v: unknown, found: Found, onlyOwn = false, name = "", parent: Record<string, unknown> | null = null): unknown {
		if (typeof v === "string") {
			// Isi gambar tidak pernah berupa teks, dan panjangnya jutaan huruf.
			if (name === "data" && parent && (parent.type === "image" || "mimeType" in parent)) return v;
			const s = this.text(v, found, onlyOwn);
			if (onlyOwn || s !== v || !name || s.length > 4_000) return s;
			const hit = findSecrets(`${JSON.stringify(name)}:${JSON.stringify(s)}`)[0];
			if (!hit) return s;
			found.count++;
			found.kinds.add(hit.kind);
			return `[${this.label(hit.kind)}]`;
		}
		if (Array.isArray(v)) {
			const out = v.map((x) => this.value(x, found, onlyOwn));
			return out.some((x, i) => x !== v[i]) ? out : v;
		}
		if (!isObject(v)) return v;
		let changed = false;
		const out: Record<string, unknown> = {};
		for (const [k, x] of Object.entries(v)) {
			out[k] = this.value(x, found, onlyOwn, k, v);
			changed ||= out[k] !== x;
		}
		return changed ? out : v;
	}

	/** Baris yang tidak berubah tetap persis sama, byte demi byte. */
	lines(raw: Buffer, found: Found, onlyOwn = false): Buffer {
		const out: Buffer[] = [];
		let changed = false;
		for (let at = 0; at < raw.length; ) {
			const nl = raw.indexOf(10, at);
			const end = nl < 0 ? raw.length : nl + 1;
			const line = raw.subarray(at, end);
			at = end;
			let v: unknown;
			try {
				v = JSON.parse(line.toString("utf8"));
			} catch {
				// Baris rusak ikut apa adanya bila bersih; pemulihannya nanti yang menilai berkasnya.
				const s = line.toString("utf8");
				const t = this.text(s, found, onlyOwn);
				changed ||= t !== s;
				out.push(t === s ? line : Buffer.from(t, "utf8"));
				continue;
			}
			const w = this.value(v, found, onlyOwn);
			changed ||= w !== v;
			out.push(w === v ? line : Buffer.from(`${JSON.stringify(w)}\n`, "utf8"));
		}
		return changed ? Buffer.concat(out) : raw;
	}
}

const SECRET_NAME = /key|token|secret|pass|auth|cred|cookie|session|bearer/i;

/**
 * Konfigurasi MCP tanpa tokennya. Nilai rahasia diganti `${NAMA}`, jadi setelah dipulihkan servernya meminta variabel itu
 * dan bukan memakai kunci kosong.
 */
export function cleanMcp(raw: any, mask: Masker, found: Found): any {
	if (!isObject(raw?.mcpServers)) return mask.value(raw, found);
	const servers: Record<string, unknown> = {};
	for (const [name, server] of Object.entries(raw.mcpServers as Record<string, any>)) {
		if (!isObject(server)) {
			servers[name] = mask.value(server, found);
			continue;
		}
		const out: Record<string, unknown> = { ...server };
		for (const group of ["env", "headers"] as const) {
			if (!isObject(server[group])) continue;
			out[group] = Object.fromEntries(Object.entries(server[group] as Record<string, unknown>).map(([k, v]) => {
				if (typeof v !== "string" || !v || /\$\{\w+\}/.test(v)) return [k, v];
				if (!SECRET_NAME.test(k) && !looksRandom(v) && mask.text(v, none()) === v) return [k, v];
				found.count++;
				found.kinds.add("named");
				return [k, `\${${k.toUpperCase().replace(/\W+/g, "_")}}`];
			}));
		}
		if (Array.isArray(server.args)) {
			out.args = server.args.map((a: unknown, i: number, all: unknown[]) => {
				if (typeof a !== "string" || /\$\{\w+\}/.test(a)) return a;
				const before = String(all[i - 1] ?? "");
				const [, flag, value] = /^(--?[\w-]+=)(.+)$/.exec(a) ?? [null, "", a];
				if (!(flag ? SECRET_NAME.test(flag) : /^--?/.test(before) && SECRET_NAME.test(before)) && !looksRandom(value!) && mask.text(a, none()) === a) return a;
				found.count++;
				found.kinds.add("named");
				return `${flag}\${${(flag || before || name).replace(/^-+|=$/g, "").toUpperCase().replace(/\W+/g, "_") || "RAHASIA"}}`;
			});
		}
		if (typeof server.url === "string") {
			try {
				const u = new URL(server.url);
				for (const [k, v] of [...u.searchParams]) {
					if (!v || (!SECRET_NAME.test(k) && !looksRandom(v)) || /\$\{\w+\}/.test(v)) continue;
					found.count++;
					found.kinds.add("named");
					out.url = String(out.url).replace(v, `\${${k.toUpperCase().replace(/\W+/g, "_")}}`).replace(encodeURIComponent(v), `\${${k.toUpperCase().replace(/\W+/g, "_")}}`);
				}
			} catch {}
			out.url = mask.text(String(out.url), found);
		}
		servers[name] = mask.value(out, found);
	}
	return { ...raw, mcpServers: servers };
}

// --- menyusun -------------------------------------------------------------------------------------------------------

export interface CollectOptions {
	/** Folder data. */
	root: string;
	griphub: string;
	/** Berkas kunci ikut. Hanya boleh bersama enkripsi. */
	keys?: boolean;
	checkpoints?: boolean;
	/** `mask`: rahasia di chat dan ingatan disamarkan. `own`: hanya kunci milik sendiri dan token MCP. */
	secrets: "mask" | "own";
	label: (k: SecretKind) => string;
	now?: Date;
	home?: string;
}

/** Kunci milik sendiri di mesin ini, untuk dicari persis di dalam isi. */
export function ownKeys(root: string): string[] {
	const out = new Set<string>();
	const p = dataPaths(root);
	const main = loadKey(p.credentials, {}, systemKeychain());
	if (main && main !== "locked") out.add(main.key);
	for (const k of [process.env[KEY_ENV], process.env[CUSTOM_KEY_ENV]]) if (k?.trim()) out.add(k.trim());
	const strings = (v: unknown): void => {
		if (typeof v === "string") {
			if (v.length >= 16 && !/\s|^https?:/.test(v)) out.add(v);
		} else if (isObject(v) || Array.isArray(v)) for (const x of Object.values(v)) strings(x);
	};
	for (const f of dataFiles(root, { keys: true })) {
		if (partOf(f) !== "keys") continue;
		try {
			strings(JSON.parse(readFileSync(join(root, f), "utf8")));
		} catch {}
	}
	return [...out];
}

/** Isi satu berkas seperti yang akan masuk ke cadangan. [size] membatasi berapa banyak yang dibaca. */
function prepare(o: CollectOptions, mask: Masker, path: string, size: number, found: Found): Buffer {
	const part = partOf(path);
	if (path === "credentials.json") {
		// Kuncinya bisa berada di keychain, sedangkan berkasnya hanya menunjuk ke sana.
		const k = loadKey(join(o.root, path), {}, systemKeychain());
		if (k && k !== "locked") return Buffer.from(`${JSON.stringify({ version: 1, key: k.key })}\n`, "utf8");
	}
	let raw = readUpTo(join(o.root, path), size);
	if (part === "chat" || part === "agent" || part === "inbox") {
		// Baris terakhir yang belum selesai ditulis tidak ikut.
		const end = raw.lastIndexOf(10) + 1;
		if (end < raw.length) {
			try {
				JSON.parse(raw.toString("utf8", end));
			} catch {
				raw = raw.subarray(0, end);
			}
		}
	}
	const own = o.secrets === "own";
	if (o.keys || part === "keys" || part === "checkpoint") return raw;
	if (part === "chat" || part === "agent" || part === "inbox") return mask.lines(raw, found, own);
	if (part === "memory" || part === "kind") {
		const s = raw.toString("utf8");
		const t = mask.text(s, found, own);
		return t === s ? raw : Buffer.from(t, "utf8");
	}
	let v: unknown;
	try {
		v = JSON.parse(raw.toString("utf8"));
	} catch {
		// Setelan yang rusak tidak bisa disaring dengan pasti, dan tidak berguna dipulihkan.
		return Buffer.alloc(0);
	}
	const w = path === "mcp.json" ? cleanMcp(v, mask, found) : mask.value(v, found, own);
	return JSON.stringify(w) === JSON.stringify(v) ? raw : Buffer.from(`${JSON.stringify(w, null, 2)}\n`, "utf8");
}

/** Folder proyek dari kepala setiap chat, beserta pengenalnya. */
function projectsIn(folders: Set<string>): Manifest["projects"] {
	return [...folders].sort().map((folder) => ({ folder, key: exists(join(folder, ".git", "HEAD")) || exists(join(folder, ".git")) ? identify(folder).key : "" }));
}

const headOf = (b: Buffer): any => {
	try {
		return JSON.parse(b.toString("utf8", 0, b.indexOf(10) < 0 ? b.length : b.indexOf(10)));
	} catch {
		return null;
	}
};

export interface Collected {
	manifest: Manifest;
	chats: number;
	facts: number;
	/** Rahasia di chat dan ingatan, menurut apa yang dilakukan [CollectOptions.secrets]. */
	found: Found;
	bytes: number;
	read: (row: FileRow) => Buffer;
}

export function collect(o: CollectOptions): Collected {
	const mask = new Masker(o.keys ? [] : ownKeys(o.root), o.label);
	const found = none();
	const tokens = none();
	const files: FileRow[] = [];
	const sizes = new Map<string, number>();
	const folders = new Set<string>();
	let [chats, facts, bytes] = [0, 0, 0];
	for (const path of dataFiles(o.root, o)) {
		let st: { size: number; mtime: number };
		try {
			st = sizeOf(join(o.root, path));
		} catch (e) {
			// Chat bisa dihapus selagi daftar ini dibaca.
			if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
			throw e;
		}
		if (st.size > MAX_FILE) throw new BackupError("too_large", path);
		// Token MCP selalu dilepas tanpa ditanya, jadi tidak ikut hitungan yang ditanyakan.
		const data = prepare(o, mask, path, st.size, path === "mcp.json" ? tokens : found);
		if (!data.length) continue;
		sizes.set(path, st.size);
		files.push({ path, size: data.length, sha256: sha256(data), mtime: st.mtime });
		bytes += data.length;
		const part = partOf(path);
		if (part === "chat") {
			chats++;
			const cwd = headOf(data)?.cwd;
			if (typeof cwd === "string") folders.add(cwd);
		} else if (part === "memory") facts += (data.toString("utf8").match(/^\s*[-*]\s+\S/gm) ?? []).length;
	}
	const manifest: Manifest = {
		kind: "griphub-backup", format: files.some((f) => partOf(f.path) === "kind") ? 3 : files.some((f) => partOf(f.path) === "agent") ? 2 : 1, griphub: o.griphub, at: (o.now ?? new Date()).toISOString(), home: o.home ?? homedir(),
		keys: o.keys === true, checkpoints: o.checkpoints === true, masked: found.count + tokens.count, projects: projectsIn(folders), files,
	};
	return { manifest, chats, facts, found, bytes, read: (row) => prepare(o, mask, row.path, sizes.get(row.path) ?? 0, none()) };
}

/** Mengumpulkan lalu menulis. Berkas yang berubah di antaranya (chat dipadatkan, setelan diganti) dihitung ulang. */
export async function writeBackup(file: string, o: CollectOptions, passphrase?: string, first?: Collected): Promise<{ size: number; collected: Collected }> {
	if ((o.keys || o.checkpoints) && passphrase === undefined) throw new Error("keys and checkpoints must be encrypted");
	for (let left = 3; ; left--) {
		const c = left === 3 && first ? first : collect(o);
		try {
			return { size: await writeArchive(file, c.manifest, c.read, passphrase), collected: c };
		} catch (e) {
			rmSync(file, { force: true });
			const moved = (e instanceof BackupError && e.kind === "changing") || (e as NodeJS.ErrnoException).code === "ENOENT";
			if (!moved || left <= 1) throw e;
		}
	}
}
