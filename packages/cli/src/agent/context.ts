/** Isi konteks per bagian, dan biaya membawanya di setiap permintaan (`/context`). */

import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { estimate, type PriceBook, tokensOf } from "@griphub-code/core";

export type PartKind = "rules" | "instructions" | "tools" | "mcp" | "agents_md" | "skills" | "memory" | "summary" | "user" | "answers" | "thinking" | "calls" | "results" | "images" | "other";

export interface ContextPart {
	kind: PartKind;
	tokens: number;
}

export interface ContextView {
	parts: ContextPart[];
	/** Menurut router bila sudah ada jawaban, selain itu jumlah perkiraan bagian-bagiannya. */
	total: number;
	measured: boolean;
	window: number | null;
	/** Jumlah token saat chat diringkas sendiri; null bila tidak diketahui. */
	compactAt: number | null;
	model: string;
	/** Biaya satu permintaan yang hanya membawa isi ini, dari simpanan router dan tanpa simpanan. */
	carry: { cached: number; fresh: number; floored: boolean } | null;
	/** Hasil tool terbesar, terbesar lebih dulu. */
	largest: { tool: string; what: string; tokens: number }[];
}

const IMAGE_TOKENS = 1_500;

export function contextView(session: AgentSession, o: { memory: string; instructions: string; model: string; window: number | null; compactAt: number | null; measured: number; book: PriceBook }): ContextView {
	const sum = new Map<PartKind, number>();
	const add = (k: PartKind, chars: number) => chars > 0 && sum.set(k, (sum.get(k) ?? 0) + chars);
	const files = session.resourceLoader.getAgentsFiles().agentsFiles.reduce((n, f) => n + f.content.length + f.path.length, 0);
	const skills = /<available_skills>[\s\S]*?<\/available_skills>/.exec(session.systemPrompt)?.[0].length ?? 0;
	add("agents_md", files);
	add("skills", skills);
	add("memory", o.memory.length);
	// pi baru memasangnya saat giliran mulai, jadi sebelum itu belum ada di promptnya.
	const own = o.instructions.length;
	add("instructions", own);
	add("rules", session.systemPrompt.length - files - skills - o.memory.length - (session.systemPrompt.includes(o.instructions) ? own : 0));
	for (const t of session.agent.state.tools) add(t.name.startsWith("mcp__") ? "mcp" : "tools", t.name.length + (t.description?.length ?? 0) + JSON.stringify(t.parameters ?? {}).length);
	const largest: { tool: string; what: string; tokens: number }[] = [];
	const calls = new Map<string, any>();
	let images = 0;
	const text = (content: unknown): number => {
		if (typeof content === "string") return content.length;
		let n = 0;
		for (const c of Array.isArray(content) ? content : []) if (c.type === "text") n += c.text.length;
		else if (c.type === "image") images++;
		return n;
	};
	for (const m of session.messages as any[]) {
		if (m.role === "user") add("user", text(m.content));
		else if (m.role === "assistant")
			for (const c of m.content) {
				if (c.type === "text") add("answers", c.text.length);
				else if (c.type === "thinking") add("thinking", c.thinking?.length ?? 0);
				else if (c.type === "toolCall") {
					calls.set(c.id, c);
					add("calls", c.name.length + JSON.stringify(c.arguments ?? {}).length);
				}
			}
		else if (m.role === "toolResult") {
			const n = text(m.content);
			add("results", n);
			const a = calls.get(m.toolCallId)?.arguments ?? {};
			largest.push({ tool: m.toolName, what: String(a.path ?? a.command ?? a.pattern ?? a.url ?? a.title ?? ""), tokens: tokensOf(n) });
		} else if (m.role === "bashExecution") m.excludeFromContext || add("results", (m.output?.length ?? 0) + (m.command?.length ?? 0));
		else if (m.role === "compactionSummary" || m.role === "branchSummary") add("summary", m.summary?.length ?? 0);
		else add("other", text(m.content));
	}
	const parts = [...sum].map(([kind, chars]) => ({ kind, tokens: tokensOf(chars) }));
	if (images) parts.push({ kind: "images", tokens: images * IMAGE_TOKENS });
	parts.sort((a, b) => b.tokens - a.tokens);
	const guess = parts.reduce((n, p) => n + p.tokens, 0);
	const total = o.measured || guess;
	const price = (cached: boolean) => estimate(o.book, o.model, { input: cached ? 0 : total, cacheRead: cached ? total : 0, cacheWrite: 0, output: 0 });
	const [warm, cold] = [price(true), price(false)];
	return {
		parts,
		total,
		measured: o.measured > 0,
		window: o.window,
		compactAt: o.compactAt,
		model: o.model,
		carry: warm && cold ? { cached: warm.credits, fresh: cold.credits, floored: warm.floored } : null,
		largest: largest.sort((a, b) => b.tokens - a.tokens).slice(0, 3).filter((l) => l.tokens >= 1_000),
	};
}
