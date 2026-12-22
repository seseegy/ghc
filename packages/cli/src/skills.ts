/**
 * Skill dari GitHub, dikunci ke satu commit. Skill adalah instruksi yang akan diikuti agent, kadang disertai skrip, jadi
 * isinya selalu ditampilkan sebelum dipasang, dan pembaruan tidak pernah terjadi sendiri.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { git, plainText, splitZ } from "@griphub-code/core";

export interface SkillSource {
	repo: string;
	path: string;
	ref: string;
}

export interface SkillFile {
	path: string;
	size: number;
	run: boolean;
	body: Buffer;
}

export interface FoundSkill {
	name: string;
	description: string;
	source: SkillSource;
	commit: string;
	files: SkillFile[];
	text: string;
}

export interface Installed {
	name: string;
	dir: string;
	source: SkillSource | null;
	commit: string;
	at: number;
	/** Isinya berbeda dari yang dipasang. */
	edited: boolean;
}

export class SkillError extends Error {
	override name = "SkillError";
	readonly code: "source" | "missing" | "none" | "many" | "links" | "big" | "exists" | "network";
	readonly choices: string[];
	constructor(code: SkillError["code"], message = "", choices: string[] = []) {
		super(message);
		this.code = code;
		this.choices = choices;
	}
}

const MANIFEST = ".griphub.json";
const MAX_FILES = 200;
const MAX_BYTES = 5 * 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** `pemilik/repo`, `pemilik/repo/folder`, `…@ref`, atau alamat github.com. */
export function parseSource(raw: string): SkillSource | null {
	let text = raw.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "");
	let ref = "";
	const at = text.lastIndexOf("@");
	if (at > 0) {
		ref = text.slice(at + 1);
		text = text.slice(0, at);
	}
	const [owner, name, ...rest] = text.replace(/\/+$/, "").split("/");
	if (!owner || !name || !/^[\w.-]{1,100}$/.test(owner) || !/^[\w.-]{1,100}$/.test(name) || /^\.+$/.test(owner)) return null;
	let path = rest;
	if ((rest[0] === "tree" || rest[0] === "blob") && rest[1]) {
		ref ||= rest[1];
		path = rest.slice(2);
	}
	if (/^skill\.md$/i.test(path.at(-1) ?? "")) path = path.slice(0, -1);
	if (path.some((p) => !p || p === "." || p === ".." || /[\x00-\x1f\\:]/.test(p)) || (ref && !/^[\w][\w./-]{0,200}$/.test(ref)) || ref.includes("..")) return null;
	return { repo: `${owner}/${name.replace(/\.git$/, "")}`, path: path.join("/"), ref };
}

async function run(dir: string, args: string[], timeoutMs = 60_000): Promise<Buffer> {
	// Setelan git pengguna diikuti, supaya proxy dan akses repo privatnya berlaku. Hook tetap mati.
	const r = await git(["-c", "credential.interactive=false", ...args], { cwd: dir, timeoutMs, maxBytes: 64 * 1024 * 1024, userConfig: true });
	if (r.code !== 0) throw new SkillError("network", plainText(r.err).split("\n").at(-1)?.slice(0, 300) ?? "");
	return r.out;
}

/** Mengambil satu skill di commit yang sekarang ditunjuk ref-nya. Tidak ada yang ditulis ke folder skill. */
export async function fetchSkill(source: SkillSource): Promise<FoundSkill> {
	const dir = mkdtempSync(join(tmpdir(), "griphub-skill-"));
	try {
		const url = `https://github.com/${source.repo}`;
		await run(dir, ["init", "-q", "--bare"]);
		let commit = /^[0-9a-f]{40}$/.test(source.ref) ? source.ref : "";
		if (!commit) {
			const refs = new Map((await run(dir, ["ls-remote", url, ...(source.ref ? [source.ref, `${source.ref}^{}`] : ["HEAD"])])).toString().trim().split("\n").filter(Boolean).map((l) => l.split("\t").reverse() as [string, string]));
			const r = source.ref;
			commit = refs.get(`refs/tags/${r}^{}`) ?? refs.get(`refs/tags/${r}`) ?? refs.get(`refs/heads/${r}`) ?? refs.get("HEAD") ?? "";
			if (!commit) throw new SkillError("missing", r);
		}
		await run(dir, ["fetch", "-q", "--depth", "1", "--no-tags", "--no-recurse-submodules", url, commit], 180_000);
		const rows = splitZ(await run(dir, ["ls-tree", "-r", "-z", "-l", "--full-tree", commit])).map((l) => {
			const tab = l.indexOf("\t");
			const [mode, type, blob, size] = l.slice(0, tab).split(/\s+/) as [string, string, string, string];
			return { mode, type, blob, size: Number(size) || 0, path: l.slice(tab + 1) };
		});
		const all = rows.filter((r) => /(?:^|\/)SKILL\.md$/i.test(r.path)).map((r) => (r.path.includes("/") ? posix.dirname(r.path) : ""));
		let at = source.path;
		if (!all.includes(at)) {
			const inside = all.filter((d) => !at || d.startsWith(`${at}/`));
			if (!inside.length) throw new SkillError("none", at);
			if (inside.length > 1) throw new SkillError("many", "", inside.sort());
			at = inside[0]!;
		}
		const mine = rows.filter((r) => !at || r.path.startsWith(`${at}/`));
		if (mine.some((r) => r.type !== "blob" || r.mode === "120000")) throw new SkillError("links");
		if (mine.length > MAX_FILES || mine.reduce((n, r) => n + r.size, 0) > MAX_BYTES) throw new SkillError("big");
		const files: SkillFile[] = [];
		for (const r of mine) {
			const path = at ? r.path.slice(at.length + 1) : r.path;
			if (path.split("/").some((p) => p === ".." || p === ".git" || /[\x00-\x1f\\]/.test(p)) || path === MANIFEST) continue;
			files.push({ path, size: r.size, run: r.mode === "100755" || /\.(?:sh|bash|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe)$/i.test(path), body: await run(dir, ["cat-file", "blob", r.blob]) });
		}
		const text = plainText(files.find((f) => /^SKILL\.md$/i.test(f.path))!.body.toString("utf8"));
		const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
		const field = (k: string) => (new RegExp(`^${k}:\\s*(.+)$`, "m").exec(head)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
		const wanted = (field("name") || posix.basename(at) || source.repo.split("/")[1]!).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
		if (!NAME.test(wanted)) throw new SkillError("none", at);
		return { name: wanted, description: field("description"), source: { ...source, path: at }, commit, files, text };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function filesOf(dir: string, at = ""): string[] {
	return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(dir, join(at, e.name)) : [join(at, e.name)]));
}

export function installed(root: string): Installed[] {
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true })
		.filter((e) => e.isDirectory() && existsSync(join(root, e.name, "SKILL.md")))
		.map((e) => {
			const dir = join(root, e.name);
			try {
				const m = JSON.parse(readFileSync(join(dir, MANIFEST), "utf8"));
				const now = filesOf(dir).filter((f) => f !== MANIFEST);
				const edited = now.length !== Object.keys(m.files).length || now.some((f) => m.files[f] !== digest(readFileSync(join(dir, f))));
				return { name: e.name, dir, source: { repo: String(m.repo), path: String(m.path), ref: String(m.ref) }, commit: String(m.commit), at: Number(m.at), edited };
			} catch {
				return { name: e.name, dir, source: null, commit: "", at: statSync(dir).mtimeMs, edited: false };
			}
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Menaruh skill utuh lalu menukarnya, supaya pemasangan yang terputus tidak meninggalkan setengah skill. */
export function install(root: string, s: FoundSkill): string {
	mkdirSync(root, { recursive: true, mode: 0o700 });
	const dir = join(root, s.name);
	const next = mkdtempSync(join(root, ".baru-"));
	try {
		for (const f of s.files) {
			mkdirSync(dirname(join(next, f.path)), { recursive: true });
			writeFileSync(join(next, f.path), f.body, { mode: f.run && !/\.(?:js|ts|py|mjs|cjs)$/.test(f.path) ? 0o755 : 0o644 });
		}
		writeFileSync(join(next, MANIFEST), JSON.stringify({ v: 1, repo: s.source.repo, path: s.source.path, ref: s.source.ref, commit: s.commit, at: Date.now(), files: Object.fromEntries(s.files.map((f) => [f.path.split("/").join(posix.sep), digest(f.body)])) }, null, 2));
		if (existsSync(dir)) {
			const old = join(root, `.lama-${process.pid}`);
			renameSync(dir, old);
			renameSync(next, dir);
			rmSync(old, { recursive: true, force: true });
		} else renameSync(next, dir);
	} finally {
		rmSync(next, { recursive: true, force: true });
	}
	return dir;
}

/** Beda isi yang terpasang dengan yang baru, sebagai diff biasa. */
export async function skillDiff(dir: string, s: FoundSkill): Promise<string> {
	const temp = mkdtempSync(join(tmpdir(), "griphub-skill-"));
	try {
		for (const f of s.files) {
			mkdirSync(dirname(join(temp, "baru", f.path)), { recursive: true });
			writeFileSync(join(temp, "baru", f.path), f.body);
		}
		for (const f of filesOf(dir)) {
			if (f === MANIFEST) continue;
			mkdirSync(dirname(join(temp, "lama", f)), { recursive: true });
			writeFileSync(join(temp, "lama", f), readFileSync(join(dir, f)));
		}
		return plainText((await git(["diff", "--no-index", "--no-ext-diff", "--no-color", "lama", "baru"], { cwd: temp, timeoutMs: 20_000 })).out.toString("utf8"));
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}
