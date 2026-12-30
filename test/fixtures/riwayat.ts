/** Riwayat chat buatan untuk tes yang menghitung dari berkasnya. */

import { readHistory } from "../../packages/core/src/index.ts";

/** Jam WIB menjadi waktu mesin. */
export const wib = (day: string, clock: string) => Date.parse(`${day}T${clock}+07:00`);

/** Menulis riwayat chat seperti pi dan griphub menulisnya. */
export class Chat {
	private n = 0;
	private last: string | null = null;
	readonly lines: string[] = [];
	readonly id: string;
	constructor(id: string, folder = "/kerja/toko", born = wib("2026-01-01", "00:00:00")) {
		this.id = id;
		this.lines.push(JSON.stringify({ type: "session", version: 3, id, timestamp: new Date(born).toISOString(), cwd: folder }));
	}
	private add(at: number, e: Record<string, unknown>): this {
		const id = `${this.id.slice(0, 3)}${String(++this.n).padStart(5, "0")}`;
		this.lines.push(JSON.stringify({ type: e.type, id, parentId: this.last, timestamp: new Date(at).toISOString(), ...e }));
		this.last = id;
		return this;
	}
	user(at: number, text = "halo") {
		return this.add(at, { type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp: at } });
	}
	/** [tools]: agent masih bekerja. */
	answer(at: number, o: { text?: string; tools?: [id: string, name: string, args: Record<string, unknown>][]; cost?: number; model?: string; stop?: string } = {}) {
		const content = [...(o.text === "" ? [] : [{ type: "text", text: o.text ?? "Beres." }]), ...(o.tools ?? []).map(([id, name, args]) => ({ type: "toolCall", id, name, arguments: args }))];
		return this.add(at, { type: "message", message: { role: "assistant", content, provider: "griphub", model: o.model ?? "luna", usage: { cost: { total: o.cost ?? 0 } }, stopReason: o.stop ?? (o.tools ? "toolUse" : "stop"), timestamp: at } });
	}
	result(at: number, id: string, text = "ok", isError = false) {
		return this.add(at, { type: "message", message: { role: "toolResult", toolCallId: id, content: [{ type: "text", text }], isError, timestamp: at } });
	}
	entry(at: number, customType: string, data: Record<string, unknown>) {
		return this.add(at, { type: "custom", customType, data });
	}
	/** Catatan penutup giliran yang dimulai [from]. */
	close(at: number, from: number, o: Record<string, unknown> = {}) {
		return this.entry(at, "griphub.result", { v: 1, at: from, summary: { ms: at - from, models: ["luna"], credits: 1, requests: 1, ...o } });
	}
	/** Satu giliran biasa. */
	turn(at: number, o: Record<string, unknown> = {}) {
		return this.user(at).answer(at + 1_000).close(at + 2_000, at, o);
	}
	get text() {
		return `${this.lines.join("\n")}\n`;
	}
	get history() {
		return readHistory(this.text)!;
	}
}
