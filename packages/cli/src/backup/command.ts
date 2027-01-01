/** `griphub backup` dan `griphub restore`. Punya opsi sendiri, jadi tidak lewat pengurai utama. */

import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { dataDir, dataPaths, loadKey, mcpVariables, type SecretKind, systemKeychain } from "@griphub-code/core";
import { bytes, date } from "../format.ts";
import { type Lang, TEXT } from "../text.ts";
import { sealed } from "./archive.ts";
import { collect, type Collected, type CollectOptions, writeBackup } from "./collect.ts";
import { BackupError } from "./error.ts";
import { apply, type Conflict, mapFolders, type Plan, plan, type Side, type Study, study } from "./restore.ts";
import { envPassphrase, type Io, newPassphrase, openScreen, type Screen } from "./screen.ts";
import { noteBackup, snapshots } from "./snapshot.ts";
import { BACKUP_TEXT, type BackupText } from "./text.ts";

const FLAGS: Record<string, string> = {
	"--encrypt": "encrypt", "--enkripsi": "encrypt", "--with-keys": "keys", "--dengan-kunci": "keys", "--with-checkpoints": "checkpoints", "--dengan-checkpoint": "checkpoints",
	"--mask": "mask", "--samarkan": "mask", "--github": "github", "--daily": "daily", "--harian": "daily", "--last": "last", "--terakhir": "last", "--dry-run": "dry", "--stdin": "stdin", "--scheduled": "scheduled",
	"--ya": "yes", "--yes": "yes", "-y": "yes", "--help": "help", "-h": "help",
};
const VALUES: Record<string, string> = { "--to": "to", "--ke": "to", "--repo": "repo", "--map": "map", "--lang": "lang" };

/** `griphub backup data pelanggan` adalah pesan untuk agent; `griphub backup cadangan.tgz` bukan. */
const FILE_LIKE = /[\\/]|\.(?:tgz|gz|enc)$/i;
export const isBackupCommand = (argv: string[]): boolean => (argv[0] === "backup" || argv[0] === "restore") && (argv.length === 1 || argv[1]!.startsWith("-") || FILE_LIKE.test(argv[1]!) || (argv.length === 2 && existsSync(argv[1]!)));

export interface BackupContext extends Io {
	lang: Lang;
	version: string;
	/** Folder data. */
	root?: string;
	home?: string;
}

interface Parsed {
	on: Set<string>;
	values: Map<string, string[]>;
	words: string[];
	dailyOff: boolean;
}

function parse(argv: string[]): Parsed | null {
	const out: Parsed = { on: new Set(), values: new Map(), words: [], dailyOff: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!;
		const at = a.startsWith("--") ? a.indexOf("=") : -1;
		const [name, inline] = at > 0 ? [a.slice(0, at), a.slice(at + 1)] : [a, undefined];
		if (Object.hasOwn(VALUES, name)) {
			const v = inline ?? argv[++i];
			if (!v) return null;
			out.values.set(VALUES[name]!, [...(out.values.get(VALUES[name]!) ?? []), v]);
		} else if (Object.hasOwn(FLAGS, name)) {
			const flag = FLAGS[name]!;
			if (inline !== undefined && !(flag === "daily" && /^(?:off|mati)$/.test(inline))) return null;
			if (inline !== undefined) out.dailyOff = true;
			out.on.add(flag);
		} else if (a.startsWith("-")) return null;
		else out.words.push(a);
	}
	return out;
}

const ONLY = {
	backup: new Set(["encrypt", "keys", "checkpoints", "mask", "github", "daily", "scheduled", "yes", "help", "to", "repo", "lang"]),
	restore: new Set(["github", "last", "dry", "stdin", "yes", "help", "repo", "map", "lang"]),
};

export async function backupCommand(argv: string[], ctx: BackupContext): Promise<number> {
	const cmd = argv[0] as "backup" | "restore";
	const p = parse(argv.slice(1));
	const asked = p?.values.get("lang")?.at(-1);
	const lang = asked === "id" || asked === "en" ? asked : ctx.lang;
	const t = BACKUP_TEXT[lang];
	if (p?.on.has("help")) {
		console.log(t.usage);
		return 0;
	}
	const misuse = () => {
		console.error(t.usage);
		return 2;
	};
	if (!p || p.words.length > 1 || [...p.on, ...p.values.keys()].some((k) => !ONLY[cmd].has(k))) return misuse();
	envPassphrase();
	const ui = openScreen(lang, ctx);
	const c: Run = { ...ctx, lang, root: ctx.root ?? dataDir(), home: ctx.home ?? homedir(), ui, yes: p.on.has("yes") || p.on.has("scheduled") };
	const places = [p.words.length > 0, p.on.has("github"), p.values.has("to"), p.on.has("last"), p.on.has("stdin")].filter(Boolean).length;
	if (places > 1) return misuse();
	try {
		if (cmd === "backup") {
			if (p.on.has("daily") && !p.on.has("github")) return misuse();
			const what = { keys: p.on.has("keys"), checkpoints: p.on.has("checkpoints"), encrypt: p.on.has("encrypt"), mask: p.on.has("mask") };
			if (p.on.has("github")) return await (await import("./github.ts")).pushBackup(c, { ...what, repo: p.values.get("repo")?.at(-1), daily: p.dailyOff ? "off" : p.on.has("daily") ? "on" : null, scheduled: p.on.has("scheduled") });
			if (p.values.has("to")) return await (await import("./to.ts")).sendBackup(c, p.values.get("to")!.at(-1)!, what);
			return await toFile(c, what, p.words[0]);
		}
		const maps: [string, string][] = [];
		for (const m of p.values.get("map") ?? []) {
			const at = m.indexOf("=");
			if (at < 1 || !m.slice(at + 1)) return misuse();
			const clean = (x: string) => resolve(x.replace(/^~(?=\/|$)/, c.home)).replace(/(.)\/+$/, "$1");
			maps.push([clean(m.slice(0, at)), clean(m.slice(at + 1))]);
		}
		const o: RestoreOptions = { dry: p.on.has("dry"), maps };
		if (p.on.has("github")) return await (await import("./github.ts")).pullBackup(c, { ...o, repo: p.values.get("repo")?.at(-1) });
		if (p.on.has("stdin")) return await (await import("./to.ts")).receiveBackup(c, o);
		if (p.on.has("last")) {
			const last = snapshots(c.root)[0];
			if (last) return await restoreFile(c, last, o);
			console.error(t.restore.noLast);
			return 1;
		}
		if (!p.words[0]) return misuse();
		const file = resolve(p.words[0]);
		if (!existsSync(file) || !statSync(file).isFile()) {
			console.error(t.problem.missing(p.words[0]));
			return 2;
		}
		return await restoreFile(c, file, o);
	} catch (e) {
		console.error(explain(e, t));
		return 1;
	}
}

export interface Run extends BackupContext {
	root: string;
	home: string;
	ui: Screen;
	yes: boolean;
}

export function explain(e: unknown, t: BackupText): string {
	if (!(e instanceof BackupError)) return t.failed((e as Error)?.message ?? String(e));
	if (e.kind === "needs_passphrase") return t.needPassphrase;
	return e.kind === "newer" ? t.problem.newer(/^newer: ([\w.-]{1,40})$/.exec(e.message)?.[1] ?? "") : t.problem[e.kind];
}

export const shown = (file: string, home = homedir()): string => (file.startsWith(`${home}/`) ? `~/${file.slice(home.length + 1)}` : file);

// --- mencadangkan ---------------------------------------------------------------------------------------------------

export interface What {
	keys: boolean;
	checkpoints: boolean;
	encrypt: boolean;
	mask: boolean;
}

export const options = (c: Run, what: What, secrets: CollectOptions["secrets"]): CollectOptions => ({ root: c.root, griphub: c.version, home: c.home, keys: what.keys, checkpoints: what.checkpoints, secrets, label: (k) => TEXT[c.lang].secret[k] });

export const kindNames = (kinds: Iterable<SecretKind>, lang: Lang): string => [...kinds].map((k) => TEXT[lang].secret[k]).join(", ");

const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

function target(c: Run, named: string | undefined, ext: string): string | null {
	if (named) {
		const at = resolve(named.replace(/^~(?=\/|$)/, c.home));
		if (existsSync(at) && statSync(at).isDirectory()) return target(c, join(at, `griphub-backup-${today()}${ext}`), ext);
		return existsSync(at) ? null : at;
	}
	for (let n = 1; ; n++) {
		const file = join(c.home, `griphub-backup-${today()}${n > 1 ? `-${n}` : ""}${ext}`);
		if (!existsSync(file)) return file;
	}
}

async function toFile(c: Run, what: What, named?: string): Promise<number> {
	const { ui } = c;
	const { t } = ui;
	let locked = what.encrypt || what.keys || what.checkpoints;
	let o = options(c, what, locked && !what.mask ? "own" : "mask");
	let got: Collected = await ui.step(t.collecting, async () => collect(o));
	if (!got.manifest.files.length) {
		ui.say(t.empty);
		return 0;
	}
	// Rahasia di chat tidak pernah keluar begitu saja: disamarkan, atau berkasnya dikunci.
	if (!locked && !what.mask && got.found.count) {
		ui.warn(t.secrets(got.found.count, kindNames(got.found.kinds, c.lang)));
		if (!c.yes) {
			if (!ui.interactive) {
				console.error(t.secretsChoose);
				return 2;
			}
			const a = (await ui.ask(t.secretsAsk))?.toLowerCase() ?? "";
			if (a === "e") {
				locked = true;
				o = options(c, what, "own");
				got = collect(o);
			} else if (a !== (c.lang === "id" ? "s" : "m")) {
				ui.say(t.cancelled);
				return 1;
			}
		}
	}
	const passphrase = locked ? await newPassphrase(ui) : undefined;
	if (passphrase === null) return 2;
	const file = target(c, named, locked ? ".tgz.enc" : ".tgz");
	if (!file) {
		console.error(t.exists(named!));
		return 2;
	}
	mkdirSync(dirname(file), { recursive: true });
	const { size, collected } = await ui.step(t.writing, () => writeBackup(file, o, passphrase, got));
	noteBackup(c.root);
	ui.ok(t.made(shown(file, c.home), bytes(size)));
	summary(ui, collected, what);
	if (locked) ui.warn(t.forgotten);
	ui.say(ui.s.dim(t.how(shown(file, c.home))));
	return 0;
}

export function summary(ui: Screen, got: Collected, what: What): void {
	const { t } = ui;
	ui.say(`  ${t.holds(got.chats, got.facts, what.checkpoints)}`);
	if (got.found.count) ui.say(`  ${t.masked(got.found.count)}`);
	ui.say(`  ${what.keys ? t.keysIn : t.keysOut}`);
}

// --- memulihkan -----------------------------------------------------------------------------------------------------

export interface RestoreOptions {
	dry: boolean;
	maps: [string, string][];
	/** Sudah diketahui, jadi tidak ditanyakan. */
	passphrase?: string;
}

async function openBackup(c: Run, file: string, given?: string): Promise<Study | null> {
	const { ui } = c;
	const known = given ?? envPassphrase();
	const check = (passphrase?: string) => ui.step(ui.t.restore.checking, () => study(file, c.root, passphrase));
	if (!(await sealed(file))) return check();
	if (known !== undefined) return check(known);
	if (!ui.interactive) throw new BackupError("needs_passphrase");
	for (let left = 3; ; left--) {
		const typed = await ui.secret(ui.t.passphrase);
		if (typed === null) return null;
		try {
			return await check(typed);
		} catch (e) {
			if (!(e instanceof BackupError) || e.kind !== "passphrase" || left <= 1) throw e;
			ui.warn(ui.t.problem.passphrase);
		}
	}
}

export async function restoreFile(c: Run, file: string, o: RestoreOptions): Promise<number> {
	const { ui, lang } = c;
	const { t } = ui;
	const r = t.restore;
	const s = await openBackup(c, file, o.passphrase);
	if (!s) return 130;
	const when = date(s.manifest.at, lang);
	ui.say(r.from(when, s.manifest.griphub));

	const maps = [...o.maps];
	let map = mapFolders(s.manifest, maps, c.root, c.home);
	if (!o.dry && !c.yes && ui.interactive) {
		// Hanya folder yang memang membawa chat baru, dan paling banyak lima pertanyaan.
		const needed = map.missing.filter((f) => s.chats.some((x) => x.state === "add" && x.cwd === f)).slice(0, 5);
		for (const folder of needed) {
			const a = await ui.ask(r.folderAsk(folder));
			if (!a) continue;
			const at = resolve(a.replace(/^~(?=\/|$)/, c.home));
			if (existsSync(at) && statSync(at).isDirectory()) maps.push([folder, at]);
			else ui.warn(r.folderBad(a));
		}
		map = mapFolders(s.manifest, maps, c.root, c.home);
	}

	const p = plan(s, map);
	show(c, p);
	if (p.nothing) {
		ui.ok(r.nothing);
		return 0;
	}
	if (p.conflicts.length) {
		ui.warn(r.conflicts(p.conflicts.length));
		for (const x of p.conflicts) ui.say(`  · ${line(x, t)}`);
	}
	if (o.dry) {
		ui.say(r.dry);
		return 0;
	}
	if (!c.yes && !ui.interactive) {
		console.error(r.needYes);
		return 2;
	}
	const answers = c.yes || !p.conflicts.length ? new Map<string, Side>() : await choose(ui, p.conflicts);
	if (!c.yes && !(await ui.yes(r.confirm))) {
		ui.say(t.cancelled);
		return 1;
	}
	const done = await ui.step(r.writing, () => apply(s, map, { decide: (id) => answers.get(id) ?? "local", from: r.noteFrom(when), to: r.noteTo }));
	ui.ok(r.done);
	const kept = p.conflicts.filter((x) => (answers.get(x.id) ?? "local") === "local").length;
	if (kept) ui.say(`  ${r.kept(kept)}`);
	if (done.aside) ui.say(`  ${r.aside(shown(done.aside, c.home))}`);
	const variables = missingVariables(s, p);
	if (variables.length) ui.warn(`  ${r.variables(variables.join(", "))}`);
	if (!s.manifest.keys && !hasKey(c.root)) ui.say(`  ${r.login}`);
	return 0;
}

const hasKey = (root: string) => {
	const k = loadKey(dataPaths(root).credentials, {}, systemKeychain());
	return k !== null || process.env.GRIPHUB_API_KEY !== undefined;
};

const missingVariables = (s: Study, p: Plan): string[] => {
	const servers = s.stores.find((x) => x.row.path === "mcp.json")?.data?.mcpServers ?? {};
	return [...new Set(p.servers.flatMap((x) => mcpVariables(servers[x.name] ?? {})))].filter((v) => !process.env[v]);
};

const line = (x: Conflict, t: BackupText) => t.restore.conflict(x.kind, x.label, x.local, x.backup);

function show(c: Run, p: Plan): void {
	const { ui } = c;
	const r = ui.t.restore;
	const item = (n: number, text: (n: number) => string) => n > 0 && ui.say(`  · ${text(n)}`);
	item(p.chats.add, r.chats);
	item(p.chats.same, r.same);
	item(p.chats.broken.length, r.broken);
	item(p.facts, r.facts);
	item(p.kinds.length, r.kinds);
	for (const st of p.stores) if (st.repair || st.added) ui.say(`  · ${r.store(st.name, st.added, st.repair)}`);
	if (p.keys.length) ui.say(`  · ${r.keys(p.keys.map((k) => basename(k)).join(", "))}`);
	item(p.checkpoints, r.checkpoints);
	if (p.endpoint) ui.warn(`  · ${r.endpoint(p.endpoint)}`);
	if (p.servers.length) {
		ui.warn(r.servers);
		for (const m of p.servers) ui.say(`  · ${m.name}: ${m.what}`);
	}
	if (p.chats.add && p.map.to.size) {
		ui.say(r.folders);
		for (const [from, to] of p.map.to) ui.say(`  · ${r.moved(from, to)}`);
	}
	if (p.chats.add && p.map.missing.length) ui.say(ui.s.dim(r.folderLeft(p.map.missing.length)));
}

async function choose(ui: Screen, all: Conflict[]): Promise<Map<string, Side>> {
	const r = ui.t.restore;
	const backup = ui.lang === "id" ? "c" : "b";
	const a = (await ui.ask(r.conflictAsk))?.toLowerCase();
	const out = new Map<string, Side>();
	if (a === backup) for (const x of all) out.set(x.id, "backup");
	else if (a === (ui.lang === "id" ? "s" : "o")) {
		for (const x of all) {
			ui.say(line(x, ui.t));
			out.set(x.id, (await ui.ask(r.oneAsk))?.toLowerCase() === backup ? "backup" : "local");
		}
	}
	return out;
}

/** Berkas sementara di folder data, dihapus apa pun hasilnya. */
export async function withTemp<T>(root: string, name: string, run: (file: string) => Promise<T>): Promise<T> {
	const dir = join(root, "backup");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, `.${name}-${process.pid}-${Date.now().toString(36)}`);
	try {
		return await run(file);
	} finally {
		rmSync(file, { force: true });
	}
}
