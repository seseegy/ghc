/**
 * Kepercayaan folder. Skill, subagent, dan setelan dari repo baru dipakai setelah pengguna setuju, dan persetujuannya terikat pada
 * isi: berkas yang berubah ditanyakan lagi. Server MCP proyek baru dijalankan setelah itu. Hook dan ekstensi proyek tidak
 * pernah dimuat, dipercaya atau tidak; keberadaannya hanya disebutkan.
 */

import { createHash, randomBytes } from "node:crypto";
import { accessSync, constants, type Dirent, existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describeMcp, mcpVariables, PROJECT_MCP_FILES, readMcpFile } from "./mcp.ts";
import { FOLDER_KINDS, type FoundKinds, folderKindsDir, folderKindsInside, type AgentKind, kindFiles, type KindProblem, readKinds } from "./kinds.ts";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

export type TrustKind = "skill" | "settings" | "mcp" | "agent" | "unused";

export interface TrustItem {
	kind: TrustKind;
	/** Relatif ke proyek. */
	path: string;
	/** Untuk server MCP: perintah atau alamatnya, dan variabel environment yang dimintanya. */
	detail?: string;
	variables?: string[];
	/** Untuk subagent: isinya, atau kenapa berkasnya tidak dipakai. */
	agent?: AgentKind;
	problem?: KindProblem;
}

export interface TrustContent {
	items: TrustItem[];
	/** Folder skill yang dimuat bila dipercaya. */
	skillDirs: string[];
	/** Berkas konfigurasi MCP yang dibaca bila dipercaya. */
	mcpFiles: string[];
	/** Subagent dari proyek ini, dipakai bila dipercaya. */
	agents: FoundKinds;
	hash: string;
}

const SKILL_DIRS = [".agents/skills", ".griphub-code/skills"];
/** Bisa menjalankan kode di alat lain; ghc menyebutkannya supaya jelas bahwa ini tidak dipakai. */
const UNUSED = [".griphub-code/extensions", ".griphub-code/hooks", ".pi"];
/** Berkas yang isinya ikut sidik; sesudahnya hanya ukuran dan waktunya, supaya folder skill yang besar tetap cepat dibuka. */
const MAX_FILES = 500;
/** Lebih dari ini, sidiknya tidak lengkap dan dianggap selalu berubah. */
const MAX_WALK = 20_000;

/**
 * Semua berkas di [dir], termasuk lewat folder symlink: pi memuat skill dari sana juga. Folder yang sudah dikunjungi
 * tidak dikunjungi lagi, supaya symlink yang melingkar tidak membuatnya berputar.
 *
 * `locked`: folder yang tidak bisa dimasuki akun ini. pi juga tidak bisa memuat apa pun dari sana, jadi cukup letaknya
 * yang ikut sidik; begitu kuncinya dibuka, isinya ikut dan sidiknya berubah.
 */
function filesIn(dir: string): { files: string[]; locked: string[]; complete: boolean } {
	const out: string[] = [];
	const locked: string[] = [];
	let complete = true;
	const queue = [dir];
	const seen = new Set<string>();
	while (queue.length) {
		const at = queue.shift()!;
		let entries: Dirent[];
		try {
			const real = realpathSync(at);
			if (seen.has(real)) continue;
			seen.add(real);
			// Bisa didaftar tetapi tidak bisa dimasuki: berkas di dalamnya tidak bisa dibaca siapa pun lewat akun ini.
			accessSync(at, constants.X_OK);
			entries = readdirSync(at, { withFileTypes: true });
		} catch {
			// Selain itu (bisa dimasuki tetapi tidak bisa didaftar, atau galat lain), isinya mungkin terpakai tanpa terlihat di sini.
			if (canEnter(at)) complete = false;
			else locked.push(at);
			continue;
		}
		for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
			const p = join(at, e.name);
			if (e.isDirectory() || (e.isSymbolicLink() && isDirectory(p))) queue.push(p);
			else out.push(p);
			if (out.length + queue.length > MAX_WALK) return { files: out, locked, complete: false };
		}
	}
	return { files: out, locked, complete };
}

/** Hanya "tidak boleh" yang berarti terkunci; galat lain (berkas hilang, terlalu banyak berkas terbuka) tidak memastikan apa pun. */
function canEnter(dir: string): boolean {
	try {
		accessSync(dir, constants.X_OK);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code !== "EACCES";
	}
}

function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/** null bila folder tidak berisi apa pun yang butuh kepercayaan. */
export function trustContent(project: string): TrustContent | null {
	const hash = createHash("sha256");
	const items: TrustItem[] = [];
	const skillDirs: string[] = [];
	const root = realpathSync(project);
	let added = 0;
	const add = (file: string) => {
		const st = lstatSync(file);
		const link = st.isSymbolicLink();
		hash.update(`${relative(project, file)}\0${link ? `link ${safeLink(file)}` : st.mode & 0o111}\0`);
		if (!link && !st.isFile()) return;
		if (++added <= MAX_FILES) return void hash.update(existsSync(file) ? safeRead(file) : "");
		const real = safeStat(file);
		hash.update(real ? `${real.size}\0${real.mtimeMs}\0` : "missing\0");
	};
	const settings = join(project, ".griphub-code", "settings.json");
	if (existsSync(settings)) {
		items.push({ kind: "settings", path: ".griphub-code/settings.json" });
		add(settings);
	}
	const mcpFiles: string[] = [];
	for (const m of PROJECT_MCP_FILES) {
		const file = join(project, m);
		if (!existsSync(file)) continue;
		const { entries } = readMcpFile(file, "project");
		if (!entries.length) continue;
		mcpFiles.push(file);
		for (const e of entries) items.push({ kind: "mcp", path: `${m}: ${e.name}`, detail: describeMcp(e.raw), variables: mcpVariables(e.raw) });
		add(file);
	}
	for (const d of SKILL_DIRS) {
		const dir = join(project, d);
		if (!existsSync(dir)) continue;
		// Symlink ke luar proyek bisa berubah tanpa terlihat di repo.
		const real = realpathSync(dir);
		if (real !== root && !real.startsWith(root + sep)) continue;
		const { files, locked, complete } = filesIn(dir);
		// Sidik yang tidak lengkap tidak bisa menjanjikan apa pun: ditanyakan setiap kali dibuka.
		if (!complete) hash.update(randomBytes(16));
		// Diawali `/`, jadi tidak bisa tertukar dengan berkas: letak berkas selalu relatif ke proyek.
		for (const f of locked) hash.update(`/locked\0${relative(project, f)}\0`);
		const skills = files.filter((f) => /(?:^|[\\/])SKILL\.md$/i.test(f) || relative(dir, f).split(sep).length === 1);
		if (!skills.length) continue;
		skillDirs.push(dir);
		for (const f of skills) items.push({ kind: "skill", path: relative(project, f) });
		for (const f of files) add(f);
	}
	const agents: FoundKinds = folderKindsInside(project) ? readKinds(folderKindsDir(project), "folder") : { kinds: [], bad: [] };
	if (agents.kinds.length || agents.bad.length) {
		for (const k of agents.kinds) items.push({ kind: "agent", path: `${FOLDER_KINDS}/${k.id}.md`, agent: k });
		for (const b of agents.bad) items.push({ kind: "agent", path: `${FOLDER_KINDS}/${b.id}.md`, problem: b.problem });
		for (const f of kindFiles(folderKindsDir(project))) add(join(folderKindsDir(project), f));
	}
	for (const u of UNUSED) if (existsSync(join(project, u))) items.push({ kind: "unused", path: u });
	return items.some((i) => i.kind !== "unused") ? { items, skillDirs, mcpFiles, agents, hash: hash.digest("hex") } : null;
}

function safeLink(file: string): string {
	try {
		return readlinkSync(file);
	} catch {
		return "";
	}
}

function safeStat(file: string): import("node:fs").Stats | null {
	try {
		return statSync(file);
	} catch {
		return null;
	}
}

function safeRead(file: string): Buffer | string {
	try {
		return readFileSync(file);
	} catch {
		return "";
	}
}

type TrustFile = Record<string, { hash: string; trusted: boolean; at: number }>;

const store = (file: string): StoreSpec<TrustFile> => ({ file, version: 1, empty: () => ({}), valid: (v) => isObject(v) && Object.values(v).every((x: any) => typeof x?.hash === "string") });

/** `changed`: pernah diputuskan, tetapi isinya sudah lain. */
export function trustState(file: string, project: string, content: TrustContent | null): "none" | "trusted" | "declined" | "changed" | "unknown" {
	if (!content) return "none";
	const saved = readStore(store(file))[project];
	if (!saved) return "unknown";
	if (saved.hash !== content.hash) return "changed";
	return saved.trusted ? "trusted" : "declined";
}

export async function setTrust(file: string, project: string, content: TrustContent, trusted: boolean): Promise<void> {
	await updateStore(store(file), (all) => ({ ...all, [project]: { hash: content.hash, trusted, at: Date.now() } }));
}
