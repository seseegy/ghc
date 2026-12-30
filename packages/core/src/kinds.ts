/**
 * Subagent buatan sendiri: satu berkas Markdown per subagent. Kepalanya menyebut kapan dipakai, model, izin, dan batasnya;
 * isinya arahan untuk subagent itu.
 *
 *   ~/.griphub-code/agents/penerjemah.md          milik pengguna, di semua proyek
 *   <proyek>/.griphub-code/agents/penerjemah.md   dari proyek, setelah foldernya dipercaya
 *
 * Isinya hanya bisa mempersempit izin chat. Karena itu kepala yang tidak dikenali seluruhnya membuat berkasnya tidak
 * dipakai: `comands:` yang salah ketik tidak boleh diam-diam berarti "boleh semua".
 */

import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ruleProblem } from "./policy/rules.ts";
import { atomicWrite } from "./storage.ts";
import { plainText } from "./untrusted.ts";

export type KindFrom = "builtin" | "mine" | "folder";
export type KindProfile = "read" | "full";

export interface AgentKind {
	/** Nama berkasnya tanpa `.md`; dipakai agent utama untuk memanggilnya. */
	id: string;
	from: KindFrom;
	name: string;
	/** Kapan dipakai. */
	about: string;
	profile: KindProfile;
	/** `chat`: ikut chat. `hemat`: termurah yang sanggup. `pintar`: dipilih Router Pintar menurut tugasnya. Selain itu id model. */
	model: string;
	/** Bila ada isinya: hanya perintah ini yang boleh, selain yang hanya membaca. */
	commands: string[];
	/** Bila ada isinya: hanya berkas di folder ini yang boleh diubah. Relatif ke proyek. */
	paths: string[];
	/** Batas sendiri; null berarti ikut setelan. */
	credits: number | null;
	minutes: number | null;
	text: string;
}

export type KindDraft = Omit<AgentKind, "id" | "from">;
export type KindProblem = "unreadable" | "size" | "head" | "unknown_key" | "name" | "about" | "profile" | "model" | "commands" | "broad" | "paths" | "credits" | "minutes" | "text" | "many" | "id";

export class KindError extends Error {
	readonly problem: KindProblem;
	readonly detail: string;
	constructor(problem: KindProblem, detail = "") {
		super(`${problem}${detail ? `: ${detail}` : ""}`);
		this.problem = problem;
		this.detail = detail;
	}
}

export const MAX_KINDS = 20;
export const MAX_KIND_FILE = 32 * 1024;
export const MAX_ABOUT = 300;
export const MAX_KIND_TEXT = 20_000;
const MAX_LIST = 20;

/** Dipakai griphub sendiri. */
export const BUILTIN_KINDS = ["reader", "worker", "reviewer"] as const;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const kindId = (v: string): boolean => ID.test(v);

/** Id dari nama yang diketik: "Penulis Panduan" menjadi `penulis-panduan`. Kosong bila tidak ada huruf yang bisa dipakai. */
export const slugOf = (name: string): string => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

const MODELS: Record<string, string> = { chat: "chat", "ikut-chat": "chat", hemat: "hemat", saver: "hemat", cheap: "hemat", pintar: "pintar", smart: "pintar", auto: "pintar" };
const one = (v: string): string => plainText(v).replace(/\s+/g, " ").trim();

/** Memeriksa dan merapikan. Melempar [KindError] dengan bagian yang salah. */
export function checkKind(d: KindDraft): KindDraft {
	const name = one(d.name);
	if (!name || name.length > 60) throw new KindError("name", name.slice(0, 60));
	const about = one(d.about);
	if (!about || about.length > MAX_ABOUT) throw new KindError("about");
	if (d.profile !== "read" && d.profile !== "full") throw new KindError("profile", String(d.profile));
	const model = MODELS[d.model.toLowerCase()] ?? d.model;
	if (!/^[\w.:/@-]{1,120}$/.test(model)) throw new KindError("model", d.model);
	const commands = [...new Set(d.commands.map(one).filter(Boolean))];
	if (commands.length > MAX_LIST) throw new KindError("commands", String(commands.length));
	for (const c of commands) {
		// Satu perintah biasa; yang memuat operator tidak akan pernah cocok, jadi lebih baik dikatakan sekarang.
		if (c.length > 200 || /[;&|<>`$(){}\\"'\n]/.test(c)) throw new KindError("commands", c);
		if (ruleProblem(c.split(" "))) throw new KindError("broad", c);
	}
	const paths = [...new Set(d.paths.map((p) => one(p).replace(/^\.\/+/, "").replace(/\/+$/, "")).filter(Boolean))];
	if (paths.length > MAX_LIST) throw new KindError("paths", String(paths.length));
	for (const p of paths) if (p.length > 300 || /^[/~\\]|[*?[\]\\]/.test(p) || p.split("/").some((x) => x === ".." || x === "." || x === "")) throw new KindError("paths", p);
	if (paths.length && d.profile === "read") throw new KindError("paths", paths[0]);
	if (d.credits !== null && !(Number.isFinite(d.credits) && d.credits > 0 && d.credits <= 1_000_000)) throw new KindError("credits", String(d.credits));
	if (d.minutes !== null && !(Number.isInteger(d.minutes) && d.minutes > 0 && d.minutes <= 1_440)) throw new KindError("minutes", String(d.minutes));
	const text = plainText(d.text).trim();
	if (text.length > MAX_KIND_TEXT) throw new KindError("text");
	return { name, about, profile: d.profile, model, commands, paths, credits: d.credits, minutes: d.minutes, text };
}

const KEYS = new Set(["name", "description", "model", "profile", "commands", "paths", "credits", "minutes"]);

/** Nilai satu baris: polos, atau dalam tanda kutip. Komentar di belakang nilai polos dibuang seperti di YAML. */
function scalar(raw: string, key: string): string {
	const v = raw.trim();
	if (v.startsWith('"')) {
		const m = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(v);
		try {
			if (m) return String(JSON.parse(m[1]!));
		} catch {}
		throw new KindError("head", key);
	}
	if (v.startsWith("'")) {
		const m = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(v);
		if (!m) throw new KindError("head", key);
		return m[1]!.replaceAll("''", "'");
	}
	if (/^[|>&*!%@`{]/.test(v)) throw new KindError("head", key);
	return v.replace(/\s+#.*$/, "").trim();
}

/** Kepala berkas: subset YAML yang cukup untuk ini. Yang tidak dimengerti ditolak, tidak ditebak. */
function head(lines: string[]): Map<string, string | string[]> {
	const out = new Map<string, string | string[]>();
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (!line.trim() || /^\s*#/.test(line)) continue;
		const m = /^([A-Za-z][\w-]*):(?:\s+(.*)|\s*)$/.exec(line);
		if (!m) throw new KindError("head", line.trim().slice(0, 80));
		const key = m[1]!;
		if (!KEYS.has(key)) throw new KindError("unknown_key", key);
		if (out.has(key)) throw new KindError("head", key);
		const rest = (m[2] ?? "").trim();
		if (key !== "commands" && key !== "paths") {
			let v = scalar(rest, key);
			// Kalimat yang dilanjutkan di baris berikutnya dengan indentasi.
			while (!/^["']/.test(rest) && /^\s+\S/.test(lines[i + 1] ?? "") && !/^\s+#/.test(lines[i + 1]!)) v = `${v} ${lines[++i]!.trim()}`.trim();
			out.set(key, v);
			continue;
		}
		const items: string[] = [];
		if (rest.startsWith("[")) {
			const list = /^\[(.*)\]\s*(?:#.*)?$/.exec(rest);
			if (!list) throw new KindError("head", key);
			for (const x of list[1]!.split(",")) if (x.trim()) items.push(scalar(x, key));
		} else if (rest && !rest.startsWith("#")) throw new KindError("head", key);
		else for (let x; (x = /^\s*-(?:\s+(.*))?$/.exec(lines[i + 1] ?? "")) || (!lines[i + 1]?.trim() && i + 1 < lines.length); i++) if (x?.[1]?.trim()) items.push(scalar(x[1], key));
		// `commands:` tanpa isi bisa berarti "tidak ada" atau "belum diisi"; keduanya bukan "boleh semua".
		if (!items.length) throw new KindError(key as "commands" | "paths");
		out.set(key, items);
	}
	return out;
}

export function parseKind(raw: string, id: string, from: KindFrom): AgentKind {
	if (!kindId(id)) throw new KindError("id", id);
	const lines = raw.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").split("\n");
	if (lines[0]?.trim() !== "---") throw new KindError("head", "---");
	const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
	if (end < 0) throw new KindError("head", "---");
	const h = head(lines.slice(1, end));
	const text = (k: string): string | undefined => h.get(k) as string | undefined;
	const list = (k: string): string[] => (h.get(k) as string[] | undefined) ?? [];
	const amount = (k: "credits" | "minutes"): number | null => {
		const v = text(k);
		if (v === undefined) return null;
		if (!/^\d+(?:\.\d+)?$/.test(v)) throw new KindError(k, v);
		return Number(v);
	};
	const profile = text("profile") ?? "read";
	return {
		id, from,
		...checkKind({
			name: text("name") ?? id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()), about: text("description") ?? "", profile: profile as KindProfile, model: text("model") ?? (profile === "full" ? "chat" : "hemat"),
			commands: list("commands"), paths: list("paths"), credits: amount("credits"), minutes: amount("minutes"), text: lines.slice(end + 1).join("\n"),
		}),
	};
}

/** Nilai yang bisa dibaca lagi persis sama. */
const quoted = (v: string): string => (/^[\p{L}\p{N}(][^#"'\\]*$/u.test(v) && !/:\s|:$|\s$/.test(v) ? v : JSON.stringify(v));

export function writeKind(d: KindDraft): string {
	const k = checkKind(d);
	const list = (name: string, all: string[]) => (all.length ? [`${name}:`, ...all.map((x) => `  - ${quoted(x)}`)] : []);
	return [
		"---", `name: ${quoted(k.name)}`, `description: ${quoted(k.about)}`, `model: ${k.model}`, `profile: ${k.profile}`,
		...list("commands", k.commands), ...list("paths", k.paths),
		...(k.credits !== null ? [`credits: ${k.credits}`] : []), ...(k.minutes !== null ? [`minutes: ${k.minutes}`] : []),
		"---", "", ...(k.text ? [k.text, ""] : []),
	].join("\n");
}

export const myKindsDir = (dataDir: string): string => join(dataDir, "agents");
export const FOLDER_KINDS = ".griphub-code/agents";
export const folderKindsDir = (project: string): string => join(project, FOLDER_KINDS);

export interface BadKind {
	id: string;
	from: KindFrom;
	problem: KindProblem;
	detail: string;
}
export interface FoundKinds {
	kinds: AgentKind[];
	/** Berkas yang ada tetapi tidak dipakai, beserta sebabnya. */
	bad: BadKind[];
}

/** Berkas biasa, tidak lewat symlink, dan tidak lebih besar dari batasnya. */
function readSmall(file: string): string {
	let fd: number;
	try {
		fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	} catch {
		throw new KindError("unreadable");
	}
	try {
		const st = fstatSync(fd);
		if (!st.isFile()) throw new KindError("unreadable");
		if (st.size > MAX_KIND_FILE) throw new KindError("size");
		const b = Buffer.alloc(MAX_KIND_FILE + 1);
		const n = readSync(fd, b, 0, b.length, 0);
		if (n > MAX_KIND_FILE) throw new KindError("size");
		return b.toString("utf8", 0, n);
	} finally {
		closeSync(fd);
	}
}

/** Nama berkas subagent di [dir], urut. Folder yang tidak ada berarti kosong. */
export function kindFiles(dir: string): string[] {
	try {
		return readdirSync(dir, { withFileTypes: true }).filter((e) => !e.isDirectory() && /\.md$/i.test(e.name) && !e.name.startsWith(".")).map((e) => e.name).sort();
	} catch {
		return [];
	}
}

export function readKinds(dir: string, from: KindFrom): FoundKinds {
	const out: FoundKinds = { kinds: [], bad: [] };
	for (const [i, name] of kindFiles(dir).entries()) {
		const id = name.replace(/\.md$/i, "");
		try {
			if (i >= MAX_KINDS) throw new KindError("many");
			if ((BUILTIN_KINDS as readonly string[]).includes(id)) throw new KindError("id", id);
			out.kinds.push(parseKind(readSmall(join(dir, name)), id, from));
		} catch (e) {
			if (!(e instanceof KindError)) throw e;
			out.bad.push({ id, from, problem: e.problem, detail: e.detail });
		}
	}
	return out;
}

/** Folder subagent proyek benar-benar di dalam proyek; symlink ke luar bisa berubah tanpa terlihat di repo. */
export function folderKindsInside(project: string): boolean {
	try {
		return realpathSync(folderKindsDir(project)) === join(realpathSync(project), FOLDER_KINDS);
	} catch {
		return false;
	}
}

/** Membuat foldernya bila belum ada. Salah bila letaknya, atau induknya, sebenarnya di tempat lain. */
export function makeFolderKinds(project: string): boolean {
	const parent = join(project, ".griphub-code");
	if (existsLink(parent) || existsLink(folderKindsDir(project))) return false;
	mkdirSync(folderKindsDir(project), { recursive: true });
	return folderKindsInside(project);
}

const existsLink = (file: string): boolean => {
	try {
		return lstatSync(file).isSymbolicLink();
	} catch {
		return false;
	}
};

/** Menulis satu subagent di [dir]. [old]: id sebelumnya bila namanya diganti. Nama berkasnya mengikuti namanya. */
export function saveKind(dir: string, draft: KindDraft, old?: string, mode = 0o600): string {
	const text = writeKind(draft);
	if (old !== undefined && !kindId(old)) throw new KindError("id", old);
	const wanted = slugOf(draft.name);
	if (!kindId(wanted) || (BUILTIN_KINDS as readonly string[]).includes(wanted)) throw new KindError("name", draft.name);
	const files = kindFiles(dir);
	if (old === undefined && files.length >= MAX_KINDS) throw new KindError("many");
	// Mengubah nama tidak mengganti berkasnya: percakapan lama menyebut id itu.
	const id = old ?? wanted;
	if (old === undefined && existsSync(join(dir, `${id}.md`))) throw new KindError("id", id);
	if (Buffer.byteLength(text) > MAX_KIND_FILE) throw new KindError("text");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${id}.md`);
	// Menulis lewat symlink dari repo bisa menimpa berkas di mana saja.
	if (existsLink(file)) throw new KindError("unreadable", id);
	atomicWrite(file, text, mode);
	return id;
}

export function eraseKind(dir: string, id: string): boolean {
	if (!kindId(id)) throw new KindError("id", id);
	const name = kindFiles(dir).find((n) => n.replace(/\.md$/i, "") === id);
	if (!name) return false;
	rmSync(join(dir, name));
	return true;
}

export const rawKind = (dir: string, id: string): string | null => {
	try {
		return kindId(id) ? readFileSync(join(dir, `${id}.md`), "utf8") : null;
	} catch {
		return null;
	}
};
