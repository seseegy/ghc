/** Model router dalam bentuk yang dimengerti pi. Semuanya diturunkan dari /v1/models, tanpa katalog bawaan pi. */

import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import { type Endpoint, type ModelInfo, ROUTER_ORIGIN } from "@griphub-code/core";

export const PROVIDER = "griphub";

const API = { messages: "anthropic-messages", responses: "openai-responses", chat: "openai-completions" } as const;

/** Batas jawaban yang diminta. Sebagian model menyebut angka sebesar konteksnya, yang akan menyisakan nol untuk masukan. */
function requestedOutput(m: ModelInfo): number {
	return Math.max(1024, Math.min(m.maxOutput ?? 32_768, 32_768, Math.floor((m.contextWindow ?? 128_000) / 4)));
}

/** Tingkat berpikir pi → nilai yang dikirim; null berarti tidak ditawarkan. Router menerima effort standar untuk semua model. */
function levels(m: ModelInfo): Record<string, string | null> {
	const map: Record<string, string | null> = { minimal: null, xhigh: null, max: "max" };
	if (m.canDisableThinking === false) map.off = null;
	else if (m.endpoint !== "messages") map.off = "none";
	return map;
}

export function toPi(m: ModelInfo, customBase?: string): ProviderModelConfig | null {
	if (m.endpoint === "images") return null;
	const endpoint = m.endpoint as Exclude<Endpoint, "images">;
	// customBase sudah berakhiran /v1 (lihat normalizeBaseUrl). Klien Anthropic menambahkan /v1 sendiri.
	const origin = customBase ? customBase.replace(/\/v1$/, "") : ROUTER_ORIGIN;
	return {
		id: m.id,
		name: m.name,
		api: API[endpoint],
		baseUrl: endpoint === "messages" ? origin : `${origin}/v1`,
		reasoning: m.reasoning,
		...(m.reasoning && { thinkingLevelMap: levels(m) }),
		input: m.vision ? ["text", "image"] : ["text"],
		// Dibiarkan nol: rumus pi (tarif masuk, keluar, cache) bukan rumus GripHub. Biaya diisi di `message_end`.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: m.contextWindow ?? 128_000,
		maxTokens: requestedOutput(m),
		...(endpoint === "messages" && m.thinkingFormat === "claude-adaptive" && { compat: { forceAdaptiveThinking: true } }),
		...(endpoint === "chat" && { compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: "max_tokens" as const } }),
	};
}
