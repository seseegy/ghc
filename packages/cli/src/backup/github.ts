/**
 * Cadangan ke repo GitHub privat, lewat jalur yang sama dengan `griphub send hp`: `git` dan login GitHub yang sudah ada
 * di mesin ini, tanpa menyimpan token.
 *
 *   - isinya selalu terenkripsi sebelum menyentuh salinan repo, jadi GitHub hanya pernah menerima berkas terkunci;
 *   - hanya repo kosong atau repo yang ditandai milik cadangan yang dipakai. Riwayatnya satu commit yang selalu diganti,
 *     supaya repo tidak membesar setiap hari, dan itu tidak boleh terjadi pada repo berisi hal lain;
 *   - repo yang diketahui publik ditolak.
 */

import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, isObject } from "@griphub-code/core";
import { deviceName } from "@griphub-code/link";
import { bytes } from "../format.ts";
import { asksOnTerminal } from "../link/handoff.ts";
import { command, syncClone } from "../link/phone.ts";
import { collect, writeBackup } from "./collect.ts";
import { options, type RestoreOptions, restoreFile, type Run, summary, type What, withTemp } from "./command.ts";
import { newPassphrase } from "./screen.ts";

const MARK = ".griphub-backup";
/** GitHub menolak berkas di atas 100 MB. */
const PART = 45 * 1024 * 1024;
const KEEP = 7;
const DAY = 24 * 3_600_000;
const NAME = /^[a-z0-9.-]{1,40}_\d{8}T\d{9}Z$/;
/** `_20261227T072116123Z`: yang di depannya nama mesin. */
const STAMP = 20;

export interface GithubState {
	repo?: string;
	daily?: boolean;
	/** Waktu cadangan terakhir yang sampai. */
	last?: number;
	/** Waktu percobaan terakhir, berhasil atau tidak. */
	tried?: number;
	/** Sidik isi terakhir: hari tanpa perubahan tidak mengirim apa pun. */
	digest?: string;
	keys?: boolean;
	checkpoints?: boolean;
	/** Rahasia di chat disamarkan, juga di cadangan harian. */
	mask?: boolean;
}

const stateFile = (root: string) => join(root, "backup", "github.json");
const secretFile = (root: string) => join(root, "backup", "passphrase");

export function readGithub(root: string): GithubState {
	try {
		const v = JSON.parse(readFileSync(stateFile(root), "utf8"));
		return isObject(v) ? (v as GithubState) : {};
	} catch {
		return {};
	}
}

const save = (root: string, change: GithubState): void => atomicWrite(stateFile(root), `${JSON.stringify({ ...readGithub(root), ...change }, null, 2)}\n`);

/** Dipanggil layanan server. Gagal berarti dicoba lagi sejam kemudian, bukan setiap menit. */
export function backupDue(root: string, now = Date.now()): boolean {
	const s = readGithub(root);
	return s.daily === true && existsSync(secretFile(root)) && now - (s.last ?? 0) >= DAY && now - (s.tried ?? 0) >= 3_600_000;
}

const SHORT = /^[\w.-]+\/[\w.-]+$/;
const git = (dir: string, args: string[]) => command("git", dir, args);

async function open(c: Run, asked: string | undefined, write: boolean, scheduled: boolean): Promise<{ repo: string; url: string; dir: string; branch: string } | null> {
	const { ui } = c;
	const t = ui.t.github;
	const no = (text: string) => {
		console.error(text);
		return null;
	};
	// Di mesin baru folder datanya belum ada, dan semua perintah di bawah dijalankan dari sana.
	mkdirSync(join(c.root, "backup"), { recursive: true, mode: 0o700 });
	let repo = asked ?? readGithub(c.root).repo;
	if (!repo) {
		const me = await command("gh", c.root, ["api", "user", "--jq", ".login"]);
		if (me.ok && /^[\w-]+$/.test(me.out)) repo = `${me.out}/griphub-backup`;
	}
	if (!repo || repo.startsWith("-")) return no(t.noRepo);
	const short = SHORT.test(repo);
	const url = short ? `https://github.com/${repo}.git` : repo;
	if (short && write) {
		const seen = await command("gh", c.root, ["api", `repos/${repo}`, "--jq", ".private"]);
		if (seen.ok && seen.out === "false") return no(t.public(repo));
		if (!seen.ok && /404|Not Found/i.test(`${seen.out} ${seen.err}`)) {
			if (scheduled || !ui.interactive) return no(t.createFirst(repo));
			if (!(await ui.yes(t.createAsk(repo)))) return no(ui.t.cancelled);
			const made = await command("gh", c.root, ["repo", "create", repo, "--private", "--description", "Cadangan GripHub Code, terenkripsi"]);
			if (!made.ok) return no(ui.t.failed(made.err.split("\n").at(-1) ?? ""));
			ui.ok(t.created(repo));
		} else if (!seen.ok && !scheduled) {
			if (!ui.interactive) return no(t.unsure);
			if (!(await ui.yes(t.unsureAsk))) return no(ui.t.cancelled);
		}
	}
	const dir = join(c.root, "backup", "repo");
	const r = await ui.step(t.fetching(repo), () => syncClone(url, dir), asksOnTerminal(url));
	if (!r.ok) return no(ui.t.failed(r.why));
	const head = await git(dir, ["rev-parse", "--verify", "--quiet", `origin/${r.branch}`]);
	if (head.ok && !existsSync(join(dir, MARK))) return no(t.notOurs(repo));
	return { repo, url, dir, branch: r.branch };
}

/** Folder cadangan di repo, terbaru dulu. Setiap folder berisi satu berkas terkunci yang dipotong-potong. */
export const listed = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && NAME.test(e.name)).map((e) => e.name)
		.sort((a, b) => (a.slice(-STAMP) < b.slice(-STAMP) ? 1 : -1));

function split(file: string, dir: string): void {
	mkdirSync(dir);
	const fd = openSync(file, "r");
	try {
		const b = Buffer.alloc(1 << 20);
		let [part, room] = [0, 0];
		let to = "";
		for (let n = readSync(fd, b); n > 0; n = readSync(fd, b)) {
			if (room < n) {
				to = join(dir, String(++part).padStart(3, "0"));
				writeFileSync(to, "");
				room = PART;
			}
			appendFileSync(to, b.subarray(0, n));
			room -= n;
		}
	} finally {
		closeSync(fd);
	}
}

export function joinParts(dir: string, file: string): void {
	writeFileSync(file, "", { flag: "wx", mode: 0o600 });
	for (const f of readdirSync(dir).filter((f) => /^\d{3}$/.test(f)).sort()) appendFileSync(file, readFileSync(join(dir, f)));
}

const README = `# Cadangan GripHub Code

Setiap folder adalah satu cadangan terenkripsi (scrypt dan AES-256-GCM), dipotong menjadi beberapa berkas. Isinya hanya
bisa dibuka dengan passphrase pemiliknya:

    griphub restore --github

Repo ini hanya untuk cadangan. Riwayatnya diganti setiap kali cadangan baru dikirim, jadi jangan simpan hal lain di sini.
`;

export interface PushOptions extends What {
	repo: string | undefined;
	daily: "on" | "off" | null;
	scheduled: boolean;
}

export async function pushBackup(c: Run, p: PushOptions): Promise<number> {
	const { ui, root } = c;
	const t = ui.t.github;
	if (p.daily === "off") {
		const was = readGithub(root).daily === true;
		rmSync(secretFile(root), { force: true });
		if (was) save(root, { daily: false });
		ui.say(was ? t.dailyOff : t.dailyWasOff);
		return 0;
	}
	const kept = readGithub(root);
	const what: What = p.scheduled ? { ...p, keys: kept.keys === true, checkpoints: kept.checkpoints === true, mask: kept.mask === true } : p;
	if (p.scheduled) save(root, { tried: Date.now() });
	const o = options(c, what, what.mask ? "mask" : "own");
	const got = await ui.step(ui.t.collecting, async () => collect(o));
	if (!got.manifest.files.length) {
		ui.say(ui.t.empty);
		return 0;
	}
	const digest = createHash("sha256").update(JSON.stringify(got.manifest.files.map((f) => [f.path, f.sha256]))).digest("hex");
	if (p.scheduled && kept.digest === digest) {
		save(root, { last: Date.now() });
		ui.say(t.same);
		return 0;
	}
	const at = await open(c, p.repo, true, p.scheduled);
	if (!at) return 1;
	const passphrase = p.scheduled ? readFileSync(secretFile(root), "utf8").trimEnd() : await newPassphrase(ui);
	if (!passphrase) return 2;
	const machine = deviceName();
	const size = await withTemp(root, "github", async (file) => {
		const r = await ui.step(ui.t.writing, () => writeBackup(file, o, passphrase, got));
		for (let left = 3; left > 0; left--) {
			const { dir, branch } = at;
			const base = await git(dir, ["rev-parse", "--verify", "--quiet", `origin/${branch}`]);
			split(file, join(dir, `${machine}_${got.manifest.at.replace(/[-:.]/g, "")}`));
			for (const old of listed(dir).filter((n) => n.slice(0, -STAMP) === machine).slice(KEEP)) rmSync(join(dir, old), { recursive: true, force: true });
			writeFileSync(join(dir, MARK), "1\n");
			writeFileSync(join(dir, "README.md"), README);
			await git(dir, ["add", "-A"]);
			const tree = await git(dir, ["write-tree"]);
			const commit = await git(dir, ["-c", "user.name=GripHub Code", "-c", "user.email=griphub-code@local", "commit-tree", tree.out, "-m", "griphub: cadangan terenkripsi"]);
			if (!commit.ok) throw new Error(commit.err);
			// Hanya menggantikan persis yang tadi dibaca: kiriman mesin lain di antaranya membuat git menolak.
			const push = await ui.step(t.pushing, () => git(dir, ["push", "-q", `--force-with-lease=refs/heads/${branch}:${base.ok ? base.out : ""}`, "origin", `${commit.out}:refs/heads/${branch}`]), asksOnTerminal(at.url));
			if (push.ok) {
				// Cadangan lama di salinan lokal tidak perlu menumpuk.
				await syncClone(at.url, dir);
				await git(dir, ["reflog", "expire", "--expire=now", "--all"]);
				await git(dir, ["gc", "-q", "--prune=now"]);
				return r.size;
			}
			if (!/rejected|stale info|fetch first/i.test(push.err)) throw new Error(push.err.split("\n").at(-1) ?? "");
			const again = await syncClone(at.url, dir);
			if (!again.ok) throw new Error(again.why);
		}
		return null;
	});
	if (size === null) {
		console.error(t.busy);
		return 1;
	}
	const now = Date.now();
	save(root, { repo: at.repo, last: now, tried: now, digest, ...(p.daily === "on" && { daily: true, keys: p.keys, checkpoints: p.checkpoints, mask: p.mask }) });
	ui.ok(t.pushed(at.repo, bytes(size)));
	summary(ui, got, what);
	ui.say(`  ${t.keeps}`);
	if (p.scheduled) return 0;
	if (p.daily === "on") {
		atomicWrite(secretFile(root), `${passphrase}\n`);
		ui.ok(t.daily);
		const { readRunning, serverPaths } = await import("../../../server/src/tempat.ts");
		if (!readRunning(serverPaths(root))) ui.warn(t.noService);
	} else if (kept.daily && existsSync(secretFile(root))) atomicWrite(secretFile(root), `${passphrase}\n`);
	ui.warn(ui.t.forgotten);
	return 0;
}

export async function pullBackup(c: Run, o: RestoreOptions & { repo: string | undefined }): Promise<number> {
	const { ui } = c;
	const t = ui.t.github;
	const at = await open(c, o.repo, false, false);
	if (!at) return 1;
	const all = listed(at.dir);
	if (!all.length) {
		console.error(t.none);
		return 1;
	}
	let name = all[0]!;
	if (all.length > 1 && ui.interactive && !c.yes) {
		all.slice(0, 20).forEach((n, i) => {
			const size = readdirSync(join(at.dir, n)).reduce((sum, f) => sum + statSync(join(at.dir, n, f)).size, 0);
			const [, y, mo, d, h, mi] = /_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/.exec(n)!;
			const when = new Intl.DateTimeFormat(c.lang === "id" ? "id-ID" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(`${y}-${mo}-${d}T${h}:${mi}:00Z`));
			ui.say(`  ${i + 1}. ${n.slice(0, -STAMP)} · ${when} · ${bytes(size)}`);
		});
		const a = await ui.ask(t.pick);
		const picked = a ? all[Number(a) - 1] : name;
		if (!picked) {
			ui.say(ui.t.cancelled);
			return 1;
		}
		name = picked;
	}
	return withTemp(c.root, "ambil", async (file) => {
		joinParts(join(at.dir, name), file);
		const code = await restoreFile(c, file, o);
		if (code === 0 && !o.dry) save(c.root, { repo: at.repo });
		return code;
	});
}
