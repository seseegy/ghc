/**
 * Satu chat: satu mesin, satu berkas, satu antrean. Prosesnya mulai ringan dan hanya membaca berkas chat; mesinnya baru
 * dimuat saat ada yang harus dikerjakan. Di antara dua giliran berkasnya dilepas, jadi terminal bisa membukanya, dan
 * selama itu chat ini hanya bisa dibaca dari HP.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { AUTO_MODEL, changeFact, cleanFact, floorOf, MAX_FACT, type MemoryScope, memoryFiles, parseRule, plainText, readFacts, repoState, RouterFailure, saveTestApproval, type Settings, type UndoPlan } from "@griphub-code/core";
import { type ChatSettings, HpError, type Phone, THINKING } from "@griphub-code/link/hp";
import { Engine, EngineError, type EngineEvent, type EngineHost, ENTRY, type Origin, outOfCredits, outputDir, type QueuedMessage, sessionDir } from "../../cli/src/agent/engine.ts";
import { grouped, pastAgents, pickAgent } from "../../cli/src/agent/agent-log.ts";
import { LONGEST_WAIT_MS, MAX_REFUSED, type TermsMeter, type TurnTerms } from "../../cli/src/agent/terms.ts";
import { OpenChats } from "../../cli/src/agent/open-chats.ts";
import { chosenInstructions, cleanInstructions } from "../../cli/src/agent/entries.ts";
import { loadPi, type Pi } from "../../cli/src/agent/pi.ts";
import { reviewTask } from "../../cli/src/kinds.ts";
import { attach } from "../../cli/src/attach.ts";
import { firstChoice, isSecretChange, secretsIn } from "../../cli/src/committing.ts";
import { openFolder } from "../../cli/src/folder.ts";
import { noModelText, testLine } from "../../cli/src/messages.ts";
import { visible } from "../../cli/src/policy-check.ts";
import type { Services } from "../../cli/src/services.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import type { ChatKind, Cut, Hidup, KeChat, Kirim, Masuk, Pilihan, Tugas } from "./antar.ts";
import { BerkasChat, toDisk } from "./berkas.ts";
import { agentPage, costs, exportText, type Foto, holder, picture, piece, readProject, receive } from "./isi.ts";
import * as kartu from "./kartu.ts";
import { media } from "./media.ts";
import { Pratinjauan } from "./pratinjau.ts";
import { Siaran } from "./siaran.ts";
import { drawBranch, type Drawn, Gambar, origins, textOf, typed } from "./tampil.ts";
import { type By, Pertanyaan, questions } from "./tanya.ts";
import { Galat, hpErrorText, hpLimitText, TEKS } from "./teks.ts";
import { agentBlock } from "./pemeriksa.ts";

/** Asal pesan seperti yang ditulis ke berkas chat. */
const originOf = (m: Masuk): Origin => ({ ref: m.ref, ...(m.device && { device: m.device }), ...(m.job && { job: { name: m.job.name, at: m.job.at } }) });

export type Mulai = Extract<KeChat, { t: "start" }>;

const LANGS: Lang[] = ["id", "en"];
/** Entri yang dikirim saat chat dibuka pertama kali; sisanya diminta dengan `chat.older`. */
const FIRST = 200;
/** Menyusul lebih dari ini lebih mahal daripada mulai lagi dari yang terbaru. */
const CATCH_UP = 1_000;
const OUTPUT = 128 * 1024;
/** Sisi terpanjang gambar pratinjau di HP. */
const SMALL = 480;
const LOOK_MS = 1_500;
/** Server MCP yang lebih lambat dari ini menyusul di giliran berikutnya. */
const MCP_WAIT_MS = 8_000;


interface Rencana {
	id: string;
	e: string;
	plan: UndoPlan | null;
	print: string;
}

export interface Pilih {
	/** Hanya untuk tes. */
	pace?: number;
	settleDelays?: number[];
	mcpPatience?: number;
}

export class Obrolan {
	private readonly o: Mulai;
	private readonly s: Services;
	private readonly send: Kirim;
	private readonly tune: Pilih;
	private readonly siaran: Siaran;
	private readonly tanya: Pertanyaan;
	private readonly marks: OpenChats;
	private file: string | null;
	private berkas: BerkasChat | null = null;
	private pi: Pi | null = null;
	private engine: Engine | null = null;
	private settings: Settings;
	/** Folder berisi setelan atau skill sendiri, dan pengguna belum ditanya apakah dipercaya. */
	private unasked = false;
	/** Isi folder yang dilewati karenanya, untuk hasil otomasi yang tidak menunggu siapa pun. */
	private untrusted: string[] = [];
	private loading: Promise<Engine> | null = null;
	private pick: Pilihan;
	/** Ukuran berkas saat terakhir dilepas; berbeda berarti terminal menulis di antaranya. */
	private left = 0;
	private terminal = false;

	/** Pesan yang belum diserahkan ke mesin, urut. */
	private waiting: Masuk[];
	/** Sampai pengguna menekan Lanjutkan atau mengirim pesan, yang tersisa dari sebelum putus tidak dijalankan sendiri. */
	private held: boolean;
	private cut: Cut | null;
	private known = new Set<string>();
	/** Yang sudah diserahkan dan belum pasti terjawab. */
	private handed = new Map<string, Masuk>();
	private slot: "none" | "wanted" | "mine" | "lent" | "back" = "none";
	/** Melanjutkan giliran yang jatahnya sudah kembali. */
	private again: (() => void) | null = null;
	/** Pesan terjadwal terakhir yang jalan di sini, untuk mencatat biayanya. */
	private spending: { ref: string; meter: TermsMeter; told: number } | null = null;
	private draining = false;
	private stopPrepare: AbortController | null = null;
	/** Perintah `!` atau tes yang sedang dijalankan atas permintaan pengguna. */
	private byHand: AbortController | null = null;
	private over: Hidup["over"];
	/** Pesan terjadwal yang gilirannya sedang jalan. */
	private job: string | null = null;
	private readonly small = new Map<string, Foto>();
	private readonly looks = new Pratinjauan();
	/** Kartu rencana yang ditawarkan setelah giliran selesai, bukan dari dalam giliran. */
	private offering: AbortController | null = null;
	private planShown = false;
	private budgetScope: "session" | "daily" | null = null;

	private undoing: Rencana | null = null;
	private count = 0;
	private lastLive = "";
	private look: NodeJS.Timeout | null = null;
	private watched = false;
	private quitting = false;

	constructor(o: Mulai, services: Services, send: Kirim, tune: Pilih = {}) {
		this.o = o;
		this.s = services;
		this.send = (m) => {
			// Selagi berhenti, keadaan terakhir di induk harus tetap "sedang jalan".
			if (this.quitting && (m.t === "live" || m.t === "free" || m.t === "want")) return;
			send(m);
		};
		this.tune = tune;
		this.settings = { ...services.settings };
		this.pick = { ...o.pick };
		this.file = o.file;
		this.cut = o.cut;
		this.waiting = [...o.left];
		this.held = o.cut !== null || o.left.some((m) => !m.job);
		this.marks = new OpenChats(services.paths.cache, "server");
		this.siaran = new Siaran({
			project: o.folder,
			from: { queue: () => this.queue(), jobs: () => this.engine?.jobs.all ?? [], settings: () => this.setting() },
			send: (lang, m) => this.send({ t: "out", lang, m }),
		});
		this.tanya = new Pertanyaan(
			{
				opened: (q, cards) => {
					this.siaran.flush();
					for (const lang of LANGS) this.send({ t: "out", lang, m: { t: "question", ...q, card: cards[lang] } });
					this.report();
				},
				closed: (m) => {
					this.siaran.flush();
					for (const lang of LANGS) this.send({ t: "out", lang, m: { t: "question.closed", ...m(lang) } });
					this.report();
					if (this.waiting.some((x) => x.job)) setImmediate(() => this.kick());
				},
				text: (code, lang) => TEKS[lang].say[code],
			},
			o.mark,
		);
		if (this.file) {
			this.berkas = new BerkasChat(this.file);
			this.berkas.read();
			this.left = this.berkas.size;
			this.terminal = this.marks.holder(this.file) !== null;
			if (!this.terminal) this.repair();
		}
		this.siaran.rebase(this.branch());
		for (const from of origins(this.branch()).values()) this.known.add(from.ref);
		for (const m of this.waiting) this.known.add(m.ref);
		if (this.held) this.siaran.interrupted(this.cut ?? { at: Date.now(), why: "restart" });
		this.look = setInterval(() => void this.checkTerminal().catch((e) => this.s.log("terminal", e)), LOOK_MS);
		this.look.unref();
		this.send({ t: "ready" });
		this.report();
		// Pesan jadwal yang belum sempat dibaca sebelum layanan atau proses ini mati. Tidak ada yang akan menekan Lanjutkan.
		if (this.waiting.some((m) => m.job)) setImmediate(() => this.kick());
	}

	// --- keadaan --------------------------------------------------------------------------------------------------------

	private branch(): any[] {
		return this.engine?.isOpen ? (this.engine.session.sessionManager.getBranch() as any[]) : (this.berkas?.branch() ?? []);
	}

	private get busy(): boolean {
		return this.engine?.isOpen === true && this.engine.busy;
	}

	private queue(): QueuedMessage[] {
		return [...this.waiting.map((m): QueuedMessage => ({ text: m.text, how: m.how, from: [{ ref: m.ref, ...(m.device && { device: m.device }) }], ...(m.images?.length && { images: m.images.length }) })), ...(this.engine?.isOpen ? this.engine.queue() : [])];
	}

	private setting(): ChatSettings {
		const level = (v: unknown): ChatSettings["thinking"] => (THINKING.includes(v as any) ? (v as ChatSettings["thinking"]) : "medium");
		const e = this.engine;
		if (e?.isOpen) {
			const percent = e.contextPercent();
			return { model: e.isAuto ? AUTO_MODEL : e.currentModel(), thinking: level(e.session.thinkingLevel), mode: e.busy ? e.acting : e.mode, context: percent === null ? null : percent / 100 };
		}
		const last = (type: string) => this.branch().findLast((x) => x.type === type);
		return {
			model: this.pick.model ?? last("model_change")?.modelId ?? this.settings.model,
			thinking: this.pick.thinking ?? level(last("thinking_level_change")?.thinkingLevel ?? this.settings.thinking),
			mode: this.pick.mode ?? this.settings.mode,
			context: null,
		};
	}

	/** Mengabarkan keadaan singkat bila berubah. */
	/** Giliran sedang jalan di sini, walaupun jatahnya dipinjamkan selama menunggu jawaban. */
	private get holds(): boolean {
		return this.slot === "mine" || this.slot === "lent" || this.slot === "back";
	}

	private report(): void {
		const q = this.tanya.kind;
		const phase = this.siaran.phase;
		const running = this.busy || this.holds;
		const state: Hidup["state"] = this.terminal ? "terminal" : q ? "waiting" : phase === "queued" ? "queued" : running ? "running" : this.held ? "cut" : "idle";
		const asking = (lang: Lang) => {
			const card = this.tanya.open(lang)?.card;
			// Pertanyaan agent disebut isinya: judulnya sama untuk semua pertanyaan.
			return card?.ask ? `${card.title}: ${card.ask[0]!.question.replace(/\s+/g, " ")}` : card?.title;
		};
		const line = (lang: Lang) => (asking(lang) ?? (running ? this.siaran.now(lang) : "")).slice(0, 1_000);
		const live: Hidup = { running, state, question: q, line: { id: line("id"), en: line("en") }, pick: this.pick, cut: this.held ? this.cut : null, jobs: (this.engine?.jobs.active.length ?? 0) + (this.engine?.looseAgents ?? 0), ...(q && { asked: this.tanya.at! }), ...(this.slot === "lent" && { aside: true as const }), ...(this.over && { over: this.over }) };
		const now = JSON.stringify(live);
		if (now === this.lastLive) return;
		this.lastLive = now;
		this.send({ t: "live", live });
	}

	private notice(code: string, text: (lang: Lang) => string): void {
		this.siaran.notice(code, text);
	}

	// --- menonton -------------------------------------------------------------------------------------------------------

	private drawn(lang: Lang): Drawn[] {
		return drawBranch(this.branch(), new Gambar(lang, this.o.folder));
	}

	private snapshot(lang: Lang, older?: boolean) {
		return {
			t: "snapshot" as const, tip: this.siaran.tip, set: this.setting(),
			live: { ...this.siaran.live(lang), question: this.tanya.open(lang) },
			...(this.terminal && { terminal: true }),
			...(older !== undefined && { older }),
		};
	}

	/** Semua yang belum dimiliki penontonnya, lalu potret keadaan. Sesudah ini ia menerima siaran yang sama dengan yang lain. */
	private open(m: Extract<KeChat, { t: "open" }>): void {
		this.siaran.flush();
		const all = this.drawn(m.lang);
		this.send({ t: "join", v: m.v });
		const seen = m.after === undefined ? -1 : all.findIndex((x) => x.e === m.after);
		const fresh = seen < 0 || all.length - seen > CATCH_UP;
		const from = fresh ? Math.max(0, all.length - (m.limit ?? FIRST)) : seen + 1;
		if (fresh && m.after !== undefined) this.send({ t: "to", v: m.v, m: { t: "reset", tip: null } });
		for (const x of all.slice(from)) this.send({ t: "to", v: m.v, m: { t: "entry", ...x } });
		this.send({ t: "to", v: m.v, m: this.snapshot(m.lang, fresh ? from > 0 : undefined) });
		this.send({ t: "ok", n: m.n });
	}

	private resync(): void {
		this.siaran.flush();
		for (const lang of LANGS) this.send({ t: "out", lang, m: this.snapshot(lang) });
		this.report();
	}

	/** Berkasnya bisa sedang dipakai terminal. Selama itu tidak ada yang ditulis dari sini, dan isinya diikuti dari berkas. */
	private async checkTerminal(): Promise<void> {
		if (!this.file || this.quitting || this.loading || this.holds || this.busy || this.draining) return;
		if (!this.watched && !this.engine) return;
		const held = this.marks.holder(this.file) !== null;
		const changed = held !== this.terminal;
		this.terminal = held;
		if (held && this.engine) await this.unload();
		if (!this.engine && existsSync(this.file)) {
			this.berkas ??= new BerkasChat(this.file);
			const { added, reset } = this.berkas.read();
			if (added.length || reset) {
				this.siaran.rebase(this.branch(), true);
				this.siaran.settings();
				this.send({ t: "changed" });
			}
		}
		if (changed) this.resync();
	}

	private async unload(): Promise<void> {
		const e = this.engine;
		this.engine = null;
		this.berkas = this.file ? new BerkasChat(this.file) : null;
		if (this.berkas && existsSync(this.file!)) this.berkas.read();
		await e?.dispose().catch((x) => this.s.log("dispose", x));
		this.report();
	}

	// --- mesin ----------------------------------------------------------------------------------------------------------

	private guardTerminal(): void {
		if (this.file && this.marks.holder(this.file) !== null) {
			this.terminal = true;
			throw new Galat("in_terminal", "in_terminal");
		}
	}

	/** Mesin yang siap dipakai. [ask]: boleh menanyakan kepercayaan folder; selain itu isi folder yang belum dipercaya diabaikan. */
	private async need(ask: boolean): Promise<Engine> {
		if (this.loading) await this.loading.catch(() => {});
		this.guardTerminal();
		if (this.engine?.isOpen && !(ask && this.unasked)) {
			// Terminal menulis di berkas ini sejak terakhir dilepas. Selama biayanya belum pasti, berkasnya masih dipegang di sini.
			if (this.file && !this.busy && !this.engine.unsettled && existsSync(this.file) && statSync(this.file).size !== this.left) await this.engine.open({ kind: "file", path: this.file });
			this.keepLimit(this.engine);
			return this.engine;
		}
		if (this.engine) await this.unload();
		this.loading = this.load(ask);
		try {
			const engine = await this.loading;
			this.keepLimit(engine);
			return engine;
		} finally {
			this.loading = null;
			this.report();
		}
	}

	/**
	 * Batas yang diatur dari HP pindah ke berkas chatnya begitu chat ini dipegang lagi di sini. Sebelum itu berkasnya mungkin
	 * sedang ditulis terminal, jadi hanya dicatat di [pick].
	 */
	private keepLimit(engine: Engine): void {
		const { limit, ...rest } = this.pick;
		if (limit === undefined) return;
		if (engine.chosenLimit !== limit) engine.setChatLimit(limit);
		if (existsSync(this.file ?? "")) this.pick = rest;
	}

	private async load(ask: boolean): Promise<Engine> {
		const { folder, lang } = this.o;
		try {
			if (!statSync(folder).isDirectory()) throw new Error("not a folder");
			process.chdir(folder);
		} catch {
			throw new Galat("no_folder", "no_folder");
		}
		this.s.reload();
		const loading = loadPi(this.s.paths.agent);
		loading.catch(() => {});
		let skipped = false;
		const trust = await openFolder(this.s, folder, { ...this.s.settings }, {
			ask: async (content, changed) => {
				if (ask) return this.tanya.ask("trust", kartu.trust(content, changed, folder), this.stopPrepare?.signal);
				skipped = true;
				this.untrusted = content.items.map((i) => visible(i.path));
				return null;
			},
		});
		this.pi = await loading;
		this.stopPrepare?.signal.throwIfAborted();
		this.unasked = skipped;
		this.settings = trust.settings;
		const engine = new Engine({
			project: folder, services: this.s, settings: this.settings, mode: this.pick.mode ?? this.settings.mode, place: "server",
			skillDirs: trust.skillDirs, mcpFiles: trust.mcpFiles, kinds: trust.kinds, host: this.host(),
			...(this.tune.pace !== undefined && { pace: this.tune.pace }),
			...(this.tune.settleDelays && { settleDelays: this.tune.settleDelays }),
			...(this.tune.mcpPatience !== undefined && { mcpPatience: this.tune.mcpPatience }),
		});
		if (this.o.daily !== null) engine.budget.setLimit("daily", this.o.daily);
		await engine.load(this.pi);
		// Bisa dimatikan di server selagi mesinnya disiapkan.
		if (engine.mode === "bypass" && this.pick.mode !== "bypass") engine.setMode(this.asking());
		this.engine = engine;
		try {
			const old = this.file && existsSync(this.file) ? this.file : null;
			await engine.open(old ? { kind: "file", path: old } : { kind: "new", id: this.o.chat });
			if (!old && this.pick.limit === undefined) engine.announceLimit();
			engine.hold(false);
			if (this.pick.model) await engine.setModel(this.pick.model).catch((e) => this.s.log("model", e));
			if (this.pick.thinking) engine.setThinking(this.pick.thinking);
		} catch (e) {
			this.engine = null;
			await engine.dispose().catch(() => {});
			throw e;
		}
		this.berkas = null;
		const path = engine.session.sessionManager.getSessionFile();
		if (path && path !== this.file) {
			this.file = path;
			this.send({ t: "file", path });
		}
		this.left = this.size();
		engine.housekeeping();
		const mcp = engine.mcp.start((m) => {
			if (m.state === "failed" || m.state === "needs_login") this.notice("mcp", (l) => TEXT[l].mcp.down(m.entry.name, m.state === "needs_login" ? TEXT[l].mcp.needsLogin : visible(m.problem)));
		}).catch((e) => this.s.log("mcp", e));
		if (this.s.key()) {
			void this.s.account.refresh(20_000).catch(() => {});
			void this.s.models.refresh().then((m) => m.length && this.engine === engine && engine.registerModels(), () => {});
		}
		void this.s.models.refreshRank().catch(() => {});
		this.siaran.settings();
		// Dari HP, pesan pertama datang bersama chatnya, jadi server MCP diberi waktu supaya alatnya ikut di giliran itu.
		if (ask) await this.sebentar(mcp, MCP_WAIT_MS);
		return engine;
	}

	/** Menunggu [p], paling lama [ms], atau sampai pengguna menghentikannya. */
	private async sebentar(p: Promise<unknown>, ms: number): Promise<void> {
		const stop = this.stopPrepare?.signal;
		let done = () => {};
		const over = new Promise<void>((r) => (done = r));
		const timer = setTimeout(done, ms);
		stop?.addEventListener("abort", done);
		await Promise.race([p, over]);
		clearTimeout(timer);
		stop?.removeEventListener("abort", done);
	}

	private size(): number {
		try {
			return this.file ? statSync(this.file).size : 0;
		} catch {
			return 0;
		}
	}

	private host(): EngineHost {
		const { lang } = this.o;
		const all = questions(this.tanya, { project: this.o.folder, settings: () => this.settings, model: () => this.engine!.currentModel(), balance: () => this.s.account.snapshot().account?.balance ?? null });
		const ask = Object.fromEntries(Object.entries(all).map(([k, f]) => [k, (...a: unknown[]) => this.aside(k === "question", () => (f as (...a: unknown[]) => Promise<unknown>)(...a))])) as typeof all;
		return {
			...ask,
			plan: (text, signal) => {
				this.planShown = true;
				return ask.plan(text, signal);
			},
			budget: async (c, cheaper, signal) => {
				this.budgetScope = c.scope;
				const a = await ask.budget(c, cheaper, signal);
				this.budgetScope = null;
				if (a.action === "raise") {
					if (c.scope === "daily") this.send({ t: "daily", limit: a.to });
					else this.pick = { ...this.pick, limit: a.to };
					this.report();
				}
				return a;
			},
			event: (e) => this.on(e),
			errorText: (e, m) => hpErrorText(e, m, lang),
			limitText: (c) => hpLimitText(c, lang),
			termsText: (l) => TEKS[lang].limit.schedule(l),
			noModelText: (r) => noModelText(r, lang),
		};
	}

	private on(e: EngineEvent): void {
		if (((e.type === "session" && e.event.type === "agent_start") || e.type === "follow") && !this.holds) {
			// Kerja latar yang selesai membangunkan agent tanpa pesan pengguna, atau pengguna melanjutkan satu subagent.
			this.slot = "mine";
			this.engine?.hold(true);
			this.siaran.begin();
			this.send({ t: "taken" });
		}
		if (e.type === "read") {
			this.send({ t: "stage", ref: e.from.ref, stage: "read", e: e.entry });
			this.cut = null;
		} else if (e.type === "returned") for (const f of e.from) this.giveBack(this.handed.get(f.ref) ?? { ref: f.ref, text: "", how: "steer" });
		else if (e.type === "spent") this.send({ t: "spent", credits: e.credits });
		this.siaran.event(e, () => this.branch());
		if (e.type === "calm") {
			// Subagent di luar giliran selesai menulis, jadi berkasnya boleh dibuka terminal lagi.
			if (this.file) toDisk(this.file);
			this.left = this.size();
			if (!this.busy && !this.holds) this.engine?.hold(false);
			this.send({ t: "changed" });
		}
		if (e.type === "turn") this.turned(e);
		else if (e.type === "settled") {
			if (this.file) toDisk(this.file);
			this.left = this.size();
			if (!this.busy && !this.holds) this.engine?.hold(false);
			this.send({ t: "changed" });
		}
		if (e.type === "cost" || e.type === "settled" || e.type === "turn") this.cost();
		this.report();
	}

	/** Biaya jadwal dikabarkan setiap kali berubah, supaya batas hariannya tetap benar walau prosesnya mati di tengah kerja. */
	private cost(): void {
		const x = this.spending;
		if (!x || Math.abs(x.meter.spent - x.told) < 1e-9) return;
		x.told = x.meter.spent;
		this.send({ t: "job.cost", ref: x.ref, credits: x.told });
	}

	/**
	 * Giliran jadwal yang menunggu pengguna tidak memakai apa pun, jadi jatahnya dilepas dan diminta lagi setelah dijawab.
	 * Giliran biasa tetap memegangnya: penggunanya sedang ada di sana.
	 */
	private async aside<T>(choice: boolean, ask: () => Promise<T>): Promise<T> {
		if (this.job === null || this.slot !== "mine") return ask();
		this.slot = "lent";
		this.send({ t: "free" });
		const { answerAfter, denyAfter } = this.engine!.scheduled?.terms ?? { answerAfter: null, denyAfter: 0 };
		this.tanya.patience = (choice ? answerAfter : null) ?? (denyAfter || LONGEST_WAIT_MS);
		try {
			return await ask();
		} finally {
			this.tanya.patience = null;
			if (this.slot === "lent") {
				this.slot = "back";
				this.send({ t: "want" });
				this.report();
				await new Promise<void>((done) => (this.again = done));
			}
		}
	}

	private turned(e: Extract<EngineEvent, { type: "turn" }>): void {
		const { summary: u } = e;
		const engine = this.engine!;
		// Yang masih mengantre setelah gilirannya gagal atau dihentikan tidak akan dibaca siapa pun.
		for (const m of engine.takeWaiting()) for (const f of m.from ?? []) this.giveBack(this.handed.get(f.ref) ?? { ref: f.ref, text: m.text, how: m.how });
		if (!u.unsent) this.handed.clear();
		if (this.job !== null && u.scheduled !== undefined) {
			const model = u.models.at(-1) ?? engine.currentModel();
			const why = u.error && ((l: Lang) => hpErrorText(u.error!, model, l));
			this.send({ t: "job", ref: this.job, over: u.error ? (u.error.code === "limit_schedule" ? "limit" : "failed") : u.aborted ? "stopped" : "ok", ...(why && { text: { id: why("id"), en: why("en") } }), ms: Math.round(u.ms), ...((u.refused || this.unasked) && { refused: [...(this.unasked ? [{ what: this.untrusted.join(", ") }] : []), ...(u.refused ?? [])].slice(0, MAX_REFUSED) }), ...(u.stalled && { stalled: u.stalled.map(visible) }) });
			this.job = null;
		}
		this.over = u.error ? "failed" : u.aborted ? "stopped" : "ok";
		if (u.unsent && u.error && !outOfCredits(u.error)) this.notice("unsent", (l) => hpErrorText(u.error!, u.models.at(-1) ?? engine.currentModel(), l));
		if (this.file) toDisk(this.file);
		this.keepLimit(engine);
		const { model: _m, thinking: _t, ...rest } = this.pick;
		// Sejak ada pesan pertama, model dan tingkat berpikirnya tersimpan di berkas chat sendiri.
		if (existsSync(this.file ?? "")) this.pick = rest;
		this.send({ t: "changed" });
		const planned = !u.error && !u.aborted && engine.mode === "plan" && !this.planShown && looksLikePlan(engine.session.getLastAssistantText() ?? "");
		this.planShown = this.planShown && engine.mode === "plan";
		setImmediate(() => {
			this.siaran.settings();
			this.rest();
			if (planned && !this.busy && !this.waiting.length) void this.offerPlan(engine).catch((x) => this.s.log("plan", x));
		});
	}

	/** Rencana yang ditulis sebagai jawaban biasa mendapat kartu yang sama. */
	private async offerPlan(engine: Engine): Promise<void> {
		const cut = (this.offering = new AbortController());
		const a = await this.tanya.ask("plan", kartu.plan("", this.settings.mode), cut.signal);
		if (this.offering === cut) this.offering = null;
		// Ditutup karena pengguna menulis pesan lain: rencananya masih dibicarakan.
		if (cut.signal.aborted || this.engine !== engine) return;
		// Pesan jadwal yang tiba selagi rencananya menunggu jawaban.
		setImmediate(() => this.kick());
		if (a.action !== "change") {
			engine.leavePlan();
			this.pick = { ...this.pick, mode: engine.mode as NonNullable<Pilihan["mode"]> };
		}
		// Bukan pesan yang diketik, jadi `ref`-nya dibuat di sini.
		if (a.action !== "exit") this.accept({ ref: `s_${this.o.mark}${++this.count}`, text: a.action === "change" ? a.note : TEXT[this.o.lang].ui.runPlan, how: "steer" });
	}

	/** Giliran selesai: jatahnya dilepas, lalu diminta lagi bila masih ada yang menunggu. */
	private rest(): void {
		if (this.busy || this.draining || !this.holds) return;
		this.slot = "none";
		this.again?.();
		this.again = null;
		// Jadwal yang jalan di chat yang terputus tidak menjalankan pesan lama pengguna.
		if (this.held && !this.cut && !this.waiting.length) this.held = false;
		if (this.siaran.phase !== "idle") this.siaran.setPhase("idle");
		if (!this.engine?.unsettled) {
			this.left = this.size();
			this.engine?.hold(false);
		}
		this.send({ t: "free" });
		this.report();
		this.kick();
	}

	// --- pesan ----------------------------------------------------------------------------------------------------------

	private giveBack(m: Masuk): void {
		this.handed.delete(m.ref);
		if (this.quitting) return this.send({ t: "keep", item: m });
		this.known.delete(m.ref);
		this.send({ t: "stage", ref: m.ref, stage: "returned", ...(m.text && { text: m.text }) });
	}

	/** Pesan yang sudah tersimpan di kotak masuk. */
	private accept(item: Masuk): void {
		if (this.known.has(item.ref)) return;
		this.known.add(item.ref);
		if (item.job) {
			if (this.tanya.kind === "empty" && !this.busy) this.tanya.stop();
			// Tidak menyela apa pun: kartu yang terbuka tetap menunggu pengguna, dan yang terputus tetap terputus.
			this.waiting.push(item);
			this.siaran.sendQueue();
			this.report();
			return this.kick();
		}
		this.offering?.abort();
		// Kartu saldo habis dari giliran yang lalu tidak boleh menahan yang ini.
		if (this.tanya.kind === "empty" && !this.busy) this.tanya.stop();
		if (item.resume) {
			// Tombolnya hanya perlu menjadi pesan bila memang ada giliran yang terpotong.
			if (this.cut && unfinished(this.branch())) this.waiting.unshift({ ...item, text: TEKS[item.lang ?? this.o.lang].resume });
			else this.send({ t: "stage", ref: item.ref, stage: "read" });
		} else this.waiting.push(item);
		this.held = false;
		if (this.siaran.phase === "cut") this.siaran.setPhase("idle");
		this.siaran.sendQueue();
		this.report();
		this.kick();
	}

	/**
	 * Pesan yang boleh diserahkan sekarang. Pesan jadwal selalu menjadi giliran sendiri, jadi tidak pernah masuk ke giliran
	 * yang sedang jalan; dan tidak menunggu pengguna menekan Lanjutkan.
	 */
	private next(): Masuk | undefined {
		if (this.busy) return this.held ? undefined : this.waiting.find((m) => !m.job);
		const job = this.offering || this.tanya.kind ? undefined : this.waiting.find((m) => m.job);
		if (this.held) return job;
		return this.waiting[0]?.job ? (job ?? this.waiting.find((m) => !m.job)) : this.waiting[0];
	}

	private terms(j: Tugas): TurnTerms {
		const custom = this.s.isCustom();
		return {
			name: j.name, perm: j.perm, ...(j.agent && { agent: j.agent.id }), credits: custom ? null : j.credits, ms: custom ? j.minutes * 60_000 : null, answerAfter: j.answer === null ? null : j.answer * 60_000, denyAfter: j.need === "deny" ? 0 : LONGEST_WAIT_MS,
			rules: j.allow.flatMap((a) => {
				const r = parseRule(a, this.o.folder);
				return typeof r === "string" ? [] : [r];
			}),
		};
	}

	private kick(): void {
		if (this.quitting || !this.next()) return;
		if (this.holds || this.busy) void this.drain();
		else if (this.slot === "none") {
			this.slot = "wanted";
			this.send({ t: "want" });
		}
	}

	/** Menyerahkan pesan ke mesin satu per satu, sesuai urutan datangnya. */
	private async drain(): Promise<void> {
		if (this.draining) return;
		this.draining = true;
		try {
			for (let item = this.next(); item && !this.quitting; item = this.next()) {
				const first = !this.busy;
				if (first) {
					this.siaran.begin();
					this.report();
				}
				const cut = (this.stopPrepare = new AbortController());
				let ready: { engine: Engine; text: string; images: Foto[] } | null = null;
				try {
					ready = await this.prepare(item, cut.signal);
				} catch (e) {
					if (this.waiting.includes(item)) {
						this.waiting = this.waiting.filter((m) => m !== item);
						if (item.job && !this.quitting) {
							const { text } = this.fault(e);
							this.send({ t: "job", ref: item.ref, over: cut.signal.aborted ? "stopped" : "failed", ...(!cut.signal.aborted && { text: { id: text("id"), en: text("en") } }) });
						}
						this.giveBack(item);
						if (!cut.signal.aborted) this.excuse(e);
					}
				} finally {
					if (this.stopPrepare === cut) this.stopPrepare = null;
				}
				// Selama disiapkan, pesannya bisa ditarik lagi.
				if (!ready || !this.waiting.includes(item) || this.quitting) continue;
				// Selama disiapkan, giliran lain bisa sudah mulai; pesan jadwal menunggu yang itu selesai.
				if (item.job && ready.engine.busy) continue;
				this.waiting = this.waiting.filter((m) => m !== item);
				this.handed.set(item.ref, item);
				ready.engine.hold(true);
				if (item.job) this.job = item.ref;
				if (!ready.engine.busy) this.planShown = false;
				void ready.engine.send(ready.text, ready.images, item.job ? "queue" : item.how, item.text, [originOf(item)], item.job ? this.terms(item.job) : null).catch((e) => {
					this.s.log("send", e);
					if (this.handed.has(item.ref)) this.giveBack(item);
				});
				if (item.job && ready.engine.scheduled) this.spending = { ref: item.ref, meter: ready.engine.scheduled, told: 0 };
				if (item.job) this.siaran.settings();
				this.siaran.sendQueue();
				this.report();
			}
		} finally {
			this.draining = false;
			if (!this.busy) this.rest();
		}
	}

	/** Alasan pesan tidak jadi dikirim. */
	private excuse(e: unknown): void {
		const { code, text } = this.fault(e);
		this.notice(code, text);
	}

	private async prepare(item: Masuk, signal: AbortSignal): Promise<{ engine: Engine; text: string; images: Foto[] }> {
		// Otomasi yang tidak menunggu izin juga tidak menunggu persetujuan isi folder: bekerja tanpa isi itu, dan disebut di hasilnya.
		const engine = await this.need(item.job?.need !== "deny");
		if (!this.s.key()) throw new Galat("login", (l) => TEKS[l].error.noKey);
		if (!this.s.models.snapshot().models.length) {
			await this.s.models.refresh();
			engine.registerModels();
		}
		const a = await attach(this.pi!, this.o.folder, this.s.paths.dir, item.text);
		for (const p of a.problems) this.notice("attach", (l) => TEXT[l].attachProblem(visible(p.path), p.why));
		for (const x of item.images ?? []) a.images.push(await this.picture(x));
		const by = item.job?.agent;
		if (by) {
			// Yang sudah dihapus, diganti, atau belum dipercaya tidak digantikan agent biasa: izinnya bisa lebih longgar.
			if (!engine.kinds().some((k) => k.id === by.id && k.from === by.from)) throw new Galat("choice", (l) => TEKS[l].say.no_agent(by.id));
			a.text = `${a.text}\n\n${agentBlock(by.id)}`;
		}
		if (item.job?.data) a.text = `${a.text}\n\n${item.job.data}`;
		const sent: { block: string }[] = [];
		for (const x of item.files ?? []) sent.push(await receive(this.o.images, x));
		if (sent.length) a.text = `${a.text}\n\n${sent.map((x) => x.block).join("\n\n")}`;
		const named = [...a.files.map((f) => visible(f.path)), ...(item.files ?? []).map((f) => visible(f.name))];
		if (named.length) a.text = await engine.screen(a.text, named.join(", "), signal);
		if (a.images.length && !engine.isAuto && !engine.canSee()) {
			const said = await engine.describe(a.images, item.text, signal);
			if (said === null) throw new Galat("choice", (l) => TEKS[l].notice.vision_no(engine.currentModel()));
			a.text = `${a.text}\n\n${said}`;
			a.images = [];
		}
		signal.throwIfAborted();
		return { engine, text: a.text, images: a.images };
	}

	private async picture(x: { sha: string; mime: string }): Promise<Foto> {
		let data: Buffer;
		try {
			data = readFileSync(join(this.o.images, x.sha));
		} catch {
			throw new Galat("bad_message", "image");
		}
		const small = createHash("sha256").update(data).digest("hex") === x.sha ? await this.pi!.resizeImage(data, x.mime) : null;
		if (!small) throw new Galat("bad_message", "image");
		return { type: "image", data: small.data, mimeType: small.mimeType };
	}

	/**
	 * Pesan yang tersimpan sebagai belum dibaca, padahal sudah masuk ke berkas chat tepat sebelum prosesnya mati. Dicocokkan
	 * sekali menurut tulisannya, lalu catatannya dilengkapi. Urutannya bukan patokan: pesan yang mengarahkan dibaca lebih
	 * dulu daripada yang mengantre, walau datang belakangan.
	 */
	private repair(): void {
		if (!this.waiting.length || !this.berkas) return;
		const branch = this.berkas.branch();
		const from = origins(branch);
		for (const o of from.values()) this.arrived(o.ref, [...from].find(([, x]) => x === o)![0]);
		const last = branch.findLastIndex((e) => e.type === "custom" && e.customType === ENTRY.prompt);
		const bare = branch.slice(last + 1).filter((e) => e.type === "message" && e.message.role === "user" && !from.has(e.id));
		for (const m of [...this.waiting]) {
			const i = bare.findIndex((e) => typed(e.message) === typed({ content: m.text }));
			if (i < 0) continue;
			const entry = bare.splice(i, 1)[0]!.id;
			this.berkas.append({ type: "custom", customType: ENTRY.prompt, data: { v: 1, ...originOf(m), entry } });
			this.arrived(m.ref, entry);
		}
		this.held = this.cut !== null || this.waiting.some((m) => !m.job);
		this.left = this.berkas.size;
	}

	private arrived(ref: string, e: string): void {
		const m = this.waiting.find((x) => x.ref === ref);
		if (!m) return;
		if (m.job) this.send({ t: "job", ref, over: "cut" });
		this.waiting = this.waiting.filter((m) => m.ref !== ref);
		this.send({ t: "stage", ref, stage: "read", e });
	}

	// --- permintaan -----------------------------------------------------------------------------------------------------

	/** Satu pesan dari induk. */
	receive(m: KeChat): void {
		switch (m.t) {
			case "open":
				return this.open(m);
			case "watching":
				this.watched = m.on;
				return;
			case "prompt":
				return this.accept(m.item);
			case "go":
				if (this.slot === "back") {
					this.slot = "mine";
					this.again?.();
					this.again = null;
					return this.report();
				}
				if (this.slot !== "wanted" || !this.next()) {
					this.slot = "none";
					return this.send({ t: "free" });
				}
				this.slot = "mine";
				return void this.drain();
			case "place":
				if (this.slot === "wanted") this.siaran.queued(m.n);
				return this.report();
			case "outside":
				this.engine?.budget.addOutside(m.credits, m.at);
				return;
			case "daily":
				this.o.daily = m.limit;
				this.engine?.budget.setLimit("daily", m.limit);
				if (this.budgetScope === "daily") this.tanya.settle("budget", "raise", { action: "raise", to: m.limit });
				return;
			case "limit":
				this.pick = { ...this.pick, limit: m.credits };
				this.engine?.budget.setLimit("session", m.credits);
				if (this.budgetScope === "session") this.tanya.settle("budget", "raise", { action: "raise", to: m.credits });
				this.report();
				return this.send({ t: "ok", n: m.n });
			case "reload": {
				const { settings } = this.s.reload();
				if (settings && this.engine) this.engine.applySettings({ ...this.s.settings, dailyLimit: this.o.daily ?? this.s.settings.dailyLimit });
				return;
			}
			case "no_bypass":
				return this.noBypass();
			case "notice":
				return this.notice(m.code, (l) => m.text[l]);
			case "ask":
				return void this.answer(m);
			case "quit":
				return void this.quit();
			case "start":
				return;
		}
	}

	private async answer({ n, m, by, lang, allowed }: Extract<KeChat, { t: "ask" }>): Promise<void> {
		try {
			if (m.t === "shell" && !allowed) throw new Galat("not_allowed", "shell_off");
			if (m.t === "set" && m.mode === "bypass" && !allowed) throw new Galat("not_allowed", "bypass");
			const data = await this.handle(m, by, lang);
			this.siaran.flush();
			this.send({ t: "ok", n, ...(data !== undefined && { data }) });
		} catch (e) {
			const f = this.fault(e);
			this.send({ t: "fail", n, code: f.code, text: f.text(lang), ...(f.extra && { extra: f.extra }) });
		}
	}

	private fault(e: unknown): { code: HpError["code"]; text: (lang: Lang) => string; extra?: Record<string, unknown> } {
		if (e instanceof Galat) return { code: e.code, text: e.say, ...(Object.keys(e.extra).length && { extra: e.extra }) };
		if (e instanceof HpError) return { code: e.code, text: () => e.message, ...(Object.keys(e.extra).length && { extra: e.extra }) };
		if (e instanceof RouterFailure) return { code: e.info.kind === "invalid_key" ? "login" : "router", text: (l) => hpErrorText(e.info, this.engine?.isOpen ? this.engine.currentModel() : "", l), extra: { kind: e.info.kind } };
		if (e instanceof EngineError && e.code === "unknown_model") return { code: "choice", text: () => e.message };
		if ((e as NodeJS.ErrnoException)?.code === "ENOSPC") return { code: "disk", text: (l) => TEKS[l].say.disk };
		const no = `${Date.now().toString(36)}${++this.count}`;
		this.s.log(`chat ${no}`, e);
		return { code: "internal", text: (l) => TEKS[l].say.internal(no) };
	}

	private idle(): void {
		if (this.busy || this.holds) throw new Galat("running", "running");
	}

	/** Setelah mesin yang diam menulis sesuatu ke berkas chat. */
	private wrote(): void {
		this.left = this.size();
		if (!this.busy && !this.holds) this.engine?.hold(false);
		this.send({ t: "changed" });
	}

	private async handle(m: Phone<ChatKind>, by: By, lang: Lang): Promise<unknown> {
		switch (m.t) {
			case "chat.older": {
				const all = this.drawn(lang);
				const at = all.findIndex((x) => x.e === m.before);
				if (at < 0) throw new Galat("no_chat", "no_entry");
				const from = Math.max(0, at - (m.limit ?? FIRST));
				return { entries: all.slice(from, at), more: from > 0 };
			}
			case "answer":
				this.tanya.answer(m, by, lang);
				return;
			case "stop":
				return this.stop(m);
			case "queue.change":
				return this.changeQueue(m);
			case "set":
				return this.set(m);
			case "output":
				return this.output(m);
			case "chat.name": {
				const name = m.name.replace(/\s+/g, " ").trim();
				this.guardTerminal();
				if (this.engine?.isOpen) (await this.need(false)).rename(name);
				else if (this.berkas && this.file && existsSync(this.file)) this.berkas.append({ type: "session_info", name });
				else (await this.need(false)).rename(name);
				return this.wrote();
			}
			case "diff": {
				const engine = await this.need(false);
				const items = await engine.review();
				if (m.path !== undefined) {
					const item = items.find((i) => i.path === m.path);
					if (!item) throw new Galat("plan_old", "plan_old");
					return { path: item.path, id: item.id, binary: item.binary, patch: item.binary ? [] : (await engine.patch(item)).map((l) => plainText(l)) };
				}
				const done = engine.reviewed();
				return { items: items.map(({ id, path, action, plus, minus, binary, touchedSince }) => ({ id, path, action, plus, minus, binary, touched: touchedSince, reviewed: done.has(id) })) };
			}
			case "diff.mark":
				(await this.need(false)).markReviewed(m.ids, m.on);
				return this.wrote();
			case "undo.plan":
				return this.planUndo(m.e);
			case "undo":
				return this.undo(m);
			case "redo":
				return this.redo(m);
			case "commit.plan":
			case "commit.title":
			case "commit":
				return this.commit(m, lang);
			case "chat.fork":
				return this.fork(m.e);
			case "chat.compact": {
				this.idle();
				const engine = await this.need(false);
				if (!this.s.key()) throw new Galat("login", (l) => TEKS[l].error.noKey);
				return this.alone(engine, () => engine.compact());
			}
			case "image":
				return this.image(m);
			case "media": {
				const key = this.s.key();
				return media(this.branch(), m, { project: this.o.folder, ...(key && { known: [key] }) });
			}
			case "link": {
				const key = this.s.key();
				return this.looks.look(m.url, m.open === true, key ? [key] : []);
			}
			case "file.read":
				return readProject(this.o.folder, this.s.paths.dir, m.path, m.from);
			case "chat.info":
				return this.info(lang);
			case "chat.prompt": {
				const text = cleanInstructions(m.text);
				const key = this.s.key();
				if (key && text.includes(key)) throw new Galat("not_allowed", "key");
				const engine = await this.need(false);
				if (text === (engine.instructions ?? "")) return;
				engine.setInstructions(text || null);
				return this.wrote();
			}
			case "chat.export":
				return exportText(this.branch(), { project: this.o.folder, lang, name: this.name() });
			case "agents": {
				const rounds = this.engine?.isOpen ? null : pastAgents(this.branch(), undefined, this.s.paths.agent);
				const g = new Gambar(lang, this.o.folder);
				if (m.which === undefined) return { agents: (rounds ? grouped(rounds).reverse() : this.engine!.agentRecords()).map(({ view: v }) => ({ id: v.id, title: visible(v.title), state: v.state, ms: Math.max(0, Math.round(v.ms)), credits: Math.max(0, v.credits), calls: v.calls, ...(v.no !== undefined && { no: v.no }), ...(v.back && { back: true }), ...(v.as && { as: visible(v.as) }) })) };
				const a = rounds ? pickAgent(rounds, m.which, this.s.paths.agent) : this.engine!.agentRecord(m.which);
				if (!a) throw new Galat("no_chat", "no_output");
				return agentPage(a, g);
			}
			case "agent.send": {
				const key = this.s.key();
				if (key && m.text?.includes(key)) throw new Galat("not_allowed", "key");
				const engine = await this.need(false);
				try {
					return { state: engine.sendAgent(m.which, m.text?.trim() ? m.text : null) };
				} catch (e) {
					throw agentRefusal(e, "agent_gone");
				}
			}
			case "agent.start": {
				const key = this.s.key();
				if (key && m.task?.includes(key)) throw new Galat("not_allowed", "key");
				const engine = await this.need(false);
				const task = m.task?.trim() || (m.kind === "reviewer" ? await reviewTask(engine, lang) : "");
				if (!task) throw new Galat("bad_message", "bad_message");
				try {
					return { which: engine.startAgent(m.kind, task) };
				} catch (e) {
					throw agentRefusal(e, "kind_gone");
				}
			}
			case "job.log": {
				const j = this.engine?.isOpen ? this.engine.jobs.find(m.job) : undefined;
				if (!j) throw new Galat("no_chat", "no_output");
				const text = plainText(j.whole?.() ?? j.output);
				const from = Math.min(m.from ?? 0, text.length);
				return { command: visible(j.command), title: visible(j.title), state: j.state, code: j.code, started: j.started, ...(j.ended !== null && { ended: j.ended }), text: text.slice(from, from + OUTPUT), from, size: text.length };
			}
			case "undo.file":
				return this.undoFile(m);
			case "test":
				return this.test(m, lang);
			case "memory":
				return this.memory(m);
			case "skills": {
				const engine = await this.need(false);
				return { skills: engine.session.resourceLoader.getSkills().skills.map((k) => ({ name: visible(k.name), about: plainText(k.description).replace(/\s+/g, " ").trim().slice(0, 1_000) })) };
			}
			case "mcp":
				return this.mcp(m, lang);
			case "shell":
				return this.shell(m);
		}
	}

	/** Pekerjaan yang diminta pengguna di luar giliran agent. Selama itu chat ini dianggap sedang bekerja. */
	private async alone<T>(engine: Engine, work: () => Promise<T>): Promise<T> {
		this.idle();
		this.slot = "mine";
		engine.hold(true);
		this.send({ t: "taken" });
		this.report();
		try {
			return await work();
		} finally {
			if (this.file) toDisk(this.file);
			this.wrote();
			this.rest();
		}
	}

	private name(): string | null {
		const e = this.branch().findLast((x) => x.type === "session_info");
		return typeof e?.name === "string" && e.name.trim() ? visible(e.name.trim()) : null;
	}

	// --- isi yang diminta satu per satu ---------------------------------------------------------------------------------

	private async image(m: Phone<"image">): Promise<unknown> {
		const entry = holder(this.branch(), m);
		if (!entry) throw new Galat("no_chat", "no_picture");
		if (!m.small) {
			const x = picture(entry, m.i, this.file);
			return piece(x.mimeType, x.data, m.from);
		}
		const key = `${entry.id}:${m.i}`;
		let x = this.small.get(key);
		if (!x) {
			const whole = picture(entry, m.i, this.file);
			const pi = (this.pi ??= await loadPi(this.s.paths.agent));
			const r = await pi.resizeImage(Buffer.from(whole.data, "base64"), whole.mimeType, { maxWidth: SMALL, maxHeight: SMALL, jpegQuality: 70 }).catch(() => null);
			x = r ? { type: "image", data: r.data, mimeType: r.mimeType } : whole;
			if (this.small.size >= 40) this.small.delete(this.small.keys().next().value!);
			this.small.set(key, x);
		}
		return piece(x.mimeType, x.data, m.from);
	}

	private async info(lang: Lang): Promise<unknown> {
		const { book, account } = this.s.account.snapshot();
		// Selama dibuka di terminal, mesinnya tidak dimuat di sini; biayanya tetap terbaca dari berkas.
		const engine = this.terminal ? null : await this.need(false);
		const branch = this.branch();
		const entries = engine ? (engine.session.sessionManager.getEntries() as any[]) : (this.berkas?.entries() ?? []);
		const names = TEXT[lang].context.part;
		const v = engine?.context();
		return {
			folder: this.o.folder, name: this.name(), prompt: chosenInstructions(entries), limit: engine ? (engine.chosenLimit ?? this.settings.sessionLimit) : (this.pick.limit ?? null),
			messages: branch.filter((e) => e.type === "message" && e.message.role === "user").length, started: Date.parse(branch[0]?.timestamp ?? "") || null,
			cost: costs(entries, (x) => floorOf(book, x), 1 - (account?.discount ?? 0), lang),
			...(v && {
				context: {
					total: v.total, measured: v.measured, window: v.window, compactAt: v.compactAt, model: v.model, ...(v.carry && { carry: v.carry }),
					parts: v.parts.map((p) => ({ name: names[p.kind], tokens: p.tokens })), largest: v.largest.map((l) => ({ tool: l.tool, what: visible(l.what.replace(/\s+/g, " ")).slice(0, 300), tokens: l.tokens })),
				},
			}),
		};
	}

	private async undoFile(m: Phone<"undo.file">): Promise<unknown> {
		this.idle();
		const engine = await this.need(false);
		const plan = await engine.undoFilePlan(m.path);
		if (!plan) throw new Galat("plan_old", "same_file");
		if (m.plan === undefined) return { plan: this.remember(m.path, plan).id, ...this.shown(plan) };
		this.approved(m.plan, m.path, plan);
		this.idle();
		engine.hold(true);
		try {
			await engine.undoFile(plan);
		} finally {
			if (this.file) toDisk(this.file);
			this.wrote();
		}
		return;
	}

	private async memory(m: Phone<"memory">): Promise<unknown> {
		const files = memoryFiles(this.s.paths.dir, this.o.folder);
		const scope: MemoryScope = m.scope ?? "project";
		const title = scope === "user" ? "Ingatan umum GripHub Code" : `Ingatan GripHub Code untuk ${this.o.folder}`;
		if (m.do === "add" || m.do === "edit") {
			const c = cleanFact(m.text ?? "");
			if (!c.ok) throw new Galat("choice", (l) => TEKS[l].say.fact[c.why]);
			if (m.do === "edit" && !readFacts(files[scope]).includes(m.old ?? "")) throw new Galat("plan_old", "no_fact");
			await changeFact(files[scope], m.do === "edit" ? m.old! : null, c.text, title);
		} else if (m.do === "remove" && !(await changeFact(files[scope], m.old ?? "", null, title))) throw new Galat("plan_old", "no_fact");
		return { on: this.settings.memory, max: MAX_FACT, facts: (["project", "user"] as const).flatMap((s) => readFacts(files[s]).map((text) => ({ scope: s, text }))) };
	}

	private async mcp(m: Phone<"mcp">, lang: Lang): Promise<unknown> {
		const engine = await this.need(false);
		const t = TEXT[lang].mcp;
		if (m.do) {
			const s = m.name === undefined ? undefined : engine.mcp.servers.get(m.name);
			if (!s) throw new Galat("choice", "no_server");
			if (m.do === "off") await engine.mcp.turnOff(s);
			else await this.sebentar(engine.mcp.connect(s), MCP_WAIT_MS);
		}
		return {
			servers: [...engine.mcp.servers.values()].map((s) => ({
				name: visible(s.entry.name), state: s.state, line: s.state === "ready" ? t.tools(s.tools.length) : t.state[s.state], project: s.entry.origin === "project",
				...(s.problem && { problem: visible(s.problem) }), tools: s.tools.slice(0, 200).map((x) => ({ name: visible(x.remote.name), about: visible(plainText(x.remote.description ?? "").split("\n")[0]!.slice(0, 200)) })),
			})),
		};
	}

	// --- atas nama pengguna ---------------------------------------------------------------------------------------------

	private async test(m: Phone<"test">, lang: Lang): Promise<unknown> {
		this.idle();
		const engine = await this.need(false);
		const cmd = await engine.verifier.detect();
		if (!cmd) return { status: "none" };
		if (m.again) await saveTestApproval(engine.testStore, this.o.folder, cmd, true);
		const cut = (this.byHand = new AbortController());
		try {
			const o = await this.alone(engine, () => engine.test(cut.signal));
			return { status: o.status, line: testLine(o, lang) };
		} finally {
			if (this.byHand === cut) this.byHand = null;
		}
	}

	/**
	 * `!perintah` dari HP. Induknya hanya meneruskan pesan ini bila pemilik server menyalakannya, dan setiap perintah tetap
	 * disetujui satu per satu di kartu yang menampilkan perintahnya utuh.
	 */
	private async shell(m: Phone<"shell">): Promise<unknown> {
		const command = m.command.trim();
		if (!command) throw new Galat("bad_message", "bad_message");
		this.idle();
		const engine = await this.need(false);
		const cut = (this.byHand = new AbortController());
		try {
			if (!(await this.tanya.ask("shell", kartu.shell(command, m.silent === true, this.o.folder), cut.signal))) return { ran: false };
			return await this.alone(engine, async () => {
				const step = this.siaran.shell(`sh_${this.o.mark}${++this.count}`, command);
				let r: Awaited<ReturnType<Engine["shell"]>>;
				try {
					r = await engine.shell(command, m.silent === true, (tail) => step.set(tail), cut.signal);
				} catch (e) {
					step.end(false, "", 0);
					throw e;
				}
				step.end(r.ended === "exit" && !r.code, r.code ? TEXT[this.o.lang].tool.code(r.code) : "", r.ms);
				return { ran: true, code: r.code, ended: r.ended };
			});
		} finally {
			if (this.byHand === cut) this.byHand = null;
		}
	}

	private async stop(m: Phone<"stop">): Promise<void> {
		const e = this.engine?.isOpen ? this.engine : null;
		if (m.what === "job" || m.what === "agent" || m.what === "wrap") {
			const job = m.what === "job" ? e?.jobs.find(m.which) : undefined;
			const agent = m.what !== "job" && m.which ? e?.agents.all.get(m.which) : undefined;
			if (job) await e!.jobs.stop(job, "user");
			else if (agent) m.what === "wrap" ? e!.agents.wrapUp(agent, "user") : e!.agents.kill(agent);
			else throw new Galat("closed", "closed");
			return;
		}
		// Yang belum dibaca agent kembali ke kolom tulis, bukan hilang.
		const mine = this.waiting.splice(0);
		const theirs = e?.takeWaiting() ?? [];
		this.stopPrepare?.abort();
		this.byHand?.abort();
		this.offering?.abort();
		for (const x of mine) this.giveBack(x);
		for (const x of theirs) for (const f of x.from ?? []) this.giveBack(this.handed.get(f.ref) ?? { ref: f.ref, text: x.text, how: x.how });
		if (this.held) {
			this.held = false;
			this.cut = null;
			this.siaran.setPhase("idle");
		}
		if (this.slot === "wanted") {
			this.slot = "none";
			this.send({ t: "free" });
			this.siaran.setPhase("idle");
		}
		this.siaran.sendQueue();
		this.report();
		// Tidak ditunggu: perintah yang sulit dimatikan tidak boleh menahan jawaban untuk tombolnya.
		void e?.abort().catch((x) => this.s.log("abort", x));
	}

	private async changeQueue(m: Phone<"queue.change">): Promise<{ done: boolean }> {
		const i = this.waiting.findIndex((x) => x.ref === m.ref);
		if (i >= 0) {
			const [item] = this.waiting.splice(i, 1);
			if (m.do === "remove") {
				if (i === 0) this.stopPrepare?.abort();
				this.giveBack(item!);
				if (!this.waiting.some((m) => !m.job) && this.held && !this.cut) {
					this.held = false;
					this.siaran.setPhase("idle");
				}
			} else {
				this.waiting.unshift({ ...item!, how: "steer" });
				this.held = false;
				if (this.siaran.phase === "cut") this.siaran.setPhase("idle");
				this.kick();
			}
			if (this.slot === "wanted" && !this.waiting.length) {
				this.slot = "none";
				this.send({ t: "free" });
				this.siaran.setPhase("idle");
			}
			this.siaran.sendQueue();
			this.report();
			return { done: true };
		}
		const done = this.engine?.isOpen ? await this.engine.changeQueue({ ref: m.ref }, m.do) : false;
		if (done && m.do === "remove") this.giveBack(this.handed.get(m.ref) ?? { ref: m.ref, text: "", how: "queue" });
		return { done };
	}

	private async set(m: Phone<"set">): Promise<void> {
		if (this.loading) await this.loading.catch(() => {});
		if (this.terminal) throw new Galat("in_terminal", "in_terminal");
		const { model } = m;
		if (model !== undefined && model !== AUTO_MODEL && !this.s.models.snapshot().models.some((x) => x.id === model && x.endpoint !== "images")) throw new Galat("choice", (l) => TEKS[l].say.model(visible(model)));
		const e = this.engine?.isOpen ? this.engine : null;
		if (m.model !== undefined) {
			await e?.setModel(m.model);
			this.pick = { ...this.pick, model: m.model };
		}
		if (m.thinking !== undefined) {
			e?.setThinking(m.thinking);
			this.pick = { ...this.pick, thinking: m.thinking };
		}
		if (m.mode !== undefined) {
			// Rencana yang selesai kembali ke mode sebelumnya, dan itu tidak boleh Bypass: menyalakannya selalu pilihan sendiri.
			if (m.mode === "plan" && e?.mode === "bypass") e.setMode(this.asking());
			e?.setMode(m.mode);
			this.pick = { ...this.pick, mode: m.mode };
		}
		this.siaran.settings();
		if (e) this.wrote();
		this.report();
	}

	private asking(): "ask_all" | "ask_risky" {
		return this.settings.mode === "ask_all" ? "ask_all" : "ask_risky";
	}

	/** Dimatikan di server: tool berikutnya sudah ditanyakan lagi, juga di giliran yang sedang jalan. */
	private noBypass(): void {
		// Yang masih mengantre membawa izinnya sendiri, dan baru dibaca saat gilirannya mulai.
		for (const m of this.waiting) if (m.job?.perm === "bypass") m.job.perm = "ask";
		if (this.pick.mode !== "bypass" && this.engine?.mode !== "bypass" && this.engine?.acting !== "bypass") return;
		this.engine?.dropBypass();
		if (this.pick.mode === "bypass" || this.engine?.mode === "bypass") this.pick = { ...this.pick, mode: this.asking() };
		if (this.engine?.mode === "bypass") this.engine.setMode(this.asking());
		this.siaran.settings();
		this.notice("bypass_off", (l) => TEKS[l].notice.bypass_off);
		this.report();
	}

	private output(m: Phone<"output">): { text: string; from: number; size: number; running?: true } {
		const running = this.siaran.running(m.call);
		const piece = (whole: string) => ({ text: whole.slice(m.from ?? 0, (m.from ?? 0) + OUTPUT), from: m.from ?? 0, size: whole.length });
		if (running !== null) return { ...piece(running), running: true };
		const branch = this.branch();
		const shell = branch.find((e) => e.id === m.call && e.type === "message" && e.message.role === "bashExecution")?.message;
		const result = branch.findLast((e) => e.type === "message" && e.message.role === "toolResult" && e.message.toolCallId === m.call)?.message;
		if (!shell && !result) throw new Galat("no_chat", "no_output");
		const file = shell?.fullOutputPath ?? result?.details?.file;
		if (typeof file === "string") {
			try {
				// Hanya berkas keluaran milik griphub sendiri, apa pun yang tertulis di berkas chatnya.
				if (dirname(realpathSync(file)) === realpathSync(outputDir())) return piece(plainText(readFileSync(file, "utf8")));
			} catch {
				// Sudah dibersihkan; yang tersisa ada di berkas chat.
			}
		}
		if (shell) return piece(plainText(String(shell.output ?? "")));
		const args = result.isError ? null : branch.flatMap((e) => (e.type === "message" && e.message.role === "assistant" ? e.message.content : [])).find((c: any) => c.type === "toolCall" && c.id === m.call);
		if (args?.name === "write") return piece(plainText(String(args.arguments?.content ?? "")));
		if (args?.name === "edit" && typeof result.details?.diff === "string") return piece(plainText(result.details.diff));
		return piece(textOf(result.content));
	}

	// --- undo -----------------------------------------------------------------------------------------------------------

	private remember(e: string, plan: UndoPlan | null): Rencana {
		return (this.undoing = { id: `u_${this.o.mark}${++this.count}`, e, plan, print: JSON.stringify([plan?.items, plan?.targets]) });
	}

	private shown = (plan: UndoPlan | null) => ({ items: (plan?.items ?? []).map((i) => ({ path: i.path, action: i.action, touched: i.touchedSince })), skipped: plan?.skipped ?? [] });

	private async planUndo(e: string): Promise<unknown> {
		this.idle();
		const engine = await this.need(false);
		if (!engine.canUndo(e)) throw new Galat("no_chat", "no_entry");
		const plan = await engine.undoPlan(e);
		return { plan: this.remember(e, plan).id, ...this.shown(plan) };
	}

	/** Yang disetujui pengguna harus sama dengan yang akan terjadi sekarang. */
	private approved(id: string | undefined, e: string, now: UndoPlan | null): void {
		const r = this.undoing;
		if (!r || r.id !== id || r.e !== e || r.print !== JSON.stringify([now?.items, now?.targets])) throw new Galat("plan_old", "plan_old");
		this.undoing = null;
	}

	private async undo(m: Phone<"undo">): Promise<{ text: string | null }> {
		this.idle();
		const engine = await this.need(false);
		if (!engine.canUndo(m.e)) throw new Galat("no_chat", "no_entry");
		const plan = m.what === "chat" ? null : await engine.undoPlan(m.e);
		if (plan) this.approved(m.plan, m.e, plan);
		this.idle();
		engine.hold(true);
		try {
			const text = await engine.undo(m.e, m.what, plan);
			return { text: text === null ? null : typed({ content: text }) };
		} finally {
			if (this.file) toDisk(this.file);
			this.wrote();
		}
	}

	private async redo(m: Phone<"redo">): Promise<unknown> {
		this.idle();
		const engine = await this.need(false);
		const last = engine.lastUndo();
		if (!last) throw new Galat("closed", "nothing_to_redo");
		const plan = await engine.redoPlan(last);
		if (m.plan === undefined) return { plan: this.remember("redo", plan).id, what: last.what, label: visible(last.label), ...this.shown(plan) };
		this.approved(m.plan, "redo", plan);
		this.idle();
		engine.hold(true);
		try {
			await engine.redo(last, plan);
		} finally {
			if (this.file) toDisk(this.file);
			this.wrote();
		}
		return;
	}

	// --- commit dan cabang ----------------------------------------------------------------------------------------------

	private async commit(m: Phone<"commit.plan" | "commit.title" | "commit">, lang: Lang): Promise<unknown> {
		const engine = await this.need(false);
		const { folder } = this.o;
		const repo = await repoState(folder);
		if (!repo) throw new Galat("not_git", "not_git");
		if (repo.busy) throw new Galat("commit_failed", (l) => TEKS[l].say.git_busy(repo.busy!));
		if (repo.changes.some((c) => c.kind === "conflict")) throw new Galat("commit_failed", "git_conflict");
		if (m.t === "commit.plan") {
			const secret = (c: (typeof repo.changes)[number]) => isSecretChange(repo, c, folder, this.s.paths.dir);
			const chosen = firstChoice(repo, await engine.review().catch(() => []), secret);
			return { branch: repo.branch, prefix: repo.prefix, files: repo.changes.map((c) => ({ path: c.path, kind: c.kind, staged: c.staged, partial: c.partial, secret: secret(c), chosen: chosen.has(c.path) })) };
		}
		if (!m.paths.length || m.paths.some((p) => !repo.changes.some((c) => c.path === p))) throw new Galat("plan_old", "moved");
		const quit = new AbortController();
		if (m.t === "commit.title") {
			const risky = await secretsIn(repo, m.paths);
			if (!this.s.key()) throw new Galat("login", (l) => TEKS[l].error.noKey);
			let message = "";
			let problem: string | undefined;
			try {
				message = await engine.commitMessage(repo, m.paths, quit.signal);
			} catch (e) {
				// Pengguna tetap bisa menulisnya sendiri.
				problem = TEXT[lang].commit.failedMessage(plainText((e as Error).message));
			}
			return { message, risky: risky.map((r) => ({ path: r.path, kinds: r.kinds.map((k) => TEXT[lang].secret[k]) })), ...(problem && { problem }) };
		}
		const r = await engine.commit(repo, m.paths, m.message, quit.signal);
		if (r.ok) return { id: r.id ?? "", title: m.message.split("\n")[0] };
		throw new Galat("commit_failed", r.ended === "timeout" ? "commit_slow" : /user\.email|tell me who you are/i.test(r.output) ? "identity" : (l) => TEKS[l].say.commit(plainText(r.output).slice(-1_200) || "?"));
	}

	/** Berkas baru yang berisi semua sebelum pesan [entry], atau semua sampai [entry] kalau itu bukan pesan orang; chat ini tidak berubah. */
	private async fork(entry: string): Promise<{ chat: string | null; text: string }> {
		const e = this.branch().find((x) => x.id === entry);
		if (!e || !this.file) throw new Galat("no_chat", "no_entry");
		const own = e.type === "message" && e.message.role === "user";
		const text = own ? typed(e.message) : "";
		const leaf: string | null = own ? e.parentId : e.id;
		if (!leaf) return { chat: null, text };
		const pi = (this.pi ??= await loadPi(this.s.paths.agent));
		const copy = pi.SessionManager.open(this.file, sessionDir(this.s.paths.agent, this.o.folder), this.o.folder);
		const path = copy.createBranchedSession(leaf);
		if (!path || !existsSync(path)) return { chat: null, text };
		this.send({ t: "made", path });
		return { chat: copy.getSessionId(), text };
	}

	// --- berhenti -------------------------------------------------------------------------------------------------------

	/** Menutup dengan rapi. Giliran yang terpotong ditandai induk, bukan dianggap selesai. */
	async quit(): Promise<void> {
		if (this.quitting) return;
		this.quitting = true;
		if (this.look) clearInterval(this.look);
		this.stopPrepare?.abort();
		this.byHand?.abort();
		this.offering?.abort();
		this.tanya.stop();
		const e = this.engine;
		if (e?.isOpen) for (const m of e.takeWaiting()) for (const f of m.from ?? []) this.giveBack(this.handed.get(f.ref) ?? { ref: f.ref, text: m.text, how: m.how });
		e?.hurryUp();
		await e?.abort().catch(() => {});
		await e?.dispose().catch(() => {});
		if (this.file) toDisk(this.file);
		this.siaran.flush();
		this.siaran.dispose();
	}
}

const looksLikePlan = (text: string) => (text.match(/^\s*\d+[.)]\s+\S/gm)?.length ?? 0) >= 2;

/** Giliran terakhir di cabang ini tidak pernah selesai, atau diputus. */
export function unfinished(branch: any[]): boolean {
	for (const e of [...branch].reverse()) {
		if (e.type === "message" && e.message.role === "user") return true;
		if (e.type === "custom" && e.customType === ENTRY.result) return e.data?.summary?.aborted === true;
	}
	return false;
}

/** Kenapa satu subagent tidak bisa dimulai atau dilanjutkan, sebagai galat untuk HP. */
function agentRefusal(e: unknown, gone: "agent_gone" | "kind_gone"): unknown {
	if (!(e instanceof EngineError)) return e;
	if (e.code === "agent_busy") return new Galat("running", "agent_busy");
	if (e.code === "agent_closing") return new Galat("closed", "agent_closing");
	if (e.code === "agent_planned") return new Galat("not_allowed", "agent_planned");
	return e.code === "agent_gone" ? new Galat("no_chat", gone) : e;
}
