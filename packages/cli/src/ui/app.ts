/**
 * Layar chat, memakai seluruh terminal: riwayat bisa digulir di atas, kolom tulis dan status tetap di bawah. Saat keluar,
 * isi chat ditulis ke layar biasa.
 *
 * Mouse sengaja tidak diambil alih. Di Termux, program yang memintanya membuat ketukan tidak lagi membuka keyboard, dan
 * di komputer pilihan teks terminal berhenti bekerja. Akibatnya usapan jari dan roda mouse datang sebagai ↑ dan ↓, jadi
 * kedua tombol itu menggulir chat, dan pesan sebelumnya diambil dengan Ctrl+P. Pengecualiannya tmux dengan `mouse on`:
 * di sana mouse sudah diambil tmux, dan rodanya hanya diteruskan ke program yang memintanya.
 *
 * Susunannya: riwayat → langkah → baris kerja → antrean → panel info → kolom tulis atau satu kartu → status.
 */

import { isNextCall, offerOf, withoutCalls } from "../agent/next.ts";
import { readHandoffs } from "@griphub-code/link";
import { LINK_TEXT } from "../link/text.ts";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type Component, Container, isKeyRelease, matchesKey, ProcessTerminal, ScrollView, setKeybindings, KeybindingsManager, type Terminal, truncateToWidth, TUI_KEYBINDINGS, TuiAltScreen, visibleWidth, VStack, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
	AUTO_MODEL, balanceLevel, type BudgetCheck, git, type Mode, plainText, RouterFailure, saveSettings, type Settings, type Thinking, wibDay,
} from "@griphub-code/core";
import { attach } from "../attach.ts";
import { AGENT_NEWS } from "../agent/agent-log.ts";
import { type BudgetAnswer, Engine, type EngineEvent, ENTRY, type LoopAnswer, type OpenChat, outputDir, type PermissionAnswer, type PermissionRequest, type PlanAnswer, sessionDir, type ThoughtTime, type TurnSummary, userText, outOfCredits } from "../agent/engine.ts";
import { isAsked } from "../agent/ask.ts";
import { loadPi, type Pi } from "../agent/pi.ts";
import { parseSteps, type Step } from "../agent/tools.ts";
import { openFolder } from "../folder.ts";
import { ago, credits, duration, plain } from "../format.ts";
import { sessionRows } from "../info.ts";
import { errorText, limitText, noModelText } from "../messages.ts";
import { NEWS } from "../news.ts";
import { reasons, visible } from "../policy-check.ts";
import { mcpFiles, type Services } from "../services.ts";
import { type Lang, systemLang, TEXT, type Text } from "../text.ts";
import { latestVersion, newer } from "../update.ts";
import { drafted, drafting } from "../titles.ts";
import { atText } from "../schedule.ts";
import { AskBlock, Block, LinesBlock, NoteBlock, type NoteTone, ShellBlock, sides, AgentsBlock, JobBlock, TestBlock, TextBlock, ThinkingBlock, Thought, ToolBlock, toolTitle, TurnBlock, UserBlock, type View } from "./blocks.ts";
import { Ask, Card, type CardSpec } from "./card.ts";
import { COMMANDS, findCommand } from "./commands.ts";
import * as cards from "./cards.ts";
import * as more from "./more.ts";
import { Completion, PromptEditor } from "./editor.ts";
import { History, onlyIn, type RecentChat, recentChats } from "./history.ts";
import * as nempel from "./nempel.ts";
import { onboard } from "./onboarding.ts";
import { Panel, type PanelLines } from "./panel.ts";
import { statusLines } from "./status.ts";
import { appearanceFromEnv, colorDepth, isLight, makeStyle, type Style, unicodeTerminal } from "./style.ts";

export interface AppOptions {
	services: Services;
	version: string;
	/** Dikirim begitu siap. */
	prompt?: string | undefined;
	/** Prompt tambahan untuk chat ini (`--prompt`); kosong berarti menghapus yang terbawa. */
	sessionPrompt?: string | undefined;
	open: "new" | "last" | "pick";
	model?: string | undefined;
	thinking?: Thinking | undefined;
	trust?: boolean;
	terminal?: Terminal;
}

type AskSpec = ConstructorParameters<typeof Ask>[0];
const MODES: Mode[] = ["plan", "ask_all", "ask_risky"];
/** Setelah diam selama ini, terminal yang tidak melaporkan fokus dianggap ditinggal. */
const AWAY_MS = 15_000;
/** Dua panah sedekat ini berasal dari usapan atau roda mouse, bukan dari jari yang menekan tombol. */
const SWIPE_MS = 15;

function tmuxMouse(): boolean {
	if (!process.env.TMUX) return false;
	const r = spawnSync("tmux", ["display-message", "-p", "#{mouse}"], { encoding: "utf8", timeout: 1_000 });
	return r.status === 0 && r.stdout.trim() === "1";
}

/** Riwayat chat. [atEnd] benar bila baris terakhirnya terlihat, walau pengguna sampai di sana karena isinya memendek. */
class ChatScroll extends ScrollView {
	private height = 0;
	private wasAtEnd = true;
	/** [atEnd] berubah. */
	onEdge: () => void = () => {};
	get atEnd(): boolean {
		return this.isFollowingEnd || this.scrollTop + this.viewportHeight >= this.height;
	}
	override updateLayout(height: number, viewport: number, requestRender: () => void): void {
		super.updateLayout(height, viewport, requestRender);
		this.height = height;
		// Bagian bawah digambar sebelum letak yang baru diketahui, jadi penandanya digambar sekali lagi.
		if (this.atEnd === this.wasAtEnd) return;
		this.wasAtEnd = this.atEnd;
		this.onEdge();
	}
}

/** Bagian bawah layar: selalu digambar ulang, dan tingginya tetap selama agent bekerja. */
class Bottom implements Component {
	private readonly draw: (width: number) => string[];
	constructor(draw: (width: number) => string[]) {
		this.draw = draw;
	}
	invalidate(): void {}
	render(width: number): string[] {
		return this.draw(width);
	}
}

export class App {
	readonly s: Services;
	readonly project: string;
	readonly tui: TuiAltScreen;
	readonly version: string;
	settings: Settings;
	lang: Lang;
	style: Style;
	engine!: Engine;
	pi!: Pi;
	readonly history: History;
	readonly editor: PromptEditor;
	private readonly o: AppOptions;
	private readonly view: View;
	private readonly transcript = new Container();
	private readonly scroll: ChatScroll;
	private readonly terminal: Terminal;
	private appearance: "dark" | "light";
	private open = false;
	/** Info yang sedang dibuka, misalnya bantuan. Tidak tersimpan di chat. */
	private panel: Panel | null = null;
	private active: (Component & { focused: boolean }) | null = null;
	private queue: Promise<unknown> = Promise.resolve();
	private readonly ready: Promise<boolean>;
	private setReady!: (ok: boolean) => void;
	private isReady = false;
	private finish!: (code: number) => void;
	private closing = false;

	// Keadaan layar.
	/** Pesan singkat, lihat [say]. */
	private flash: { text: string; until: number } | null = null;
	private steps: Step[] = [];
	private queued: { text: string; how: "steer" | "queue" }[] = [];
	private busySince: number | null = null;
	private phase: "waiting" | "thinking" | "writing" | "tools" | "compacting" | "testing" | "looking" = "waiting";
	private waitingSince = 0;
	/** Mode yang dipilih sebelum mesin agent siap. */
	private early: Mode | null = null;
	private asking = false;
	private stopping = false;
	private retry: Extract<Extract<EngineEvent, { type: "gateway" }>["event"], { type: "retry" }> | null = null;
	private balanceTurn = 0;
	private spent = { credits: 0, estimated: false };
	private branch: string | null = null;
	private focused: boolean | null = null;
	private lastKey = Date.now();
	private arrowAt = 0;
	/** Ada isi baru di bawah selagi pengguna membaca yang lama. */
	private unseen = false;
	private quitAt = 0;
	private escAt = 0;
	private timer: NodeJS.Timeout | null = null;
	private shellAbort: AbortController | null = null;
	/** Gambar sedang dibacakan model lain, sebelum pesannya dikirim. */
	private reading: AbortController | null = null;

	private head: Component | null = null;

	// Blok yang sedang diisi.
	private echo: UserBlock | null = null;
	private parts = new Map<number, TextBlock | ThinkingBlock>();
	private readonly tools = new Map<string, ToolBlock>();
	private readonly turns = new Map<number, TurnBlock>();
	private testing: TestBlock | null = null;
	private planShown = false;
	private readonly drafts = new Map<string, string>();

	constructor(o: AppOptions) {
		this.o = o;
		this.s = o.services;
		this.version = o.version;
		this.settings = { ...o.services.settings };
		this.lang = o.services.lang;
		this.project = realpathSync(process.cwd());
		this.appearance = appearanceFromEnv() ?? "dark";
		this.style = this.makeStyle();
		this.terminal = o.terminal ?? new ProcessTerminal();
		// Di Termux dan sebagian terminal, `Ctrl+J` dan `Shift+Enter` sama-sama baris baru; sisanya bawaan pi-tui.
		// Pencarian milik pi-tui belum diterjemahkan, jadi tidak dibuka.
		setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { "tui.altScreen.search": [] }));
		// pi-tui memakan laporan fokus sebelum sampai ke [listen], jadi diambil lebih dulu.
		const start = this.terminal.start.bind(this.terminal);
		this.terminal.start = (onInput, onResize) => start((data) => (data === "\x1b[I" || data === "\x1b[O" ? void (this.focused = data === "\x1b[I") : onInput(data)), onResize);
		this.tui = new TuiAltScreen(this.terminal, true, this.s.paths.logs, {
			mouse: tmuxMouse(),
			wheelScrollLines: 2,
			copySelection: async (text) => {
				this.copy(text);
				return this.t.ui.copied;
			},
		});
		this.history = new History(this.s.paths.cache, this.project);
		this.view = { style: () => this.style, t: () => this.t, lang: () => this.lang, open: () => this.open, project: this.project, rows: () => this.terminal.rows, custom: () => this.s.isCustom() };
		this.editor = new PromptEditor(this.tui, { style: () => this.style, t: () => this.t, placeholder: () => (this.busy ? this.t.ui.placeholderBusy : this.t.ui.placeholder), tone: () => (this.mode === "bypass" ? "bad" : this.shellAbort || this.editor?.getText().startsWith("!") ? "warn" : "accent") });
		this.editor.setAutocompleteProvider(new Completion(this.project, () => this.slashItems()));
		for (const h of this.history.items) this.editor.addToHistory(h);
		this.editor.onSubmit = (text) => void this.submit(text, "steer").catch((e) => this.bug(e));
		this.editor.intercept = (data) => this.key(data);
		this.ready = new Promise((r) => (this.setReady = r));
		this.scroll = new ChatScroll(this.transcript, { follow: "end", primary: true, scrollbar: "hidden" });
		this.scroll.onEdge = () => this.render();
		this.editor.captures = () => this.panel?.scrollable === true;
		this.tui.setLayoutRoot(
			new VStack([
				{ component: this.scroll, basis: "auto", grow: 1, shrink: 1, minSize: 1 },
				// Tingginya sudah dibatasi di [bottom].
				{ component: new Bottom((w) => this.bottom(w)), basis: "auto", shrink: 0 },
			]),
		);
	}

	get t(): Text {
		return TEXT[this.lang];
	}
	get busy(): boolean {
		return this.busySince !== null;
	}
	get mode(): Mode {
		return this.engine?.mode ?? this.early ?? this.settings.mode;
	}

	private makeStyle(): Style {
		const { theme, symbols, animation } = this.settings;
		return makeStyle({
			depth: colorDepth(),
			appearance: theme === "light" || theme === "dark" ? theme : this.appearance,
			basic: theme === "terminal",
			unicode: symbols === "auto" ? unicodeTerminal() : symbols === "unicode",
			animate: animation,
		});
	}

	/** Setelah tema, simbol, atau bahasa berubah. */
	restyle(): void {
		this.style = this.makeStyle();
		this.tui.invalidate();
		this.tui.requestRender(true);
	}

	setLanguage(): void {
		const { language } = this.settings;
		this.lang = language === "auto" ? systemLang() : language;
		this.s.lang = this.lang;
		this.restyle();
	}

	render(): void {
		this.tui.requestRender();
	}

	// --- hidup dan mati ------------------------------------------------------------------------------------------------

	async run(): Promise<number> {
		const done = new Promise<number>((r) => (this.finish = r));
		const onSignal = (n: NodeJS.Signals) => void this.quit(n === "SIGTERM" ? 143 : n === "SIGHUP" ? 129 : 130);
		const onCrash = (e: unknown) => {
			this.s.log("crash", e);
			this.restore();
			process.stderr.write(`\n${this.t.bug(this.s.paths.log)}\n`);
			process.exit(1);
		};
		for (const n of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(n, onSignal);
		process.on("uncaughtException", onCrash);
		process.on("unhandledRejection", onCrash);
		this.tui.addInputListener((data) => this.listen(data));
		this.tui.start();
		this.tui.setFocus(this.editor);
		this.terminal.write("\x1b[?1004h");
		void this.detectColors();
		// Detak untuk Nempel di layar pembuka; tidak menggambar apa pun selama Nempel tidak terlihat.
		let moved = false;
		const intro = setInterval(() => {
			// Sekali lagi setelah berhenti, supaya Nempel diam di gambar pertamanya, bukan di tengah gerak.
			const moves = this.introMoves();
			if (moves || moved) this.render();
			moved = moves;
		}, nempel.FRAME_MS);
		intro.unref();
		void this.readBranch();
		void this.start().catch(onCrash);
		const code = await done;
		clearInterval(intro);
		for (const n of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(n, onSignal);
		process.off("uncaughtException", onCrash);
		process.off("unhandledRejection", onCrash);
		return code;
	}

	private async start(): Promise<void> {
		const first = !this.s.keyInfo() || this.s.keyInfo() === "locked";
		const loading = loadPi(this.s.paths.agent);
		loading.catch(() => {});
		if (first) await onboard(this);
		else this.header();
		if (this.closing) return;
		const folder = await openFolder(this.s, this.project, this.settings, { ...(this.o.trust && { trust: true }), ask: (content, changed) => cards.trust(this, content, changed) });
		if (first) this.header();
		this.settings = folder.settings;
		if (this.o.model) this.settings.model = this.o.model;
		if (this.o.thinking) this.settings.thinking = this.o.thinking;
		for (const p of this.s.problems) this.note(this.t.doctor.problem[p.kind](p.file), "warn");
		void this.background();
		await this.whatsNew(first).catch((e) => this.s.log("news", e));
		if (!this.s.models.snapshot().models.length && this.s.key()) {
			// Pemakaian pertama: tanpa daftar model tidak ada yang bisa dikerjakan.
			await this.fetching(this.t.loading.models, () => this.s.models.refresh()).catch((e) => this.note(this.failure(e), "bad"));
		}
		this.pi = await loading;
		if (this.closing) return;
		this.engine = new Engine({
			project: this.project,
			services: this.s,
			settings: this.settings,
			mode: this.mode,
			skillDirs: folder.skillDirs,
			mcpFiles: folder.mcpFiles,
			kinds: folder.kinds,
			...(process.env.GRIPHUB_TEST_PACE && { pace: Number(process.env.GRIPHUB_TEST_PACE), settleDelays: [0, 50, 200] }),
			host: {
				permission: (r, signal) => this.permission(r, signal),
				budget: (c, cheaper, signal) => this.budget(c, cheaper, signal),
				loop: (tool, input, signal) => this.loop(tool, input, signal),
				plan: (plan, signal) => this.plan(plan, signal),
				question: (q, signal) => this.question(this.t.ui.notify.ask, () => cards.question(this, q, signal)),
				site: async (url, agent, signal) => {
					const a = await this.question(this.t.ui.notify.permission, () => cards.site(this, url, agent, signal));
					if (a === "stop") this.stopping = true;
					return a;
				},
				mcp: async (r, signal) => {
					const a = await this.question(this.t.ui.notify.permission, () => cards.mcpTool(this, r, signal));
					if (a === "stop") this.stopping = true;
					return a;
				},
				secret: (kinds, where, signal) => this.question(this.t.ui.notify.permission, () => cards.secret(this, kinds, where, signal)),
				vision: (reader, cost, n, signal) => this.question(this.t.ui.notify.permission, () => cards.vision(this, reader, cost, n, signal)),
				remember: (fact, scope, replaces, signal) => this.question(this.t.ui.notify.question, () => more.propose(this, fact, scope, replaces, signal)),
				automation: (x, signal) => this.question(this.t.ui.notify.question, () => cards.automation(this, x, signal)),
				brake: (spent, average, signal) => this.question(this.t.ui.notify.budget, () => cards.brake(this, spent, average, signal)),
				tests: (cmd, signal) => this.question(this.t.ui.notify.question, () => cards.tests(this, cmd, signal)),
				empty: (cheaper, signal) => cards.empty(this, cheaper, signal),
				event: (e) => this.onEvent(e),
				errorText: (e, m) => errorText(e, m, this.lang, this.s.isCustom()),
				limitText: (c) => limitText(c, this.lang),
				// Dibaca model, jadi selalu dalam bahasa Inggris.
				noModelText: (r) => noModelText(r, this.lang),
			},
		});
		await this.engine.load(this.pi);
		await this.engine.open(this.o.open === "last" ? { kind: "last" } : { kind: "new" });
		if (this.engine.lastWasHeld) this.note(this.t.chats.onPhone, "warn");
		this.handedOffNote();
		// Sebelum siap, supaya pesan yang sudah diketik ikut memakainya.
		const own = this.o.sessionPrompt;
		if (own !== undefined && this.o.open !== "pick") more.usePrompt(this, own);
		else more.promptNote(this);
		if (this.early) this.engine.setMode(this.early);
		if (this.settings.model !== AUTO_MODEL && this.engine.isAuto) this.note(this.t.unknownModel(this.settings.model), "warn");
		this.isReady = true;
		this.setReady(true);
		this.engine.housekeeping();
		void this.startMcp();
		void this.engine.risk.then((r) => r && this.note(this.t.ui.risk[r], "warn"));
		if (this.o.open === "pick") {
			await cards.resume(this);
			if (own !== undefined) more.usePrompt(this, own);
		}
		if (this.o.prompt) await this.submit(this.o.prompt, "steer");
		this.render();
	}

	/** Tampil bersama isi pembuka, jadi ikut hilang begitu chat dimulai. */
	private news: ((width: number, s: Style) => string[]) | null = null;
	/** Sekali setelah versi berubah, dengan catatan semua versi yang terlewat. Pemasangan pertama tidak perlu tahu. */
	private async whatsNew(first: boolean): Promise<void> {
		const before = await this.s.notices.opened(this.version);
		const missed = Object.keys(NEWS).filter((v) => !newer(v, this.version) && (!before || newer(v, before))).sort((a, b) => (newer(a, b) ? -1 : 1));
		const news = missed.flatMap((v) => NEWS[v]![this.lang]);
		if (first || !news.length || before === this.version || (before && newer(before, this.version))) return;
		this.news = (width, s) => ["", s.bold(this.t.news.title(this.version)), ...news.flatMap((l) => wrapTextWithAnsi(l, width - 2).map((x, i) => `${i ? " " : s.accent(s.sym.dot)} ${x}`)), ...wrapTextWithAnsi(s.dim(this.t.news.more), width)];
		this.render();
	}

	/** Di latar: chat sudah bisa dipakai sebelum servernya siap. Hanya yang gagal yang disebutkan. */
	private async startMcp(): Promise<void> {
		const { mcp } = this.engine;
		for (const p of mcp.problems) this.note(this.t.mcp.badFile(visible(p.file), visible(p.problem)), "warn");
		// Yang gagal disebut begitu ketahuan, tanpa menunggu server lain yang lambat.
		await mcp.start((s) => {
			if (s.state === "failed" || s.state === "needs_login") this.note(this.t.mcp.down(s.entry.name, s.state === "needs_login" ? this.t.mcp.needsLogin : visible(s.problem)), "warn");
		});
	}

	/** Penyegaran yang tidak ditunggu: layar sudah tampil dari simpanan. */
	private async background(): Promise<void> {
		const quiet = (p: Promise<unknown>) => p.catch(() => {}).then(() => this.render());
		if (this.s.key()) {
			void this.s.account
				.refresh(20_000)
				.catch((e) => e instanceof RouterFailure && e.info.kind === "invalid_key" && this.note(this.failure(e), "bad"))
				.then(() => this.render());
			void quiet(this.s.models.refresh().then((m) => m.length && this.engine?.registerModels()));
			void quiet(this.s.models.refreshHealth());
		}
		void quiet(this.s.models.refreshRank());
		void quiet(this.s.notices.refresh().then(() => {}));
		void quiet(this.s.notices.checkLatest(() => latestVersion()));
	}

	private restore(): void {
		if (this.timer) clearInterval(this.timer);
		this.terminal.write("\x1b[?1004l");
		this.tui.stop();
	}

	async quit(code = 0): Promise<void> {
		if (this.closing) return;
		this.closing = true;
		this.setReady(false);
		const chat = this.isReady && this.engine.isOpen && this.engine.prompts().length > 0;
		// Kartu dan kolom tulis hilang dari layar terakhir; yang tertinggal hanya isi chat.
		this.active = null;
		this.tui.renderNow();
		this.restore();
		if (chat) process.stdout.write(`${this.t.ui.resumeHint}\n`);
		await Promise.race([this.engine?.dispose().catch(() => {}), new Promise((r) => setTimeout(r, 3_000).unref())]);
		this.finish(code);
	}

	private async detectColors(): Promise<void> {
		const use = (c: { background?: { r: number; g: number; b: number } }) => {
			const look = c.background && (isLight(c.background) ? "light" : "dark");
			if (!look || look === this.appearance) return;
			this.appearance = look;
			this.restyle();
		};
		if (colorDepth() === 0) return;
		use(await this.tui.queryTerminalColors({ timeoutMs: 1_000, onLateReply: use as any }) as any);
	}

	private async readBranch(): Promise<void> {
		const r = await git(["symbolic-ref", "--short", "-q", "HEAD"], { cwd: this.project, timeoutMs: 3_000 }).catch(() => null);
		const name = r?.code === 0 ? plainText(r.out.toString("utf8")).trim() : "";
		if ((name || null) !== this.branch) {
			this.branch = name || null;
			this.render();
		}
	}

	bug(e: unknown): void {
		this.s.log("app", e);
		this.note(this.t.bug(this.s.paths.log), "bad");
	}

	failure(e: unknown): string {
		return e instanceof RouterFailure ? errorText(e.info, "", this.lang, this.s.isCustom()) : this.t.routerFailed((e as Error).message);
	}

	// --- isi chat ------------------------------------------------------------------------------------------------------

	private add<T extends Block>(b: T): T {
		this.transcript.addChild(b);
		this.unseen ||= !this.scroll.atEnd;
		this.render();
		return b;
	}

	/** Jawaban model → tempat lama berpikirnya. */
	private readonly thinking = new Map<number, Thought>();
	private addThinking(message: number): ThinkingBlock {
		const last = this.transcript.children.findLast((b) => b instanceof UserBlock || b instanceof ThinkingBlock);
		const same = last instanceof ThinkingBlock ? last.thought : null;
		const thought = same ?? new Thought();
		this.thinking.set(message, thought);
		return this.add(new ThinkingBlock(this.view, thought, message, !same));
	}

	/** Blok pikiran yang masih mengalir, bila ada. */
	private flowing: ThinkingBlock | null = null;
	/** Sudah selesai ditulis model, tetapi isinya masih digulirkan. */
	private rolling: ThinkingBlock | null = null;
	private flow(b: ThinkingBlock | null): void {
		if (b === this.flowing) return;
		if (this.flowing) {
			this.flowing.thought.live = null;
			this.flowing.close();
			if (this.flowing.rolling) this.rolling = this.flowing;
		}
		this.flowing = b;
		if (b) {
			// Satu jendela saja di layar: yang sebelumnya dilipat.
			if (this.rolling !== b) this.rolling?.finish();
			this.rolling = null;
			b.thought.live = { block: b, since: Date.now() };
			b.begin();
		}
	}

	note(text: string, tone: NoteTone = "info"): void {
		this.add(new NoteBlock(this.view, text, tone));
	}

	showPanel(name: string, make: PanelLines): void {
		this.panel = new Panel(name, make);
		this.render();
	}

	private closePanel(): void {
		if (!this.panel) return;
		this.panel = null;
		this.render();
	}

	/** Lewat terminalnya sendiri (OSC 52), jadi berfungsi juga lewat SSH. */
	copy(text: string): void {
		this.terminal.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
	}

	/** Pesan singkat di atas kolom tulis yang hilang sendiri. */
	say(text: string, ms = 4_000): void {
		this.flash = { text, until: Date.now() + ms };
		setTimeout(() => this.render(), ms + 20).unref();
		this.render();
	}

	private shortFolder(): string {
		const home = homedir();
		return this.project === home ? "~" : this.project.startsWith(`${home}/`) ? `~${this.project.slice(home.length)}` : this.project;
	}

	private recent: RecentChat[] = [];
	/** Chat terakhir dengan nama pemberian pengguna, bila ada. */
	private recentNamed(dir: string): RecentChat[] {
		const { names } = more.readMarks(this.s.paths.dir);
		return recentChats(dir, 3).map((c) => ({ ...c, title: names[basename(c.path)] ?? c.title }));
	}
	endpointHost(): string {
		const url = this.s.baseUrl();
		return url ? new URL(url).host : "";
	}
	private header(): void {
		this.recent = this.recentNamed(sessionDir(this.s.paths.agent, this.project));
		const block = new LinesBlock(this.view, (width, s) => {
			const t = this.t;
			const custom = this.s.isCustom();
			const a = custom ? null : this.s.account.snapshot().account;
			const title = `${s.bold(s.accent("GripHub Code"))} ${s.dim(this.version)}`;
			const balance = custom ? s.dim(this.endpointHost()) : a ? s.dim(t.ui.balanceShort(credits(a.balance, this.lang))) : "";
			const folder = `${s.name(this.shortFolder())}${this.branch ? s.dim(`  (${this.branch})`) : ""}`;
			const art = this.introArt(width);
			let out: string[];
			if (art) {
				// Nempel di kiri, nama dan folder di sampingnya. Saldo pindah ke bawah folder bila tidak muat di samping nama.
				const room = width - nempel.BIG_COLUMNS - 2;
				const fits = !balance || visibleWidth(title) + visibleWidth(balance) + 2 <= room;
				const cut = (x: string) => truncateToWidth(x, room, s.sym.more);
				// Layar sempit: versi turun ke bawah nama, supaya tidak terpotong.
				const side =
					visibleWidth(title) <= room
						? ["", "", fits ? sides(title, balance, room, s.sym.more) : title, cut(folder), fits ? "" : cut(balance), ""]
						: ["", cut(s.bold(s.accent("GripHub Code"))), cut(s.dim(this.version)), cut(folder), cut(balance), ""];
				out = art.map((l, i) => (side[i] ? `${l}  ${side[i]}` : l));
			} else out = [sides(title, balance, width, s.sym.more), truncateToWidth(folder, width, s.sym.more)];
			const [first, ...rest] = this.s.notices.open();
			if (first) out.push("", ...wrapTextWithAnsi(`${s.warn("!")} ${this.lang === "id" ? first.textId : first.textEn}${rest.length ? ` ${t.ui.moreNotices(rest.length)}` : ""}`, width).slice(0, 3), s.dim(t.ui.dismissHint));
			const latest = this.s.notices.latest();
			if (latest && newer(latest, this.version)) out.push(...wrapTextWithAnsi(s.dim(t.ui.newVersion), width));
			// Isi pembuka hanya untuk chat kosong: hilang begitu ada pesan atau `!perintah`, dan kembali di chat baru.
			const begun = this.transcript.children.some((b) => b instanceof UserBlock || b instanceof ShellBlock);
			if (!begun && (this.isReady || (this.o.open === "new" && !this.o.prompt))) {
				const limit = this.engine?.isOpen ? this.engine.budget.limit("session") : this.settings.sessionLimit;
				// Isi saldo terkecil sama dengan batas bawaannya, jadi yang habis lebih dulu bisa saldonya.
				if (!custom && limit > 0) out.push(...wrapTextWithAnsi(s.dim(a && a.balance > 0 && a.balance <= limit ? t.limits.introAll(credits(limit, this.lang), credits(a.balance, this.lang)) : t.limits.intro(credits(limit, this.lang))), width));
				out.push("");
				if (this.recent.length) out.push(s.dim(t.ui.recent), ...this.recent.map((c) => `  ${sides(visible(c.title), s.dim(ago(c.at, this.lang)), width - 2, s.sym.more)}`), s.dim(t.ui.resumeWith));
				else out.push(s.dim(t.ui.examples), ...t.ui.exampleList.map((e) => truncateToWidth(`  ${e}`, width, s.sym.more)));
				if (this.news) out.push(...this.news(width, s));
			}
			return out;
		});
		block.gap = false;
		// Selalu di atas; catatan dari proses masuk tetap di bawahnya.
		this.transcript.children.unshift(block);
		this.head = block;
		this.tui.requestRender(true);
	}

	/**
	 * Nempel besar di layar pembuka, atau null bila tidak digambar: terminal tanpa Unicode atau warna, terlalu sempit,
	 * atau terlalu pendek (keyboard HP terbuka), supaya chat dan kolom tulis tidak terdorong keluar layar.
	 */
	private arrived: number | null = null;
	private introArt(width: number): string[] | null {
		const s = this.style;
		if (!nempel.drawable(s) || width < 36 || this.terminal.rows < 20) return null;
		if (!this.introMoves()) return nempel.big(s, 0);
		// Sekali saja: /new tidak mengulanginya.
		this.arrived ??= Date.now();
		return nempel.opening(s, Date.now(), this.arrived);
	}

	/**
	 * Nempel di layar pembuka bergerak selama terlihat dan pengguna ada, lalu diam di gambar pertamanya setelah 15 detik
	 * tanpa ketikan. Layar diam tidak mengirim apa pun lewat SSH; yang bergerak terus akan memakan kuota HP.
	 */
	private introMoves(): boolean {
		if (!this.head || !this.style.animate || this.busy || this.closing) return false;
		if (!nempel.drawable(this.style) || this.terminal.rows < 20) return false;
		if (this.scroll.scrollTop >= nempel.BIG_ROWS + 1) return false;
		return this.focused !== false && Date.now() - this.lastKey <= AWAY_MS;
	}

	/** Menyusun ulang layar dari riwayat chat, setelah dibuka, dicabang, atau diurungkan. */
	private rebuild(): void {
		// Catatan yang muncul sebelum chat dibuka (masuk, peringatan folder) tetap terlihat di chat pertama.
		const keep = this.isReady ? (this.head ? [this.head] : []) : [...this.transcript.children];
		this.transcript.clear();
		for (const b of keep) this.transcript.addChild(b);
		this.flow(null);
		this.parts.clear();
		this.thinking.clear();
		this.tools.clear();
		this.turns.clear();
		this.recent = this.recentNamed(this.engine.sessionDir);
		const entries = this.engine.session.sessionManager.getBranch() as any[];
		const messages = entries.filter((e) => e.type === "message" || e.type === "compaction" || (e.type === "custom_message" && (e.customType === "griphub.job" || e.customType === AGENT_NEWS)) || (e.type === "custom" && e.customType === ENTRY.tests));
		const thoughts = new Map<number, ThoughtTime>(entries.filter((e) => e.type === "custom" && e.customType === ENTRY.thought).map((e) => [e.data.message, e.data]));
		const jobs = new Map<string, number>(entries.flatMap((e) => (e.type === "custom" && e.customType === ENTRY.prompt && Number.isFinite(e.data?.job?.at) ? [[e.data.entry, e.data.job.at] as const] : [])));
		const from = Math.max(0, messages.length - 300);
		if (from) this.note(this.t.ui.earlier(from));
		for (const e of messages.slice(from)) {
			if (e.type === "compaction") {
				this.note(this.t.ui.compacted);
				continue;
			}
			if (e.type === "custom_message") {
				this.add(e.customType === AGENT_NEWS ? new AgentsBlock(this.view, e.details) : new JobBlock(this.view, e.details));
				continue;
			}
			if (e.type === "custom") {
				this.add(new TestBlock(this.view, e.data.command ?? "", { outcome: e.data, more: false }));
				continue;
			}
			const m = e.message;
			if (m.role === "user") this.add(new UserBlock(this.view, userText(m), [imagesNote(this.t, m), jobs.has(e.id) ? this.t.chat.scheduledAt(atText(jobs.get(e.id)!, this.lang)) : ""].filter(Boolean).join(" · ")));
			else if (m.role === "assistant") {
				for (const c of m.content) {
					if (c.type === "text") {
						const text = withoutCalls(c.text);
						if (text.trim()) this.add(new TextBlock(this.view)).set(text);
					} else if (c.type === "thinking" && c.thinking?.trim()) {
						const b = this.addThinking(m.timestamp);
						b.set(c.thinking);
						// Chat dari versi yang belum mencatatnya: paling lama selama jawabannya datang.
						b.thought.add(m.timestamp, thoughts.get(m.timestamp) ?? { ms: Math.max(0, Date.parse(e.timestamp) - m.timestamp), atMost: true });
					} else if (c.type === "toolCall" && !isNextCall(c.name)) this.toolStart(c.id, c.name, c.arguments);
				}
				if (m.stopReason === "error" && m.errorMessage) this.note(plainText(m.errorMessage), "bad");
			} else if (m.role === "toolResult") this.toolEnd(m.toolCallId, m, m.isError, true);
			else if (m.role === "bashExecution") this.add(new ShellBlock(this.view, m.command, m.excludeFromContext === true)).set(m.output, { code: m.cancelled ? null : (m.exitCode ?? 0), ms: 0, ended: "exit" });
		}
		for (const b of this.tools.values()) b.stop();
		this.foldSteps();
		// Pesan yang diketik selagi chat dibuka belum ada di riwayatnya, jadi digambar lagi di bawahnya.
		if (this.echo) {
			this.transcript.removeChild(this.echo);
			this.transcript.addChild(this.echo);
		}
		this.refreshSpent();
		this.tui.scrollToBottom();
		this.tui.requestRender(true);
	}

	/** Setelah gilirannya selesai, langkah yang beruntun menjadi satu ringkasan. */
	private foldSteps(): void {
		let run: ToolBlock[] = [];
		const close = () => {
			if (run.length) ToolBlock.fold(run);
			run = [];
		};
		for (const b of this.transcript.children) {
			if (b instanceof ToolBlock && !b.folded) run.push(b);
			else if (!(b instanceof Block && b.blank)) close();
		}
		close();
	}

	private toolStart(id: string, name: string, args: any): void {
		if (name === "todo") {
			// Dibaca dari panggilannya, bukan hasilnya: tool lain di jawaban yang sama bisa sedang menunggu izin.
			const steps = parseSteps(args?.steps);
			if (steps.length) this.steps = steps;
			return;
		}
		if (name === "present_plan") {
			if (args?.plan) this.add(new TextBlock(this.view)).set(String(args.plan));
			return;
		}
		// Kartunya sendiri yang tampil; jawabannya masuk chat begitu ada.
		if (name === "ask") return;
		const ready = this.tools.get(id);
		if (ready?.drafts(id)) return ready.update(id, { args: args ?? {}, draft: false, started: Date.now(), output: "" });
		const last = this.transcript.children.at(-1);
		const block = last instanceof ToolBlock && (last.accepts(name) || last.has(id)) ? last : new ToolBlock(this.view);
		if (block !== last) {
			// Langkah yang beruntun rapat. Pikiran di antaranya hanya tergambar saat detail dibuka, jadi saat dilipat ia tidak
			// boleh meninggalkan baris kosong; saat dibuka, ia tergambar dan langkah berikutnya diberi jarak darinya.
			const children = this.transcript.children;
			const shown = children.findLast((b) => !(b instanceof Block && b.blank));
			const shownOpen = children.findLast((b) => !(b instanceof Block && b.blank) || (b instanceof ThinkingBlock && !b.empty));
			block.gap = !(shown instanceof ToolBlock);
			block.gapOpen = !(shownOpen instanceof ToolBlock);
			this.add(block);
		}
		if (!block.has(id)) block.start(id, name, args);
		this.tools.set(id, block);
	}

	/** Langkah tampil selagi panggilannya ditulis model, dengan berkas atau perintah dan isi yang sedang ditulis. */
	private toolDraft(c: { id: string; name: string; arguments: any }): void {
		if (c.name === "todo" || c.name === "present_plan" || c.name === "ask" || !drafting(c.arguments)) return;
		if (!this.tools.has(c.id)) this.toolStart(c.id, c.name, c.arguments);
		else if (!this.tools.get(c.id)!.drafts(c.id)) return;
		this.tools.get(c.id)?.update(c.id, { args: c.arguments, draft: true, output: drafted(c.name, c.arguments) });
	}

	private toolEnd(id: string, result: any, isError: boolean, old = false): void {
		if (isAsked(result?.details)) return void this.add(new AskBlock(this.view, result.details));
		const b = this.tools.get(id);
		if (!b) return;
		const output = plainText((result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n"));
		b.update(id, { output, details: result?.details, ...(old && { started: 0, ended: 0 }) });
		if (old && isError && /^(?:Operation aborted|The user stopped the work here)/.test(output)) return b.update(id, { state: "stopped", output: "" });
		const denied = old && isError ? /^The user (?:denied this|stopped this repeated call)(?: and gives this direction: ([\s\S]*))?/.exec(output) : null;
		if (denied) return b.update(id, { state: "denied", why: denied[1] ?? "", output: "" });
		if (this.stopping) b.update(id, { state: "stopped", output: "" });
		else if (b.state(id) !== "denied") b.update(id, { state: isError ? "failed" : "done" });
	}

	private refreshSpent(): void {
		if (!this.isReady && !this.engine?.isOpen) return;
		const r = sessionRows(this.engine.session.sessionManager.getEntries() as any[], () => undefined, 1);
		this.spent = { credits: this.engine.budget.used("session"), estimated: r.estimated || this.engine.unsettled };
	}

	// --- peristiwa agent -----------------------------------------------------------------------------------------------

	private onEvent(e: EngineEvent): void {
		switch (e.type) {
			case "session":
				this.onSession(e.event);
				break;
			case "gateway":
				if (e.event.type === "retry") this.retry = e.event;
				else {
					this.retry = null;
					if (e.event.type === "switch") this.note(this.t.switched(e.event.from, e.event.to, this.t.why[e.event.error.kind]), "warn");
					this.waitingSince = Date.now();
				}
				break;
			case "decision": {
				const b = this.tools.get(e.id);
				const why = e.verdict.forbidden ? this.t.forbidden : reasons(e.verdict.concerns, this.lang);
				const answer = e.agent && e.answer === "denied" ? "allowed" : e.answer;
				b?.update(e.id, answer === "asked" ? { state: "asking" } : answer === "allowed" ? { state: "running", started: Date.now() } : this.stopping ? { state: "stopped" } : { state: "denied", why });
				break;
			}
			case "steps":
				this.steps = e.steps;
				break;
			case "queue":
				this.queued = this.engine.queue();
				break;
			case "jobs":
				this.tick();
				break;
			case "mcp":
			case "mode":
			case "route":
				break;
			case "cost":
				this.refreshSpent();
				break;
			case "follow":
				this.phase = "waiting";
				this.waitingSince = Date.now();
				this.setBusy(true);
				break;
			case "calm":
				this.refreshSpent();
				this.tick();
				break;
			case "agent":
				if (e.agent.back && !this.timer) this.tick();
				// Biayanya masih bisa dikoreksi setelah gilirannya selesai.
				for (const b of this.transcript.children) if (b instanceof ToolBlock && b.has(e.agent.id)) b.update(e.agent.id, { details: e.agent });
				break;
			case "tests":
				if (e.state === "running") {
					this.phase = "testing";
					this.testing = this.add(new TestBlock(this.view, e.command));
				} else if (e.state === "output") this.testing?.output(e.tail);
				else {
					const { command, status } = e.outcome;
					if (this.testing) this.testing.finish(e.outcome, e.more);
					else if (command && status !== "declined" && status !== "not_run") this.add(new TestBlock(this.view, command, { outcome: e.outcome, more: e.more }));
					this.testing = null;
					this.phase = "waiting";
					this.waitingSince = Date.now();
				}
				break;
			case "turn":
				this.onTurn(e.at, e.summary);
				break;
			case "settled":
				this.turns.get(e.at)?.set(e.summary);
				this.refreshSpent();
				if (e.summary.requests) void this.refreshBalance(e.summary.credits);
				break;
			case "notice":
				if (e.code === "overcounted") this.note(this.t.ui.overcounted(e.model, plain(e.billed, this.lang), plain(e.sent, this.lang)), "warn");
				else if (e.code === "sandbox_tests") this.note(this.t.sandbox.tests, "warn");
				else if (e.code === "auto_turns") this.note(this.t.jobs.paused, "warn");
				else if (e.code === "no_checkpoint") this.note(this.t.ui.noCheckpoint, "warn");
				else this.note(this.t.ui.compactionStopped, "warn");
				break;
			case "thought":
				this.thinking.get(e.message)?.add(e.message, { ms: e.ms, ...(e.atMost && { atMost: true as const }) });
				break;
			case "next":
				this.editor.offer(e.items.map((n) => offerOf(n, this.t)));
				break;
			case "opened":
				this.rebuild();
				break;
		}
		this.render();
	}

	/**
	 * Saldo setelah satu giliran. Log permintaan bisa lebih dulu berubah daripada saldonya di router, jadi dibaca lagi
	 * sampai turun. Kalau tidak pernah turun, yang tampil tetap angka dari router.
	 */
	private async refreshBalance(spent: number): Promise<void> {
		const before = this.s.account.snapshot().account?.balance;
		const turn = ++this.balanceTurn;
		for (const wait of process.env.GRIPHUB_TEST_PACE ? [0, 100, 200, 400] : [0, 2_000, 5_000, 12_000]) {
			if (wait) await new Promise((r) => setTimeout(r, wait).unref());
			if (this.closing || turn !== this.balanceTurn) return;
			const a = await this.s.account.refresh(0).catch(() => null);
			this.render();
			if (a && (before === undefined || spent <= 0 || a.balance < before)) return;
		}
	}

	private onSession(ev: Extract<EngineEvent, { type: "session" }>["event"]): void {
		switch (ev.type) {
			case "turn_start":
				this.setBusy(true);
				this.phase = "waiting";
				this.waitingSince = Date.now();
				break;
			case "message_start": {
				const m: any = ev.message;
				this.parts.clear();
				if (m.role === "user") {
					if (this.echo) this.echo = null;
					else this.add(new UserBlock(this.view, userText(m), imagesNote(this.t, m)));
				} else if (m.role === "custom" && m.customType === "griphub.job") this.add(new JobBlock(this.view, m.details));
				else if (m.role === "custom" && m.customType === AGENT_NEWS) this.add(new AgentsBlock(this.view, m.details));
				break;
			}
			case "message_update":
			case "message_end": {
				const m: any = ev.message;
				if (m.role !== "assistant") break;
				for (const [i, c] of m.content.entries()) {
					if (c.type !== "text" && c.type !== "thinking") continue;
					const text = c.type === "text" ? c.text : (c.thinking ?? "");
					if (!text.trim()) continue;
					let b = this.parts.get(i);
					if (!b) {
						b = c.type === "text" ? this.add(new TextBlock(this.view)) : this.addThinking(m.timestamp);
						this.parts.set(i, b);
					}
					b.set(text);
				}
				if (ev.type === "message_end") {
					const kept = m.stopReason === "error" || m.stopReason === "aborted" ? [] : m.content.map((c: any) => c.id);
					for (const [id, b] of this.tools) {
						if (!b.drafts(id) || kept.includes(id)) continue;
						b.drop(id);
						this.tools.delete(id);
					}
				}
				this.unseen ||= !this.scroll.atEnd;
				const last = m.content.at(-1);
				const now = ev.type === "message_update" && last?.type === "thinking" ? this.parts.get(m.content.length - 1) : null;
				this.flow(now instanceof ThinkingBlock ? now : null);
				// Setelah pikirannya dilipat, supaya jarak langkahnya dihitung dari keadaan yang akan bertahan.
				if (ev.type === "message_update") for (const c of m.content) if (c.type === "toolCall") this.toolDraft(c);
				if (ev.type === "message_update" && last) {
					// Pikiran yang isinya terlihat sudah punya waktunya sendiri di chat.
					this.phase = last.type === "thinking" ? (now ? "waiting" : "thinking") : last.type === "text" ? "writing" : "tools";
					this.retry = null;
				}
				break;
			}
			case "tool_execution_start":
				this.phase = "tools";
				this.toolStart(ev.toolCallId, ev.toolName, ev.args);
				break;
			case "tool_execution_update": {
				const output = ((ev as any).partialResult?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
				if (output && ev.toolName === "bash") this.tools.get(ev.toolCallId)?.update(ev.toolCallId, { output });
				break;
			}
			case "tool_execution_end":
				this.toolEnd(ev.toolCallId, ev.result, ev.isError);
				break;
			case "compaction_start":
				this.phase = "compacting";
				this.setBusy(true);
				break;
			case "compaction_end":
				if (ev.result) this.note(this.t.ui.compacted, "ok");
				else if (!ev.aborted && ev.reason === "manual") this.note(/nothing to compact|already compacted/i.test(ev.errorMessage ?? "") ? this.t.ui.nothingToCompact : this.t.ui.compactFailed(plainText(ev.errorMessage ?? "").replace(/^Compaction failed: /, "")), "warn");
				this.phase = "waiting";
				this.waitingSince = Date.now();
				if (ev.reason === "manual") this.setBusy(false);
				break;
		}
	}

	private setBusy(on: boolean): void {
		if (on === this.busy) return;
		this.busySince = on ? Date.now() : null;
		this.stopping = false;
		if (!on) this.retry = null;
		this.shapes.reset();
		this.tick();
	}

	/** Selama ada yang berjalan, detiknya di layar ikut maju. */
	private tick(): void {
		if (this.timer) clearInterval(this.timer);
		const jobs = this.isReady && (this.engine.jobs.active.length > 0 || this.engine.agents.active.length > 0);
		const rolling = this.rolling?.rolling === true;
		const quick = this.busy || this.loading !== null || rolling;
		this.timer = quick || jobs ? setInterval(() => (rolling && !this.rolling?.rolling ? this.tick() : undefined, this.render()), quick && this.style.animate ? 100 : 1_000) : null;
	}

	/** Keluar atas permintaan pengguna: pekerjaan latar yang masih jalan disebut dulu. */
	async leave(): Promise<void> {
		if (this.isReady && !(await more.leaveJobs(this))) return;
		await this.quit();
	}

	private onTurn(at: number, sum: TurnSummary): void {
		this.flow(null);
		if (sum.aborted || sum.unsent) this.rolling?.finish();
		this.setBusy(false);
		for (const b of this.tools.values()) b.stop();
		this.tools.clear();
		this.keepPlace(() => this.foldSteps());
		if (sum.unsent) {
			// Belum ada yang dikerjakan: pesannya kembali ke kolom tulis, bukan tertinggal di chat.
			const echo = this.lastUser();
			if (echo) this.transcript.removeChild(echo);
			this.note(sum.error?.text ?? "", sum.error?.code?.startsWith("limit_") ? "warn" : "bad");
			const draft = this.drafts.get("last");
			if (draft && this.editor.empty) this.editor.setText(draft);
		} else {
			if (sum.error) this.note(sum.error.text, sum.error.code?.startsWith("limit_") ? "warn" : "bad");
			if (sum.requests || sum.aborted || !sum.error) {
				const b = this.add(new TurnBlock(this.view, sum));
				this.turns.set(at, b);
			}
		}
		// Langkah yang tersisa hanya berarti bila pekerjaannya terputus.
		if (!sum.error && !sum.aborted) this.steps = [];
		this.echo = null;
		this.planShown &&= this.mode === "plan";
		if (sum.changed) void this.readBranch();
		// Kartu saldo habis ditanyakan mesin sendiri tepat sesudah ini.
		if (sum.error && outOfCredits(sum.error)) return;
		if (!sum.error && !sum.aborted && this.mode === "plan" && !this.planShown && this.looksLikePlan()) void this.offerPlan();
		// Yang dihentikan sendiri bukan "selesai", dan orangnya sudah tahu.
		else if (!this.queued.length && !sum.aborted) this.notify(sum.error ? this.t.ui.notify.failed : this.t.ui.notify.done);
	}

	private lastUser(): Component | undefined {
		return this.transcript.children.findLast((c) => c instanceof UserBlock);
	}

	private looksLikePlan(): boolean {
		return ((this.engine.session.getLastAssistantText() ?? "").match(/^\s*\d+[.)]\s+\S/gm)?.length ?? 0) >= 2;
	}

	/** Rencana yang ditulis sebagai jawaban biasa mendapat kartu yang sama. */
	private async offerPlan(): Promise<void> {
		const a = await cards.plan(this);
		if (a.action === "run") {
			this.engine.leavePlan();
			await this.submit(this.t.ui.runPlan, "steer");
		} else if (a.action === "change") await this.submit(a.note, "steer");
		else this.engine.leavePlan();
		this.render();
	}

	// --- pertanyaan ----------------------------------------------------------------------------------------------------

	/** Satu kotak pada satu waktu: yang berikutnya menunggu. */
	private show<T>(make: (close: (v: T | null) => void) => Component & { focused: boolean }, signal?: AbortSignal, yields?: T): Promise<T | null> {
		this.waitingCards++;
		// Kartu yang hanya untuk dibaca tidak boleh menahan pertanyaan agent.
		if (yields === undefined) this.giveWay?.();
		const run = () =>
			new Promise<T | null>((done) => {
				this.waitingCards--;
				if (signal?.aborted || this.closing) return done(null);
				if (yields !== undefined && this.waitingCards > 0) return done(yields);
				let over = false;
				const close = (v: T | null) => {
					if (over) return;
					over = true;
					signal?.removeEventListener("abort", onAbort);
					this.active = null;
					this.giveWay = null;
					this.tui.setFocus(this.editor);
					this.render();
					done(v);
				};
				if (yields !== undefined) this.giveWay = () => close(yields);
				const onAbort = () => close(null);
				signal?.addEventListener("abort", onAbort, { once: true });
				this.active = make(close);
				this.tui.setFocus(this.active);
				this.render();
			});
		const next = this.queue.then(run, run);
		this.queue = next.catch(() => {});
		return next;
	}

	private waitingCards = 0;
	private giveWay: (() => void) | null = null;

	/** Untuk kartu yang menggambar isi chat dengan bentuk yang sama. */
	get look(): View {
		return this.view;
	}

	private env() {
		return { style: () => this.style, t: () => this.t, rows: () => this.terminal.rows };
	}

	card<T>(spec: CardSpec<T>, signal?: AbortSignal): Promise<T | null> {
		return this.show<T>((close) => new Card(spec, this.env(), close), signal, spec.yields);
	}

	ask(o: AskSpec, signal?: AbortSignal): Promise<string | null> {
		const submit = o.submit;
		const again = async (v: string) => {
			this.render();
			const r = await submit!(v);
			queueMicrotask(() => this.render());
			return r;
		};
		return this.show<string>((close) => new Ask({ ...o, ...(submit && { submit: again }) }, this.env(), close), signal);
	}

	private async question<T>(text: string, run: () => Promise<T>): Promise<T> {
		this.asking = true;
		this.notify(text);
		try {
			return await run();
		} finally {
			this.asking = false;
			this.waitingSince = Date.now();
			this.render();
		}
	}

	private async permission(r: PermissionRequest, signal: AbortSignal | undefined): Promise<PermissionAnswer> {
		const a = await this.question(this.t.ui.notify.permission, () => cards.permission(this, r, signal));
		if (a.choice === "stop") this.stopping = true;
		return a;
	}
	private budget(c: Exclude<BudgetCheck, { state: "ok" }>, cheaper: string | null, signal: AbortSignal | undefined): Promise<BudgetAnswer> {
		return this.question(this.t.ui.notify.budget, () => cards.budget(this, c, cheaper, signal));
	}
	private async loop(tool: string, input: Record<string, unknown>, signal: AbortSignal | undefined): Promise<LoopAnswer> {
		// Panggilan yang ditahan belum berjalan, jadi detiknya tidak boleh ikut maju.
		const held = this.transcript.children.findLast((b): b is ToolBlock => b instanceof ToolBlock && b.active !== undefined);
		const id = held?.active?.id;
		if (id) held!.update(id, { state: "asking" });
		const a = await this.question(this.t.ui.notify.question, () => cards.loop(this, tool, input, signal));
		if (id) held!.update(id, { state: "running", started: Date.now() });
		return a;
	}
	private plan(_plan: string, signal: AbortSignal | undefined): Promise<PlanAnswer> {
		this.planShown = true;
		return this.question(this.t.ui.notify.plan, () => cards.plan(this, signal));
	}

	private notify(text: string): void {
		const { notify } = this.settings;
		if (notify === "off") return;
		const away = this.focused === false || (this.focused === null && Date.now() - this.lastKey > AWAY_MS);
		if (notify === "unfocused" && !away) return;
		this.terminal.write(`\x07\x1b]9;GripHub Code: ${text}\x07`);
	}

	// --- masukan -------------------------------------------------------------------------------------------------------

	private listen(data: string): { consume?: boolean } | undefined {
		if (!isKeyRelease(data)) this.lastKey = Date.now();
		if (matchesKey(data, "ctrl+o")) {
			// Juga saat kartu terbuka: isi yang dilipat sering dibutuhkan untuk menjawabnya.
			this.toggleDetails();
			this.say(this.open ? this.t.ui.detailsOpen : this.t.ui.detailsClosed, 1_500);
			return { consume: true };
		}
		return undefined;
	}

	/** Membuka atau melipat detail tanpa menggeser yang sedang dibaca. */
	private toggleDetails(): void {
		this.keepPlace(() => (this.open = !this.open));
	}

	/** Menjalankan [change], yang mengubah tinggi isi chat, tanpa menggeser yang sedang dibaca. */
	private keepPlace(change: () => void): void {
		const { columns } = this.terminal;
		const blocks = this.transcript.children;
		const height = (n: number) => blocks.slice(0, n).reduce((h, b) => h + b.render(columns).length, 0);
		let at = -1;
		let inside = 0;
		if (!this.scroll.atEnd) {
			const top = this.scroll.scrollTop;
			at = blocks.findIndex((_, i) => height(i + 1) > top);
			inside = top - height(at);
		}
		change();
		if (at < 0) return;
		this.tui.renderNow();
		this.scroll.scrollTo(height(at) + Math.min(inside, Math.max(0, blocks[at]!.render(columns).length - 1)));
	}

	private key(data: string): boolean {
		const empty = this.editor.empty;
		const menu = this.editor.isShowingAutocomplete();
		if (matchesKey(data, "ctrl+c")) {
			if (this.busy) void this.stop();
			else if (!empty) this.editor.setText("");
			else if (this.panel) this.closePanel();
			else if (Date.now() - this.quitAt < 2_000) void this.leave();
			else {
				this.quitAt = Date.now();
				this.say(this.t.ui.quitAgain, 2_000);
			}
			return true;
		}
		if (matchesKey(data, "ctrl+d") && empty) {
			void this.leave();
			return true;
		}
		if (this.loading?.abort && !menu && matchesKey(data, "escape")) {
			// Yang ditunggu pengguna saat ini, jadi ia yang dihentikan lebih dulu; agent tetap bekerja.
			this.escAt = 0;
			this.loading.abort.abort();
			this.say(this.t.loading.stopped);
			return true;
		}
		if (this.panel && !menu) {
			// Yang paling atas ditutup dulu, juga saat agent bekerja; Ctrl+C tetap menghentikan agent.
			if (matchesKey(data, "escape")) {
				this.escAt = 0;
				this.closePanel();
				return true;
			}
			const page = matchesKey(data, "pageUp") ? -1 : matchesKey(data, "pageDown") ? 1 : 0;
			if (this.panel.scrollable && page) {
				this.panel.page(page);
				this.render();
				return true;
			}
		}
		if (!menu) {
			const by = matchesKey(data, "up") ? -1 : matchesKey(data, "down") ? 1 : 0;
			if (by && this.scrollLine(by)) return true;
			if (empty && matchesKey(data, "home")) {
				this.tui.scrollToTop();
				return true;
			}
			if (empty && matchesKey(data, "end")) {
				this.tui.scrollToBottom();
				return true;
			}
			if (matchesKey(data, "ctrl+p") || matchesKey(data, "ctrl+n")) {
				this.editor.recall(matchesKey(data, "ctrl+p") ? -1 : 1);
				return true;
			}
		}
		if (matchesKey(data, "escape") && !menu) {
			if (this.busy) void this.stop();
			else if (empty && Date.now() - this.escAt < 600) {
				this.escAt = 0;
				this.command("undo", "");
			} else if (empty) {
				this.escAt = Date.now();
				this.say(this.t.ui.escAgain, 600);
			}
			return true;
		}
		if (matchesKey(data, "shift+tab")) {
			const at = MODES.indexOf(this.mode);
			this.setMode(MODES[(at + 1) % MODES.length]!);
			return true;
		}
		if (matchesKey(data, "tab") && this.busy && !menu && !empty) {
			const text = this.editor.getExpandedText();
			this.editor.setText("");
			void this.submit(text, "queue").catch((e) => this.bug(e));
			return true;
		}
		if (matchesKey(data, "ctrl+l")) return this.command("model", "");
		if (matchesKey(data, "ctrl+r")) return this.command("history", "");
		if (matchesKey(data, "ctrl+t")) return this.command("agents", "now");
		if (matchesKey(data, "ctrl+g")) {
			this.externalEditor();
			return true;
		}
		if (matchesKey(data, "ctrl+v")) {
			void this.pasteImage();
			return true;
		}
		if (data === "?" && empty) return this.command("help", "");
		return false;
	}

	/** Satu panah. Mengembalikan false bila itu untuk kursor di pesan yang lebih dari satu baris. */
	private scrollLine(by: -1 | 1): boolean {
		const now = performance.now();
		const swipe = now - this.arrowAt < SWIPE_MS;
		this.arrowAt = now;
		if (this.editor.tall && !swipe) return false;
		if (this.panel?.scrollable) this.panel.scroll(by);
		else {
			const before = this.tui.viewportTop;
			this.tui.scrollBy(by);
			// Chat yang masih muat di layar: ↑ biasanya dimaksudkan untuk pesan sebelumnya.
			if (!swipe && by < 0 && before === 0 && this.tui.isFollowingOutput && this.history.items.length) this.say(this.t.ui.recallHint, 2_500);
		}
		this.render();
		return true;
	}

	setMode(mode: Mode): void {
		if (this.engine?.isOpen) this.engine.setMode(mode);
		else this.early = mode;
		this.say(this.t.ui.modeNow[mode as Exclude<Mode, "script">], 5_000);
	}

	private async stop(): Promise<void> {
		this.shellAbort?.abort();
		if (this.reading) return this.reading.abort();
		if (!this.isReady) return;
		this.stopping = true;
		// Pesan yang belum dibaca agent kembali ke kolom tulis, bukan hilang.
		const back = this.engine.takeQueue();
		if (back.length && this.editor.empty) this.editor.setText(back.join("\n\n"));
		await this.engine.abort();
	}

	/** Perintah terakhir yang mengganti chat. Selama itu berjalan, chat lamanya sedang ditutup dan tidak boleh menerima pesan. */
	private switching: Promise<void> = Promise.resolve();

	/** Perintah `/` dan tombolnya memakai jalan yang sama. */
	command(name: string, args: string): true {
		const c = findCommand(name)!;
		// `/stats hasil` saat grafiknya terbuka mengganti isinya, bukan menutupnya.
		const same = c.panel && this.panel?.name === c.name && !args;
		this.closePanel();
		if (same) return true;
		// Dinilai saat diketik, bukan setelah menunggu: pesan yang diketik sesudah `/new` tidak boleh membatalkannya.
		const busy = this.busy;
		const before = this.switching;
		const run = (async () => {
			if (c.needs !== "nothing") {
				if (!(await this.ready)) return;
				await before;
			}
			if (c.needs === "idle" && busy) return this.say(this.t.ui.waitFirst);
			await c.run(this, args);
		})()
			.catch((e) => this.bug(e))
			.finally(() => this.render());
		if (c.switches && !busy) this.switching = run;
		return true;
	}

	private slashItems() {
		const t = this.t.commands;
		const skills = this.isReady ? this.engine.session.resourceLoader.getSkills().skills.map((k) => ({ name: `skill:${k.name}`, description: plainText(k.description).replace(/\s+/g, " ") })) : [];
		return [...COMMANDS.filter((c) => !c.hidden && !(c.credits && this.s.isCustom())).map((c) => ({ name: c.name, description: t[c.name as keyof typeof t], aliases: c.aliases })), ...skills];
	}

	async submit(raw: string, how: "steer" | "queue"): Promise<void> {
		const text = raw.trim();
		if (!text) return;
		const slash = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/.exec(text);
		if (slash && !slash[1]!.startsWith("skill:")) {
			const name = slash[1]!.toLowerCase();
			this.history.add(text);
			this.editor.addToHistory(text);
			if (findCommand(name)) return void this.command(name, (slash[2] ?? "").trim());
			this.editor.setText(raw);
			return this.say(this.t.ui.noCommand(visible(name)), 6_000);
		}
		const key = this.s.key();
		if (key && text.includes(key)) {
			this.editor.setText(raw);
			return this.say(this.t.ui.keyInMessage, 8_000);
		}
		this.history.add(text);
		this.editor.addToHistory(text);
		this.closePanel();
		this.tui.scrollToBottom();
		if (text.startsWith("!")) return this.shell(text.replace(/^!!?\s*/, ""), text.startsWith("!!"));
		if (!key) {
			this.editor.setText(raw);
			return void this.command("login", "");
		}
		this.flash = null;
		this.drafts.set("last", raw);
		const joining = this.busy;
		if (!joining) {
			this.echo = this.add(new UserBlock(this.view, text));
			this.phase = "waiting";
			this.waitingSince = Date.now();
			this.setBusy(true);
		}
		if (!(await this.ready)) return;
		await this.switching;
		if (!this.s.models.snapshot().models.length) await this.s.models.refresh().then(() => this.engine.registerModels(), () => {});
		if (!this.s.models.snapshot().models.length) {
			this.unsend(raw);
			return this.note(this.t.error.network, "bad");
		}
		const a = await attach(this.pi, this.project, this.s.paths.dir, text);
		for (const p of a.problems) this.note(this.t.attachProblem(visible(p.path), p.why), "warn");
		if (a.files.length) a.text = await this.engine.screen(a.text, a.files.map((f) => visible(f.path)).join(", "));
		if (a.images.length && !this.engine.isAuto && !this.engine.canSee()) {
			this.phase = "looking";
			let said: string | null = null;
			let problem = "";
			this.reading = new AbortController();
			try {
				said = await this.engine.describe(a.images, text, this.reading.signal);
			} catch (e) {
				problem = this.reading.signal.aborted ? "" : plainText((e as Error).message);
			}
			this.reading = null;
			if (said === null) {
				if (!joining) this.unsend(raw);
				else this.editor.setText(raw);
				return this.note(problem ? this.t.vision.failed(problem) : this.t.ui.noVision(this.engine.currentModel()), "warn");
			}
			a.text = `${a.text}\n\n${said}`;
			a.images = [];
			this.phase = "waiting";
		}
		const big = this.engine.bigMessage(a.text);
		if (big && (await cards.bigMessage(this, big)) === "back") {
			if (!joining) this.unsend(raw);
			// Dikembalikan seperti ditempel, jadi yang panjang tetap terlipat menjadi penanda, bukan ribuan baris di kolom tulis.
			this.editor.setText("");
			this.editor.handleInput(`\x1b[200~${raw}\x1b[201~`);
			return;
		}
		if (this.echo && a.images.length) {
			this.transcript.removeChild(this.echo);
			this.echo = this.add(new UserBlock(this.view, text, this.t.ui.images(a.images.length)));
		}
		await this.engine.send(a.text, a.images, how, text);
	}

	private unsend(raw: string): void {
		if (this.echo) this.transcript.removeChild(this.echo);
		this.echo = null;
		this.setBusy(false);
		this.editor.setText(raw);
	}

	private async shell(command: string, silent: boolean): Promise<void> {
		if (!command) return;
		if (this.shellAbort) return this.say(this.t.ui.waitFirst);
		if (!(await this.ready)) return;
		await this.switching;
		const block = this.add(new ShellBlock(this.view, command, silent));
		const abort = new AbortController();
		this.shellAbort = abort;
		const alone = !this.busy;
		if (alone) {
			this.phase = "tools";
			this.setBusy(true);
		}
		try {
			const r = await this.engine.shell(command, silent, (tail) => {
				block.set(tail);
				this.render();
			}, abort.signal);
			block.set(r.output, r);
		} catch (e) {
			block.set(String((e as Error).message), { code: 1, ms: 0, ended: "exit" });
		} finally {
			this.shellAbort = null;
			if (alone) this.setBusy(false);
			void this.readBranch();
			this.render();
		}
	}

	/** Yang sedang diambil dari jaringan untuk satu perintah. Terpisah dari kerja agent, jadi keduanya bisa bersamaan. */
	private loading: { label: string; since: number; abort: AbortController | null } | null = null;
	/**
	 * Menunggu pekerjaan di mesin ini: membaca chat, git, berkas. Biasanya selesai seketika, jadi tandanya baru muncul
	 * setelah 0,2 detik supaya layar tidak berkedip. Tidak bisa dibatalkan di tengah.
	 */
	async during<T>(label: string, run: () => Promise<T>): Promise<T> {
		const mine = { label, since: Date.now(), abort: null };
		const late = setTimeout(() => {
			if (this.loading || this.closing) return;
			this.loading = mine;
			this.tick();
			this.render();
		}, 200);
		try {
			return await run();
		} finally {
			clearTimeout(late);
			if (this.loading === mine) {
				this.loading = null;
				this.tick();
				this.render();
			}
		}
	}
	/**
	 * Menunggu [run] sambil memperlihatkan apa yang sedang diambil dan sejak kapan. `Esc` berhenti menunggu dan
	 * mengembalikan `stopped`; galat dari [run] diteruskan.
	 */
	async fetching<T>(label: string, run: (signal: AbortSignal) => Promise<T>): Promise<{ stopped: true } | { stopped: false; value: T }> {
		this.loading?.abort?.abort();
		const mine = { label, since: Date.now(), abort: new AbortController() };
		this.loading = mine;
		this.tick();
		this.render();
		const work = run(mine.abort.signal);
		work.catch(() => {});
		try {
			return await new Promise((done, fail) => {
				mine.abort.signal.addEventListener("abort", () => done({ stopped: true }), { once: true });
				work.then((value) => done({ stopped: false, value }), fail);
			});
		} finally {
			if (this.loading === mine) this.loading = null;
			this.tick();
			this.render();
		}
	}

	/** Pekerjaan pendek milik perintah `/`, dengan baris kerja dan `Esc`. [taskStopped] benar bila pengguna menghentikannya. */
	taskStopped = false;
	private taskLabel: string | null = null;
	async task<T>(label: string, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
		const abort = new AbortController();
		this.taskStopped = false;
		this.taskLabel = label;
		this.shellAbort = abort;
		this.setBusy(true);
		try {
			return await run(abort.signal);
		} finally {
			this.taskStopped = abort.signal.aborted;
			this.taskLabel = null;
			this.shellAbort = null;
			this.setBusy(false);
			this.render();
		}
	}

	private externalEditor(): void {
		const text = this.editText(this.editor.getExpandedText());
		if (text !== null) this.editor.setText(text);
	}

	/** Membuka [text] di editor milik pengguna; null bila tidak jadi. */
	editText(text: string): string | null {
		const program = process.env.VISUAL || process.env.EDITOR || (spawnSync("sh", ["-c", "command -v nano || command -v vi"], { encoding: "utf8" }).stdout ?? "").split("\n")[0];
		if (!program) {
			this.say(this.t.ui.noEditor);
			return null;
		}
		const dir = mkdtempSync(join(tmpdir(), "griphub-"));
		const file = join(dir, "pesan.md");
		try {
			writeFileSync(file, text, { mode: 0o600 });
			this.terminal.write("\x1b[?1004l");
			this.tui.stop({ preserveScreen: true });
			// `$EDITOR` boleh berisi argumen, misalnya `code --wait`.
			const r = spawnSync("sh", ["-c", `${program} "$1"`, "sh", file], { stdio: "inherit", env: this.isReady ? this.engine.shellEnv() : process.env });
			if (r.status === 0) return readFileSync(file, "utf8").replace(/\n+$/, "");
			this.say(this.t.ui.editorFailed(basename(program.split(" ")[0]!)));
			return null;
		} finally {
			rmSync(dir, { recursive: true, force: true });
			this.tui.start();
			this.terminal.write("\x1b[?1004h");
			this.tui.requestRender(true);
		}
	}

	private async pasteImage(): Promise<void> {
		if (!(await this.ready)) return;
		const { clipboardImage } = await import("../clipboard.ts");
		const file = await clipboardImage(outputDir());
		if (file) this.editor.insertTextAtCursor(`@${file} `);
		else this.say(this.t.ui.noImage);
	}

	async openChat(chat: OpenChat): Promise<void> {
		this.closePanel();
		if (chat.kind === "file" && this.engine.heldByServer(chat.path)) return this.say(this.t.chats.onPhone, 8_000);
		if (!(await more.leaveJobs(this))) return;
		await this.during(this.t.loading.open, () => this.engine.open(chat));
		this.steps = [];
		this.queued = [];
		this.handedOffNote();
		more.promptNote(this);
	}

	/** Chat yang sudah diserahkan ke server atau HP (`griphub send`): pesan baru di sini tidak sampai ke sana. */
	private handedOffNote() {
		const id = this.engine.session?.sessionId;
		const rec = id ? readHandoffs(join(this.s.paths.dir, "link"))[id] : undefined;
		if (rec) this.note(LINK_TEXT[this.lang].handoff.handedOff(rec.to, new Date(rec.at).toLocaleString(this.lang === "id" ? "id-ID" : "en-GB", { dateStyle: "medium", timeStyle: "short" })), "warn");
	}

	/** Benar bila chat-nya terhapus. Pesannya ikut hilang dari riwayat pesan, kecuali yang juga ada di chat lain. */
	async removeChat(path: string): Promise<boolean> {
		// Yang masih berjalan di chat ini ikut berhenti, jadi ditanyakan dulu.
		if (path === this.engine.session.sessionManager.getSessionFile() && !(await more.leaveJobs(this))) return false;
		try {
			const typed = onlyIn(path);
			if ((await this.during(this.t.loading.removing, () => this.engine.removeChat(path))) === "in_use") {
				this.say(this.t.chats.inUse, 8_000);
				return false;
			}
			await this.history.forget(typed);
			await more.forgetMarks(this, path);
			this.editor.resetHistory(this.history.items);
			this.recent = this.recentNamed(this.engine.sessionDir);
			this.tui.requestRender(true);
			return true;
		} catch (e) {
			this.s.log("remove", e);
			this.say(this.t.chats.notRemoved(plainText((e as Error).message)), 8_000);
			return false;
		}
	}

	async saveSetting(change: Partial<Settings>): Promise<void> {
		Object.assign(this.settings, change);
		Object.assign(this.s.settings, change);
		await saveSettings(this.s.paths.settings, change);
	}

	/** Setelah kunci baru masuk. */
	async keyChanged(): Promise<void> {
		await this.background();
		await this.s.models.refresh().catch(() => {});
		// Mesin yang sudah dimuat tetapi belum siap juga harus mengenal model yang baru.
		if (this.isReady || this.engine?.isOpen) {
			this.engine.registerModels();
		}
	}

	// --- bagian bawah --------------------------------------------------------------------------------------------------

	private bottom(width: number): string[] {
		if (this.closing) return [""];
		const s = this.style;
		const t = this.t;
		const pad = width >= 60 ? "  " : width >= 40 ? " " : "";
		const room = width - pad.length;
		if (this.scroll.atEnd) this.unseen = false;
		const out: string[] = [this.toEnd(width)];
		const now = Date.now();
		const busy = this.busySince !== null;
		const done = this.steps.filter((x) => x.state === "done").length;
		if (this.steps.length && (busy || done < this.steps.length)) {
			const at = this.steps.find((x) => x.state === "active") ?? this.steps.find((x) => x.state === "todo");
			if (this.open) {
				const mark = { done: s.ok(s.sym.ok), active: s.accent(s.sym.run), todo: s.dim(s.sym.wait) };
				out.push(...this.steps.map((x) => pad + truncateToWidth(`${mark[x.state]} ${x.state === "todo" ? s.dim(x.text) : x.text}`, room, s.sym.more)));
			} else out.push(pad + truncateToWidth(`${s.accent(t.ui.step(Math.min(done + (at ? 1 : 0), this.steps.length), this.steps.length))}${at ? ` ${s.dim(s.sym.dot)} ${at.text}` : ""}`, room, s.sym.more));
		}
		const flash = this.flash && this.flash.until > now ? this.flash.text : null;
		if (busy) out.push(...(flash ? [truncateToWidth(flash, room, s.sym.more)] : this.activity(room, now)).map((l) => pad + l));
		else if (flash) out.push(...wrapTextWithAnsi(s.dim(flash), Math.max(8, room)).slice(0, 3).map((l) => pad + l));
		const jobs = this.isReady ? this.engine.jobs.active : [];
		for (const j of jobs) out.push(pad + sides(`${s.accent2(s.sym.run)} ${t.jobs.name} ${s.dim(s.sym.dot)} ${visible(j.title)}`, s.accent2(duration(now - j.started, this.lang)), room, s.sym.more));
		for (const q of this.queued.slice(0, 3)) out.push(pad + truncateToWidth(s.dim(`${q.how === "queue" ? t.ui.queuedNext : t.ui.queuedNow} ${q.text.replace(/\s+/g, " ")}`), room, s.sym.more));
		if (this.queued.length > 3) out.push(pad + s.dim(t.chat.moreLines(this.queued.length - 3)));
		const { rows } = this.terminal;
		if (this.loading) out.push(pad + this.waiting(this.loading, room, now, busy));
		const input = [...this.agentArea(room, rows).map((l) => pad + l), ...(this.active ?? this.editor).render(width), ...this.status(width)];
		// Selama ada kartu, panel menunggu di belakangnya. Saat agent bekerja, beberapa baris jawabannya tetap terlihat.
		if (this.panel && !this.active) {
			out.push(...this.panel.render(width, Math.max(4, rows - out.length - input.length - (busy && rows >= 20 ? 6 : 1)), s, t));
		}
		out.push(...input);
		// Layar yang sangat pendek (HP melintang dengan keyboard): kolom tulis dan status didahulukan.
		return out.length < rows ? out : out.slice(-Math.max(1, rows - 1));
	}

	private spin(now: number): string {
		const s = this.style;
		return s.accent2(s.animate ? s.sym.spinner[Math.floor(now / 100) % s.sym.spinner.length]! : s.sym.run);
	}

	/** `⠋ Mengambil biaya hari ini · 2 dtk`, dengan cara berhentinya di kanan. */
	private waiting(l: { label: string; since: number; abort: AbortController | null }, width: number, now: number, busy: boolean): string {
		const s = this.style;
		const ms = now - l.since;
		const left = `${this.spin(now)} ${l.label}${ms >= 1_000 ? `${s.dim(` ${s.sym.dot} `)}${s.accent2(duration(ms, this.lang))}` : ""}`;
		return sides(left, l.abort ? s.dim(busy ? this.t.loading.skip : this.t.loading.stop) : "", width, s.sym.more);
	}

	/**
	 * Subagent yang sedang berjalan, tepat di atas kolom tulis: satu baris masing-masing, atau satu ringkasan bila tidak
	 * muat. Layar pendek (keyboard HP terbuka) lebih cepat diringkas, supaya chat tetap terlihat.
	 */
	private agentArea(width: number, rows: number): string[] {
		if (!this.isReady || this.active) return [];
		const all = this.engine.agents.active.map((a) => this.engine.agents.view(a));
		if (!all.length) return [];
		const s = this.style;
		const t = this.t.agents;
		const key = s.name("Ctrl+T");
		const dot = s.dim(` ${s.sym.dot} `);
		if (all.length > (rows >= 44 ? 10 : rows >= 30 ? 5 : rows >= 20 ? 3 : 1)) {
			const waiting = all.filter((v) => v.state === "waiting").length;
			const left = `${s.accent2(s.sym.run)} ${t.many(all.length)}${dot}${t.split(all.length - waiting, waiting)}`;
			const full = `${key} ${s.dim(t.seeAll)}`;
			return [sides(left, visibleWidth(left) + visibleWidth(full) + 2 <= width ? full : key, width, s.sym.more)];
		}
		const facts = all.map((v) => [v.ms >= 1_000 ? s.accent2(duration(v.ms, this.lang)) : "", v.credits > 0 ? s.dim(this.t.chat.cost(`${v.estimated ? "~" : ""}${credits(v.credits, this.lang)}`)) : ""].filter(Boolean));
		return all.map((v, i) => {
			const last = v.steps.at(-1);
			const doing = v.state === "waiting" ? s.dim(t.state.waiting) : v.state === "closing" ? t.state.closing : last?.kind === "tool" && last.state === "running" ? toolTitle(last, this.t, this.project, s.name) : s.dim(t.thinking);
			// Tombolnya cukup sekali; di baris lain tempatnya dikosongkan supaya angkanya tetap lurus.
			const hint = i ? " ".repeat(visibleWidth(key) + 3) : `${dot}${key}`;
			const min = Math.min(28, Math.floor(width * 0.55));
			const time = v.ms >= 1_000 ? facts[i]![0]! : "";
			const right = [`${facts[i]!.join(dot)}${hint}`, `${time}${hint}`, time].map((x) => (x.startsWith(dot) ? x.slice(dot.length) : x)).find((x) => visibleWidth(x) + 2 + min <= width) ?? "";
			const room = width - 2 - (right ? visibleWidth(right) + 2 : 0);
			const kind = width >= 76 ? `${dot}${s.dim(t.kind[v.profile])}` : "";
			const spare = room - visibleWidth(kind) - 3 - visibleWidth(doing);
			const title = truncateToWidth(visible(v.title), Math.max(12, Math.floor(room * 0.5) - visibleWidth(kind), spare), s.sym.more);
			return sides(`${v.state === "waiting" ? s.dim(s.sym.wait) : s.accent2(s.sym.run)} ${s.bold(title)}${kind}${dot}${doing}`, right, width, s.sym.more);
		});
	}

	/** Baris di antara chat dan kolom tulis: kosong, atau jalan kembali ke yang terbaru selagi membaca yang lama. */
	private toEnd(width: number): string {
		if (this.scroll.atEnd) return "";
		const s = this.style;
		const label = ` ${s.sym.down} ${this.unseen ? this.t.ui.newBelow : this.t.ui.toEnd} ${s.sym.dot} ${this.editor.empty && !this.active ? "End" : "Ctrl+End"} `;
		return " ".repeat(Math.max(0, Math.floor((width - visibleWidth(label)) / 2))) + s.inverse(label);
	}

	/**
	 * Baris kerja di atas kolom tulis: Nempel kecil, apa yang dikerjakan, lamanya, dan cara berhenti. Nempel dua baris
	 * bila layarnya cukup tinggi, satu baris bila pendek (keyboard HP terbuka), dan tanda putar lama bila terminalnya
	 * tidak bisa menggambarnya. Selagi menunggu model atau berpikir, kata yang bergiliran menggantikan "Bekerja"; yang
	 * nyata (perintah, tes, menunggu jawaban, mencoba lagi) tetap ditulis apa adanya.
	 */
	private readonly shapes = new nempel.Shapes();
	/** Bentuk Nempel untuk yang sedang berjalan. Yang sedang dicoba lagi atau dikerjakan perintah `/` tetap Nempel. */
	private shape(now: number): nempel.Shape {
		if (this.retry || this.taskLabel) return "nempel";
		switch (this.phase) {
			case "waiting":
				return now - this.waitingSince > 10_000 ? "ring" : "nempel";
			case "thinking":
				return "awan";
			case "tools":
				return nempel.shapeOfTool([...this.tools.values()].findLast((b) => b.active)?.active?.name);
			case "testing":
				return "gir";
			case "looking":
				return "pembesar";
			default:
				return "nempel";
		}
	}

	private activity(width: number, now: number): string[] {
		const s = this.style;
		const t = this.t.ui;
		if (this.asking) return [truncateToWidth(`${s.warn(s.sym.ask)} ${t.waitingYou}`, width, s.sym.more)];
		const since = this.busySince!;
		const r = this.retry;
		const time = `${s.dim(` ${s.sym.dot} `)}${s.accent2(duration(now - since, this.lang))}`;
		let text: string;
		let plain: string | null = null;
		if (r) text = s.warn(t.retry(this.t.why[r.error.kind], duration(Math.max(1_000, r.until - now), this.lang), r.attempt, r.of));
		else {
			const waited = now - this.waitingSince;
			const model = this.phase === "waiting" && waited > 10_000;
			const roam = !this.taskLabel && !model && (this.phase === "waiting" || this.phase === "thinking") && nempel.drawable(s);
			const label = this.taskLabel ? this.taskLabel : model ? t.waitingModel(this.engine?.isOpen ? this.engine.currentModel() : "") : roam ? `${nempel.wordAt(this.lang, since, now)}${s.sym.more}` : t.phase[this.phase];
			text = `${label}${time}`;
			// Kata yang bergiliran mengalah pada "Bekerja" bila lebarnya membuat cara berhenti tidak muat.
			if (roam) plain = `${t.phase[this.phase]}${time}`;
		}
		const how = s.dim(this.panel ? t.ctrlCStop : t.escStop);
		const fits = (left: string, room: number) => visibleWidth(left) + visibleWidth(how) + 2 <= room;
		const spin = this.spin(now);
		if (!nempel.drawable(s) || width < 24) {
			const left = [`${spin} ${text}`, plain && `${spin} ${plain}`].find((x) => x && fits(x, width)) ?? `${spin} ${text}`;
			return [fits(left, width) ? sides(left, how, width, s.sym.more) : truncateToWidth(left, width, s.sym.more)];
		}
		const frame = nempel.frameAt(s, now, since);
		if (this.terminal.rows >= 24 && width >= 36) {
			// Dua baris: bila cara berhenti tidak muat di samping kata, ia naik ke baris atas, di samping kepala Nempel.
			const [top, bottom] = this.shapes.draw(s, this.shape(now), now, since);
			const left = `${bottom} ${text}`;
			if (fits(left, width)) return [top!, sides(left, how, width, s.sym.more)];
			return [sides(top!, how, width, s.sym.more), truncateToWidth(left, width, s.sym.more)];
		}
		const mini = nempel.small(s, frame, 1)[0]!;
		const options = [`${mini} ${text}`, plain && `${mini} ${plain}`, `${spin} ${text}`, plain && `${spin} ${plain}`].filter((x): x is string => !!x);
		const left = options.find((x) => fits(x, width));
		return [left ? sides(left, how, width, s.sym.more) : truncateToWidth(options[0]!, width, s.sym.more)];
	}

	private status(width: number): string[] {
		const cache = this.s.account.snapshot();
		const a = cache.account;
		const now = Date.now();
		const open = this.engine?.isOpen === true;
		const auto = open ? this.engine.isAuto : this.settings.model === AUTO_MODEL;
		const model = open ? this.engine.currentModel() : this.settings.model;
		return statusLines(
			{
				mode: this.mode,
				model: model === AUTO_MODEL ? this.t.ui.autoShort : model,
				auto,
				context: open ? this.engine.contextPercent() : null,
				session: this.spent.credits,
				estimated: this.spent.estimated,
				limit: open ? this.engine.budget.limit("session") : this.settings.sessionLimit,
				host: this.s.isCustom() ? this.endpointHost() : null,
				balance: a?.balance ?? null,
				level: a ? balanceLevel(a, cache.daily, wibDay(now), now).level : "ok",
				stale: a !== null && a !== undefined && now - a.fetchedAt > 10 * 60_000,
				folder: this.shortFolder(),
				branch: this.branch,
				help: !this.busy && !this.active && !this.panel,
			},
			width,
			this.style,
			this.t,
			this.lang,
		);
	}
}

function imagesNote(t: Text, m: any): string {
	const n = Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "image").length : 0;
	return n ? t.ui.images(n) : "";
}

export async function openApp(o: AppOptions): Promise<number> {
	return new App(o).run();
}

