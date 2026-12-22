/**
 * Ekstensi GripHub untuk pi: penyedia model, penjaga izin, dan biaya.
 *
 * Kunci hanya ada di memori: di `RouterClient` dan di pendaftaran penyedia. pi menerimanya sebagai teks biasa di
 * `registerProvider`, sehingga tidak perlu environment, `models.json`, atau `auth.json`.
 */

import { homedir } from "node:os";
import type { BashSpawnContext, ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { type AccountService, checkTool, type Mode, type ModelInfo, type PolicyRule, ROUTER_ORIGIN, type Usage, type Verdict } from "@griphub-code/core";
import { matchRow, type PendingCost } from "./cost.ts";
import { PROVIDER, toPi } from "./models.ts";

/** Jenis catatan biaya nyata di riwayat chat. */
export const COST_ENTRY = "griphub.cost";

export interface CostEntry {
	v: 1;
	/** `timestamp` pesan jawaban yang ditagih. */
	message: number;
	model: string;
	/** Id permintaan di log router. */
	request: number;
	estimate: number | null;
	credits: number;
}

export interface AgentReport {
	denied: Verdict[];
	/** Jumlah permintaan berhasil yang sudah selesai. */
	requests: number;
	estimated: number;
	actual: number;
	/** Permintaan yang tarifnya belum diketahui. */
	unpriced: number;
	/** Permintaan yang sudah dicocokkan dengan log router. */
	settled: number;
	invalidKey: boolean;
	noCredits: boolean;
}

export const emptyReport = (): AgentReport => ({ denied: [], requests: 0, estimated: 0, actual: 0, unpriced: 0, settled: 0, invalidKey: false, noCredits: false });

export interface AgentOptions {
	key: string;
	models: ModelInfo[];
	account: AccountService;
	mode: Mode;
	rules: PolicyRule[];
	project: string;
	dataDir: string;
	/** Variabel yang disembunyikan dari pi dan dikembalikan untuk perintah pengguna. */
	hidden: NodeJS.ProcessEnv;
	report: AgentReport;
	/** Kalimat penolakan yang dibaca model. */
	explain: (v: Verdict) => string;
	createBashTool: (cwd: string, options: { spawnHook: (c: BashSpawnContext) => BashSpawnContext; exposeSessionEnvironment: boolean }) => ToolDefinition<any, any, any>;
	/** Jeda sebelum setiap percobaan membaca log router. */
	settleDelays?: number[];
}

/** pi mengartikan `$NAMA` dan awalan `!` di kunci; ini membuatnya terbaca apa adanya. */
export const literal = (key: string): string => key.replaceAll("$", "$$$$").replace(/^!/, "$!");

const usageFrom = (u: any): Usage => ({ input: u?.input ?? 0, output: u?.output ?? 0, cacheRead: u?.cacheRead ?? 0, cacheWrite: u?.cacheWrite ?? 0 });

export function griphubExtension(o: AgentOptions) {
	return (pi: ExtensionAPI): void => {
		pi.registerProvider(PROVIDER, {
			name: "GripHub",
			baseUrl: `${ROUTER_ORIGIN}/v1`,
			api: "openai-completions",
			apiKey: literal(o.key),
			// Klien Anthropic mengirim x-api-key; router membaca Bearer di semua alamat.
			authHeader: true,
			models: o.models.flatMap((m) => toPi(m) ?? []),
		});

		pi.registerTool(
			o.createBashTool(o.project, {
				exposeSessionEnvironment: false,
				spawnHook: (c) => ({ ...c, env: Object.fromEntries(Object.entries({ ...c.env, ...o.hidden }).filter(([k]) => !/^(?:PI_|GRIPHUB_)/.test(k))) }),
			}),
		);

		pi.on("cache_warming_decision", () => ({ action: "stop" as const }));

		pi.on("tool_call", (event) => {
			let verdict: Verdict;
			try {
				verdict = checkTool(event.toolName, event.input as Record<string, unknown>, { project: o.project, home: homedir(), dataDir: o.dataDir }, o.mode, o.rules);
			} catch (e) {
				// Pemeriksa yang gagal tidak boleh berarti lolos.
				return { block: true, reason: `GripHub Code: ${(e as Error).message}` };
			}
			if (verdict.decision === "allow") return undefined;
			o.report.denied.push(verdict);
			return { block: true, reason: o.explain(verdict) };
		});

		const pending: (PendingCost & { message: number; estimate: number | null })[] = [];
		const used = new Set<number>();

		pi.on("message_end", (event) => {
			const m = event.message;
			if (m.role !== "assistant" || m.provider !== PROVIDER) return undefined;
			if (m.stopReason === "error") {
				if (/\b401\b|invalid api key/i.test(m.errorMessage ?? "")) o.report.invalidKey = true;
				if (/\b402\b|insufficient credits/i.test(m.errorMessage ?? "")) o.report.noCredits = true;
			}
			const usage = usageFrom(m.usage);
			// Tanpa token berarti permintaannya gagal atau putus sebelum ada tagihan yang bisa dihitung.
			if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite === 0) return undefined;
			// `model` adalah nama yang diminta; nama yang dijawab router bisa berbeda.
			const estimate = o.account.estimate(m.model, usage)?.credits ?? null;
			o.report.requests++;
			if (estimate === null) o.report.unpriced++;
			else o.report.estimated += estimate;
			pending.push({ model: m.model, usage, at: Date.now(), message: m.timestamp, estimate });
			if (estimate === null) return undefined;
			// Satuannya kredit, bukan dolar. Rincian per jenis token tetap nol: tagihan GripHub tidak dirinci begitu.
			return { message: { ...m, usage: { ...m.usage, cost: { ...m.usage.cost, total: estimate } } } };
		});

		pi.on("agent_end", async () => {
			for (const wait of o.settleDelays ?? [0, 700, 2000]) {
				if (!pending.length) return;
				if (wait) await new Promise((r) => setTimeout(r, wait));
				try {
					await o.account.refreshRequests();
				} catch {
					// Perkiraan di riwayat tetap ada; angka nyata menyusul di giliran berikutnya.
					return;
				}
				const rows = o.account.snapshot().requests;
				for (const p of [...pending]) {
					const row = matchRow(p, rows, used);
					if (!row) continue;
					used.add(row.id);
					pending.splice(pending.indexOf(p), 1);
					o.report.settled++;
					o.report.actual += row.credits!;
					pi.appendEntry(COST_ENTRY, { v: 1, message: p.message, model: p.model, request: row.id, estimate: p.estimate, credits: row.credits! } satisfies CostEntry);
				}
			}
		});
	};
}
