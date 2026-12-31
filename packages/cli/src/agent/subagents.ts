/**
 * Subagent: tugas kecil di percakapan sendiri. Yang kembali ke chat utama hanya laporannya, jadi konteks utama tetap kecil.
 *
 * Batasnya tiga: jumlah yang bersamaan, waktu, dan kredit. Mendekati batas, subagent tidak langsung diputus: tool-nya
 * ditutup dan ia diminta menulis laporan dari yang sudah ditemukan.
 *
 * Percakapannya disimpan, jadi satu subagent bisa bekerja beberapa putaran: tugas susulan atau lanjutan yang terputus
 * memakai percakapan yang sama. Batasnya berlaku per putaran.
 */

import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { type AgentKind, plainText, RunGuard } from "@griphub-code/core";

export type AgentProfile = "read" | "full";
/** `cut`: griphub mati sebelum selesai. `sent`: hanya di hasil tool, saat pekerjaannya diserahkan ke latar. */
export type AgentState = "waiting" | "running" | "closing" | "done" | "partial" | "stopped" | "failed" | "cut" | "sent";

/** Satu langkah subagent untuk dilihat pengguna: satu tool, atau teks pendek yang ditulisnya. Ikut tersimpan di riwayat chat. */
export type AgentStep =
	| { kind: "tool"; name: string; args: Record<string, unknown>; state: "running" | "done" | "failed" | "denied" | "stopped"; at: number; ms?: number; details?: Record<string, unknown>; why?: string }
	| {
			kind: "text";
			text: string;
			at: number;
			/** Bukan tulisan subagent, melainkan pesan untuknya. */
			by?: "user" | "main";
			/** Pesannya sudah dibaca subagent. */
			read?: boolean;
			/** Tugas susulan: awal putaran berikutnya. */
			follow?: true;
			/** Laporan putaran sebelumnya. */
			report?: true;
	  };

/** Untuk layar; percakapan lengkapnya tidak pernah ikut. */
export interface AgentView {
	id: string;
	title: string;
	profile: AgentProfile;
	state: AgentState;
	model: string;
	ms: number;
	credits: number;
	estimated: boolean;
	calls: number;
	/** Panggilan tool yang sedang atau terakhir berjalan. */
	now: { tool: string; args: any } | null;
	steps: AgentStep[];
	/** Kenapa ditutup sebelum selesai. */
	why?: "time" | "credits" | "calls" | "user" | "budget";
	/** Nomornya di chat ini, sama di semua putarannya. Tidak ada di chat dari versi lama. */
	no?: number;
	round?: number;
	/** Tidak ditunggu agent utama. */
	back?: true;
	/** Putaran ini diminta pengguna langsung, bukan oleh agent utama. */
	by?: "user";
	/** Subagent bernama: id dan asal berkasnya, dan namanya untuk layar. */
	kind?: { id: string; from: AgentKind["from"] };
	as?: string;
}

export const isLive = (v: { state: AgentState }): boolean => v.state === "waiting" || v.state === "running" || v.state === "closing";

export interface AgentLimits {
	minutes: number;
	credits: number;
}

/** Cukup untuk melihat pekerjaannya, juga di chat yang dibuka lagi. */
export interface AgentRecord {
	view: AgentView;
	task: string;
	report: string;
	/** Awal keluaran setiap langkah. Tidak disimpan di chat; untuk putaran lama dibaca dari percakapannya bila diminta. */
	outputs: Map<AgentStep, string>;
	/** Berkas percakapannya, dan titik terakhirnya. Null: tidak disimpan. */
	file?: string | null;
	leaf?: string | null;
	/** Titik percakapan tempat putaran ini mulai. */
	from?: string | null;
}

/** Satu putaran yang akan dijalankan. */
export interface AgentOrder {
	title: string;
	profile: AgentProfile;
	/** Seperti ditulis pemintanya. */
	task: string;
	no: number;
	round: number;
	file: string | null;
	back?: true;
	by?: "user";
	/** Subagent bernama, dengan isinya saat putaran ini dimulai. */
	kind?: AgentKind;
	/** Putaran sebelumnya dari subagent yang sama, terlama lebih dulu. */
	past?: AgentRecord[];
}

export interface Subagent extends AgentRecord {
	session: AgentSession | null;
	guard: RunGuard;
	/** Berkas yang diubah. */
	files: Set<string>;
	started: number;
	abort: AbortController;
	order: AgentOrder;
	/** Pesan di tengah kerja yang belum dibaca. */
	said: Extract<AgentStep, { kind: "text" }>[];
	/** Entri awalnya di riwayat chat. */
	entry?: string;
}

export interface SubagentHost {
	/** Mencatat bahwa putaran ini dimulai. */
	began(a: Subagent): void;
	/** Membuka percakapannya dengan tool menurut profilnya, dan mengembalikan pesan pertamanya. */
	open(a: Subagent): Promise<{ session: AgentSession; text: string }>;
	closed(a: Subagent): void;
	limits(a: Subagent): AgentLimits;
	changed(v: AgentView): void;
}

/** Yang bekerja pada saat yang sama; sisanya mengantre. */
export const MAX_AGENTS = 10;
export const MAX_AGENT_CALLS = 1_000;
/** Yang bekerja atau mengantre di latar pada saat yang sama. */
export const MAX_BACKGROUND = MAX_AGENTS;
/** Langkah ditambah kalimat di antaranya. */
const MAX_STEPS = MAX_AGENT_CALLS + 200;
const MAX_ARG = 300;
const MAX_SAID = 600;
const MAX_OUTPUT = 2_000;

const cut = (x: string, max: number) => (x.length > max ? `${x.slice(0, max)}…` : x);
/** Argumen yang disebut di judul langkah. Isi berkas yang ditulis tidak ikut: ukurannya bisa berapa saja. */
function shortArgs(args: any): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const k of ["path", "offset", "limit", "pattern", "command", "query", "url"]) if (typeof args?.[k] === "string") out[k] = cut(plainText(args[k]), MAX_ARG);
	else if (typeof args?.[k] === "number") out[k] = args[k];
	return out;
}
/** Hanya angka dan keadaan yang tampil di kanan langkahnya. */
function shortDetails(name: string, args: any, d: any): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const k of ["matches", "files", "code", "ended", "ms", "chars", "moved", "blocked"]) if (["number", "string", "boolean"].includes(typeof d?.[k])) out[k] = d[k];
	if (Array.isArray(d?.sources)) out.sources = { length: d.sources.length };
	if (name === "write") out.plus = String(args?.content ?? "").replace(/\n$/, "").split("\n").length;
	if (typeof d?.diff === "string") for (const [k, sign] of [["plus", "+"], ["minus", "-"]] as const) out[k] = d.diff.split("\n").filter((l: string) => l.startsWith(sign)).length;
	return out;
}
/** Langkah tool dari argumen dan hasilnya. Dipakai selagi berjalan, dan saat menyusun ulang dari percakapan yang tersimpan. */
export interface OpenStep {
	step: Extract<AgentStep, { kind: "tool" }>;
	args: any;
}
export const stepStart = (name: unknown, args: any, at: number): OpenStep => ({ step: { kind: "tool", name: String(name), args: shortArgs(args), state: "running", at }, args });
export function stepEnd({ step, args }: OpenStep, r: { content?: any[]; details?: any; isError?: boolean }, at: number, outputs: Map<AgentStep, string>): void {
	const said = plainText((r.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")).trim();
	const denied = r.isError === true && REFUSED.test(said);
	Object.assign(step, { state: denied ? "denied" : r.isError ? "failed" : "done", ms: at - step.at, details: shortDetails(step.name, args, r.details), ...(r.isError && said && { why: cut(said.split("\n").slice(-3).join("\n"), MAX_ARG) }) });
	if (said && !r.isError) outputs.set(step, cut(said, MAX_OUTPUT));
}
/** Yang ditulisnya di antara dua langkah. */
export const stepText = (m: { content: any[] }): string => cut(plainText(m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")).trim(), MAX_SAID);
const REFUSED = /^(?:Denied by|Refused|The user (?:denied|did not allow|stopped)|Tools are closed)/;

const CLOSE = {
	time: "Time is almost up.",
	credits: "The credit limit for this task is almost reached.",
	calls: "The size limit for this task is reached.",
	user: "The user asked you to stop here.",
	budget: "The credit limit of the chat is almost reached.",
} as const;

export class Subagents {
	private readonly h: SubagentHost;
	readonly all = new Map<string, Subagent>();
	private free = MAX_AGENTS;
	private readonly queue: (() => void)[] = [];

	constructor(h: SubagentHost) {
		this.h = h;
	}

	get active(): Subagent[] {
		return [...this.all.values()].filter((a) => isLive(a.view));
	}

	/** Yang bekerja tanpa ditunggu agent utama. */
	get background(): Subagent[] {
		return this.active.filter((a) => a.view.back);
	}

	/** Yang sedang bekerja dengan nomor ini. */
	at(no: number): Subagent | undefined {
		return this.active.find((a) => a.view.no === no);
	}

	view(a: Subagent): AgentView {
		if (a.started && ["running", "closing"].includes(a.view.state)) a.view.ms = Date.now() - a.started;
		return { ...a.view };
	}

	/** Mencatat langkah dari peristiwa percakapannya. */
	private record(a: Subagent, e: any, open: Map<string, OpenStep>): void {
		const at = Date.now() - a.started;
		const { steps } = a.view;
		if (e.type === "tool_execution_start" && steps.length < MAX_STEPS) {
			const s = stepStart(e.toolName, e.args, at);
			steps.push(s.step);
			open.set(e.toolCallId, s);
		} else if (e.type === "tool_execution_end") {
			const hit = open.get(e.toolCallId);
			if (!hit) return;
			open.delete(e.toolCallId);
			stepEnd(hit, { ...e.result, isError: e.isError }, at, a.outputs);
			this.h.changed(this.view(a));
		} else if (e.type === "message_start" && e.message.role === "user" && a.said.length) {
			const text = typeof e.message.content === "string" ? e.message.content : e.message.content.map((c: any) => c.text ?? "").join("\n");
			const i = a.said.findIndex((x) => x.text === text);
			if (i < 0) return;
			a.said.splice(i, 1)[0]!.read = true;
			this.h.changed(this.view(a));
		} else if (e.type === "message_end" && e.message.role === "assistant" && (e.message.content.some((c: any) => c.type === "toolCall") || a.said.length)) {
			// Teks penutup adalah laporannya, yang ditampilkan utuh di tempatnya sendiri.
			const text = stepText(e.message);
			if (text && steps.length < MAX_STEPS) steps.push({ kind: "text", text, at });
		}
	}

	private set(a: Subagent, change: Partial<AgentView>): void {
		Object.assign(a.view, change);
		this.h.changed(this.view(a));
	}

	/** Dipanggil setiap kali biayanya bertambah atau dikoreksi. */
	spent(id: string, credits: number, estimated: boolean): void {
		const a = this.all.get(id);
		if (a) this.set(a, { credits: Math.max(0, a.view.credits + credits), estimated });
	}

	/** Benar bila mendapat tempat; salah bila dihentikan saat menunggu. */
	private async slot(signal: AbortSignal): Promise<boolean> {
		if (signal.aborted) return false;
		if (this.free > 0) {
			this.free--;
			return true;
		}
		return new Promise<boolean>((go) => {
			const enter = () => {
				signal.removeEventListener("abort", leave);
				go(true);
			};
			const leave = () => {
				const at = this.queue.indexOf(enter);
				if (at >= 0) this.queue.splice(at, 1);
				go(false);
			};
			this.queue.push(enter);
			signal.addEventListener("abort", leave, { once: true });
		});
	}

	private release(): void {
		const next = this.queue.shift();
		if (next) next();
		else this.free++;
	}

	/** Meminta laporan sekarang. Tool berikutnya ditolak oleh penjaga; permintaan yang sedang berjalan dibiarkan selesai. */
	wrapUp(a: Subagent, why: keyof typeof CLOSE): void {
		if (a.view.state === "waiting") return a.abort.abort();
		if (a.view.state !== "running") return;
		this.set(a, { state: "closing", why });
		if (a.session?.isStreaming) void a.session.sendCustomMessage({ customType: "griphub.agent", content: `${CLOSE[why]} Do not call any more tools. Write your report now from what you already know, and say what is still unchecked.`, display: false, details: undefined }, { deliverAs: "steer" }).catch(() => {});
	}

	/**
	 * Pesan untuk subagent yang sedang bekerja; dibaca sebelum langkah berikutnya. Salah bila ia sudah menulis laporan, atau
	 * sudah selesai: pesannya harus menjadi tugas susulan.
	 */
	say(a: Subagent, text: string, by: "user" | "main"): boolean {
		if (!this.all.has(a.view.id) || (a.view.state !== "waiting" && a.view.state !== "running") || a.abort.signal.aborted) return false;
		const step = { kind: "text" as const, text, at: a.started ? Date.now() - a.started : 0, by, read: false };
		a.view.steps.push(step);
		a.said.push(step);
		if (a.session?.isStreaming) void a.session.prompt(text, { streamingBehavior: "steer", expandPromptTemplates: false }).catch(() => {});
		this.h.changed(this.view(a));
		return true;
	}

	/** Griphub sedang ditutup: yang dihentikan mulai sekarang dicatat terputus, bukan dihentikan. */
	leaving = false;

	/** Menghentikan semuanya karena chatnya ditutup, dan menunggu catatannya tertulis. */
	async leave(): Promise<void> {
		this.leaving = true;
		for (const a of this.active) a.abort.abort();
		await Promise.allSettled([...this.runs]);
		this.leaving = false;
	}

	private readonly runs = new Set<Promise<unknown>>();

	/** Berhenti seketika; yang sudah ditulis tetap menjadi laporannya. */
	kill(a: Subagent): void {
		a.view.why ??= "user";
		a.abort.abort();
	}

	/** Alasan menolak panggilan tool, atau null bila boleh. */
	refuse(a: Subagent, tool: string, input: unknown): string | null {
		if (a.view.state === "closing") return "Tools are closed now. Write your report with what you already know.";
		const check = a.guard.before(tool, input);
		if (check === "ok") return null;
		if (check === "loop") return "This exact call keeps giving the same result. Use what you have or try something different.";
		this.wrapUp(a, "calls");
		return "The size limit for this task is reached. Write your report now.";
	}

	/** Sebelum satu permintaan ke model: `close` berarti sesudah ini hanya tersisa ruang untuk laporan, `stop` berarti habis. */
	room(id: string, next: number, full: boolean): "ok" | "stop" {
		const a = this.all.get(id);
		if (!a) return "ok";
		const limit = this.h.limits(a).credits;
		if (full) this.wrapUp(a, "calls");
		if (limit <= 0) return "ok";
		const used = a.view.credits;
		if (used + next > limit) {
			a.view.why = "credits";
			return "stop";
		}
		if (used + next * 3 > limit) this.wrapUp(a, "credits");
		return "ok";
	}

	run(id: string, o: AgentOrder, signal: AbortSignal | undefined): Promise<{ text: string; view: AgentView }> {
		const done = this.work(id, o, signal);
		this.runs.add(done);
		return done.finally(() => this.runs.delete(done));
	}

	private async work(id: string, o: AgentOrder, signal: AbortSignal | undefined): Promise<{ text: string; view: AgentView }> {
		const a: Subagent = {
			view: { id, title: o.title, profile: o.profile, state: "waiting", model: "", ms: 0, credits: 0, estimated: false, calls: 0, now: null, steps: [], no: o.no, round: o.round, ...(o.back && { back: true as const }), ...(o.by && { by: o.by }), ...(o.kind && { kind: { id: o.kind.id, from: o.kind.from }, as: o.kind.name }) },
			task: plainText(o.task), report: "", outputs: new Map(), file: o.file, leaf: null,
			session: null, guard: new RunGuard(MAX_AGENT_CALLS), files: new Set(), started: 0, abort: new AbortController(), order: o, said: [],
		};
		this.all.set(id, a);
		const outer = () => a.abort.abort();
		signal?.addEventListener("abort", outer, { once: true });
		if (signal?.aborted) outer();
		this.h.began(a);
		this.set(a, {});
		const timers: NodeJS.Timeout[] = [];
		let error = "";
		let before = 0;
		const mine = await this.slot(a.abort.signal);
		try {
			if (mine) {
				a.started = Date.now();
				const { session, text } = await this.h.open(a);
				a.session = session;
				before = session.messages.length;
				const { minutes } = this.h.limits(a);
				if (minutes > 0) timers.push(setTimeout(() => this.wrapUp(a, "time"), minutes * 54_000), setTimeout(() => ((a.view.why = "time"), a.abort.abort()), minutes * 60_000));
				a.abort.signal.addEventListener("abort", () => void session.abort(), { once: true });
				const open = new Map<string, OpenStep>();
				session.subscribe((e: any) => {
					this.record(a, e, open);
					if (e.type === "tool_execution_start") this.set(a, { now: { tool: e.toolName, args: e.args }, calls: a.view.calls + 1 });
					// Laporannya sudah jadi sebelum permintaan menutup sempat dibaca: tidak perlu satu permintaan lagi.
					if (e.type === "message_end" && a.view.state === "closing" && e.message.role === "assistant" && e.message.stopReason === "stop" && session.clearQueue().steering.length) {
						delete a.view.why;
						this.set(a, { state: "running" });
					}
				});
				this.set(a, { state: "running" });
				// Yang dikirim selama menunggu tempat ikut dibaca sejak awal.
				const early = a.said.splice(0);
				for (const x of early) x.read = true;
				if (!a.abort.signal.aborted) await session.prompt([text, ...early.map((x) => x.text)].join("\n\n"), { expandPromptTemplates: false });
				// Pesan yang tiba tepat saat laporannya selesai ditulis.
				while (a.said.length && !a.abort.signal.aborted && a.view.state === "running" && !failed(session)) {
					session.clearQueue();
					const late = [...a.said];
					await session.prompt(late[0]!.text, { expandPromptTemplates: false });
					if (a.said[0] === late[0]) break;
				}
			}
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			for (const t of timers) clearTimeout(t);
			signal?.removeEventListener("abort", outer);
			if (mine) this.release();
		}
		const v = a.view;
		if (a.started) v.ms = Date.now() - a.started;
		const said = a.session ? reportOf(a.session, before) : { text: "", error: "", complete: false };
		error ||= said.error;
		const early = v.why !== undefined;
		const state: AgentState = a.abort.signal.aborted ? (this.leaving && !early ? "cut" : "stopped") : error && !said.text ? "failed" : early || error ? "partial" : said.complete ? "done" : "partial";
		for (const x of v.steps) if (x.kind === "tool" && x.state === "running") x.state = "stopped";
		a.report = plainText(said.text).trim() || (state === "failed" ? error : "");
		this.set(a, { state, now: null });
		this.h.closed(a);
		a.session = null;
		const note = state === "done" ? "" : state === "failed" ? `The subagent failed: ${error}` : state === "cut" ? `[GripHub Code was closed before this subagent finished. Its conversation is saved: call subagent with id ${o.no} to let it go on.]` : `[This report is partial: ${v.why ? CLOSE[v.why] : error || "the subagent stopped early"}]`;
		const body = plainText(said.text).trim();
		const files = a.files.size ? `Files changed by this subagent:\n${[...a.files].slice(0, 50).map((f) => `- ${f}`).join("\n")}` : "";
		return { text: [note, body || (state === "failed" ? "" : "(no report)"), files].filter(Boolean).join("\n\n"), view: this.view(a) };
	}
}

const failed = (session: AgentSession): boolean => ["error", "aborted"].includes((session.messages.findLast((m: any) => m.role === "assistant") as any)?.stopReason);

/** Jawaban terakhir di putaran ini yang berisi teks; teks sebelum panggilan tool hanya dipakai bila tidak ada yang lebih baik. */
function reportOf(session: AgentSession, from: number): { text: string; error: string; complete: boolean } {
	const messages: any[] = session.messages.slice(from).filter((m: any) => m.role === "assistant");
	const text = (m: any) => m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
	const end = messages.at(-1);
	const best = messages.findLast((m) => text(m));
	return { text: best ? text(best) : "", error: end?.stopReason === "error" ? String(end.errorMessage ?? "error") : "", complete: end === best && end?.stopReason === "stop" };
}
