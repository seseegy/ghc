/**
 * `griphub pull --hp` dan `griphub send hp`: lewat repo privat `griphub-sync` yang dibuat app mode HP
 * (rancangan sinkron 4, 9.5 C, 9.6 C). Berjalan dengan app versi sekarang, dengan aturan:
 *   - ghc selalu membuat chat baru dan tidak pernah menambah ke chat milik HP, karena sinkron app memilih berkas yang
 *     lebih besar dan bisa menimpa cabang yang lebih pendek (temuan S2);
 *   - akar workspace HP dipelajari dari chat HP yang sudah ada di repo, tidak ditebak;
 *   - proyek harus punya remote yang bisa diklon HP; perubahan yang belum di-commit tidak ikut, dan ghc mengatakannya;
 *   - ghc memakai `git` dan login GitHub yang sudah ada di mesin ini, dan tidak menyimpan token.
 */

import { execFile } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { atomicWrite, dataDir, dataPaths, isObject } from "@griphub-code/core";
import { firstUserText, fork, identify, keyFromRemote, linkPaths, messageTexts, nameOf, readProjectMap, readSession, recordHandoff, rememberProject, secretsIn, type Session, serialize, sessionFileName, sessionFolder, sessionPath, tooNew, tooOld, writeSessionFile } from "@griphub-code/link";
import { ago } from "../format.ts";
import { appearanceFromEnv, colorDepth, makeStyle, unicodeTerminal } from "../ui/style.ts";
import { asksOnTerminal, type HandoffOptions, localChats, maskSession, steps } from "./handoff.ts";
import { LINK_TEXT } from "./text.ts";

export interface PhoneOptions extends HandoffOptions {
	/** `pemilik/griphub-sync`, atau alamat git (uji). */
	repo?: string;
}

/** Tidak memblokir proses: klon dan push bisa lama, dan tanda memuatnya harus tetap bergerak. */
export const command = (program: string, cwd: string, args: string[]): Promise<{ ok: boolean; out: string; err: string }> =>
	new Promise((done) =>
		execFile(program, args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (e, out, err) =>
			done({ ok: !e, out: out.trim(), err: err.trim() || (e ? e.message : "") }),
		),
	);
const run = (cwd: string, args: string[]) => command("git", cwd, args);

/** Alamat repo sinkron: disimpan sekali, dari `--repo` atau login `gh`. */
async function repoUrl(o: PhoneOptions, file: string): Promise<string | null> {
	let saved: string | null = null;
	try {
		const v = JSON.parse(readFileSync(file, "utf8"));
		if (isObject(v) && typeof v.repo === "string") saved = v.repo;
	} catch {}
	let repo = o.repo ?? saved;
	if (!repo) {
		const gh = await command("gh", process.cwd(), ["api", "user", "--jq", ".login"]);
		if (gh.ok && /^[\w-]+$/.test(gh.out)) repo = `${gh.out}/griphub-sync`;
	}
	if (!repo) return null;
	if (repo !== saved) atomicWrite(file, `${JSON.stringify({ repo }, null, 2)}\n`);
	return /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}.git` : repo;
}

/** Salinan repo sinkron di mesin ini, disamakan dengan GitHub. Tidak pernah menyimpan apa pun milik ghc. */
export async function syncClone(url: string, dir: string): Promise<{ ok: true; branch: string } | { ok: false; why: string }> {
	if (!existsSync(join(dir, ".git"))) {
		rmSync(dir, { recursive: true, force: true });
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		const c = await run(dir, ["clone", "-q", url, "."]);
		if (!c.ok) return { ok: false, why: c.err.split("\n").slice(-2).join(" ") };
	} else {
		await run(dir, ["remote", "set-url", "origin", url]);
		const f = await run(dir, ["fetch", "-q", "--prune", "origin"]);
		if (!f.ok) return { ok: false, why: f.err.split("\n").slice(-2).join(" ") };
	}
	await run(dir, ["remote", "set-head", "origin", "--auto"]);
	const head = await run(dir, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
	const branch = head.ok ? head.out.replace(/^origin\//, "") : "main";
	if ((await run(dir, ["rev-parse", "--verify", "--quiet", `origin/${branch}`])).ok) {
		await run(dir, ["checkout", "-q", "-B", branch, `origin/${branch}`]);
		await run(dir, ["reset", "-q", "--hard", `origin/${branch}`]);
	}
	await run(dir, ["clean", "-qfd"]);
	return { ok: true, branch };
}

interface RepoChat {
	session: Session;
	name: string | null;
	first: string | null;
	messages: number;
	at: number;
}

function repoChats(dir: string): RepoChat[] {
	const root = join(dir, "sessions");
	const out: RepoChat[] = [];
	for (const folder of existsSync(root) ? readdirSync(root) : []) {
		const sub = join(root, folder);
		if (!lstatSync(sub).isDirectory()) continue;
		for (const n of readdirSync(sub)) {
			if (!n.endsWith(".jsonl") || !lstatSync(join(sub, n)).isFile()) continue;
			try {
				const session = readSession(join(sub, n));
				out.push({ session, name: nameOf(session), first: firstUserText(session), messages: messageTexts(session).length, at: Date.parse(String(session.entries.at(-1)?.timestamp ?? session.header.timestamp)) || 0 });
			} catch {
				// Berkas yang tidak bisa dibaca tidak ditawarkan.
			}
		}
	}
	return out.sort((a, b) => b.at - a.at);
}

/** Akar workspace HP (`…/workspace`), dipelajari dari chat HP di repo. Tidak pernah ditebak (rancangan sinkron 9.2). */
export function phoneWorkspace(chats: { session: Session }[]): string | null {
	const counts = new Map<string, number>();
	for (const c of chats) {
		const m = /^(.*\/workspace)(?:\/|$)/.exec(c.session.header.cwd);
		if (m && !/^\/(home|Users|root)\//.test(m[1]!)) counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1);
	}
	return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function readProjects(dir: string): { name: string; remote: string; branch: string | null }[] {
	try {
		const v = JSON.parse(readFileSync(join(dir, "projects.json"), "utf8"));
		return Array.isArray(v) ? v.filter((p) => isObject(p) && typeof p.name === "string" && typeof p.remote === "string") : [];
	} catch {
		return [];
	}
}

/** Sama dengan penyaring di sinkron app: nama folder aman dan remote yang bisa diklon HP. */
export const safeName = (n: string) => /^[^/\\]+$/.test(n) && !n.startsWith(".");
export const safeRemote = (u: string) => /^(https:\/\/|ssh:\/\/|git@)\S+$/.test(u);

function ui(o: HandoffOptions) {
	const t = LINK_TEXT[o.lang];
	const output = o.output ?? process.stdout;
	const tty = output === process.stdout && !!process.stdout.isTTY;
	const s = makeStyle({ depth: tty ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: false, bare: !tty });
	const say = (line = "") => void output.write(`${line}\n`);
	const rl = createInterface({ input: o.input ?? process.stdin, terminal: false });
	const lines = rl[Symbol.asyncIterator]();
	const ask = async (q: string): Promise<string | null> => {
		output.write(q);
		const r = await lines.next();
		return r.done ? null : String(r.value).trim();
	};
	const interactive = !!(o.input ?? (process.stdin.isTTY ? process.stdin : null));
	return { t, h: t.handoff, p: t.phone, s, say, ask, rl, interactive, step: steps(o, say, s) };
}

async function prepare(o: PhoneOptions, { say, p, step }: ReturnType<typeof ui>) {
	const paths = linkPaths(dataDir());
	mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
	const url = await repoUrl(o, join(paths.dir, "sync.json"));
	if (!url) {
		say(p.noRepo);
		return null;
	}
	const dir = join(paths.dir, "sync-repo");
	const c = await step(p.fetching(url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "")), () => syncClone(url, dir), asksOnTerminal(url));
	if (!c.ok) {
		say(p.cloneFailed(c.why));
		return null;
	}
	return { paths, dir, branch: c.branch };
}

export async function pullPhone(o: PhoneOptions): Promise<number> {
	const screen = ui(o);
	const { t, h, p, s, say, ask, rl, interactive, step } = screen;
	try {
		const repo = await prepare(o, screen);
		if (!repo) return 1;
		const chats = repoChats(repo.dir).filter((c) => c.messages > 0);
		if (!chats.length) {
			say(p.noChats);
			return 0;
		}
		let chosen: RepoChat | null = null;
		if (o.chat) {
			const q = o.chat.toLowerCase();
			chosen = chats.find((c) => c.session.header.id.startsWith(o.chat!)) ?? chats.find((c) => (c.name ?? c.first ?? "").toLowerCase().includes(q)) ?? null;
			if (!chosen) return fail(h.noMatch(o.chat));
		} else {
			if (!interactive) return fail(h.needChat);
			chats.slice(0, 15).forEach((c, i) => say(h.chatLine(i + 1, c.name ?? c.first ?? t.attach.untitled, basename(c.session.header.cwd), c.messages, ago(c.at, o.lang))));
			const a = await ask(h.pick);
			chosen = a ? (chats[Number(a) - 1] ?? null) : null;
			if (!chosen) {
				say(h.cancelled);
				return 0;
			}
		}
		const session = chosen.session;
		if (tooNew(session)) return fail(h.tooNew);
		if (tooOld(session)) return fail(h.tooOld);
		const here = realpathSync(o.cwd ?? process.cwd());
		const ws = phoneWorkspace(chats);
		const phoneCwd = session.header.cwd;
		const inside = ws && (phoneCwd === ws || phoneCwd.startsWith(`${ws}/`)) ? relative(ws, phoneCwd).split("/") : null;
		const project = inside?.[0] && !inside[0].startsWith(".") ? inside[0] : null;
		const rel = inside && inside.length > 1 ? inside.slice(1).join("/") : "";
		let newCwd = here;
		const left: string[] = [];
		if (project) {
			const entry = readProjects(repo.dir).find((x) => x.name === project);
			const key = entry ? (keyFromRemote(entry.remote) ?? `name:${project}`) : `name:${project}`;
			const local = identify(here);
			const mapped = readProjectMap(repo.paths.projects)[key];
			let localRoot = local.key === key ? local.root : mapped && existsSync(mapped) ? mapped : null;
			if (!localRoot) {
				const target = join(here, project);
				if (entry && safeRemote(entry.remote)) {
					const a = o.yes ? "y" : interactive ? await ask(h.cloneAsk(key, target)) : null;
					if (a === null || (a !== "" && !/^(y|ya|yes)$/i.test(a))) return fail(h.noProject(key));
					const c = await step(h.cloning(target), () => run(here, ["clone", "-q", ...(entry.branch ? ["-b", entry.branch] : []), "--", entry.remote, target]), asksOnTerminal(entry.remote));
					if (!c.ok) return fail(h.failed(c.err.split("\n").slice(-1)[0] ?? ""));
					localRoot = target;
				} else if (existsSync(join(repo.dir, "projects", project)) && !existsSync(target)) {
					// Proyek tanpa remote: app mengunggah berkasnya (tanpa rahasia) ke projects/<nama>.
					cpSync(join(repo.dir, "projects", project), target, { recursive: true, filter: (src) => !lstatSync(src).isSymbolicLink() });
					localRoot = target;
				} else return fail(h.noProject(key));
			}
			rememberProject(repo.paths.projects, key, localRoot);
			newCwd = rel && existsSync(join(localRoot, rel)) ? join(localRoot, rel) : localRoot;
			if (entry) left.push(p.dirtyShort);
		} else say(s.warn(h.notGit));
		const copy = fork(session, { cwd: realpathSync(newCwd), note: { from: "HP (lewat griphub-sync)", to: "GripHub Code di mesin ini", oldCwd: phoneCwd, newCwd, leftBehind: left } });
		writeSessionFile(sessionPath(dataPaths().agent, copy), serialize(copy));
		const name = nameOf(session) ?? firstUserText(session) ?? t.attach.untitled;
		say(s.ok(`${s.sym.ok} ${h.pulled(name, newCwd)}`));
		if (project) say(s.dim(p.uncommittedNote));
		say(h.continueHint(newCwd));
		say(s.dim(p.pulledNote));
		return 0;
	} finally {
		rl.close();
	}
}

export async function sendPhone(o: PhoneOptions): Promise<number> {
	const screen = ui(o);
	const { t, h, p, s, say, ask, rl, interactive, step } = screen;
	try {
		const here = realpathSync(o.cwd ?? process.cwd());
		const chats = localChats(here);
		if (!chats.length) return fail(h.noLocal);
		const q = o.chat?.toLowerCase();
		const picked = q ? (chats.find((c) => c.id.startsWith(o.chat!)) ?? chats.find((c) => (c.name ?? c.first ?? "").toLowerCase().includes(q))) : chats[0];
		if (!picked) return fail(h.noMatch(o.chat!));
		let session = picked.session;
		if (tooNew(session)) return fail(h.tooNew);
		if (tooOld(session)) return fail(h.tooOld);
		const local = identify(here);
		const projectName = basename(local.root);
		if (!local.remote || !safeRemote(local.remote) || !safeName(projectName)) return fail(p.needRemote);
		const dirty = (await run(local.root, ["status", "--porcelain"])).out;
		const ahead = await run(local.root, ["rev-list", "--count", "@{u}..HEAD"]);

		const secrets = secretsIn(session);
		if (secrets.count) {
			say(s.warn(h.secretsInChat(secrets.kinds.join(", "), secrets.count)));
			const a = o.yes ? "k" : interactive ? await ask(h.secretsAsk) : "b";
			if (a === "s") {
				session = maskSession(session);
				say(h.masked(secrets.count));
			} else if (a !== "k") {
				say(h.cancelled);
				return 1;
			}
		}

		for (let attempt = 0; attempt < 3; attempt++) {
			const repo = await prepare(o, screen);
			if (!repo) return 1;
			const ws = phoneWorkspace(repoChats(repo.dir));
			if (!ws) return fail(p.noPhoneRoot);
			const projects = readProjects(repo.dir);
			const same = projects.find((x) => x.name === projectName);
			if (same && keyFromRemote(same.remote) !== local.key) return fail(p.nameTaken(projectName));
			const phoneCwd = local.rel ? `${ws}/${projectName}/${local.rel}` : `${ws}/${projectName}`;
			const name = nameOf(session) ?? firstUserText(session) ?? t.attach.untitled;
			if (attempt === 0) {
				say(h.summary);
				say(`  · ${h.sumChat(name, messageTexts(session).length)}`);
				say(`  · ${p.sumProject(projectName, local.remote)}`);
				if (dirty) say(s.warn(`  · ${p.dirtyLeft}`));
				if (ahead.ok && Number(ahead.out) > 0) say(s.warn(`  · ${p.unpushed(Number(ahead.out))}`));
				say(`  · ${p.sumNew}`);
				if (!o.yes) {
					const a = interactive ? await ask(h.confirm) : null;
					if (!a || !/^(y|ya|yes)$/i.test(a)) {
						say(h.cancelled);
						return 1;
					}
				}
			}
			// Selalu chat baru: chat milik HP tidak pernah ditambah dari sini (rancangan sinkron 9.4).
			const copy = fork(session, { cwd: phoneCwd, note: { from: "GripHub Code di laptop", to: "HP (lewat griphub-sync)", oldCwd: session.header.cwd, newCwd: phoneCwd, leftBehind: dirty ? [p.dirtyShort] : [] } });
			const folder = join(repo.dir, "sessions", sessionFolder(phoneCwd));
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, sessionFileName(copy)), serialize(copy), { flag: "wx" });
			if (!same) {
				projects.push({ name: projectName, remote: local.remote, branch: local.branch });
				writeFileSync(join(repo.dir, "projects.json"), `${JSON.stringify(projects, null, 1)}\n`);
			}
			await run(repo.dir, ["add", "-A", "--", "sessions", "projects.json"]);
			const c = await run(repo.dir, ["-c", "user.name=GripHub Code", "-c", "user.email=griphub-code@local", "commit", "-q", "-m", `ghc: chat dari laptop (${copy.header.id})`]);
			if (!c.ok) return fail(h.failed(c.err || c.out));
			const push = await step(h.sendingChat, () => run(repo.dir, ["push", "-q", "origin", `HEAD:${repo.branch}`]));
			if (push.ok) {
				recordHandoff(repo.paths.dir, { id: session.header.id, to: "phone", at: Date.now(), targetId: copy.header.id, where: phoneCwd });
				say(s.ok(`${s.sym.ok} ${p.sent(name)}`));
				say(p.phoneSteps);
				return 0;
			}
			// Kalah balapan dengan HP: ambil ulang dan hitung lagi (rancangan sinkron G10).
			if (!/rejected|non-fast-forward|fetch first/i.test(push.err)) return fail(h.failed(push.err.split("\n").slice(-1)[0] ?? ""));
			say(s.dim(p.retry));
		}
		return fail(p.raceLost);
	} finally {
		rl.close();
	}
}

function fail(text: string): number {
	console.error(text);
	return 1;
}
