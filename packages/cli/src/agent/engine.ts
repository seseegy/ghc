/**
 * Mesin agent: satu proyek, satu chat pada satu waktu. Dipakai tampilan chat dan mode skrip; keduanya hanya berbeda di
 * [EngineHost], yaitu siapa yang menjawab pertanyaan izin dan batas.
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentSession, AgentSessionEvent, ExtensionAPI, SessionManager } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import {
	type AgentKind, checkCommand, isInside, toolPaths, analyze, gitPlaces, gitProjects, looksBlocked, probeSandbox, sandboxCommand, sandboxProfile, type SandboxState, changeFact, cleanFact, MAX_FACT, type MemoryScope, memoryFiles, memoryPrompt, readFacts, AUTO_MODEL, COMMAND_TIMEOUT_S, headTail, saveOutput, bandOf, breakEvenTokens, Budget, type BudgetCheck, type CatalogEntry, catalog, freeBook, ROUTER_ORIGIN, type Checkpoints as CheckpointsType, Checkpoints, checkTool, classify, cleanMessage, commitDiff, commitFiles, type CommitResult, allowMcpTool, findSecrets, mcpAllowed, type SecretKind, siteOf, compactAt, CompactionGuard, maskSecrets, type Point, recentSubjects, type RepoState, repoState, type ReviewItem,
	type FolderRisk, folderRisk, isLight, type Level, isSecretLine, isSecretPath, Ledger, type Mode, isContinuation, nearest, nextState, overcounted, parseRule, permissionStore, plainText, type PolicyRule, priceBands, pruneOutputs, readStore, realTarget, type Rejection, requestCeiling, type PriceBook,
	type RequestRow, type RouteReason, type RouterError, type RouterState, RunGuard, select, type Settings, START, type TestCommand, type Thinking, tokensOf, totalTokens, type Turn, type UndoPlan, untrusted, updateStore, VALID, type Verdict, nextOf, type When, wibWeekday,
} from "@griphub-code/core";
import { type ReminderDraft, ReminderError, readReminder, saveReminder, showWib, wibTime } from "../reminders.ts";
import { reasons, ruleText } from "../policy-check.ts";
import { schedules } from "../schedule.ts";
import type { Services } from "../services.ts";
import { matchRow } from "./cost.ts";
import { chosenInstructions, ENTRY, userText } from "./entries.ts";
import { type Next, NEXT_NOTE, NEXT_PROMPT, NEXT_SECTION, type NextRule, orderNext, parseNext, withoutCalls } from "./next.ts";
import { atOnce, Gateway, type GatewayEvent, Halt, type Purpose, type Spent, type StreamSimple, type Tag, type Written } from "./gateway.ts";
import { PROVIDER, toPi } from "./models.ts";
import { OpenChats } from "./open-chats.ts";
import { AGENT_PROMPT, KINDS, kindsSection, COMMIT_PROMPT, VISION_PROMPT, COMPACT_NOTE, deniedNote, INSTRUCTIONS, scriptLimits, sessionInstructions, PLAN_NOTE, PLAN_OFF_NOTE, projectsNote, systemPrompt } from "./prompt.ts";
import { type AgentCall, agentTools, askTool, automationTool, type JobCall, jobTool, rememberTool, remindTool, runShell, type Step, subagentTool } from "./tools.ts";
import { isLive, type AgentOrder, type AgentRecord, type AgentState, type AgentView, MAX_BACKGROUND, type Subagent, Subagents } from "./subagents.ts";
import { AGENT_NEWS, type AgentEnd, type AgentNews, agentPath, type AgentStart, chatIdOf, eraseAgents, grouped, nextNo, ownFile, pastAgents, pickAgent, sweepAgents } from "./agent-log.ts";
import { contextView } from "./context.ts";
import { type Job, jobNews, Jobs, type JobState, MAX_AUTO_TURNS, MAX_JOBS } from "./jobs.ts";
import { type AskAnswer, type Asked, asked, askResult, type AskQuestion, MAX_ASKS, parseQuestions, suggested } from "./ask.ts";
import { LONGEST_WAIT_MS, MAX_REFUSED, type Refused, type TermsLimit, TermsMeter, type TurnTerms } from "./terms.ts";
import { McpManager } from "./mcp.ts";
import { draftOf, type Proposal, type ProposalAnswer, proposal, type ProposeCall } from "./propose.ts";
import { searchers, Web } from "./web.ts";
import { cleanPass, failurePrompt, sameCommand, type TestAnswer, type TestOutcome, Verifier, weakenedPrompt } from "./verify.ts";

type Pi = typeof import("@earendil-works/pi-coding-agent");

/** Lama berpikir. [atMost]: hanya batas atasnya yang diketahui. */
export interface ThoughtTime {
	ms: number;
	atMost?: true;
}

export { ENTRY, userText };

/** Pesan yang datang lewat layanan: `ref` dari perangkat pengirimnya, supaya tidak pernah masuk chat dua kali. */
export interface Origin {
	ref: string;
	device?: string;
	/** Dikirim oleh jadwal, bukan diketik: namanya, dan kapan seharusnya. */
	job?: { name: string; at: number };
}

/** Ditulis tepat setelah pesan pengguna yang membawa `ref`. */
export interface PromptEntry extends Origin {
	v: 1;
	/** Entri pesan penggunanya. */
	entry: string;
}

/** Ringkasan satu giliran. Ditulis saat selesai, lalu sekali lagi dengan `at` yang sama setelah biayanya pasti. */
export interface ResultEntry {
	v: 1;
	at: number;
	summary: TurnSummary;
}

/** Prompt buatan pengguna untuk satu chat; null berarti dihapus. */
export interface InstructionsEntry {
	v: 1;
	text: string | null;
}

/** Batas chat ini. [start]: hanya kabar batas bawaan saat chatnya dibuat, bukan pilihan pengguna. */
export interface LimitEntry {
	v: 1;
	credits: number;
	start?: true;
	/** Saldo saat itu, hanya bersama [start]. */
	balance?: number;
}

export interface CostEntry {
	v: 1;
	/** `timestamp` pesan jawaban yang ditagih; tidak ada untuk permintaan sampingan atau yang dihentikan. */
	message?: number;
	/** Permintaan sampingan: perkiraannya ditulis segera, lalu catatan dengan `ref` yang sama memuat angka log. */
	ref?: string;
	/** Untuk apa, bila bukan chat. */
	purpose?: Purpose;
	/** Token masuk dan keluar menurut router, untuk permintaan sampingan. */
	tokens?: number;
	model: string;
	/** Id permintaan di log router; null selama masih perkiraan. */
	request: number | null;
	estimate: number | null;
	credits: number;
}

export interface PermissionRequest {
	tool: string;
	input: Record<string, unknown>;
	verdict: Verdict;
	/** Kalimat terakhir agent sebelum meminta; bukan fakta. */
	reason: string;
	/** Judul subagent yang meminta; tidak ada untuk chat utama. */
	agent?: string;
	/** Tidak ada titik simpan, jadi perubahannya tidak bisa diurungkan. */
	noUndo?: string;
	/** Akan berjalan di latar. */
	background?: boolean;
	/** Agent meminta perintah ini dijalankan di luar sandbox. */
	unsandboxed?: boolean;
}

export interface McpRequest {
	server: string;
	tool: string;
	description: string;
	input: Record<string, unknown>;
	/** "Selalu" tidak ditawarkan di mode yang menanyakan semuanya. */
	always: boolean;
}

export type PermissionAnswer = { choice: "once" | "always" } | { choice: "deny"; note?: string } | { choice: "stop" };
export type BudgetAnswer = { action: "raise"; to: number } | { action: "continue" | "cheaper" | "stop" };
export type LoopAnswer = { action: "continue" | "stop" } | { action: "direct"; note: string };
/** Siapa yang memanggil tool: chat utama, atau satu subagent. */
interface Actor {
	agent: Subagent | null;
	guard: () => RunGuard;
	session: () => AgentSession;
}

export type PlanAnswer = { action: "run" | "exit" } | { action: "change"; note: string };

export interface TurnSummary {
	ms: number;
	/** Model yang menjawab, urut kemunculan. */
	models: string[];
	auto: boolean;
	requests: number;
	floored: number;
	tokens: number;
	/** Fase menulis semua jawaban yang berisi teks di chat utama, untuk `tok/s`; tidak ada bila tidak terukur. */
	written?: Written;
	credits: number;
	/** Bagian dari [credits] yang dipakai subagent. */
	agents: number;
	/** Semua biayanya sudah dari log router. */
	settled: boolean;
	unpriced: number;
	aborted: boolean;
	error?: RouterError & { text: string };
	/** Belum ada jawaban sama sekali: pesannya dikembalikan ke kolom tulis. */
	unsent: boolean;
	changed: boolean;
	/** Kelas dan alasan Router Pintar; null bila modelnya dipilih sendiri. */
	route: { level: 0 | 1 | 2; reasons: RouteReason[] } | null;
	/** Hasil verifikasi; null bila tidak ada kode yang berubah atau verifikasinya dimatikan. */
	tests: TestOutcome | null;
	/** Dimulai jadwal dengan nama ini. */
	scheduled?: string;
	/** Langkah yang dilewati karena tidak ada yang mengizinkannya; hanya di giliran jadwal. */
	refused?: Refused[];
	/** Server MCP yang tidak menjawab, di giliran jadwal. */
	stalled?: string[];
}

export type EngineEvent =
	| { type: "session"; event: AgentSessionEvent }
	| { type: "gateway"; event: GatewayEvent }
	| { type: "route"; model: string; level: 0 | 1 | 2; reasons: RouteReason[]; estimate: number }
	/** [agent]: jawabannya untuk satu permintaan subagent; satu penolakan tidak berarti seluruh subagent ditolak. */
	| { type: "decision"; id: string; verdict: Verdict; answer: "asked" | "allowed" | "denied" | "auto-denied"; agent?: true }
	| { type: "steps"; steps: Step[] }
	| { type: "mode"; mode: Mode }
	| { type: "cost" }
	/** Biaya yang baru dihitung, atau selisihnya setelah angka log datang. [loose]: di luar giliran mana pun. */
	| { type: "spent"; credits: number; loose?: true }
	| { type: "tests"; state: "running"; command: string; round: number }
	| { type: "tests"; state: "output"; tail: string }
	| { type: "tests"; state: "done"; outcome: TestOutcome; more: boolean }
	| { type: "settled"; at: number; summary: TurnSummary }
	| { type: "turn"; at: number; summary: TurnSummary }
	/** Saran pesan berikutnya, yang terpenting di depan. Kosong berarti yang lama tidak berlaku lagi. */
	| { type: "next"; items: Next[] }
	| { type: "notice"; code: "overcounted"; model: string; sent: number; billed: number }
	| { type: "notice"; code: "no_checkpoint"; why: string }
	| { type: "notice"; code: "compaction_stopped" }
	/** Pekerjaan latar selesai, tetapi giliran otomatisnya sudah habis. */
	| { type: "notice"; code: "auto_turns" }
	/** Tes proyek tampaknya terhalang sandbox. */
	| { type: "notice"; code: "sandbox_tests" }
	| { type: "jobs" }
	| { type: "queue" }
	/** Satu entri baru sudah tertulis di berkas chat. */
	| { type: "entry"; entry: any; from?: Origin[] }
	/** Pesan dengan `ref` ini sudah dibaca agent, sebagai entri [entry]. */
	| { type: "read"; from: Origin; entry: string }
	/** Pesan yang dikeluarkan lagi dari chat karena tidak pernah terjawab. */
	| { type: "returned"; from: Origin[] }
	| { type: "agent"; agent: AgentView }
	/** Pengguna melanjutkan subagent yang boleh mengubah berkas: gilirannya dimulai tanpa agent utama. */
	| { type: "follow" }
	/** Subagent di luar giliran sudah selesai semua, dan biayanya sudah tercatat. */
	| { type: "calm" }
	| { type: "mcp" }
	/** Lama berpikir di satu jawaban model, dikenali dari waktu pesannya. */
	| ({ type: "thought"; message: number } & ThoughtTime)
	| { type: "opened" };

export interface EngineHost {
	permission(r: PermissionRequest, signal: AbortSignal | undefined): Promise<PermissionAnswer>;
	budget(c: Exclude<BudgetCheck, { state: "ok" }>, cheaper: string | null, signal: AbortSignal | undefined): Promise<BudgetAnswer>;
	loop(tool: string, input: Record<string, unknown>, signal: AbortSignal | undefined): Promise<LoopAnswer>;
	plan(plan: string, signal: AbortSignal | undefined): Promise<PlanAnswer>;
	/** Agent bertanya dengan pilihan. Null berarti tidak dijawab, dan gilirannya tetap berlanjut. */
	question(questions: AskQuestion[], signal: AbortSignal | undefined): Promise<AskAnswer>;
	/** Agent ingin membuka situs yang belum pernah disebut. */
	site(url: string, agent: string | null, signal: AbortSignal | undefined): Promise<"allow" | "deny" | "stop">;
	/** Memanggil tool milik server MCP. */
	mcp(r: McpRequest, signal: AbortSignal | undefined): Promise<"once" | "always" | "deny" | "stop">;
	/** Isi yang akan dikirim ke model tampak memuat rahasia. */
	secret(kinds: SecretKind[], where: string, signal: AbortSignal | undefined): Promise<"mask" | "send">;
	/** Model ini tidak bisa melihat; model lain bisa membacakan gambarnya. */
	vision(reader: string, credits: number | null, images: number, signal: AbortSignal | undefined): Promise<boolean>;
	/** Giliran ini jauh lebih mahal daripada biasanya. */
	brake(spent: number, average: number, signal: AbortSignal | undefined): Promise<"continue" | "stop">;
	/** Agent mengusulkan satu ingatan. Mengembalikan teks yang disetujui, atau null. */
	remember(fact: string, scope: MemoryScope, replaces: string | null, signal: AbortSignal | undefined): Promise<string | null>;
	/** Pengingat di HP. Hanya ada bila ada yang membunyikannya. */
	remind?(text: string, when: When, signal: AbortSignal | undefined): Promise<boolean>;
	/** Agent mengusulkan otomasi. Hanya jawaban `yes` dari pengguna yang menyalakannya. */
	automation?(p: Proposal, signal: AbortSignal | undefined): Promise<ProposalAnswer>;
	/** Izin pertama untuk menjalankan tes proyek. */
	tests(cmd: TestCommand, signal: AbortSignal | undefined): Promise<TestAnswer>;
	/** Saldo akun habis. Tidak ada berarti cukup disebutkan. */
	empty?(cheaper: string | null, signal: AbortSignal | undefined): Promise<"cheaper" | "stop">;
	event(e: EngineEvent): void;
	/** Kalimat untuk pengguna. Kodenya ada di galatnya, supaya tiap tampilan bisa memakai kalimatnya sendiri. */
	errorText(e: RouterError, model: string): string;
	limitText(c: Exclude<BudgetCheck, { state: "ok" }>): string;
	/** Batas milik jadwal tercapai. Hanya layanan yang menjalankan jadwal. */
	termsText?(l: TermsLimit): string;
	noModelText(rejected: Partial<Record<Rejection, number>>): string;
}

export interface EngineOptions {
	project: string;
	services: Services;
	settings: Settings;
	host: EngineHost;
	mode: Mode;
	script?: boolean;
	/** Subagent bernama yang boleh dipakai sekarang; dibaca lagi di awal setiap giliran. */
	kinds?: () => AgentKind[];
	/** Folder skill proyek yang sudah dipercaya. */
	skillDirs?: string[];
	/** Berkas konfigurasi MCP; yang dari proyek hanya bila foldernya dipercaya. */
	mcpFiles?: { file: string; origin: "user" | "project" }[];
	/** Aturan tambahan untuk proses ini saja (`--allow`). */
	extraRules?: PolicyRule[];
	maxToolCalls?: number;
	/** Batas langkah model (`--max-turns`). */
	maxTurns?: number;
	settleDelays?: number[];
	pace?: number;
	/** Lama satu panggilan MCP di otomasi; diperpendek di tes. */
	mcpPatience?: number;
	/** Mesinnya milik layanan, bukan terminal. */
	place?: "server";
}

export type OpenChat = { kind: "new"; id?: string } | { kind: "memory" } | { kind: "last" } | { kind: "file"; path: string };

export interface TurnRecord {
	id: string;
	/** Entri pesan pengguna yang memulai giliran. */
	user: string;
	turn: Turn;
}

/** Catatan undo yang bisa dibatalkan `/redo`. */
export interface Undone {
	v: 1;
	what: "both" | "files" | "chat";
	/** Ujung chat sebelum undo. */
	leaf: string | null;
	turns: string[];
	files: number;
	label: string;
	/** Isi berkas sebelum dan sesudah undo. */
	saved: Point | null;
	after: Point | null;
}

interface Pending extends Spent {
	turnAt: number;
	ref?: string;
	/** Jatah jadwal yang membayarnya. */
	meter?: TermsMeter;
}

interface Waiting {
	text: string;
	images: { type: "image"; data: string; mimeType: string }[];
	how: "steer" | "queue";
	/** Isi dari pekerjaan latar; tidak tampil sebagai pesan pengguna. */
	news?: News;
	/** Asal pesannya, bila datang lewat layanan. */
	from?: Origin[];
}

/** Yang ditulis ke chat saat pekerjaan latar berakhir. Bagian [details] untuk layar. */
export interface JobDetails {
	id: number;
	title: string;
	state: JobState;
	code: number | null;
	ms: number;
}

interface News {
	customType: "griphub.job" | typeof AGENT_NEWS;
	content: string;
	display: false;
	details: JobDetails | AgentNews;
}
/** Satu laporan untuk agent utama, dari yang baru selesai atau dari riwayat chat. */
interface Report {
	view: AgentView;
	no: number;
	title: string;
	task: string;
	report: string;
	/** Laporannya beserta catatan kenapa ia tidak lengkap. */
	text: string;
}
const reportOf = (a: Subagent, text: string): Report => ({ view: a.view, no: a.order.no, title: a.order.past?.[0]?.view.title ?? a.view.title, task: a.task, report: a.report, text });
/** Laporan tertinggal yang diserahkan sekaligus; yang lebih lama tetap bisa dibaca di `/agents`. */
const MAX_MISSED = 20;
/** Di chat biasa panggilan MCP boleh selama apa pun. Di otomasi tidak ada yang bisa menekan berhenti. */
const MCP_PATIENCE_MS = 60 * 60_000;
/** Laporan ditahan selama ini bila subagent latar lain masih bekerja, supaya digabung dalam satu giliran. */
const GATHER_MS = 15_000;
const ALONE = "Refused: a background subagent has nobody to ask, and this needs the user's approval. Go on without it, and say in the report what was skipped.";
const READ_ONLY = "Refused: this subagent may only read. Report what should be changed instead.";
/** Pembaca dan Pekerja adalah profil biasa yang diberi nama supaya bisa dipilih pengguna. */
const plainKind = (k: AgentKind | undefined): boolean => k?.from === "builtin" && !k.text;
/** Batas yang lebih ketat; nol di setelan berarti tanpa batas. */
const tighter = (setting: number, own: number | null | undefined): number => (own ? (setting > 0 ? Math.min(setting, own) : own) : setting);
const GO_ON = "You were interrupted. Go on with the task from where you stopped, and finish with the report.";

export interface QueuedMessage {
	text: string;
	how: "steer" | "queue";
	/** Hanya ada untuk pesan yang datang lewat layanan. */
	from?: Origin[];
	images?: number;
}

/** Panduan yang ikut terpasang di sebelah programnya, atau di folder docs saat dijalankan dari repo. */
const guide = (name: string) => [`./${name}`, `../../../../docs/${name}`].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p)) ?? null;
const GUIDE = guide("panduan.md");
const APP_GUIDE = guide("app.md");

/** Galat dari mesin sendiri, dengan kode yang tetap. */
export class EngineError extends Error {
	readonly code: "no_model" | "unknown_model" | "agent_gone" | "agent_closing" | "agent_busy" | "agent_planned";
	constructor(code: EngineError["code"], message: string) {
		super(message);
		this.name = "EngineError";
		this.code = code;
	}
}

/** Saldo akunnya yang habis, bukan batas yang dipasang pengguna. */
export const outOfCredits = (e: RouterError): boolean => e.kind === "credits_exhausted" && !e.code?.startsWith("limit_") && e.code !== "key_limit";

const last = <T>(a: T[]): T | undefined => a[a.length - 1];
/** Sekitar 75 ribu huruf, kira-kira 1.500 baris log: di atas ini pesan ditanyakan dulu sebelum dikirim. */
export const BIG_MESSAGE_TOKENS = 20_000;

export class Engine {
	readonly project: string;
	readonly s: Services;
	readonly budget: Budget;
	readonly ledger: Ledger;
	private readonly openChats: OpenChats;
	readonly risk: Promise<FolderRisk>;
	settings: Settings;
	private readonly o: EngineOptions;
	private readonly host: EngineHost;
	private pi!: Pi;
	private runtime!: import("@earendil-works/pi-coding-agent").ModelRuntime;
	private _session: AgentSession | null = null;
	private checkpoints: CheckpointsType | null = null;
	private rules: PolicyRule[];
	private _mode: Mode;
	/** Syarat giliran terjadwal; bertahan untuk kerja latar yang dimulainya, sampai pengguna memulai giliran sendiri. */
	private meter: TermsMeter | null = null;
	/** Mode sebelum mode rencana. */
	private before: Mode;
	private planNote: string | null = null;
	private guard: RunGuard;
	private compaction = new CompactionGuard();
	private router: RouterState = START;
	private route: { model: string; level: 0 | 1 | 2 } | null = null;
	private asking: Promise<unknown> = Promise.resolve();
	private readonly saved: string;

	// Keadaan satu prompt.
	private run: {
		at: number;
		label: string;
		requests: Pending[];
		models: string[];
		turnId: string | null;
		record: Turn | null;
		switched: Map<string, string>;
		failed: Set<string>;
		error: (RouterError & { text: string }) | null;
		turns: number;
		changed: boolean;
		stop: "limit" | "loop" | "user" | null;
		images: number;
		/** Naik setiap kali agent mengubah sesuatu; hasil tes hanya berlaku untuk versi yang diuji. */
		version: number;
		/** Perintah tes sebelum giliran ini mengubah apa pun. */
		baseline: TestCommand | null;
		/** Perintah tes yang dijalankan agent sendiri dan lulus. */
		agentRan: { command: string; ms: number; output: string; version: number } | null;
		/** Rem biaya sudah ditanyakan. */
		/** Kapan galat terakhir datang dari router: jawaban sesudahnya berarti percobaan ulangnya berhasil. */
		errorAt?: number;
		braked: boolean;
		/** Berapa kali agent sudah bertanya dengan pilihan. */
		asks: number;
		tests: TestOutcome | null;
		route: TurnSummary["route"];
		testing: AbortController | null;
		/** Saran yang ditulis modelnya sendiri di jawaban terakhir. */
		next: string[];
		/** Rencana yang disetujui di giliran ini. */
		planned: boolean;
		/** Pesan pengguna yang datang saat model sedang tidak menjawab. */
		interject: Waiting[];
		/** Dimulai pekerjaan latar, bukan pesan pengguna. */
		auto: boolean;
		meter: TermsMeter | null;
		refused: Refused[];
		/** Server MCP yang tidak menjawab sampai batas waktu otomasi. */
		stalled: string[];
		/** Giliran ini milik subagent yang dilanjutkan pengguna; agent utama tidak bekerja. */
		follow?: AbortController;
	} | null = null;
	/** Pesan pengguna yang sudah diserahkan ke pi dan belum dibaca model, urut sampainya. */
	private readonly waiting: Record<"steer" | "queue", Waiting[]> = { steer: [], queue: [] };
	/** Sedang diserahkan; masuk [waiting] begitu pi menerimanya. */
	private readonly handing: Record<"steer" | "queue", Waiting[]> = { steer: [], queue: [] };
	/** Diambil pi dari antreannya, atau dikirim langsung; entrinya sebentar lagi ditulis. */
	private reading: Origin[][] = [];
	/** Perubahan antrean satu per satu: menarik lalu menyerahkan ulang tidak boleh bersilangan. */
	private queueing: Promise<unknown> = Promise.resolve();
	readonly jobs: Jobs;
	/** Aturan saringan untuk keluaran setiap pekerjaan latar, dari pemeriksaan izinnya. */
	private readonly jobRules = new Map<number, { redact: boolean; outside: string | null }>();
	private readonly startRules = new Map<string, { redact: boolean; outside: string | null }>();
	/** Ingatan yang ikut di prompt chat ini; yang disimpan sesudahnya baru ikut di chat berikutnya. */
	private inPrompt = "";
	private autoTurns = 0;
	/** Kabar yang sudah diserahkan ke pi dan belum dibaca model. */
	private steered: News[] = [];
	/** Subagent yang bekerja di luar giliran, sampai biayanya selesai dicatat. */
	private loose = 0;
	private reports: { a: Subagent; text: string }[] = [];
	private gathering: NodeJS.Timeout | null = null;
	/** Percakapan subagent di chat yang tidak disimpan, menurut nomornya. */
	private readonly kept = new Map<number, SessionManager>();
	/** Usul ingatan yang ditolak di chat ini. */
	private readonly refused = new Set<string>();
	/** Layanan yang memeriksa dan menyimpan otomasi; diganti di tes. */
	private readonly automations: typeof schedules = schedules;
	/** Usul otomasi sudah ditolak di giliran ini. */
	private noAutomation = false;
	readonly verifier: Verifier;
	readonly agents: Subagents;
	readonly web: Web;
	readonly mcp: McpManager;
	private api: ExtensionAPI | null = null;
	private registered = new Map<string, string>();
	/** Model yang ditolak router untuk kunci ini, supaya tidak dicoba lagi di setiap pesan. */
	private readonly notAllowed = new Set<string>();
	/** Rahasia yang sudah diputuskan pengguna: kirim atau samarkan. Hanya sidiknya yang disimpan. */
	private readonly secrets = new Map<string, boolean>();
	/** Izin membacakan gambar di chat ini. */
	private eyes: boolean | null = null;
	/** Biaya giliran yang sudah selesai di chat ini. */
	private turnCosts: number[] = [];
	private gateway!: Gateway;
	/** Perkiraan biaya permintaan yang sedang berjalan, supaya yang bersamaan tidak melewati batas bersama-sama. */
	private inflight = 0;
	/** Sesi pi milik subagent. */
	private readonly owners = new Map<string, Tag>();
	private readonly pending: Pending[] = [];
	private refs = 0;
	private readonly usedRows = new Set<number>();
	private readonly verdicts = new Map<string, { redact: boolean; writes: boolean; outside: string | null }>();
	private readonly warned = new Set<string>();
	/** Alasan berhenti yang menentukan kode keluar mode skrip. */
	stopped: "turns" | "limit" | "loop" | "budget" | null = null;
	readonly denied: Verdict[] = [];

	constructor(o: EngineOptions) {
		this.o = o;
		this.project = o.project;
		this.s = o.services;
		this.settings = o.settings;
		this.host = o.host;
		this._mode = o.mode;
		this.before = o.mode === "plan" ? "ask_risky" : o.mode;
		if (o.mode === "plan") this.planNote = PLAN_NOTE;
		this.budget = new Budget({ session: o.settings.sessionLimit, daily: o.settings.dailyLimit });
		this.ledger = new Ledger(o.services.paths.usage);
		this.openChats = new OpenChats(o.services.paths.cache, o.place);
		this.saved = o.services.paths.permissions;
		this.rules = [...(readStore(permissionStore(this.saved))[o.project] ?? []), ...(o.extraRules ?? [])];
		this.guard = new RunGuard(o.maxToolCalls);
		this.risk = folderRisk(o.project);
		this.web = new Web({
			known: () => [this.s.key()].filter((k): k is string => !!k),
			searxng: () => {
				const url = (this.s.searxngEnv ?? this.settings.searxngUrl ?? "").trim();
				if (!url) return null;
				const lang = this.settings.replyLanguage !== "auto" ? this.settings.replyLanguage : this.settings.language;
				return { url, ...(lang === "id" ? { language: "id-ID" } : lang === "en" ? { language: "en-US" } : {}) };
			},
			search: async (body, usage, signal) => {
				const book = this.priceBook();
				const all = searchers(this.catalog(), this.settings.blockedModels, (id) => this.ledger.credits(book, id, 8_000));
				const models = all.flatMap((m) => (this.notAllowed.has(m.id) ? [] : (this.runtime.getPhysicalModel(PROVIDER, m.id) ?? []))).slice(0, 3);
				if (!models.length) throw new Error("no available model can search the web right now");
				for (const [i, model] of models.entries()) {
					try {
						return (await this.gateway.json({ model, tag: { kind: "search" }, signal, body, usage })).reply;
					} catch (e) {
						const info = e instanceof Halt ? e.info : null;
						if (info?.kind === "forbidden") this.notAllowed.add(model.id);
						const next = models[i + 1];
						// Hanya galat milik model ini yang bisa ditolong model lain.
						if (!next || !info || signal?.aborted || !(info.recovery === "switch_model" || info.kind === "server" || info.kind === "not_found")) throw e;
						this.s.log("search", `${model.id} → ${next.id}: ${info.kind}`);
					}
				}
			},
		});
		this.mcp = new McpManager(
			{
				env: () => this.shellEnv(),
				project: o.project,
				outputDir: () => outputDir(),
				saveOutput,
				changed: () => {
					this.offerMcp();
					this.host.event({ type: "mcp" });
				},
				log: (where, what) => this.s.log(where, what),
				patience: () => (this.meter ? (o.mcpPatience ?? MCP_PATIENCE_MS) : null),
				stalled: (server) => {
					if (this.run && !this.run.stalled.includes(server)) this.run.stalled.push(server);
				},
			},
			o.mcpFiles ?? [],
		);
		this.jobs = new Jobs({
			run: async (j, signal, seconds, onData) => {
				const box = await this.confine(j.command, j.outside);
				const r = await runShell(this.pi.createLocalBashOperations(), { command: box.command, cwd: this.project, env: this.shellEnv(), timeout: seconds, signal, onData, peek: (read) => (j.whole = read) });
				return r.ended === "exit" && r.code && looksBlocked(r.output) && box.note ? { ...r, output: `${r.output.trimEnd()}\n\n${box.note}` } : r;
			},
			ended: (j) => void this.jobEnded(j).catch((e) => this.s.log("job", e)),
		});
		this.agents = new Subagents({
			began: (a) => this.agentBegan(a),
			open: (a) => this.openAgent(a),
			closed: (a) => {
				this.agentClosed(a);
				if (a.session) this.owners.delete(a.session.sessionId);
				a.session?.dispose();
			},
			// Batas milik subagent-nya hanya bisa memperketat setelan.
			limits: (a) => ({ minutes: tighter(this.settings.agentMinutes, a.order.kind?.minutes), credits: tighter(this.settings.agentCredits, a.order.kind?.credits) }),
			changed: (agent) => this.host.event({ type: "agent", agent }),
		});
		this.verifier = new Verifier({
			project: o.project,
			store: this.testStore,
			setting: () => this.settings.testCommand,
			shell: async (command, signal, onData) => {
				const box = await this.confine(command, false, "open");
				const r = await runShell(this.pi.createLocalBashOperations(), { command: box.command, cwd: this.project, env: { ...this.shellEnv(), CI: "1" }, timeout: COMMAND_TIMEOUT_S, signal, onData });
				if (!box.note || r.ended !== "exit" || !r.code || !looksBlocked(r.output)) return r;
				if (!this.warned.has("sandbox")) this.host.event({ type: "notice", code: "sandbox_tests" });
				this.warned.add("sandbox");
				return { ...r, output: `${r.output.trimEnd()}\n\n[These tests ran in a sandbox: they can write only inside the project, the temp folder and package caches. If that is the only reason they fail, do not change the code; tell the user.]` };
			},
			policy: (command) => {
				const v = checkTool("bash", { command }, this.places(), this.acting === "script" ? "script" : "ask_risky", this.rules);
				return v.forbidden ? "never" : this.acting === "bypass" ? "bypass" : v.decision === "allow" ? "allow" : "ask";
			},
			ask: o.script ? null : (cmd, signal) => this.ask((s) => this.host.tests(cmd, s), signal, () => "skip", () => "skip"),
			started: (command, round) => this.host.event({ type: "tests", state: "running", command, round }),
			output: (tail) => this.host.event({ type: "tests", state: "output", tail }),
		});
	}

	// --- membuka --------------------------------------------------------------------------------------------------------

	get session(): AgentSession {
		if (!this._session) throw new Error("the chat is not open yet");
		return this._session;
	}

	get isOpen(): boolean {
		return this._session !== null;
	}

	get sessionDir(): string {
		return sessionDir(this.s.paths.agent, this.project);
	}

	/** Sandbox yang dipakai chat ini; null bila tidak ada atau dimatikan. */
	private box: { kind: NonNullable<SandboxState["kind"]>; dirs: string[]; signs: boolean } | null = null;

	private async prepareSandbox(): Promise<void> {
		this.box = null;
		if (!this.settings.sandbox) return;
		const [{ kind }, g] = await Promise.all([probeSandbox(), gitPlaces(this.project)]);
		if (kind) this.box = { kind, ...g };
	}

	private profileOf(command: string) {
		try {
			return sandboxProfile(analyze(command, this.places()).units, this.box?.signs);
		} catch {
			return "open" as const;
		}
	}

	private async confine(command: string, outside: boolean, as?: "open"): Promise<{ command: string; note: string }> {
		const profile = as ?? this.profileOf(command);
		// Setelannya bisa dimatikan di tengah chat.
		if (!this.box || !this.settings.sandbox || outside || profile === "none") return { command, note: "" };
		const places = { project: this.project, home: homedir(), dataDir: this.s.paths.dir, gitDirs: this.box.dirs };
		return {
			command: sandboxCommand(this.box.kind, command, places, profile),
			note: `[This ran in a sandbox: writing is only possible inside the project, the temp folder and package caches, folders with keys are hidden${profile === "tight" ? ", and there is no network" : ""}. If that is what stopped it and the task really needs it, run the same command again with unsandboxed: true; the user is asked first.]`,
		};
	}

	async load(pi: Pi): Promise<void> {
		this.pi = pi;
		this.runtime = await pi.ModelRuntime.create({ authPath: join(this.s.paths.agent, "auth.json"), modelsPath: null, allowModelNetwork: false, refreshOnCreate: false });
		this.registerModels();
		const gateway = (this.gateway = new Gateway({
			key: () => this.s.key(),
			baseUrl: () => this.s.client.baseUrl(),
			account: { estimate: (...a: Parameters<Services["account"]["estimate"]>) => this.s.account.estimate(...a) },
			ledger: this.ledger,
			admit: (m, sent, signal, tag) => this.admit(m, sent, signal, tag),
			release: (held) => {
				this.inflight = Math.max(0, this.inflight - held);
			},
			owner: (id) => (id === undefined ? { kind: "compact" } : this.owners.get(id) ?? { kind: "main" }),
			fallback: (m, e, sent, context, tag) => this.fallback(m, e, sent, context.messages.some((x: any) => Array.isArray(x.content) && x.content.some((c: any) => c.type === "image")), tag),
			spent: (s) => this.spent(s),
			next: (block) => {
				if (this.run) this.run.next = parseNext(block);
			},
			event: (event) => this.host.event({ type: "gateway", event }),
			explain: (e, model, tag) => {
				const text = this.host.errorText(e, model);
				if (this.run && (tag.kind === "main" || tag.kind === "compact")) {
					this.run.error = { ...e, text };
					this.run.errorAt = Date.now();
				}
				// pi meringkas lalu mencoba lagi bila mengenali kata-katanya. Daftar pi lebih pendek daripada daftar di errors.ts,
				// jadi frasa yang dikenalnya selalu ikut, di depan teks asli dari provider.
				return e.kind === "context_too_long" ? `${text} (context window exceeded: ${e.message})` : text;
			},
			...(this.o.pace !== undefined && { pace: this.o.pace }),
		}));
		const inner = this.runtime.streamSimple.bind(this.runtime) as unknown as StreamSimple;
		const guarded = gateway.stream(inner);
		// Pilihan "auto" diarahkan pi dulu ke model nyata, yang lalu masuk lagi lewat sini.
		(this.runtime as any).streamSimple = (model: Model<Api>, context: any, options: any) => (model.api === "pi-virtual" ? inner(model, context, options) : guarded(model, context, options));
	}

	/** Alamat yang terdaftar di pi ("" = GripHub Router), atau null sebelum ada. */
	private providerBase: string | null = null;

	/** Dipanggil lagi setelah daftar model disegarkan. */
	registerModels(): void {
		const custom = this.s.isCustom();
		const base = custom ? this.s.client.baseUrl() : undefined;
		const models = this.s.models.snapshot().models.flatMap((m) => toPi(m, base) ?? []);
		const moved = this.providerBase !== null && this.providerBase !== (base ?? "");
		if (moved) {
			this.route = null;
			this.router = START;
			this.notAllowed.clear();
		}
		if (!models.length) {
			// Model milik alamat lama tidak boleh tertinggal.
			if (moved) this.runtime.unregisterProvider(PROVIDER);
			return;
		}
		this.providerBase = base ?? "";
		this.runtime.registerProvider(PROVIDER, { name: custom ? "Custom" : "GripHub", baseUrl: base ?? `${ROUTER_ORIGIN}/v1`, api: "openai-completions", apiKey: "griphub", models });
		this.runtime.registerVirtualModel({
			provider: PROVIDER,
			id: AUTO_MODEL,
			name: "Otomatis (Pintar)",
			thinkingLevels: ["off", "low", "medium", "high", "max"],
			contextWindow: 1_000_000,
			maxTokens: 32_768,
			route: (r) => this.routeRequest(r),
		});
		// Chat yang dibuka sebelum daftar model terbaca belum punya model; yang pindah endpoint masih memegang alamat lama.
		const held = this._session?.model;
		if (this._session && (held?.provider !== PROVIDER || moved)) {
			const m = (held?.provider === PROVIDER ? this.runtime.getModel(PROVIDER, held.id) : undefined) ?? this.runtime.getModel(PROVIDER, this.settings.model) ?? this.runtime.getModel(PROVIDER, AUTO_MODEL);
			if (m) void this._session.setModel(m, { persist: false }).catch((e) => this.s.log("model", e));
		}
	}

	/** Setelan yang berubah di luar chat ini. Model, tingkat berpikir, dan batas chat ini milik chatnya sendiri. */
	applySettings(next: Settings): void {
		const { model, thinking, sessionLimit, sandbox } = this.settings;
		if (next.dailyLimit !== this.settings.dailyLimit) this.budget.setLimit("daily", next.dailyLimit);
		this.settings = { ...next, model, thinking, sessionLimit, sandbox: sandbox && next.sandbox };
	}

	/** Pilihan pengguna untuk chat ini. Tersimpan di riwayatnya, jadi tetap berlaku saat chatnya dilanjutkan, juga dari HP. */
	setChatLimit(credits: number): void {
		this.budget.setLimit("session", credits);
		this.session.sessionManager.appendCustomEntry(ENTRY.limit, { v: 1, credits } satisfies LimitEntry);
	}

	get chosenLimit(): number | undefined {
		return chosenLimit(this.session.sessionManager.getEntries() as any[]);
	}

	/** Prompt buatan pengguna untuk chat ini, atau null. Hanya dari `/prompt` dan `--prompt`, tidak pernah dari berkas proyek. */
	get instructions(): string | null {
		return chosenInstructions(this.session.sessionManager.getEntries() as any[]);
	}

	/** Dipakai mulai giliran berikutnya, dan ikut chatnya saat dilanjutkan di mana pun. */
	setInstructions(text: string | null): void {
		this.session.sessionManager.appendCustomEntry(ENTRY.instructions, { v: 1, text } satisfies InstructionsEntry);
	}

	/** Batas bawaan ditulis di awal chat baru, untuk layar yang tidak punya baris status. */
	announceLimit(): void {
		// Batas kredit tidak berlaku di endpoint khusus.
		if (this.s.isCustom()) return;
		const credits = this.budget.limit("session");
		const balance = this.s.account.snapshot().account?.balance;
		if (credits > 0) this.session.sessionManager.appendCustomEntry(ENTRY.limit, { v: 1, credits, start: true, ...(balance !== undefined && { balance }) } satisfies LimitEntry);
	}

	/** Buku tarif yang berlaku. Endpoint khusus tidak punya tarif kredit GripHub, jadi semua model dianggap gratis. */
	private priceBook(): PriceBook {
		const a = this.s.account.snapshot();
		return this.s.isCustom() ? freeBook(this.s.models.snapshot().models) : a.book;
	}

	catalog(): CatalogEntry[] {
		const { models, health } = this.s.models.snapshot();
		const a = this.s.account.snapshot();
		const entries = catalog(models, this.priceBook(), a.modelUp, health);
		// Daftar OpenAI-compatible biasanya tidak menyebut jendela konteks; dipakai angka yang sama dengan `toPi`.
		return this.s.isCustom() ? entries.map((m) => ({ ...m, contextWindow: m.contextWindow ?? 128_000 })) : entries;
	}

	/** Repo di bawah folder ini, hanya kalau foldernya sendiri bukan bagian dari sebuah repo. */
	private async nearby(): Promise<string[]> {
		return (await gitPlaces(this.project)).dirs.length ? [] : gitProjects(this.project);
	}

	/** Chat terakhir sedang dikerjakan layanan, jadi yang dibuka chat baru. */
	lastWasHeld = false;

	async open(chat: OpenChat): Promise<void> {
		const pi = this.pi;
		await this.close();
		this.inPrompt = this.memory().text;
		await this.prepareSandbox();
		let sm: SessionManager;
		if (chat.kind === "memory") sm = pi.SessionManager.inMemory(this.project);
		else if (chat.kind === "file") sm = pi.SessionManager.open(chat.path, this.sessionDir, this.project);
		else if (chat.kind === "last") {
			sm = pi.SessionManager.continueRecent(this.project, this.sessionDir);
			this.lastWasHeld = this.heldByServer(sm.getSessionFile());
			if (this.lastWasHeld) sm = pi.SessionManager.create(this.project, this.sessionDir);
		}
		else sm = pi.SessionManager.create(this.project, this.sessionDir, chat.id ? { id: chat.id } : undefined);
		this.mark(sm.getSessionFile());
		this.watchEntries(sm);
		const settingsManager = this.piSettings();
		// Batas ringkas dihitung dari model yang benar-benar menjawab, bukan dari pilihan "auto".
		settingsManager.getCompactionSettings = () => this.compactionSettings();
		const resourceLoader = new pi.DefaultResourceLoader({
			cwd: this.project,
			agentDir: this.s.paths.agent,
			settingsManager,
			noExtensions: true,
			noPromptTemplates: true,
			noThemes: true,
			noSkills: true,
			additionalSkillPaths: [join(this.s.paths.agent, "skills"), join(homedir(), ".agents", "skills"), ...(this.o.skillDirs ?? [])].filter((d) => existsSync(d)),
			systemPrompt: systemPrompt({ replyLanguage: this.settings.replyLanguage, script: this.o.script === true, allowed: this.allowedAlways(), guide: GUIDE, appGuide: APP_GUIDE }),
			appendSystemPrompt: [this.inPrompt, projectsNote(await this.nearby())].filter(Boolean),
			extensionFactories: [{ name: "griphub", factory: (api: ExtensionAPI) => this.extension(api) } as any],
		});
		await resourceLoader.reload();
		// Yang dipilih pengguna, bukan yang terakhir menjawab: pada "auto" keduanya berbeda.
		const old = sm.getBranch() as any[];
		const fromChat = old.some((e) => e.type === "message") ? old.findLast((e) => e.type === "model_change") : null;
		const model = (fromChat?.provider === PROVIDER ? this.runtime.getModel(PROVIDER, fromChat.modelId) : undefined) ?? this.runtime.getModel(PROVIDER, this.settings.model) ?? this.runtime.getModel(PROVIDER, AUTO_MODEL);
		const customTools = [...this.tools(), ...this.web.tools(), subagentTool((id, o, signal) => this.callAgent(id, o, signal), !this.o.script), ...(this.o.script ? [] : [jobTool(this.box !== null, (id, o) => this.job(id, o)), rememberTool((o, signal) => this.remember(o, signal)), askTool((q, signal) => this.askUser(q, signal)), ...(this.host.automation ? [automationTool((o, signal) => this.propose(o, signal))] : []), ...(this.host.remind ? [remindTool((o, signal) => this.remind(o, signal))] : [])])];
		const { session } = await pi.createAgentSession({
			cwd: this.project,
			agentDir: this.s.paths.agent,
			modelRuntime: this.runtime,
			...(model && { model }),
			...(!fromChat && { thinkingLevel: this.settings.thinking }),
			tools: [...customTools.map((t) => t.name), "mcp__*"],
			customTools,
			resourceLoader,
			sessionManager: sm,
			settingsManager,
		});
		this._session = session;
		session.subscribe((event) => this.onSession(event));
		await session.bindExtensions({ mode: this.o.script ? "print" : "tui", onError: (e: any) => this.s.log("extension", e?.error ?? e) } as any);
		this.registered.clear();
		this.offerMcp();
		this.router = START;
		this.route = null;
		this.compaction = new CompactionGuard();
		// Batas milik chatnya: yang dinaikkan atau dimatikan di chat sebelumnya tidak terbawa ke chat ini.
		this.budget.setLimit("session", chosenLimit(sm.getEntries() as any[]) ?? this.settings.sessionLimit);
		this.budget.startSession(sessionCredits(sm.getEntries() as any[]));
		this.turnCosts = turnCredits(sm.getBranch() as any[]).slice(-20);
		this.agents.all.clear();
		this.kept.clear();
		this.autoTurns = 0;
		this.refused.clear();
		this.noAutomation = false;
		this.web.reset();
		this.eyes = null;
		this.host.event({ type: "steps", steps: this.lastSteps() });
		this.clearNext();
		this.host.event({ type: "opened" });
	}

	/**
	 * Setiap entri dikabarkan tepat setelah tertulis. Kejadian pi tidak cukup: `message_end` tiba sebelum entrinya ada, dan
	 * `entry_appended` tidak terbit untuk pesan biasa.
	 */
	private watchEntries(sm: SessionManager): void {
		const all = sm as any;
		for (const name of ["appendMessage", "appendCustomEntry", "appendCustomMessageEntry", "appendCompaction", "appendModelChange", "appendThinkingLevelChange", "appendSessionInfo", "appendContextEdit"]) {
			const write = all[name];
			if (typeof write !== "function") continue;
			all[name] = (...args: unknown[]) => {
				const id = write.apply(sm, args);
				const entry: any = typeof id === "string" ? sm.getEntry(id) : undefined;
				if (entry) this.entryWritten(sm, entry);
				return id;
			};
		}
	}

	private entryWritten(sm: SessionManager, entry: any): void {
		const mine = entry.type === "message" && entry.message.role === "user" ? (this.reading.shift() ?? []) : [];
		this.host.event({ type: "entry", entry, ...(mine.length && { from: mine }) });
		for (const from of mine) {
			sm.appendCustomEntry(ENTRY.prompt, { v: 1, ...from, entry: entry.id } satisfies PromptEntry);
			this.host.event({ type: "read", from, entry: entry.id });
		}
	}

	private piSettings() {
		const manager = this.pi.SettingsManager.inMemory({
			retry: { enabled: false, provider: { maxRetries: 0 } },
			cacheWarming: "off",
			enableAnalytics: false,
			defaultProjectTrust: "never",
			steeringMode: "all",
			images: { autoResize: true },
		} as any);
		manager.setProjectTrusted(false);
		return manager;
	}

	private tools() {
		return agentTools(this.pi, {
			project: this.project,
			env: () => this.shellEnv(),
			sandboxed: this.box !== null,
			confine: (command, outside) => this.confine(command, outside),
			outputDir: () => outputDir(),
			secret: (p) => this.isSecret(p),
			steps: (steps) => {
				this.host.event({ type: "steps", steps });
			},
			plan: (plan, signal) => this.presentPlan(plan, signal),
		});
	}

	// --- subagent -------------------------------------------------------------------------------------------------------

	/** Setiap putaran subagent di chat ini, terlama lebih dulu; yang dari sebelum chat dibuka lagi disusun dari riwayatnya. */
	private agentRounds(): AgentRecord[] {
		const now = [...this.agents.all.values()].map((a): AgentRecord => ({ view: this.agents.view(a), task: a.task, report: a.report, outputs: a.outputs, ...(a.file !== undefined && { file: a.file }), ...(a.leaf !== undefined && { leaf: a.leaf }) }));
		return [...pastAgents(this.session.sessionManager.getBranch() as any[], (id) => this.agents.all.has(id), this.s.paths.agent), ...now];
	}

	/** Semua subagent di chat ini, terbaru lebih dulu. Putaran-putaran satu subagent digabung. */
	agentRecords(): AgentRecord[] {
		return grouped(this.agentRounds()).reverse();
	}

	/** Subagent yang salah satu putarannya bernama [id]. */
	agentRecord(id: string): AgentRecord | undefined {
		return pickAgent(this.agentRounds(), id, this.s.paths.agent);
	}

	/** Bekerja di luar giliran, atau laporannya belum diserahkan. Selama itu chatnya tidak boleh ditutup diam-diam. */
	get looseAgents(): number {
		return this.agents.background.length + this.reports.length;
	}

	private order(o: Pick<AgentOrder, "title" | "profile" | "task" | "back" | "by" | "kind">, past: AgentRecord[]): AgentOrder {
		const sm = this.session.sessionManager;
		const no = past[0]?.view.no ?? nextNo(sm.getEntries() as any[]);
		return { ...o, no, round: past.length + 1, file: sm.getSessionFile() ? `${sm.getSessionId()}/${no}.jsonl` : null, ...(past.length && { past }) };
	}

	/** Tool `subagent` dari agent utama. */
	private async callAgent(call: string, p: AgentCall, signal: AbortSignal | undefined): Promise<{ text: string; view: AgentView | null }> {
		let past: AgentRecord[] = [];
		if (p.id) {
			const rounds = this.agentRounds();
			past = rounds.filter((r) => r.view.no === p.id);
			if (!past.length) {
				const known = grouped(rounds).filter((r) => r.view.no !== undefined).slice(-10).map((r) => `${r.view.no}: ${r.view.title}`);
				return { text: known.length ? `There is no subagent with id ${p.id}. Known: ${known.join("; ")}.` : "There is no earlier subagent in this chat. Call it without id.", view: null };
			}
			// Yang sudah ada di chat ini bisa lebih longgar daripada yang dipilih pengguna untuk otomasinya.
			const only = this.meter?.terms.agent;
			const had = past.at(-1)!.view;
			if (only && (had.kind?.id ?? (had.profile === "full" ? "worker" : "reader")) !== only) return { text: `Refused: the user set this automation to be done by the prepared subagent "${only}", and subagent ${p.id} is another one. Call subagent without id.`, view: null };
			const live = this.agents.at(p.id);
			if (live) {
				if (!this.agents.say(live, plainText(p.task), "main")) return { text: `Subagent ${p.id} is already writing its report. Wait for that report, then send this again.`, view: null };
				return { text: `Subagent ${p.id} is still working and gets this now. The answer is part of its report.`, view: { ...this.agents.view(live), id: call, title: p.title, state: "sent", steps: [] } };
			}
		}
		// Otomasi yang memilih subagent-nya tidak bisa dialihkan ke yang lebih longgar.
		if (this.meter?.terms.agent && !past.length) p = { ...p, agent: this.meter.terms.agent };
		let kind: AgentKind | undefined;
		if (past.length) {
			const had = this.sameKind(past);
			if (had === null) return { text: `Subagent ${p.id} was a "${past.at(-1)!.view.as ?? past.at(-1)!.view.kind!.id}", and that one is no longer available, so it cannot go on. Start a new subagent if this is still needed.`, view: null };
			kind = had;
		} else if (p.agent) {
			const all = this.kinds();
			kind = all.find((k) => k.id === p.agent);
			if (!kind) return { text: `There is no prepared subagent called ${JSON.stringify(p.agent.slice(0, 60))}. Known: ${all.map((k) => k.id).join(", ")}. Call subagent without agent for anything else.`, view: null };
		}
		const profile = kind?.profile ?? past.at(-1)?.view.profile ?? p.profile;
		if (plainKind(kind)) kind = undefined;
		// Automasi berakhir bersama gilirannya, dan yang mengubah berkas harus tercakup oleh titik simpan giliran ini.
		const reads = profile === "read" && !kind?.commands.length;
		const back = p.background === true && reads && !this.meter;
		if (back && this.agents.background.length >= MAX_BACKGROUND) return { text: `Refused: ${MAX_BACKGROUND} background subagents are already working. Wait for their reports.`, view: null };
		const order = this.order({ title: p.title, profile, task: p.task, ...(back && { back: true as const }), ...(kind && { kind }) }, past);
		if (back) {
			this.setLoose(call, order);
			return { text: `Subagent ${order.no} works in the background. You are called with its report; go on with your other work, or end your turn.`, view: { id: call, title: p.title, profile, state: "sent", model: "", ms: 0, credits: 0, estimated: false, calls: 0, now: null, steps: [], no: order.no, round: order.round, back: true, ...(kind && { kind: { id: kind.id, from: kind.from }, as: kind.name }) } };
		}
		const r = await this.agents.run(call, order, signal);
		return { text: `${r.text}\n\n${p.background && !reads ? "[This ran in the foreground: only subagents that just read can work in the background.]\n" : ""}[subagent ${order.no}]`, view: r.view };
	}

	/**
	 * Pesan pengguna langsung ke satu subagent: disisipkan bila ia sedang bekerja, atau menjadi tugas susulan. Tanpa [text],
	 * yang terputus dilanjutkan. Yang boleh mengubah berkas memakai giliran chat ini, supaya `/undo` tetap mencakupnya.
	 */
	sendAgent(id: string, text: string | null): "sent" | "started" {
		const rounds = this.agentRounds();
		const no = rounds.find((r) => r.view.id === id)?.view.no;
		if (no === undefined) throw new EngineError("agent_gone", "this subagent cannot be continued");
		const said = text === null ? null : plainText(text).trim();
		const live = this.agents.at(no);
		if (live) {
			if (said === null) return "sent";
			if (this.agents.say(live, said, "user")) return "sent";
			throw new EngineError("agent_closing", "the subagent is writing its report");
		}
		const past = rounds.filter((r) => r.view.no === no);
		const kind = this.sameKind(past);
		if (kind === null) throw new EngineError("agent_gone", "the definition of this subagent is gone");
		this.launch(past[0]!.view.title, kind?.profile ?? past.at(-1)!.view.profile, said || GO_ON, kind, past);
		return "started";
	}

	/** Subagent bernama yang bisa dipakai sekarang. */
	kinds(): AgentKind[] {
		return this.o.kinds?.() ?? [];
	}

	/** Definisi subagent ini sekarang; undefined bila ia tidak bernama, null bila definisinya sudah tidak ada. */
	private sameKind(past: AgentRecord[]): AgentKind | undefined | null {
		const had = past.at(-1)?.view.kind;
		return had && (this.kinds().find((k) => k.id === had.id && k.from === had.from) ?? null);
	}

	/** Pengguna memberi tugas langsung ke satu subagent bernama. Mengembalikan id putarannya. */
	startAgent(id: string, text: string): string {
		const kind = this.kinds().find((k) => k.id === id);
		if (!kind) throw new EngineError("agent_gone", `no subagent called ${id}`);
		if (kind.profile === "full" && this._mode === "plan") throw new EngineError("agent_planned", "plan mode only reads");
		const task = plainText(text).trim();
		return this.launch(shorten(task.replace(/\s+/g, " "), 60), kind.profile, task, plainKind(kind) ? undefined : kind, []);
	}

	/** Satu putaran atas permintaan pengguna. Yang hanya membaca berjalan di luar giliran, yang lain menjadi giliran sendiri. */
	private launch(title: string, profile: AgentOrder["profile"], task: string, kind: AgentKind | undefined, past: AgentRecord[]): string {
		const reads = profile === "read" && !kind?.commands.length;
		if (!reads && this.busy) throw new EngineError("agent_busy", "the chat is working");
		const order = this.order({ title, profile, task, by: "user", ...(reads && { back: true as const }), ...(kind && { kind }) }, past);
		const call = `u_${randomUUID()}`;
		if (reads) this.setLoose(call, order);
		else {
			this.meter = null;
			this.autoTurns = 0;
			this.host.event({ type: "follow" });
			void this.drive(order.title, 0, true, async (session) => {
				this.run!.follow = new AbortController();
				const r = await this.agents.run(call, order, this.run!.follow.signal);
				const a = this.agents.all.get(call)!;
				// Pengguna sendiri yang memintanya: agent utama cukup tahu saat ia bekerja lagi.
				if (this.recorded(a)) await session.sendCustomMessage(this.agentNews([reportOf(a, r.text)]));
			}).catch((e) => this.s.log("agent", e));
		}
		return call;
	}

	/** Menjalankan satu putaran di luar giliran, lalu mengabarkan laporannya. */
	private setLoose(call: string, order: AgentOrder): void {
		const session = this.session;
		this.loose++;
		this.hold(true);
		void this.agents
			.run(call, order, undefined)
			.then((r) => this._session === session && this.reported(call, r.text))
			.catch((e) => this.s.log("agent", e))
			.then(() => (this.pending.length && !this.agents.leaving ? this.settle(session) : undefined))
			.catch((e) => this.s.log("settle", e))
			.finally(() => {
				if (--this.loose === 0 && this._session === session) this.host.event({ type: "calm" });
			});
	}

	private reported(call: string, text: string): void {
		const a = this.agents.all.get(call);
		if (!a || a.view.state === "cut" || !this.recorded(a)) return;
		this.reports.push({ a, text });
		if (this.agents.leaving) return;
		if (!this.agents.background.length) return this.handReports();
		this.gathering ??= setTimeout(() => this.handReports(), GATHER_MS).unref();
	}

	/** Menyerahkan semua laporan yang terkumpul. Yang diminta pengguna sendiri tidak membangunkan agent utama. */
	private handReports(): void {
		const all = this.gathered();
		if (all.length) this.deliver(this.agentNews(all.map((x) => reportOf(x.a, x.text))), all.every((x) => x.a.view.by === "user"));
	}

	private gathered(): Engine["reports"] {
		if (this.gathering) clearTimeout(this.gathering);
		this.gathering = null;
		return this.reports.splice(0);
	}

	private agentNews(all: Report[]): News {
		const line = (report: string) => (report.split("\n").find((l) => l.trim()) ?? "").replace(/^[#>*\-\s]+/, "").replace(/\*\*|`/g, "").trim();
		const items = all.map((r) => ({ id: r.view.id, no: r.no, title: r.title, state: r.view.state, ms: r.view.ms, credits: r.view.credits, ...(r.view.by && { by: r.view.by }), line: shorten(line(r.report), 200) }));
		const head = all.every((x) => x.view.by) ? "The user gave a subagent a task directly, and it is finished. Nothing is asked of you now." : `${all.length === 1 ? "A background subagent is" : `${all.length} background subagents are`} finished. This is automatic, not from the user. Use it for the task it belongs to; if nothing is left to do, give the user the result.`;
		const reports = all.map(({ view, no, task, text }) => `<subagent-report id="${no}" title="${view.title.replace(/["<>]/g, "'")}">\n${view.by ? `The user asked: ${shorten(task, 2_000).replaceAll("<", "&lt;")}\n\n` : ""}${text.replace(/<(\/?\s*)subagent-report/gi, "&lt;$1subagent-report")}\n</subagent-report>`);
		return { customType: AGENT_NEWS, content: [head, ...reports].join("\n\n"), display: false, details: { title: items.map((x) => x.title).join(", "), state: items.every((x) => x.state === "stopped") ? "stopped" : "done", items } };
	}

	private agentBegan(a: Subagent): void {
		const { no, past, round, file, back, by } = a.order;
		const from = past?.at(-1)?.leaf ?? null;
		// Tugasnya sudah ada di panggilan tool-nya, kecuali bila pengguna yang memberikannya.
		a.entry = this.session.sessionManager.appendCustomEntry(ENTRY.agent, { v: 1, no, call: a.view.id, title: a.view.title, profile: a.view.profile, task: by ? a.task : "", file, from, round, ...(back && { back }), ...(by && { by }), ...(a.view.kind && { kind: a.view.kind, as: a.view.as }) } satisfies AgentStart);
	}

	/** Awal putaran ini masih ada di cabang yang aktif, jadi belum dibuang oleh `/undo`. */
	private recorded(a: Subagent): boolean {
		return this._session !== null && (this.session.sessionManager.getBranch() as any[]).some((e) => e.id === a.entry);
	}

	private agentClosed(a: Subagent): void {
		a.leaf = a.session?.sessionManager.getLeafId() ?? a.order.past?.at(-1)?.leaf ?? null;
		if (!this.recorded(a)) return;
		const { id, state, back, by } = a.view;
		this.session.sessionManager.appendCustomEntry(ENTRY.agent, { v: 1, no: a.order.no, call: id, state, leaf: a.leaf, ...((back || by) && { view: this.agents.view(a), report: a.report }) } satisfies AgentEnd);
	}

	/** Setelah chatnya mundur: subagent yang dimulai di bagian yang dibuang tidak lagi milik chat ini. */
	private dropAgents(): void {
		for (const a of [...this.agents.all.values()]) {
			if (this.recorded(a)) continue;
			this.agents.kill(a);
			this.agents.all.delete(a.view.id);
		}
		this.reports = this.reports.filter((r) => this.recorded(r.a));
	}

	/**
	 * Laporan yang sudah jadi sebelum chat ini dibuka lagi, tetapi belum pernah masuk ke percakapan agent utama: GripHub
	 * ditutup atau mati selagi laporannya menunggu dibaca. Yang masih dipegang proses ini diserahkan lewat jalur biasa.
	 */
	private missed(): News | undefined {
		const told = new Set<string>((this.session.sessionManager.getBranch() as any[]).flatMap((e) => (e.type === "custom_message" && e.customType === AGENT_NEWS ? (e.details?.items ?? []).map((x: any) => x.id) : [])));
		const rounds = this.agentRounds();
		const left = rounds.filter((r) => r.view.back && r.view.no !== undefined && r.view.state !== "cut" && !isLive(r.view) && !told.has(r.view.id) && !this.agents.all.has(r.view.id)).slice(-MAX_MISSED);
		if (!left.length) return undefined;
		return this.agentNews(left.map((r) => ({
			view: r.view, no: r.view.no!, title: rounds.find((x) => x.view.no === r.view.no)!.view.title, task: r.task, report: r.report,
			text: [r.view.state !== "done" && "[This report is partial: the subagent stopped early]", r.report.trim() || "(no report)"].filter(Boolean).join("\n\n"),
		})));
	}

	/** Yang terputus dan belum pernah disebut ke agent utama. */
	private cutNote(): { customType: string; content: string; display: false; details: { calls: string[] } } | undefined {
		const branch = this.session.sessionManager.getBranch() as any[];
		const told = new Set<string>(branch.flatMap((e) => (e.type === "custom_message" && e.customType === "griphub.agents.cut" ? e.details?.calls ?? [] : e.type === "message" && e.message.role === "toolResult" && e.message.details?.state !== "sent" ? [e.message.toolCallId] : [])));
		const cut = grouped(this.agentRounds()).filter((r) => r.view.state === "cut" && r.view.no !== undefined && !told.has(r.view.id));
		if (!cut.length) return undefined;
		return { customType: "griphub.agents.cut", content: `These subagents were interrupted because GripHub Code was closed. Their conversations are saved: call subagent with the id to let one go on, only if its report is still needed.\n${cut.slice(-10).map((r) => `- ${r.view.no}: ${r.view.title}`).join("\n")}`, display: false, details: { calls: cut.map((r) => r.view.id) } };
	}

	/** Percakapan untuk satu putaran. `old`: isinya melanjutkan putaran sebelumnya. */
	private agentStore(a: Subagent): { sm: SessionManager; old: boolean } {
		const { SessionManager: SM } = this.pi;
		const o = a.order;
		const last = o.past?.at(-1);
		if (o.file === null) {
			const kept = last && this.kept.get(o.no);
			const sm = kept ?? SM.inMemory(this.project);
			this.kept.set(o.no, sm);
			if (kept && last.leaf) kept.branch(last.leaf);
			return { sm, old: kept !== undefined && kept.getLeafId() !== null };
		}
		const path = agentPath(this.s.paths.agent, o.file);
		try {
			if (!path) throw new Error(`not a subagent file: ${o.file}`);
			if (last?.file) ownFile(this.s.paths.agent, last.file, dirname(o.file), o.no);
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
				// Berkas kosong membuat pi menulis sejak entri pertama, bukan baru setelah jawaban pertama.
				writeFileSync(path, "", { flag: "wx", mode: 0o600 });
			}
			const sm = SM.open(path, dirname(path), this.project);
			if (last?.leaf && sm.getEntry(last.leaf)) sm.branch(last.leaf);
			else if (!last || last.leaf) sm.resetLeaf();
			return { sm, old: sm.getLeafId() !== null };
		} catch (e) {
			this.s.log("agent file", e);
			return { sm: SM.inMemory(this.project), old: false };
		}
	}

	/** Model untuk subagent menurut pilihannya. Model yang disebut namanya tetapi sedang tidak bisa dipakai diganti model chat. */
	private agentModel(want: string, task: string): string {
		if (want === "hemat") return this.cheapest(30_000);
		if (want === "pintar") {
			const signals = { text: task, images: 0, contextTokens: 30_000 };
			const found = select(this.catalog(), this.need(32_000, false), Math.min(classify(signals).level, this.settings.smartMax) as Level, this.priceBook(), this.ledger);
			if (found.ok) return found.choice.model.id;
		} else if (want !== "chat" && !this.notAllowed.has(want) && !this.settings.blockedModels.includes(want) && this.catalog().some((m) => m.id === want && !m.down && m.endpoint !== "images")) return want;
		return this.isAuto && !this.route ? this.cheapest(30_000) : this.currentModel();
	}

	/** Alasan menolak menurut batas milik subagent-nya sendiri, di atas izin chat. Hanya bisa mempersempit. */
	private narrowed(a: Subagent, tool: string, input: Record<string, unknown>): string | null {
		const ctx = { project: this.project, home: homedir(), dataDir: this.s.paths.dir };
		const { kind } = a.order;
		const read = a.view.profile === "read";
		if (!read && !kind?.commands.length && !kind?.paths.length) return null;
		if (tool === "edit" || tool === "write") {
			if (read) return READ_ONLY;
			if (!kind!.paths.length) return null;
			const root = realTarget(this.project);
			// Setiap ejaan yang mungkin dibuka tool-nya harus berada di dalam.
			const inside = toolPaths(input.path, homedir()).every((x) => {
				const to = realTarget(resolve(this.project, x));
				return to !== null && root !== null && kind!.paths.some((p) => isInside(to, join(root, p)));
			});
			return inside ? null : `Refused: this subagent may only change files in ${kind!.paths.join(", ")}. Describe the other change in the report.`;
		}
		// Di atas aturan mode chat, yang lebih ketat selalu menang: di sini hanya yang membaca, dan yang disebut satu per satu.
		if (checkTool(tool, tool === "grep" ? { path: input.path } : input, ctx, "plan", this.rules).decision !== "deny") return null;
		if (tool === "bash" && kind?.commands.length) {
			const named = kind.commands.map((c) => parseRule(c, this.project)).filter((r): r is PolicyRule => typeof r === "object");
			if (checkCommand(String(input.command ?? ""), ctx, "ask_all", [], named).decision === "allow") return null;
			return `Refused: besides read-only commands, this subagent may only run: ${kind.commands.join("; ")}. Go on without it, and say in the report what was skipped.`;
		}
		return read ? READ_ONLY : "Refused: this subagent may only change files in its own folders with edit and write, and run read-only commands. Say in the report what was skipped.";
	}

	/** Percakapan subagent: tanpa skill, dengan penjaga izin yang sama dan tool yang lebih sedikit. */
	private async openAgent(a: Subagent): Promise<{ session: AgentSession; text: string }> {
		const pi = this.pi;
		const read = a.view.profile === "read";
		// Membaca diserahkan ke model murah; yang mengubah kode memakai model chat.
		const past = a.order.past ?? [];
		// Putaran berikutnya memakai model yang sama selama masih boleh, supaya cache dan caranya berpikir tidak terbuang.
		const same = past.at(-1)?.view.model;
		const usable = same && !this.notAllowed.has(same) && !this.settings.blockedModels.includes(same) && this.catalog().some((m) => m.id === same && !m.down) ? same : null;
		const { kind } = a.order;
		const id = usable ?? this.agentModel(kind?.model ?? (read ? "hemat" : "chat"), a.order.task);
		const model = this.runtime.getPhysicalModel(PROVIDER, id);
		if (!model) throw new EngineError("unknown_model", `unknown model ${id}`);
		const store = this.agentStore(a);
		const { sm } = store;
		let { old } = store;
		// Tanpa peringkasan, percakapan yang sudah penuh tidak menyisakan ruang untuk bekerja.
		const usage = old ? (sm.getBranch() as any[]).findLast((e) => e.type === "message" && e.message.role === "assistant" && e.message.usage?.input)?.message.usage : null;
		if (usage && usage.input + usage.cacheRead + usage.cacheWrite + usage.output > model.contextWindow * 0.5) {
			sm.resetLeaf();
			old = false;
		}
		const settingsManager = this.piSettings();
		settingsManager.getCompactionSettings = () => ({ enabled: false, reserveTokens: 16_384, keepRecentTokens: 20_000 });
		const actor: Actor = { agent: a, guard: () => a.guard, session: () => a.session! };
		const resourceLoader = new pi.DefaultResourceLoader({
			cwd: this.project,
			agentDir: this.s.paths.agent,
			settingsManager,
			noExtensions: true,
			noPromptTemplates: true,
			noThemes: true,
			noSkills: true,
			systemPrompt: AGENT_PROMPT(a.view.profile, this.o.script ? scriptLimits(this.allowedAlways()) : "", kind),
			appendSystemPrompt: [],
			extensionFactories: [{ name: "griphub", factory: (api: ExtensionAPI) => this.guardTools(api, actor) } as any],
		});
		await resourceLoader.reload();
		const names = new Set(["read", "grep", "find", "bash", "web_search", "web_fetch", ...(read ? [] : ["edit", "write"])]);
		const customTools = [...this.tools(), ...this.web.tools()].filter((t) => names.has(t.name));
		const { session } = await pi.createAgentSession({
			cwd: this.project, agentDir: this.s.paths.agent, modelRuntime: this.runtime, model, thinkingLevel: (kind ? kind.model === "hemat" : read) ? "low" : this.session.thinkingLevel,
			tools: customTools.map((t) => t.name), customTools, resourceLoader, sessionManager: sm, settingsManager,
		});
		a.session = session;
		a.view.model = model.id;
		this.owners.set(session.sessionId, { kind: "agent", id: a.view.id });
		await session.bindExtensions({ mode: "print", onError: (e: any) => this.s.log("extension", e?.error ?? e) } as any);
		return { session, text: past.length && !old ? retold(past, a.order.task) : a.order.task };
	}

	private async close(): Promise<void> {
		if (!this._session) return;
		// Sebelum chatnya dihentikan, supaya yang ditunggu agent utama pun tercatat terputus.
		if (this.agents.active.length) this.agents.leaving = true;
		await this.jobs.close();
		for (const lane of ["steer", "queue"] as const) this.waiting[lane] = this.handing[lane] = [];
		this.reading = [];
		this.steered = [];
		await Promise.all([this._session.abort(), this.agents.leave()]);
		// Laporan yang belum sempat diserahkan tetap dibaca agent utama saat chatnya dibuka lagi.
		const left = this.gathered();
		if (left.length) await this._session.sendCustomMessage(this.agentNews(left.map((x) => reportOf(x.a, x.text)))).catch((e) => this.s.log("agent", e));
		this._session.dispose();
		this._session = null;
		this.mark(undefined);
	}

	/** Penanda chat yang terbuka. Gagal menulisnya bukan alasan untuk gagal membuka chat. */
	private mark(chat: string | undefined): void {
		try {
			this.openChats.set(chat);
		} catch (e) {
			this.s.log("open", e);
		}
	}

	/** Layanan hanya memegang chatnya selagi bekerja, supaya terminal bisa membukanya di antaranya. */
	hold(on: boolean): void {
		// Subagent di luar giliran masih menulis ke berkas chatnya.
		if (!on && this.loose) return;
		if (this._session) this.mark(on ? this._session.sessionManager.getSessionFile() : undefined);
	}

	/** Chat ini sedang dikerjakan layanan untuk HP. Dua penulis di satu berkas akan memisahkan riwayatnya. */
	heldByServer(path: string | undefined): boolean {
		return path !== undefined && this.openChats.holder(path) === "server";
	}

	async dispose(): Promise<void> {
		await this.close();
		await Promise.race([this.mcp.close(), new Promise((r) => setTimeout(r, 2_500).unref())]);
		await this.ledger.save().catch(() => {});
		this.checkpoints?.dispose();
		await this.runtime?.dispose().catch(() => {});
	}

	/** Pekerjaan rumah sekali per pembukaan, di latar. */
	housekeeping(): void {
		// Folder sementara yang tidak bisa ditulis bukan alasan untuk gagal dibuka.
		try {
			pruneOutputs(outputDir());
		} catch (e) {
			this.s.log("outputs", e);
		}
		try {
			sweepAgents(this.s.paths.agent);
		} catch (e) {
			this.s.log("agents", e);
		}
		void this.points().then((c) => c?.prune()).catch(() => {});
	}

	private lastSteps(): Step[] {
		for (const e of [...(this.session.sessionManager.getBranch() as any[])].reverse()) {
			if (e.type === "message" && e.message.role === "user") return [];
			if (e.type === "message" && e.message.role === "toolResult" && e.message.toolName === "todo") return e.message.details?.steps ?? [];
		}
		return [];
	}

	// --- lingkungan perintah --------------------------------------------------------------------------------------------

	/** Environment perintah pengguna: utuh seperti di shell-nya, tanpa kunci GripHub dan variabel pi. */
	shellEnv(): NodeJS.ProcessEnv {
		return Object.fromEntries(Object.entries({ ...process.env, ...this.s.hidden }).filter(([k]) => !/^(?:PI_|GRIPHUB_)/.test(k)));
	}

	get testStore(): string {
		return join(this.s.paths.dir, "tests.json");
	}

	private places() {
		return { project: this.project, home: homedir(), dataDir: this.s.paths.dir };
	}

	private isSecret(path: string): boolean {
		const target = realTarget(join(this.project, path)) ?? join(this.project, path);
		return isSecretPath(target, this.places());
	}

	// --- mode dan aturan izin ------------------------------------------------------------------------------------------

	get mode(): Mode {
		return this._mode;
	}

	/** Mode yang sedang berlaku. Giliran terjadwal tidak pernah memakai Bypass milik chatnya, hanya miliknya sendiri. */
	get acting(): Mode {
		const perm = this.meter?.terms.perm;
		if (!perm || this._mode === "plan" || this._mode === "script") return this._mode;
		if (perm === "read") return "ask_all";
		if (perm === "bypass") return "bypass";
		return this._mode === "bypass" ? (this.settings.mode === "ask_all" ? "ask_all" : "ask_risky") : this._mode;
	}

	/**
	 * Mode untuk satu pelaku. Subagent di latar tidak termasuk giliran mana pun, jadi yang berlaku mode chatnya sendiri:
	 * Bypass dan perintah yang diizinkan milik otomasi tidak pernah sampai ke sana.
	 */
	private modeOf(agent: Subagent | null): Mode {
		return agent?.view.back ? this._mode : this.acting;
	}

	/** Bypass dimatikan di server: giliran terjadwal yang sedang jalan pun bertanya lagi. */
	dropBypass(): void {
		if (this.meter?.terms.perm === "bypass") this.meter.terms.perm = "ask";
	}

	setMode(mode: Mode): void {
		if (mode === this._mode) return;
		if (mode === "plan") {
			this.before = this._mode;
			this.planNote = PLAN_NOTE;
		} else if (this._mode === "plan") this.planNote = this.session.messages.length ? PLAN_OFF_NOTE : null;
		this._mode = mode;
		this.host.event({ type: "mode", mode });
	}

	savedRules(): PolicyRule[] {
		return this.rules.filter((r) => !this.o.extraRules?.includes(r));
	}

	private async saveRules(add: PolicyRule[]): Promise<void> {
		this.rules.push(...add);
		await updateStore(permissionStore(this.saved), (all) => ({ ...all, [this.project]: [...(all[this.project] ?? []), ...add.map((r) => ({ ...r, createdAt: Date.now() }))] }));
	}

	async removeRule(rule: PolicyRule): Promise<void> {
		const same = (a: PolicyRule, b: PolicyRule) => JSON.stringify([a.effect, a.argv, a.redirects, a.env, a.at]) === JSON.stringify([b.effect, b.argv, b.redirects, b.env, b.at]);
		this.rules = this.rules.filter((r) => !same(r, rule));
		await updateStore(permissionStore(this.saved), (all) => ({ ...all, [this.project]: (all[this.project] ?? []).filter((r) => !same(r, rule)) }));
	}

	/**
	 * Satu pertanyaan pada satu waktu, walaupun tool berjalan bersamaan. [refuse]: jawaban bila tidak ada yang bisa
	 * ditanya, untuk giliran jadwal; tanpa itu pertanyaannya tetap diajukan, tetapi tidak ditunggu selamanya.
	 */
	private ask<T>(ask: (signal: AbortSignal | undefined) => Promise<T>, signal?: AbortSignal, cut?: () => T, refuse?: () => T): Promise<T> {
		const meter = this.meter;
		if (meter && refuse && meter.terms.denyAfter === 0) return Promise.resolve(refuse());
		// Pertanyaan yang diputus dari luar tidak menunggu tampilannya: jawabannya langsung yang paling aman.
		const run = !signal || !cut ? ask : (signal: AbortSignal | undefined): Promise<T> => {
			if (signal!.aborted) return Promise.resolve(cut());
			let stop: () => void = () => {};
			const aborted = new Promise<T>((done) => signal!.addEventListener("abort", (stop = () => done(cut())), { once: true }));
			return Promise.race([ask(signal), aborted]).finally(() => signal!.removeEventListener("abort", stop));
		};
		const timed = !meter ? () => run(signal) : async (): Promise<T> => {
			// Lama menunggu pengguna bukan lama kerja.
			meter.pause();
			const late = new AbortController();
			const timer = cut && setTimeout(() => late.abort(), meter.terms.denyAfter || LONGEST_WAIT_MS);
			try {
				const both = cut ? AbortSignal.any([late.signal, ...(signal ? [signal] : [])]) : signal;
				const waited = cut && new Promise<T>((done) => late.signal.addEventListener("abort", () => done(cut()), { once: true }));
				const answer = await (waited ? Promise.race([run(both), waited]) : run(both));
				return late.signal.aborted && !signal?.aborted ? (refuse ?? cut!)() : answer;
			} finally {
				clearTimeout(timer);
				meter.resume();
			}
		};
		const next = this.asking.then(timed, timed);
		this.asking = next.catch(() => {});
		return next;
	}

	/** Mencatat langkah yang dilewati giliran jadwal, dan mengembalikan yang dibaca model. */
	private skip(what: string, rule?: string): { block: true; reason: string } {
		const all = this.run?.refused;
		const said = [...maskSecrets(plainText(what), (k) => `hidden: ${k.replace("_", " ")}`).text.replace(/\s+/g, " ").trim()].slice(0, 200).join("");
		if (all && all.length < MAX_REFUSED && !all.some((x) => x.what === said)) all.push({ what: said, ...(rule !== undefined && said === rule && { rule }) });
		return { block: true, reason: "Refused: this automation runs without anyone to approve it, so this step is skipped. Do not try another way to do the same thing. Continue with the rest, and say at the end what was skipped." };
	}

	/** Perintah yang bisa diizinkan untuk jadwal ini persis seperti tertulis. */
	private offer(command: string): string | undefined {
		const c = command.trim();
		if (!c || c.length > 200 || c !== c.replace(/\s+/g, " ")) return undefined;
		const rule = parseRule(c, this.project);
		if (typeof rule === "string") return undefined;
		return checkTool("bash", { command: c }, this.places(), this.acting, this.rules, [...(this.meter?.terms.rules ?? []), rule]).decision === "allow" ? c : undefined;
	}

	private guardTools(pi: ExtensionAPI, who: Actor): void {
		pi.on("tool_call", async (event, ctx) => {
			try {
				return await this.gate(who, event.toolCallId, event.toolName, event.input as Record<string, unknown>, ctx.signal);
			} catch (e) {
				// Pemeriksa yang gagal tidak boleh berarti lolos.
				this.s.log("gate", e);
				return { block: true, reason: `GripHub Code: ${(e as Error).message}` };
			}
		});
		pi.on("tool_result", (event, ctx) => this.afterTool(event, who, ctx.signal));
	}

	/** Menyamakan tool MCP di chat ini dengan yang sedang tersedia. */
	private offerMcp(): void {
		if (!this.api || !this._session) return;
		const tools = this.mcp.tools();
		for (const t of tools) {
			const shape = JSON.stringify([t.description, t.parameters]);
			if (this.registered.get(t.name) === shape) continue;
			this.registered.set(t.name, shape);
			this.api.registerTool(t);
		}
		const now = this.api.getActiveTools();
		const names = new Set(tools.map((t) => t.name));
		const want = [...now.filter((n) => !n.startsWith("mcp__")), ...names];
		if (want.length !== now.length || want.some((n) => !now.includes(n))) this.api.setActiveTools(want);
	}

	private extension(pi: ExtensionAPI): void {
		this.api = pi;
		pi.on("cache_warming_decision", () => ({ action: "stop" as const }));
		// Saran yang dulu tertulis sebagai format tool tidak dikirim lagi, supaya modelnya tidak menirunya.
		pi.on("context", (event) => {
			let changed = false;
			for (const m of event.messages as any[])
				for (const c of m.role === "assistant" && Array.isArray(m.content) ? m.content : []) {
					const text = c.type === "text" ? withoutCalls(c.text) : "";
					if (!text || text === c.text) continue;
					c.text = text;
					changed = true;
				}
			return changed ? { messages: event.messages } : undefined;
		});
		pi.on("before_agent_start", (event) => {
			const own = this.instructions;
			if (own) event.systemPromptOptions.sections[INSTRUCTIONS] = sessionInstructions(own);
			if (!this.o.script && this.settings.suggest === "session") event.systemPromptOptions.sections[NEXT_SECTION] = NEXT_NOTE;
			const kinds = this.kinds().filter((k) => !plainKind(k));
			if (kinds.length) event.systemPromptOptions.sections[KINDS] = kindsSection(kinds);
			const content = this.planNote;
			if (!content) return undefined;
			// Mode rencana diingatkan di setiap pesan; catatan "selesai" cukup sekali.
			if (this._mode !== "plan") this.planNote = null;
			return { message: { customType: "griphub.mode", content, display: false, details: undefined } };
		});
		pi.on("before_agent_start", () => {
			const message = this.cutNote();
			return message && { message };
		});
		pi.on("before_agent_start", () => {
			const message = this.missed();
			return message && { message };
		});
		this.guardTools(pi, { agent: null, guard: () => this.guard, session: () => this.session });
		pi.on("session_before_compact", async (event) => {
			const model = this.limitsModel();
			if (!model) return undefined;
			const streamFn = ((m: any, c: any, opts: any) => this.runtime.streamSimple(m, c, opts)) as any;
			const instructions = [COMPACT_NOTE, event.customInstructions].filter(Boolean).join("\n\n");
			const result = await this.pi.compact(event.preparation, model, "griphub", undefined, instructions, event.signal, "low", streamFn, undefined, { enabled: false, maxRetries: 0, baseDelayMs: 0 } as any);
			return { compaction: { ...result, summary: `${result.summary}\n\n${this.keepsake(event.branchEntries as any[], event.preparation.firstKeptEntryId)}` } };
		});
		pi.on("session_compact", () => this.compaction.succeeded());
		pi.on("session_compact_failed", (event) => {
			if (event.aborted) return;
			this.compaction.failed(this.contextTokens());
			if (this.compaction.stopped) this.host.event({ type: "notice", code: "compaction_stopped" });
		});
	}

	/** Yang tidak boleh hilang oleh ringkasan: pesan asli pengguna, langkah kerja, dan berkas yang sudah diubah. */
	private keepsake(entries: any[], firstKept: string): string {
		const gone = entries.slice(0, Math.max(0, entries.findIndex((e) => e.id === firstKept)));
		const messages: string[] = [];
		const files = new Set<string>();
		let steps: Step[] = [];
		for (const e of entries) {
			if (e.type !== "message") continue;
			const m = e.message;
			if (m.role === "user" && gone.includes(e)) messages.push(shorten(userText(m), 1_500));
			if (m.role === "toolResult" && !m.isError && m.toolName === "todo") steps = m.details?.steps ?? steps;
			if (m.role === "assistant") for (const c of m.content) if (c.type === "toolCall" && (c.name === "edit" || c.name === "write") && c.arguments?.path) files.add(String(c.arguments.path));
		}
		// Yang terbaru lebih penting bila semuanya tidak muat.
		const kept: string[] = [];
		let room = 12_000;
		for (const m of messages.reverse()) {
			if (m.length > room) break;
			room -= m.length;
			kept.unshift(m);
		}
		const agents = grouped(pastAgents(entries)).filter((r) => r.view.no !== undefined).slice(-10).map((r) => `- ${r.view.no}: ${r.view.title}`);
		const mark = { todo: "[ ]", active: "[~]", done: "[x]" } as const;
		return [
			kept.length && `## User messages, word for word\n${kept.map((m) => `> ${m.replace(/\n/g, "\n> ")}`).join("\n\n")}`,
			steps.length && `## Steps\n${steps.map((s) => `${mark[s.state]} ${s.text}`).join("\n")}`,
			agents.length && `## Subagents that can be continued by id\n${agents.join("\n")}`,
			files.size && `## Files changed so far\n${[...files].slice(-60).map((f) => `- ${f}`).join("\n")}`,
		]
			.filter(Boolean)
			.join("\n\n");
	}

	// --- penjaga izin ---------------------------------------------------------------------------------------------------

	private async gate(who: Actor, call: string, tool: string, input: Record<string, unknown>, signal: AbortSignal | undefined): Promise<{ block: true; reason: string; terminate?: boolean } | undefined> {
		const run = this.run;
		const agent = who.agent;
		// Di layar, izin untuk subagent tampil di baris subagent-nya.
		const id = agent?.view.id ?? call;
		if (agent) {
			const no = this.agents.refuse(agent, tool, input);
			if (no) return { block: true, reason: no };
		}
		const count = agent ? "ok" : this.guard.before(tool, input);
		if (count === "end") {
			if (run) run.stop = "limit";
			this.stopped ??= "limit";
			return { block: true, reason: "Tool-call limit reached; the run is ending.", terminate: true };
		}
		if (count === "limit") {
			this.stopped ??= "limit";
			return { block: true, reason: "The tool-call limit for this request is used up. Do not call more tools: tell the user what is done and what is left." };
		}
		if (count === "loop") {
			const answer = await this.ask<LoopAnswer>((s) => this.host.loop(tool, input, s), signal, () => ({ action: "stop" }));
			if (signal?.aborted) return { block: true, reason: "The user stopped the work here.", terminate: true };
			if (answer.action === "stop") {
				if (run) run.stop = "loop";
				this.stopped ??= "loop";
				queueMicrotask(() => void this.session.abort());
				return { block: true, reason: "Stopped: the same call was repeated without a new result.", terminate: true };
			}
			this.guard.forgive();
			if (answer.action === "direct") return { block: true, reason: `The user stopped this repeated call and gives this direction: ${answer.note}` };
		}
		const only = agent ? undefined : this.meter?.terms.agent;
		if (only && !["subagent", "todo", "find", "read", "grep"].includes(tool)) return { block: true, reason: `Refused: the user set this automation to be done by the prepared subagent "${only}". Call subagent with agent "${only}" and the whole task; it can do this step within its own limits.` };
		if (tool === "todo" || tool === "find" || tool === "remember" || tool === "ask" || tool === "remind" || tool === "automation") return undefined;
		if (tool === "job") {
			if (input.action !== "start") return undefined;
			if (typeof input.command !== "string" || !input.command.trim()) return { block: true, reason: "start needs a command." };
			if (this.jobs.active.length >= MAX_JOBS) return { block: true, reason: `Already ${MAX_JOBS} jobs are running. Stop one, or wait to be called.` };
			// Izinnya persis seperti perintah biasa.
			const no = await this.gateTool(who, call, "bash", { command: input.command, ...(input.unsandboxed === true && { unsandboxed: true }) }, signal, true);
			const v = this.verdicts.get(`|${call}`);
			if (!no && v) this.startRules.set(call, { redact: v.redact, outside: v.outside });
			return no;
		}
		return this.gateTool(who, call, tool, input, signal);
	}

	/** Perintah yang tidak perlu ditanyakan, seperti tertulis; yang dari folder lain dilewati supaya tidak menyesatkan. */
	private allowedAlways(): string[] {
		return [...new Set(this.rules.filter((r) => r.effect === "allow" && !r.at && !r.env.length).map((r) => ruleText(r, "en")))].slice(0, 20);
	}

	private async gateTool(who: Actor, call: string, tool: string, input: Record<string, unknown>, signal: AbortSignal | undefined, background = false): Promise<{ block: true; reason: string; terminate?: boolean } | undefined> {
		const run = this.run;
		const agent = who.agent;
		const id = agent?.view.id ?? call;
		if (tool === "subagent") return this.acting === "plan" && (Number(input.id) > 0 ? this.agentRounds().findLast((r) => r.view.no === Number(input.id))?.view.profile : typeof input.agent === "string" && input.agent.trim() ? this.kinds().find((k) => k.id === String(input.agent).trim().toLowerCase())?.profile : input.profile) === "full" ? { block: true, reason: "Plan mode only allows subagents with the read profile." } : undefined;
		if (tool === "web_search" || tool === "web_fetch") return this.gateWeb(who, call, tool, input, signal);
		if (tool.startsWith("mcp__")) return this.gateMcp(call, tool, input, signal);
		if (tool === "present_plan") return this.acting === "plan" ? undefined : { block: true, reason: "Plan mode is off. Continue with the work directly." };
		const ctx = { project: this.project, home: homedir(), dataDir: this.s.paths.dir };
		const mode = this.modeOf(agent);
		// Tool pencarian ghc melewati berkas rahasia sendiri, jadi yang dinilai hanya letaknya.
		const verdict = checkTool(tool, tool === "grep" ? { path: input.path } : input, ctx, mode, this.rules, agent?.view.back ? undefined : this.meter?.terms.rules);
		let asked = false;
		const narrow = agent && this.narrowed(agent, tool, input);
		if (narrow) return { block: true, reason: narrow };
		const early = agent && this.overlap(agent, tool, input);
		if (early) return { block: true, reason: early };
		if (verdict.decision === "deny") {
			this.denied.push(verdict);
			if (!agent) this.host.event({ type: "decision", id, verdict, answer: "auto-denied" });
			return { block: true, reason: mode === "plan" ? "Refused: plan mode only allows reading. Put this in the plan instead." : deniedNote(reasons(verdict.concerns, "en"), this.o.script === true, this.allowedAlways()) };
		}
		// Di luar sandbox selalu ditanyakan, juga untuk perintah yang biasanya jalan sendiri atau sudah disetujui selamanya.
		const outside = tool === "bash" && input.unsandboxed === true && this.box !== null && this.settings.sandbox && mode !== "bypass" && this.profileOf(String(input.command ?? "")) !== "none";
		if (agent?.view.back && (outside || verdict.decision === "ask")) return { block: true, reason: ALONE };
		if (outside && this.o.script) return { block: true, reason: "Refused: nobody can approve running this without the sandbox. Report what is blocked." };
		if (outside) {
			this.host.event({ type: "decision", id, verdict, answer: "asked" });
			const denied = await this.askPermission(id, { tool, input, verdict, reason: this.lastWords(who), unsandboxed: true, ...(agent && { agent: agent.view.title }), ...(background && { background }) }, signal);
			if (denied) return denied;
			asked = true;
		} else if (verdict.decision === "ask" && !(tool === "bash" && (mode !== "ask_all" || this.meter?.terms.perm === "read") && !verdict.redact && (await this.verifier.approved(String(input.command ?? ""))))) {
			this.host.event({ type: "decision", id, verdict, answer: "asked" });
			const denied = await this.askPermission(id, { tool, input, verdict, reason: this.lastWords(who), ...(agent && { agent: agent.view.title }), ...(background && { background }) }, signal);
			if (denied) return denied;
			asked = true;
		}
		if (verdict.writes) {
			// Selama menunggu izin, subagent lain mungkin sudah mengubahnya.
			const late = agent && this.overlap(agent, tool, input);
			if (late) return { block: true, reason: late };
			const problem = await this.secure(tool, input);
			if (problem && !asked && mode !== "bypass" && !this.o.script) {
				const denied = await this.askPermission(id, { tool, input, verdict, reason: this.lastWords(who), ...(agent && { agent: agent.view.title }), noUndo: problem }, signal);
				if (denied) return denied;
			}
			if (run) run.changed = true;
			if (agent && (tool === "edit" || tool === "write")) {
				agent.files.add(relativeTo(this.project, resolve(this.project, expandHome(String(input.path ?? "")))));
				this.touched.set(this.realPath(input.path), { title: agent.view.title, at: Date.now(), seen: new Set([agent.view.id]) });
			}
		} else if (agent && tool === "read") this.touched.get(this.realPath(input.path))?.seen.add(agent.view.id);
		this.verdicts.set(`${agent?.view.id ?? ""}|${call}`, { redact: verdict.redact && tool === "bash", writes: verdict.writes, outside: tool === "bash" ? outsideSource(String(input.command ?? ""), ctx) : null });
		return undefined;
	}

	/** Perubahan terakhir pada satu berkas oleh subagent, dan siapa yang sudah membacanya sejak itu. */
	private readonly touched = new Map<string, { title: string; at: number; seen: Set<string> }>();
	private readonly realPath = (path: unknown): string => {
		const named = resolve(this.project, expandHome(String(path ?? "")));
		return realTarget(named) ?? named;
	};

	/**
	 * `write` mengganti seluruh isi berkas. Bila subagent lain mengubahnya sejak terakhir dibaca subagent ini, pekerjaannya
	 * hilang tanpa jejak. `edit` tidak dijaga: teks lamanya harus masih ada.
	 */
	private overlap(a: Subagent, tool: string, input: Record<string, unknown>): string | null {
		const last = tool === "write" ? this.touched.get(this.realPath(input.path)) : undefined;
		return last && last.at >= a.started && !last.seen.has(a.view.id) ? `Refused: the subagent "${last.title}" changed this file while you were working. Read it again, then change only your part with edit, so its work is not lost.` : null;
	}

	/** Mencari selalu boleh; membuka situs yang belum pernah disebut ditanyakan sekali per chat. */
	private async gateWeb(who: Actor, call: string, tool: string, input: Record<string, unknown>, signal: AbortSignal | undefined): Promise<{ block: true; reason: string; terminate?: boolean } | undefined> {
		const no = this.web.refuse(tool, input);
		if (no) return { block: true, reason: no };
		if (tool === "web_fetch") {
			const url = String(input.url);
			const texts = this.prompts().map((p) => p.text);
			const mode = this.modeOf(who.agent);
			if (who.agent?.view.back && mode !== "bypass" && this.web.unknownSite(url, texts)) return { block: true, reason: ALONE };
			if (mode !== "bypass" && this.web.unknownSite(url, texts)) {
				const id = who.agent?.view.id ?? call;
				const shown = (answer: "asked" | "allowed" | "denied" | "auto-denied") => this.host.event({ type: "decision", id, verdict: { decision: "ask", mode, concerns: [], always: [], writes: false, redact: false }, answer, ...(who.agent && { agent: true }) });
				if (!this.o.script) shown("asked");
				const a = await this.ask<"allow" | "deny" | "stop" | "skip">(async (s) => (this.web.unknownSite(url, texts) ? this.host.site(url, who.agent?.view.title ?? null, s) : "allow"), signal, () => "stop", () => "skip");
				if (a === "skip") {
					shown("auto-denied");
					return this.skip(siteOf(url));
				}
				if (a !== "allow") {
					shown(this.o.script ? "auto-denied" : "denied");
					// Hanya subagent ini yang dihentikan; giliran utamanya jalan terus.
					if (a === "stop" && who.agent && signal?.aborted) return { block: true, reason: "This task was stopped by the user.", terminate: true };
					if (a === "stop") {
						if (this.run) this.run.stop = "user";
						queueMicrotask(() => void this.session.abort());
						return { block: true, reason: "The user stopped the work here.", terminate: true };
					}
					return { block: true, reason: this.o.script ? "Refused: nobody can approve this site. Only sites from the request or from search results can be read." : "The user did not allow this site. Do not try to reach the same content another way." };
				}
				this.web.sites.add(siteOf(url));
				shown("allowed");
			}
		}
		this.verdicts.set(`${who.agent?.view.id ?? ""}|${call}`, { redact: false, writes: false, outside: null });
		return undefined;
	}

	/** Apa yang dilakukan tool MCP hanya diketahui servernya, jadi setiap tool ditanyakan sendiri. */
	private async gateMcp(call: string, id: string, input: Record<string, unknown>, signal: AbortSignal | undefined): Promise<{ block: true; reason: string; terminate?: boolean } | undefined> {
		const hit = this.mcp.find(id);
		if (!hit) return { block: true, reason: "This MCP tool is no longer available." };
		const { server, tool } = hit;
		// Menunggu sekali saja: server yang sama bisa menahan otomasinya berjam-jam lagi.
		if (this.meter && this.run?.stalled.includes(server.entry.name)) return { block: true, reason: `Refused: the MCP server ${server.entry.name} did not answer earlier in this automation. Go on without it, and say at the end what was skipped.` };
		// Keterangan "hanya membaca" datang dari servernya sendiri: cukup untuk boleh ditanyakan, tidak untuk melewatinya.
		const claimsRead = tool.remote.annotations?.readOnlyHint === true;
		if (this.acting === "plan" && !claimsRead) return { block: true, reason: "Refused: plan mode only allows reading. Put this in the plan instead." };
		const saved = () => this.acting !== "ask_all" && mcpAllowed(this.mcpStore, this.project).has(tool.key);
		if (this.acting !== "bypass" && !saved()) {
			const shown = (answer: "asked" | "allowed" | "denied" | "auto-denied") => this.host.event({ type: "decision", id: call, verdict: { decision: "ask", mode: this.acting, concerns: [], always: [], writes: !claimsRead, redact: false }, answer });
			if (this.o.script) {
				shown("auto-denied");
				this.denied.push({ decision: "deny", mode: this.acting, concerns: [], always: [], writes: true, redact: false });
				return { block: true, reason: "Refused: nobody can approve this MCP tool in a script run." };
			}
			shown("asked");
			const a = await this.ask<"once" | "always" | "deny" | "stop" | "skip">(async (s) => (saved() ? "once" : this.host.mcp({ server: server.entry.name, tool: tool.remote.name, description: plainText(tool.remote.description ?? "").slice(0, 600), input, always: this.acting !== "ask_all" }, s)), signal, () => "stop", () => "skip");
			if (a === "skip") {
				shown("auto-denied");
				return this.skip(`${server.entry.name}: ${tool.remote.name}`);
			}
			if (a === "always") await allowMcpTool(this.mcpStore, this.project, tool.key);
			if (a === "deny" || a === "stop") {
				shown("denied");
				if (a === "stop") {
					if (this.run) this.run.stop = "user";
					queueMicrotask(() => void this.session.abort());
					return { block: true, reason: "The user stopped the work here.", terminate: true };
				}
				return { block: true, reason: "The user denied this. Do not try another way to do the same thing; ask or continue with something else." };
			}
			shown("allowed");
		}
		if (!claimsRead) {
			await this.secure("mcp", {});
			if (this.run) this.run.changed = true;
		}
		this.verdicts.set(`|${call}`, { redact: false, writes: !claimsRead, outside: null });
		return undefined;
	}

	get mcpStore(): string {
		return join(this.s.paths.dir, "mcp-allowed.json");
	}

	/** Rahasia di dalam [text] ditanyakan sekali per rahasia, lalu disamarkan atau dikirim. [alone]: disamarkan tanpa bertanya. */
	async screen(text: string, where: string, signal?: AbortSignal, alone = false): Promise<string> {
		const hits = findSecrets(text).filter((h) => h.strong);
		if (!hits.length) return text;
		const mark = (h: (typeof hits)[number]) => createHash("sha256").update(text.slice(h.start, h.end)).digest("hex");
		// Diputus sebelum dijawab: disamarkan kali ini saja, dan ditanyakan lagi lain kali.
		if (!alone) await this.ask<void>(async (s) => {
			const fresh = hits.filter((h) => !this.secrets.has(mark(h)));
			if (!fresh.length) return;
			const send = !this.o.script && (await this.host.secret([...new Set(fresh.map((h) => h.kind))], where, s)) === "send";
			if (!s?.aborted) for (const h of fresh) this.secrets.set(mark(h), send);
		}, signal, () => {}, () => {});
		const hide = hits.filter((h) => !this.secrets.get(mark(h)));
		return hide.length ? maskSecrets(text, (k) => `hidden: ${k.replace("_", " ")}`, hide).text : text;
	}

	// --- gambar untuk model yang tidak bisa melihat -------------------------------------------------------------------

	/** Model yang akan menerima isi berikutnya bisa melihat gambar. */
	canSee(who?: Subagent | null): boolean {
		const id = who?.view.model || this.currentModel();
		return id === AUTO_MODEL || this.catalog().find((m) => m.id === id)?.vision === true;
	}

	/** Teks pengganti gambar, atau null bila pengguna tidak mengizinkannya. */
	async describe(images: { type: "image"; data: string; mimeType: string }[], hint: string, signal?: AbortSignal): Promise<string | null> {
		const reader = this.cheapest(images.length * 1_500 + 500, true);
		if (this.eyes === null) {
			const cost = this.ledger.credits(this.priceBook(), reader, images.length * 1_500 + 500);
			const said = await this.ask<boolean | null>(async (s) => this.eyes ?? (await this.host.vision(reader, cost, images.length, s)), signal, () => null, () => null);
			if (signal?.aborted) return null;
			this.eyes = said;
		}
		if (!this.eyes) return null;
		const r = await this.side({ purpose: "vision", system: VISION_PROMPT, text: `${images.length} image(s).${hint ? ` The user is asking: ${shorten(hint, 500)}` : ""}`, images, model: reader, ...(signal && { signal }) });
		return `<image-description by="${r.model.replace(/[^\w.:-]/g, "")}" images="${images.length}">\n${plainText(r.text).replaceAll("</image-description", "<\\/image-description")}\n</image-description>`;
	}

	private async askPermission(id: string, r: PermissionRequest, signal: AbortSignal | undefined): Promise<{ block: true; reason: string; terminate?: boolean } | null> {
		const answer = await this.ask<PermissionAnswer | { choice: "skip" }>(async (s) => {
			// Selama menunggu giliran, pertanyaan sebelumnya mungkin sudah dijawab "Selalu" untuk perintah yang sama.
			const now = checkTool(r.tool, r.input, { project: this.project, home: homedir(), dataDir: this.s.paths.dir }, this.acting, this.rules, this.meter?.terms.rules);
			if (now.decision === "allow" && !r.noUndo && !r.unsandboxed) return { choice: "once" };
			return this.host.permission(r, s);
		}, signal, () => ({ choice: "stop" }), () => ({ choice: "skip" }));
		if (answer.choice === "always") await this.saveRules(r.verdict.always);
		if (answer.choice === "once" || answer.choice === "always") {
			this.host.event({ type: "decision", id, verdict: r.verdict, answer: "allowed" });
			return null;
		}
		this.denied.push(r.verdict);
		if (answer.choice === "skip") {
			this.host.event({ type: "decision", id, verdict: r.verdict, answer: "auto-denied", ...(r.agent !== undefined && { agent: true }) });
			const command = r.tool === "bash" ? String(r.input.command ?? "") : null;
			return this.skip(command ?? `${r.tool} ${relativeTo(this.project, resolve(this.project, expandHome(String(r.input.path ?? ""))))}`, command !== null && !r.unsandboxed && !r.noUndo ? this.offer(command) : undefined);
		}
		this.host.event({ type: "decision", id, verdict: r.verdict, answer: "denied", ...(r.agent !== undefined && { agent: true }) });
		// Hanya subagent ini yang dihentikan; giliran utamanya jalan terus.
		if (answer.choice === "stop" && r.agent !== undefined && signal?.aborted) return { block: true, reason: "This task was stopped by the user.", terminate: true };
		if (answer.choice === "stop") {
			if (this.run) this.run.stop = "user";
			queueMicrotask(() => void this.session.abort());
			return { block: true, reason: "The user stopped the work here.", terminate: true };
		}
		return { block: true, reason: answer.choice === "deny" && answer.note ? `The user denied this and gives this direction: ${answer.note}` : "The user denied this. Do not try another way to do the same thing; ask or continue with something else." };
	}

	/** Teks agent terakhir sebelum panggilan tool ini. */
	private lastWords(who: Actor): string {
		const m: any = (who.session().agent.state as any).messages.findLast((x: any) => x.role === "assistant");
		const text = plainText((m?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(" ")).replace(/\s+/g, " ").trim();
		return shorten(last(text.split(/(?<=[.!?:])\s+/).filter(Boolean)) ?? "", 200);
	}

	/** `edit` yang tidak menemukan teksnya mendapat potongan terdekat, supaya agent tidak membaca ulang seluruh berkas. */
	private editHint(event: any): string | null {
		const said = event.content.find((c: any) => c.type === "text")?.text ?? "";
		const miss = /Could not find (?:the exact text|edits\[(\d+)\])/.exec(said);
		if (!miss || typeof event.input.path !== "string") return null;
		const edits = Array.isArray(event.input.edits) ? event.input.edits : [event.input];
		const wanted = edits[Number(miss[1] ?? 0)]?.oldText;
		const file = resolve(this.project, expandHome(event.input.path));
		try {
			if (typeof wanted !== "string" || statSync(file).size > 2 * 1024 * 1024 || this.isSecret(relative(this.project, file))) return null;
			const n = nearest(readFileSync(file, "utf8"), wanted);
			return n && `The closest text in the file is at lines ${n.from}-${n.to}. Copy the old text exactly from here:\n${n.text}`;
		} catch {
			return null;
		}
	}

	private async afterTool(event: any, who: Actor, signal: AbortSignal | undefined): Promise<{ content?: any; isError?: boolean } | undefined> {
		const key = `${who.agent?.view.id ?? ""}|${event.toolCallId}`;
		const v = this.verdicts.get(key);
		this.verdicts.delete(key);
		let changed = false;
		let content = event.content.map((c: any) => {
			if (c.type !== "text") return c;
			let text = plainText(c.text);
			if (v?.redact) text = this.withoutSecretLines(text);
			if (v?.outside && !event.isError) text = untrusted(v.outside, text);
			if (text === c.text) return c;
			changed = true;
			return { ...c, text };
		});
		if (["read", "grep", "bash", "job"].includes(event.toolName) || event.toolName.startsWith("mcp__")) {
			for (const [i, c] of content.entries()) {
				if (c.type !== "text") continue;
				const text = await this.screen(c.text, event.toolName === "bash" ? "$ " + shorten(String(event.input.command ?? ""), 80) : String(event.input.path ?? event.toolName), signal, who.agent?.view.back);
				if (text === c.text) continue;
				content[i] = { ...c, text };
				changed = true;
			}
		}
		if (content.some((c: any) => c.type === "image") && !this.canSee(who.agent)) {
			const images = content.filter((c: any) => c.type === "image");
			const said = this.o.script || (who.agent?.view.back && this.eyes === null) ? null : await this.describe(images, "", signal).catch((e) => (this.s.log("vision", e), null));
			content = [...content.filter((c: any) => c.type !== "image"), { type: "text", text: said ?? "[The image is not shown: this model cannot see images.]" }];
			changed = true;
		}
		if (v && event.isError && event.toolName === "edit") {
			const hint = this.editHint(event);
			if (hint) {
				content = [...content, { type: "text", text: plainText(hint) }];
				changed = true;
			}
		}
		// Panggilan yang ditolak penjaga tidak punya catatan di sini dan tidak dihitung sebagai hasil.
		if (v) {
			const command = event.toolName === "bash" ? String(event.input.command ?? "") : null;
			if (this.run?.baseline && command !== null && sameCommand(command, this.run.baseline)) {
				if (!event.isError && event.details?.code === 0) this.run.agentRan = { command, ms: event.details.ms ?? 0, output: event.content.map((c: any) => c.text ?? "").join("\n"), version: this.run.version };
			} else if (this.run && v.writes && !(event.isError && command === null)) this.run.version++;
			const wrote = !event.isError && (event.toolName === "edit" || event.toolName === "write" || (event.toolName === "bash" && v.writes && !/^(?:npm|pnpm|yarn|bun|npx|make|cargo|go|pytest|python3?|node|flutter|dart)\b/.test(String(event.input.command ?? ""))));
			const times = who.guard().after(event.toolName, event.input, content, wrote);
			if (times === 3) {
				content = [...content, { type: "text", text: "[This exact call has now given the same result 3 times. Do not repeat it: change the approach, or tell the user what blocks you.]" }];
				changed = true;
			}
		}
		return changed ? { content } : undefined;
	}

	private withoutSecretLines(text: string): string {
		let hidden = 0;
		const seen = new Map<string, boolean>();
		const isFile = (path: string): boolean => {
			const file = resolve(this.project, path);
			let found = seen.get(file);
			if (found === undefined) {
				try {
					found = statSync(file).isFile();
				} catch {
					found = false;
				}
				seen.set(file, found);
			}
			return found;
		};
		const out = text.split("\n").filter((line) => {
			const secret = isSecretLine(line, isFile, (path) => this.isSecret(path));
			if (secret) hidden++;
			return !secret;
		});
		return hidden ? `${out.join("\n")}\n[${hidden} lines from secret files were left out]` : text;
	}

	// --- titik simpan --------------------------------------------------------------------------------------------------

	private async points(): Promise<CheckpointsType> {
		const full = (await this.risk) === null;
		// Diperiksa sesudah menunggu: dua pemanggil bersamaan harus mendapat antrean yang sama.
		return (this.checkpoints ??= new Checkpoints(this.s.paths.checkpoints, this.project, full));
	}

	private securing: Promise<string | null> | null = null;

	/** Titik simpan sebelum perubahan pertama di prompt ini. Mengembalikan sebabnya bila tidak bisa dibuat. */
	private async secure(tool: string, input: Record<string, unknown>): Promise<string | null> {
		const run = this.run;
		if (!run) return null;
		const cp = await this.points();
		if (!run.record) {
			this.securing ??= (async () => {
				try {
					const before = await cp.take();
					run.record = { label: run.label, before, after: null };
					run.turnId = `${run.at}`;
					this.session.sessionManager.appendCustomEntry(ENTRY.turn, { v: 1, id: run.turnId, label: run.label, before });
					return null;
				} catch (e) {
					this.s.log("checkpoint", e);
					return (e as Error).message;
				} finally {
					this.securing = null;
				}
			})();
			const problem = await this.securing;
			if (problem) {
				if (!this.warned.has("checkpoint")) this.host.event({ type: "notice", code: "no_checkpoint", why: problem });
				const first = !this.warned.has("checkpoint");
				this.warned.add("checkpoint");
				return first ? problem : null;
			}
		}
		if (run.record && (tool === "edit" || tool === "write") && typeof input.path === "string") {
			const n = Object.keys(run.record.before.files).length;
			await cp.keep(run.record.before, expandHome(input.path));
			if (Object.keys(run.record.before.files).length !== n) this.session.sessionManager.appendCustomEntry(ENTRY.turn, { v: 1, id: run.turnId, label: run.label, before: run.record.before });
		}
		// Folder terlalu besar: perintah shell bisa mengubah berkas yang tidak tersimpan.
		if (!cp.isFull && tool === "bash" && !this.warned.has("huge")) {
			this.warned.add("huge");
			return "huge";
		}
		return null;
	}

	/** Tugas yang diberikan pengguna langsung ke subagent, sebagai giliran sendiri: bisa dikembalikan seperti pesan. */
	private isTask = (e: any): boolean => e.type === "custom" && e.customType === ENTRY.agent && !e.data?.state && e.data?.by === "user" && !e.data.back;

	/** Giliran yang mengubah berkas di chat ini dan belum diurungkan, terlama lebih dulu. */
	turns(): TurnRecord[] {
		const out = new Map<string, TurnRecord>();
		const gone = new Set<string>();
		let user = "";
		for (const e of this.session.sessionManager.getBranch() as any[]) {
			if ((e.type === "message" && e.message.role === "user") || this.isTask(e)) user = e.id;
			if (e.type !== "custom") continue;
			if (e.customType === ENTRY.turn) out.set(e.data.id, { id: e.data.id, user: out.get(e.data.id)?.user ?? user, turn: { label: e.data.label, before: e.data.before, after: null } });
			else if (e.customType === ENTRY.turnEnd && out.has(e.data.id)) out.get(e.data.id)!.turn.after = e.data.after;
			else if (e.customType === ENTRY.undo) for (const id of e.data.turns) gone.add(id);
			else if (e.customType === ENTRY.redo) for (const id of e.data.turns) gone.delete(id);
		}
		return [...out.values()].filter((t) => !gone.has(t.id));
	}

	/** Pesan pengguna di chat ini, terlama lebih dulu, beserta giliran yang mengubah berkas. */
	prompts(): { entry: string; text: string; at: number; turn: TurnRecord | null }[] {
		const turns = this.turns();
		return (this.session.sessionManager.getBranch() as any[])
			.filter((e) => e.type === "message" && e.message.role === "user")
			.map((e) => ({ entry: e.id, text: userText(e.message), at: Date.parse(e.timestamp), turn: turns.find((t) => t.user === e.id) ?? null }));
	}

	/** Yang bisa dituju undo, terlama lebih dulu: setiap pesan, dan tugas langsung ke subagent yang mengubah berkas. */
	undoPoints(): { entry: string; text: string; at: number; turn: TurnRecord | null; /** Nama subagent-nya; null bila ia tidak bernama. */ task?: string | null }[] {
		const turns = this.turns();
		const tasks = (this.session.sessionManager.getBranch() as any[]).filter(this.isTask).map((e) => ({ entry: e.id as string, text: plainText(String(e.data.task || e.data.title)), at: Date.parse(e.timestamp), turn: turns.find((t) => t.user === e.id) ?? null, task: e.data.as ? String(e.data.as) : null }));
		const order = this.undoOrder();
		return [...this.prompts(), ...tasks.filter((t) => t.turn)].sort((a, b) => order.indexOf(a.entry) - order.indexOf(b.entry));
	}

	private undoOrder(): string[] {
		return (this.session.sessionManager.getBranch() as any[]).filter((e) => (e.type === "message" && e.message.role === "user") || this.isTask(e)).map((e) => e.id);
	}

	/** Entri ini ada di cabang aktif dan bisa dituju undo. */
	canUndo(entry: string): boolean {
		return this.undoOrder().includes(entry);
	}

	private affected(entry: string): TurnRecord[] {
		const order = this.undoOrder();
		const from = order.indexOf(entry);
		if (from < 0) return [];
		return this.turns().filter((t) => order.indexOf(t.user) >= from);
	}

	async undoPlan(entry: string): Promise<UndoPlan> {
		return (await this.points()).plan(this.affected(entry).map((t) => t.turn));
	}

	/** Mengembalikan teks pesan bila chat-nya ikut mundur, untuk ditaruh lagi di kolom tulis. */
	async undo(entry: string, what: "both" | "files" | "chat", plan: UndoPlan | null): Promise<string | null> {
		const sm = this.session.sessionManager;
		// Letak chat sebelum undo: `/redo` kembali ke sini, dan di sana gilirannya belum ditandai diurungkan.
		const leaf = sm.getLeafId();
		const undone: Undone = { v: 1, what, leaf, turns: [], files: plan && what !== "chat" ? plan.items.length : 0, label: shorten(this.undoPoints().find((p) => p.entry === entry)?.text.replace(/\s+/g, " ") ?? "", 80), saved: null, after: null };
		if (what !== "chat" && plan) {
			const cp = await this.points();
			undone.turns = this.affected(entry).map((t) => t.id);
			undone.saved = await cp.apply(plan);
			undone.after = await cp.take();
			for (const t of plan.targets) await cp.keep(undone.after, t.file);
			if (what === "files") sm.appendCustomEntry(ENTRY.undo, { v: 1, turns: undone.turns });
		}
		if (what === "files") {
			sm.appendCustomEntry(ENTRY.undone, undone);
			// Agent masih mengingat isi berkas yang lama; tanpa catatan ini ia bekerja di atas isi yang sudah tidak ada.
			await this.session.sendCustomMessage({ customType: "griphub.undo", content: `The user undid file changes. These files are back to an earlier state; read them again before using them: ${plan?.items.map((i) => i.path).slice(0, 50).join(", ")}`, display: false, details: undefined });
			return null;
		}
		const text = this.prompts().find((p) => p.entry === entry)?.text ?? null;
		await this.session.navigateTree(text === null ? this.spotBefore(entry) : entry, { summarize: false });
		this.dropAgents();
		sm.appendCustomEntry(ENTRY.undone, undone);
		this.host.event({ type: "steps", steps: [] });
		this.clearNext();
		this.host.event({ type: "opened" });
		return text;
	}

	/**
	 * Tempat tepat sebelum satu tugas. pi hanya mundur ke sebelum pesan; untuk entri lain ia berhenti di entrinya. Jadi
	 * dibuat entri kosong di sebelahnya, dan ujung chatnya dikembalikan sampai pi sendiri yang berpindah.
	 */
	private spotBefore(entry: string): string {
		const sm = this.session.sessionManager;
		const [leaf, parent] = [sm.getLeafId(), sm.getEntry(entry)?.parentId];
		parent ? sm.branch(parent) : sm.resetLeaf();
		const spot = sm.appendCustomEntry(ENTRY.spot, { v: 1 });
		if (leaf) sm.branch(leaf);
		return spot;
	}

	/** Mengembalikan satu berkas ke keadaan sebelum chat ini. [path] seperti di [review]; null bila berkasnya sudah sama. */
	async undoFilePlan(path: string): Promise<UndoPlan | null> {
		const all = await (await this.points()).plan(this.turns().map((t) => t.turn));
		const items = all.items.filter((i) => i.path === path);
		if (!items.length) return null;
		const at = resolve(this.project, path);
		return { items, targets: all.targets.filter((t) => t.file === at), skipped: [], emptyDirs: [] };
	}

	/** Gilirannya tetap berlaku, jadi `/undo` untuk berkas lain tidak berubah; `/redo` mengembalikan yang ini. */
	async undoFile(plan: UndoPlan): Promise<void> {
		const cp = await this.points();
		const saved = await cp.apply(plan);
		const after = await cp.take();
		for (const t of plan.targets) await cp.keep(after, t.file);
		const path = plan.items[0]!.path;
		this.session.sessionManager.appendCustomEntry(ENTRY.undone, { v: 1, what: "files", leaf: this.session.sessionManager.getLeafId(), turns: [], files: 1, label: path, saved, after } satisfies Undone);
		await this.session.sendCustomMessage({ customType: "griphub.undo", content: `The user undid file changes. This file is back to its state before this chat; read it again before using it: ${path}`, display: false, details: undefined });
	}

	/** Undo terakhir yang masih bisa dibatalkan: belum ada pesan atau tugas baru sesudahnya. */
	lastUndo(): Undone | null {
		let skip = 0;
		for (const e of [...(this.session.sessionManager.getBranch() as any[])].reverse()) {
			if ((e.type === "message" && e.message.role === "user") || this.isTask(e)) return null;
			if (e.type !== "custom") continue;
			if (e.customType === ENTRY.redo) skip++;
			else if (e.customType === ENTRY.undone && skip-- <= 0) return e.data;
		}
		return null;
	}

	async redoPlan(u: Undone): Promise<UndoPlan | null> {
		return u.saved ? (await this.points()).plan([{ label: u.label, before: u.saved, after: u.after }]) : null;
	}

	async redo(u: Undone, plan: UndoPlan | null): Promise<void> {
		const sm = this.session.sessionManager;
		if (plan) await (await this.points()).apply(plan);
		if (u.what === "files") {
			sm.appendCustomEntry(ENTRY.redo, { v: 1, turns: u.turns });
			await this.session.sendCustomMessage({ customType: "griphub.undo", content: `The user redid file changes that were undone before. Read these files again before using them: ${plan?.items.map((i) => i.path).slice(0, 50).join(", ")}`, display: false, details: undefined });
			return;
		}
		if (u.leaf) await this.session.navigateTree(u.leaf, { summarize: false });
		this.dropAgents();
		this.host.event({ type: "steps", steps: this.lastSteps() });
		this.clearNext();
		this.host.event({ type: "opened" });
	}

	// --- meninjau dan commit -------------------------------------------------------------------------------------------

	/** Semua perubahan agent di chat ini yang belum diurungkan, dibandingkan dengan isi sekarang. */
	async review(): Promise<ReviewItem[]> {
		return (await this.points()).review(this.turns().map((t) => t.turn));
	}

	async patch(item: ReviewItem): Promise<string[]> {
		return (await this.points()).patch(item);
	}

	/** Berkas yang sudah ditandai ditinjau; tandanya gugur bila isinya berubah lagi. */
	reviewed(): Set<string> {
		const out = new Set<string>();
		for (const e of this.session.sessionManager.getEntries() as any[]) if (e.type === "custom" && e.customType === ENTRY.reviewed) for (const id of e.data.ids) e.data.on ? out.add(id) : out.delete(id);
		return out;
	}

	markReviewed(ids: string[], on: boolean): void {
		this.session.sessionManager.appendCustomEntry(ENTRY.reviewed, { v: 1, ids, on });
	}

	/** Pesan commit dari model murah. Melempar bila gagal; pengguna tetap bisa menulisnya sendiri. */
	async commitMessage(repo: RepoState, paths: string[], signal: AbortSignal): Promise<string> {
		const [diff, subjects] = await Promise.all([commitDiff(repo, paths), recentSubjects(repo)]);
		const asked = this.prompts().slice(-3).map((p) => `- ${shorten(p.text.replace(/\s+/g, " "), 300)}`);
		const text = [
			asked.length && `What the user asked for:\n${asked.join("\n")}`,
			subjects.length && `Recent commit subjects in this repository (match their language and style):\n${subjects.map((x) => `- ${shorten(x, 100)}`).join("\n")}`,
			`Files:\n${paths.join("\n")}`,
			`Diff:\n${maskSecrets(diff, () => "secret").text}`,
		].filter(Boolean).join("\n\n");
		const r = await this.side({ purpose: "commit", system: COMMIT_PROMPT, text, signal });
		const message = cleanMessage(plainText(r.text));
		if (!message) throw new Error("empty message");
		return message;
	}

	async commit(repo: RepoState, paths: string[], message: string, signal: AbortSignal): Promise<CommitResult> {
		const r = await commitFiles(repo, paths, message, { env: this.shellEnv(), signal });
		// Commit di luar giliran tidak terlihat di pesan mana pun; dicatat untuk grafik aktivitas.
		if (r.ok) this.clearNext();
		if (r.ok) this.session.sessionManager.appendCustomEntry(ENTRY.commit, { v: 1, ...(r.id && { id: r.id }), files: paths.length });
		return r;
	}

	// --- permintaan sampingan ------------------------------------------------------------------------------------------

	/** Satu pertanyaan ke model murah di luar chat. Isinya tidak masuk riwayat; biayanya masuk. */
	async side(o: { purpose: Purpose; system: string; text: string; images?: { type: "image"; data: string; mimeType: string }[]; model?: string; signal?: AbortSignal }): Promise<{ text: string; model: string }> {
		const id = o.model ?? this.cheapest(tokensOf(o.system.length + o.text.length) + (o.images?.length ?? 0) * 1_500, (o.images?.length ?? 0) > 0);
		const model = this.runtime.getPhysicalModel(PROVIDER, id);
		if (!model) throw new EngineError("unknown_model", `unknown model ${id}`);
		const content = [{ type: "text" as const, text: o.text }, ...(o.images ?? [])];
		const stream = this.runtime.streamSimple(model, { systemPrompt: o.system, messages: [{ role: "user", content, timestamp: Date.now() }] } as any, { maxTokens: 2_000, ...(o.signal && { signal: o.signal }), ghc: { kind: o.purpose } } as any);
		const m: any = await stream.result();
		if (m.stopReason === "error" || m.stopReason === "aborted") throw new Error(m.errorMessage || m.stopReason);
		const text = m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
		return { text, model: m.model };
	}

	/** Model termurah yang sanggup, tanpa melihat kelas. Melempar kalimat untuk pengguna bila tidak ada. */
	cheapest(tokens: number, vision = false): string {
		const found = select(this.catalog(), this.need(tokens + 2_000, vision), 0, this.priceBook(), this.ledger);
		if (!found.ok) throw new EngineError("no_model", this.host.noModelText(found.rejected));
		return found.choice.model.id;
	}

	// --- model, Router Pintar, dan cadangan ---------------------------------------------------------------------------

	/** Pilihan pengguna: "auto" atau satu model. */
	private get chosen(): string {
		const m = this.session.model;
		return m?.provider === PROVIDER ? m.id : this.settings.model;
	}

	get isAuto(): boolean {
		return this.chosen === AUTO_MODEL;
	}

	/** Model yang benar-benar menjawab terakhir kali, atau yang dipilih. */
	currentModel(): string {
		return this.isAuto ? (this.route?.model ?? AUTO_MODEL) : this.chosen;
	}

	private limitsModel(): Model<Api> | undefined {
		const id = this.isAuto ? (this.route?.model ?? this.session.routedModel?.model.id) : this.session.model?.id;
		return id ? this.runtime.getPhysicalModel(PROVIDER, id) : undefined;
	}

	async setModel(id: string): Promise<void> {
		const m = this.runtime.getModel(PROVIDER, id);
		if (!m) throw new EngineError("unknown_model", `unknown model ${id}`);
		await this.session.setModel(m, { persist: false });
		this.route = null;
	}

	setThinking(level: Thinking): void {
		this.session.setThinkingLevel(level, { persist: false });
	}

	/**
	 * Pesan yang sangat besar, sebelum dikirim: perkiraan token, model yang akan dipakai, dan kredit satu permintaan. Null
	 * bila ukurannya biasa. Tidak mengubah pilihan Router Pintar; yang dipakai tetap dipilih saat permintaannya dibuat.
	 */
	bigMessage(text: string): { tokens: number; model: string; credits: number | null; fits: boolean } | null {
		const tokens = tokensOf(text.length);
		if (!this.settings.askBig || tokens < BIG_MESSAGE_TOKENS) return null;
		const total = this.contextTokens() + tokens;
		const book = this.priceBook();
		let id: string | undefined;
		if (this.isAuto) {
			const level = Math.min(this.settings.smartMax, Math.max(this.router.floor, classify({ text, images: 0, contextTokens: total }).level)) as Level;
			const found = select(this.catalog(), this.need(total + 6_000, false), level, book, this.ledger);
			id = found.ok ? found.choice.model.id : undefined;
		} else id = this.session.model?.id;
		const window = id ? this.runtime.getPhysicalModel(PROVIDER, id)?.contextWindow : undefined;
		return { tokens, model: id ?? this.currentModel(), credits: id && !this.s.isCustom() ? this.ledger.credits(book, id, total) : null, fits: window !== undefined && total < window };
	}

	contextTokens(): number {
		return this._session?.getContextUsage()?.tokens ?? 0;
	}

	/** Untuk `/context`. */
	context() {
		const m = this.limitsModel();
		return contextView(this.session, { memory: this.inPrompt, instructions: this.instructions ?? "", model: m?.id ?? this.currentModel(), window: m?.contextWindow ?? null, compactAt: this.compactsAt(), measured: this.contextTokens(), book: this.s.account.snapshot().book });
	}

	/** Jumlah token saat chat ini diringkas sendiri. */
	private compactsAt(): number | null {
		const m = this.limitsModel();
		if (!m) return null;
		const base = compactAt(this.settings.compaction, m.contextWindow, breakEvenTokens(this.priceBook(), m.id));
		return Math.min(m.contextWindow, this.compaction.threshold(base, m.contextWindow));
	}

	/**
	 * Isi konteks dalam persen dari titik ringkasnya; null sebelum ada jawaban. Bukan dari jendela model: jendela 1 juta
	 * token hampir tidak pernah terpakai lebih dari 12%, jadi angkanya tidak memberi tahu apa-apa.
	 */
	contextPercent(): number | null {
		const at = this.compactsAt();
		const tokens = this.contextTokens();
		return at && tokens ? Math.max(1, Math.min(100, Math.round((tokens / at) * 100))) : null;
	}

	private need(tokens: number, vision: boolean) {
		return { tokens, vision, blocked: new Set(this.settings.blockedModels), failed: new Set([...(this.run?.failed ?? []), ...this.notAllowed]) };
	}

	/** Kalimat saat tidak ada model yang bisa dipilih, supaya galatnya dikenali. */
	private unroutable: string | null = null;

	private routeRequest(r: any): { model: Model<Api>; thinkingLevel: any } {
		const physical = (id: string) => this.runtime.getPhysicalModel(PROVIDER, id);
		const keep = this.route && !this.run?.failed.has(this.route.model) ? physical(this.route.model) : undefined;
		// Di tengah giliran modelnya tetap: berganti model membuang alasan yang sudah dipikirkan.
		if (keep && r.reason !== "user") return { model: keep, thinkingLevel: r.thinkingLevel };
		const messages: any[] = r.messages;
		const text = userText(messages.findLast((m) => m.role === "user") ?? { content: "" });
		const vision = messages.some((m) => Array.isArray(m.content) && m.content.some((c: any) => c.type === "image"));
		const tokens = Math.max(this.contextTokens(), tokensOf(messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content.filter((c: any) => c.type !== "image")).length), 0)));
		if (r.reason === "user") this.router = nextState(this.router, text);
		const signals = { text, images: vision ? 1 : 0, contextTokens: tokens };
		const c = classify(signals);
		const before = isContinuation(text) ? this.router.last?.level : undefined;
		let level = before ?? (isLight(signals) ? 0 : c.level);
		const reasons: RouteReason[] = before !== undefined ? ["continued"] : level === 0 ? [] : c.reasons;
		const asked = level;
		if (this.router.floor > level) {
			level = this.router.floor;
			reasons.push("raised");
		}
		if (level > this.settings.smartMax) {
			level = this.settings.smartMax;
			reasons.push("capped");
		}
		const book = this.priceBook();
		const found = select(this.catalog(), this.need(tokens + 6_000, vision), level, book, this.ledger);
		if (!found.ok) {
			// pi hanya meneruskan kalimatnya, jadi kodenya dicocokkan lagi di [finish].
			this.unroutable = this.host.noModelText(found.rejected);
			throw new EngineError("no_model", this.unroutable);
		}
		const { model, estimate, band } = found.choice;
		this.route = { model: model.id, level };
		this.router = { ...this.router, last: { model: model.id, band, text, level: asked } };
		const why = [...reasons, ...found.choice.reasons];
		if (this.run) this.run.route = { level, reasons: why };
		this.host.event({ type: "route", model: model.id, level, reasons: why, estimate });
		return { model: physical(model.id)!, thinkingLevel: r.thinkingLevel };
	}

	private fallback(failed: Model<Api>, error: RouterError, sent: number, vision: boolean, tag: Tag): Model<Api> | null {
		const run = this.run;
		const main = tag.kind === "main" || tag.kind === "compact";
		// Ringkasan di luar giliran dan permintaan sampingan juga boleh pindah, sekali.
		const switched = (main ? run?.switched : undefined) ?? new Map<string, string>();
		run?.failed.add(failed.id);
		if (error.kind === "forbidden") this.notAllowed.add(failed.id);
		if (switched.size) return null;
		const models = this.catalog();
		const entry = models.find((m) => m.id === failed.id);
		const level = entry ? bandOf(entry, priceBands(models)) : 1;
		const need = this.need(sent, vision);
		need.failed.add(failed.id);
		const found = select(models, need, level, this.priceBook(), this.ledger);
		if (!found.ok) return null;
		switched.set(failed.id, found.choice.model.id);
		if (main && this.isAuto && this.route) this.route = { ...this.route, model: found.choice.model.id };
		void this.s.models.refreshHealth(0).catch(() => {});
		this.s.log("fallback", `${failed.id} → ${found.choice.model.id}: ${error.kind}`);
		return this.runtime.getPhysicalModel(PROVIDER, found.choice.model.id) ?? null;
	}

	/** Biaya terbesar yang mungkin untuk satu permintaan, menurut batas konteks model yang bisa dipakai sekarang. */
	worstRequest(): { model: string; credits: number } | null {
		const book = this.priceBook();
		const blocked = new Set(this.settings.blockedModels);
		const models = this.catalog().filter((m) => (this.isAuto ? m.endpoint !== "messages" && m.endpoint !== "images" && !m.down && !blocked.has(m.id) : m.id === this.chosen));
		const all = models.map((m) => ({ model: m.id, credits: requestCeiling(book, m) })).filter((x) => Number.isFinite(x.credits));
		return all.sort((a, b) => b.credits - a.credits)[0] ?? null;
	}

	/** Model yang lebih murah per giliran daripada yang sekarang, untuk kartu batas dan saldo. */
	cheaper(): string | null {
		const now = this.limitsModel()?.id;
		const book = this.priceBook();
		const tokens = Math.max(20_000, this.contextTokens());
		const found = select(this.catalog(), { ...this.need(tokens, false), failed: new Set([...this.notAllowed, ...(now ? [now] : [])]) }, 0, book, this.ledger);
		if (!found.ok) return null;
		const one = (id: string) => this.ledger.credits(book, id, tokens) ?? Number.POSITIVE_INFINITY;
		return !now || one(found.choice.model.id) < one(now) * 0.9 ? found.choice.model.id : null;
	}

	// --- biaya dan batas -----------------------------------------------------------------------------------------------

	/** Giliran yang menanggung permintaan ini. Subagent di latar tidak termasuk giliran mana pun. */
	private payer(tag: Tag): Engine["run"] {
		return this.isLoose(tag) ? null : this.run;
	}

	private isLoose(tag: Tag): boolean {
		return tag.kind === "agent" && tag.id !== undefined && this.agents.all.get(tag.id)?.view.back === true;
	}

	private async admit(model: Model<Api>, sent: number, signal: AbortSignal | undefined, tag: Tag): Promise<{ model: Model<Api>; held: number }> {
		const run = this.payer(tag);
		const loose = this.isLoose(tag);
		const main = tag.kind === "main";
		if (run && main) {
			const other = run.switched.get(model.id);
			if (other) model = this.runtime.getPhysicalModel(PROVIDER, other) ?? model;
			if (this.o.maxTurns && run.turns >= this.o.maxTurns) {
				this.stopped = "turns";
				throw new Halt({ kind: "aborted", recovery: "stop", code: "max_turns", message: "max turns" });
			}
		}
		if (tag.kind === "agent" && tag.id) {
			const next = this.ledger.credits(this.priceBook(), model.id, sent) ?? 0;
			if (this.agents.room(tag.id, next, sent > model.contextWindow * 0.7) === "stop") throw new Halt({ kind: "credits_exhausted", recovery: "stop", code: "limit_agent", message: "the credit limit for this task is reached" });
		}
		const meter = run ? this.meter : null;
		if (run && !meter && tag.kind !== "suggest") await this.brake(run, signal);
		for (;;) {
			const next = this.ledger.credits(this.priceBook(), model.id, sent) ?? 0;
			// Jatah jadwal tidak ditanyakan: tidak ada yang menunggui, jadi kerjanya berhenti dan kabarnya dikirim.
			const spent = meter?.check(next + this.inflight);
			if (spent) {
				this.stopped = "budget";
				if (!main) queueMicrotask(() => void this.session.abort());
				throw new Halt({ kind: "credits_exhausted", recovery: "stop", code: "limit_schedule", message: this.host.termsText?.(spent) ?? "the limit of this schedule is reached" });
			}
			const check = this.budget.check(next + this.inflight);
			if (check.state === "ok") break;
			if (loose && check.state === "warn") break;
			// Saran bukan alasan untuk bertanya soal batas, dan subagent di latar tidak punya siapa pun untuk ditanya.
			if (loose) this.agents.all.get(tag.id!)!.view.why = "budget";
			if (loose || tag.kind === "suggest") throw new Halt({ kind: "credits_exhausted", recovery: "stop", code: `limit_${check.scope}`, message: this.host.limitText(check) });
			if (meter && check.state === "warn") {
				this.budget.accept(check.scope);
				continue;
			}
			const cheaper = this.cheaper();
			// Kartunya menyebut saldo; yang tersimpan bisa dari sebelum giliran ini.
			if (!this.o.script) await Promise.race([this.s.account.refresh(5_000).catch(() => {}), new Promise((r) => setTimeout(r, 2_000))]);
			if (signal?.aborted) throw new Halt({ kind: "aborted", recovery: "stop", message: "aborted" });
			// Selama mengantre, pertanyaan yang sama mungkin sudah dijawab di sini atau di chat lain.
			const answer = await this.ask<BudgetAnswer | null>(async (s) => (this.budget.check(next + this.inflight).state === "ok" ? null : this.host.budget(check, cheaper, s)), signal, () => ({ action: "stop" }));
			if (signal?.aborted) throw new Halt({ kind: "aborted", recovery: "stop", message: "aborted" });
			if (!answer) continue;
			if (answer.action === "raise") {
				if (check.scope === "session") this.setChatLimit(answer.to);
				else this.budget.setLimit(check.scope, answer.to);
			}
			else if (answer.action === "cheaper" && cheaper) {
				this.budget.accept(check.scope);
				if (main) await this.setModel(cheaper);
				model = this.runtime.getPhysicalModel(PROVIDER, cheaper) ?? model;
				if (this.budget.check(this.ledger.credits(this.priceBook(), model.id, sent) ?? 0).state !== "stop") break;
			} else if (answer.action === "continue" && check.state !== "stop") {
				this.budget.accept(check.scope);
				break;
			} else {
				this.stopped = "budget";
				if (!main) queueMicrotask(() => void this.session.abort());
				throw new Halt({ kind: "credits_exhausted", recovery: "stop", code: `limit_${check.scope}`, message: this.host.limitText(check) });
			}
		}
		if (run && main) run.turns++;
		const held = this.ledger.credits(this.priceBook(), model.id, sent) ?? 0;
		this.inflight += held;
		return { model, held };
	}

	/** Biaya giliran yang tidak biasa: lima kali rata-rata chat ini, setelah ada tiga giliran sebagai pembanding. */
	private async brake(run: NonNullable<Engine["run"]>, signal: AbortSignal | undefined): Promise<void> {
		if (!this.settings.askCostly || run.braked || this.o.script || this.turnCosts.length < 3) return;
		const average = this.turnCosts.reduce((a, b) => a + b, 0) / this.turnCosts.length;
		const spent = run.requests.reduce((n, r) => n + ((r as any).credits ?? r.estimate?.credits ?? 0), 0);
		// Di bawah satu kredit, bertanya lebih mengganggu daripada biayanya.
		if (spent < 1 || spent < average * 5) return;
		run.braked = true;
		if ((await this.ask<"continue" | "stop">((s) => this.host.brake(spent, average, s), signal, () => "stop")) === "continue") return;
		run.stop = "user";
		queueMicrotask(() => void this.session.abort());
		throw new Halt({ kind: "aborted", recovery: "stop", message: "aborted" });
	}

	private spent(s: Spent): void {
		const run = this.payer(s.tag);
		const p: Pending = { ...s, turnAt: run?.at ?? 0, ...(run && this.meter && { meter: this.meter }) };
		this.pending.push(p);
		if (run) {
			run.requests.push(p);
			if (s.tag.kind === "main" && !run.models.includes(s.model)) run.models.push(s.model);
		}
		// Tidak ada pesan di riwayat yang membawa biayanya, jadi perkiraannya ditulis sekarang.
		if (s.usage && s.message === undefined && this._session) {
			p.ref = `${s.at}-${++this.refs}`;
			this._session.sessionManager.appendCustomEntry(ENTRY.cost, { v: 1, ref: p.ref, purpose: s.tag.kind, tokens: totalTokens(s.usage), model: s.model, request: null, estimate: s.estimate?.credits ?? null, credits: s.estimate?.credits ?? 0 } satisfies CostEntry);
		}
		if (s.usage) {
			const billed = s.usage.input + s.usage.cacheRead + s.usage.cacheWrite;
			this.ledger.observe(s.model, s.sent, billed, s.usage.output);
			this.budget.spend(s.estimate?.credits ?? 0);
			p.meter?.spend(s.estimate?.credits ?? 0);
			if (s.estimate?.credits) this.host.event({ type: "spent", credits: s.estimate.credits, ...(!run && this.isLoose(s.tag) && { loose: true as const }) });
			if (s.tag.kind === "agent" && s.tag.id) this.agents.spent(s.tag.id, s.estimate?.credits ?? 0, true);
			if (overcounted(s.sent, billed) && !this.warned.has(`over:${s.model}`)) {
				this.warned.add(`over:${s.model}`);
				this.host.event({ type: "notice", code: "overcounted", model: s.model, sent: s.sent, billed });
			}
		}
		this.host.event({ type: "cost" });
	}

	/** Mencocokkan permintaan dengan log router. Perkiraan di riwayat tetap ada; angka nyata menjadi catatan terpisah. */
	private hurried = false;
	private leave: () => void = () => {};
	private readonly hurry = new Promise<void>((r) => (this.leave = r));

	/** Pengguna ingin berhenti sekarang: biayanya dicocokkan sekali saja, sisanya tetap perkiraan. */
	hurryUp(): void {
		this.hurried = true;
		// Yang dihentikan sesudah ini terputus karena griphub ditutup, bukan karena pengguna tidak menginginkannya.
		this.agents.leaving = true;
		this.leave();
	}

	private async settle(session: AgentSession): Promise<void> {
		// Endpoint khusus tidak punya log permintaan GripHub untuk dicocokkan; perkiraan sudah dicatat.
		if (this.s.isCustom()) {
			this.pending.length = 0;
			return;
		}
		const actual = new Map<Pending, number>();
		for (const wait of this.o.settleDelays ?? [0, 700, 2_000, 5_000]) {
			if (!this.pending.length || (wait > 1_000 && this.hurried)) break;
			if (wait) await Promise.race([new Promise((r) => setTimeout(r, wait)), this.hurry]);
			try {
				await this.s.account.refreshRequests();
			} catch {
				break;
			}
			const rows = this.s.account.snapshot().requests;
			for (const p of [...this.pending]) {
				const row = p.usage ? matchRow({ model: p.model, usage: p.usage, at: p.at }, rows, this.usedRows) : loneRow(p, rows, this.usedRows);
				if (!row) continue;
				this.usedRows.add(row.id);
				this.pending.splice(this.pending.indexOf(p), 1);
				if (p.usage) this.budget.correct(p.estimate?.credits ?? 0, row.credits!);
				else this.budget.spend(row.credits!);
				const more = row.credits! - (p.usage ? (p.estimate?.credits ?? 0) : 0);
				if (more) this.host.event({ type: "spent", credits: more, ...(this.isLoose(p.tag) && { loose: true as const }) });
				p.meter?.spend(more);
				if (p.tag.kind === "agent" && p.tag.id) this.agents.spent(p.tag.id, row.credits! - (p.usage ? (p.estimate?.credits ?? 0) : 0), this.pending.some((x) => x.tag.id === p.tag.id));
				actual.set(p, row.credits!);
				(p as any).credits = row.credits!;
				if (session === this._session) session.sessionManager.appendCustomEntry(ENTRY.cost, { v: 1, ...(p.message !== undefined && { message: p.message }), ...(p.ref && { ref: p.ref, tokens: totalTokens(p.usage!) }), ...(p.tag.kind !== "main" && { purpose: p.tag.kind }), model: p.model, request: row.id, estimate: p.estimate?.credits ?? null, credits: row.credits! } satisfies CostEntry);
			}
		}
		// Permintaan yang dihentikan dan tidak pernah muncul di log memang tidak ditagih.
		for (const p of [...this.pending]) if (!p.usage && Date.now() - p.at > 5_000) this.pending.splice(this.pending.indexOf(p), 1);
	}

	private summary(run: NonNullable<Engine["run"]>, aborted: boolean): TurnSummary {
		const done = run.requests.filter((r) => r.usage);
		const priced = (r: any): number | null => r.credits ?? r.estimate?.credits ?? null;
		const answered = done.length > 0;
		const written = done.flatMap((r) => r.written ?? []);
		return {
			ms: Date.now() - run.at,
			models: run.models,
			auto: this.isAuto,
			requests: done.length,
			floored: done.filter((r) => r.estimate?.floored).length,
			tokens: done.reduce((n, r) => n + r.usage!.input + r.usage!.output + r.usage!.cacheRead + r.usage!.cacheWrite, 0),
			...(written.length && { written: { tokens: written.reduce((n, w) => n + w.tokens, 0), ms: written.reduce((n, w) => n + w.ms, 0) } }),
			credits: run.requests.reduce((n, r) => n + (priced(r) ?? 0), 0),
			agents: run.requests.reduce((n, r) => n + (r.tag.kind === "agent" ? (priced(r) ?? 0) : 0), 0),
			settled: done.length > 0 && done.every((r) => (r as any).credits !== undefined),
			unpriced: done.filter((r) => priced(r) === null).length,
			aborted,
			...(run.error && !aborted && { error: run.error }),
			// Pesan jadwal tidak punya kolom tulis untuk dikembalikan; ia tetap di chat bersama sebab gagalnya.
			unsent: !run.auto && !run.meter && !answered && !aborted && run.error !== null,
			changed: run.changed,
			route: run.route,
			tests: run.tests,
			...(run.meter && { scheduled: run.meter.terms.name }),
			...(run.refused.length && { refused: run.refused }),
			...(run.stalled.length && { stalled: run.stalled }),
		};
	}

	/** Setelan ringkas untuk pi, dari model yang menjawab. */
	private compactionSettings(): { enabled: boolean; reserveTokens: number; keepRecentTokens: number } {
		const m = this._session ? this.limitsModel() : undefined;
		if (!m) return { enabled: true, reserveTokens: 16_384, keepRecentTokens: 20_000 };
		const base = compactAt(this.settings.compaction, m.contextWindow, breakEvenTokens(this.priceBook(), m.id));
		const at = this.compaction.threshold(base, m.contextWindow);
		return { enabled: true, reserveTokens: Number.isFinite(at) ? Math.max(0, m.contextWindow - at) : 0, keepRecentTokens: Math.min(20_000, Math.floor(m.contextWindow / 5)) };
	}

	// --- menjalankan ---------------------------------------------------------------------------------------------------

	get busy(): boolean {
		return this.run !== null || this.session.isStreaming || this.session.isCompacting;
	}

	/** Pemakaian giliran jadwal yang terakhir dimulai di sini; null setelah pengguna memulai giliran lain. */
	get scheduled(): TermsMeter | null {
		return this.meter;
	}

	/** Mengirim pesan. Selama agent bekerja, `steer` mengarahkan sekarang dan `queue` menunggu giliran berikutnya. */
	async send(text: string, images: Waiting["images"] = [], how: "steer" | "queue" = "steer", label = text, from: Origin[] = [], terms: TurnTerms | null = null): Promise<void> {
		this.autoTurns = 0;
		if (this.run) {
			this.guard.forgive();
			if (!this.session.isStreaming) {
				// Agent sedang diam: baru akan mulai, atau menunggu tes. pi akan menjalankan pesan ini sebagai giliran sendiri
				// yang berebut dengan yang ini, jadi pesannya ditahan sampai [drive].
				this.run.interject.push({ text, images, how, from });
				this.run.testing?.abort();
				this.host.event({ type: "queue" });
				return;
			}
			await this.inOrder(() => this.hand({ text, images, how, from }));
			return;
		}
		this.meter = terms && new TermsMeter(terms);
		await this.drive(label, images.length, false, (session) => this.tell(session, { text, images, how, from }));
	}

	private inOrder<T>(run: () => Promise<T>): Promise<T> {
		const next = this.queueing.then(run, run);
		this.queueing = next.catch(() => {});
		return next;
	}

	/** Pesan pengguna sebagai giliran sendiri, saat pi sedang diam. */
	private tell(session: AgentSession, m: Waiting): Promise<unknown> {
		this.reading = [m.from ?? []];
		return session.prompt(m.text, { images: m.images, expandPromptTemplates: true });
	}

	/** Menyerahkan pesan ke pi yang sedang bekerja. */
	private async hand(m: Waiting): Promise<void> {
		if (m.news) return this.steerNews(m.news);
		// Dicatat lebih dulu: pi bisa menerima dan membacakannya sebelum `prompt` kembali ke sini.
		this.handing[m.how].push(m);
		try {
			await this.session.prompt(m.text, { images: m.images, streamingBehavior: m.how === "queue" ? "followUp" : "steer", expandPromptTemplates: true });
		} finally {
			this.handing[m.how] = this.handing[m.how].filter((x) => x !== m);
		}
		this.trimWaiting();
	}

	private steerNews(news: News): void {
		this.steered.push(news);
		void this.session.sendCustomMessage(news, { triggerTurn: true }).catch((e) => this.s.log("job", e));
	}

	/**
	 * pi membaca antreannya dari depan, jadi yang tersisa selalu yang paling belakang. Ia mengabarkan setiap perubahan
	 * satu per satu: bertambah berarti pesan yang sedang diserahkan sudah diterima, berkurang berarti yang terdepan dibaca.
	 */
	private trimWaiting(): void {
		const s = this.session;
		for (const [lane, n] of [["steer", s.getSteeringMessages().length], ["queue", s.getFollowUpMessages().length]] as const) {
			const here = this.waiting[lane];
			if (n > here.length) here.push(...this.handing[lane].splice(0, n - here.length));
			for (const m of here.splice(0, Math.max(0, here.length - n))) this.reading.push(m.from ?? []);
		}
		this.host.event({ type: "queue" });
	}

	private async drive(label: string, images: number, auto: boolean, first: (session: AgentSession) => Promise<unknown>): Promise<void> {
		this.guard = new RunGuard(this.o.maxToolCalls);
		this.run = { at: Date.now(), label: shorten(label.replace(/\s+/g, " ").trim(), 120), requests: [], models: [], turnId: null, record: null, switched: new Map(), failed: new Set(), error: null, turns: 0, changed: false, stop: null, images, version: 0, baseline: null, agentRan: null, braked: false, asks: 0, tests: null, route: null, testing: null, next: [], planned: false, interject: [], auto, meter: this.meter, refused: [], stalled: [] };
		this.clearNext();
		if (!auto) this.noAutomation = false;
		this.meter?.start();
		// Sebab berhenti hanya milik giliran itu; tanpa ini tes tidak pernah jalan lagi setelah satu kali dihentikan.
		if (!this.o.script) this.stopped = null;
		this.verifier.fresh();
		this.web.searches = 0;
		const run = this.run;
		const session = this.session;
		try {
			if (this.budget.limit("daily") > 0) await Promise.race([this.refreshToday(), new Promise((r) => setTimeout(r, 3_000))]);
			void this.s.models.refreshHealth().catch(() => {});
			// Tidak ditunggu: selesai jauh sebelum model bisa mengubah sesuatu, dan pesannya tidak boleh tertahan.
			if (this.settings.verify) void this.verifier.detect().then((c) => (run.baseline = c), () => {});
			await first(session);
			do {
				for (const m of run.interject.splice(0)) {
					if (run.stop !== null) run.interject.push(m);
					// Jatah giliran otomatis berlaku juga di sini, supaya rantai pekerjaan pendek tidak berjalan tanpa akhir.
					else if (m.news) await session.sendCustomMessage(m.news, { triggerTurn: this.autoTurns++ < MAX_AUTO_TURNS });
					else await this.tell(session, m);
				}
				await this.verify(run, session);
			} while (run.interject.length && run.stop === null);
		} catch (e) {
			this.s.log("prompt", e);
			run.error ??= { kind: "bad_request", recovery: "stop", message: String((e as Error).message), text: String((e as Error).message), ...(e instanceof EngineError && { code: e.code }) };
		}
		await this.finish(run, session);
	}

	// --- pekerjaan latar dan ingatan ------------------------------------------------------------------------------------

	private async job(call: string, o: JobCall): Promise<{ text: string; ok: boolean; details?: unknown }> {
		if (o.action === "start") {
			// Beberapa yang diminta sekaligus sama-sama lolos dari pemeriksaan izin, karena belum ada yang mulai.
			if (this.jobs.active.length >= MAX_JOBS) return { ok: false, text: `Already ${MAX_JOBS} jobs are running. Stop one, or wait to be called.` };
			const j = this.jobs.start(plainText(o.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || shorten(o.command!.replace(/\s+/g, " "), 60), o.command!, o.unsandboxed === true);
			const rules = this.startRules.get(call);
			this.startRules.delete(call);
			if (rules) this.jobRules.set(j.id, rules);
			this.host.event({ type: "jobs" });
			return { ok: true, text: `Job ${j.id} is running. You will be called when it ends. Go on with other work, or end your turn now.`, details: { id: j.id } };
		}
		const j = this.jobs.find(o.id);
		if (!j) return { ok: false, text: "There is no job with that number." };
		if (o.action === "stop") {
			await this.jobs.stop(j, "agent");
			return { ok: true, text: `Job ${j.id} is stopped.`, details: { id: j.id } };
		}
		return { ok: true, text: `Job ${j.id}: ${j.state}${j.state === "running" ? `, ${Math.round((Date.now() - j.started) / 1000)} seconds so far` : ""}.\n\n${this.jobText(j) || "(no output yet)"}`, details: { id: j.id } };
	}

	private jobText(j: Job): string {
		const rules = this.jobRules.get(j.id);
		let text = j.output.trimEnd();
		if (rules?.redact) text = this.withoutSecretLines(text);
		const full = text;
		text = text.length > 8_000 ? `[... the start is left out. Full output: ${saveOutput(outputDir(), full)} ...]\n${text.slice(-7_500).replace(/^[^\n]*\n/, "")}` : text;
		return rules?.outside ? untrusted(rules.outside, text) : text.replace(/<(\/?\s*)job-output/gi, "&lt;$1job-output");
	}

	private async jobEnded(j: Job): Promise<void> {
		const session = this._session;
		this.host.event({ type: "jobs" });
		// Agent yang menghentikannya sudah tahu.
		if (!session || j.by === "agent") return;
		const text = await this.screen(this.jobText(j), `$ ${shorten(j.command, 80)}`).catch(() => "(the output could not be checked)");
		if (this._session !== session) return;
		this.deliver({ customType: "griphub.job", content: jobNews(j, text), display: false, details: { id: j.id, title: j.title, state: j.state, code: j.code, ms: (j.ended ?? j.started) - j.started } });
	}

	/** Kabar untuk agent: disisipkan bila ia sedang bekerja, membangunkannya bila diam. */
	private deliver(news: News, quiet = false): void {
		const session = this.session;
		const silent = quiet || news.details.state === "stopped";
		if (session.isCompacting && !this.run) return void setTimeout(() => this._session === session && this.deliver(news, quiet), 300).unref();
		if (this.run) {
			if (this.run.stop !== null || !session.isStreaming) this.run.interject.push({ text: "", images: [], how: "steer", news });
			else this.steerNews(news);
			return;
		}
		// Yang dihentikan pengguna cukup dicatat; menjawabnya hanya menghabiskan kredit.
		if (silent || this.autoTurns >= MAX_AUTO_TURNS || !this.s.key()) {
			void session.sendCustomMessage(news);
			if (!silent) this.host.event({ type: "notice", code: "auto_turns" });
			return;
		}
		this.autoTurns++;
		void this.drive(news.details.title, 0, true, (s) => s.sendCustomMessage(news, { triggerTurn: true })).catch((e) => this.s.log("job", e));
	}

	get memoryFiles(): Record<MemoryScope, string> {
		return memoryFiles(this.s.paths.dir, this.project);
	}

	/** Yang ikut di prompt chat ini. */
	memory(): ReturnType<typeof memoryPrompt> {
		if (!this.settings.memory) return { text: "", used: 0, left: 0 };
		try {
			const f = this.memoryFiles;
			return memoryPrompt(readFacts(f.user), readFacts(f.project));
		} catch (e) {
			this.s.log("memory", e);
			return { text: "", used: 0, left: 0 };
		}
	}

	private async remember(o: { fact: string; scope: MemoryScope; replaces?: string }, signal: AbortSignal | undefined): Promise<{ text: string; ok: boolean }> {
		const no = (text: string) => ({ ok: false, text });
		if (!this.settings.memory) return no("Memory is turned off by the user.");
		const c = cleanFact(o.fact);
		if (!c.ok) return no(c.why === "secret" ? "Refused: this looks like a secret, and secrets are never remembered." : c.why === "long" ? `Too long: at most ${MAX_FACT} characters.` : "The fact is empty.");
		const file = this.memoryFiles[o.scope];
		const known = readFacts(file);
		if (known.includes(c.text)) return { ok: true, text: "This is already remembered." };
		if (this.refused.has(c.text) || this.refused.size >= 3) return no("The user does not want this remembered. Do not propose it again.");
		const old = o.replaces ? (known.find((f) => f === plainText(o.replaces!).trim()) ?? null) : null;
		const said = await this.ask<string | null>((s) => this.host.remember(c.text, o.scope, old, s), signal, () => null, () => null);
		if (said === null && signal?.aborted) return no("The user stopped the work here.");
		if (said === null) {
			this.refused.add(c.text);
			return no("The user does not want this remembered. Go on without mentioning it again.");
		}
		await changeFact(file, old, said, this.memoryTitle(o.scope));
		return { ok: true, text: said === c.text ? "Remembered." : `Remembered, in the user's words: ${said}` };
	}

	private async remind(o: { text: string; at: string; repeat: string }, signal: AbortSignal | undefined): Promise<{ text: string; ok: boolean }> {
		const no = (text: string) => ({ ok: false, text });
		const now = Date.now();
		const at = wibTime(o.at);
		if (at === null) return no(`Refused: write the time as "YYYY-MM-DD HH:MM" in WIB. It is now ${showWib(now)} WIB.`);
		const kind = (["daily", "workdays", "weekly"] as const).find((k) => k === o.repeat) ?? "once";
		const draft: ReminderDraft = { text: o.text, chat: this.session.sessionManager.getSessionId(), when: kind === "once" ? { kind, at } : { kind, time: showWib(at).slice(11), day: wibWeekday(at) } };
		if (findSecrets(o.text).length) return no("Refused: a reminder is shown on the lock screen, so it must not contain a key or password.");
		try {
			const { text, when } = readReminder(draft, now);
			if (this.acting !== "bypass" && !(await this.ask<boolean>((s) => this.host.remind!(text, when, s), signal, () => false, () => false))) return no(signal?.aborted ? "The user stopped the work here." : "The user does not want this reminder. Go on without it.");
			await saveReminder(this.s.paths.dir, draft, "agent");
			return { ok: true, text: `The reminder is set. It will show on the user's phone at ${showWib(nextOf(when, now)!)} WIB${kind === "once" ? "" : `, then ${kind}`}.` };
		} catch (e) {
			if (!(e instanceof ReminderError)) throw e;
			return no(e.why === "past" ? `Refused: that time has passed. It is now ${showWib(now)} WIB.` : e.why === "far" ? "Refused: at most one year ahead." : e.why === "many" ? "Refused: there are already 50 reminders. Ask the user to remove some." : "Refused: the text or the time is missing.");
		}
	}

	/** Diperiksa layanan dulu, supaya kartunya hanya memuat yang benar-benar bisa jalan, persis seperti akan tersimpan. */
	private async propose(o: ProposeCall, signal: AbortSignal | undefined): Promise<{ text: string; ok: boolean; details?: unknown }> {
		const no = (text: string) => ({ ok: false, text });
		if (this.meter) return no("Refused: an automation cannot set up another automation. Suggest it to the user in your report instead.");
		if (this.acting === "plan") return no("Refused: plan mode only allows reading. Put this in the plan instead.");
		if (this.noAutomation) return no("The user already said no to an automation. Do not propose one again unless they ask.");
		const off = "The griphub server is not running, and it is what runs automations. Nothing was set up. Tell the user to run `griphub server` first, then ask again.";
		const now = await this.automations({}, "en");
		if (!now) return no(off);
		if (!now.ok) return no(`Refused: ${now.text}`);
		const read = draftOf(o, now.data, Date.now());
		if (typeof read === "string") return no(`Refused: ${read} It is now ${showWib(Date.now())} WIB.`);
		const key = this.s.key();
		if (findSecrets([read.name, read.text, read.check?.command, ...read.allow].join("\n")).length || (key && JSON.stringify(read).includes(key))) return no("Refused: an automation must not contain a key or password.");
		const save = { ...read, folder: this.project, model: this.isAuto ? "auto" : this.currentModel(), thinking: this.session.thinkingLevel };
		const dry = await this.automations({ save, dry: true }, "en");
		if (!dry?.ok) return no(dry ? `Refused: ${dry.text}` : off);
		const stop = (): ProposalAnswer => ({ do: "no" });
		const a = await this.ask<ProposalAnswer>((s) => this.host.automation!(proposal(dry.data, now.data.custom), s), signal, stop, stop);
		if (signal?.aborted) return no("The user stopped the work here.");
		if (a.do === "edit") return { ok: true, text: `Not set up yet. The user wants this changed first: ${a.note}\nPropose it again with that change.` };
		if (a.do === "no") {
			this.noAutomation = true;
			return no("The user does not want this automation. Go on without it.");
		}
		const r = await this.automations({ save }, this.s.lang);
		if (!r?.ok) return no(r ? `It could not be saved: ${r.text}` : off);
		return { ok: true, text: `Turned on by the user. First run: ${showWib(r.data.next)} WIB. They can change or stop it under automations.`, details: { sched: r.data.id, next: r.data.next } };
	}

	memoryTitle(scope: MemoryScope): string {
		return scope === "user" ? "Ingatan umum GripHub Code" : `Ingatan GripHub Code untuk ${this.project}`;
	}

	/** Jawaban terakhir giliran ini selesai wajar, jadi masih ada yang bisa diuji atau diperbaiki. */
	private finished(run: NonNullable<Engine["run"]>, session: AgentSession): boolean {
		const final: any = session.messages.findLast((m: any) => m.role === "assistant");
		return run.stop === null && run.error === null && this.stopped === null && final?.stopReason === "stop" && final.timestamp >= run.at;
	}

	/** Tes setelah perubahan, lalu putaran perbaikan. Berhenti bila lulus, tidak ada kemajuan, atau putarannya habis. */
	private async verify(run: NonNullable<Engine["run"]>, session: AgentSession): Promise<void> {
		const rounds = this.settings.verifyRounds;
		let failed = "";
		let asked = false;
		for (let round = 0; this.settings.verify && this._mode !== "plan" && this.finished(run, session) && run.changed; ) {
			const cp = await this.points();
			const seen = run.record ? await this.verifier.changes(cp, run.record.before).catch((e) => (this.s.log("verify", e), null)) : null;
			// Setelah gagal, perbaikannya bisa saja mengembalikan isi semula; itu tetap harus diuji.
			if (round === 0 && seen && !seen.code) return;
			const version = run.version;
			const abort = new AbortController();
			run.testing = abort;
			const r = await this.verifier
				.check({ round, rounds, baseline: run.baseline, tests: seen?.tests ?? null, agentRan: run.agentRan && run.agentRan.version === run.version ? run.agentRan : null, signal: abort.signal })
				.finally(() => (run.testing = null));
			// Pesan baru dikerjakan dulu; tesnya diulang sesudahnya.
			if (run.interject.length) return this.host.event({ type: "tests", state: "done", outcome: { ...r.outcome, status: "stopped" }, more: true });
			// Pertanyaannya ditutup dengan Hentikan: bukan penolakan yang perlu diingat.
			const o: TestOutcome = abort.signal.aborted && r.outcome.status === "declined" ? { ...r.outcome, status: "stopped" } : r.outcome;
			run.tests = o;
			if (round === 0 && (o.status === "passed" || o.status === "failed")) {
				const model = last(run.models);
				if (model) this.ledger.checked(model, o.status === "passed");
			}
			const broken = o.status === "failed" || o.status === "timeout";
			// Tes yang dilemahkan saat memperbaiki diminta kembali, sekali. Yang sejak awal berubah cukup ditunjukkan.
			const loosened = round > 0 && !asked && o.status === "passed" && o.shift?.state === "weakened";
			const more = this.finished(run, session) && round < rounds && ((broken && r.key !== failed) || loosened);
			this.host.event({ type: "tests", state: "done", outcome: o, more });
			if (o.status !== "none" && o.status !== "declined" && o.status !== "not_run") session.sessionManager.appendCustomEntry(ENTRY.tests, { ...o, tail: cleanPass(o) ? "" : o.tail });
			if (!more) return;
			if (broken) {
				failed = r.key;
				// Gagal dua kali berturut-turut dengan model yang sama: naik satu kelas.
				if (round > 0 && this.isAuto && this.router.last) {
					this.router = { ...this.router, floor: Math.min(this.settings.smartMax, Math.max(this.router.floor, this.router.last.band + 1)) as 0 | 1 | 2, calm: 0 };
					this.route = null;
				}
			} else asked = true;
			round++;
			await session.sendCustomMessage({ customType: "griphub.tests", content: broken ? failurePrompt(o, r.evidence) : weakenedPrompt(o), display: false, details: undefined }, { triggerTurn: true });
			// Agent memilih tidak mengubah apa pun: menjalankan tes yang sama lagi tidak memberi tahu apa-apa.
			if (run.version === version) return;
		}
	}

	/** `/test`: menjalankan tes sekarang, atas permintaan pengguna. Hasil gagal masuk konteks supaya bisa langsung dibahas. */
	async test(signal: AbortSignal): Promise<TestOutcome> {
		this.verifier.fresh();
		const r = await this.verifier.check({ round: 0, rounds: 0, baseline: null, tests: null, agentRan: null, signal });
		const o = r.outcome;
		this.host.event({ type: "tests", state: "done", outcome: o, more: false });
		if (o.command && !["none", "declined", "not_run", "stopped"].includes(o.status)) {
			this.session.sessionManager.appendCustomEntry(ENTRY.tests, { ...o, tail: cleanPass(o) ? "" : o.tail });
			await this.session.sendCustomMessage({ customType: "griphub.tests", content: cleanPass(o) ? `The user ran the project's tests (${o.command}): they pass.` : `The user ran the project's tests (${o.command}). Result: ${o.status}.\n\n<test-output>\n${r.evidence}\n</test-output>`, display: false, details: undefined });
		}
		return o;
	}

	async refreshToday(maxAgeMs = 60_000): Promise<void> {
		const pending = this.pending.reduce((n, p) => n + (p.estimate?.credits ?? 0), 0);
		const t = await this.s.account.refreshToday(maxAgeMs).catch(() => null);
		if (t) this.budget.setToday(t.credits, pending, t.fetchedAt);
	}

	private async finish(run: NonNullable<Engine["run"]>, session: AgentSession): Promise<void> {
		const final: any = session.messages.findLast((m: any) => m.role === "assistant");
		const aborted = run.stop !== null || (final?.stopReason === "aborted" && final.timestamp >= run.at);
		// Konteks yang kepanjangan sudah diringkas pi lalu dicoba lagi, dan jawaban terakhirnya datang sesudah galat itu.
		if (run.error?.kind === "context_too_long" && final?.stopReason === "stop" && final.timestamp >= (run.errorAt ?? Number.POSITIVE_INFINITY)) run.error = null;
		const failed = !aborted && (run.error !== null || (final?.stopReason === "error" && final.timestamp >= run.at));
		if (failed && !run.error) run.error = { kind: "server", recovery: "stop", message: String(final?.errorMessage ?? ""), text: String(final?.errorMessage ?? ""), ...(this.unroutable && this.unroutable === final?.errorMessage && { code: "no_model" }) };
		if (!failed) run.error = null;
		if (this.router.last) this.router = { ...this.router, last: { ...this.router.last, failed: failed || final?.stopReason === "length" || run.tests?.status === "failed" } };
		for (const m of run.models) this.ledger.turn(m, run.requests.filter((r) => r.model === m).length);
		if (run.record) {
			try {
				run.record.after = await (await this.points()).take();
				if (session === this._session) session.sessionManager.appendCustomEntry(ENTRY.turnEnd, { v: 1, id: run.turnId, after: run.record.after });
			} catch (e) {
				this.s.log("checkpoint", e);
			}
		}
		run.meter?.stop();
		const summary = this.summary(run, aborted);
		if (summary.requests) this.turnCosts = [...this.turnCosts, summary.credits].slice(-20);
		if (summary.unsent) {
			// Pesan yang tidak pernah terjawab dikeluarkan dari chat, supaya tidak ganda saat dikirim ulang.
			const before = session.sessionManager.getBranch() as any[];
			const user = before.findLast((e) => e.type === "message" && e.message.role === "user");
			if (user) await session.navigateTree(user.id, { summarize: false }).catch(() => {});
			const left = new Set(session.sessionManager.getBranch().map((e) => e.id));
			const from = before.flatMap((e) => (e.customType === ENTRY.prompt && !left.has(e.id) ? [{ ref: e.data.ref, ...(e.data.device && { device: e.data.device }) }] : []));
			if (from.length) this.host.event({ type: "returned", from });
		}
		if (this.steered.length) {
			// Tersisa di antrean pi karena gilirannya diputus.
			const { mine, news } = this.pull();
			run.interject.push(...mine, ...news.map((n): Waiting => ({ text: "", images: [], how: "steer", news: n })));
		}
		this.run = null;
		this.saveResult(session, run.at, summary);
		this.host.event({ type: "turn", at: run.at, summary });
		const next = this.suggestNext(run, session, summary).catch((e) => this.s.log("suggest", e));
		if (summary.error && outOfCredits(summary.error)) void this.outOfCredits().catch((e) => this.s.log("empty", e));
		// Datang tepat saat giliran ini ditutup.
		const rest = run.interject.splice(0);
		const late = rest.filter((m) => !m.news);
		// Setelah pengguna menghentikan agent, pekerjaan latar tidak boleh langsung membangunkannya lagi.
		for (const m of rest) if (m.news) this.deliver(m.news, run.stop === "user");
		// Pesan yang membawa `ref` tetap satu per satu: perangkat pengirimnya menunggu kabar untuk masing-masing.
		if (late.some((m) => m.from?.length)) for (const m of late) void this.send(m.text, m.images, m.how, m.text, m.from).catch((e) => this.s.log("send", e));
		else if (late.length) void this.send(late.map((m) => m.text).join("\n\n"), late.flatMap((m) => m.images)).catch((e) => this.s.log("send", e));
		await this.ledger.save().catch(() => {});
		// Biayanya ikut dicocokkan bersama giliran ini.
		if (this.settings.suggest !== "session") await next;
		if (run.requests.length) await this.settle(session).catch((e) => this.s.log("settle", e));
		const settled = { ...this.summary(run, aborted), ms: summary.ms, unsent: summary.unsent };
		if (settled.credits !== summary.credits || settled.settled !== summary.settled) this.saveResult(session, run.at, settled);
		this.host.event({ type: "settled", at: run.at, summary: settled });
	}

	// --- saran pesan berikutnya -----------------------------------------------------------------------------------------

	private nexting: AbortController | null = null;
	private nextShown = false;

	/** Giliran baru atau chat lain: saran yang tadi tidak berlaku lagi, juga yang masih ditunggu. */
	private clearNext(): void {
		this.nexting?.abort();
		this.nexting = null;
		if (this.nextShown) this.host.event({ type: "next", items: [] });
		this.nextShown = false;
	}

	private async suggestNext(run: NonNullable<Engine["run"]>, session: AgentSession, sum: TurnSummary): Promise<void> {
		// Pesan yang dikembalikan sudah ada di kolom tulis, dan jadwal tidak ditunggui siapa pun.
		if (this.o.script || sum.unsent || run.meter || run.follow) return;
		this.clearNext();
		const quit = (this.nexting = new AbortController());
		const show = (items: Next[]) => {
			if (quit.signal.aborted || this.run || session !== this._session) return;
			this.nextShown = items.length > 0;
			this.host.event({ type: "next", items });
		};
		const rules: NextRule[] = [];
		const quota = sum.error && (sum.error.kind === "rate_limit" || outOfCredits(sum.error));
		if (sum.tests && (sum.tests.status === "failed" || sum.tests.status === "timeout")) rules.push("fix_tests");
		if (sum.error) rules.push("retry", ...(quota ? ["later" as const] : []));
		else if (sum.aborted) rules.push("continue");
		else if (run.planned && !sum.changed) rules.push("plan");
		if (await this.uncommitted()) rules.push("review", "commit");
		const fine = !sum.error && !sum.aborted;
		const { suggest } = this.settings;
		if (suggest === "session" || suggest === "off" || !fine) return show(orderNext(rules, fine && suggest === "session" ? run.next : []));
		// Yang dari keadaan tampil dulu; kolom tulis tidak menunggu jawaban model.
		show(orderNext(rules, []));
		if (quit.signal.aborted || !this.s.key()) return;
		const text = await this.askNext(session, sum, suggest, quit.signal).catch((e) => (quit.signal.aborted || this.s.log("suggest", e), ""));
		const model = parseNext(text);
		if (model.length) show(orderNext(rules, model));
	}

	/** Hanya pesan terakhir pengguna, jawaban akhirnya, dan ringkasan keadaan; bukan seluruh chat. */
	private async askNext(session: AgentSession, sum: TurnSummary, model: string, signal: AbortSignal): Promise<string> {
		const said = this.prompts().at(-1)?.text ?? "";
		const final: any = session.messages.findLast((m: any) => m.role === "assistant");
		const answer = (final?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
		const hide = (x: string, max: number) => maskSecrets(shorten(x, max), () => "secret").text;
		const text = [
			`The user's last message:\n${hide(said, 2_000)}`,
			`The agent's final answer:\n${hide(answer, 4_000)}`,
			`State: tests ${sum.tests?.status ?? "not run"}; files ${sum.changed ? "changed in this turn" : "not changed in this turn"}; mode ${this._mode}.`,
		].join("\n\n");
		return (await this.side({ purpose: "suggest", system: NEXT_PROMPT, text, signal, ...(model !== "cheapest" && { model }) })).text;
	}

	/** Ada perubahan agent di chat ini yang belum di-commit. */
	private async uncommitted(): Promise<boolean> {
		if (!this.turns().length) return false;
		try {
			const repo = await repoState(this.project);
			if (!repo || repo.busy || !repo.changes.length) return false;
			const mine = new Set((await this.review()).map((i) => repo.prefix + i.path));
			return repo.changes.some((c) => mine.has(c.path));
		} catch (e) {
			this.s.log("suggest", e);
			return false;
		}
	}

	/** Memutus pertanyaan saldo habis, yang muncul saat tidak ada giliran berjalan. */
	private emptying: AbortController | null = null;

	private async outOfCredits(): Promise<void> {
		if (!this.host.empty) return;
		const cheaper = this.cheaper();
		const cut = (this.emptying = new AbortController());
		try {
			if ((await this.ask<"cheaper" | "stop">((s) => this.host.empty!(cheaper, s!), cut.signal, () => "stop")) === "cheaper" && cheaper) await this.setModel(cheaper);
		} finally {
			this.emptying = null;
		}
	}

	private saveResult(session: AgentSession, at: number, summary: TurnSummary): void {
		// Giliran yang pesannya dikembalikan tidak meninggalkan apa pun di chat.
		if (session !== this._session || summary.unsent) return;
		session.sessionManager.appendCustomEntry(ENTRY.result, { v: 1, at, summary: { ...summary, ...(summary.tests && { tests: { ...summary.tests, tail: "" } }) } } satisfies ResultEntry);
	}

	async abort(): Promise<void> {
		this.emptying?.abort();
		// Menghentikan tes tidak membatalkan pekerjaan yang sudah selesai.
		if (this.run?.testing) return this.run.testing.abort();
		if (this.run) this.run.stop ??= "user";
		this.run?.follow?.abort();
		await this.session.abort();
	}

	private async presentPlan(plan: string, signal: AbortSignal | undefined): Promise<string> {
		const a = await this.ask<PlanAnswer>((s) => this.host.plan(plan, s), signal, () => ({ action: "exit" }));
		if (a.action === "run") {
			this.leavePlan();
			if (this.run) this.run.planned = true;
			this.planNote = null;
			return "The user approved the plan. Plan mode is off: carry it out now, step by step, and keep the todo list current.";
		}
		if (a.action === "change") return `The user wants changes to the plan: ${a.note}\nRevise it and call present_plan again.`;
		this.leavePlan();
		return "The user closed the plan without running it. Do not change anything now. Reply with one short sentence and wait.";
	}

	/** Menunggu jawaban di dalam giliran yang sama, juga di mode Bypass: ini soal arah kerja, bukan izin. */
	private async askUser(raw: unknown, signal: AbortSignal | undefined): Promise<{ text: string; ok: boolean; details?: Asked }> {
		const questions = parseQuestions(raw);
		if (typeof questions === "string") return { ok: false, text: questions };
		const run = this.run;
		if (run && run.asks >= MAX_ASKS) return { ok: false, text: `Refused: you already asked ${MAX_ASKS} times in this turn. Stop asking and do the work: decide the rest yourself and say what you assumed.` };
		if (run) run.asks++;
		const after = this.meter?.terms.answerAfter ?? null;
		const late = new AbortController();
		const both = after === null ? signal : AbortSignal.any([late.signal, ...(signal ? [signal] : [])]);
		let timer: NodeJS.Timeout | undefined;
		const a = await this.ask<AskAnswer>((s) => {
			if (after !== null) timer = setTimeout(() => late.abort(), after);
			return this.host.question(questions, s);
		}, both, () => null).finally(() => clearTimeout(timer));
		if (signal?.aborted) return { ok: false, text: "The user stopped the work here." };
		const details = a === null && late.signal.aborted ? { ...asked(questions, suggested(questions)), auto: true as const } : asked(questions, a);
		return { ok: true, text: askResult(details), details };
	}

	/** `!perintah`: dijalankan atas nama pengguna, jadi tanpa pemeriksa izin. Hasilnya masuk konteks kecuali [silent]. */
	async shell(command: string, silent: boolean, onData: (tail: string) => void, signal: AbortSignal): Promise<{ output: string; code: number | null; ended: "exit" | "timeout" | "aborted"; ms: number }> {
		const r = await runShell(this.pi.createLocalBashOperations(), { command, cwd: this.project, env: this.shellEnv(), timeout: COMMAND_TIMEOUT_S, signal, onData });
		let file: string | undefined;
		const cut = headTail(r.output.trimEnd(), (lines, bytes) => `[... ${lines} lines (${Math.round(bytes / 1024)} KB) left out here. Full output: ${(file ??= saveOutput(outputDir(), r.output))} ...]`);
		this.session.recordBashResult(command, { output: cut.text, exitCode: r.code ?? undefined, cancelled: r.ended !== "exit", truncated: file !== undefined, ...(file && { fullOutputPath: file }) } as any, { excludeFromContext: silent });
		return r;
	}

	/** Chat proyek ini, terbaru lebih dulu. */
	async chats(): Promise<{ path: string; title: string; at: number; messages: number; words: string; current: boolean }[]> {
		const now = this.session.sessionManager.getSessionFile();
		const all = await this.pi.SessionManager.list(this.project, this.sessionDir);
		return all
			.filter((c) => c.messageCount > 0)
			.sort((a, b) => b.modified.getTime() - a.modified.getTime())
			.map((c) => ({ path: c.path, title: plainText(c.name ?? userText({ content: c.firstMessage })).replace(/\s+/g, " ").trim(), at: c.modified.getTime(), messages: c.messageCount, words: c.allMessagesText.slice(0, 20_000), current: c.path === now }));
	}

	get chatName(): string | null {
		return this.session.sessionManager.getSessionName() ?? null;
	}

	/** Nama kosong mengembalikan judul dari pesan pertama. */
	rename(name: string): void {
		this.session.setSessionName(name);
	}

	/**
	 * Menghapus riwayat satu chat. Chat yang sedang terbuka di sini diganti chat baru lebih dulu. Titik simpan tidak
	 * disentuh: isinya dipakai bersama chat lain dan cabangnya, dan dibersihkan sendiri setelah 30 hari.
	 */
	async removeChat(path: string): Promise<"removed" | "in_use"> {
		if (dirname(path) !== this.sessionDir || !path.endsWith(".jsonl")) throw new Error(`not a chat of this project: ${path}`);
		if (this.openChats.elsewhere(path)) return "in_use";
		if (this._session?.sessionManager.getSessionFile() === path) await this.open({ kind: "new" });
		rmSync(path, { force: true });
		eraseAgents(this.s.paths.agent, chatIdOf(path));
		return "removed";
	}

	/** Chat baru yang berisi semua sebelum pesan [entry]. Chat lama tidak berubah. */
	async fork(entry: string): Promise<string | null> {
		const sm = this.session.sessionManager;
		const text = this.prompts().find((p) => p.entry === entry)?.text ?? null;
		const file = sm.getSessionFile();
		const parent = sm.getEntry(entry)?.parentId;
		const own = this.instructions;
		if (!parent || !file) await this.open({ kind: file ? "new" : "memory" });
		else {
			const copy = this.pi.SessionManager.open(file, this.sessionDir, this.project);
			const branch = copy.createBranchedSession(parent);
			await this.open(branch ? { kind: "file", path: branch } : { kind: "new" });
		}
		// Cabang melanjutkan chat yang sama, juga bila promptnya baru dipasang setelah titik cabangnya.
		if (this.instructions !== own) this.setInstructions(own);
		return text;
	}

	/** Menarik kembali pesan yang belum sempat dibaca agent. */
	takeQueue(): string[] {
		return this.takeWaiting().map((m) => m.text);
	}

	/** Sama, beserta asal setiap pesannya. */
	takeWaiting(): QueuedMessage[] {
		const { mine, news } = this.pull();
		// Pengguna sedang menghentikan agent: kabarnya dicatat setelah gilirannya ditutup.
		if (this.run) for (const n of news) this.run.interject.push({ text: "", images: [], how: "steer", news: n });
		else for (const n of news) this.deliver(n, true);
		return mine.map(shown);
	}

	queue(): QueuedMessage[] {
		return this.queued().map(shown);
	}

	private queued(): Waiting[] {
		return [...(this.run?.interject ?? []), ...this.waiting.steer, ...this.waiting.queue].filter((m) => !m.news);
	}

	/** Mengosongkan antrean. pi menghapus semuanya sekaligus, jadi kabar pekerjaan latar dikembalikan terpisah. */
	private pull(): { mine: Waiting[]; news: News[] } {
		const mine = this.queued();
		const news = [...(this.run?.interject.flatMap((m) => m.news ?? []) ?? []), ...this.steered];
		if (this.run) this.run.interject = [];
		this.steered = [];
		this.waiting.steer = [];
		this.waiting.queue = [];
		this.session.clearQueue();
		return { mine, news };
	}

	/** Mengubah satu pesan di antrean. Mengembalikan false bila pesannya sudah telanjur dibaca. */
	changeQueue(at: QueuedMessage | { ref: string }, how: "now" | "remove"): Promise<boolean> {
		return this.inOrder(() => this.requeue(at, how));
	}

	private async requeue(at: QueuedMessage | { ref: string }, how: "now" | "remove"): Promise<boolean> {
		const all = this.queued();
		// Dua pesan bisa bertulisan sama; `ref` tidak pernah.
		const ref = "ref" in at ? at.ref : at.from?.[0]?.ref;
		const i = all.findIndex((m) => (ref !== undefined ? m.from?.some((f) => f.ref === ref) : m.how === (at as QueuedMessage).how && userText({ content: m.text }) === (at as QueuedMessage).text));
		if (i < 0) return false;
		const target = all[i]!;
		for (const n of this.pull().news) this.deliver(n);
		const next = how === "now" ? [{ ...target, how: "steer" as const }, ...all.filter((m) => m !== target)] : all.filter((m) => m !== target);
		for (const m of next) {
			if (this.run && this.session.isStreaming) await this.hand(m);
			else void this.send(m.text, m.images, m.how, m.text, m.from).catch((e) => this.s.log("queue", e));
		}
		return true;
	}

	/** Masih ada biaya yang berupa perkiraan, atau subagent yang bekerja di luar giliran. */
	get unsettled(): boolean {
		return this.pending.length > 0 || this.loose > 0;
	}

	leavePlan(): void {
		if (this._mode === "plan") this.setMode(this.before === "plan" ? "ask_risky" : this.before);
	}

	async compact(): Promise<void> {
		await this.session.compact();
	}

	/** Jawaban yang sedang datang: lama berpikir sejauh ini, sejak kapan ia berpikir lagi, dan kapan terakhir selesai. */
	private thought = { ms: 0, since: null as number | null, ended: null as number | null };

	/** Dari potongan pikiran pertama sampai isi lain mulai datang. Beberapa bagian dijumlahkan. */
	private measureThinking(event: AgentSessionEvent): void {
		if (event.type !== "message_start" && event.type !== "message_update" && event.type !== "message_end") return;
		const m: any = event.message;
		if (m.role !== "assistant") return;
		const w = this.thought;
		if (event.type === "message_start") Object.assign(w, { ms: 0, since: null, ended: null });
		const kind = event.type === "message_update" ? event.assistantMessageEvent.type : "";
		if (kind === "thinking_start" || kind === "thinking_delta") w.since ??= performance.now();
		else if (w.since !== null) {
			w.ended = performance.now();
			w.ms += w.ended - w.since;
			w.since = null;
			this.host.event({ type: "thought", message: m.timestamp, ...this.thoughtTime() });
		}
	}

	/**
	 * Pikiran yang tiba sekaligus tidak bisa diukur dari alirannya: selisih antar-potongannya nyaris nol, padahal
	 * modelnya berpikir selagi kita menunggu. Yang pasti hanya batas atasnya, yaitu sejak permintaan dikirim.
	 */
	private thoughtTime(): ThoughtTime {
		const { ms, ended } = this.thought;
		const { sentAt, replyAt } = this.gateway;
		if (sentAt === null) return { ms: Math.max(1, Math.round(ms)) };
		const end = ended ?? performance.now();
		const least = atOnce(end - sentAt);
		if (ms >= least) return { ms: Math.round(ms) };
		// Router sudah mulai menjawab jauh sebelum pikirannya tiba: jeda itulah waktu berpikirnya.
		if (replyAt !== null && replyAt >= sentAt && end - replyAt >= least) return { ms: Math.round(end - replyAt) };
		return { ms: Math.round(end - sentAt), atMost: true };
	}

	private onSession(event: AgentSessionEvent): void {
		this.measureThinking(event);
		// Yang diketik sebelum model mulai menjawab menyusul sekarang.
		if (event.type === "agent_start" && this.run?.interject.length) for (const m of this.run.interject.splice(0)) void this.inOrder(() => this.hand(m)).catch((e) => this.s.log("steer", e));
		if (event.type === "queue_update") this.trimWaiting();
		if (event.type === "message_start" && ["griphub.job", AGENT_NEWS].includes((event.message as any).customType)) this.steered = this.steered.filter((n) => n.details !== (event.message as any).details);
		this.host.event({ type: "session", event });
		// Setelah isinya sampai ke layar, supaya lamanya punya tempat.
		if (event.type !== "message_end") return;
		const m: any = event.message;
		if (m.role !== "assistant" || !m.content.some((c: any) => c.type === "thinking" && c.thinking?.trim())) return;
		const time = this.thoughtTime();
		this.session.sessionManager.appendCustomEntry(ENTRY.thought, { v: 1, message: m.timestamp, ...time });
		this.host.event({ type: "thought", message: m.timestamp, ...time });
	}

}

// --- pembantu ---------------------------------------------------------------------------------------------------------

/** Untuk subagent yang percakapan lamanya tidak bisa dipakai lagi: yang masih tercatat di chat diceritakan kembali. */
const retold = (past: AgentRecord[], task: string): string =>
	`You worked on this before, but that conversation is no longer available. This is what is left of it.\n\n${past.slice(-3).map((r) => `Task then:\n${shorten(r.task, 4_000)}\n\nYour report then:\n${shorten(r.report, 6_000) || "(none: you were interrupted)"}`).join("\n\n")}\n\nThe task now:\n${task}`;

/** Letak chat sebuah proyek, sama seperti penamaan pi. */
export const sessionDir = (agentDir: string, project: string): string => join(agentDir, "sessions", `--${project.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`);

/** Folder hasil penuh, milik pengguna ini saja. Di luar folder data ghc, karena yang di sana dianggap rahasia. */
export function outputDir(): string {
	const dir = join(tmpdir(), `griphub-code-${process.getuid?.() ?? userInfo().username}`);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const st = statSync(dir);
	// Folder dengan nama yang sama milik orang lain tidak dipakai.
	if (process.getuid && (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)) throw new Error(`${dir} is not private`);
	return dir;
}

const expandHome = (p: string) => (p === "~" || p.startsWith("~/") ? homedir() + p.slice(1) : p);
export const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Perintah yang mengambil isi dari luar perangkat ini. */
function outsideSource(command: string, ctx: { project: string; home: string; dataDir: string }): string | null {
	try {
		for (const u of analyze(command, ctx).units) {
			const f = u.findings.find((x) => x.reason === "network");
			if (f) return f.detail ?? u.argv?.[0] ?? "network";
			if (u.argv?.[0] === "gh") return "github";
		}
	} catch {}
	return null;
}

/** Baris log untuk permintaan yang dihentikan: modelnya sama, waktunya di dalam permintaan itu, dan hanya ada satu. */
function loneRow(p: Spent, rows: RequestRow[], used: ReadonlySet<number>): RequestRow | undefined {
	const hits = rows.filter((r) => r.model === p.model && r.credits !== null && r.credits > 0 && !used.has(r.id) && r.at >= p.started - 5_000 && r.at <= p.at + 30_000);
	return hits.length === 1 ? hits[0] : undefined;
}

/** Batas yang terakhir dipilih pengguna di satu chat; undefined bila ia memakai bawaannya. */
export function chosenLimit(entries: any[]): number | undefined {
	const e = entries.findLast((x) => x.type === "custom" && x.customType === ENTRY.limit && x.data?.start !== true && VALID.sessionLimit(x.data?.credits));
	return e?.data.credits;
}

/** Biaya yang tercatat di satu chat: angka log bila ada, selain itu perkiraannya. */
export function sessionCredits(branch: any[]): number {
	const real = new Map<number, number>();
	const refs = new Map<string, number>();
	let total = 0;
	for (const e of branch) {
		if (e.type !== "custom" || e.customType !== ENTRY.cost) continue;
		if (e.data.message !== undefined) real.set(e.data.message, e.data.credits);
		else if (e.data.ref) refs.set(e.data.ref, e.data.credits);
		else total += e.data.credits;
	}
	for (const c of refs.values()) total += c;
	for (const e of branch) {
		if (e.type === "message" && e.message.role === "assistant" && e.message.provider === PROVIDER) total += real.get(e.message.timestamp) ?? e.message.usage?.cost?.total ?? 0;
	}
	return total;
}

/** Biaya tiap giliran di cabang ini. Pesan yang diarahkan di tengah giliran bukan giliran baru. */
export function turnCredits(branch: any[]): number[] {
	const real = new Map<number, number>();
	for (const e of branch) if (e.type === "custom" && e.customType === ENTRY.cost && e.data.message !== undefined) real.set(e.data.message, e.data.credits);
	const out: number[] = [];
	const refs = new Map<string, number>();
	let open = false;
	for (const e of branch) {
		if (e.type === "message") {
			const m = e.message;
			if (m.role === "user" && !open) out.push(0);
			else if (m.role === "assistant") {
				open = m.stopReason === "toolUse";
				if (out.length && m.provider === PROVIDER) out[out.length - 1]! += real.get(m.timestamp) ?? m.usage?.cost?.total ?? 0;
			}
		} else if (e.type === "custom" && e.customType === ENTRY.cost && e.data.message === undefined && out.length) {
			// Yang bernama ditulis dua kali: perkiraan, lalu angka pastinya.
			out[out.length - 1]! += e.data.credits - (refs.get(e.data.ref) ?? 0);
			if (e.data.ref) refs.set(e.data.ref, e.data.credits);
		}
	}
	return out.filter((c) => c > 0);
}

const shown = (m: Waiting): QueuedMessage => ({ text: userText({ content: m.text }), how: m.how, ...(m.from?.length && { from: m.from }), ...(m.images.length && { images: m.images.length }) });

export const relativeTo = (project: string, path: string) => {
	const r = relative(project, path);
	return r && !r.startsWith("..") ? r : path;
};
