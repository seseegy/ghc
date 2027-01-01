/** Server MCP: menyambungkan, mendaftarkan tool-nya ke agent, dan menjaga supaya server yang rusak tidak menahan chat. */

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { describeMcp, expandVariables, headTail, isObject, type McpEntry, mcpEnv, mcpToolKey, plainText, readMcpFile, untrusted } from "@griphub-code/core";

type Mcp = typeof import("@earendil-works/pi-mcp");
type Client = import("@earendil-works/pi-mcp").McpClient;
type RemoteTool = import("@earendil-works/pi-mcp").Tool;
type Tool = ToolDefinition<any, any, any>;

const CONNECT_MS = 20_000;
/** Setiap tool ikut terkirim di setiap permintaan. */
export const MAX_MCP_TOOLS = 1_000;

/**
 * Satu panggilan boleh selama apa pun; yang menghentikannya tombol berhenti, atau `timeout` milik server itu. `fetch` bawaan
 * Node memutus sendiri setelah 5 menit tanpa jawaban, jadi batas itu dimatikan untuk server HTTP. Kelasnya hanya bisa
 * diambil dari yang sedang dipakai; bila tidak ada, batas bawaannya tetap berlaku.
 */
function patientFetch(): typeof fetch {
	let dispatcher: unknown;
	return async (input, init) => {
		if (!dispatcher) {
			const now = (globalThis as any)[Symbol.for("undici.globalDispatcher.1")];
			if (now) dispatcher = new now.constructor({ headersTimeout: 0, bodyTimeout: 0 });
		}
		return fetch(input, { ...init, ...(dispatcher ? { dispatcher } : {}) } as RequestInit);
	};
}

export type McpState = "off" | "connecting" | "ready" | "failed" | "needs_login";

export interface McpTool {
	/** Nama untuk model, `mcp__server__tool`. */
	id: string;
	remote: RemoteTool;
	key: string;
}

export interface McpServer {
	entry: McpEntry;
	state: McpState;
	problem: string;
	tools: McpTool[];
	client: Client | null;
	connecting: Promise<void> | null;
}

export interface McpHost {
	env: () => NodeJS.ProcessEnv;
	project: string;
	outputDir: () => string;
	saveOutput: (dir: string, text: string) => string;
	/** Daftar tool berubah: daftarkan ulang ke chat yang terbuka. */
	changed: () => void;
	log: (where: string, what: unknown) => void;
	/** Paling lama satu panggilan ditunggu sekarang; null: tanpa batas. */
	patience: () => number | null;
	/** Server ini tidak menjawab selama itu. */
	stalled: (server: string) => void;
}

export class McpManager {
	private readonly h: McpHost;
	readonly servers = new Map<string, McpServer>();
	readonly problems: { file: string; problem: string }[] = [];
	private mcp: Mcp | null = null;
	private closed = false;

	constructor(h: McpHost, files: { file: string; origin: "user" | "project" }[]) {
		this.h = h;
		for (const f of files) {
			const r = readMcpFile(f.file, f.origin);
			if (r.problem) this.problems.push({ file: f.file, problem: r.problem });
			// Nama yang sama: milik pengguna menang, supaya repo tidak bisa menggantikan server yang sudah dikenal.
			for (const entry of r.entries) if (!this.servers.has(entry.name)) this.servers.set(entry.name, { entry, state: entry.raw.enabled === false ? "off" : "connecting", problem: "", tools: [], client: null, connecting: null });
		}
	}

	/** Menyambungkan semua yang menyala, bersamaan. Selesai setelah semuanya jadi atau gagal. */
	async start(done: (s: McpServer) => void = () => {}): Promise<void> {
		await Promise.all([...this.servers.values()].filter((s) => s.state === "connecting").map((s) => this.connect(s).then(() => done(s))));
	}

	connect(s: McpServer): Promise<void> {
		return (s.connecting ??= this.open(s).finally(() => (s.connecting = null)));
	}

	private async open(s: McpServer): Promise<void> {
		s.state = "connecting";
		s.problem = "";
		this.h.changed();
		await s.client?.close().catch(() => {});
		s.client = null;
		const mcp = (this.mcp ??= await import("@earendil-works/pi-mcp"));
		let stderr = () => "";
		try {
			const v = mcp.validateMcpServerConfig(s.entry.name, s.entry.raw);
			if (v.kind === "invalid") throw new Error(v.error);
			const env = this.h.env();
			const missing: string[] = [];
			const fill = (x: string) => {
				const e = expandVariables(x, env);
				missing.push(...e.missing);
				return e.value;
			};
			let transport: import("@earendil-works/pi-mcp").McpTransport;
			if (v.kind === "stdio") {
				const passed = mcpEnv(s.entry.raw, env);
				missing.push(...passed.missing);
				const t = new mcp.StdioTransport({ command: fill(v.config.command), args: (v.config.args ?? []).map(fill), cwd: v.config.cwd ?? this.h.project, env: passed.env, inheritEnv: false, stderr: "pipe", maxStderrBytes: 16_384 });
				stderr = () => t.stderr;
				transport = t;
			} else {
				const url = fill(v.config.url);
				const local = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url);
				if (!url.startsWith("https://") && !local) throw new Error("only https, or http on this machine");
				transport = new mcp.StreamableHttpTransport({ url, fetch: patientFetch(), headers: Object.fromEntries(Object.entries(v.config.headers ?? {}).map(([k, x]) => [k, fill(x)])) } as any);
			}
			if (missing.length) throw new Error(`missing environment variables: ${[...new Set(missing)].join(", ")}`);
			const client = new mcp.McpClient({ name: "griphub-code", version: "1", connectTimeoutMs: CONNECT_MS, requestTimeoutMs: (v.config.timeout ?? 0) > 0 ? v.config.timeout! : Number.POSITIVE_INFINITY });
			client.onError((e) => this.h.log(`mcp ${s.entry.name}`, e));
			await Promise.race([client.connect(transport), late(CONNECT_MS + 1_000)]).catch(async (e) => {
				await Promise.resolve(transport.close()).catch(() => {});
				throw e;
			});
			if (this.closed) return void (await client.close());
			s.client = client;
			client.onClose(() => {
				if (s.client !== client || this.closed) return;
				s.client = null;
				s.state = "failed";
				s.problem = "the server stopped";
				this.h.changed();
			});
			client.onNotification("notifications/tools/list_changed", () => void this.list(s, mcp).catch((e) => this.h.log("mcp", e)));
			await this.list(s, mcp);
			s.state = "ready";
		} catch (e) {
			const said = plainText(stderr()).trim().split("\n").at(-1)?.slice(0, 200) ?? "";
			const auth = (e as Error).name === "McpAuthRequiredError";
			s.state = auth ? "needs_login" : "failed";
			s.problem = auth ? "" : plainText(`${(e as Error).message}${said ? ` (${said})` : ""}`).slice(0, 400);
			s.tools = [];
			this.h.log(`mcp ${s.entry.name}`, e);
		}
		this.h.changed();
	}

	private async list(s: McpServer, mcp: Mcp): Promise<void> {
		const taken = new Set([...this.servers.values()].filter((x) => x !== s).flatMap((x) => x.tools.map((t) => t.id)));
		const remote = await s.client!.listTools({ timeoutMs: CONNECT_MS });
		s.tools = remote
			.filter((t) => typeof t?.name === "string" && mcp.isMcpInputSchemaDeclarable(t.inputSchema ?? {}))
			.map((t) => {
				const id = mcp.createMcpToolName(s.entry.name, t.name, (n) => taken.has(n));
				taken.add(id);
				return { id, remote: t, key: mcpToolKey(s.entry, t) };
			});
		this.h.changed();
	}

	find(id: string): { server: McpServer; tool: McpTool } | null {
		for (const server of this.servers.values()) for (const tool of server.tools) if (tool.id === id) return { server, tool };
		return null;
	}

	/** Tool yang ditawarkan ke model sekarang. */
	tools(): Tool[] {
		const all = [...this.servers.values()].filter((s) => s.state === "ready").flatMap((s) => s.tools.map((t) => ({ s, t })));
		return all.slice(0, MAX_MCP_TOOLS).map(({ s, t }) => ({
			name: t.id,
			label: t.id,
			description: plainText(`[MCP server ${s.entry.name}] ${t.remote.description ?? t.remote.name}`).slice(0, 1_500),
			parameters: this.mcp!.normalizeMcpInputSchema((t.remote.inputSchema ?? {}) as Record<string, unknown>) as any,
			execute: (_id: string, args: any, signal: AbortSignal | undefined) => this.call(t.id, args, signal),
		})) as Tool[];
	}

	private async call(id: string, args: unknown, signal: AbortSignal | undefined): Promise<any> {
		const fail = (message: string) => ({ content: [{ type: "text", text: message }], details: {}, isError: true });
		let hit = this.find(id);
		if (!hit) return fail("This MCP tool is no longer available.");
		// Server yang mati dicoba dihidupkan sekali; panggilannya sendiri tidak pernah diulang, karena bisa berefek dua kali.
		if (!hit.server.client) {
			await this.connect(hit.server);
			hit = this.find(id);
			if (!hit?.server.client) return fail("The MCP server stopped and could not be started again. Continue without it and tell the user.");
		}
		const { server, tool } = hit;
		const limit = this.h.patience();
		const late = new AbortController();
		const timer = limit === null ? undefined : setTimeout(() => late.abort(), limit);
		try {
			const asked = server.client!.callTool(tool.remote.name, isObject(args) ? (args as Record<string, unknown>) : {}, { signal: signal ? AbortSignal.any([signal, late.signal]) : late.signal });
			// Tidak bergantung pada klien MCP yang menghormati sinyalnya.
			const r = await Promise.race([asked, new Promise<never>((_r, no) => late.signal.addEventListener("abort", () => no(new Error("no answer")), { once: true }))]);
			const content = await this.mcp!.toMcpModelContent(server.entry.name, r);
			const text = plainText(content.filter((c) => c.type === "text").map((c: any) => c.text).join("\n"));
			let file: string | undefined;
			const cut = headTail(text, (lines) => `[... ${lines} lines left out. Full output: ${(file ??= this.h.saveOutput(this.h.outputDir(), text))} ...]`);
			const images = content.filter((c) => c.type === "image");
			return { content: [{ type: "text", text: untrusted(`mcp:${server.entry.name}`, cut.text || (images.length ? "(image)" : "(empty result)")) }, ...images], details: { server: server.entry.name, tool: tool.remote.name }, isError: r.isError === true };
		} catch (e) {
			if (signal?.aborted) return fail("Stopped by the user.");
			if (late.signal.aborted) {
				this.h.stalled(server.entry.name);
				return fail(`The MCP server ${server.entry.name} did not answer within ${Math.max(1, Math.round(limit! / 60_000))} minutes, so this automation stopped waiting. The call may or may not have taken effect. Do not call this server again: go on without it, and say at the end what was skipped.`);
			}
			return fail(`The MCP call failed: ${plainText((e as Error).message).slice(0, 400)}. It may or may not have taken effect; check before trying again.`);
		} finally {
			clearTimeout(timer);
		}
	}

	async close(): Promise<void> {
		this.closed = true;
		await Promise.allSettled([...this.servers.values()].map((s) => s.client?.close()));
	}

	async turnOff(s: McpServer): Promise<void> {
		const c = s.client;
		s.client = null;
		s.state = "off";
		s.tools = [];
		await c?.close().catch(() => {});
		this.h.changed();
	}
}

const late = (ms: number) => new Promise<never>((_r, fail) => setTimeout(() => fail(new Error("the server did not answer in time")), ms).unref());

export const mcpLabel = (e: McpEntry): string => describeMcp(e.raw);
