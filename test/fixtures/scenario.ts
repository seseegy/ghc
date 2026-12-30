/** Model tiruan yang menjawab menurut naskah: pesan pengguna terakhir memilih naskahnya, hasil tool memajukan langkahnya. */

import type { MockCall, MockReply } from "./mock-router.ts";

export type Script = [when: RegExp, steps: (MockReply | ((results: string[]) => MockReply))[]];

const textOf = (c: any): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x.text ?? "").join("\n") : "");

/** Pesan pengguna terakhir dan hasil tool sesudahnya, dari ketiga bentuk permintaan. */
export function conversation(body: any): { user: string; results: string[]; rounds: number; system: string } {
	const rows: any[] = body.messages ?? body.input ?? [];
	let user = "";
	let results: string[] = [];
	let rounds = 0;
	let calling = false;
	const system = textOf(body.system) || textOf(body.instructions) || rows.filter((r) => r.role === "system" || r.role === "developer").map((r) => textOf(r.content)).join("\n");
	for (const r of rows) {
		const toolBlocks = Array.isArray(r.content) ? r.content.filter((x: any) => x.type === "tool_result") : [];
		if (r.type === "function_call_output" || r.role === "tool") {
			results.push(textOf(r.output ?? r.content));
			if (!calling) rounds++;
			calling = true;
		} else if (toolBlocks.length) {
			results.push(...toolBlocks.map((x: any) => textOf(x.content)));
			rounds++;
		} else {
			calling = false;
			const text = textOf(r.content);
			if (r.role === "user" && !/^(?:Plan mode is|The user undid|These subagents were interrupted)/.test(text.trim())) {
				user = text;
				results = [];
				rounds = 0;
			}
		}
	}
	return { user, results, rounds, system };
}

export const scripted = (scripts: Script[], fallback: MockReply = {}) => (call: MockCall): MockReply => {
	const { user, results, rounds } = conversation(call.body);
	const hit = scripts.find(([when]) => when.test(user));
	const step = hit?.[1][Math.min(rounds, hit[1].length - 1)];
	return step === undefined ? fallback : typeof step === "function" ? step(results) : step;
};
