/**
 * Mesin agent langsung di proses tes, dengan router tiruan. Impor berkas ini sebelum yang lain: ia membelokkan jaringan
 * dan menaruh semua data di folder sementara.
 */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MOCK_KEY, type MockCall, type MockOptions, type MockReply, MockRouter } from "./mock-router.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ghc-mesin-")));
let answer: (call: MockCall, n: number) => MockReply = () => ({});
export const router = new MockRouter({ reply: (c, n) => answer(c, n), logDelayMs: 0 } satisfies MockOptions);
await router.start();
Object.assign(process.env, { MOCK_ORIGIN: router.origin, MOCK_BLOCKED: join(root, "blocked"), HOME: root, LANG: "C" });
await import("./redirect-router.mjs" as string);

const { Engine } = await import("../../packages/cli/src/agent/engine.ts");
const { loadPi } = await import("../../packages/cli/src/agent/pi.ts");
const { openServices } = await import("../../packages/cli/src/services.ts");
const { errorText, limitText, noModelText } = await import("../../packages/cli/src/messages.ts");
const { builtinKinds } = await import("../../packages/cli/src/kinds.ts");
type AgentKind = import("@griphub-code/core").AgentKind;
type EngineT = InstanceType<typeof Engine>;
type Host = import("../../packages/cli/src/agent/engine.ts").EngineHost;
export type Event = import("../../packages/cli/src/agent/engine.ts").EngineEvent;

let n = 0;

export interface Bangku {
	engine: EngineT;
	events: Event[];
	project: string;
	data: string;
	/** Menunggu sampai [ok] benar, atau gagal setelah 20 detik. */
	until: (what: string, ok: () => boolean) => Promise<void>;
	entries: () => any[];
	close: () => Promise<void>;
}

/** Aliran jawaban model untuk semua mesin di berkas tes ini. */
export const replies = (f: (call: MockCall, n: number) => MockReply): void => {
	let k = 0;
	answer = (c) => f(c, ++k);
};

export async function mesin(host: Partial<Host> = {}, o: { settings?: Record<string, unknown>; mode?: "ask_risky" | "ask_all" | "plan"; data?: string; project?: string; open?: string; limit?: { daily?: number; session?: number }; mcp?: string[]; mcpPatience?: number; kinds?: AgentKind[] } = {}): Promise<Bangku> {
	const data = o.data ?? join(root, `data${++n}`);
	const project = o.project ?? join(root, `proyek${n}`);
	mkdirSync(project, { recursive: true });
	process.env.GRIPHUB_CODE_HOME = data;
	process.env.GRIPHUB_API_KEY = MOCK_KEY;
	const services = openServices("id");
	await Promise.all([services.models.refresh(), services.account.refresh(0)]);
	const events: Event[] = [];
	const no = (what: string) => () => Promise.reject(new Error(`tidak diharapkan: ${what}`));
	const file = join(data, "mcp.json");
	if (o.mcp) writeFileSync(file, JSON.stringify({ mcpServers: { uji: { command: process.execPath, args: o.mcp, env: { MCP_LOG: join(root, "mcp.log") } } } }));
	const engine = new Engine({
		...(o.mcpPatience !== undefined && { mcpPatience: o.mcpPatience }),
		kinds: () => [...builtinKinds("id"), ...(o.kinds ?? [])],
		...(o.mcp && { mcpFiles: [{ file, origin: "user" as const }] }),
		project, services, mode: o.mode ?? "ask_risky", pace: 0, settleDelays: [0],
		settings: { ...services.settings, model: "gpt-5.6-luna", verify: false, sandbox: false, ...(o.limit?.daily !== undefined && { dailyLimit: o.limit.daily }), ...(o.limit?.session !== undefined && { sessionLimit: o.limit.session }), ...o.settings },
		host: {
			permission: no("permission"), budget: no("budget"), loop: no("loop"), plan: no("plan"), site: no("site"), mcp: no("mcp"), secret: no("secret"), vision: no("vision"), brake: no("brake"), remember: no("remember"), tests: no("tests"),
			errorText: (e, m) => errorText(e, m, "id"), limitText: (c) => limitText(c, "id"), noModelText: (r) => noModelText(r, "id"),
			...host,
			event: (e) => {
				events.push(e);
				host.event?.(e);
			},
		} as Host,
	});
	await engine.load(await loadPi(services.paths.agent));
	await engine.open(o.open ? { kind: "file", path: o.open } : { kind: "new" });
	return {
		engine, events, project, data,
		until: async (what, ok) => {
			const end = Date.now() + 20_000;
			while (!ok()) {
				if (Date.now() > end) throw new Error(`menunggu terlalu lama: ${what}`);
				await new Promise((r) => setTimeout(r, 5));
			}
		},
		entries: () => engine.session.sessionManager.getBranch() as any[],
		close: () => engine.dispose(),
	};
}

export async function selesai(): Promise<void> {
	await router.stop();
	rmSync(root, { recursive: true, force: true, maxRetries: 12, retryDelay: 100 });
}
