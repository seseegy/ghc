/**
 * Subagent: tugas kecil di percakapan sendiri. Yang kembali ke chat utama hanya laporannya, jadi konteks utama tetap kecil.
 *
 * Batasnya tiga: jumlah yang bersamaan, waktu, dan kredit. Mendekati batas, subagent tidak langsung diputus: tool-nya
 * ditutup dan ia diminta menulis laporan dari yang sudah ditemukan.
 */

import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { headTail, plainText, RunGuard } from "@griphub-code/core";

export type AgentProfile = "read" | "full";
export type AgentState = "waiting" | "running" | "closing" | "done" | "partial" | "stopped" | "failed";

/** Untuk layar; tidak pernah berisi percakapannya. */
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
	/** Kenapa ditutup sebelum selesai. */
	why?: "time" | "credits" | "calls" | "user" | "budget";
}

export interface AgentLimits {
	minutes: number;
	credits: number;
}

export interface Subagent {
	view: AgentView;
	session: AgentSession | null;
	guard: RunGuard;
	/** Berkas yang diubah. */
	files: Set<string>;
	started: number;
	abort: AbortController;
}

export interface SubagentHost {
	/** Membuat percakapan baru di memori dengan tool menurut profilnya. */
	open(a: Subagent): Promise<AgentSession>;
	closed(a: Subagent): void;
	limits(): AgentLimits;
	changed(v: AgentView): void;
}

export const MAX_AGENTS = 3;
export const MAX_AGENT_CALLS = 60;
const MAX_REPORT = 8_000;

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
		return [...this.all.values()].filter((a) => ["waiting", "running", "closing"].includes(a.view.state));
	}

	view(a: Subagent): AgentView {
		if (a.started && ["running", "closing"].includes(a.view.state)) a.view.ms = Date.now() - a.started;
		return { ...a.view };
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
		const limit = this.h.limits().credits;
		if (a && full) this.wrapUp(a, "calls");
		if (!a || limit <= 0) return "ok";
		const used = a.view.credits;
		if (used + next > limit) {
			a.view.why = "credits";
			return "stop";
		}
		if (used + next * 3 > limit) this.wrapUp(a, "credits");
		return "ok";
	}

	async run(id: string, o: { title: string; profile: AgentProfile; task: string }, signal: AbortSignal | undefined): Promise<{ text: string; view: AgentView }> {
		const a: Subagent = {
			view: { id, title: o.title, profile: o.profile, state: "waiting", model: "", ms: 0, credits: 0, estimated: false, calls: 0, now: null },
			session: null, guard: new RunGuard(MAX_AGENT_CALLS), files: new Set(), started: 0, abort: new AbortController(),
		};
		this.all.set(id, a);
		const outer = () => a.abort.abort();
		signal?.addEventListener("abort", outer, { once: true });
		if (signal?.aborted) outer();
		this.set(a, {});
		const timers: NodeJS.Timeout[] = [];
		let error = "";
		const mine = await this.slot(a.abort.signal);
		try {
			if (mine) {
				a.started = Date.now();
				const session = await this.h.open(a);
				a.session = session;
				const { minutes } = this.h.limits();
				if (minutes > 0) timers.push(setTimeout(() => this.wrapUp(a, "time"), minutes * 54_000), setTimeout(() => ((a.view.why = "time"), a.abort.abort()), minutes * 60_000));
				a.abort.signal.addEventListener("abort", () => void session.abort(), { once: true });
				session.subscribe((e: any) => {
					if (e.type === "tool_execution_start") this.set(a, { now: { tool: e.toolName, args: e.args }, calls: a.view.calls + 1 });
					// Laporannya sudah jadi sebelum permintaan menutup sempat dibaca: tidak perlu satu permintaan lagi.
					if (e.type === "message_end" && a.view.state === "closing" && e.message.role === "assistant" && e.message.stopReason === "stop" && session.clearQueue().steering.length) {
						delete a.view.why;
						this.set(a, { state: "running" });
					}
				});
				this.set(a, { state: "running" });
				if (!a.abort.signal.aborted) await session.prompt(o.task, { expandPromptTemplates: false });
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
		const said = a.session ? reportOf(a.session) : { text: "", error: "", complete: false };
		error ||= said.error;
		const cut = v.why !== undefined;
		const state: AgentState = a.abort.signal.aborted ? "stopped" : error && !said.text ? "failed" : cut || error ? "partial" : said.complete ? "done" : "partial";
		this.set(a, { state, now: null });
		this.h.closed(a);
		a.session = null;
		const note = state === "done" ? "" : state === "failed" ? `The subagent failed: ${error}` : `[This report is partial: ${v.why ? CLOSE[v.why] : error || "the subagent stopped early"}]`;
		const body = headTail(plainText(said.text).trim(), (lines) => `[... ${lines} lines left out ...]`, 400, MAX_REPORT).text;
		const files = a.files.size ? `Files changed by this subagent:\n${[...a.files].slice(0, 50).map((f) => `- ${f}`).join("\n")}` : "";
		return { text: [note, body || (state === "failed" ? "" : "(no report)"), files].filter(Boolean).join("\n\n"), view: this.view(a) };
	}
}

/** Jawaban terakhir yang berisi teks; teks sebelum panggilan tool hanya dipakai bila tidak ada yang lebih baik. */
function reportOf(session: AgentSession): { text: string; error: string; complete: boolean } {
	const messages: any[] = session.messages.filter((m: any) => m.role === "assistant");
	const text = (m: any) => m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
	const end = messages.at(-1);
	const best = messages.findLast((m) => text(m));
	return { text: best ? text(best) : "", error: end?.stopReason === "error" ? String(end.errorMessage ?? "error") : "", complete: end === best && end?.stopReason === "stop" };
}
