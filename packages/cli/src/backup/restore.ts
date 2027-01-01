/**
 * Memulihkan cadangan dengan menggabungkan, tidak menimpa. Berkasnya dibaca utuh dan diperiksa dulu ([study]); baru
 * setelah itu ada yang ditulis ([apply]), dan setiap isi diperiksa sekali lagi tepat sebelum ditulis.
 *
 *   - chat yang sudah ada dilewati. Hanya bila salinan di sini tertinggal, atau tidak bisa dibaca, penggantian ditawarkan;
 *   - fakta di ingatan dan izin ditambahkan, tidak ada yang dibuang;
 *   - setelan, server MCP, dan kunci yang berbeda ditanyakan satu per satu;
 *   - yang diganti selalu disalin dulu ke `backup/diganti/`.
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { atomicWrite, dataPaths, isObject, loadKey, memoryFiles, storeKey, systemKeychain, VALID, withLock } from "@griphub-code/core";
import { firstUserText, nameOf, parseSession, readProjectMap, relation, relocate, serialize, type Session, sessionPath, tooNew, tooOld } from "@griphub-code/link";
import { type FileRow, type Manifest, readArchive, sealed } from "./archive.ts";
import { cleanMcp, Masker, partOf } from "./collect.ts";
import { BackupError } from "./error.ts";

export type Side = "local" | "backup";

/** Yang tidak bisa digabung tanpa membuang salah satunya. */
export interface Conflict {
	id: string;
	kind: "setting" | "mcp" | "key" | "chat" | "newer";
	label: string;
	local: string;
	backup: string;
}

/** `add` belum ada di sini, `same` sudah ada dan tidak perlu apa-apa, `longer` salinan di sini tertinggal, `broken` tidak terbaca. */
type ChatState = "add" | "same" | "longer" | "broken";

export interface ChatRow {
	row: FileRow;
	state: ChatState;
	cwd: string;
	title: string;
	/** Berkasnya di mesin ini, bila ada. */
	here: string | null;
	/** Pesan lebih banyak di cadangan. */
	extra: number;
}

export interface Study {
	file: string;
	passphrase: string | undefined;
	root: string;
	manifest: Manifest;
	chats: ChatRow[];
	/** Percakapan subagent yang perlu ditulis: belum ada di sini, atau di sini baru sebagian. */
	agents: FileRow[];
	/** Subagent buatan sendiri yang belum ada di sini. Yang bernama sama tidak pernah ditimpa. */
	kinds: { row: FileRow; raw: Buffer }[];
	inboxes: FileRow[];
	memory: { row: FileRow; text: string }[];
	stores: { row: FileRow; data: any; raw: Buffer }[];
	keys: { row: FileRow; raw: Buffer }[];
	checkpoints: FileRow[];
}

const idFrom = (path: string): string => /_([^_]+)\.jsonl$/.exec(path)?.[1] ?? basename(path, ".jsonl");

/** Chat yang masih ditulis bisa berakhir dengan baris yang belum selesai; itu bukan rusak. */
function readLocal(file: string): Session | null {
	const text = readFileSync(file, "utf8");
	for (const t of [text, text.slice(0, text.lastIndexOf("\n") + 1)]) {
		try {
			return parseSession(t);
		} catch {}
	}
	return null;
}

const tryParse = (b: Buffer): Session | null => {
	try {
		return parseSession(b.toString("utf8"));
	} catch {
		return null;
	}
};

/** Berkas chat di mesin ini menurut id-nya. Chat yang sama bisa berada di folder lain setelah dipetakan. */
function localChats(root: string): Map<string, string> {
	const out = new Map<string, string>();
	const base = join(root, "agent", "sessions");
	for (const d of existsSync(base) ? readdirSync(base, { withFileTypes: true }) : []) {
		if (!d.isDirectory()) continue;
		for (const f of readdirSync(join(base, d.name))) if (f.endsWith(".jsonl")) out.set(idFrom(f), join(base, d.name, f));
	}
	return out;
}

/** Membaca dan memeriksa seluruh cadangan tanpa menulis apa pun. Berkas yang rusak atau tidak dikenal melempar [BackupError]. */
export async function study(file: string, root: string, passphrase?: string): Promise<Study> {
	const have = localChats(root);
	const s: Omit<Study, "manifest"> = { file, passphrase, root, chats: [], agents: [], kinds: [], inboxes: [], memory: [], stores: [], keys: [], checkpoints: [] };
	const seen = new Set<string>();
	const manifest = await readArchive(file, passphrase, (row, data) => {
		const part = partOf(row.path);
		if (part === null || seen.has(row.path)) throw new BackupError("damaged", row.path);
		seen.add(row.path);
		if (part === "chat") s.chats.push(judge(row, data, have.get(idFrom(row.path)) ?? null));
		else if (part === "agent") {
			if (partial(join(root, row.path), data)) s.agents.push(row);
		} else if (part === "kind") {
			if (!existsSync(join(root, row.path))) s.kinds.push({ row, raw: data });
		} else if (part === "inbox") s.inboxes.push(row);
		else if (part === "memory") s.memory.push({ row, text: data.toString("utf8") });
		else if (part === "checkpoint") s.checkpoints.push(row);
		else if (part === "keys") s.keys.push({ row, raw: data });
		else {
			let v: unknown;
			try {
				v = JSON.parse(data.toString("utf8"));
			} catch {
				throw new BackupError("damaged", row.path);
			}
			s.stores.push({ row, data: v, raw: data });
		}
	});
	// Griphub tidak pernah menulis kunci tanpa enkripsi, jadi berkas seperti itu bukan buatannya.
	if (s.keys.length && !(await sealed(file))) throw new BackupError("damaged", "plain keys");
	return { ...s, manifest };
}

/** Berkasnya hanya pernah ditambah di belakang, jadi yang di sini belum lengkap bila ia awalan dari yang di cadangan. */
function partial(file: string, data: Buffer): boolean {
	if (!existsSync(file)) return true;
	const here = readFileSync(file);
	return here.length < data.length && data.subarray(0, here.length).equals(here);
}

function judge(row: FileRow, data: Buffer, here: string | null): ChatRow {
	const there = tryParse(data);
	const cwd = there?.header.cwd ?? "";
	const base = { row, cwd, title: (there && (nameOf(there) ?? firstUserText(there))) ?? "", here, extra: 0 };
	if (!here) return { ...base, state: "add" };
	if (!there || readFileSync(here).equals(data)) return { ...base, state: "same" };
	const local = readLocal(here);
	if (!local) return { ...base, state: "broken" };
	if (relation(local, there) !== "behind") return { ...base, state: "same" };
	const messages = (x: Session) => x.entries.filter((e) => e.type === "message").length;
	return { ...base, state: "longer", extra: messages(there) - messages(local) };
}

// --- folder ---------------------------------------------------------------------------------------------------------

const inside = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);

export interface Mapping {
	/** Folder di cadangan → folder di mesin ini. Hanya yang berubah. */
	to: Map<string, string>;
	/** Tidak ada di sini, dan tidak ada tebakan yang pasti. */
	missing: string[];
}

/**
 * Mencari folder proyek di mesin ini: yang disebut pengguna, lalu yang memang ada, lalu proyek git yang sama yang pernah
 * dikenal di sini, lalu letak yang sama di folder home yang baru.
 */
export function mapFolders(m: Manifest, asked: [string, string][], root: string, home = homedir()): Mapping {
	const known = readProjectMap(join(root, "link", "projects.json"));
	const out: Mapping = { to: new Map(), missing: [] };
	for (const p of m.projects) {
		const named = asked.filter(([from]) => inside(p.folder, from)).sort((a, b) => b[0].length - a[0].length)[0];
		if (named) {
			out.to.set(p.folder, named[1] + p.folder.slice(named[0].length));
			continue;
		}
		if (existsSync(p.folder)) continue;
		const same = p.key.startsWith("git:") ? known[p.key] : undefined;
		if (same && existsSync(same)) out.to.set(p.folder, same);
		else if (m.home !== home && m.home.length > 1 && inside(p.folder, m.home)) out.to.set(p.folder, home + p.folder.slice(m.home.length));
		else out.missing.push(p.folder);
	}
	return out;
}

const checkpointDir = (project: string) => createHash("sha256").update(project).digest("hex").slice(0, 16);

/** Nama berkas yang bergantung pada folder proyek ikut berganti: ingatan proyek dan titik simpan. */
function renamed(path: string, map: Mapping, root: string): string {
	for (const [from, to] of map.to) {
		const memory = basename(memoryFiles(root, from).project);
		if (path === `memory/proyek/${memory}`) return `memory/proyek/${basename(memoryFiles(root, to).project)}`;
		if (path.startsWith(`checkpoints/${checkpointDir(from)}/`)) return `checkpoints/${checkpointDir(to)}/${path.split("/").slice(2).join("/")}`;
	}
	return path;
}

// --- menggabungkan --------------------------------------------------------------------------------------------------

const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const brief = (v: unknown): string => {
	const s = typeof v === "string" ? v || '""' : JSON.stringify(v) ?? "";
	return s.length > 60 ? `${s.slice(0, 59)}…` : s;
};

type Read = { kind: "missing" | "bad" } | { kind: "newer" | "ok"; value: any };

function readJson(file: string): Read {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
		throw e;
	}
	try {
		const v = JSON.parse(text);
		if (!isObject(v)) return { kind: "bad" };
		if (basename(file) === "mcp.json") return isObject(v.mcpServers) ? { kind: "ok", value: v } : { kind: "bad" };
		if (typeof v.version !== "number" || !isObject(v.data)) return { kind: "bad" };
		return { kind: v.version > 1 ? "newer" : "ok", value: v };
	} catch {
		return { kind: "bad" };
	}
}

interface Merged {
	value: any;
	/** Yang ditambahkan. */
	added: number;
	conflicts: Conflict[];
	/** Isi di mesin ini tidak bisa dibaca, jadi diganti. */
	repair: boolean;
	changed: boolean;
}

type Decide = (id: string) => Side;

/** Kunci proyek di izin, kepercayaan, dan persetujuan ikut pindah folder. Semuanya terikat pada isi, bukan hanya letaknya. */
const rekey = (data: Record<string, unknown>, map: Mapping) => Object.fromEntries(Object.entries(data).map(([k, v]) => [map.to.get(k) ?? k, v]));

function mergeStore(name: string, local: Read, theirs: any, map: Mapping, decide: Decide): Merged {
	const out: Merged = { value: theirs, added: 0, conflicts: [], repair: false, changed: true };
	const keyed = ["permissions.json", "trust.json", "mcp-allowed.json", "tests.json"].includes(name);
	const data = name === "mcp.json" ? theirs.mcpServers : keyed ? rekey(theirs.data, map) : theirs.data;
	if (!("value" in local)) {
		out.value = keyed && map.to.size ? { ...theirs, data } : theirs;
		out.repair = local.kind === "bad";
		out.added = name === "chats.json" ? Object.keys(data.names ?? {}).length + (data.pinned ?? []).length : Object.keys(data).length;
		return out;
	}
	const now = local.value;
	if (local.kind === "newer") {
		out.conflicts.push({ id: `newer:${name}`, kind: "newer", label: name, local: "", backup: "" });
		if (decide(`newer:${name}`) === "local") return { ...out, value: now, changed: false };
		return { ...out, repair: true };
	}
	if (name === "mcp.json") {
		const servers = { ...now.mcpServers };
		// Token di cadangan sudah diganti nama variabel; server yang sama jangan dianggap berbeda karena itu.
		const bare = cleanMcp(now, new Masker([], () => ""), { count: 0, kinds: new Set() }).mcpServers;
		for (const [k, v] of Object.entries(data)) {
			if (!Object.hasOwn(servers, k)) {
				servers[k] = v;
				out.added++;
			} else if (!same(servers[k], v) && !same(bare[k], v)) {
				out.conflicts.push({ id: `mcp:${k}`, kind: "mcp", label: k, local: brief(bare[k]), backup: brief(v) });
				if (decide(`mcp:${k}`) === "backup") servers[k] = v;
			}
		}
		out.value = { ...now, mcpServers: servers };
	} else if (name === "settings.json") {
		const next = { ...now.data };
		for (const [k, v] of Object.entries(data)) {
			if (!Object.hasOwn(VALID, k) || !VALID[k as keyof typeof VALID](v)) continue;
			if (Object.hasOwn(next, k) ? same(next[k], v) : k === "baseUrl" && v === "") continue;
			// Alamat API menentukan ke mana chat dikirim, jadi ditanyakan juga saat di sini belum diatur.
			if (!Object.hasOwn(next, k) && k !== "baseUrl") {
				next[k] = v;
				out.added++;
				continue;
			}
			out.conflicts.push({ id: `setting:${k}`, kind: "setting", label: k, local: brief(next[k] ?? "GripHub"), backup: brief(v) });
			if (decide(`setting:${k}`) === "backup") next[k] = v;
		}
		out.value = { ...now, data: next };
	} else if (name === "chats.json") {
		const mine = now.data;
		const names = { ...(isObject(data.names) ? data.names : {}), ...mine.names };
		const pinned = [...new Set([...(mine.pinned ?? []), ...(Array.isArray(data.pinned) ? data.pinned : [])])];
		out.added = Object.keys(names).length - Object.keys(mine.names ?? {}).length + pinned.length - (mine.pinned ?? []).length;
		out.value = { ...now, data: { ...mine, names, pinned } };
	} else {
		const next = { ...now.data };
		for (const [k, v] of Object.entries(data)) {
			if (!Object.hasOwn(next, k)) {
				next[k] = v;
				out.added += Array.isArray(v) ? v.length : 1;
			} else if (Array.isArray(v) && Array.isArray(next[k])) {
				const bare = (r: any) => (isObject(r) ? { ...r, createdAt: undefined } : r);
				const extra = v.filter((r) => !next[k].some((x: any) => same(bare(x), bare(r))));
				next[k] = [...next[k], ...extra];
				out.added += extra.length;
			}
		}
		out.value = { ...now, data: next };
	}
	out.changed = !same(out.value, now);
	return out;
}

const FACT = /^\s*[-*]\s+(.+?)\s*$/;
const facts = (text: string) => text.split(/\r?\n/).flatMap((l) => FACT.exec(l)?.[1] ?? []);
const plain = (f: string) => f.toLowerCase().replace(/[\s.]+$/, "");

/** Fakta di [theirs] yang belum ada di [mine]. */
function newFacts(mine: string, theirs: string): string[] {
	const have = new Set(facts(mine).map(plain));
	return facts(theirs).filter((f) => !have.has(plain(f)) && have.add(plain(f)));
}

const readText = (file: string): string | null => {
	try {
		return readFileSync(file, "utf8");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw e;
	}
};

/** Isi kunci di sini berbeda, belum ada, atau sama. */
function keyState(root: string, path: string, raw: Buffer): "add" | "same" | "differs" {
	if (path === "credentials.json") {
		const mine = loadKey(join(root, path), {}, systemKeychain());
		if (mine === null) return "add";
		return mine !== "locked" && JSON.parse(raw.toString("utf8")).key === mine.key ? "same" : "differs";
	}
	const mine = readText(join(root, path));
	if (mine === null) return "add";
	try {
		return same(JSON.parse(mine), JSON.parse(raw.toString("utf8"))) ? "same" : "differs";
	} catch {
		return "differs";
	}
}

// --- rencana --------------------------------------------------------------------------------------------------------

export interface Plan {
	chats: { add: number; same: number; longer: ChatRow[]; broken: ChatRow[]; moved: number };
	facts: number;
	/** Nama subagent buatan sendiri yang akan ditambahkan. */
	kinds: string[];
	stores: { name: string; added: number; repair: boolean }[];
	/** Server MCP yang akan ditambahkan, beserta perintahnya: setelah dipulihkan, semuanya bisa dijalankan. */
	servers: { name: string; what: string }[];
	/** Alamat API yang mulai dipakai setelah dipulihkan. Yang menggantikan alamat lain ada di [conflicts]. */
	endpoint: string | null;
	keys: string[];
	checkpoints: number;
	conflicts: Conflict[];
	map: Mapping;
	/** Benar bila tidak ada yang perlu ditulis. */
	nothing: boolean;
}

const target = (s: Study, path: string, map: Mapping) => join(s.root, renamed(path, map, s.root));

export function plan(s: Study, map: Mapping): Plan {
	const conflicts: Conflict[] = [];
	const count = (state: ChatState) => s.chats.filter((c) => c.state === state);
	const stores: Plan["stores"] = [];
	const servers: Plan["servers"] = [];
	let endpoint: string | null = null;
	for (const c of count("longer")) conflicts.push({ id: `chat:${c.row.path}`, kind: "chat", label: c.title || idFrom(c.row.path), local: "", backup: String(c.extra) });
	for (const st of s.stores) {
		const local = readJson(join(s.root, st.row.path));
		const m = mergeStore(st.row.path, local, st.data, map, () => "local");
		conflicts.push(...m.conflicts);
		if (st.row.path === "settings.json" && m.changed) {
			const next = m.value.data.baseUrl;
			if (next && (local.kind !== "ok" || local.value.data.baseUrl !== next)) endpoint = brief(next);
		}
		if (m.changed) stores.push({ name: st.row.path, added: m.added, repair: m.repair });
		if (st.row.path === "mcp.json" && m.changed) {
			const had = local.kind === "ok" ? local.value.mcpServers : {};
			for (const [name, v] of Object.entries<any>(st.data.mcpServers)) if (!Object.hasOwn(had, name)) servers.push({ name, what: brief(v?.url ?? [v?.command, ...(Array.isArray(v?.args) ? v.args : [])].join(" ")) });
		}
	}
	const keys: string[] = [];
	for (const k of s.keys) {
		const state = keyState(s.root, k.row.path, k.raw);
		if (state === "add") keys.push(k.row.path);
		else if (state === "differs") conflicts.push({ id: `key:${k.row.path}`, kind: "key", label: k.row.path, local: "", backup: "" });
	}
	const factCount = s.memory.reduce((n, m) => n + newFacts(readText(target(s, m.row.path, map)) ?? "", m.text).length, 0);
	const files = s.memory.filter((m) => readText(target(s, m.row.path, map)) === null).length;
	const checkpoints = s.checkpoints.filter((c) => !existsSync(target(s, c.path, map))).length;
	const inboxes = s.inboxes.filter((c) => !existsSync(join(s.root, c.path))).length;
	const [add, broken] = [count("add"), count("broken")];
	return {
		chats: { add: add.length, same: count("same").length, longer: count("longer"), broken, moved: add.filter((c) => map.to.has(c.cwd)).length },
		facts: factCount, kinds: s.kinds.map((k) => basename(k.row.path, ".md")), stores, servers, endpoint, keys, checkpoints, conflicts, map,
		nothing: !add.length && !broken.length && !factCount && !files && !stores.length && !keys.length && !checkpoints && !inboxes && !s.agents.length && !s.kinds.length && !conflicts.length,
	};
}

// --- menulis --------------------------------------------------------------------------------------------------------

export interface Applied {
	chats: number;
	replaced: number;
	facts: number;
	kinds: number;
	settings: number;
	keys: number;
	checkpoints: number;
	/** Folder tempat isi lama disimpan, bila ada yang diganti. */
	aside: string | null;
}

export interface ApplyOptions {
	/** Bawaannya yang di sini tetap. */
	decide?: Decide;
	from: string;
	to: string;
	now?: Date;
}

export async function apply(s: Study, map: Mapping, o: ApplyOptions): Promise<Applied> {
	const decide = o.decide ?? (() => "local");
	const done: Applied = { chats: 0, replaced: 0, facts: 0, kinds: 0, settings: 0, keys: 0, checkpoints: 0, aside: null };
	const aside = join(s.root, "backup", "diganti", (o.now ?? new Date()).toISOString().replace(/[:.]/g, "-"));
	const keep = (file: string) => {
		const to = join(aside, file.slice(s.root.length + 1));
		mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
		copyFileSync(file, to);
		done.aside = aside;
	};
	const put = (file: string, data: string | Buffer, mtime?: number) => {
		atomicWrite(file, data);
		if (mtime) utimesSync(file, mtime, mtime);
	};
	const chats = new Map(s.chats.map((c) => [c.row.path, c]));
	const agent = dataPaths(s.root).agent;

	// Chat dan titik simpan bisa besar, jadi dibaca lagi dari berkasnya; sidiknya diperiksa ulang di sana.
	await readArchive(s.file, s.passphrase, async (row, data) => {
		const part = partOf(row.path);
		if (part === "chat") {
			const c = chats.get(row.path);
			if (!c || c.row.sha256 !== row.sha256) throw new BackupError("changing", row.path);
			if (c.state === "same" || (c.state === "longer" && decide(`chat:${row.path}`) === "local")) return;
			if (c.here) {
				await withLock(c.here, () => {
					keep(c.here!);
					// Folder kerjanya tetap yang di sini: chat ini mungkin sudah dipetakan sebelumnya.
					const there = tryParse(data);
					const mine = readLocal(c.here!);
					put(c.here!, there && mine && mine.header.cwd !== there.header.cwd ? serialize({ ...there, header: { ...there.header, cwd: mine.header.cwd } }) : data, row.mtime);
				});
				done.replaced++;
				return;
			}
			const to = map.to.get(c.cwd);
			const session = to === undefined ? null : tryParse(data);
			const moved = session && !tooNew(session) && !tooOld(session) ? relocate(session, { cwd: to!, note: { from: o.from, to: o.to, oldCwd: c.cwd, newCwd: to!, leftBehind: [] } }) : null;
			const file = moved ? sessionPath(agent, moved) : join(s.root, row.path);
			if (existsSync(file)) return;
			put(file, moved ? serialize(moved) : data, row.mtime);
			done.chats++;
		} else if (part === "checkpoint") {
			const file = target(s, row.path, map);
			if (existsSync(file)) return;
			put(file, data, row.mtime);
			done.checkpoints++;
		} else if (part === "agent") {
			const file = join(s.root, row.path);
			if (partial(file, data)) put(file, data, row.mtime);
		} else if (part === "inbox") {
			const file = join(s.root, row.path);
			if (!existsSync(file)) put(file, data, row.mtime);
		}
	});

	for (const m of s.memory) {
		const file = target(s, m.row.path, map);
		await withLock(file, () => {
			const now = readText(file);
			if (now === null) {
				put(file, m.text);
				done.facts += facts(m.text).length;
				return;
			}
			const extra = newFacts(now, m.text);
			if (!extra.length) return;
			put(file, `${now.replace(/\n*$/, "")}\n${extra.map((f) => `- ${f}\n`).join("")}`);
			done.facts += extra.length;
		});
	}
	for (const k of s.kinds) {
		const file = join(s.root, k.row.path);
		if (existsSync(file)) continue;
		put(file, k.raw, k.row.mtime);
		done.kinds++;
	}
	for (const st of s.stores) {
		const file = join(s.root, st.row.path);
		await withLock(file, () => {
			const local = readJson(file);
			const m = mergeStore(st.row.path, local, st.data, map, decide);
			if (!m.changed) return;
			if (local.kind !== "missing") keep(file);
			put(file, local.kind === "missing" && m.value === st.data ? st.raw : `${JSON.stringify(m.value, null, 2)}\n`);
			done.settings++;
		});
	}
	for (const k of s.keys) {
		const state = keyState(s.root, k.row.path, k.raw);
		if (state === "same" || (state === "differs" && decide(`key:${k.row.path}`) === "local")) continue;
		const file = join(s.root, k.row.path);
		// Kunci lama yang diganti tidak disalin ke mana pun, sama seperti saat `griphub login`.
		if (k.row.path === "credentials.json") storeKey(file, JSON.parse(k.raw.toString("utf8")).key);
		else put(file, k.raw);
		done.keys++;
	}
	return done;
}

export const mtimeOf = (file: string): number => statSync(file).mtimeMs;
