/**
 * Kepercayaan folder. Skill dan setelan dari repo baru dipakai setelah pengguna setuju, dan persetujuannya terikat pada
 * isi: berkas yang berubah ditanyakan lagi. Server MCP proyek baru dijalankan setelah itu. Hook dan ekstensi proyek tidak
 * pernah dimuat, dipercaya atau tidak; keberadaannya hanya disebutkan.
 */

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describeMcp, mcpVariables, PROJECT_MCP_FILES, readMcpFile } from "./mcp.ts";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

export type TrustKind = "skill" | "settings" | "mcp" | "unused";

export interface TrustItem {
	kind: TrustKind;
	/** Relatif ke proyek. */
	path: string;
	/** Untuk server MCP: perintah atau alamatnya, dan variabel environment yang dimintanya. */
	detail?: string;
	variables?: string[];
}

export interface TrustContent {
	items: TrustItem[];
	/** Folder skill yang dimuat bila dipercaya. */
	skillDirs: string[];
	/** Berkas konfigurasi MCP yang dibaca bila dipercaya. */
	mcpFiles: string[];
	hash: string;
}

const SKILL_DIRS = [".agents/skills", ".griphub-code/skills"];
/** Bisa menjalankan kode di alat lain; ghc menyebutkannya supaya jelas bahwa ini tidak dipakai. */
const UNUSED = [".griphub-code/extensions", ".griphub-code/hooks", ".pi"];
const MAX_FILES = 500;

function filesIn(dir: string): string[] {
	const out: string[] = [];
	const queue = [dir];
	while (queue.length && out.length < MAX_FILES) {
		const at = queue.shift()!;
		for (const e of readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
			const p = join(at, e.name);
			if (e.isDirectory()) queue.push(p);
			else out.push(p);
		}
	}
	return out;
}

/** null bila folder tidak berisi apa pun yang butuh kepercayaan. */
export function trustContent(project: string): TrustContent | null {
	const hash = createHash("sha256");
	const items: TrustItem[] = [];
	const skillDirs: string[] = [];
	const root = realpathSync(project);
	const add = (file: string) => {
		const st = lstatSync(file);
		hash.update(`${relative(project, file)}\0${st.isSymbolicLink() ? "link" : st.mode & 0o111}\0`);
		if (st.isSymbolicLink() || st.isFile()) hash.update(existsSync(file) && !st.isDirectory() ? safeRead(file) : "");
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
		const files = filesIn(dir);
		const skills = files.filter((f) => /(?:^|[\\/])SKILL\.md$/i.test(f) || relative(dir, f).split(sep).length === 1);
		if (!skills.length) continue;
		skillDirs.push(dir);
		for (const f of skills) items.push({ kind: "skill", path: relative(project, f) });
		for (const f of files) add(f);
	}
	for (const u of UNUSED) if (existsSync(join(project, u))) items.push({ kind: "unused", path: u });
	return items.some((i) => i.kind !== "unused") ? { items, skillDirs, mcpFiles, hash: hash.digest("hex") } : null;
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
