/**
 * `griphub pull` dan `griphub send`: memindah chat dan perubahan kodenya antara mesin ini dan server (atau HP lewat
 * repo `griphub-sync`). Rancangan sinkron 9.5 B dan 9.6 B.
 *
 * Aturan yang dipegang:
 *   - chat yang ditarik selalu menjadi chat baru (fork), jadi salinan di asal tidak pernah ditulis dari sini;
 *   - chat yang dikirim tidak pernah menimpa berkas di tujuan; id yang sudah ada di sana berarti chat baru;
 *   - perubahan kode dibawa sebagai bundle git; folder tujuan yang kotor atau di commit lain mendapat worktree baru;
 *   - berkas rahasia tidak ikut, namanya disebut; rahasia di dalam chat ditanyakan sebelum dikirim.
 */

import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { spawnSync } from "node:child_process";
import { dataDir, dataPaths, maskSecrets } from "@griphub-code/core";
import {
	applySnapshot,
	type ChatInfo,
	chatExists,
	cloneFromBundle,
	cloneRepo,
	findProject,
	fork,
	identify,
	linkPaths,
	listChats,
	localRunner,
	messageTexts,
	nameOf,
	firstUserText,
	readChat,
	readHandoffs,
	readProjectMap,
	readSession,
	recordHandoff,
	relocate,
	rememberProject,
	type Remote,
	repoInfo,
	secretsIn,
	type Session,
	SERVER_AGENT_DIR,
	SERVER_WORKSPACE,
	snapshot,
	tooNew,
	tooOld,
	uuidv7,
	writeChat,
	writeSessionFile,
	serialize,
	sessionPath,
	parseSession,
	probe,
} from "@griphub-code/link";
import { ago } from "../format.ts";
import type { Lang } from "../text.ts";
import { canSpin, waiting } from "../wait.ts";
import { appearanceFromEnv, colorDepth, makeStyle, unicodeTerminal } from "../ui/style.ts";
import { linkProblem, openRemote } from "./remote.ts";
import { LINK_TEXT } from "./text.ts";

export interface HandoffOptions {
	lang: Lang;
	chat?: string;
	yes?: boolean;
	input?: NodeJS.ReadableStream;
	output?: NodeJS.WritableStream;
	remote?: Remote;
	cwd?: string;
}

/**
 * Satu langkah yang menunggu jaringan. Di terminal: tanda yang bergerak dan lamanya, hilang setelah selesai. Selain itu:
 * satu baris biasa, supaya log tetap menyebut apa yang dikerjakan. [still]: programnya bisa bertanya sendiri di terminal,
 * dan tanda yang bergerak akan menimpa pertanyaannya.
 */
export function steps(o: HandoffOptions, say: (line: string) => void, s: { dim: (x: string) => string }) {
	return <T>(label: string, run: () => Promise<T>, still = false): Promise<T> => {
		if (!still && !o.output && canSpin()) return waiting(label, o.lang, run);
		say(s.dim(label));
		return run();
	};
}

/** Git lewat SSH bisa menanyakan kata sandi kunci atau identitas server; lewat HTTPS tidak (`GIT_TERMINAL_PROMPT=0`). */
export const asksOnTerminal = (url: string): boolean => !/^(?:https?|file):/i.test(url);

function setup(o: HandoffOptions) {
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
	return { t, s, say, ask, rl, interactive, step: steps(o, say, s) };
}

const yes = (a: string | null, dflt = false) => (a === null || a === "" ? dflt : /^(y|ya|yes)$/i.test(a));

function chooseChat<T extends { id: string | null; name: string | null; first?: string | null }>(chats: T[], q: string): T | null {
	const needle = q.toLowerCase();
	return chats.find((c) => c.id === q) ?? chats.find((c) => c.id?.startsWith(q)) ?? chats.find((c) => (c.name ?? "").toLowerCase() === needle) ?? chats.find((c) => (c.name ?? c.first ?? "").toLowerCase().includes(needle)) ?? null;
}

const hasCommit = (dir: string, sha: string) => spawnSync("git", ["-C", dir, "cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" }).status === 0;

// --- pull dari server ---------------------------------------------------------------------------------------------

export async function pullCommand(o: HandoffOptions & { phone?: boolean; repo?: string }): Promise<number> {
	if (o.phone) return (await import("./phone.ts")).pullPhone(o);
	const { t, s, say, ask, rl, interactive, step } = setup(o);
	const h = t.handoff;
	try {
		let remote = o.remote;
		if (!remote) {
			const r = openRemote(o.lang);
			if ("problem" in r) {
				console.error(r.problem);
				return 2;
			}
			remote = r.remote;
		}
		const server = remote;
		const { chats, now } = await step(h.listing(server.label), () => listChats(server, SERVER_AGENT_DIR, 30));
		const usable = chats.filter((c) => c.id && c.messages > 0);
		if (!usable.length) {
			say(h.noChats);
			return 0;
		}
		let chosen: ChatInfo | null = null;
		if (o.chat) {
			chosen = chooseChat(usable, o.chat);
			if (!chosen) {
				console.error(h.noMatch(o.chat));
				return 2;
			}
		} else {
			if (!interactive) {
				console.error(h.needChat);
				return 2;
			}
			usable.slice(0, 15).forEach((c, i) => say(h.chatLine(i + 1, c.name ?? c.first ?? t.attach.untitled, basename(c.cwd ?? ""), c.messages, ago(c.modified, o.lang, now))));
			const a = await ask(h.pick);
			const n = Number(a);
			chosen = a && Number.isInteger(n) ? (usable[n - 1] ?? null) : null;
			if (!chosen) {
				say(h.cancelled);
				return 0;
			}
		}
		if (now - chosen.modified < 60_000) say(s.warn(h.recent));
		const { path } = chosen;
		const { session } = await step(h.fetchingChat, () => readChat(server, SERVER_AGENT_DIR, path));
		if (tooNew(session)) return fail(h.tooNew);
		if (tooOld(session)) return fail(h.tooOld);

		const name = nameOf(session) ?? firstUserText(session) ?? t.attach.untitled;
		const here = realpathSync(o.cwd ?? process.cwd());
		const id = uuidv7();
		const info = await step(h.fetching, () => repoInfo(server, session.header.cwd));
		let newCwd = here;
		const left: string[] = [];
		if (info.exists && info.git && info.top && info.head) {
			const key = info.key ?? `name:${basename(info.top)}`;
			const p = linkPaths(dataDir());
			const local = identify(here);
			const mapped = readProjectMap(p.projects)[key];
			let fromBundle = false;
			let localRoot: string | null = local.key === key ? local.root : mapped && existsSync(mapped) ? mapped : null;
			const { top, head } = info;
			const base = localRoot && hasCommit(localRoot, head) ? head : null;
			const snap = await step(h.fetching, () => snapshot(server, top, id, base));
			left.push(...snap.secrets);
			if (!localRoot) {
				const target = join(here, basename(info.top));
				if (info.remote) {
					const a = o.yes ? "y" : interactive ? await ask(h.cloneAsk(key, target)) : null;
					if (!yes(a, true) || (!o.yes && !interactive)) {
						say(h.noProject(key));
						return 1;
					}
					const url = info.remote;
					await step(h.cloning(target), () => cloneRepo(localRunner, url, target, info.branch), asksOnTerminal(url));
					localRoot = target;
				} else {
					await step(h.cloning(target), () => cloneFromBundle(localRunner, target, id, snap.bundle));
					localRoot = target;
					fromBundle = true;
				}
			}
			if (fromBundle) newCwd = join(localRoot, info.rel ?? "");
			else {
				const root = localRoot;
				const applied = await step(h.applying, () => applySnapshot(localRunner, root, id, snap.head, snap.bundle));
				{
					newCwd = join(applied.dir, info.rel ?? "");
					if (applied.mode === "worktree") say(h.worktree(applied.dir, applied.branch ?? "", applied.reason === "dirty" ? h.whyDirty : h.whyOther));
					else if (applied.mode === "applied") say(h.applied(applied.dir));
				}
				rememberProject(p.projects, key, localRoot);
			}
		} else {
			say(s.warn(h.notGit));
		}
		if (left.length) say(s.warn(h.leftBehind(left.join(", "))));

		const copy = fork(session, { cwd: realpathSync(newCwd), id, note: { from: `server (${remote.label})`, to: "GripHub Code di mesin ini", oldCwd: session.header.cwd, newCwd, leftBehind: left } });
		const agentDir = dataPaths().agent;
		writeSessionFile(sessionPath(agentDir, copy), serialize(copy));
		say(s.ok(`${s.sym.ok} ${h.pulled(name, newCwd)}`));
		say(h.continueHint(newCwd));
		say(s.dim(h.pulledNote));
		return 0;
	} catch (e) {
		return fail(h.failed(linkProblem(e, o.lang)));
	} finally {
		rl.close();
	}
}

function fail(text: string): number {
	console.error(text);
	return 1;
}

// --- send ke server -----------------------------------------------------------------------------------------------

/** Chat milik folder ini di penyimpanan ghc, terbaru dulu. */
export function localChats(cwd: string): { path: string; session: Session; id: string; name: string | null; first: string | null; messages: number; modified: number }[] {
	const dir = join(dataPaths().agent, "sessions", `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((n) => n.endsWith(".jsonl"))
		.map((n) => {
			const path = join(dir, n);
			try {
				const session = readSession(path);
				return { path, session, id: session.header.id, name: nameOf(session), first: firstUserText(session), messages: messageTexts(session).length, modified: statSync(path).mtimeMs };
			} catch {
				return null;
			}
		})
		.filter((x): x is NonNullable<typeof x> => !!x && x.messages > 0)
		.sort((a, b) => b.modified - a.modified);
}

export async function sendCommand(o: HandoffOptions & { to: "server" | "phone"; repo?: string }): Promise<number> {
	if (o.to === "phone") return (await import("./phone.ts")).sendPhone(o);
	const { t, s, say, ask, rl, interactive, step } = setup(o);
	const h = t.handoff;
	try {
		const here = realpathSync(o.cwd ?? process.cwd());
		const chats = localChats(here);
		if (!chats.length) {
			console.error(h.noLocal);
			return 2;
		}
		const picked = o.chat ? chooseChat(chats, o.chat) : chats[0]!;
		if (!picked) {
			console.error(h.noMatch(o.chat!));
			return 2;
		}
		let session = picked.session;
		if (tooNew(session)) return fail(h.tooNew);
		if (tooOld(session)) return fail(h.tooOld);
		const p = linkPaths(dataDir());
		const before = readHandoffs(p.dir)[session.header.id];
		if (before) say(s.warn(h.alreadySent(new Date(before.at).toLocaleString(o.lang === "id" ? "id-ID" : "en-GB"))));

		const local = identify(here);
		const top = spawnSync("git", ["-C", here, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
		if (top.status !== 0) return fail(h.notGitSend);
		const head = spawnSync("git", ["-C", local.root, "rev-parse", "--verify", "--quiet", "HEAD"], { encoding: "utf8" });
		if (head.status !== 0) return fail(h.noCommit);

		let remote = o.remote;
		if (!remote) {
			const r = openRemote(o.lang);
			if ("problem" in r) {
				console.error(r.problem);
				return 2;
			}
			remote = r.remote;
		}
		const server = remote;
		const found = await step(h.reaching(server.label), () => probe(server));
		if (!found.setup) return fail(t.link.not_setup);

		// Rahasia di dalam chat: ditanyakan sebelum ada yang keluar (rancangan sinkron 13).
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

		const name = nameOf(session) ?? firstUserText(session) ?? t.attach.untitled;
		const hits = await step(h.finding(server.label), () => findProject(server, SERVER_WORKSPACE, local.key));
		const status = spawnSync("git", ["-C", local.root, "status", "--porcelain"], { encoding: "utf8" }).stdout.trim();
		say(h.summary);
		say(`  · ${h.sumChat(name, messageTexts(session).length)}`);
		say(`  · ${h.sumCode(!!status)}`);
		say(`  · ${h.sumTarget(`${remote.label}:${hits.hits[0] ?? `${hits.workspace}/${basename(local.root)}`}`)}`);
		if (!o.yes) {
			const a = interactive ? await ask(h.confirm) : null;
			if (!yes(a)) {
				say(h.cancelled);
				return 1;
			}
		}

		const id = session.header.id;
		const handoffId = uuidv7();
		let serverRoot: string;
		let mode: string | null = null;
		const snapBase = async (base: string | null) => snapshot(localRunner, local.root, handoffId, base && hasCommit(local.root, base) ? base : null);
		const sendCode = (dir: string) =>
			step(h.sendingCode, async () => {
				const info = await repoInfo(server, dir);
				const snap = await snapBase(info.head ?? null);
				return { snap, applied: await applySnapshot(server, dir, handoffId, info.head ?? "", snap.bundle) };
			});
		let left: string[] = [];
		if (hits.hits.length) {
			serverRoot = hits.hits[0]!;
			if (hits.hits.length > 1) say(s.dim(h.manyHits(serverRoot)));
			const { snap, applied } = await sendCode(serverRoot);
			left = snap.secrets;
			serverRoot = applied.dir;
			mode = applied.mode;
			if (applied.mode === "worktree") say(h.worktree(applied.dir, applied.branch ?? "", applied.reason === "dirty" ? h.whyDirty : h.whyOther));
		} else if (local.remote) {
			const target = `${hits.workspace}/${basename(local.root)}`;
			const url = local.remote;
			try {
				await step(h.serverClone(url), () => cloneRepo(server, url, target, local.branch));
			} catch (e) {
				return fail(h.serverCloneFailed((e as Error).message));
			}
			const { snap, applied } = await sendCode(target);
			left = snap.secrets;
			serverRoot = applied.dir;
			mode = applied.mode;
			if (applied.mode === "worktree") say(h.worktree(applied.dir, applied.branch ?? "", applied.reason === "dirty" ? h.whyDirty : h.whyOther));
		} else {
			say(s.dim(h.serverBundle));
			const snap = await snapBase(null);
			left = snap.secrets;
			const target = `${hits.workspace}/${basename(local.root)}`;
			serverRoot = (await step(h.sendingCode, () => cloneFromBundle(server, target, handoffId, snap.bundle))).dir;
		}
		if (left.length) say(s.warn(h.leftBehind(left.join(", "))));

		const newCwd = local.rel ? `${serverRoot}/${local.rel}` : serverRoot;
		const note = { from: "GripHub Code di laptop", to: `server (${remote.label})`, oldCwd: session.header.cwd, newCwd, leftBehind: left };
		// Id yang sudah ada di server berarti chat itu pernah ke sana: kirim sebagai chat baru, jangan pernah menimpa.
		const chat = session;
		const moved = await step(h.sendingChat, async () => {
			const out = (await chatExists(server, SERVER_AGENT_DIR, id)) ? fork(chat, { cwd: newCwd, note }) : relocate(chat, { cwd: newCwd, note });
			await writeChat(server, SERVER_AGENT_DIR, out);
			return out;
		});
		recordHandoff(p.dir, { id, to: "server", at: Date.now(), targetId: moved.header.id, where: `${remote.label}:${newCwd}` });
		say(s.ok(`${s.sym.ok} ${h.sent(name)}`));
		if (mode === "applied") say(h.applied(serverRoot));
		say(h.phoneHint);
		say(s.dim(h.localReadOnly));
		return 0;
	} catch (e) {
		return fail(h.failed(linkProblem(e, o.lang)));
	} finally {
		rl.close();
	}
}

/** Salinan chat dengan rahasia disamarkan; baris yang tidak lagi JSON sah membatalkan penyamaran. */
export function maskSession(session: Session): Session {
	const text = serialize(session)
		.split("\n")
		.map((line) => (line ? maskSecrets(line, (k) => `[rahasia ${k} disamarkan]`).text : line))
		.join("\n");
	return parseSession(text);
}
