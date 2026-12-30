/**
 * Salinan satu chat di sisi penerima: bagaimana setiap pesan dari layanan mengubah yang tampil. App di HP mengikuti
 * aturan yang sama; di sini dipakai klien uji di terminal dan tes, jadi keduanya tidak bisa berbeda pendapat diam-diam.
 */

import type { AgentLine, Block, ChatSettings, FromServer, JobLine, Live, Question, Queued, Server } from "./pesan.ts";

export interface CerminEntry {
	e: string;
	up: string | null;
	at: number;
	v: Block[];
}

export type Stage = Server<"prompt.ack">["stage"];

export class Cermin {
	readonly chat: string;
	entries: CerminEntry[] = [];
	state: Omit<Live, never> = { phase: "idle" };
	set: ChatSettings | null = null;
	open = new Map<string, { title: string; tool: string; at: number; out: string }>();
	text = "";
	thought = "";
	question: Question | null = null;
	/** Pertanyaan terakhir yang ditutup, untuk "sudah dijawab dari perangkat lain". */
	closed: Server<"question.closed"> | null = null;
	queue: Queued[] = [];
	jobs = new Map<number, JobLine>();
	agents = new Map<string, AgentLine>();
	tests: { command: string; tail: string } | null = null;
	stages = new Map<string, { stage: Stage; e?: string }>();
	notices: { code: string; text: string }[] = [];
	terminal = false;
	older = false;
	/** `snapshot` sudah datang: isi di atas lengkap. */
	ready = false;
	/** Pesan yang tidak nyambung dengan entri sebelumnya; harus selalu nol. */
	gaps = 0;

	constructor(chat: string) {
		this.chat = chat;
	}

	/** Entri terakhir, untuk menyusul setelah putus. */
	get tip(): string | null {
		return this.entries.at(-1)?.e ?? null;
	}

	apply(m: FromServer): void {
		if (!("chat" in m) || m.chat !== this.chat) return;
		switch (m.t) {
			case "reset": {
				const i = m.tip === null ? -1 : this.entries.findIndex((x) => x.e === m.tip);
				this.entries = this.entries.slice(0, i + 1);
				return;
			}
			case "entry": {
				const { e, at, v } = m;
				const one = { e, up: m.up ?? null, at, v };
				const i = this.entries.findIndex((x) => x.e === e);
				if (i >= 0) this.entries[i] = one;
				else {
					if (this.entries.length && one.up !== this.tip) this.gaps++;
					this.entries.push(one);
				}
				if (v.some((b) => b.k === "text" || b.k === "call" || b.k === "thought")) this.text = this.thought = "";
				return;
			}
			case "snapshot": {
				const { open, text, thought, question, queue, jobs, agents, tests, ...state } = m.live;
				this.state = state;
				this.set = m.set;
				this.open = new Map(open.map((c) => [c.call, { title: c.title, tool: c.tool, at: c.at, out: c.out ?? "" }]));
				this.text = text;
				this.thought = thought ?? "";
				this.question = question;
				this.queue = queue;
				this.jobs = new Map(jobs.map((j) => [j.id, j]));
				this.agents = new Map(agents.map((a) => [a.id, a]));
				this.tests = tests ? { command: tests.command, tail: tests.tail ?? "" } : null;
				this.terminal = m.terminal === true;
				if (m.older !== undefined) this.older = m.older;
				this.ready = true;
				return;
			}
			case "delta": {
				if (m.k === "output") {
					const c = m.call !== undefined ? this.open.get(m.call) : undefined;
					if (c) c.out = m.set ?? c.out + (m.add ?? "");
				} else if (m.k === "tests") {
					if (this.tests) this.tests.tail = m.set ?? this.tests.tail + (m.add ?? "");
				} else if (m.set !== undefined) {
					this[m.k] = m.set;
					if (m.k === "text" && !m.set) this.thought = "";
				} else this[m.k] += m.add ?? "";
				return;
			}
			case "step":
				if (m.do === "start") this.open.set(m.call, { title: m.title ?? "", tool: m.tool ?? "", at: m.at ?? 0, out: "" });
				else this.open.delete(m.call);
				return;
			case "state": {
				const { t: _t, chat: _c, ...state } = m;
				this.state = state;
				if (state.phase === "idle" || state.phase === "cut") {
					this.open.clear();
					this.text = this.thought = "";
					this.tests = null;
				}
				return;
			}
			case "set":
				this.set = m.set;
				return;
			case "question":
				this.question = { q: m.q, kind: m.kind, at: m.at, ...(m.until !== undefined && { until: m.until }), card: m.card };
				return;
			case "question.closed":
				if (this.question?.q === m.q) this.question = null;
				this.closed = m;
				return;
			case "prompt.ack": {
				// Tahapnya hanya maju; kabar yang terlambat tidak memundurkannya.
				const have = this.stages.get(m.ref);
				if (have && have.stage !== "saved" && m.stage === "saved") return;
				this.stages.set(m.ref, { stage: m.stage, ...(m.e && { e: m.e }) });
				return;
			}
			case "queue":
				this.queue = m.items;
				return;
			case "agent":
				if (["waiting", "running", "closing"].includes(m.agent.state)) this.agents.set(m.agent.id, m.agent);
				else this.agents.delete(m.agent.id);
				return;
			case "job":
				this.jobs.set(m.job.id, m.job);
				return;
			case "tests":
				this.tests = m.state === "running" ? { command: m.command ?? "", tail: "" } : null;
				return;
			case "notice":
				this.notices.push({ code: m.code, text: m.text });
				return;
			default:
				return;
		}
	}

	/** Jawaban `chat.older`: entri yang lebih lama, urut dari yang terlama. */
	prepend(older: CerminEntry[], more: boolean): void {
		const known = new Set(this.entries.map((x) => x.e));
		this.entries = [...older.filter((x) => !known.has(x.e)), ...this.entries];
		this.older = more;
	}

	/** Ringkasan giliran dengan `at` yang sama: yang terakhir berlaku, di tempat yang pertama. */
	view(): CerminEntry[] {
		const last = new Map<number, Block>();
		for (const x of this.entries) for (const b of x.v) if (b.k === "turn") last.set(b.at, b);
		const seen = new Set<number>();
		return this.entries.flatMap((x) => {
			const v = x.v.flatMap((b) => {
				if (b.k !== "turn") return [b];
				if (seen.has(b.at)) return [];
				seen.add(b.at);
				return [last.get(b.at)!];
			});
			return v.length ? [{ ...x, v }] : [];
		});
	}
}
