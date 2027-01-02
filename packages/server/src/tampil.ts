/**
 * Isi berkas chat menjadi pesan untuk HP. Satu entri selalu menghasilkan isi yang sama, entah dibaca dari berkas atau
 * datang langsung dari mesin; app bisa menyusul dari entri mana pun tanpa ada yang berbeda.
 *
 * Judul dan angka dibuat di sini dalam bahasa perangkatnya, memakai kalimat yang sama dengan terminal.
 */

import { AUTO_MODEL, failureExcerpt, plainText, type RouteReason, withoutNotes } from "@griphub-code/core";
import type { Block } from "@griphub-code/link/hp";
import { type Asked, askedText, isAsked } from "../../cli/src/agent/ask.ts";
import { AGENT_NEWS, type AgentNews } from "../../cli/src/agent/agent-log.ts";
import type { JobDetails, LimitEntry, Origin, PromptEntry, ResultEntry, Undone } from "../../cli/src/agent/engine.ts";
import { chosenInstructions, ENTRY, userText } from "../../cli/src/agent/entries.ts";
import { isNextCall, withoutCalls } from "../../cli/src/agent/next.ts";
import { cleanPass, type TestOutcome } from "../../cli/src/agent/verify.ts";
import { credits } from "../../cli/src/format.ts";
import { testLine, testNotes } from "../../cli/src/messages.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { type Lang, type Text, TEXT } from "../../cli/src/text.ts";
import { changedLines, toolSide, toolTitle } from "../../cli/src/titles.ts";
import { hpErrorText, TEKS } from "./teks.ts";
import { sent } from "./isi.ts";

const TAIL = 8 * 1024;
const TITLE = 2_000;

export interface Drawn {
	e: string;
	/** Entri terlihat sebelumnya; null untuk yang pertama. */
	up: string | null;
	at: number;
	v: Block[];
}

const visibleText = (s: string) => s.split("\n").map(visible).join("\n");
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Akhir sebuah keluaran, dipotong di batas baris bila bisa. */
export function tail(s: string, n = TAIL): { text: string; more: boolean } {
	if (s.length <= n) return { text: s, more: false };
	const end = s.slice(-n);
	const nl = end.indexOf("\n");
	return { text: nl >= 0 && nl < n / 2 ? end.slice(nl + 1) : end.replace(/^[\udc00-\udfff]/, ""), more: true };
}

export const textOf = (content: unknown): string => plainText(typeof content === "string" ? content : Array.isArray(content) ? content.filter((c: any) => c?.type === "text").map((c: any) => String(c.text ?? "")).join("\n") : "");

const PICTURE = /\n*<image-description [^>]*>[\s\S]*?<\/image-description>/g;
/** Pesan pengguna seperti diketik: tanpa lampiran, dan tanpa gambar yang dibacakan model lain. */
export const typed = (m: { content: unknown }): string => plainText(userText(m).replace(PICTURE, "")).trim();

const OWN = new Set(["todo", "present_plan", "ask"]);
/** Tampil dengan caranya sendiri, atau saran dari versi lama yang sempat tercatat sebagai langkah gagal. */
const hidden = (name: string): boolean => OWN.has(name) || isNextCall(name);

export class Gambar {
	readonly lang: Lang;
	private readonly t: Text;
	private readonly project: string;
	private calls = new Map<string, { name: string; args: any }>();
	private thoughts = new Map<number, { ms: number; atMost?: boolean }>();
	private model: string | null = null;
	private talked = false;
	private undone: Undone | null = null;
	/** Entri awal tugas yang diberikan pengguna langsung, menurut id putarannya. */
	private readonly tasks = new Map<string, string>();

	constructor(lang: Lang, project: string) {
		this.lang = lang;
		this.t = TEXT[lang];
		this.project = project;
	}

	title(name: string, args: any, details?: any): string {
		return cut(toolTitle({ name, args: args ?? {}, details }, this.t, this.project), TITLE);
	}

	side(name: string, args: any, details: any, ok: boolean): string {
		return toolSide({ name, args, details, ok }, this.t, this.lang);
	}

	/** Isi satu entri; kosong bila tidak tampil. Dipanggil untuk setiap entri di cabangnya, berurutan. */
	draw(e: any, from?: Origin): Block[] {
		switch (e.type) {
			case "message":
				return this.message(e, from);
			case "compaction":
				return [{ k: "compact", tokens: Math.max(0, Math.round(Number(e.tokensBefore) || 0)) }];
			case "model_change": {
				const before = this.model;
				this.model = String(e.modelId);
				// Model yang dipilih sebelum pesan pertama bukan pergantian.
				return this.talked && before !== null && before !== this.model ? [{ k: "model", from: this.nameOf(before), to: this.nameOf(this.model) }] : [];
			}
			case "custom_message":
				return this.customMessage(e);
			case "custom":
				return this.custom(e);
			default:
				return [];
		}
	}

	private nameOf(model: string): string {
		return model === AUTO_MODEL ? TEKS[this.lang].model.auto : visible(model);
	}

	private message(e: any, from?: Origin): Block[] {
		const m = e.message;
		if (m.role === "user") {
			this.talked = true;
			const images = Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "image").map((c: any) => ({ mime: String(c.mimeType ?? "image/png"), size: c.size ?? Math.floor((String(c.data ?? "").length * 3) / 4) })) : [];
			const files = sent(m.content);
			return [{ k: "user", text: typed(m), ...(images.length && { images }), ...(files.length && { files }), ...(from && { ref: from.ref, ...(from.device && { device: from.device }), ...(from.job && { job: { name: cut(visible(from.job.name), 100), at: from.job.at } }) }) }];
		}
		if (m.role === "assistant") {
			const out: Block[] = [];
			for (const c of m.content ?? []) {
				if (c.type === "thinking" && c.thinking?.trim()) {
					const time = this.thoughts.get(m.timestamp);
					const old = out.find((b) => b.k === "thought");
					// Beberapa bagian pikiran di satu jawaban punya satu lama yang sama.
					if (old?.k === "thought") old.text = tail(`${old.text}\n\n${plainText(c.thinking).trim()}`).text;
					else out.push({ k: "thought", ms: Math.round(time?.ms ?? 0), ...((!time || time.atMost) && { atMost: true }), text: tail(plainText(c.thinking).trim()).text });
				} else if (c.type === "text") {
					const md = plainText(withoutCalls(c.text)).trim();
					if (md) out.push({ k: "text", md });
				} else if (c.type === "toolCall") {
					this.calls.set(c.id, { name: c.name, args: c.arguments ?? {} });
					if (c.name === "present_plan" && c.arguments?.plan) out.push({ k: "text", md: plainText(String(c.arguments.plan)).trim() });
					else if (!hidden(c.name)) out.push({ k: "call", call: String(c.id), title: this.title(c.name, c.arguments), tool: String(c.name) });
				}
			}
			return out;
		}
		if (m.role === "toolResult") {
			const c = this.calls.get(m.toolCallId) ?? { name: String(m.toolName ?? ""), args: {} };
			if (c.name === "ask" && isAsked(m.details)) return [this.asked(m.details)];
			return hidden(c.name) ? [] : [{ k: "result", call: String(m.toolCallId), ...this.result(c, m) }];
		}
		if (m.role === "bashExecution") {
			const out = tail(plainText(String(m.output ?? "")).trimEnd());
			const ok = !m.cancelled && !m.exitCode;
			return [
				{ k: "call", call: e.id, title: cut(`$ ${visible(String(m.command ?? ""))}`, TITLE), tool: "shell" },
				{ k: "result", call: e.id, ok, ...(m.exitCode ? { side: this.t.tool.code(m.exitCode) } : {}), ...(out.text && { tail: out.text }), ...(out.more && { more: true }) },
			];
		}
		return [];
	}

	private result(c: { name: string; args: any }, m: any): Omit<Extract<Block, { k: "result" }>, "k" | "call"> {
		const said = textOf(m.content);
		const ok = m.isError !== true;
		if (!ok && /^(?:Operation aborted|The user stopped the work here|This task was stopped by the user)/.test(said)) return { ok, state: "stopped" };
		const no = ok ? null : /^(?:The user (?:denied this|stopped this repeated call|did not allow)|Refused:)(?:[^\n]*? gives this direction: ([\s\S]*))?/.exec(said);
		if (no) return { ok, state: "denied", ...(said.startsWith("Refused: this automation") && { auto: true }), ...(no[1] && { why: cut(no[1], 4_000) }) };
		const details = m.details ?? {};
		const diff = ok ? changedLines({ ...c, details }) : null;
		const images = Array.isArray(m.content) ? m.content.filter((x: any) => x.type === "image").length : 0;
		// Isi berkas yang dibaca atau ditulis tidak ikut: panjang, dan bisa diminta lewat `output`.
		const quiet = ok && (c.name === "read" || c.name === "write");
		const body = quiet ? { text: "", more: true } : tail(c.name === "edit" && ok && typeof details.diff === "string" ? plainText(details.diff) : c.name === "bash" ? withoutNotes(said).trimEnd() : said.trimEnd());
		const side = this.side(c.name, c.args, details, ok);
		const ms = Number(details.ms);
		return {
			ok,
			...(side && { side }),
			...(body.text && { tail: body.text }),
			...((body.more || details.file) && { more: true }),
			...(Number.isFinite(ms) && ms >= 0 && { ms: Math.round(ms) }),
			...(diff && { diff }),
			...(images && { images }),
		};
	}

	private asked(d: Asked): Block {
		const items = d.asked.map((x) => ({ q: visibleText(x.q).slice(0, 1_000), a: x.a.map((a) => visible(a).slice(0, 200)), ...(x.own && { own: visibleText(x.own) }) }));
		const said = d.said === undefined ? {} : { said: visibleText(d.said) };
		return { k: "note", text: cut(visibleText(askedText(d, this.t.question)), 4_000), ask: { items, ...said, ...(d.none && { none: true }), ...(d.auto && { auto: true }) } };
	}

	private customMessage(e: any): Block[] {
		if (e.customType === "griphub.job") {
			const j = e.details as JobDetails;
			return [{ k: "news", job: j.id, title: cut(visible(j.title), 200), state: j.state, code: j.code, ms: Math.max(0, Math.round(j.ms)) }];
		}
		if (e.customType === AGENT_NEWS) {
			const items = ((e.details as AgentNews | undefined)?.items ?? []).slice(0, 50).map((x) => ({ id: String(x.id), title: cut(visible(String(x.title)), 200), state: String(x.state), ms: Math.max(0, Math.round(x.ms)), credits: Math.max(0, x.credits), ...(x.line && { line: cut(visible(x.line), 300) }), ...(x.by && { by: x.by }), ...(this.tasks.has(String(x.id)) && { undo: this.tasks.get(String(x.id))! }) }));
			const t = TEXT[this.lang].agents;
			return items.length ? [{ k: "note", text: cut([`${t.news(items.length)}:`, ...items.map((x) => `- ${x.title}${x.line ? `: ${x.line}` : ""}`)].join("\n"), 4_000), agents: items }] : [];
		}
		if (e.customType === "griphub_handoff" && e.details?.from) return [{ k: "note", text: TEKS[this.lang].moved(visible(String(e.details.from)), visible(String(e.details.to))) }];
		return [];
	}

	private custom(e: any): Block[] {
		switch (e.customType) {
			case ENTRY.agent:
				if (!e.data?.state && e.data?.by === "user" && !e.data.back) this.tasks.set(String(e.data.call), e.id);
				return [];
			case ENTRY.thought:
				this.thoughts.set(e.data.message, e.data);
				return [];
			case ENTRY.result:
				return [this.turn(e.data as ResultEntry)];
			case ENTRY.tests:
				return [this.tests(e.data as TestOutcome)];
			case ENTRY.limit: {
				const { start, credits: limit, balance } = e.data as LimitEntry;
				if (!start) return [];
				const [t, n] = [TEKS[this.lang].limit, (v: number) => credits(v, this.lang)];
				return [{ k: "note", text: balance !== undefined && balance > 0 && balance <= limit ? t.startAll(n(limit), n(balance)) : t.start(n(limit)) }];
			}
			case ENTRY.instructions: {
				const [t, own] = [TEKS[this.lang].prompt, chosenInstructions([e])];
				return [{ k: "note", text: own ? t.set(cut(visible(own), 300)) : t.removed }];
			}
			case ENTRY.undone: {
				const u = (this.undone = e.data as Undone);
				return [{ k: "undo", what: u.what, files: u.files, ...(u.label && { label: cut(visible(u.label), 200) }) }];
			}
			case ENTRY.redo:
				return [{ k: "redo", what: "files", files: this.undone?.files ?? 0 }];
			default:
				return [];
		}
	}

	tests(o: TestOutcome): Extract<Block, { k: "tests" }> {
		const bad = o.status === "failed" || o.status === "timeout";
		return {
			k: "tests", status: o.status, clean: cleanPass(o), line: testLine(o, this.lang), notes: testNotes(o, this.lang),
			failed: bad && o.tail ? failureExcerpt(o.tail, 6).map((l) => cut(l.trim(), 300)) : [],
			...(bad && o.tail && { tail: tail(o.tail).text }),
		};
	}

	turn({ at, summary: u }: ResultEntry): Extract<Block, { k: "turn" }> {
		return {
			k: "turn", at, ms: Math.max(0, Math.round(u.ms)), models: u.models, auto: u.auto, requests: u.requests, tokens: Math.round(u.tokens), ...(u.written && { written: u.written }), credits: Math.max(0, u.credits), agents: Math.max(0, u.agents),
			settled: u.settled, aborted: u.aborted, changed: u.changed, ...(u.auto && u.route && { why: routeText(u.route, this.lang) }),
			...(u.error && { error: { kind: u.error.code?.startsWith("limit_") ? "limit" : u.error.kind, text: cut(hpErrorText(u.error, u.models.at(-1) ?? "", this.lang), 2_000) } }),
			...(u.tests && { tests: testLine(u.tests, this.lang) }), ...(u.scheduled && { job: cut(visible(u.scheduled), 100) }), ...(u.refused?.length && { refused: u.refused.slice(0, 20) }),
		};
	}
}

/** Kelas dan alasan Router Pintar, dengan kalimat yang sama seperti di terminal. */
export const routeText = (r: { level: 0 | 1 | 2; reasons: RouteReason[] }, lang: Lang): string => {
	const t = TEXT[lang].chat;
	return t.route(r.level, r.reasons.map((x) => t.routeWhy[x]).filter(Boolean).join(", "));
};

/** `ref` setiap pesan pengguna di satu cabang, menurut entri pesannya. */
export function origins(branch: any[]): Map<string, Origin> {
	const out = new Map<string, Origin>();
	for (const e of branch) {
		if (e.type !== "custom" || e.customType !== ENTRY.prompt) continue;
		const p = e.data as PromptEntry;
		out.set(p.entry, { ref: p.ref, ...(p.device && { device: p.device }), ...(p.job && typeof p.job.name === "string" && Number.isFinite(p.job.at) && { job: { name: p.job.name, at: p.job.at } }) });
	}
	return out;
}

/** Seluruh cabang aktif sebagai entri yang terlihat. */
export function drawBranch(branch: any[], g: Gambar): Drawn[] {
	const from = origins(branch);
	const out: Drawn[] = [];
	for (const e of branch) {
		const v = g.draw(e, from.get(e.id));
		if (v.length) out.push({ e: e.id, up: out.at(-1)?.e ?? null, at: Date.parse(e.timestamp) || 0, v });
	}
	return out;
}
