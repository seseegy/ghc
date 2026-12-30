/**
 * Percakapan subagent yang tersimpan. Tiap subagent punya satu berkas di `agent/subagents/<id chat>/<nomor>.jsonl`, di luar
 * folder chat supaya tidak ikut terdaftar sebagai chat. Chatnya sendiri hanya mencatat kapan satu putaran mulai dan
 * berakhir, jadi putaran yang mulai tanpa akhir berarti terputus.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { plainText } from "@griphub-code/core";
import { ENTRY } from "./entries.ts";
import { type AgentProfile, type AgentRecord, type AgentState, type AgentStep, type AgentView, stepEnd, stepStart, stepText } from "./subagents.ts";

/** Awal dan akhir satu putaran di riwayat chat. */
export interface AgentStart {
	v: 1;
	no: number;
	call: string;
	title: string;
	profile: AgentProfile;
	task: string;
	/** Relatif ke folder subagent. Null: chatnya tidak disimpan. */
	file: string | null;
	/** Titik percakapan yang dilanjutkan. */
	from: string | null;
	round: number;
	back?: true;
	by?: "user";
	kind?: AgentView["kind"];
	as?: string;
}
export interface AgentEnd {
	v: 1;
	no: number;
	call: string;
	state: AgentState;
	leaf: string | null;
	/** Hanya untuk putaran yang hasilnya tidak ada di hasil tool: di latar, atau atas permintaan pengguna. */
	view?: AgentView;
	report?: string;
}

/** Laporan subagent yang tidak ditunggu, digabung bila datang berdekatan. */
export interface AgentNews {
	title: string;
	state: "done" | "stopped";
	items: { id: string; no: number; title: string; state: AgentState; ms: number; credits: number; by?: "user"; /** Awal laporannya, satu baris. */ line: string }[];
}

export const AGENT_NEWS = "griphub.agents";

const SHAPE = /^[\w-]{1,100}\/[1-9]\d{0,5}\.jsonl$/;
export const agentsDir = (agentDir: string): string => join(agentDir, "subagents");
/** Letak berkasnya, atau null bila catatannya tidak masuk akal: isi chat bisa datang dari mesin lain. */
export const agentPath = (agentDir: string, file: unknown): string | null => (typeof file === "string" && SHAPE.test(file) ? join(agentsDir(agentDir), file) : null);

/** Id chat dari nama berkasnya, `<waktu>_<id>.jsonl`. */
export const chatIdOf = (path: string): string => /_([^_]+)\.jsonl$/.exec(path)?.[1] ?? basename(path, ".jsonl");

/** Menghapus percakapan semua subagent milik satu chat. */
export function eraseAgents(agentDir: string, chat: string): void {
	if (/^[\w-]{1,100}$/.test(chat)) rmSync(join(agentsDir(agentDir), chat), { recursive: true, force: true });
}

const DAY = 86_400_000;
/** Milik chat yang berkasnya sudah tidak ada, misalnya dihapus di luar griphub. Yang baru sehari dibiarkan. */
export function sweepAgents(agentDir: string, now = Date.now()): void {
	const names = (dir: string) => {
		try {
			return readdirSync(dir);
		} catch {
			return [];
		}
	};
	const mine = names(agentsDir(agentDir));
	if (!mine.length) return;
	const sessions = join(agentDir, "sessions");
	const chats = new Set(names(sessions).flatMap((d) => names(join(sessions, d)).filter((n) => n.endsWith(".jsonl")).map(chatIdOf)));
	for (const id of mine) if (!chats.has(id) && now - statSync(join(agentsDir(agentDir), id)).mtimeMs > DAY) eraseAgents(agentDir, id);
}

/** Cabang chat melanjutkan salinannya sendiri, supaya menghapus chat asalnya tidak menghapus milik cabangnya. */
export function ownFile(agentDir: string, file: string, chat: string, no: number): string {
	const mine = `${chat}/${no}.jsonl`;
	const [from, to] = [agentPath(agentDir, file), agentPath(agentDir, mine)];
	if (file === mine || !from || !to || !existsSync(from)) return file;
	mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
	if (!existsSync(to)) cpSync(from, to);
	return mine;
}

/** Cabang percakapan yang berakhir di [leaf], atau di entri terakhir, sesudah [from]. */
function branchOf(path: string, leaf: string | null, from: string | null): any[] {
	const all: any[] = [];
	for (const line of readFileSync(path, "utf8").split("\n")) {
		try {
			const e = JSON.parse(line);
			if (typeof e?.id === "string" && e.type !== "session") all.push(e);
		} catch {}
	}
	const by = new Map(all.map((e) => [e.id, e]));
	const out: any[] = [];
	for (let e = leaf ? by.get(leaf) : all.at(-1); e && e.id !== from && out.length <= all.length; e = by.get(e.parentId)) out.unshift(e);
	return out;
}

/** Menyusun ulang pekerjaan satu putaran yang tidak sempat dicatat, dari percakapannya sendiri. */
function rebuild(path: string | null, view: AgentView, outputs: Map<AgentStep, string>, leaf: string | null, from: string | null): string {
	let said = "";
	if (!path || !existsSync(path)) return said;
	let branch: any[];
	try {
		branch = branchOf(path, leaf, from);
	} catch {
		return said;
	}
	const start = Date.parse(branch[0]?.timestamp) || 0;
	const open = new Map<string, ReturnType<typeof stepStart>>();
	for (const e of branch) {
		if (e.type !== "message") continue;
		const m = e.message;
		const at = Math.max(0, (Date.parse(e.timestamp) || start) - start);
		view.ms = Math.max(view.ms, at);
		if (m.role === "assistant" && Array.isArray(m.content)) {
			view.model ||= String(m.model ?? "");
			view.credits += Number(m.usage?.cost?.total) || 0;
			const text = stepText(m);
			const calls = m.content.filter((c: any) => c.type === "toolCall");
			if (calls.length) {
				if (text) view.steps.push({ kind: "text", text, at });
			} else said = text;
			for (const c of calls) {
				const s = stepStart(c.name, c.arguments, at);
				open.set(c.id, s);
				view.steps.push(s.step);
				view.calls++;
			}
		} else if (m.role === "toolResult") {
			const s = open.get(m.toolCallId);
			open.delete(m.toolCallId);
			if (s) stepEnd(s, m, at, outputs);
		}
	}
	for (const { step } of open.values()) step.state = "stopped";
	return said;
}

/**
 * Semua putaran subagent dari riwayat satu cabang, terlama lebih dulu. [agentDir] hanya dipakai untuk putaran yang
 * terputus, yang pekerjaannya dibaca dari percakapannya.
 */
export function pastAgents(branch: any[], skip: (id: string) => boolean = () => false, agentDir?: string): AgentRecord[] {
	const out = new Map<string, AgentRecord>();
	const tasks = new Map<string, string>();
	const starts = new Map<string, AgentStart>();
	const ends = new Map<string, AgentEnd>();
	for (const e of branch) {
		if (e.type === "custom" && e.customType === ENTRY.agent && typeof e.data?.call === "string" && Number.isInteger(e.data.no)) {
			const d = e.data;
			if (d.state) ends.set(d.call, d);
			else {
				starts.set(d.call, d);
				// Tempatnya di urutan; isinya menyusul.
				if (!out.has(d.call)) out.set(d.call, null as never);
			}
			continue;
		}
		const m = e.type === "message" ? e.message : null;
		if (m?.role === "assistant" && Array.isArray(m.content)) for (const c of m.content) if (c.type === "toolCall" && c.name === "subagent") tasks.set(c.id, plainText(String(c.arguments?.task ?? "")));
		if (m?.role !== "toolResult" || m.toolName !== "subagent" || !m.details?.state || m.details.state === "sent") continue;
		const said = plainText(m.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n")).replace(TAG, "").trim();
		out.set(m.toolCallId, { view: { ...m.details, steps: Array.isArray(m.details.steps) ? m.details.steps : [] }, task: tasks.get(m.toolCallId) ?? "", report: said, outputs: new Map() });
	}
	for (const [call, s] of starts) {
		const end = ends.get(call);
		const had = out.get(call);
		const at = { file: typeof s.file === "string" ? s.file : null, leaf: end?.leaf ?? null, from: typeof s.from === "string" ? s.from : null };
		if (had) {
			Object.assign(had, at);
			continue;
		}
		const blank: AgentView = { id: call, no: s.no, round: s.round, title: String(s.title), profile: s.profile === "full" ? "full" : "read", state: end?.state ?? "cut", model: "", ms: 0, credits: 0, estimated: false, calls: 0, now: null, steps: [], ...(s.back && { back: true as const }), ...(s.by && { by: s.by }), ...(s.kind && { kind: s.kind }), ...(s.as && { as: String(s.as) }) };
		const r: AgentRecord = { view: end?.view ? { ...end.view, steps: Array.isArray(end.view.steps) ? end.view.steps : [] } : blank, task: plainText(String(s.task ?? "")), report: plainText(String(end?.report ?? "")), outputs: new Map(), ...at };
		if (!end?.view && agentDir !== undefined && !skip(call)) r.report = rebuild(agentPath(agentDir, s.file), r.view, r.outputs, null, at.from);
		out.set(call, r);
	}
	return [...out.values()].filter((r) => r && !skip(r.view.id));
}

/** Nomor yang disebut ke agent utama di akhir laporan. */
export const TAG = /\n*\[subagent \d+\]\s*$/;

/** Putaran subagent yang sama dijadikan satu, di tempat putaran terakhirnya. */
export function grouped(rounds: AgentRecord[]): AgentRecord[] {
	const by = new Map<string, AgentRecord[]>();
	for (const r of rounds) {
		const key = r.view.no === undefined ? r.view.id : `#${r.view.no}`;
		const all = by.get(key) ?? [];
		by.delete(key);
		by.set(key, [...all, r]);
	}
	return [...by.values()].map((all) => (all.length === 1 ? all[0]! : joined(all)));
}

/** Keluaran langkah putaran lama, dari percakapannya. Bila langkahnya tidak sama banyak, lebih baik tidak ada. */
function withOutputs(r: AgentRecord, agentDir: string): AgentRecord {
	if (r.outputs.size || !r.file || !r.view.steps.length) return r;
	const view: AgentView = { ...r.view, steps: [], ms: 0, credits: 0, calls: 0 };
	const found = new Map<AgentStep, string>();
	rebuild(agentPath(agentDir, r.file), view, found, r.leaf ?? null, r.from ?? null);
	const tools = (steps: AgentStep[]) => steps.filter((s) => s.kind === "tool");
	const [mine, theirs] = [tools(r.view.steps), tools(view.steps)];
	if (mine.length !== theirs.length) return r;
	const outputs = new Map<AgentStep, string>();
	for (const [i, s] of theirs.entries()) if (found.has(s)) outputs.set(mine[i]!, found.get(s)!);
	return { ...r, outputs };
}

/** Subagent yang salah satu putarannya bernama [id], dengan semua putarannya dan keluaran langkahnya. */
export function pickAgent(rounds: AgentRecord[], id: string, agentDir: string): AgentRecord | undefined {
	const hit = rounds.find((r) => r.view.id === id);
	return hit && (hit.view.no === undefined ? hit : grouped(rounds.filter((r) => r.view.no === hit.view.no).map((r) => withOutputs(r, agentDir)))[0]);
}

function joined(all: AgentRecord[]): AgentRecord {
	const [first, last] = [all[0]!, all.at(-1)!];
	const steps: AgentStep[] = [];
	const outputs = new Map<AgentStep, string>();
	let before = 0;
	for (const [i, r] of all.entries()) {
		if (i) steps.push({ kind: "text", text: r.task, at: before, by: r.view.by ?? "main", follow: true });
		for (const s of r.view.steps) {
			const moved = { ...s, at: s.at + before };
			steps.push(moved);
			const said = r.outputs.get(s);
			if (said) outputs.set(moved, said);
		}
		before += r.view.ms;
		if (r !== last && r.report) steps.push({ kind: "text", text: r.report, at: before, report: true });
	}
	const sum = (k: "ms" | "credits" | "calls") => all.reduce((n, r) => n + r.view[k], 0);
	return {
		view: { ...last.view, title: first.view.title, ms: sum("ms"), credits: sum("credits"), calls: sum("calls"), estimated: all.some((r) => r.view.estimated), steps },
		task: first.task, report: last.report, outputs, ...(last.file !== undefined && { file: last.file }), ...(last.leaf !== undefined && { leaf: last.leaf }),
	};
}

/** Nomor berikutnya. Yang pernah dipakai di cabang mana pun tidak dipakai lagi. */
export const nextNo = (entries: any[]): number => entries.reduce((n, e) => (e.type === "custom" && e.customType === ENTRY.agent && Number.isInteger(e.data?.no) ? Math.max(n, e.data.no) : n), 0) + 1;
