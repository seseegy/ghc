/**
 * `griphub attach`: melanjutkan chat yang terbuka di agent server dari terminal.
 *
 * Tampilannya baris demi baris (bukan TUI penuh): riwayat singkat, jawaban per paragraf dengan penggambar markdown
 * yang sama dengan chat lokal, kartu izin, dan kabar sambungan. Pesan pengguna digambar dari gema host
 * (`message_start` peran `user`), bukan saat diketik, jadi pesan yang sama tidak pernah muncul dua kali dan pesan dari
 * HP pun tampil.
 *
 * Disiplin chat (rancangan sinkron 1.6, temuan S1): pada host yang melayani satu perangkat, ghc tidak memindah chat
 * kecuali diminta. Bila pengguna memindahnya, saat keluar ghc membuka lagi chat semula lalu meminta host memulai ulang
 * saat senggang, supaya app memuat ulang dan tidak mencampur isi dua chat.
 */

import { basename } from "node:path";
import { createInterface, type Interface } from "node:readline";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { CommandError, HubClient, probe, type Remote, sharesConnection, type Status } from "@griphub-code/link";
import { duration } from "../format.ts";
import type { Lang } from "../text.ts";
import { makeMarkdown } from "../ui/markdown.ts";
import { appearanceFromEnv, colorDepth, makeStyle, type Style, unicodeTerminal } from "../ui/style.ts";
import { linkProblem, openRemote } from "./remote.ts";
import { LINK_TEXT, type LinkText } from "./text.ts";
import { waiting, wantsMotion } from "../wait.ts";

export interface AttachOptions {
	lang: Lang;
	takeover?: boolean;
	check?: boolean;
	/** Untuk uji: masukan dan keluaran selain terminal. */
	input?: NodeJS.ReadableStream;
	output?: NodeJS.WritableStream;
	remote?: Remote;
	width?: number;
	backoffMs?: number[];
}

/** Ringkasan isi pesan pi menjadi teks dan nama tool. */
export function textOf(message: any): string {
	const c = message?.content;
	if (typeof c === "string") return c;
	if (!Array.isArray(c)) return "";
	return c
		.filter((p: any) => p?.type === "text" && typeof p.text === "string")
		.map((p: any) => p.text)
		.join("");
}

const toolsOf = (message: any): { name: string; args: any }[] =>
	Array.isArray(message?.content) ? message.content.filter((p: any) => p?.type === "toolCall").map((p: any) => ({ name: String(p.name), args: p.arguments })) : [];

export function toolSummary(name: string, args: any): string {
	const a = args && typeof args === "object" ? args : {};
	const detail = a.command ?? a.path ?? a.file_path ?? a.pattern ?? a.query ?? a.url ?? "";
	return detail ? `${name}  ${String(detail).split("\n")[0]!.slice(0, 160)}` : name;
}

/**
 * Bagian tampilan yang tidak bergantung pada terminal: record host masuk, baris keluar. Dipisah supaya bisa diuji.
 */
export class Transcript {
	private text = "";
	private readonly s: Style;
	private readonly t: LinkText;
	private readonly width: number;
	constructor(s: Style, t: LinkText, width: number) {
		this.s = s;
		this.t = t;
		this.width = width;
	}

	user(text: string): string[] {
		const lines = wrapTextWithAnsi(text, Math.max(10, this.width - 2));
		return lines.map((l, i) => `${i === 0 ? this.s.accent(`${this.s.sym.prompt} `) : "  "}${l}`);
	}

	private markdown(text: string): string[] {
		if (!text.trim()) return [];
		// Penggambar mengisi baris sampai lebar layar; di tampilan baris, spasi itu hanya mengotori salinan teks.
		return makeMarkdown(text, this.s)
			.render(this.width)
			.map((l) => l.replace(/ +((?:\x1b\[[0-9;]*m)*)$/, "$1"));
	}

	/** Potongan jawaban; paragraf yang sudah utuh langsung digambar, sisanya menunggu. */
	delta(delta: string): string[] {
		this.text += delta;
		const out: string[] = [];
		for (;;) {
			const cut = this.paragraphEnd();
			if (cut < 0) break;
			out.push(...this.markdown(this.text.slice(0, cut)), "");
			this.text = this.text.slice(cut).replace(/^\n+/, "");
		}
		return out;
	}

	/** Akhir paragraf pertama di luar blok kode, atau -1. */
	private paragraphEnd(): number {
		let inCode = false;
		let i = 0;
		const lines = this.text.split("\n");
		for (let n = 0; n < lines.length - 1; n++) {
			const line = lines[n]!;
			if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
			i += line.length + 1;
			if (!inCode && line.trim() === "" && n > 0) return i;
		}
		return -1;
	}

	/** Jawaban selesai: sisa teks digambar. */
	end(): string[] {
		const rest = this.markdown(this.text);
		this.text = "";
		return rest;
	}

	/** Riwayat chat dari `messages`: beberapa pesan terakhir. */
	history(messages: any[], keep = 6): string[] {
		const shown = messages.filter((m) => m?.role === "user" || m?.role === "assistant");
		const start = Math.max(0, shown.length - keep);
		const out: string[] = [];
		if (start > 0) out.push(this.s.dim(this.t.attach.hidden(start)));
		for (const m of shown.slice(start)) {
			if (m.role === "user") out.push(...this.user(textOf(m)));
			else {
				for (const tool of toolsOf(m)) out.push(this.s.dim(`• ${toolSummary(tool.name, tool.args)}`));
				out.push(...this.markdown(textOf(m)));
			}
			out.push("");
		}
		return out;
	}
}

export async function attachCommand(o: AttachOptions): Promise<number> {
	const t = LINK_TEXT[o.lang];
	const output = o.output ?? process.stdout;
	const input = o.input ?? process.stdin;
	const tty = output === process.stdout && process.stdout.isTTY && input === process.stdin && process.stdin.isTTY;
	const s = makeStyle({ depth: tty ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: tty && wantsMotion(), bare: !tty });
	const width = o.width ?? (tty ? process.stdout.columns || 100 : 100);
	const write = (line = "") => void output.write(`${line}\n`);

	let remote = o.remote;
	let local = false;
	if (!remote) {
		const r = openRemote(o.lang);
		if ("problem" in r) {
			console.error(r.problem);
			return 2;
		}
		remote = r.remote;
		local = r.local;
	}

	// Diperiksa sebelum tersambung: pada host versi sekarang, tersambung saja sudah memutus HP.
	let shared = false;
	if (!local) {
		try {
			const target = remote;
			const found = await waiting(LINK_TEXT[o.lang].handoff.reaching(target.label), o.lang, () => probe(target));
			if (!found.setup) {
				console.error(t.link.not_setup);
				return 1;
			}
			shared = sharesConnection(found.info);
		} catch (e) {
			console.error(linkProblem(e, o.lang));
			return 1;
		}
	}
	if (o.check) {
		write(t.attach.checkOk(remote.label, shared));
		return 0;
	}

	const rl: Interface = createInterface({ input, output, terminal: tty, historySize: 200 });
	const lines = rl[Symbol.asyncIterator]();
	let asking = false;
	const ask = async (question: string): Promise<string | null> => {
		asking = true;
		output.write(question);
		const r = await lines.next();
		asking = false;
		return r.done ? null : String(r.value).trim();
	};

	if (!shared && !o.takeover) {
		const answer = await ask(t.attach.takeoverAsk);
		if (!answer || !/^(y|ya|yes)$/i.test(answer)) {
			write(t.pair.cancelled);
			rl.close();
			return 0;
		}
	}

	const view = new Transcript(s, t, width);
	/** Menulis di atas baris ketik tanpa merusaknya. */
	const show = (out: string[]) => {
		if (!out.length) return;
		if (!tty) return void out.forEach(write);
		clearInput();
		for (const l of out) for (const row of wrapTextWithAnsi(l, output === process.stdout ? process.stdout.columns || width : width)) write(row);
		if (!asking && !ended) rl.prompt(true);
	};
	/** Menghapus baris ketik beserta lipatannya; `rl.prompt(true)` menggambarnya lagi dengan isi dan kursor yang sama. */
	const clearInput = () => {
		const up = rl.getCursorPos().rows;
		output.write(`\r${up ? `\x1b[${up}A` : ""}\x1b[0J`);
	};

	write(s.dim(t.attach.connecting(remote.label)));
	const client = new HubClient({ dial: () => remote!.attach(), backoffMs: o.backoffMs });
	let origin: string | null = null;
	let current: { sessionFile: string | null; sessionId: string; sessionName: string | null; cwd: string; isStreaming: boolean } | null = null;
	let approval = null as { id: string } | null;
	let writing = false;
	let lastChats: any[] = [];
	let ended = false;
	let exitCode = 0;
	let ctrlC = 0;
	let streaming = false;

	// Jawaban digambar per paragraf, jadi di antaranya bisa lama tidak ada yang baru. Baris ketik yang memperlihatkan bahwa
	// agent bekerja, atau bahwa sambungannya sedang dicari, dan sejak kapan.
	let busySince: number | null = null;
	let retryAt: number | null = null;
	let shown = "";
	const activity = (): string | null => {
		if (approval) return null;
		const now = Date.now();
		if (!client.connected && !ended) return retryAt && retryAt > now ? t.attach.retryIn(duration(Math.max(1_000, retryAt - now), o.lang)) : t.attach.reconnecting;
		if (busySince === null && !writing && !streaming) return null;
		busySince ??= now;
		return `${writing ? t.attach.writing : t.attach.working} ${s.sym.dot} ${duration(now - busySince, o.lang)}`;
	};
	const prompt = () => {
		const doing = tty ? activity() : null;
		if (!doing && !writing && !streaming) busySince = null;
		const mark = s.animate ? s.sym.spinner[Math.floor(Date.now() / 120) % s.sym.spinner.length]! : s.sym.run;
		shown = approval ? t.attach.approvalAsk : doing ? `${s.accent2(mark)} ${s.dim(doing)} ${s.sym.prompt} ` : `${s.sym.prompt} `;
		rl.setPrompt(shown);
	};
	/** Baris ketik digambar ulang hanya selama ada yang bergerak di sana. */
	const motion = tty
		? setInterval(() => {
				if (asking || ended) return;
				const before = shown;
				prompt();
				if (shown !== before) rl.prompt(true);
			}, 120)
		: null;
	motion?.unref();
	/** Pesan yang baru dikirim digambar oleh gema host, jadi baris ketiknya dihapus supaya tidak tampil dua kali. */
	const isMessage = (line: string) => line.trim() !== "" && !/^\//.test(line.trim());
	if (tty)
		rl.on("line", (line) => {
			if (asking || approval || !isMessage(line)) return;
			output.write(`\x1b[${Math.floor(visibleWidth(shown + line) / (process.stdout.columns || width)) + 1}A\x1b[0J`);
		});
	/** Pesan yang pasti belum terkirim kembali ke baris ketik, bukan hilang. */
	const giveBack = (text: string) => {
		if (!tty) return;
		// Yang sedang diketik tidak dicampur; pesan lamanya cukup diperlihatkan untuk disalin.
		if (rl.line) return show(view.user(text));
		rl.prompt(true);
		rl.write(text);
	};

	const loadAll = async (heading: string | null) => {
		// Semuanya dibaca lagi dari host. Kartu izin dari host yang sudah mati tidak bisa dijawab dan akan menelan pesan
		// berikutnya; potongan jawaban yang terputus akan menempel di depan jawaban baru.
		approval = null;
		writing = false;
		view.end();
		prompt();
		const st = await client.request("state");
		current = st;
		streaming = !!st.isStreaming;
		origin ??= st.sessionFile ?? null;
		const messages = await client.request("messages");
		const pending = await client.request("approvals_pending").catch(() => []);
		const out: string[] = [];
		if (heading) out.push(heading);
		out.push(s.bold(t.attach.connected(remote!.label, basename(st.cwd ?? "") || "/", st.sessionName ?? t.attach.untitled)), "");
		out.push(...view.history(Array.isArray(messages) ? messages : []));
		if (st.isStreaming) out.push(s.accent2(t.attach.busy));
		show(out);
		for (const a of Array.isArray(pending) ? pending : []) if (a?.type === "approval" || a?.approvalId) showApproval(a);
	};

	const showApproval = (a: any) => {
		approval = { id: String(a.approvalId) };
		prompt();
		show([
			s.warn(`${s.sym.ask} ${t.attach.approval(String(a.toolName ?? "tool"))}`),
			`  ${String(a.summary ?? "").split("\n").slice(0, 6).join("\n  ")}`,
			...(a.reason ? [s.dim(`  ${t.attach.reason(String(a.reason))}`)] : []),
			s.dim(`  ${t.attach.approvalKeys}`),
		]);
	};

	client.on("record", (r: any) => {
		switch (r.type) {
			case "event": {
				const e = r.event ?? {};
				if (e.type === "message_start" && e.message?.role === "user") {
					if (writing) show(view.end());
					writing = false;
					show(view.user(textOf(e.message)));
				} else if (e.type === "message_start" && e.message?.role === "assistant") {
					writing = true;
					prompt();
					if (tty) rl.prompt(true);
				} else if (e.type === "message_update" && e.assistantMessageEvent?.type === "text_delta") {
					show(view.delta(String(e.assistantMessageEvent.delta ?? "")));
				} else if (e.type === "message_end" && e.message?.role === "assistant") {
					writing = false;
					prompt();
					show([...view.end(), ""]);
				} else if (e.type === "tool_execution_start") {
					show([s.dim(`• ${toolSummary(String(e.toolName), e.args)}`)]);
				} else if (e.type === "tool_execution_end" && e.isError) {
					show([s.bad(`  ${s.sym.fail} ${String(e.toolName)}`)]);
				} else if (e.type === "agent_start") {
					streaming = true;
				} else if (e.type === "agent_end") {
					streaming = false;
				}
				return;
			}
			case "approval":
				showApproval(r);
				return;
			case "approval_dismiss":
				if (approval?.id === r.approvalId) {
					approval = null;
					prompt();
					show([s.dim(t.attach.answeredElsewhere)]);
				}
				return;
			case "state":
				if (current && r.sessionId && r.sessionId !== current.sessionId) {
					current = { ...current, ...r };
					show([s.warn(t.attach.chatChanged(r.sessionName ?? t.attach.untitled))]);
					void loadAll(null).catch(() => {});
				} else if (current) current = { ...current, ...r };
				return;
			case "error":
				show([s.bad(`${s.sym.fail} ${String(r.message ?? "")}`)]);
				return;
			case "notice":
				if (r.message) show([s.dim(String(r.message))]);
				return;
			case "agent_done":
				streaming = false;
				busySince = null;
				prompt();
				if (tty && !asking) rl.prompt(true);
				return;
		}
	});

	client.on("status", (st: Status) => {
		retryAt = st.state === "waiting" ? Date.now() + st.retryInMs : null;
		prompt();
		if (st.state === "live") {
			if (st.first) void loadAll(null).then(() => show([s.dim(t.attach.help)]), (e) => show([s.bad(t.attach.error(String(e.message)))]));
			else if (st.gap) void loadAll(s.warn(t.attach.caughtUp)).catch(() => {});
			else show([s.ok(t.attach.back)]);
		} else if (st.state === "waiting") {
			show([s.warn(`${t.attach.dropped(Math.round(st.retryInMs / 1000))} ${s.dim(linkProblem(st.error, o.lang))}`)]);
		} else if (st.state === "kicked") {
			show([s.warn(t.attach.kicked)]);
		} else if (st.state === "failed") {
			show([s.bad(`${t.attach.failed} ${linkProblem(st.error, o.lang)}`)]);
			exitCode = 1;
		}
	});

	const finished = client.start().finally(() => motion && clearInterval(motion)).then(() => {
		// Ditendang atau berhenti: tidak ada lagi yang bisa diketik ke server.
		if (!ended) {
			ended = true;
			rl.close();
		}
	});
	prompt();
	if (tty) rl.prompt(true);

	const send = async (text: string) => {
		client.touch();
		try {
			const r = await client.request("prompt", { text });
			if (r && typeof r === "object" && "queued" in r) show([s.dim(tty ? t.attach.queuedText(text) : t.attach.queued)]);
			else if (busySince === null) busySince = Date.now();
		} catch (e) {
			const err = e as CommandError;
			if (err.code === "maybe_delivered") show([...(tty ? view.user(text) : []), s.warn(t.attach.maybe)]);
			else {
				show([err.code === "not_connected" ? s.warn(tty ? t.attach.offlineKept : t.attach.offline) : s.bad(t.attach.hostError(err.message))]);
				giveBack(text);
			}
		}
	};

	const listChats = async () => {
		const all = ((await client.request("sessions")) as any[]).sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0)).slice(0, 15);
		lastChats = all;
		if (!all.length) return show([t.attach.noChats]);
		show([
			t.attach.chats,
			...all.map((c, i) => `${c.id === current?.sessionId ? "●" : " "} ${String(i + 1).padStart(2)}. ${c.name ?? (typeof c.firstMessage === "string" ? c.firstMessage.slice(0, 50) : t.attach.untitled)} ${s.dim(`· ${basename(c.cwd ?? "")} · ${c.messageCount ?? 0}`)}`),
			s.dim(t.attach.switchHint),
		]);
	};

	const switchTo = async (n: number) => {
		const c = lastChats[n - 1];
		if (!c) return show([t.attach.badNumber]);
		if (streaming) return show([t.attach.switchBusy]);
		const yes = await ask(t.attach.switchAsk(c.name ?? t.attach.untitled));
		if (!yes || !/^(y|ya|yes)$/i.test(yes)) return;
		try {
			await client.request("open_session", { path: c.path, cwd: c.cwd });
			await loadAll(null);
		} catch (e) {
			show([s.bad(t.attach.hostError((e as Error).message))]);
		}
	};

	const leave = async () => {
		if (ended) return;
		ended = true;
		if (client.connected) {
			try {
				const st = await client.request("state", {}, { timeoutMs: 10_000 });
				if (!shared && origin && st.sessionFile && st.sessionFile !== origin) {
					write(s.dim(t.attach.restoring));
					if (!st.isStreaming) await client.request("open_session", { path: origin }, { timeoutMs: 10_000 }).catch(() => {});
					await client.request("host_restart", { whenIdle: true }, { timeoutMs: 10_000 }).catch(() => {});
					write(s.dim(t.attach.restartAsked));
				}
				if (st.isStreaming) write(s.dim(t.attach.stillWorking));
			} catch {
				// Tidak tersambung lagi: tidak ada yang bisa dirapikan dari sini.
			}
		}
		client.stop();
		rl.close();
	};

	rl.on("SIGINT", () => {
		if (streaming && ctrlC === 0) {
			ctrlC = 1;
			void client.request("abort").then(() => show([s.dim(t.attach.stopped)]), () => {});
			return;
		}
		if (++ctrlC >= 2) void leave();
		else show([s.dim(t.attach.ctrlC)]);
	});

	for (;;) {
		const r = await lines.next();
		if (r.done || ended) break;
		const line = String(r.value).trim();
		ctrlC = 0;
		client.touch();
		if (approval) {
			if (/^(y|ya|yes)$/i.test(line) || /^(n|no|tidak|t)$/i.test(line)) {
				const allow = /^(y|ya|yes)$/i.test(line);
				const id = approval.id;
				approval = null;
				prompt();
				await client.request("approval_reply", { approvalId: id, allow, always: false }).then(
					() => show([allow ? s.ok(t.attach.allowed) : s.warn(t.attach.denied)]),
					(e) => show([s.bad(t.attach.hostError((e as Error).message))]),
				);
			} else show([s.dim(t.attach.approvalKeys)]);
			if (tty) rl.prompt(true);
			continue;
		}
		if (!line) {
			if (!client.connected) client.retryNow();
			if (tty) rl.prompt(true);
			continue;
		}
		if (/^\/(keluar|exit|quit)$/i.test(line)) break;
		if (/^\/(chats|chat)$/i.test(line)) await listChats().catch((e) => show([s.bad(t.attach.hostError((e as Error).message))]));
		else if (/^\/buka\s+\d+$/i.test(line)) await switchTo(Number(line.split(/\s+/)[1]));
		else if (/^\/(stop|hentikan)$/i.test(line)) {
			if (!streaming) show([t.attach.nothingToStop]);
			else await client.request("abort").then(() => show([s.dim(t.attach.stopped)]), () => {});
		} else if (/^\/(bantuan|help)$/i.test(line)) show([s.dim(t.attach.help)]);
		else await send(line);
		if (tty) rl.prompt(true);
	}
	await leave();
	await finished;
	write(s.dim(t.attach.bye));
	return exitCode;
}
