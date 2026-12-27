/**
 * Kejadian mesin menjadi pesan yang mengalir ke HP, dan keadaan hidup satu chat untuk `snapshot`. Tulisan ditahan paling
 * lama 50 milidetik supaya tidak menjadi satu pesan per kata, dan selalu dikirim sebelum pesan lain sesudahnya.
 */

import { AUTO_MODEL, plainText } from "@griphub-code/core";
import { type AgentLine, type ChatSettings, type FromServer, type JobLine, type Live, type Phase, type Queued, TIMES } from "@griphub-code/link/hp";
import type { EngineEvent, QueuedMessage } from "../../cli/src/agent/engine.ts";
import type { Job } from "../../cli/src/agent/jobs.ts";
import type { AgentView } from "../../cli/src/agent/subagents.ts";
import type { Step } from "../../cli/src/agent/tools.ts";
import { plain } from "../../cli/src/format.ts";
import { testLine } from "../../cli/src/messages.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import { safeStreamPrefix, stripNextBlock } from "../../cli/src/agent/suggestions.ts";
import { cleanPass } from "../../cli/src/agent/verify.ts";
import { drafted, drafting } from "../../cli/src/titles.ts";
import { drawBranch, type Drawn, Gambar, routeText, tail, textOf } from "./tampil.ts";
import { TEKS } from "./teks.ts";

const LANGS: Lang[] = ["id", "en"];
const HIDDEN = new Set(["todo", "present_plan"]);
/** Keluaran perintah yang mengalir; mesin mengirim 2.000 huruf terakhir. */
const OUT = 4_000;

/** Pesan tanpa id chatnya: yang mengirim menambahkannya. */
export type Isi<T extends FromServer["t"] = FromServer["t"]> = T extends any ? Omit<Extract<FromServer, { t: T }>, "chat"> : never;

export interface Sumber {
	queue: () => QueuedMessage[];
	jobs: () => Job[];
	settings: () => ChatSettings;
}

interface Buka {
	name: string;
	args: any;
	at: number;
	out: string;
	/** Panggilannya masih ditulis model, belum dijalankan. Isinya judul terakhir yang dikirim. */
	draft?: string;
}

export class Siaran {
	private readonly draw: Record<Lang, Gambar>;
	private readonly from: Sumber;
	private readonly send: (lang: Lang | null, m: Isi) => void;
	private readonly project: string;
	phase: Phase = "idle";
	private since: number | null = null;
	private credits = 0;
	private steps: Step[] = [];
	private model: string | null = null;
	private route: Parameters<typeof routeText>[0] | null = null;
	private retry: { until: number; attempt: number; of: number; kind: keyof (typeof TEXT)["id"]["why"] } | null = null;
	private place: number | null = null;
	cut: Live["cut"] | null = null;
	private readonly open = new Map<string, Buka>();
	private readonly agents = new Map<string, AgentView>();
	/** Judul langkah yang bukan panggilan tool. */
	private readonly titles = new Map<string, string>();
	private text = "";
	private rawText = "";
	private sentText = "";
	private nextActive = false;
	private thought = "";
	private testing: { command: string; tail: string } | null = null;
	/** Entri yang terlihat di cabang aktif, berurutan. */
	private visible: string[] = [];
	private lastState = "";
	private lastSet = "";
	private readonly lastJobs = new Map<number, string>();

	// Yang ditahan sebentar.
	private addText = "";
	private setText: string | null = null;
	private addThought = "";
	private readonly dirty = new Map<string, () => void>();
	private timer: NodeJS.Timeout | null = null;

	constructor(o: { project: string; from: Sumber; send: (lang: Lang | null, m: Isi) => void }) {
		this.project = o.project;
		this.from = o.from;
		this.send = o.send;
		this.draw = { id: new Gambar("id", o.project), en: new Gambar("en", o.project) };
	}

	/**
	 * Cabang aktif dibaca ulang: setelah dibuka, diurungkan, atau pindah cabang. Dengan [tell], yang sudah menonton diberi
	 * tahu entri mana yang tidak berlaku lagi, lalu gantinya.
	 */
	rebase(branch: any[], tell = false): void {
		this.flush();
		const before = this.visible;
		for (const lang of LANGS) this.draw[lang] = new Gambar(lang, this.project);
		const [id, en] = LANGS.map((l) => drawBranch(branch, this.draw[l])) as [Drawn[], Drawn[]];
		this.visible = id.map((x) => x.e);
		if (!tell) return;
		let same = 0;
		while (same < before.length && before[same] === this.visible[same]) same++;
		if (same < before.length) this.send(null, { t: "reset", tip: same ? before[same - 1]! : null });
		for (let i = same; i < id.length; i++) {
			this.send("id", { t: "entry", ...id[i]! });
			this.send("en", { t: "entry", ...en[i]! });
		}
	}

	get tip(): string | null {
		return this.visible.at(-1) ?? null;
	}

	/** Mengirim yang ditahan. */
	flush(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (this.addThought) this.send(null, { t: "delta", k: "thought", add: this.addThought });
		if (this.setText !== null) this.send(null, { t: "delta", k: "text", set: this.setText });
		else if (this.addText) this.send(null, { t: "delta", k: "text", add: this.addText });
		this.addText = this.addThought = "";
		this.setText = null;
		const all = [...this.dirty.values()];
		this.dirty.clear();
		for (const f of all) f();
	}

	private soon(key?: string, f?: () => void): void {
		if (key && f) this.dirty.set(key, f);
		this.timer ??= setTimeout(() => this.flush(), TIMES.delta);
	}

	private out(m: Isi): void {
		this.flush();
		this.send(null, m);
	}

	private each(make: (g: Gambar) => Isi): void {
		this.flush();
		for (const lang of LANGS) this.send(lang, make(this.draw[lang]));
	}

	notice(code: string, text: (lang: Lang) => string): void {
		this.each((g) => ({ t: "notice", code, text: text(g.lang) }));
	}

	suggestions(items: { text: string; from: "rule" | "model" }[]): void {
		this.flush();
		const clean = items.slice(0, 3).map((x) => ({ text: x.text.slice(0, 200), from: x.from }));
		this.send(null, { t: "suggestions", items: clean });
	}

	// --- keadaan --------------------------------------------------------------------------------------------------------

	private stateOf(lang: Lang): Omit<Isi<"state">, "t"> {
		const done = this.steps.filter((s) => s.state === "done").length;
		return {
			phase: this.phase,
			...(this.steps.length && { step: [Math.min(this.steps.length, done + (this.steps.some((s) => s.state === "active") ? 1 : 0)), this.steps.length] as [number, number], steps: this.steps }),
			...(this.since !== null && { since: this.since }),
			...(this.credits > 0 && { credits: this.credits }),
			...(this.model && { model: this.model }),
			...(this.model && this.route && { why: routeText(this.route, lang) }),
			...(this.retry && { retry: { until: this.retry.until, attempt: this.retry.attempt, of: this.retry.of, why: TEXT[lang].why[this.retry.kind] } }),
			...(this.place !== null && { place: this.place }),
			...(this.cut && { cut: this.cut }),
		};
	}

	/** Mengirim keadaan bila berubah. */
	state(): void {
		const now = JSON.stringify(this.stateOf("id"));
		if (now === this.lastState) return;
		this.lastState = now;
		this.each((g) => ({ t: "state", ...this.stateOf(g.lang) }));
	}

	settings(): void {
		const set = this.from.settings();
		const now = JSON.stringify(set);
		if (now === this.lastSet) return;
		this.lastSet = now;
		this.out({ t: "set", set });
	}

	setPhase(phase: Phase): void {
		this.phase = phase;
		if (phase !== "retrying") this.retry = null;
		if (phase !== "queued") this.place = null;
		if (phase !== "cut") this.cut = null;
		if (phase === "idle" || phase === "cut") {
			this.since = null;
			this.open.clear();
			this.testing = null;
		} else this.since ??= Date.now();
		this.state();
	}

	/** Awal satu giliran. */
	begin(): void {
		this.credits = 0;
		this.since = Date.now();
		this.text = this.thought = "";
		this.setPhase("starting");
	}

	queued(place: number): void {
		this.setPhase("queued");
		this.place = place;
		this.state();
	}

	interrupted(cut: NonNullable<Live["cut"]>): void {
		this.setPhase("cut");
		this.cut = cut;
		this.state();
	}

	queue(): Queued[] {
		return this.from.queue().flatMap((m) =>
			(m.from ?? []).slice(0, 1).map((f) => ({ ref: f.ref, text: m.text, how: m.how, ...(f.device && { device: f.device }), ...(m.images && { images: m.images }) })),
		);
	}

	sendQueue(): void {
		this.out({ t: "queue", items: this.queue() });
	}

	private agentLine(v: AgentView, g: Gambar): AgentLine {
		const last = v.steps.at(-1);
		const line = v.now ? g.title(v.now.tool, v.now.args) : last?.kind === "tool" ? g.title(last.name, last.args, last.details) : last?.kind === "text" ? tail(last.text, 300).text : "";
		return { id: v.id, title: visible(v.title), profile: v.profile, state: v.state, ...(v.model && { model: v.model }), ms: Math.max(0, Math.round(v.ms)), credits: Math.max(0, v.credits), calls: v.calls, ...(line && { last: line.slice(0, 2_000) }) };
	}

	private jobLine(j: Job): JobLine {
		const out = tail(plainText(j.output).trimEnd(), 2_000).text;
		return { id: j.id, title: visible(j.title).slice(0, 500), state: j.state, code: j.code, started: j.started, ...(j.ended !== null && { ended: j.ended }), ...(out && { tail: out }) };
	}

	/** Perintah pengguna sendiri: tampil sebagai langkah selagi berjalan, lalu digantikan entrinya. */
	shell(call: string, command: string): { set: (tail: string) => void; end: (ok: boolean, side: string, ms: number) => void } {
		const c: Buka = { name: "shell", args: {}, at: Date.now(), out: "" };
		const title = `$ ${visible(command)}`.slice(0, 2_000);
		this.open.set(call, c);
		this.titles.set(call, title);
		this.setPhase("tools");
		this.out({ t: "step", call, do: "start", title, tool: "shell", at: c.at });
		return {
			set: (text) => {
				c.out = tail(plainText(text), OUT).text;
				this.soon(`out:${call}`, () => this.open.has(call) && this.send(null, { t: "delta", k: "output", call, set: c.out }));
			},
			end: (ok, side, ms) => {
				this.open.delete(call);
				this.titles.delete(call);
				this.out({ t: "step", call, do: "end", ok, ...(side && { side }), ms: Math.max(0, Math.round(ms)) });
			},
		};
	}

	/** Satu baris tentang yang sedang dikerjakan, untuk daftar chat. */
	now(lang: Lang): string {
		const step = this.steps.find((s) => s.state === "active");
		if (step) return visible(step.text);
		const [call, c] = [...this.open].at(-1) ?? [];
		return c ? (this.titles.get(call!) ?? this.draw[lang].title(c.name, c.args)) : "";
	}

	/** Keluaran sejauh ini dari satu tool yang masih jalan. */
	running(call: string): string | null {
		return this.open.get(call)?.out ?? null;
	}

	/** Seluruh keadaan hidup, untuk HP yang baru membuka chat ini. */
	live(lang: Lang): Omit<Isi<"snapshot">["live"], "question"> {
		const g = this.draw[lang];
		const live = [...this.agents.values()].filter((v) => ["waiting", "running", "closing"].includes(v.state));
		return {
			...this.stateOf(lang),
			open: [...this.open].map(([call, c]) => ({ call, title: this.titles.get(call) ?? g.title(c.name, c.args), tool: c.name, at: c.at, ...(c.out && { out: c.out }) })),
			text: this.text,
			...(this.thought && { thought: this.thought }),
			queue: this.queue(),
			jobs: this.from.jobs().map((j) => this.jobLine(j)),
			agents: live.map((v) => this.agentLine(v, g)),
			...(this.testing && { tests: { command: this.testing.command, ...(this.testing.tail && { tail: this.testing.tail }) } }),
		};
	}

	// --- kejadian -------------------------------------------------------------------------------------------------------

	/** [branch] hanya dipanggil saat cabang aktifnya berganti. */
	event(e: EngineEvent, branch: () => any[]): void {
		switch (e.type) {
			case "session":
				return this.session(e.event);
			case "entry":
				return this.entry(e.entry, e.from?.[0]);
			case "read":
				return this.out({ t: "prompt.ack", ref: e.from.ref, stage: "read", e: e.entry });
			case "gateway": {
				const g = e.event;
				if (g.type === "retry") {
					this.phase = "retrying";
					this.retry = { until: Math.round(g.until), attempt: g.attempt, of: g.of, kind: g.error.kind };
					return this.state();
				}
				if (g.type === "switch") this.notice("switched", (l) => TEKS[l].notice.switched(g.from, g.to, TEXT[l].why[g.error.kind]));
				return this.setPhase("waiting");
			}
			case "route":
				this.model = e.model;
				this.route = { level: e.level, reasons: e.reasons };
				return this.soon("state", () => this.state());
			case "steps":
				this.steps = e.steps;
				return this.state();
			case "mode":
				return this.settings();
			case "spent":
				this.credits = Math.max(0, this.credits + e.credits);
				return this.soon("state", () => this.state());
			case "tests":
				return this.tests(e);
			case "turn":
				if (e.summary.unsent) this.text = this.thought = "";
				this.credits = e.summary.credits;
				if (!e.summary.error && !e.summary.aborted) this.steps = [];
				this.setPhase("idle");
				return this.settings();
			case "settled":
				if (this.phase !== "idle") return;
				this.credits = e.summary.credits;
				return this.state();
			case "jobs":
				return this.jobs();
			case "queue":
				return this.soon("queue", () => this.send(null, { t: "queue", items: this.queue() }));
			case "agent":
				this.agents.set(e.agent.id, e.agent);
				return this.soon(`agent:${e.agent.id}`, () => {
					for (const lang of LANGS) this.send(lang, { t: "agent", agent: this.agentLine(this.agents.get(e.agent.id)!, this.draw[lang]) });
				});
			case "notice":
				if (e.code === "overcounted") return this.notice(e.code, (l) => `${TEKS[l].notice.overcounted(e.model)} (${plain(e.billed, l)} / ${plain(e.sent, l)})`);
				return this.notice(e.code, (l) => TEKS[l].notice[e.code]);
			case "opened":
				this.rebase(branch(), true);
				return this.settings();
			case "cost":
			case "thought":
			case "mcp":
			case "decision":
				return;
			case "returned":
				// Pesannya sudah dikeluarkan dari cabang aktif.
				return this.rebase(branch(), true);
		}
	}

	private entry(e: any, from?: { ref: string; device?: string }): void {
		this.flush();
		const at = Date.parse(e.timestamp) || Date.now();
		const up = this.tip;
		const [id, en] = LANGS.map((l) => this.draw[l].draw(e, from));
		if (id!.length) {
			this.visible.push(e.id);
			this.send("id", { t: "entry", e: e.id, up, at, v: id! });
			this.send("en", { t: "entry", e: e.id, up, at, v: en! });
		}
		if (e.type === "message" && e.message.role === "assistant") {
			// Tulisan yang tadi mengalir kini ada di entrinya. Kalau entrinya kosong, tidak ada yang menggantikannya.
			if (!id!.length && (this.text || this.thought)) this.send(null, { t: "delta", k: "text", set: "" });
			this.text = this.rawText = this.sentText = this.thought = "";
			this.nextActive = false;
			this.setText = null;
		}
		if (e.type === "model_change" || e.type === "thinking_level_change") this.settings();
	}

	private session(ev: Extract<EngineEvent, { type: "session" }>["event"]): void {
		switch (ev.type) {
			case "agent_start":
				return this.setPhase("waiting");
			case "message_start":
				if ((ev.message as any).role === "assistant") {
					this.text = this.rawText = this.sentText = this.thought = "";
					this.nextActive = false;
					this.setText = null;
				}
				return;
			case "message_update": {
				const a = ev.assistantMessageEvent;
				if (a.type === "text_start" && this.rawText) this.add("text", "\n\n");
				else if (a.type === "text_delta") this.add("text", plainText(a.delta));
				else if (a.type === "thinking_start" && this.thought) this.add("thought", "\n\n");
				else if (a.type === "thinking_delta") this.add("thought", plainText(a.delta));
				const phase: Phase | null = a.type.startsWith("text") ? "writing" : a.type.startsWith("thinking") ? "thinking" : a.type.startsWith("toolcall") ? "tools" : null;
				if (phase && phase !== this.phase) this.setPhase(phase);
				if (a.type === "toolcall_start" || a.type === "toolcall_delta" || a.type === "toolcall_end") this.draftOf((a.partial as any)?.content?.[a.contentIndex]);
				return;
			}
			case "message_end": {
				// Yang ditulis setengah lalu terputus tidak akan pernah dijalankan.
				const m = ev.message as any;
				if (m.role !== "assistant") return;
				if (this.rawText) {
					const finalClean = stripNextBlock(this.rawText);
					if (finalClean !== this.sentText) {
						this.syncText(finalClean);
					}
				}
				const left = m.stopReason === "error" || m.stopReason === "aborted" ? new Set() : new Set((m.content ?? []).map((c: any) => c.id));
				for (const [call, c] of this.open) {
					if (c.draft === undefined || left.has(call)) continue;
					this.open.delete(call);
					this.dirty.delete(`draft:${call}`);
					if (c.draft) this.out({ t: "step", call, do: "end", ok: false, ms: 0 });
				}
				return;
			}
			case "tool_execution_start": {
				this.phase = "tools";
				if (!HIDDEN.has(ev.toolName)) {
					const c: Buka = { name: ev.toolName, args: ev.args ?? {}, at: Date.now(), out: "" };
					this.open.set(ev.toolCallId, c);
					this.each((g) => ({ t: "step", call: ev.toolCallId, do: "start", title: g.title(c.name, c.args), tool: c.name, at: c.at }));
				}
				return this.state();
			}
			case "tool_execution_update": {
				const c = this.open.get(ev.toolCallId);
				const out = tail(textOf((ev as any).partialResult?.content), OUT).text;
				if (!c || out === c.out) return;
				c.out = out;
				return this.soon(`out:${ev.toolCallId}`, () => this.open.has(ev.toolCallId) && this.send(null, { t: "delta", k: "output", call: ev.toolCallId, set: c.out }));
			}
			case "tool_execution_end": {
				const c = this.open.get(ev.toolCallId);
				if (!c) return;
				this.open.delete(ev.toolCallId);
				const ok = !ev.isError;
				this.each((g) => {
					const side = g.side(c.name, c.args, ev.result?.details, ok);
					return { t: "step", call: ev.toolCallId, do: "end", ok, ...(side && { side }), ms: Math.max(0, Date.now() - c.at) };
				});
				if (!this.open.size) this.setPhase("waiting");
				return;
			}
			case "compaction_start":
				return this.setPhase("compacting");
			case "compaction_end":
				return this.setPhase(ev.reason === "manual" ? "idle" : "waiting");
			default:
				return;
		}
	}

	/** Langkah tampil selagi panggilannya ditulis: nama berkas atau perintahnya, lalu isi yang sedang ditulis. */
	private draftOf(block: any): void {
		if (block?.type !== "toolCall" || !block.id || HIDDEN.has(block.name)) return;
		const call = String(block.id);
		const c: Buka = this.open.get(call) ?? { name: String(block.name), args: {}, at: Date.now(), out: "", draft: "" };
		if (c.draft === undefined) return;
		c.args = block.arguments ?? {};
		if (!drafting(c.args)) return;
		this.open.set(call, c);
		this.soon(`draft:${call}`, () => {
			if (this.open.get(call) !== c) return;
			const title = this.draw.id.title(c.name, c.args);
			const out = tail(drafted(c.name, c.args), OUT).text;
			// Perintah yang sangat panjang tidak dikirim ulang seluruhnya untuk setiap huruf; yang utuh menyusul saat dijalankan.
			const again = title !== c.draft && !(c.draft && title.length > 600);
			if (again) {
				c.draft = title;
				for (const lang of LANGS) this.send(lang, { t: "step", call, do: "start", title: this.draw[lang].title(c.name, c.args), tool: c.name, at: c.at });
			}
			if (out !== c.out || (again && out)) this.send(null, { t: "delta", k: "output", call, set: out });
			c.out = out;
		});
	}

	private syncText(safe: string): void {
		this.text = safe;
		if (safe === this.sentText) return;
		if (this.setText === null && safe.startsWith(this.sentText)) {
			this.addText += safe.slice(this.sentText.length);
		} else {
			this.addText = "";
			this.setText = safe;
		}
		this.sentText = safe;
		this.soon();
	}

	private add(k: "text" | "thought", more: string): void {
		if (!more) return;
		if (k === "text") {
			this.rawText += more;
			if (!this.nextActive && !more.includes("<")) {
				this.text += more;
				this.sentText += more;
				if (this.setText !== null) this.setText += more;
				else this.addText += more;
				this.soon();
				return;
			}
			const safe = safeStreamPrefix(this.rawText);
			this.nextActive = safe !== this.rawText;
			this.syncText(safe);
			return;
		}
		this.thought += more;
		this.addThought += more;
		this.soon();
	}

	private tests(e: Extract<EngineEvent, { type: "tests" }>): void {
		if (e.state === "running") {
			this.testing = { command: visible(e.command), tail: "" };
			this.phase = "tests";
			this.out({ t: "tests", state: "running", command: this.testing.command });
			return this.state();
		}
		if (e.state === "output") {
			if (!this.testing) return;
			this.testing.tail = tail(plainText(e.tail), OUT).text;
			return this.soon("tests", () => this.testing && this.send(null, { t: "delta", k: "tests", set: this.testing.tail }));
		}
		this.testing = null;
		const o = e.outcome;
		this.each((g) => ({ t: "tests", state: "done", ...(o.command && { command: visible(o.command) }), status: o.status, clean: cleanPass(o), line: testLine(o, g.lang), more: e.more }));
		if (this.phase === "tests") this.setPhase("waiting");
	}

	private jobs(): void {
		this.flush();
		for (const j of this.from.jobs()) {
			const line = this.jobLine(j);
			const now = JSON.stringify(line);
			if (this.lastJobs.get(j.id) === now) continue;
			this.lastJobs.set(j.id, now);
			this.send(null, { t: "job", job: line });
		}
	}

	dispose(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	}
}

export const autoName = (lang: Lang, model: string): string => (model === AUTO_MODEL ? TEKS[lang].model.auto : model);
