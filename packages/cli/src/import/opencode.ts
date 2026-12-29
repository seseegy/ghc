/** Impor chat OpenCode (`opencode session export`) menjadi berkas sesi pi JSONL versi 3. */

import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { serialize, sessionPath, writeSessionFile, type Entry, type Session, type SessionHeader } from "@griphub-code/link";

export type OpenCodeImportErrorCode = "invalid" | "sanitized" | "empty" | "exists" | "old";

export class OpenCodeImportError extends Error {
	readonly code: OpenCodeImportErrorCode;
	constructor(code: OpenCodeImportErrorCode, message: string) {
		super(message);
		this.name = "OpenCodeImportError";
		this.code = code;
	}
}

export interface OpenCodeImportOptions {
	/** Folder proyek tujuan. Bawaannya folder dari export OpenCode. */
	cwd?: string;
	/** Hanya ambil N pesan percakapan terakhir. */
	last?: number;
	/** Sertakan blok berpikir; bawaannya true. */
	reasoning?: boolean;
	/** Batas ukuran satu hasil tool, dalam byte. 0 berarti tanpa batas. */
	maxToolOutput?: number;
	/** Waktu pengganti untuk data yang tidak punya cap waktu (berguna untuk tes). */
	now?: Date;
}

export interface OpenCodeImportStats {
	totalMessages: number;
	selectedMessages: number;
	entries: number;
	userMessages: number;
	assistantMessages: number;
	toolCalls: number;
	toolResults: number;
	syntheticMessages: number;
	compactions: number;
	compactionSummaries: number;
	images: number;
	filesWithheld: number;
	droppedReasoning: number;
	truncatedToolOutputs: number;
	synthesizedToolResults: number;
	skippedEmpty: number;
	skippedCompaction: number;
	skippedMessages: Record<string, number>;
	skippedBlocks: Record<string, number>;
}

export interface ConvertedOpenCodeSession {
	session: Session;
	source: { id: string; title: string | null; directory: string | null };
	cwd: string;
	stats: OpenCodeImportStats;
}

const LEVELS = new Set(["off", "low", "medium", "high", "max"]);
const COUNTED = new Set(["user", "assistant", "synthetic", "compaction"]);
const TOOL_NAMES: Record<string, string> = { shell: "bash" };
const SESSION_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const REDACTED_FIELD = /^\[redacted:(?:session-title|session-directory|text|reasoning|reasoning-native|tool-input|tool-output|summary):[A-Za-z0-9_.-]+\]$/;

const isRedactedField = (v: unknown): boolean => typeof v === "string" && REDACTED_FIELD.test(v.trim());

function isSanitizedExport(info: Record<string, any>, messages: unknown[]): boolean {
	if (isRedactedField(info.title)) return true;
	if (isRecord(info.location) && isRedactedField(info.location.directory)) return true;
	for (const m of messages) {
		if (!isRecord(m)) continue;
		if (isRedactedField(m.text) || isRedactedField(m.summary)) return true;
		if (!Array.isArray(m.content)) continue;
		for (const block of m.content) {
			if (!isRecord(block)) continue;
			if (isRedactedField(block.text)) return true;
			if (!isRecord(block.state)) continue;
			if (isRecord(block.state.input) && typeof block.state.input.redacted === "string" && /^tool-input:[A-Za-z0-9_.-]+$/.test(block.state.input.redacted)) return true;
			if (Array.isArray(block.state.content)) for (const item of block.state.content) if (isRecord(item) && isRedactedField(item.text)) return true;
			if (isRecord(block.state.error) && isRedactedField(block.state.error.message)) return true;
		}
	}
	return false;
}

const isRecord = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonNeg = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

function timeOf(v: unknown): number | undefined {
	if (typeof v === "number" && Number.isFinite(v)) return v;
	if (typeof v === "string" && v.trim()) {
		const n = Number(v);
		if (Number.isFinite(n)) return n;
		const parsed = Date.parse(v);
		if (Number.isFinite(parsed)) return parsed;
	}
	return undefined;
}

function errorMessageOf(v: unknown): string | null {
	if (typeof v === "string" && v.trim()) return v.trim();
	if (isRecord(v) && typeof v.message === "string" && v.message.trim()) return v.message.trim();
	if (v !== undefined && v !== null) {
		try {
			return JSON.stringify(v);
		} catch {
			return String(v);
		}
	}
	return null;
}

/** Folder asal yang tercatat di export OpenCode, tanpa memvalidasi seluruh isinya. */
export function sourceDirectory(raw: unknown): string | null {
	if (!isRecord(raw) || !isRecord(raw.info) || !isRecord(raw.info.location)) return null;
	const d = raw.info.location.directory;
	return typeof d === "string" && d.trim() ? d.trim() : null;
}

function selectMessages(messages: unknown[], last: number | undefined): { selected: unknown[]; total: number } {
	if (last === undefined) return { selected: messages, total: messages.length };
	let count = 0;
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (!isRecord(m) || typeof m.type !== "string" || !COUNTED.has(m.type)) continue;
		count++;
		if (count >= last) return { selected: messages.slice(i), total: messages.length };
	}
	return { selected: messages, total: messages.length };
}

function cutText(text: string, maxBytes: number): { text: string; cut: boolean } {
	if (!maxBytes) return { text, cut: false };
	const size = Buffer.byteLength(text);
	if (size <= maxBytes) return { text, cut: false };
	const omitted = Math.max(0, size - maxBytes);
	const note = `\n[... output cut: ${omitted} bytes omitted ...]\n`;
	const buf = Buffer.from(text, "utf8");
	const budget = maxBytes - Buffer.byteLength(note);
	if (budget <= 0) return { text: buf.subarray(0, maxBytes).toString("utf8").replace(/\uFFFD+$/u, ""), cut: true };
	const half = Math.floor(budget / 2);
	const head = buf.subarray(0, half).toString("utf8").replace(/\uFFFD+$/u, "");
	const tail = buf.subarray(buf.length - (budget - half)).toString("utf8").replace(/^\uFFFD+/u, "");
	return { text: `${head}${note}${tail}`, cut: true };
}

function usageOf(tokens: unknown) {
	const t = isRecord(tokens) ? tokens : {};
	const input = nonNeg(t.input);
	const output = nonNeg(t.output);
	const cache = isRecord(t.cache) ? t.cache : {};
	const cacheRead = nonNeg(cache.read);
	const cacheWrite = nonNeg(cache.write);
	const reasoning = typeof t.reasoning === "number" && Number.isFinite(t.reasoning) && t.reasoning >= 0 ? t.reasoning : undefined;
	return {
		input,
		output,
		cacheRead,
		cacheWrite,
		...(reasoning !== undefined && { reasoning }),
		totalTokens: input + output + cacheRead + cacheWrite,
		// Biaya OpenCode dalam dolar penyedia bukan kredit GripHub, jadi tidak pernah dihitung sebagai kredit.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

/** Alamat berkas memakai nama yang sama dengan tool di sini, supaya judul langkahnya menyebut berkasnya. */
function argsOf(input: unknown): Record<string, unknown> {
	if (!isRecord(input)) return {};
	const { filePath, ...rest } = input;
	return typeof filePath === "string" && rest.path === undefined ? { path: filePath, ...rest } : input;
}

function textBlocks(content: unknown, maxBytes: number): { blocks: any[]; truncated: number; withText: boolean } {
	const blocks: any[] = [];
	let truncated = 0;
	let withText = false;
	if (!Array.isArray(content)) return { blocks, truncated, withText };
	for (const item of content) {
		if (!isRecord(item)) continue;
		if (item.type === "text" && typeof item.text === "string") {
			const cut = cutText(item.text, maxBytes);
			if (cut.cut) truncated++;
			blocks.push({ type: "text", text: cut.text });
			withText = true;
		} else if (item.type === "image" && typeof item.data === "string" && item.data) {
			const mime = typeof item.mime === "string" ? item.mime : typeof item.mimeType === "string" ? item.mimeType : "image/png";
			blocks.push({ type: "image", data: item.data, mimeType: mime });
		} else if (typeof item.text === "string") {
			const cut = cutText(item.text, maxBytes);
			if (cut.cut) truncated++;
			blocks.push({ type: "text", text: cut.text });
			withText = true;
		}
	}
	return { blocks, truncated, withText };
}

function toolPair(
	c: Record<string, any>,
	message: Record<string, any>,
	index: number,
	blockIndex: number,
	stats: OpenCodeImportStats,
	toolIds: Set<string>,
	maxBytes: number,
	fallbackMs: number,
): { call: any; result: { message: any; rawMs: number } } {
	const state = isRecord(c.state) ? c.state : {};
	const meta = isRecord(state.metadata) ? state.metadata : null;
	const exit = meta && typeof meta.exit === "number" && Number.isFinite(meta.exit) ? meta.exit : undefined;
	const rawName = typeof c.name === "string" && c.name ? c.name : "tool";
	const name = TOOL_NAMES[rawName] ?? rawName;
	const rawId = typeof c.id === "string" && c.id.trim() ? c.id.trim() : "";
	let id = rawId;
	if (!id || toolIds.has(id)) id = `oc_tool_${index}_${blockIndex}`;
	toolIds.add(id);
	const args = argsOf(state.input);
	const call = { type: "toolCall", id, name, arguments: args };
	stats.toolCalls++;

	const status = typeof state.status === "string" ? state.status : "";
	const content = textBlocks(state.content, maxBytes);
	stats.truncatedToolOutputs += content.truncated;
	const blocks = content.blocks;
	const errorText = errorMessageOf(state.error);
	if (errorText && !content.withText) blocks.push({ type: "text", text: cutText(errorText, maxBytes).text });
	let isError = status === "error" || (exit !== undefined && exit !== 0);
	if (!blocks.length) {
		if (status === "completed") {
			blocks.push({ type: "text", text: "(no output)" });
		} else {
			blocks.push({ type: "text", text: "(tool result not recorded in OpenCode; the tool may have been interrupted)" });
			isError = true;
			stats.synthesizedToolResults++;
		}
	}
	const toolTime = isRecord(c.time) ? c.time : {};
	const started = timeOf(toolTime.ran) ?? timeOf(toolTime.created) ?? timeOf(message.time?.created);
	const ended = timeOf(toolTime.completed) ?? timeOf(message.time?.completed) ?? timeOf(message.time?.created);
	const duration = started !== undefined && ended !== undefined && ended >= started ? ended - started : undefined;
	// `metadata` milik OpenCode bebas bentuknya. Hanya yang dikenal layar di sini yang ikut: nama yang sama dengan isi lain
	// (`diff`, `sources`, `matches`) pernah membuat chatnya tidak bisa dibuka.
	const details: Record<string, unknown> = {};
	if (name === "edit" && meta && typeof meta.diff === "string") details.diff = meta.diff.replace(/^(?:Index: .*|=+|--- .*|\+\+\+ .*)\n/gm, "");
	if (exit !== undefined) details.code = exit;
	if (duration !== undefined) details.ms = Math.round(duration);
	const rawMs = timeOf(toolTime.completed) ?? timeOf(toolTime.ran) ?? timeOf(toolTime.created) ?? fallbackMs;
	const result = {
		role: "toolResult",
		toolCallId: id,
		toolName: name,
		content: blocks,
		...(Object.keys(details).length && { details }),
		isError,
		timestamp: rawMs,
	};
	stats.toolResults++;
	return { call, result: { message: result, rawMs } };
}

/** Mengubah JSON hasil `opencode session export` menjadi sesi pi JSONL v3. */
export function convertOpenCodeSession(raw: unknown, options: OpenCodeImportOptions = {}): ConvertedOpenCodeSession {
	if (options.last !== undefined && (!Number.isInteger(options.last) || options.last < 1)) throw new OpenCodeImportError("invalid", "--last must be a positive integer");
	if (options.maxToolOutput !== undefined && (!Number.isFinite(options.maxToolOutput) || options.maxToolOutput < 0)) throw new OpenCodeImportError("invalid", "--max-tool-output must be a positive number");
	if (!isRecord(raw) || !isRecord(raw.info) || !Array.isArray(raw.messages)) throw new OpenCodeImportError("invalid", "not an OpenCode session export");
	const info = raw.info;
	const sourceId = typeof info.id === "string" ? info.id.trim() : "";
	if (!sourceId) throw new OpenCodeImportError("invalid", "the OpenCode export has no session id");
	const rawMessages = raw.messages as unknown[];
	if (isSanitizedExport(info, rawMessages)) throw new OpenCodeImportError("sanitized", "this export is sanitized; export without --sanitize");
	if (!rawMessages.length) throw new OpenCodeImportError("empty", "the OpenCode session has no messages");
	// OpenCode 1 menulis `{ info: { role }, parts }` untuk setiap pesan. Tanpa ini semuanya dilewati dan sesinya disebut kosong.
	if (rawMessages.every((m) => isRecord(m) && isRecord(m.info) && Array.isArray(m.parts))) throw new OpenCodeImportError("old", "this export comes from OpenCode 1");

	const { selected, total } = selectMessages(rawMessages, options.last);
	const directory = sourceDirectory(raw);
	const cwd = options.cwd?.trim() || directory || "/";
	const sessionId = SESSION_ID.test(sourceId) ? sourceId : `oc-${createHash("sha256").update(sourceId).digest("hex").slice(0, 16)}`;
	const title = typeof info.title === "string" && info.title.trim() ? info.title.trim() : null;
	const nowMs = options.now && Number.isFinite(options.now.getTime()) ? options.now.getTime() : Date.now();
	const infoTime = isRecord(info.time) ? info.time : {};
	const firstMessageMs = selected.map((m) => (isRecord(m) && isRecord(m.time) ? timeOf(m.time.created) : undefined)).find((v): v is number => v !== undefined);
	const headerMs = timeOf(infoTime.created) ?? timeOf(infoTime.updated) ?? firstMessageMs ?? nowMs;
	const header: SessionHeader = { type: "session", version: 3, id: sessionId, timestamp: new Date(headerMs).toISOString(), cwd };
	const entries: Entry[] = [];
	const usedIds = new Set<string>();
	const rawIds = new Set<string>();
	const sourceEntry = new Map<string, string>();
	let parentId: string | null = null;
	let lastMs = headerMs;
	const modelState: { current: { provider: string; modelId: string } | null; thinking: string | null } = { current: null, thinking: null };
	const toolIds = new Set<string>();
	const maxBytes = Math.max(0, Math.floor(options.maxToolOutput ?? 0));
	const stats: OpenCodeImportStats = {
		totalMessages: total,
		selectedMessages: selected.length,
		entries: 0,
		userMessages: 0,
		assistantMessages: 0,
		toolCalls: 0,
		toolResults: 0,
		syntheticMessages: 0,
		compactions: 0,
		compactionSummaries: 0,
		images: 0,
		filesWithheld: 0,
		droppedReasoning: 0,
		truncatedToolOutputs: 0,
		synthesizedToolResults: 0,
		skippedEmpty: 0,
		skippedCompaction: 0,
		skippedMessages: {},
		skippedBlocks: {},
	};

	const newId = (key: string): string => {
		const hash = createHash("sha256").update(key).digest("hex").slice(0, 12);
		let id = `oc${hash}`;
		for (let n = 1; usedIds.has(id); n++) id = `oc${hash}-${n}`;
		usedIds.add(id);
		return id;
	};
	const add = (key: string, body: Record<string, unknown>, rawMs?: number): string => {
		const id = newId(key);
		const tsMs = rawMs ?? lastMs;
		if (rawMs !== undefined) lastMs = rawMs;
		const entry = { ...body, id, parentId, timestamp: new Date(tsMs).toISOString() } as Entry;
		entries.push(entry);
		parentId = id;
		return id;
	};
	const noteModel = (modelValue: unknown, rawMs?: number): void => {
		if (!isRecord(modelValue)) return;
		const provider = typeof modelValue.providerID === "string" && modelValue.providerID ? modelValue.providerID : typeof modelValue.provider === "string" && modelValue.provider ? modelValue.provider : "";
		const modelId = typeof modelValue.id === "string" && modelValue.id ? modelValue.id : "";
		if (!provider && !modelId) return;
		const next = { provider: provider || "opencode", modelId: modelId || "unknown" };
		if (!modelState.current || modelState.current.provider !== next.provider || modelState.current.modelId !== next.modelId) {
			add(`model:${next.provider}/${next.modelId}`, { type: "model_change", provider: next.provider, modelId: next.modelId }, rawMs);
			modelState.current = next;
		}
		const variant = typeof modelValue.variant === "string" && LEVELS.has(modelValue.variant) ? modelValue.variant : null;
		if (variant && variant !== modelState.thinking) {
			add(`thinking:${variant}`, { type: "thinking_level_change", thinkingLevel: variant }, rawMs);
			modelState.thinking = variant;
		}
	};

	for (const [index, rawMessage] of selected.entries()) {
		if (!isRecord(rawMessage) || typeof rawMessage.type !== "string") {
			stats.skippedMessages.invalid = (stats.skippedMessages.invalid ?? 0) + 1;
			continue;
		}
		const m = rawMessage;
		const type = m.type;
		const rawId = typeof m.id === "string" && m.id.trim() ? m.id.trim() : "";
		let keyBase = rawId || `idx-${index}`;
		if (rawId && rawIds.has(rawId)) keyBase = `${rawId}#${index}`;
		if (rawId) rawIds.add(rawId);
		const createdMs = isRecord(m.time) ? timeOf(m.time.created) : undefined;

		if (type === "idle") continue;
		if (type === "model-switched") {
			noteModel(m.model, createdMs);
			continue;
		}

		if (type === "user") {
			const blocks: any[] = [];
			const text = typeof m.text === "string" ? m.text : "";
			if (text) blocks.push({ type: "text", text });
			const files = Array.isArray(m.files) ? m.files : [];
			for (const f of files) {
				if (!isRecord(f)) continue;
				const mime = typeof f.mime === "string" ? f.mime : typeof f.mimeType === "string" ? f.mimeType : "application/octet-stream";
				const data = typeof f.data === "string" ? f.data : "";
				if (mime.toLowerCase().startsWith("image/") && data) {
					blocks.push({ type: "image", data, mimeType: mime });
					stats.images++;
				} else {
					const size = data ? Math.floor((data.length * 3) / 4) : 0;
					blocks.push({ type: "text", text: `[Attached file from OpenCode: ${mime}${size ? `, about ${size} bytes` : ""}; content not included]` });
					stats.filesWithheld++;
				}
			}
			if (!blocks.length) {
				stats.skippedEmpty++;
				continue;
			}
			const messageTimestamp = createdMs ?? lastMs;
			const entryId = add(`user:${keyBase}`, { type: "message", message: { role: "user", content: blocks, timestamp: messageTimestamp } }, createdMs);
			if (rawId && !sourceEntry.has(rawId)) sourceEntry.set(rawId, entryId);
			stats.userMessages++;
			continue;
		}

		if (type === "assistant") {
			const model = isRecord(m.model) ? m.model : null;
			if (model) noteModel(model, createdMs);
			const provider = model && typeof model.providerID === "string" && model.providerID ? model.providerID : model && typeof model.provider === "string" && model.provider ? model.provider : modelState.current?.provider ?? "opencode";
			const modelId = model && typeof model.id === "string" && model.id ? model.id : modelState.current?.modelId ?? "unknown";
			const variant = model && typeof model.variant === "string" && LEVELS.has(model.variant) ? model.variant : null;
			const content: any[] = [];
			const results: { message: any; rawMs: number }[] = [];
			let hasTool = false;
			const rawBlocks = Array.isArray(m.content) ? m.content : [];
			for (const [blockIndex, block] of rawBlocks.entries()) {
				if (!isRecord(block) || typeof block.type !== "string") {
					stats.skippedBlocks.invalid = (stats.skippedBlocks.invalid ?? 0) + 1;
					continue;
				}
				if (block.type === "reasoning") {
					const thinking = typeof block.text === "string" ? block.text : "";
					if (!thinking.trim()) continue;
					if (options.reasoning === false) {
						stats.droppedReasoning++;
						continue;
					}
					content.push({ type: "thinking", thinking });
				} else if (block.type === "text") {
					const text = typeof block.text === "string" ? block.text : "";
					if (text) content.push({ type: "text", text });
				} else if (block.type === "tool") {
					const pair = toolPair(block, m, index, blockIndex, stats, toolIds, maxBytes, createdMs ?? lastMs);
					content.push(pair.call);
					results.push(pair.result);
					hasTool = true;
				} else {
					stats.skippedBlocks[block.type] = (stats.skippedBlocks[block.type] ?? 0) + 1;
				}
			}
			const finish = typeof m.finish === "string" ? m.finish : "";
			const errorMessage = errorMessageOf(m.error);
			const stopReason = errorMessage || finish === "error" ? "error" : finish === "aborted" ? "aborted" : finish === "length" ? "length" : finish === "tool-calls" || finish === "tool_calls" ? "toolUse" : finish === "stop" ? "stop" : hasTool ? "toolUse" : "stop";
			const rawTime = isRecord(m.time) ? m.time : {};
			const started = timeOf(rawTime.created);
			const ended = timeOf(rawTime.completed);
			const durationMs = started !== undefined && ended !== undefined && ended >= started ? Math.round(ended - started) : undefined;
			const messageTimestamp = started ?? createdMs ?? lastMs;
			const message: Record<string, unknown> = {
				role: "assistant",
				content,
				api: "openai-completions",
				provider,
				model: modelId,
				usage: usageOf(m.tokens),
				stopReason,
				timestamp: messageTimestamp,
				...(rawId && { responseId: rawId }),
				...(typeof m.rawFinish === "string" && { rawStopReason: m.rawFinish }),
				...(durationMs !== undefined && { durationMs }),
				...(variant && { thinkingLevel: variant }),
				...(errorMessage && { errorMessage }),
			};
			const entryId = add(`assistant:${keyBase}`, { type: "message", message }, started ?? createdMs);
			if (rawId && !sourceEntry.has(rawId)) sourceEntry.set(rawId, entryId);
			stats.assistantMessages++;
			for (const result of results) add(`toolResult:${keyBase}:${result.message.toolCallId}`, { type: "message", message: result.message }, result.rawMs);
			continue;
		}

		if (type === "synthetic") {
			const text = typeof m.text === "string" ? m.text : "";
			if (!text.trim()) {
				stats.skippedEmpty++;
				continue;
			}
			const details = isRecord(m.metadata) ? m.metadata : undefined;
			const entryId = add(`synthetic:${keyBase}`, { type: "custom_message", customType: "opencode.synthetic", content: text, display: false, ...(details && { details }) }, createdMs);
			if (rawId && !sourceEntry.has(rawId)) sourceEntry.set(rawId, entryId);
			stats.syntheticMessages++;
			continue;
		}

		if (type === "compaction") {
			const summary = typeof m.summary === "string" ? m.summary.trim() : "";
			const status = typeof m.status === "string" ? m.status : "";
			if (!summary || status === "failed" || status === "error") {
				stats.skippedCompaction++;
				continue;
			}
			const keepID = isRecord(m.metadata) && typeof m.metadata.keepID === "string" ? m.metadata.keepID : "";
			const kept = keepID ? sourceEntry.get(keepID) : undefined;
			if (kept) {
				let tokensBefore = 0;
				for (let i = index - 1; i >= 0; i--) {
					const prev = selected[i];
					if (!isRecord(prev) || prev.type !== "assistant") continue;
					const t = isRecord(prev.tokens) ? prev.tokens : null;
					if (!t) continue;
					const cache = isRecord(t.cache) ? t.cache : {};
					const estimate = nonNeg(t.input) + nonNeg(t.output) + nonNeg(cache.read) + nonNeg(cache.write);
					if (estimate > 0) {
						tokensBefore = estimate;
						break;
					}
				}
				add(`compaction:${keyBase}`, { type: "compaction", summary, firstKeptEntryId: kept, tokensBefore }, createdMs);
			} else {
				const wrapped = `The conversation history before this point was compacted into the following summary:\n\n<summary>\n${summary}\n</summary>`;
				add(`compaction-summary:${keyBase}`, { type: "custom_message", customType: "opencode.compaction", content: wrapped, display: false }, createdMs);
				stats.compactionSummaries++;
			}
			stats.compactions++;
			continue;
		}

		stats.skippedMessages[type || "unknown"] = (stats.skippedMessages[type || "unknown"] ?? 0) + 1;
	}

	const updatedMs = isRecord(info.time) ? timeOf(info.time.updated) : undefined;
	if (title) add("session-info", { type: "session_info", name: title }, updatedMs ?? lastMs);
	if (!entries.some((e) => e.type === "message" || e.type === "custom_message" || e.type === "compaction")) throw new OpenCodeImportError("empty", "no conversation messages to import");
	stats.entries = entries.length;
	return { session: { header, entries }, source: { id: sourceId, title, directory }, cwd, stats };
}

export const openCodeSessionPath = (agentDir: string, converted: ConvertedOpenCodeSession): string => sessionPath(agentDir, converted.session);

/** Berkas sesi dengan id OpenCode yang sama sudah ada, di folder mana pun. */
export function existingOpenCodeSession(agentDir: string, converted: ConvertedOpenCodeSession): string | null {
	const target = openCodeSessionPath(agentDir, converted);
	if (existsSync(target)) return target;
	const root = join(agentDir, "sessions");
	const suffix = `_${converted.session.header.id}.jsonl`;
	try {
		for (const folder of readdirSync(root, { withFileTypes: true })) {
			if (!folder.isDirectory()) continue;
			const dir = join(root, folder.name);
			for (const name of readdirSync(dir)) if (name.endsWith(suffix)) return join(dir, name);
		}
	} catch {
		// Folder belum ada berarti belum ada sesi yang bentrok.
	}
	return null;
}

/** Menulis berkas sesi baru tanpa menimpa impor sebelumnya. */
export function saveOpenCodeSession(agentDir: string, converted: ConvertedOpenCodeSession): { path: string; bytes: number } {
	const path = openCodeSessionPath(agentDir, converted);
	const existing = existingOpenCodeSession(agentDir, converted);
	if (existing) throw new OpenCodeImportError("exists", existing);
	const content = serialize(converted.session);
	try {
		writeSessionFile(path, content);
	} catch (e) {
		if ((e as NodeJS.ErrnoException)?.code === "EEXIST") throw new OpenCodeImportError("exists", path);
		throw e;
	}
	return { path, bytes: Buffer.byteLength(content) };
}
