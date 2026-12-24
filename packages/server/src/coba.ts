/**
 * `griphub server coba`: klien uji di terminal. Menyambung dengan cara yang sama persis dengan app di HP (tautan pairing,
 * empat kata, SSH, protokol, menyusul setelah putus), jadi seluruh jalurnya bisa dicoba sebelum app-nya ada.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { atomicWrite, dataDir } from "@griphub-code/core";
import { type Block, cardSeen, type ChatRow, type Cermin, fingerprint, type FromServer, type Question, readLink } from "@griphub-code/link/hp";
import { ago, credits, duration } from "../../cli/src/format.ts";
import { visible } from "../../cli/src/policy-check.ts";
import type { Lang } from "../../cli/src/text.ts";
import { showAddress } from "./alamat.ts";
import { KATA } from "./kata.ts";
import { GalatKlien, Klien, Terputus } from "./klien.ts";
import { pairPhone } from "./klien-pairing.ts";
import { dialSsh, oneTimeKey, type Tujuan } from "./klien-ssh.ts";
import { privateDir } from "./tempat.ts";

interface Tersimpan {
	address: string;
	port: number;
	user: string;
	hostType: string;
	hostPrint: string;
	name: string;
	device: string;
}

const folder = () => join(dataDir(), "coba");
const lines = (s: string) => s.split("\n").map(visible);

/** Menanyakan kunci servernya, dan menerimanya hanya bila sidiknya sama dengan yang di tautan. */
function trust(s: Pick<Tersimpan, "address" | "port" | "hostType" | "hostPrint">, file: string): boolean {
	const r = spawnSync("ssh-keyscan", ["-T", "10", "-p", String(s.port), "-t", s.hostType.replace(/^ssh-|-sha2-.*$/g, ""), "--", s.address], { encoding: "utf8", timeout: 20_000 });
	for (const l of (r.stdout ?? "").split("\n")) {
		const [, type, key] = l.trim().split(/\s+/);
		if (l.startsWith("#") || type !== s.hostType || !key || fingerprint(key) !== s.hostPrint) continue;
		writeFileSync(file, `${s.port === 22 ? s.address : `[${s.address}]:${s.port}`} ${type} ${key}\n`, { mode: 0o600 });
		return true;
	}
	return false;
}

const target = (s: Tersimpan): Tujuan => ({ ...s, key: join(folder(), s.device), known: join(folder(), `${s.device}.known`) });

function saved(): Tersimpan[] {
	try {
		return readdirSync(folder()).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(folder(), f), "utf8")) as Tersimpan);
	} catch {
		return [];
	}
}

/** Satu baris jawaban di terminal, sebelum layar utamanya ada. */
async function yes(question: string, letters: string): Promise<boolean> {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	const text = await new Promise<string>((done) => {
		rl.question(question, done);
		rl.on("close", () => done(""));
	});
	rl.close();
	return letters.includes(text.trim().toLowerCase().slice(0, 1) || "-");
}

async function pair(text: string, lang: Lang): Promise<Tersimpan | null> {
	const t = KATA[lang].coba;
	const link = readLink(text);
	if (!link) {
		console.error(t.badLink);
		return null;
	}
	if (link.until * 1000 < Date.now()) {
		console.error(t.oldLink);
		return null;
	}
	privateDir(folder());
	const work = join(folder(), `.baru-${process.pid}`);
	mkdirSync(work, { mode: 0o700 });
	try {
		const known = join(work, "known");
		if (!trust(link, known)) {
			console.error(t.badHost(showAddress(link)));
			return null;
		}
		const once = oneTimeKey(link.seed);
		writeFileSync(join(work, "once"), once.file, { mode: 0o600 });
		spawnSync("ssh-keygen", ["-q", "-t", "ecdsa", "-b", "256", "-N", "", "-C", "", "-f", join(work, "key")]);
		const key = readFileSync(join(work, "key.pub"), "utf8").trim().split(" ").slice(0, 2).join(" ");
		let said = "";
		const done = await pairPhone(dialSsh({ ...link, key: join(work, "once"), known }, (x) => (said += x)).stream, {
			host: `${link.hostType} ${link.hostPrint}`, once: once.pub, key, name: t.name(hostname()), lang,
			compare: async (words, server) => {
				console.log(["", t.compare(visible(server)), "", `    ${words.map((w, i) => `${i + 1}. ${w}`).join("   ")}`, ""].join("\n"));
				const ok = await yes(t.same, t.yes);
				if (ok) console.log(t.pressY);
				return ok;
			},
		}).catch((e) => {
			console.error(e instanceof GalatKlien ? visible(e.message) : t.refused(visible(said.trim().split("\n").at(-1) ?? "")));
			return null;
		});
		if (!done) return null;
		const s: Tersimpan = { address: link.address, port: link.port, user: link.user, hostType: link.hostType, hostPrint: link.hostPrint, name: link.name, device: done.device };
		const to = target(s);
		writeFileSync(to.key, readFileSync(join(work, "key")), { mode: 0o600 });
		writeFileSync(to.known, readFileSync(known), { mode: 0o600 });
		atomicWrite(join(folder(), `${s.device}.json`), `${JSON.stringify(s, null, 2)}\n`);
		console.log(t.paired(visible(done.name)));
		return s;
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

function blockLines(b: Block, lang: Lang, names: Map<string, string>): string[] {
	const t = KATA[lang].coba;
	switch (b.k) {
		case "user":
			return ["", ...lines(b.text).map((l, i) => `${i ? "  " : "› "}${l}`), ...(b.device ? [`  (${visible(names.get(b.device) ?? b.device)})`] : [])];
		case "text":
			return lines(b.md);
		case "call":
			return [`• ${visible(b.title)}`];
		case "result":
			return [`  ${b.ok ? t.good : b.state === "denied" ? t.denied : b.state === "stopped" ? t.stopped : t.bad}${b.side ? ` · ${visible(b.side)}` : ""}`];
		case "turn":
			return [`— ${duration(b.ms, lang)} · ${t.credits(credits(b.credits + b.agents, lang))}${b.error ? ` · ${visible(b.error.text)}` : ""}${b.aborted ? ` · ${t.stopped}` : ""}`];
		case "note":
			return lines(b.text);
		case "thought":
			return [];
		default:
			return [`(${b.k})`];
	}
}

function cardLines(q: Question, lang: Lang): string[] {
	const t = KATA[lang].coba;
	const c = q.card;
	return [
		"", `? ${visible(c.title)}`, ...c.body.flatMap((l) => Object.entries(l).flatMap(([k, v]) => lines(v as string).map((x) => `    ${k === "add" ? "+ " : k === "del" ? "- " : k === "code" ? "$ " : ""}${x}`))),
		...(c.facts ?? []).map(([k, v]) => `    ${visible(k)}: ${visible(v)}`), ...c.options.map((o, i) => `  ${i + 1}. ${visible(o.label)}${o.note ? ` ${t.withNote}` : ""}`), t.howAnswer,
	];
}

export async function tryCommand(args: string[], lang: Lang): Promise<number> {
	const t = KATA[lang].coba;
	if (!process.stdin.isTTY || !process.stdout.isTTY) {
		console.error(t.needsTerminal);
		return 2;
	}
	let s: Tersimpan | null | undefined;
	if (args[0]?.startsWith("griphub-code:")) s = await pair(args.join(""), lang);
	else {
		const all = saved();
		s = args[0] ? all.find((x) => x.device === args[0] || x.name === args[0]) : all.at(-1);
		if (!s) {
			console.error(all.length ? [t.which, ...all.map((x) => `  ${x.device}  ${visible(x.name)}`)].join("\n") : t.first);
			return 2;
		}
	}
	return s ? session(s, lang) : 1;
}

async function session(s: Tersimpan, lang: Lang): Promise<number> {
	const t = KATA[lang].coba;
	const k = new Klien({ lang });
	const names = new Map<string, string>();
	const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
	const print = (...all: string[]) => {
		process.stdout.write(`\r\x1b[K${all.join("\n")}\n`);
		rl.prompt(true);
	};
	let now: Cermin | null = null;
	let shown = new Set<string>();
	let listed: ChatRow[] = [];
	let folderNow = "";
	let quit = false;
	let phase = "";
	let refs = 0;
	const ref = () => `coba-${Date.now().toString(36)}-${(++refs).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

	const fresh = () => {
		if (!now) return;
		const all = now.view().filter((x) => !shown.has(x.e));
		for (const x of all) shown.add(x.e);
		const out = all.flatMap((x) => x.v.flatMap((b) => blockLines(b, lang, names)));
		if (out.length) print(...out);
	};
	const list = () => {
		listed = [...k.rows.values()].filter((r) => !r.archived).sort((a, b) => b.at - a.at).slice(0, 20);
		print(...(listed.length ? listed.map((r, i) => `${String(i + 1).padStart(2)}. ${visible(r.title).slice(0, 60)}  (${KATA[lang].server.status.state[r.state]}, ${ago(r.at, lang)})`) : [t.empty]), t.help);
	};
	k.onMessage = (m: FromServer) => {
		if (m.t === "notice" && m.chat === undefined) return print(visible(m.text));
		if (!now || !("chat" in m) || m.chat !== now.chat) return;
		if (m.t === "entry" && now.ready) fresh();
		else if (m.t === "question") print(...cardLines(m, lang));
		else if (m.t === "question.closed") print(m.by ? t.closedBy(visible(m.label ?? ""), visible(m.by.name)) : t.closed(visible(m.label ?? "")));
		else if (m.t === "state" && m.phase !== phase) {
			phase = m.phase;
			if (t.phase[phase]) print(`… ${t.phase[phase]}`);
		} else if (m.t === "error" && m.re === undefined) print(visible(m.text));
	};
	const open = async (chat: string) => {
		if (now) await k.leave(now.chat).catch(() => {});
		shown = new Set();
		now = await k.open(chat);
		phase = now.state.phase;
		folderNow = k.rows.get(chat)?.folder ?? folderNow;
		print(`== ${visible(k.rows.get(chat)?.title ?? "")} · ${visible(folderNow)} ==`);
		fresh();
		if (now.question) print(...cardLines(now.question, lang));
		if (phase === "cut") print(t.cut);
	};
	const failed = (e: unknown) => print(e instanceof GalatKlien ? visible(e.message) : e instanceof Terputus ? t.offline : String((e as Error)?.message));

	const act = async (line: string): Promise<void> => {
		const [cmd, ...rest] = line.split(/\s+/);
		const q = now?.question;
		const pick = /^(\d{1,2})(?:\s+([\s\S]+))?$/.exec(line);
		if (cmd === "/keluar" || cmd === "/quit") return void rl.close();
		if (cmd === "/daftar" || cmd === "/list") return list();
		if (cmd === "/buka" || cmd === "/open") {
			const r = listed[Number(rest[0]) - 1];
			return r ? open(r.chat) : print(t.noSuch);
		}
		if (cmd === "/baru" || cmd === "/new") {
			const [dir, ...words] = rest;
			if (!dir?.startsWith("/") || !words.length) return print(t.newHow);
			return open(await k.send(null, { ref: ref(), folder: dir, text: words.join(" ") }));
		}
		if (!now) return print(t.help);
		if (cmd === "/henti" || cmd === "/stop") return void (await k.request({ t: "stop", chat: now.chat, what: "turn" }));
		if (cmd === "/lanjut" || cmd === "/continue") return void (await k.request({ t: "chat.continue", chat: now.chat, ref: ref() }));
		if (cmd!.startsWith("/")) return print(t.help);
		if (q && pick) {
			const o = q.card.options[Number(pick[1]) - 1];
			if (!o) return print(t.noSuch);
			await k.request({ t: "answer", chat: now.chat, q: q.q, choice: o.id, seen: cardSeen(q.card), ...(pick[2] && { note: pick[2] }) });
			return;
		}
		await k.send(now.chat, { ref: ref(), text: line, how: "steer" });
	};

	/** Menyambung lagi selama belum ditutup, dengan jeda yang makin panjang. */
	const keep = async () => {
		for (let wait = 500; !quit; ) {
			let said = "";
			const { stream, child } = dialSsh(target(s), (x) => (said += x));
			const gone = new Promise<void>((done) => child.once("close", () => done()));
			try {
				await k.attach(stream);
				wait = 500;
				for (const d of (await k.request({ t: "devices" })).devices) names.set(d.id, d.name);
				print(t.connected(visible(k.welcome!.nama), visible(k.welcome!.versi)));
				if (!now) list();
				await gone;
			} catch (e) {
				await Promise.race([gone, new Promise((r) => setTimeout(r, 1_000))]);
				if (e instanceof GalatKlien && ["revoked", "version", "stopped"].includes(e.code)) {
					print(visible(e.message));
					return rl.close();
				}
			}
			if (quit) return;
			if (k.bye === "revoked") {
				print(t.revoked);
				return rl.close();
			}
			if (/Permission denied|verification failed/i.test(said)) {
				print(t.refused(visible(said.trim().split("\n").at(-1)!)));
				return rl.close();
			}
			print(t.again(Math.ceil(wait / 1000)));
			await new Promise((r) => setTimeout(r, wait));
			wait = Math.min(15_000, wait * 2);
		}
	};
	const closed = new Promise<void>((done) => rl.on("close", done));
	rl.on("SIGINT", () => rl.close());
	rl.on("line", (l) => {
		const line = l.trim();
		if (line) void act(line).catch(failed).finally(() => rl.prompt());
		else rl.prompt();
	});
	void keep();
	await closed;
	quit = true;
	k.close();
	console.log();
	return 0;
}
