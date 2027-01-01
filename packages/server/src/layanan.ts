/**
 * Layanan induk: satu soket untuk semua HP, satu proses anak untuk setiap chat, dan yang dibagi bersama (daftar chat,
 * kotak masuk, giliran, batas harian). Mesin agent tidak pernah dimuat di sini, jadi chat yang mati tidak membawa yang lain.
 */

import { type ChildProcess, fork, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer, type Server as NetServer } from "node:net";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { Aktivitas, AUTO_MODEL, atomicWrite, firstDay, isObject, KindError, levels, listFiles, MEASURES, nextOf, RouterFailure, saveSettings, searchPaths, thinkingLevels, summarize, updateStore, VALID, valueOf, wibDay } from "@griphub-code/core";
import { BadShape, type ChatRow, type Code, type FromPhone, HP_VERSION, HpError, LIMITS, MIN_APP, olderThan, type Phone, type PhoneKind, readPhone, SERVER_CAN, type Server, TIMES } from "@griphub-code/link/hp";
import { eraseAgents } from "../../cli/src/agent/agent-log.ts";
import { dropKind, keepKind, listKinds, problemText, UntrustedFolder } from "../../cli/src/kinds.ts";
import { OpenChats } from "../../cli/src/agent/open-chats.ts";
import { allModels, healthWord, modelFacts, orderModels, price, waitOf } from "../../cli/src/info.ts";
import { marksStore, readMarks } from "../../cli/src/marks.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { listReminders, type Reminder, ReminderError, removeReminder, saveReminder } from "../../cli/src/reminders.ts";
import type { Services } from "../../cli/src/services.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import { latestVersion, newer } from "../../cli/src/update.ts";
import { CHAT_KINDS, type ChatKind, type Cut, type DariChat, type Hidup, type KeChat, type Masuk, type Pilihan } from "./antar.ts";
import { scheduleBranch } from "./cabang.ts";
import { checkBlock, type Keluaran, Pemeriksa, type Setuju } from "./pemeriksa.ts";
import { type Baris, gitBranch, Indeks } from "./indeks.ts";
import { type Fakta, Pengingat } from "./ingat.ts";
import { addKey, expiry, keyLine, removeKeys } from "./kunci.ts";
import { DEFAULT_CREDITS, DEFAULT_MINUTES, type Draft, Jadwal, readDraft, type Run, sameCheck, type Schedule, type Tell, type Wait } from "./jadwal.ts";
import { KotakMasuk } from "./masuk.ts";
import { type Kabar, newId, Pairing, type Pemulai } from "./pairing.ts";
import { DaftarPerangkat, type Perangkat } from "./perangkat.ts";
import { program } from "./program.ts";
import { Sambungan, type Waktu } from "./sambungan.ts";
import { Pembaruan } from "./versi.ts";
import type { Isi } from "./siaran.ts";
import { type Batas, type Berjalan, closedDir, privateDir, readBypass, readLimits, readShell, type Tempat } from "./tempat.ts";
import { Galat, hpErrorText, TEKS } from "./teks.ts";
import { Unggahan } from "./unggahan.ts";

const OURS = new Set<PhoneKind>(CHAT_KINDS);
const LOG_MAX = 1024 * 1024;
const IMAGE_DAYS = 7;
const FILES_FRESH_MS = 10_000;
const HIDUP_VERSION = 1;

/** App pertama yang mengenal selang dan perintah di otomasi. */
const CHECK_APP = "0.15.0";
const pausedText = (s: Schedule, l: Lang): string => {
	const t = TEKS[l].say;
	return s.why === "chat" ? t.schedule_chat(s.name) : s.why === "changed" ? t.schedule_changed(s.name) : t.schedule_paused(s.name);
};

export interface Aturan extends Waktu {
	/** Proses chat yang tidak melapor selama ini dimatikan. */
	stuck: number;
	/** Jarak pemeriksaan proses, chat yang diam, dan berkas di disk. */
	watch: number;
	scan: number;
	/** Seberapa sering jadwal cadangan harian dilihat. */
	backup: number;
	/** Seberapa sering pesan terjadwal dilihat. */
	schedule: number;
	/** Menunggu proses chat menutup diri saat layanan berhenti. */
	stop: number;
	/** Yang boleh menunggu terkirim ke satu HP, dalam byte. */
	outgoing: number;
	/** Umur kode pairing, dan lama empat kata menunggu dijawab. */
	code: number;
	confirm: number;
}
export const ATURAN: Aturan = { hello: TIMES.hello, ping: TIMES.ping, silent: TIMES.silent, stuck: 60_000, watch: 5_000, scan: 15_000, backup: 300_000, schedule: 1_000, stop: 18_000, outgoing: LIMITS.outgoing, code: 10 * 60_000, confirm: 3 * 60_000 };

export interface LayananOptions {
	services: Services;
	paths: Tempat;
	socket: string;
	version: string;
	limits: Batas;
	/** Cara menjalankan proses chat: program ini sendiri. */
	program: { file: string; args: string[]; execArgv: string[]; env: NodeJS.ProcessEnv };
	rules?: Partial<Aturan>;
	/** Nama server yang tampil di HP. */
	name?: string;
	/** Jam untuk pesan terjadwal; hanya tes yang menggantinya. */
	clock?: () => number;
	/** Siapa yang menyalakannya: systemd, cron, atau lepas. Kosong bila dijalankan langsung. */
	keeper?: string;
}

interface Penonton {
	s: Sambungan;
	/** Sudah menerima potret, jadi siaran boleh lewat. */
	joined: boolean;
	/** Entri terakhir yang dikirim ke sini, untuk menyusul. */
	tip: string | null;
	/** Antreannya penuh: siaran dibuang sampai kosong, lalu dikirim potret baru. */
	behind: boolean;
	/** Bukan orang yang membaca: tidak menandai chatnya sudah dibaca. */
	peek: boolean;
}

interface Anak {
	child: ChildProcess;
	beat: number;
	mb: number;
	/** Sedang disuruh berhenti. */
	closing: boolean;
	asks: Map<number, Tunggu>;
}

/** Siapa yang menunggu jawaban proses chat, dan untuk permintaan mana. */
interface Tunggu {
	s: Sambungan | null;
	re: number | null;
	/** Aman diulang ke proses penggantinya. */
	again?: Extract<KeChat, { t: "open" }>;
}

interface Chat {
	id: string;
	folder: string;
	/** Dikabarkan prosesnya untuk chat baru; sesudahnya letaknya ada di indeks. */
	file: string | null;
	pick: Pilihan;
	running: boolean;
	/** Mulainya kerja yang sedang jalan, untuk hitungan waktu di daftar. */
	since: number | null;
	cut: Cut | null;
	inbox: KotakMasuk;
	live: Hidup | null;
	proc: Anak | null;
	viewers: Map<string, Penonton>;
	/** Pesan untuk proses berikutnya, selagi yang lama menutup diri. */
	outbox: KeChat[];
	idleSince: number;
	deaths: number[];
	saved: string;
}

/** Id chat yang urut waktu (UUID v7). */
export function chatId(now = Date.now()): string {
	const b = randomBytes(16);
	b.writeUIntBE(now, 0, 6);
	b[6] = (b[6]! & 0x0f) | 0x70;
	b[8] = (b[8]! & 0x3f) | 0x80;
	const h = b.toString("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const CHAT_ID = /^[\w-]{1,80}$/;

export class Layanan {
	private readonly o: LayananOptions;
	private readonly s: Services;
	private readonly p: Tempat;
	private readonly rules: Aturan;
	readonly epoch = randomBytes(4).toString("hex");
	readonly started = Date.now();
	private limits: Batas;
	private server: NetServer | null = null;
	readonly devices: DaftarPerangkat;
	private readonly activity: Aktivitas;
	readonly index: Indeks;
	private readonly pairing: Pairing;
	private readonly update: Pembaruan;
	readonly schedules: Jadwal;
	/** Folder yang cabangnya sedang diganti untuk sebuah jadwal. */
	private readonly taking = new Set<string>();
	private readonly checker: Pemeriksa;
	private readonly reminding = new Pengingat();
	/** Jadwal yang berhenti sendiri, dan perangkat yang sudah diberi tahu. */
	private readonly toldPaused = new Map<string, Set<string>>();
	/** Perangkat yang sudah diberi tahu tentang versi yang gagal diperiksa. */
	private readonly told = new Set<string>();
	private readonly marks: OpenChats;
	private readonly conns = new Set<Sambungan>();
	private readonly chats = new Map<string, Chat>();
	/** Pesan mana yang masuk ke chat mana. */
	private readonly refs = new Map<string, string>();
	/** Chat yang sedang memakai giliran, dan yang mengantre. */
	private readonly turns = new Set<string>();
	private readonly queue: string[] = [];
	private timers: NodeJS.Timeout[] = [];
	private n = 0;
	private stopping: Promise<void> | null = null;
	/** Permintaan yang menunggu proses pengganti. */
	private readonly later = new Map<number, Tunggu>();
	private readonly dirty = new Set<string>();
	private dirtyTimer: NodeJS.Timeout | null = null;
	/** Batas harian yang dinaikkan dari kartu berlaku sampai hari itu habis; yang di setelan tidak berubah. */
	private raised: { day: string; limit: number } | null = null;
	/** Pemakaian sejak angka hari ini terakhir dibaca dari akun. */
	private since = 0;
	private lastAccount = "";
	private accountTimer: NodeJS.Timeout | null = null;
	private readonly uploads: Unggahan;
	private lastError: { at: number; code: string } | null = null;
	private held = new Map<string, "server" | "terminal">();
	/** Berkas chat yang disematkan, dari terminal maupun HP. */
	private pins: ReadonlySet<string> = new Set();
	private pinsAt = -1;
	private readonly listings = new Map<string, { at: number; list: Promise<string[]> }>();
	/** Terpanggil sekali saat layanan sebaiknya berhenti supaya versi baru menggantikannya. */
	onUpdate: (() => void) | null = null;

	constructor(o: LayananOptions) {
		this.o = o;
		this.s = o.services;
		this.p = o.paths;
		this.uploads = new Unggahan(o.paths.images);
		this.limits = o.limits;
		this.rules = { ...ATURAN, ...o.rules };
		this.devices = new DaftarPerangkat(o.paths.devices);
		this.marks = new OpenChats(o.services.paths.cache, "server");
		this.update = new Pembaruan({ log: (what, data) => this.log(what, data), env: () => o.program.env });
		this.pairing = new Pairing({
			devices: () => this.devices.all(),
			open: async (id, key, until) => {
				const expires = expiry(until);
				await addKey(keyLine({ id, key, program: program(), ...(expires && { expires }) }));
			},
			shut: (id) => removeKeys([id]),
			join: (d) => this.join(d),
			tell: (to, id, k) => this.pairNews(to, id, k),
			log: (what, data) => this.log(what, data),
			fail: (where, e) => void this.fail(where, e),
			name: () => this.o.name ?? hostname(),
			version: o.version,
		}, this.rules);
		for (const d of [o.paths.dir, o.paths.run, o.paths.chats, o.paths.images, dirname(o.paths.log)]) privateDir(d);
		this.index = new Indeks({ sessions: o.paths.sessions, store: o.paths.index });
		this.index.onChange = (ids) => {
			for (const id of ids) this.touch(id);
		};
		this.index.onError = (e) => this.fail("index", e);
		this.checker = new Pemeriksa(o.program);
		this.schedules = new Jadwal(o.paths.schedules, {
			now: () => o.clock?.() ?? Date.now(),
			send: (s, ref, due, _manual, result) => this.sendScheduled(s, ref, due, result),
			free: (s) => this.scheduleWait(s),
			look: (s) => {
				const cut = new AbortController();
				this.looking.set(s.id, cut);
				return this.checker.run(s.check!.command, this.realFolder(s.folder), s.check!, cut.signal).finally(() => this.looking.get(s.id) === cut && this.looking.delete(s.id));
			},
			halt: (id) => this.looking.get(id)?.abort(),
			custom: () => this.s.isCustom(),
			sent: (ref) => this.refs.get(ref) ?? null,
			tell: (s, what) => this.tellSchedule(s, what),
			fail: (e) => void this.fail("schedule", e),
		});
		this.activity = new Aktivitas({ sessions: o.paths.sessions, store: o.services.paths.activity });
		this.activity.onError = (e) => this.fail("activity", e);
	}

	// --- menyala dan berhenti -------------------------------------------------------------------------------------------

	async start(): Promise<void> {
		this.recover();
		// Kode pairing tidak bertahan melewati layanan yang mati, jadi barisnya pun tidak.
		await removeKeys((id) => id.startsWith("p_")).catch((e) => this.fail("keys", e));
		await this.listen();
		atomicWrite(this.p.running, `${JSON.stringify({ versi: this.o.version, pid: process.pid, folder: dirname(dirname(realpathSync(this.o.program.file))), soket: this.o.socket, sejak: this.started } satisfies Berjalan)}\n`);
		this.held = this.marks.all();
		// Chat yang dituju jadwal harus sudah dikenal sebelum jadwal pertama dilihat.
		let scanned = false;
		void this.index.scan().catch((e) => this.fail("scan", e)).finally(() => (scanned = true));
		// Pesan jadwal yang sudah tersimpan sebelum layanan mati tetap dijalankan, tepat sekali.
		const unread = new Set([...this.chats.values()].flatMap((c) => c.inbox.unread().flatMap((m) => (m.job ? [m.ref] : []))));
		this.schedules.recover((ref) => unread.has(ref));
		for (const c of this.chats.values()) if (c.inbox.unread().some((m) => m.job)) this.ensure(c);
		const every = (ms: number, f: () => void) => {
			const t = setInterval(() => {
				try {
					f();
				} catch (e) {
					this.fail("timer", e);
				}
			}, ms);
			t.unref();
			this.timers.push(t);
		};
		every(this.rules.watch, () => this.watch());
		every(this.rules.scan, () => {
			if (![...this.conns].some((c) => c.device)) return;
			this.reload();
			this.lookHeld();
			this.lookPins();
			void this.index.scan().catch((e) => this.fail("scan", e));
		});
		every(60_000, () => {
			if (this.turns.size) void this.refreshToday();
		});
		every(this.rules.schedule, () => {
			if (scanned && !this.stopping) this.schedules.tick();
		});
		every(3_600_000, () => this.uploads.prune(IMAGE_DAYS));
		every(this.rules.backup, () => void this.backup().catch((e) => this.fail("backup", e)));
		this.uploads.prune(IMAGE_DAYS);
		this.log("start", { versi: this.o.version, pid: process.pid });
	}

	/** Hanya berkas soket milik layanan yang sudah mati yang disingkirkan; pemanggil sudah memegang kuncinya. */
	private listen(): Promise<void> {
		const path = this.o.socket;
		closedDir(dirname(path));
		rmSync(path, { force: true });
		const server = (this.server = createServer({ highWaterMark: 256 * 1024 }, (socket) => {
			if (this.stopping) return socket.destroy();
			const s = new Sambungan(socket, {
				line: (c, line) => this.line(c, line),
				tooLong: (c) => c.send({ t: "error", code: "too_large", text: TEKS[c.lang].say.too_large, retry: false }),
				tooMany: (c, line) => {
					const re = idOf(line);
					c.send({ t: "error", ...(re !== null && { re }), code: "rate", text: TEKS[c.lang].say.rate, retry: true });
				},
				drained: (c) => this.drained(c),
				closed: (c, why) => this.gone(c, why),
			}, this.rules);
			this.conns.add(s);
		}));
		return new Promise((done, fail) => {
			server.once("error", fail);
			// Dibuat tertutup sejak awal: di antara bind dan chmod tidak boleh ada celah.
			const mask = process.umask(0o177);
			try {
				server.listen(path, () => {
					chmodSync(path, 0o600);
					server.off("error", fail);
					server.on("error", (e) => this.fail("socket", e));
					done();
				});
			} finally {
				process.umask(mask);
			}
		});
	}

	private backing = false;

	/** Cadangan harian ke GitHub, di proses sendiri: menyaring dan mengunci chat yang besar tidak boleh menahan HP. */
	private async backup(): Promise<void> {
		if (this.backing || this.stopping) return;
		const { backupDue } = await import("../../cli/src/backup/github.ts");
		if (!backupDue(this.s.paths.dir)) return;
		this.backing = true;
		const { file, execArgv, env } = this.o.program;
		const child = spawn(process.execPath, [...execArgv, file, "backup", "--github", "--scheduled"], { cwd: this.s.paths.dir, stdio: "ignore", env });
		const late = setTimeout(() => child.kill("SIGKILL"), 30 * 60_000);
		late.unref();
		let over = false;
		const end = (result: string) => {
			if (over) return;
			over = true;
			clearTimeout(late);
			this.backing = false;
			this.log("backup", { result });
		};
		child.on("error", () => end("spawn"));
		child.on("exit", (code, signal) => end(code === 0 ? "ok" : `exit ${signal ?? code}`));
	}

	/** Keadaan yang ditinggalkan layanan sebelumnya: giliran yang terpotong ditandai, tidak ada yang diulang. */
	private recover(): void {
		let ids: string[] = [];
		try {
			ids = readdirSync(this.p.chats);
		} catch {}
		for (const id of ids) {
			if (!CHAT_ID.test(id)) continue;
			try {
				const dir = join(this.p.chats, id);
				let v: any = null;
				try {
					v = JSON.parse(readFileSync(join(dir, "hidup.json"), "utf8"));
				} catch {}
				if (!isObject(v) || typeof v.folder !== "string") continue;
				const inbox = new KotakMasuk(dir);
				for (const r of inbox.refs()) this.refs.set(r, id);
				const old = v as any;
				const left = inbox.unread().length > 0;
				if (!old.running && !old.cut && !left && !old.pick) continue;
				const c = this.chat(id, old.folder, inbox);
				c.pick = { ...(isObject(old.pick) ? (old.pick as Pilihan) : {}), ...(old.bypass === true && { mode: "bypass" as const }) };
				if (old.running) c.cut = { at: this.started, why: "restart" };
				else if (isObject(old.cut)) c.cut = old.cut as unknown as Cut;
				if (!this.index.get(id)) this.index.begin(id, old.folder, inbox.unread()[0]?.text ?? "");
				this.save(c);
			} catch (e) {
				this.fail("recover", e);
			}
		}
	}

	/** Semua chat menutup diri dulu. Yang masih bekerja ditandai terputus saat layanan menyala lagi. */
	stop(why: "updating" | "stopping" = "stopping"): Promise<void> {
		return (this.stopping ??= (async () => {
			this.log("stop", { why });
			for (const t of this.timers) clearInterval(t);
			this.checker.stop();
			this.server?.close();
			await this.pairing.stop();
			for (const c of this.conns) {
				if (c.device) c.send({ t: "bye", why });
				c.close("stopping");
			}
			const all = [...this.chats.values()].flatMap((c) => (c.proc ? [{ c, a: c.proc }] : []));
			await Promise.all(all.map(({ c, a }) => new Promise<void>((done) => {
				const late = setTimeout(() => a.child.kill("SIGKILL"), this.rules.stop);
				a.child.once("exit", () => {
					clearTimeout(late);
					done();
				});
				this.quit(c);
			})));
			for (const c of this.chats.values()) this.save(c);
			this.index.save();
			rmSync(this.o.socket, { force: true });
			rmSync(this.p.running, { force: true });
			this.log("stopped", {});
		})());
	}

	// --- log ------------------------------------------------------------------------------------------------------------

	/** Waktu, id, jenis, ukuran, dan kode. Isi pesan, perintah, dan nama berkas tidak pernah masuk ke sini. */
	private log(what: string, data: Record<string, string | number | boolean | null | undefined>): void {
		try {
			try {
				if (statSync(this.p.log).size > LOG_MAX) renameSync(this.p.log, `${this.p.log}.1`);
			} catch {}
			appendFileSync(this.p.log, `${new Date().toISOString()} ${what}${Object.entries(data).map(([k, v]) => ` ${k}=${String(v).replace(/\s+/g, "_").slice(0, 200)}`).join("")}\n`, { mode: 0o600 });
		} catch {}
	}

	/** Galat yang tidak terduga. Tumpukannya masuk ke log umum griphub, bukan ke log layanan. */
	private fail(where: string, e: unknown): string {
		const no = `${Date.now().toString(36)}${(++this.n).toString(36)}`;
		this.lastError = { at: Date.now(), code: `${where}:${(e as NodeJS.ErrnoException)?.code ?? (e as Error)?.name ?? "?"}` };
		this.log("error", { no, where, code: (e as NodeJS.ErrnoException)?.code ?? (e as Error)?.name });
		this.s.log(`server ${no}`, e);
		return no;
	}

	/** Untuk `griphub server status`. */
	status() {
		return {
			versi: this.o.version, pid: process.pid, keeper: this.o.keeper ?? null, sejak: this.started, mb: Math.round(process.memoryUsage.rss() / 1_048_576), limits: this.limits,
			chats: [...this.chats.values()].flatMap((c) => (c.proc ? [{ chat: c.id, mb: c.proc.mb, state: this.stateOf(c), viewers: c.viewers.size }] : [])),
			devices: [...this.conns].flatMap((c) => (c.device ? [{ device: c.device, name: this.devices.get(c.device)?.name ?? "?", since: c.since }] : [])),
			turns: this.turns.size, queue: this.queue.length, error: this.lastError, update: this.update.ready?.version ?? null, updateFailed: this.update.failed?.version ?? null,
		};
	}

	// --- proses chat ----------------------------------------------------------------------------------------------------

	private chat(id: string, folder: string, inbox = new KotakMasuk(join(this.p.chats, id))): Chat {
		let c = this.chats.get(id);
		if (!c) {
			c = { id, folder, file: null, pick: {}, running: false, since: null, cut: null, inbox, live: null, proc: null, viewers: new Map(), outbox: [], idleSince: Date.now(), deaths: [], saved: "" };
			this.chats.set(id, c);
		}
		return c;
	}

	private find(id: string): Chat {
		const c = this.chats.get(id);
		if (c) return c;
		const row = this.index.get(id);
		if (!row || !CHAT_ID.test(id)) throw new Galat("no_chat", "no_chat");
		return this.chat(id, row.folder);
	}

	/** Yang harus selamat dari layanan yang mati: apakah sedang bekerja, pilihannya, dan kapan terputus. */
	private save(c: Chat): void {
		// Bypass ditulis terpisah: versi lama yang membaca berkas ini tidak punya sakelarnya, jadi baginya chat ini bertanya.
		const { mode, ...rest } = c.pick;
		const bypass = mode === "bypass";
		const now = JSON.stringify({ version: HIDUP_VERSION, folder: c.folder, running: c.running, question: c.live?.question ?? null, cut: c.cut, pick: bypass ? rest : c.pick, ...(bypass && { bypass }) });
		if (now === c.saved) return;
		try {
			atomicWrite(join(this.p.chats, c.id, "hidup.json"), `${now}\n`);
			c.saved = now;
		} catch (e) {
			this.fail("hidup", e);
		}
	}

	/**
	 * Mode Bypass dimatikan di server: chat yang memakainya bertanya lagi, juga yang sedang bekerja. Semua proses diberi tahu,
	 * karena jadwal membawa izinnya sendiri dan mode chatnya tidak menyebutnya. Yang tidak memakainya mengabaikan kabar ini.
	 */
	private checkBypass(): void {
		if (readBypass(this.p)) return;
		for (const c of this.chats.values()) {
			if (c.proc) this.tell(c.proc, { t: "no_bypass" });
			else if (c.pick.mode === "bypass") this.noBypass(c);
		}
	}

	/** Pesan jadwal yang tersimpan sejak Bypass masih diizinkan tidak membawanya lagi setelah dimatikan. */
	private lawful(m: Masuk): Masuk {
		return m.job?.perm === "bypass" && !readBypass(this.p) ? { ...m, job: { ...m.job, perm: "ask" } } : m;
	}

	private noBypass(c: Chat): void {
		const { mode: _m, ...rest } = c.pick;
		c.pick = rest;
		this.save(c);
	}

	private ensure(c: Chat): Anak {
		if (c.proc) return c.proc;
		this.makeRoom();
		const { file, args, execArgv, env } = this.o.program;
		const child = fork(file, [...args, "server", "chat"], { cwd: homedir(), execArgv: [...execArgv, "--max-semi-space-size=2"], env, stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "json" });
		const a: Anak = { child, beat: Date.now(), mb: 0, closing: false, asks: new Map() };
		c.proc = a;
		c.live = null;
		c.idleSince = Date.now();
		child.on("message", (m: DariChat) => {
			try {
				this.from(c, a, m);
			} catch (e) {
				this.fail("chat message", e);
			}
		});
		child.on("error", (e) => this.fail("fork", e));
		let over = false;
		const exit = (code: number | null, signal: string | null) => {
			if (over) return;
			over = true;
			this.exited(c, a, code, signal);
		};
		child.on("exit", exit);
		child.once("error", () => child.pid === undefined && exit(null, "spawn"));
		if (c.pick.mode === "bypass" && !readBypass(this.p)) this.noBypass(c);
		const waiting = new Set(c.outbox.flatMap((m) => (m.t === "prompt" ? [m.item.ref] : [])));
		this.tell(a, {
			t: "start", chat: c.id, folder: c.folder, file: this.index.path(c.id), pick: c.pick, left: c.inbox.unread().filter((m) => !waiting.has(m.ref)).map((m) => this.lawful(m)), cut: c.cut,
			mark: randomBytes(3).toString("hex"), lang: this.s.lang, images: this.p.images, daily: this.daily(),
		});
		const asked = new Set(c.outbox.flatMap((m) => (m.t === "open" ? [m.v] : [])));
		if (c.viewers.size) this.tell(a, { t: "watching", on: true });
		for (const m of c.outbox.splice(0)) {
			const x = "n" in m ? this.later.get(m.n) : undefined;
			if (x && "n" in m) {
				this.later.delete(m.n);
				a.asks.set(m.n, x);
			}
			this.tell(a, m.t === "prompt" ? { ...m, item: this.lawful(m.item) } : m);
		}
		// Penonton yang sudah ada menyusul dari entri terakhir yang mereka punya.
		for (const v of c.viewers.values()) if (!asked.has(v.s.id)) this.show(c, v);
		this.log("open", { chat: c.id, pid: child.pid ?? 0 });
		return a;
	}

	private tell(a: Anak, m: KeChat): void {
		if (a.child.connected) a.child.send(m, () => {});
	}

	/** Mengirim ke proses chat, atau ke penggantinya bila yang ini sedang menutup diri. */
	private give(c: Chat, m: KeChat): void {
		const a = this.ensure(c);
		if (a.closing) c.outbox.push(m);
		else this.tell(a, m);
	}

	private quit(c: Chat): void {
		if (!c.proc || c.proc.closing) return;
		c.proc.closing = true;
		this.tell(c.proc, { t: "quit" });
	}

	private idle(c: Chat): boolean {
		return c.proc !== null && !c.proc.closing && c.live !== null && !c.live.running && c.live.question === null && c.live.jobs === 0 && c.live.state !== "queued" && !c.proc.asks.size;
	}

	/** Yang paling lama diam ditutup; yang sedang ditonton hanya bila tidak ada pilihan lain. */
	private makeRoom(): void {
		const open = [...this.chats.values()].filter((c) => c.proc && !c.proc.closing);
		for (let extra = open.length + 1 - this.limits.chats; extra > 0; extra--) {
			const idle = open.filter((c) => this.idle(c)).sort((a, b) => Number(a.viewers.size > 0) - Number(b.viewers.size > 0) || a.idleSince - b.idleSince)[0];
			if (!idle) return;
			this.log("room", { chat: idle.id });
			this.quit(idle);
		}
	}

	private watch(): void {
		const now = Date.now();
		this.expel();
		this.checkBypass();
		// Tanpa penjaga tidak ada yang menyalakannya lagi, jadi pergantian versi menunggu pemiliknya.
		if (this.onUpdate) {
			this.update.look(() => {
				this.told.clear();
				this.tellFailed();
			});
			this.settled();
		}
		for (const c of this.chats.values()) {
			const a = c.proc;
			if (!a) continue;
			if (now - a.beat > this.rules.stuck) {
				this.log("stuck", { chat: c.id });
				a.child.kill("SIGKILL");
			} else if (!c.viewers.size && this.idle(c) && now - c.idleSince > this.limits.idle * 60_000) this.quit(c);
		}
		if (this.raised && this.raised.day !== wibDay(now)) {
			this.raised = null;
			this.spread({ t: "daily", limit: this.daily() });
		}
	}

	private exited(c: Chat, a: Anak, code: number | null, signal: string | null): void {
		if (c.proc !== a) return;
		c.proc = null;
		this.log("exit", { chat: c.id, code, signal, asked: a.closing });
		this.release(c.id);
		const dying = c.deaths.filter((t) => Date.now() - t < 60_000).length + (a.closing ? 0 : 1);
		for (const [n, x] of a.asks) {
			if (!x.again || dying >= 3 || this.stopping || !c.viewers.has(x.again.v)) continue;
			// Chat yang sedang dibuka saat prosesnya mati: penggantinya yang menjawab.
			a.asks.delete(n);
			this.later.set(n, x);
			c.outbox.push(x.again);
		}
		for (const x of a.asks.values()) x.s?.send({ t: "error", ...(x.re !== null && { re: x.re }), chat: c.id, code: "crashed", text: TEKS[x.s.lang].say.crashed, retry: true });
		for (const v of c.viewers.values()) v.joined = false;
		if (a.closing) {
			// Disuruh berhenti: `running` hanya masih benar bila layanannya ikut berhenti.
			if (this.stopping) return;
		} else {
			const now = Date.now();
			c.deaths = [...c.deaths.filter((t) => now - t < 60_000), now];
			// Pesan yang sudah tersimpan tetapi belum sempat dibaca juga menunggu Lanjutkan.
			// Pesan jadwal yang belum dibaca agent dicoba lagi; yang sudah, hasilnya terputus.
			const jobs = c.inbox.unread().filter((m) => m.job);
			for (const r of c.inbox.refs()) if (!jobs.some((m) => m.ref === r)) this.schedules.result(r, "cut");
			if (c.deaths.length >= 3) for (const m of jobs) {
				this.schedules.result(m.ref, "failed", { id: TEKS.id.say.crashing, en: TEKS.en.say.crashing });
				c.inbox.stage(m.ref, "returned");
				this.refs.delete(m.ref);
			}
			if (c.running || (!c.cut && c.inbox.unread().some((m) => !m.job) && !c.outbox.some((m) => m.t === "prompt"))) c.cut = { at: now, why: "crash" };
			c.running = false;
			this.lastError = { at: now, code: `chat:${signal ?? code}` };
		}
		c.live = null;
		this.save(c);
		const path = this.index.path(c.id) ?? c.file;
		if (path) this.index.refresh(path);
		this.touch(c.id);
		if (c.outbox.length || (!a.closing && c.inbox.unread().some((m) => m.job))) this.ensure(c);
		else if (!a.closing && c.viewers.size) {
			if (c.deaths.length < 3) this.ensure(c);
			else {
				for (const v of c.viewers.values()) v.s.send({ t: "error", chat: c.id, code: "crashed", text: TEKS[v.s.lang].say.crashing, retry: true });
				c.viewers.clear();
			}
		}
		this.settled();
	}

	/** Mengirim isi chat ke satu penonton, mulai dari yang belum ia punya. */
	private show(c: Chat, v: Penonton, re: number | null = null, o: { after?: string | undefined; limit?: number | undefined } = { after: v.tip ?? undefined }): void {
		const n = ++this.n;
		v.behind = false;
		v.joined = false;
		const m: Extract<KeChat, { t: "open" }> = { t: "open", v: v.s.id, lang: v.s.lang, n, ...(o.after !== undefined && { after: o.after }), ...(o.limit !== undefined && { limit: o.limit }) };
		this.ask(c, m, { s: re === null ? null : v.s, re, again: m });
	}

	/** Mengirim permintaan yang akan dijawab prosesnya. */
	private ask(c: Chat, m: Extract<KeChat, { n: number; t: "open" | "ask" | "limit" }>, who: Tunggu): void {
		const a = this.ensure(c);
		(a.closing ? this.later : a.asks).set(m.n, who);
		if (a.closing) c.outbox.push(m);
		else this.tell(a, m);
	}

	private pending(a: Anak, n: number) {
		const x = a.asks.get(n);
		a.asks.delete(n);
		return x;
	}

	private from(c: Chat, a: Anak, m: DariChat): void {
		a.beat = Date.now();
		switch (m.t) {
			case "ready":
				return;
			case "beat":
				a.mb = m.mb;
				return;
			case "join": {
				const v = c.viewers.get(m.v);
				if (v) v.joined = true;
				return;
			}
			case "to": {
				const v = c.viewers.get(m.v);
				if (v) this.deliver(c, v, m.m);
				return;
			}
			case "out":
				for (const v of c.viewers.values()) {
					if (!v.joined || v.behind || (m.lang !== null && m.lang !== v.s.lang)) continue;
					if (v.s.waiting > this.rules.outgoing) {
						// Lebih murah mengirim potret baru daripada menumpuk yang sudah basi.
						v.behind = true;
						v.s.tellEmpty = true;
						this.log("behind", { chat: c.id, device: v.s.device, bytes: v.s.waiting });
					} else this.deliver(c, v, m.m);
				}
				return;
			case "ok": {
				const x = this.pending(a, m.n);
				if (x?.s && x.re !== null) x.s.reply(x.re, m.data);
				return;
			}
			case "fail": {
				const x = this.pending(a, m.n);
				if (x?.s) this.error(x.s, x.re, m.code, m.text, m.extra, c.id);
				return;
			}
			case "stage":
				c.inbox.stage(m.ref, m.stage, m.e);
				if (m.stage === "returned") {
					this.refs.delete(m.ref);
					this.schedules.result(m.ref, "stopped");
				}
				for (const s of this.conns) if (s.device) s.send({ t: "prompt.ack", chat: c.id, ref: m.ref, stage: m.stage, ...(m.e && { e: m.e }), ...(m.text && { text: m.text }) });
				return;
			case "keep":
				if (c.inbox.get(m.item.ref)?.stage !== "saved") c.inbox.add(m.item);
				this.refs.set(m.item.ref, c.id);
				return;
			case "want":
				if (this.turns.size < this.limits.turns) {
					this.turns.add(c.id);
					return this.tell(a, { t: "go" });
				}
				if (!this.queue.includes(c.id)) this.queue.push(c.id);
				return this.places();
			case "taken":
				this.turns.add(c.id);
				return;
			case "free":
				return this.release(c.id);
			case "live": {
				const was = c.live;
				c.live = m.live;
				c.pick = m.live.pick;
				c.cut = m.live.cut;
				c.running = m.live.running;
				c.since = m.live.running ? (c.since ?? Date.now()) : null;
				if (m.live.running || m.live.question) c.idleSince = Date.now();
				else if (was?.running) c.idleSince = Date.now();
				this.save(c);
				this.touch(c.id);
				if (was?.running && !m.live.running) this.settled();
				return;
			}
			case "file":
				c.file = m.path;
				return;
			case "changed": {
				c.idleSince = Date.now();
				const path = this.index.path(c.id) ?? c.file;
				if (path) this.index.refresh(path);
				for (const v of c.viewers.values()) if (v.s.device && !v.peek) this.index.saw(c.id, v.s.device);
				return this.touch(c.id);
			}
			case "made": {
				const id = this.index.refresh(m.path);
				if (id) this.touch(id);
				return;
			}
			case "job":
				this.log("schedule", { chat: c.id, over: m.over });
				return this.schedules.result(m.ref, m.over, m.text, { ...(m.ms !== undefined && { ms: m.ms }), ...(m.refused && { refused: m.refused }), ...(m.stalled && { stalled: m.stalled }) });
			case "job.cost":
				return this.schedules.cost(m.ref, m.credits);
			case "spent": {
				this.since += m.credits;
				const at = Date.now();
				for (const other of this.chats.values()) if (other !== c && other.proc) this.tell(other.proc, { t: "outside", credits: m.credits, at });
				return this.account();
			}
			case "daily":
				this.raised = { day: wibDay(Date.now()), limit: m.limit };
				this.spread({ t: "daily", limit: m.limit }, c);
				return this.account();
		}
	}

	private deliver(c: Chat, v: Penonton, m: Isi): void {
		if (m.t === "entry") v.tip = m.e;
		else if (m.t === "reset") v.tip = m.tip;
		v.s.send({ ...m, chat: c.id });
	}

	private drained(s: Sambungan): void {
		for (const c of this.chats.values()) {
			const v = c.viewers.get(s.id);
			if (v?.behind) this.show(c, v);
		}
	}

	private spread(m: KeChat, but?: Chat): void {
		for (const c of this.chats.values()) if (c !== but && c.proc) this.tell(c.proc, m);
	}

	// --- giliran --------------------------------------------------------------------------------------------------------

	private release(id: string): void {
		if (this.stopping) return;
		this.turns.delete(id);
		const i = this.queue.indexOf(id);
		if (i >= 0) this.queue.splice(i, 1);
		while (this.turns.size < this.limits.turns && this.queue.length) {
			const next = this.chats.get(this.queue.shift()!);
			if (!next?.proc) continue;
			this.turns.add(next.id);
			this.tell(next.proc, { t: "go" });
		}
		this.places();
	}

	private places(): void {
		for (const [i, id] of this.queue.entries()) {
			const a = this.chats.get(id)?.proc;
			if (a) this.tell(a, { t: "place", n: i + 1 });
		}
	}

	/** Tidak ada giliran, antrean, atau kerja latar di chat mana pun. */
	get quiet(): boolean {
		return !this.turns.size && !this.queue.length && ![...this.chats.values()].some((c) => c.live?.running || c.live?.question || (c.live?.jobs ?? 0) > 0);
	}

	private settled(): void {
		if (!this.onUpdate || !this.update.ready || !this.quiet || this.pairing.open || !this.update.take()) return;
		const f = this.onUpdate;
		this.onUpdate = null;
		f();
	}

	/** Versi baru yang gagal diperiksa dikabarkan sekali ke setiap HP. */
	private tellFailed(): void {
		const v = this.update.failed;
		if (!v) return this.told.clear();
		for (const s of this.conns) {
			if (!s.device || this.told.has(s.device)) continue;
			this.told.add(s.device);
			s.send({ t: "notice", code: "update_failed", text: TEKS[s.lang].say.update_failed(v.version) });
		}
	}

	// --- kredit bersama -------------------------------------------------------------------------------------------------

	private daily(): number {
		return this.raised && this.raised.day === wibDay(Date.now()) ? this.raised.limit : this.s.settings.dailyLimit;
	}

	private async refreshToday(): Promise<void> {
		const before = this.since;
		try {
			await Promise.all([this.s.account.refreshToday(30_000), this.s.account.refresh(30_000)]);
			this.since = Math.max(0, this.since - before);
			this.account();
		} catch (e) {
			if (!(e instanceof RouterFailure)) this.fail("account", e);
		}
	}

	private accountNow(): Server<"account"> {
		const a = this.s.account.snapshot();
		const today = a.today?.day === wibDay(Date.now()) ? a.today.credits : 0;
		return { t: "account", balance: a.account ? a.account.balance - this.since : null, today: Math.max(0, today + this.since), daily: this.daily(), ...(!this.s.isCustom() && { brake: this.s.settings.askCostly }), ...(a.account && { at: Math.round(a.account.fetchedAt) }) };
	}

	/** Biaya berubah setiap permintaan; HP cukup diberi tahu dua kali sedetik. */
	private account(): void {
		this.accountTimer ??= setTimeout(() => {
			this.accountTimer = null;
			const m = this.accountNow();
			const now = JSON.stringify(m);
			if (now === this.lastAccount) return;
			this.lastAccount = now;
			for (const s of this.conns) if (s.device) s.send(m);
		}, 500);
		this.accountTimer.unref();
	}

	/** Kunci atau setelan yang diubah lewat terminal. */
	private reload(): void {
		const before = this.daily();
		const r = this.s.reload();
		if (!r.key && !r.settings) return;
		this.spread({ t: "reload" });
		if (this.daily() !== before) this.spread({ t: "daily", limit: this.daily() });
		if (r.key) void this.refreshToday();
		this.account();
	}

	// --- baris daftar chat ----------------------------------------------------------------------------------------------

	private lookHeld(): void {
		const now = this.marks.all();
		const mine = (m: Map<string, string>) => new Set([...m].filter(([, by]) => by === "terminal").map(([f]) => f));
		const [a, b] = [mine(this.held), mine(now)];
		this.held = now;
		for (const f of new Set([...a, ...b])) {
			if (a.has(f) === b.has(f)) continue;
			for (const r of this.index.list({ limit: 1e9 }).rows) if (this.index.path(r.id) === f) this.touch(r.id);
		}
	}

	/** Sematan bisa berubah lewat terminal. */
	private lookPins(): void {
		let at = 0;
		try {
			at = statSync(marksStore(this.s.paths.dir).file).mtimeMs;
		} catch {}
		if (at === this.pinsAt) return;
		this.pinsAt = at;
		const old = this.pins;
		this.pins = new Set(readMarks(this.s.paths.dir).pinned);
		for (const r of this.index.list({ limit: 1e9 }).rows) if (r.file && old.has(basename(r.file)) !== this.pins.has(basename(r.file))) this.touch(r.id);
	}

	private stateOf(c: Chat | undefined, id = c?.id): ChatRow["state"] {
		const path = id ? this.index.path(id) : null;
		const live = c?.live;
		if (live && live.state !== "idle") return live.state;
		if (path && this.held.get(path) === "terminal") return "terminal";
		return c && (c.cut || (!c.proc && c.inbox.unread().length)) ? "cut" : "done";
	}

	private row(r: Baris, s: Sambungan): ChatRow {
		const c = this.chats.get(r.id);
		const live = c?.live;
		const state = this.stateOf(c, r.id);
		const line = live && live.state !== "idle" ? live.line[s.lang] : this.index.line(r.id);
		const branch = gitBranch(r.folder);
		const watching = c?.viewers.get(s.id)?.peek === false;
		return {
			chat: r.id, title: (r.title || TEKS[s.lang].untitled).slice(0, 1_000), folder: r.folder, state, at: Math.max(0, Math.round(r.at)),
			...(branch && { branch }), ...(line && { line }), ...(r.tip && { tip: r.tip }), ...(!watching && s.device && this.index.unread(r, s.device) && { unread: true }), ...(r.archived && { archived: true }),
			...(r.file && this.pins.has(basename(r.file)) && { pinned: true }), ...(s.device && r.muted?.[s.device] && { muted: true }), ...(state === "done" && live?.over && { over: live.over }), messages: r.messages, ...(c?.since && { since: c.since }),
		};
	}

	/** Baris ini berubah; dikabarkan bersama perubahan lain yang datang berdekatan. */
	private touch(id: string): void {
		this.dirty.add(id);
		this.dirtyTimer ??= setTimeout(() => {
			this.dirtyTimer = null;
			const ids = [...this.dirty];
			this.dirty.clear();
			for (const s of this.conns) {
				if (!s.device) continue;
				for (const one of ids) {
					const r = this.index.get(one);
					s.send(r ? { t: "chat.meta", row: this.row(r, s) } : { t: "chat.gone", chat: one });
				}
			}
		}, 80);
		this.dirtyTimer.unref();
	}

	private list(s: Sambungan, m: Partial<Phone<"chats.list">> = {}) {
		const { rows, more, next } = this.index.list({ q: m.q, folder: m.folder, archived: m.archived, after: m.after, limit: m.limit }, this.pins);
		return { rows: rows.map((r) => this.row(r, s)), more, ...(next && { next }) };
	}

	// --- pesan dari HP --------------------------------------------------------------------------------------------------

	private error(s: Sambungan, re: number | null, code: Code, text: string, extra: Record<string, unknown> = {}, chat?: string): void {
		const { kind, ...data } = extra;
		const retry = new Set<Code>(["rate", "in_terminal", "running", "changed", "folder_busy", "plan_old", "login", "router", "crashed", "disk", "internal"]).has(code);
		s.send({ t: "error", ...(re !== null && { re }), ...(chat && { chat }), code, text, retry, ...(typeof kind === "string" && { kind }), ...(Object.keys(data).length && { data }) });
	}

	private line(s: Sambungan, line: string): void {
		const at = performance.now();
		if (s.lines === 1 && line.startsWith('{"t":"bridge"')) {
			// Ditulis jembatan sebelum satu huruf pun dari HP diteruskan, jadi HP tidak bisa mengaku sebagai yang lain.
			try {
				const v = JSON.parse(line);
				s.claims = { ...(typeof v.device === "string" && { device: v.device }), ...(typeof v.pairing === "string" && { pairing: v.pairing }) };
			} catch {}
			return;
		}
		if (s.lines === 1 && line.startsWith('{"t":"admin"')) return void this.admin(s, line);
		if (!s.claims) return s.close("no bridge");
		let m: FromPhone;
		try {
			m = readPhone(line);
		} catch (e) {
			const re = idOf(line);
			this.log("bad", { device: s.device, at: e instanceof BadShape ? e.at : "json", bytes: line.length });
			this.error(s, re, "bad_message", TEKS[s.lang].say.bad_message);
			// Yang belum dikenal tidak diberi kesempatan mencoba-coba.
			if (!s.device && !s.pairing) s.close("no hello");
			return;
		}
		const re = "id" in m ? m.id : null;
		// Sambungan pairing hanya mengenal pesan pairing, dan perangkat biasa tidak pernah bisa memakainya.
		const pairs = m.t === "pair.hello" || m.t === "pair.reveal" || m.t === "pair.same";
		if (pairs ? !s.claims.pairing : !s.device && m.t !== "hello" && !(s.pairing && (m.t === "ping" || m.t === "pong"))) return s.close("no hello");
		let code: string | null = null;
		try {
			this.handle(s, m);
		} catch (e) {
			const f = this.fault(e, s.lang);
			code = f.code;
			this.error(s, re, f.code, f.text, f.extra, "chat" in m && typeof m.chat === "string" ? m.chat : undefined);
		}
		if (m.t !== "ping" && m.t !== "pong") this.log("in", { device: s.device, t: m.t, ...("chat" in m && typeof m.chat === "string" && { chat: m.chat }), bytes: line.length, ms: Math.round(performance.now() - at), ...(code && { code }) });
	}

	private fault(e: unknown, lang: Lang): { code: Code; text: string; extra?: Record<string, unknown> } {
		if (e instanceof Galat) return { code: e.code, text: e.say(lang), extra: e.extra };
		if (e instanceof HpError) return { code: e.code, text: e.message, extra: e.extra };
		if (e instanceof RouterFailure) return { code: e.info.kind === "invalid_key" ? "login" : "router", text: hpErrorText(e.info, "", lang), extra: { kind: e.info.kind } };
		if (["ENOSPC", "EDQUOT"].includes((e as NodeJS.ErrnoException)?.code ?? "")) return { code: "disk", text: TEKS[lang].say.disk };
		return { code: "internal", text: TEKS[lang].say.internal(this.fail("request", e)) };
	}

	/** Pekerjaan yang jawabannya menyusul. */
	private async after(s: Sambungan, re: number, work: () => Promise<unknown>): Promise<void> {
		try {
			s.reply(re, await work());
		} catch (e) {
			const f = this.fault(e, s.lang);
			this.error(s, re, f.code, f.text, f.extra);
		}
	}

	private handle(s: Sambungan, m: FromPhone): void {
		if (OURS.has(m.t)) return this.pass(s, m as Phone<ChatKind>);
		switch (m.t) {
			case "hello":
				return this.hello(s, m);
			case "ping":
				return s.reply(m.id, undefined);
			case "pong":
				return;
			case "chats.list":
				return s.reply(m.id, this.list(s, m));
			case "chat.new":
				return this.create(s, m);
			case "chat.open": {
				const c = this.find(m.chat);
				this.needsBody(c);
				if (!c.proc) c.deaths = [];
				this.ensure(c);
				const v: Penonton = { s, joined: false, tip: null, behind: false, peek: m.peek === true };
				c.viewers.set(s.id, v);
				this.give(c, { t: "watching", on: true });
				this.show(c, v, m.id, { after: m.after, limit: m.limit });
				if (!v.peek) this.index.saw(c.id, s.device!);
				return this.touch(c.id);
			}
			case "chat.close": {
				const c = this.chats.get(m.chat);
				if (c) this.unwatch(c, s);
				return s.reply(m.id, undefined);
			}
			case "prompt":
				return this.prompt(s, m, { ref: m.ref, text: m.text, how: m.how, ...(m.images?.length && { images: m.images }), ...(m.files?.length && { files: m.files }) });
			case "chat.continue":
				return this.prompt(s, m, { ref: m.ref, text: "", how: "steer", resume: true });
			case "limits.set":
				return this.setLimits(s, m);
			case "chat.archive":
				this.find(m.chat);
				this.index.archive(m.chat, m.on);
				this.touch(m.chat);
				return s.reply(m.id, undefined);
			case "chat.delete":
				return void this.after(s, m.id, () => this.erase(m.chat));
			case "chat.mark":
				return void this.after(s, m.id, () => this.mark(s, m));
			case "files":
				return void this.after(s, m.id, () => this.files(m));
			case "agent.kinds":
				return s.reply(m.id, this.kinds(m.chat !== undefined || m.folder !== undefined ? this.folderFor(m) : null, s.lang));
			case "agent.save":
				return void this.after(s, m.id, () => this.saveKind(m, s.lang));
			case "agent.erase":
				return void this.after(s, m.id, async () => {
					const folder = m.folder === undefined ? null : this.folderFor(m);
					if (!(await kindGuard(() => dropKind(this.s, kindPlace(folder), m.kind)))) throw new Galat("no_chat", "kind_gone");
					return this.kinds(folder, s.lang);
				});
			case "folders":
				return s.reply(m.id, this.folders(m));
			case "modes":
				return s.reply(m.id, { bypass: readBypass(this.p) });
			case "schedules": {
				if (m.chat !== undefined) this.find(m.chat);
				return s.reply(m.id, this.scheduleList(m.chat, s.lang, !olderThan(s.app, CHECK_APP)));
			}
			case "schedule.save": {
				const { t: _t, id, sched, ...draft } = m;
				return void this.after(s, id, async () => ({ item: await this.saveSchedule(draft, s.lang, sched) }));
			}
			case "schedule.do":
				return void this.after(s, m.id, () => this.doSchedule(m.sched, m.do, s.lang));
			case "schedule.history":
				return s.reply(m.id, this.scheduleHistory(m.sched, s.lang));
			case "schedule.allow":
				return s.reply(m.id, { item: this.scheduleRow(this.schedules.allow(m.sched, m.rule), s.lang) });
			case "suggest":
				return void this.after(s, m.id, async () => {
					if (m.to !== undefined) {
						if (!VALID.suggest(m.to) || (!["session", "cheapest", "off"].includes(m.to) && !allModels(this.s).some((x) => x.id === m.to))) throw new Galat("bad_message", "bad_message");
						this.s.settings = await saveSettings(this.s.paths.settings, { suggest: m.to });
						this.spread({ t: "reload" });
					}
					return { now: this.s.settings.suggest };
				});
			case "reminders":
				return void this.after(s, m.id, () => this.reminders());
			case "reminder.save":
				return void this.after(s, m.id, async () => {
					if (m.chat !== undefined) this.find(m.chat);
					try {
						return { item: this.reminder(await saveReminder(this.s.paths.dir, { text: m.text, chat: m.chat, when: m.when }, "you", m.remind, this.now())) };
					} catch (e) {
						if (!(e instanceof ReminderError)) throw e;
						throw new Galat("choice", ({ no_text: "no_reminder_text", bad_when: "bad_when", past: "past", far: "far", many: "many_reminders", gone: "no_reminder" } as const)[e.why]);
					}
				});
			case "reminder.remove":
				return void this.after(s, m.id, () => removeReminder(this.s.paths.dir, m.remind));
			case "models":
				return void this.after(s, m.id, () => this.models(s.lang));
			case "account":
				return void this.after(s, m.id, async () => {
					await this.refreshToday();
					const { t: _t, ...now } = this.accountNow();
					const a = this.s.account.snapshot().account;
					return { ...now, login: this.s.key() !== undefined, ...(a && { tier: a.tier ?? null, batches: a.batches.filter((b) => b.remaining > 0).slice(0, 10).map((b) => ({ left: b.remaining, expires: b.expiresAt ?? null })) }) };
				});
			case "activity":
				return void this.after(s, m.id, () => this.active(m));
			case "activity.day":
				return void this.after(s, m.id, () => this.activeDay(s, m));
			case "blob.put":
				return void this.after(s, m.id, () => this.uploads.put(m));
			case "devices":
				return s.reply(m.id, { devices: this.devices.all().map((d) => ({ id: d.id, name: d.name, made: d.made, last: d.last, here: d.id === s.device, online: [...this.conns].some((c) => c.device === d.id) })) });
			case "device.remove":
				return void this.after(s, m.id, async () => {
					if (!(await this.revoke(m.device))) throw new Galat("closed", "no_device");
				});
			case "pair.start":
				return void this.after(s, m.id, async () => ({ ...(await this.pairing.start({ device: s.device! }, m.host)), nama: this.o.name ?? hostname() }));
			case "pair.approve":
				this.pairing.approve({ device: s.device! }, m.pairing, m.ok);
				return s.reply(m.id, undefined);
			case "pair.hello":
			case "pair.reveal":
			case "pair.same":
				return this.pairing.phone(s, m);
			case "notify":
				throw new Galat("unsupported", "unsupported");
			default:
				throw new Galat("bad_message", "bad_message");
		}
	}

	private hello(s: Sambungan, m: Phone<"hello">): void {
		s.lang = m.lang;
		s.app = m.app;
		if (s.device) throw new Galat("bad_message", "bad_message");
		const d = s.claims?.device ? this.devices.get(s.claims.device) : null;
		if (!d) {
			this.error(s, m.id, "revoked", TEKS[m.lang].say.revoked);
			return s.close("revoked");
		}
		if (m.v !== HP_VERSION || olderThan(m.app, MIN_APP)) {
			this.error(s, m.id, "version", TEKS[m.lang].say.version, { v: HP_VERSION, minApp: MIN_APP });
			return s.close("version");
		}
		// Sambungan lama perangkat ini mungkin sudah mati tanpa pamit; yang baru selalu menang.
		for (const old of this.conns) {
			if (old === s || old.device !== d.id) continue;
			old.send({ t: "bye", why: "replaced" });
			old.close("replaced");
			this.leave(old);
		}
		s.device = d.id;
		void this.devices.saw(d.id).catch((e) => this.fail("devices", e));
		this.reload();
		s.send({ t: "welcome", re: m.id, v: HP_VERSION, versi: this.o.version, epoch: this.epoch, nama: this.o.name ?? hostname(), device: d.id, lang: m.lang, can: [...SERVER_CAN], minApp: MIN_APP, now: Date.now() });
		this.lookPins();
		s.send({ t: "chats", ...this.list(s) });
		s.send(this.accountNow());
		this.tellFailed();
		this.tellPaused(s);
		for (const p of this.pairing.waiting(d.id)) s.send({ t: "pair.ask", ...p });
		this.lookHeld();
		void this.index.scan().catch((e) => this.fail("scan", e));
		if (this.s.key()) void this.refreshToday();
	}

	/** Perintah di server ini (`griphub server status`, `griphub perangkat`), lewat baris pertama soketnya. */
	private async admin(s: Sambungan, line: string): Promise<void> {
		try {
			const m = JSON.parse(line);
			if (m.do === "status") s.send({ t: "admin", ok: true, data: this.status() });
			else if (m.do === "limits") {
				this.limits = readLimits(this.p);
				this.checkBypass();
				this.release("");
				s.send({ t: "admin", ok: true, data: this.limits });
			} else if (m.do === "schedules") {
				s.lang = m.lang === "en" ? "en" : "id";
				try {
					s.send({ t: "admin", ok: true, data: m.save ? await this.saveSchedule(m.save, s.lang, m.sched, m.dry === true) : m.act ? await this.doSchedule(String(m.sched), m.act, s.lang) : m.history ? this.scheduleHistory(String(m.history), s.lang) : this.scheduleList(m.chat, s.lang) });
				} catch (e) {
					s.send({ t: "admin", ok: false, text: this.fault(e, s.lang).text });
				}
			} else if (m.do === "pair") return await this.pairHere(s, m);
			else if (m.do === "revoke") s.send({ t: "admin", ok: await this.revoke(String(m.device)) });
			else s.send({ t: "admin", ok: false });
		} catch (e) {
			this.fail("admin", e);
			s.send({ t: "admin", ok: false });
		}
		s.close("admin");
	}

	/** `griphub hp`: sambungannya tetap terbuka selama kodenya berlaku. Terminal yang ditutup membatalkan kodenya. */
	private async pairHere(s: Sambungan, m: { host?: unknown; lang?: unknown }): Promise<void> {
		s.lang = m.lang === "en" ? "en" : "id";
		const by: Pemulai = { terminal: s };
		let id = "";
		s.local = (line) => {
			try {
				const v = JSON.parse(line);
				if (id && typeof v.ok === "boolean") this.pairing.approve(by, id, v.ok);
			} catch (e) {
				if (!(e instanceof Galat)) this.fail("admin", e);
			}
		};
		try {
			const data = await this.pairing.start(by, String(m.host));
			id = data.pairing;
			s.send({ t: "admin", ok: true, data: { ...data, nama: this.o.name ?? hostname() } });
		} catch (e) {
			s.send({ t: "admin", ok: false, text: this.fault(e, s.lang).text });
			s.close("admin");
		}
	}

	private pairNews(to: Pemulai, pairing: string, k: Kabar): void {
		if ("terminal" in to) {
			to.terminal.send({ t: "pair", ...k });
			if (k.stage === "over") to.terminal.close("admin");
			return;
		}
		for (const s of this.conns) {
			if (s.device !== to.device) continue;
			if (k.stage === "ask") s.send({ t: "pair.ask", pairing, name: k.name, words: k.words });
			else if (k.stage === "over") s.send({ t: "pair.over", pairing, ok: k.why === "ok", why: k.why, ...(k.name && { name: k.name }) });
		}
	}

	/** Perangkat baru yang sudah disetujui dua sisi. Daftarnya dulu, baru kuncinya: kunci tanpa daftar tidak pernah ada. */
	private async join(d: { name: string; key: string }): Promise<Perangkat> {
		// Kunci yang sama pernah terdaftar: sshd memakai baris pertama yang cocok, jadi yang lama harus pergi dulu.
		for (const old of this.devices.all()) if (old.key === d.key) await this.revoke(old.id);
		const made: Perangkat = { id: newId("d"), name: d.name, key: d.key, made: Date.now(), last: null };
		await this.devices.add(made);
		try {
			await addKey(keyLine({ id: made.id, key: made.key, program: program() }));
		} catch (e) {
			await this.devices.remove(made.id);
			throw e;
		}
		// Semua HP yang tersambung tahu ada yang baru. Yang tidak dikenali pemiliknya bisa langsung dicabut.
		for (const s of this.conns) if (s.device) s.send({ t: "notice", code: "device_added", text: TEKS[s.lang].say.device_added(made.name) });
		return made;
	}

	/**
	 * Mencabut satu perangkat. Daftarnya diubah lebih dulu, jadi sambungan baru ditolak walau barisnya di
	 * authorized_keys belum sempat dihapus; lalu sambungan yang hidup ditutup dari sisi ini.
	 */
	async revoke(id: string): Promise<boolean> {
		const found = await this.devices.remove(id);
		this.expel();
		this.pairing.revoked(id);
		await removeKeys([id]);
		if (found) {
			this.index.forget(id);
			this.log("revoke", { device: id });
		}
		return found;
	}

	/** Sambungan milik perangkat yang tidak ada lagi di daftar, dari mana pun ia dicabut. */
	private expel(): void {
		if (![...this.conns].some((c) => c.device)) return;
		const known = new Set(this.devices.all().map((d) => d.id));
		for (const c of this.conns) {
			if (!c.device || known.has(c.device)) continue;
			c.send({ t: "bye", why: "revoked", text: TEKS[c.lang].say.revoked });
			c.close("revoked");
			this.leave(c);
		}
	}

	private leave(s: Sambungan): void {
		for (const c of this.chats.values()) this.unwatch(c, s);
	}

	private unwatch(c: Chat, s: Sambungan): void {
		const v = c.viewers.get(s.id);
		if (!v) return;
		c.viewers.delete(s.id);
		if (s.device && !v.peek) this.index.saw(c.id, s.device);
		c.idleSince = Date.now();
		if (!c.viewers.size && c.proc) this.tell(c.proc, { t: "watching", on: false });
	}

	private gone(s: Sambungan, why: string): void {
		this.conns.delete(s);
		this.leave(s);
		this.pairing.closed(s);
		this.log("closed", { device: s.device, why, ms: Date.now() - s.since });
	}

	/** Diteruskan ke proses chatnya; jawabannya datang dari sana. */
	private pass(s: Sambungan, m: Phone<ChatKind>): void {
		const c = this.find(m.chat);
		this.needsBody(c);
		const d = this.devices.get(s.device!);
		this.ask(c, { t: "ask", n: ++this.n, by: { device: s.device!, name: d?.name ?? "?" }, lang: s.lang, m, ...(m.t === "shell" && { allowed: readShell(this.p) }), ...(m.t === "set" && m.mode === "bypass" && { allowed: readBypass(this.p) }) }, { s, re: m.id });
	}

	/** Chat yang berkasnya dihapus di luar, dan tidak punya pesan yang menunggu, sudah tidak ada. */
	private needsBody(c: Chat): void {
		const path = this.index.path(c.id);
		if (path && !existsSync(path) && !c.proc) {
			void this.index.scan();
			throw new Galat("no_chat", "no_chat");
		}
	}

	// --- pesan pengguna -------------------------------------------------------------------------------------------------

	/** Yang bisa ditolak ditolak di sini, sebelum pesannya dinyatakan tersimpan. */
	private check(text: string, images: { sha: string }[] | undefined, files?: { sha: string }[]): void {
		const key = this.s.key();
		if (!key) {
			this.reload();
			if (!this.s.key()) throw new Galat("login", (l) => TEKS[l].error.noKey);
		} else if (text.includes(key)) throw new Galat("not_allowed", "key");
		if (text.trimStart().startsWith("!")) throw new Galat("not_allowed", "shell");
		for (const i of images ?? []) if (!existsSync(join(this.p.images, i.sha))) throw new Galat("bad_message", "image", { sha: i.sha });
		for (const f of files ?? []) if (!existsSync(join(this.p.images, f.sha))) throw new Galat("bad_message", "file", { sha: f.sha });
	}

	/**
	 * Chat ini sedang bekerja, atau pesannya sudah diterima dan akan dikerjakan tanpa menunggu siapa pun: prosesnya baru dibuka,
	 * atau gilirannya masih mengantre. Pesan yang menunggu Lanjutkan tidak dihitung, karena bisa saja tidak pernah dilanjutkan.
	 */
	private working(c: Chat): boolean {
		return c.live?.running === true || c.inbox.unread().some((m) => m.job || (c.proc !== null && !c.cut));
	}

	/** Dua agent di folder yang sama bisa saling menimpa, jadi itu ditanyakan dulu. */
	private checkFolder(folder: string, me: string | null, shared: boolean | undefined): void {
		if (shared) return;
		const other = [...this.chats.values()].find((c) => c.id !== me && c.folder === folder && this.working(c));
		if (other) throw new Galat("folder_busy", "folder_busy", { chat: other.id, title: this.index.get(other.id)?.title ?? "" });
	}

	private saved(s: Sambungan, re: number, chat: string, ref: string, known?: { stage: "saved" | "read" | "returned"; e?: string }): void {
		s.send({ t: "prompt.ack", re, chat, ref, stage: known?.stage ?? "saved", ...(known?.e && { e: known.e }) });
	}

	private prompt(s: Sambungan, m: Phone<"prompt"> | Phone<"chat.continue">, item: Masuk): void {
		const c = this.find(m.chat);
		const known = c.inbox.get(item.ref);
		// Kirim ulang setelah putus: cukup dijawab lagi. Yang pernah dikembalikan boleh dikirim lagi.
		if (known && known.stage !== "returned") return this.saved(s, m.id, c.id, item.ref, known);
		this.needsBody(c);
		if (m.t === "prompt") {
			if (!m.text.trim() && !m.images?.length && !m.files?.length) throw new Galat("bad_message", "bad_message");
			this.check(m.text, m.images, m.files);
		} else this.check("", undefined);
		const path = this.index.path(c.id);
		if (path && this.marks.all().get(path) === "terminal") throw new Galat("in_terminal", "in_terminal");
		if (!c.live?.running) this.checkFolder(c.folder, c.id, m.shared);
		const whole: Masuk = { ...item, device: s.device!, lang: s.lang };
		c.inbox.add(whole);
		this.refs.set(item.ref, c.id);
		this.save(c);
		this.saved(s, m.id, c.id, item.ref);
		c.deaths = [];
		// Proses yang baru dibuka akan menemukan pesan ini di kotak masuk; ia harus tahu bahwa yang ini baru dikirim.
		if (!c.proc) c.outbox.push({ t: "prompt", item: whole });
		if (c.proc) this.give(c, { t: "prompt", item: whole });
		else this.ensure(c);
	}

	private create(s: Sambungan, m: Phone<"chat.new">): void {
		const had = this.refs.get(m.ref);
		const old = had ? this.chats.get(had) ?? (this.index.get(had) ? this.find(had) : null) : null;
		const known = old?.inbox.get(m.ref);
		if (old && known && known.stage !== "returned") return this.saved(s, m.id, old.id, m.ref, known);
		if (m.mode === "bypass" && !readBypass(this.p)) throw new Galat("not_allowed", "bypass");
		if (!m.text.trim() && !m.images?.length && !m.files?.length) throw new Galat("bad_message", "bad_message");
		const folder = this.realFolder(m.folder);
		this.check(m.text, m.images, m.files);
		this.checkFolder(folder, null, m.shared);
		const c = this.chat(chatId(), folder);
		c.pick = { ...(m.model && { model: m.model }), ...(m.thinking && { thinking: m.thinking }), ...(m.mode && { mode: m.mode }) };
		const item: Masuk = { ref: m.ref, text: m.text, how: "steer", ...(m.images?.length && { images: m.images }), ...(m.files?.length && { files: m.files }), device: s.device!, lang: s.lang };
		try {
			c.inbox.add(item);
		} catch (e) {
			this.chats.delete(c.id);
			throw e;
		}
		this.refs.set(m.ref, c.id);
		this.save(c);
		this.index.begin(c.id, folder, m.text || (m.files?.[0]?.name ?? ""));
		this.saved(s, m.id, c.id, m.ref);
		this.touch(c.id);
		c.outbox.push({ t: "prompt", item });
		this.ensure(c);
	}

	// --- pesan terjadwal ------------------------------------------------------------------------------------------------

	/** Perintah otomasi yang sedang jalan atau mengantre, menurut otomasinya. */
	private readonly looking = new Map<string, AbortController>();

	private runRow({ ref: _r, max: _m, loud: _l, text, ...r }: Run, lang: Lang) {
		return { ...r, ...(text && { text: text[lang] }) };
	}

	private scheduleRow(x: Schedule & { wait?: Wait }, lang: Lang) {
		const { base: _b, made: _m, lang: _l, last, history, day: _d, check, alert, agent, ...s } = x;
		const title = s.chat === null ? undefined : this.index.get(s.chat)?.title;
		// Yang menunggu jawaban lebih penting daripada yang terakhir dimulai.
		const asks = history.flatMap((r) => {
			const live = r.over === "running" && r.chat ? this.chats.get(r.chat)?.live : null;
			return live?.question && live.asked ? [{ chat: r.chat!, at: live.asked, line: live.line[lang] }] : [];
		})[0];
		// Yang memakai selang bisa sudah diperiksa berkali-kali sejak agentnya terakhir bekerja.
		const work = history.find((r) => r.chat);
		// Dikabarkan app walaupun sudah ada jalan berikutnya: saat itu HP-nya mungkin tidak tersambung.
		const stall = history.find((r) => r.stalled && r.text);
		return { ...s, ...(agent && { agent: agent.id, agentName: this.agentName(agent, s.folder, lang) }), ...(title && { title: title.slice(0, 1_000) }), today: this.schedules.used(x), ...(last && { last: this.runRow(last, lang) }), ...(work && work.ref !== last?.ref && { work: this.runRow(work, lang) }), ...(asks && { asks }), ...(stall && { stalled: { at: stall.at, text: stall.text![lang] } }), ...(check && { check: { command: check.command, on: check.on } }), ...(alert && { alert: { ...alert, text: alert.text[lang] } }) };
	}

	/** Null: definisinya sudah tidak ada atau tidak lagi disetujui, jadi otomasinya akan gagal. */
	private agentName(a: NonNullable<Schedule["agent"]>, folder: string, lang: Lang): string | null {
		const k = listKinds(this.s, folder, lang).kinds.find((x) => x.id === a.id && x.from === a.from && !x.hidden);
		return k ? visible(k.name) : null;
	}

	private scheduleHistory(id: string, lang: Lang) {
		return { items: this.schedules.get(id).history.map((r) => this.runRow(r, lang)) };
	}

	/** [all]: juga yang memakai selang atau perintah. App lama tidak bisa membaca waktunya. */
	private scheduleList(chat?: string, lang: Lang = this.s.lang, all = true) {
		return { items: this.schedules.list(chat).filter((x) => all || !(x.check || x.when.kind === "every" || x.when.kind === "days")).map((x) => this.scheduleRow(x, lang)), custom: this.s.isCustom(), bypass: readBypass(this.p), credits: DEFAULT_CREDITS, minutes: DEFAULT_MINUTES };
	}

	/** [dry]: hanya memeriksa, dan mengembalikan bentuknya kalau tersimpan. */
	private async saveSchedule(m: Draft, lang: Lang, id?: string, dry = false) {
		if ((m.chat === undefined) === (m.folder === undefined)) throw new Galat("choice", "one_target");
		if (m.perm === "bypass" && !readBypass(this.p)) throw new Galat("not_allowed", "bypass");
		const old = id === undefined ? undefined : this.schedules.get(id);
		let folder: string;
		if (m.chat !== undefined) {
			const c = this.find(m.chat);
			this.needsBody(c);
			folder = c.folder;
		} else folder = this.realFolder(m.folder!);
		// Yang tidak akan bisa dikirim nanti ditolak sekarang, selagi ada yang membacanya. Kunci akun boleh menyusul.
		const key = this.s.key();
		if (key && (m.text.includes(key) || m.check?.command.includes(key))) throw new Galat("not_allowed", "key");
		if (!m.only && m.text.trimStart().startsWith("!")) throw new Galat("not_allowed", "shell");
		// Yang lain diperiksa dulu: menilai perintahnya memakai proses sendiri.
		// App lama tidak mengenal pilihan ini, jadi yang sudah dipilih tidak hilang karenanya.
		const want = m.only ? "" : (m.agent ?? old?.agent?.id ?? "");
		const kind = want ? listKinds(this.s, folder, lang).kinds.find((k) => k.id === want && !k.hidden) : undefined;
		if (want && !kind) throw new Galat("choice", (l) => TEKS[l].say.no_agent(visible(want)));
		const read = (given?: Setuju) => readDraft(m, folder, this.now(), id === undefined ? undefined : this.schedules.get(id), given, this.s.isCustom(), kind && { id: kind.id, from: kind.from });
		const fresh = m.check !== undefined && !sameCheck(m, folder, old);
		if (fresh && m.check!.approved !== true) throw new Galat("choice", "need_approval");
		if (fresh) read({ rules: [], seal: "" });
		const s = this.schedules[dry ? "draft" : "put"](read(fresh ? await this.approval(m.check!.command.trim(), folder) : undefined), lang, id);
		if (!dry) this.toldPaused.delete(s.id);
		return this.scheduleRow(s, lang);
	}

	/** Menilai perintah yang baru saja disetujui pengguna, atau menjelaskan kenapa tidak bisa jalan sendiri. */
	private async approval(command: string, folder: string): Promise<Setuju> {
		const r = await this.checker.approve(command, folder);
		if (typeof r === "string") throw new Galat("not_allowed", r === "forbidden" ? "check_forbidden" : r === "secret" ? "check_secret" : "check_always");
		return r;
	}

	private async doSchedule(id: string, act: "pause" | "resume" | "remove" | "run" | "approve", lang: Lang) {
		if (act === "run") return { item: this.scheduleRow(await this.schedules.run(id), lang) };
		if (act === "approve") {
			const s = this.schedules.get(id);
			if (!s.check) throw new Galat("choice", "no_command");
			const given = await this.approval(s.check.command, s.folder);
			this.toldPaused.delete(id);
			return { item: this.scheduleRow(this.schedules.approve(id, given), lang) };
		}
		this.toldPaused.delete(id);
		if (act === "remove") {
			this.schedules.remove(id);
			return { removed: true };
		}
		return { item: this.scheduleRow(act === "pause" ? this.schedules.pause(id) : this.schedules.resume(id), lang) };
	}

	/** Yang harus ditunggu sebelum jadwal ini boleh bekerja di foldernya. */
	private scheduleWait(s: Schedule): Wait | null {
		// Agent yang tidak akan bisa dibangunkan tidak perlu diperiksakan dulu.
		if (!s.only) this.check(s.text, undefined);
		let c: Chat | null = null;
		if (s.chat !== null) {
			c = this.find(s.chat);
			this.needsBody(c);
			const path = this.index.path(c.id);
			if (path && this.marks.all().get(path) === "terminal") return "terminal";
		}
		const folder = c ? c.folder : this.realFolder(s.folder);
		// Jadwal lain yang hanya menunggu izin tidak menahan yang ini, kecuali cabangnya bisa terganti di tengah kerjanya.
		const waiting = (x: Chat) => x.live?.aside === true && !s.branch && !this.schedules.branched(x.id);
		const other = [...this.chats.values()].some((x) => x !== c && x.folder === folder && this.working(x) && !waiting(x));
		// Cabangnya tidak boleh diganti di tengah giliran, atau di tengah perintah pemeriksa, yang sedang jalan di folder itu.
		const mine = s.branch && ((c !== null && this.working(c)) || this.schedules.looking(folder, s.id));
		return other || mine || this.taking.has(folder) ? "folder" : null;
	}

	/** Waktunya tiba. Yang sedang dipakai ditunggu, bukan disela. [result]: keluaran perintah yang menjadi syaratnya. */
	private async sendScheduled(s: Schedule, ref: string, due: number, result?: Keluaran): Promise<{ chat: string; base?: string } | { wait: Wait }> {
		const wait = this.scheduleWait(s);
		if (wait) return { wait };
		let c = s.chat === null ? null : this.find(s.chat);
		const folder = c ? c.folder : this.realFolder(s.folder);
		let made: Awaited<ReturnType<typeof scheduleBranch>> | null = null;
		if (s.branch) {
			// Dipesan sebelum menunggu git: jadwal lain yang waktunya sama dinilai selagi cabang ini dibuat. Sesudahnya, pesan yang
			// tersimpan di bawah yang menahan foldernya, sampai gilirannya selesai.
			this.taking.add(folder);
			try {
				made = await scheduleBranch(folder, s.name, due, s.base);
			} finally {
				this.taking.delete(folder);
			}
		}
		const perm = s.perm === "bypass" && !readBypass(this.p) ? "ask" : s.perm;
		const item: Masuk = { ref, text: s.text, how: "queue", lang: s.lang, job: { name: s.name, at: due, credits: s.credits, minutes: s.minutes, perm, allow: s.allow, answer: s.answer, need: s.need, ...(s.agent && { agent: s.agent }), ...(result && { data: checkBlock(s.check!.command, result) }) } };
		if (!c) {
			c = this.chat(chatId(), folder);
			c.pick = { ...(s.model && { model: s.model }), ...(s.thinking && { thinking: s.thinking }) };
			try {
				c.inbox.add(item);
			} catch (e) {
				this.chats.delete(c.id);
				throw e;
			}
			this.index.begin(c.id, folder, s.text);
		} else c.inbox.add(item);
		// Tidak ada yang menunggui jadwal, jadi hasilnya harus tampak baru di setiap HP.
		this.index.expect(c.id, this.devices.all().map((d) => d.id));
		this.refs.set(ref, c.id);
		this.save(c);
		this.touch(c.id);
		c.deaths = [];
		if (c.proc) this.give(c, { t: "prompt", item });
		else {
			c.outbox.push({ t: "prompt", item });
			this.ensure(c);
		}
		this.log("schedule", { chat: c.id, sched: s.id });
		return { chat: c.id, ...(made && { base: made.base }) };
	}

	private tellSchedule(s: Schedule, what: Tell): void {
		const say = (l: Lang) => {
			const t = TEKS[l].say;
			if (what === "paused") return pausedText(s, l);
			if (what === "command") return t.schedule_command(s.name, s.alert?.text[l] ?? "");
			if (what === "stalled") return t.schedule_stalled(s.name, (s.last?.stalled ?? []).join(", "));
			return what === "failed" ? t.schedule_failed(s.name, s.last?.text?.[l] ?? "") : what === "limit" ? t.schedule_limit(s.name) : what === "daily" ? t.schedule_daily(s.name) : t.schedule_skipped(s.name);
		};
		this.log("schedule", { sched: s.id, what });
		const told = new Set<string>();
		for (const c of this.conns) {
			if (!c.device) continue;
			told.add(c.device);
			c.send({ t: "notice", code: `schedule_${what}`, text: say(c.lang).slice(0, 4_000) });
		}
		if (what === "paused") this.toldPaused.set(s.id, told);
	}

	/** Jadwal yang berhenti sendiri selagi HP ini tidak tersambung. */
	private tellPaused(s: Sambungan): void {
		for (const x of this.schedules.list()) {
			if (x.why === undefined) continue;
			const told = this.toldPaused.get(x.id) ?? new Set<string>();
			this.toldPaused.set(x.id, told);
			if (told.has(s.device!)) continue;
			told.add(s.device!);
			s.send({ t: "notice", code: "schedule_paused", text: pausedText(x, s.lang) });
		}
	}

	// --- pengingat ------------------------------------------------------------------------------------------------------

	private now(): number {
		return this.o.clock?.() ?? Date.now();
	}

	private reminder({ made: _m, ...r }: Reminder) {
		const row = r.chat === null ? null : this.index.get(r.chat);
		return { ...r, chat: row ? r.chat : null, ...(row?.title && { title: row.title.slice(0, 1_000) }), next: nextOf(r.when, this.now()) };
	}

	private facts: { at: number; got: Promise<Fakta> } | null = null;

	/** Faktanya dihitung paling sering semenit sekali: beberapa HP bisa menanyakannya bersamaan. */
	private async reminders(): Promise<unknown> {
		const now = this.now();
		if (!this.facts || Math.abs(now - this.facts.at) > 60_000) {
			const a = this.s.account.snapshot();
			const custom = this.s.isCustom();
			const today = a.today?.day === wibDay(now) ? a.today.credits + this.since : 0;
			const got = this.reminding.facts({
				now, root: this.s.paths.dir, sessions: this.p.sessions, log: this.p.log, activity: this.activity, row: (id) => this.index.get(id), models: custom ? null : allModels(this.s),
				blocked: { daily: this.daily() > 0 && today >= this.daily(), balance: !custom && a.account !== null && a.account.balance <= 0 },
				running: [...this.chats.values()].flatMap((c) => (c.live?.running && c.since !== null ? [c.since] : [])),
			});
			this.facts = { at: now, got };
			got.catch(() => (this.facts = null));
		}
		// Menanyakan versi terbaru paling sering sekali sehari, dan gagal berarti diam.
		const latest = await this.s.notices.checkLatest(latestVersion).catch(() => null);
		return { ...(await this.facts.got), custom: this.s.isCustom(), ...(latest && newer(latest, this.o.version) && { latest }), items: listReminders(this.s.paths.dir, now).map((r) => this.reminder(r)) };
	}

	private realFolder(path: string): string {
		try {
			if (!isAbsolute(path)) throw new Error("relative");
			const folder = realpathSync(path);
			if (!statSync(folder).isDirectory()) throw new Error("not a folder");
			return folder;
		} catch {
			throw new Galat("no_folder", "no_folder");
		}
	}

	private setLimits(s: Sambungan, m: Phone<"limits.set">): void {
		if (m.session !== undefined) {
			if (m.chat === undefined) throw new Galat("bad_message", "bad_message");
			const c = this.find(m.chat);
			this.ask(c, { t: "limit", n: ++this.n, credits: m.session }, { s: m.daily === undefined ? s : null, re: m.id });
			if (m.daily === undefined) return;
		}
		if (m.daily === undefined && m.brake === undefined) return s.reply(m.id, undefined);
		const { daily: limit, brake } = m;
		void this.after(s, m.id, async () => {
			this.s.settings = await saveSettings(this.s.paths.settings, { ...(limit !== undefined && { dailyLimit: limit }), ...(brake !== undefined && { askCostly: brake }) });
			if (limit !== undefined) {
				this.raised = null;
				this.spread({ t: "daily", limit });
			}
			if (brake !== undefined) this.spread({ t: "reload" });
			this.account();
			return undefined;
		});
	}

	private async erase(id: string): Promise<undefined> {
		const c = this.find(id);
		const path = this.index.path(id);
		if (c.live?.running) throw new Galat("running", "running");
		if (path && this.marks.all().get(path) === "terminal") throw new Galat("in_terminal", "in_terminal");
		if (c.proc) {
			const a = c.proc;
			c.viewers.clear();
			await new Promise<void>((done) => {
				a.child.once("exit", () => setImmediate(done));
				this.quit(c);
			});
		}
		for (const r of c.inbox.refs()) this.refs.delete(r);
		this.index.erase(id);
		this.chats.delete(id);
		this.schedules.orphan(id);
		rmSync(join(this.p.chats, id), { recursive: true, force: true });
		eraseAgents(this.s.paths.agent, id);
		this.touch(id);
		return undefined;
	}

	/** Sematan ditulis ke berkas yang sama dengan `/pin` di terminal; dua yang lain milik perangkat ini. */
	private async mark(s: Sambungan, m: Phone<"chat.mark">): Promise<undefined> {
		this.find(m.chat);
		const path = this.index.path(m.chat);
		if (m.pin !== undefined && path) {
			const key = basename(path);
			await updateStore(marksStore(this.s.paths.dir), (x) => ({ ...x, pinned: [...x.pinned.filter((p) => p !== key), ...(m.pin ? [key] : [])] }));
			this.lookPins();
		}
		if (m.mute !== undefined || m.unread !== undefined) this.index.mark(m.chat, s.device!, { mute: m.mute, unread: m.unread });
		this.touch(m.chat);
		return undefined;
	}

	// --- folder, model, gambar ------------------------------------------------------------------------------------------

	/** Nama folder saja, tidak pernah isi berkas. */
	/** Grafik aktivitas. Tingkat warnanya dihitung di sini, jadi app dan terminal selalu sama. */
	private async active(m: Phone<"activity">): Promise<unknown> {
		await this.activity.refresh();
		const custom = this.s.isCustom();
		const today = wibDay(Date.now());
		const from = firstDay(today);
		const days = this.activity.days({ folder: m.folder, from, to: today });
		const by = MEASURES.filter((x) => x !== "credits" || !custom);
		const rank = by.map((x) => levels(days.map((d) => valueOf(d, x))));
		return {
			today, from, by,
			days: days.map((d, i) => ({ d: d.day, turns: d.turns, chats: d.chats.length, files: d.files, commits: d.commits, ...(!custom && { credits: d.credits }), ms: Math.round(d.ms), ...(d.model && { model: d.model }), l: rank.map((r) => r[i]) })),
			sum: Object.fromEntries(by.map((x) => [x, summarize(days, x, today)])),
			folders: this.activity.folders(from).slice(0, 50),
		};
	}

	/** Chat yang gilirannya selesai di hari itu. Yang sudah dihapus tidak ada lagi di riwayat, jadi tidak pernah muncul. */
	private async activeDay(s: Sambungan, m: Phone<"activity.day">): Promise<unknown> {
		await this.activity.refresh();
		const chats = this.activity.days({ folder: m.folder, from: m.day, to: m.day })[0]?.chats ?? [];
		return { rows: chats.flatMap((id) => this.index.get(id) ?? []).sort((a, b) => b.at - a.at).slice(0, 200).map((r) => this.row(r, s)) };
	}

	private folders(m: Phone<"folders">): unknown {
		const recent = [...this.index.folders()].sort((a, b) => b[1] - a[1]).map(([path]) => path).filter((p) => existsSync(p)).slice(0, 30);
		const at = m.path ?? homedir();
		let path: string;
		let names: string[];
		try {
			if (!isAbsolute(at)) throw new Error("relative");
			path = realpathSync(at);
			names = readdirSync(path, { withFileTypes: true }).flatMap((d) => (d.isDirectory() || (d.isSymbolicLink() && isDir(join(path, d.name))) ? [d.name] : []));
		} catch {
			throw new Galat("no_folder", "no_folder");
		}
		const q = m.q?.toLowerCase() ?? "";
		const dirs = names.filter((n) => (q.startsWith(".") || !n.startsWith(".")) && n.toLowerCase().includes(q)).sort((a, b) => a.localeCompare(b));
		return {
			path, parent: dirname(path) === path ? null : dirname(path), home: homedir(), git: gitBranch(path),
			dirs: dirs.slice(0, 500).map((n) => ({ name: n, path: join(path, n), ...(existsSync(join(path, n, ".git")) && { git: true }) })), more: dirs.length > 500,
			...(m.path === undefined && { recent: recent.filter((p) => !q || basename(p).toLowerCase().includes(q)).map((p) => ({ path: p, name: basename(p), git: gitBranch(p) })) }),
		};
	}

	private folderFor(m: { chat?: string | undefined; folder?: string | undefined }): string {
		const at = m.chat !== undefined ? this.find(m.chat).folder : m.folder;
		try {
			if (at === undefined || !isAbsolute(at)) throw new Error("relative");
			const folder = realpathSync(at);
			if (!statSync(folder).isDirectory()) throw new Error("not a folder");
			return folder;
		} catch {
			throw new Galat("no_folder", "no_folder");
		}
	}

	private kinds(folder: string | null, lang: Lang): unknown {
		const l = listKinds(this.s, folder, lang);
		return {
			state: l.folder, ...(folder !== null && { folder }),
			kinds: l.kinds.map((k) => ({ id: k.id, from: k.from, name: visible(k.name), about: visible(k.about), profile: k.profile, model: k.model, commands: k.commands.map(visible), paths: k.paths.map(visible), credits: k.credits, minutes: k.minutes, text: k.from === "builtin" ? "" : k.text, ...(k.hidden && { hidden: true }) })),
			bad: l.bad.map((b) => ({ id: visible(b.id), from: b.from, why: problemText(b, lang) })),
		};
	}

	private async saveKind(m: Phone<"agent.save">, lang: Lang): Promise<unknown> {
		const key = this.s.key();
		if (key && [m.name, m.about, m.text, ...m.commands, ...m.paths].some((x) => x.includes(key))) throw new Galat("not_allowed", "key");
		const folder = m.folder === undefined ? null : this.folderFor(m);
		const { name, about, profile, model, commands, paths, text } = m;
		const kept = await kindGuard(() => keepKind(this.s, kindPlace(folder), { name, about, profile, model, commands, paths, credits: m.credits ?? null, minutes: m.minutes ?? null, text }, m.old));
		return { ...(this.kinds(folder, lang) as object), saved: kept.id };
	}

	/** Nama berkas dan folder untuk `@`. Isinya tidak pernah dibaca di sini. */
	private async files(m: Phone<"files">): Promise<unknown> {
		const folder = this.folderFor(m);
		let known = this.listings.get(folder);
		if (!known || Date.now() - known.at > FILES_FRESH_MS) {
			for (const [k, v] of this.listings) if (Date.now() - v.at > FILES_FRESH_MS) this.listings.delete(k);
			this.listings.set(folder, (known = { at: Date.now(), list: listFiles(folder).then((r) => r.files, () => []) }));
		}
		return { paths: searchPaths(m.q, await known.list, 30) };
	}

	private async models(lang: Lang): Promise<unknown> {
		await Promise.all([this.s.models.refresh(), this.s.account.refresh(5 * 60_000), this.s.models.refreshHealth(), this.s.models.refreshRank()].map((p) => p.catch(() => {})));
		const all = orderModels(allModels(this.s)), rank = this.s.models.snapshot().rank ?? {};
		const wait = (x: (typeof all)[number]) => (Number.isFinite(waitOf(x)) ? Math.round(waitOf(x)) : null);
		return {
			auto: { id: AUTO_MODEL, name: TEKS[lang].model.auto, about: TEXT[lang].models.aboutAuto },
			chosen: this.s.settings.model, thinking: this.s.settings.thinking, mode: this.s.settings.mode,
			models: all.map((x) => ({ id: x.id, price: price(x, lang), credits: x.credits ?? null, health: healthWord(x, lang), down: x.down, thinking: thinkingLevels(x), vision: x.vision ?? null, facts: modelFacts(x, lang), wait: wait(x), used: rank[x.id] ?? null })),
		};
	}
}

const isDir = (path: string): boolean => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

/** Nomor permintaan dari baris yang tidak bisa dibaca utuh, supaya jawabannya tetap bisa dicocokkan. */
function idOf(line: string): number | null {
	const m = /^\{"t":"[\w.]{1,40}","id":(\d{1,15})[,}]/.exec(line);
	return m ? Number(m[1]) : null;
}

const kindPlace = (folder: string | null) => (folder === null ? ({ from: "mine" } as const) : ({ from: "folder", project: folder } as const));

/** Kesalahan isi subagent menjadi kalimat untuk HP. */
async function kindGuard<T>(act: () => Promise<T>): Promise<T> {
	try {
		return await act();
	} catch (e) {
		if (e instanceof UntrustedFolder) throw new Galat("not_allowed", "kind_untrusted");
		if (e instanceof KindError) throw new Galat("choice", (l) => TEKS[l].say.kind_bad(problemText(e, l)));
		throw e;
	}
}
