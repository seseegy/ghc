/** Konfigurasi MCP: di mana dibaca, apa yang boleh diteruskan ke server, dan bagaimana persetujuannya diikat. */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

export type McpOrigin = "user" | "project";

export interface McpEntry {
	name: string;
	origin: McpOrigin;
	file: string;
	raw: Record<string, unknown>;
	/** Sidik isi konfigurasinya. */
	hash: string;
}

export const PROJECT_MCP_FILES = [".mcp.json", ".griphub-code/mcp.json"];
export const userMcpFile = (dataDir: string): string => join(dataDir, "mcp.json");

const NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** `problem` diisi bila berkasnya ada tetapi tidak bisa dibaca. */
export function readMcpFile(file: string, origin: McpOrigin): { entries: McpEntry[]; problem: string | null } {
	let raw: any;
	try {
		if (statSync(file).size > 1024 * 1024) return { entries: [], problem: "too large" };
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch (e) {
		return { entries: [], problem: (e as NodeJS.ErrnoException).code === "ENOENT" ? null : "not valid JSON" };
	}
	const servers = isObject(raw?.mcpServers) ? (raw.mcpServers as Record<string, unknown>) : null;
	if (!servers) return { entries: [], problem: "mcpServers is missing" };
	const entries: McpEntry[] = [];
	let problem: string | null = null;
	for (const [name, v] of Object.entries(servers)) {
		if (!NAME.test(name) || !isObject(v)) problem = `invalid server "${name.slice(0, 40)}"`;
		else entries.push({ name, origin, file, raw: v, hash: createHash("sha256").update(JSON.stringify([name, v])).digest("hex").slice(0, 24) });
	}
	return { entries, problem };
}

/** Yang dijalankan atau dihubungi, dalam satu baris; dipakai di kartu kepercayaan. */
export function describeMcp(raw: Record<string, unknown>): string {
	if (typeof raw.url === "string") return raw.url;
	const args = Array.isArray(raw.args) ? raw.args.map(String) : [];
	return [String(raw.command ?? "?"), ...args].map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(" ");
}

/** Nama variabel environment yang diminta konfigurasi. */
export function mcpVariables(raw: Record<string, unknown>): string[] {
	return [...new Set([...JSON.stringify([raw.env, raw.headers, raw.args, raw.url, raw.command]).matchAll(/\$\{(\w+)(?::-[^}]*)?\}/g)].map((m) => m[1]!))];
}

/** Hanya yang dibutuhkan program supaya bisa jalan. Token, kunci, dan nama akun tidak ikut. */
const PASSED = /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_\w+|TERM|TZ|TMPDIR|TMP|TEMP|PWD|XDG_\w+|NODE_EXTRA_CA_CERTS|SSL_CERT_(?:FILE|DIR)|(?:HTTPS?|NO|ALL)_PROXY|NVM_DIR|VOLTA_HOME|PNPM_HOME|BUN_INSTALL|PYENV_ROOT|JAVA_HOME|ANDROID_HOME|PREFIX)$/i;
const NEVER = /^(?:GRIPHUB_|PI_)/i;

export interface Expanded {
	value: string;
	missing: string[];
}

/** `${NAMA}` dan `${NAMA:-bawaan}`. Kunci GripHub tidak pernah bisa diminta. */
export function expandVariables(text: string, env: NodeJS.ProcessEnv): Expanded {
	const missing: string[] = [];
	const value = text.replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_all, name: string, fallback?: string) => {
		const v = NEVER.test(name) ? undefined : env[name];
		if (v !== undefined && v !== "") return v;
		if (fallback === undefined) missing.push(name);
		return fallback ?? "";
	});
	return { value, missing };
}

/** Environment untuk server lokal: daftar izin, ditambah yang ditulis di konfigurasinya. */
export function mcpEnv(raw: Record<string, unknown>, env: NodeJS.ProcessEnv): { env: Record<string, string>; missing: string[] } {
	const out: Record<string, string> = {};
	const missing: string[] = [];
	for (const [k, v] of Object.entries(env)) if (v !== undefined && PASSED.test(k)) out[k] = v;
	for (const [k, v] of Object.entries(isObject(raw.env) ? raw.env : {})) {
		if (NEVER.test(k)) continue;
		const e = expandVariables(String(v), env);
		out[k] = e.value;
		missing.push(...e.missing);
	}
	return { env: out, missing };
}

/** Menambah atau menghapus satu server; sisa berkasnya, termasuk yang tidak dikenal, tetap ada. */
export function editMcpFile(file: string, name: string, entry: Record<string, unknown> | null): void {
	if (!NAME.test(name)) throw new Error("invalid name");
	let raw: any = {};
	try {
		raw = JSON.parse(readFileSync(file, "utf8"));
	} catch (e) {
		// Berkas yang rusak tidak ditimpa: isinya mungkin masih bisa diselamatkan pengguna.
		if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("not valid JSON");
	}
	if (!isObject(raw)) throw new Error("not valid JSON");
	const servers: Record<string, unknown> = { ...(isObject(raw.mcpServers) ? raw.mcpServers : {}) };
	if (entry) servers[name] = entry;
	else delete servers[name];
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const temp = `${file}.${process.pid}.tmp`;
	writeFileSync(temp, `${JSON.stringify({ ...raw, mcpServers: servers }, null, 2)}\n`, { mode: 0o600 });
	renameSync(temp, file);
}

// --- "Selalu" per tool -----------------------------------------------------------------------------------------------

type Allowed = Record<string, string[]>;
const store = (file: string): StoreSpec<Allowed> => ({ file, version: 1, empty: () => ({}), valid: (v) => isObject(v) && Object.values(v).every((x) => Array.isArray(x)) });

/** Terikat pada konfigurasi server dan penjelasan tool-nya: server yang mengganti isi tool ditanyakan lagi. */
export const mcpToolKey = (entry: McpEntry, tool: { name: string; description?: string; inputSchema?: unknown }): string =>
	`${entry.name}/${tool.name}:${createHash("sha256").update(JSON.stringify([entry.hash, tool.name, tool.description ?? "", tool.inputSchema ?? null])).digest("hex").slice(0, 24)}`;

export const mcpAllowed = (file: string, project: string): Set<string> => new Set(readStore(store(file))[project] ?? []);

export async function allowMcpTool(file: string, project: string, key: string): Promise<void> {
	const tool = key.slice(0, key.lastIndexOf(":") + 1);
	await updateStore(store(file), (all) => ({ ...all, [project]: [...(all[project] ?? []).filter((k) => !k.startsWith(tool)), key] }));
}
