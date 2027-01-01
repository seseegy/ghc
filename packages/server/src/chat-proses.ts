/** Proses satu chat, dijalankan layanan induk. Keduanya bicara lewat saluran IPC bawaan Node, tidak lewat soket. */

import { openServices } from "../../cli/src/services.ts";
import type { DariChat, KeChat } from "./antar.ts";
import { Obrolan } from "./chat.ts";

const BEAT_MS = 5_000;

/** Tidak pernah selesai sendiri: berhenti saat disuruh, atau saat induknya hilang. */
export function chatProcess(): Promise<number> {
	return new Promise((done) => {
		let chat: Obrolan | null = null;
		let ending = false;
		const send = (m: DariChat) => {
			if (process.connected) process.send!(m, undefined, undefined, () => {});
		};
		const end = async (code: number) => {
			if (ending) return;
			ending = true;
			// Perintah yang tidak mau mati tidak boleh menahan layanan berhenti.
			const late = setTimeout(() => process.exit(code), 15_000);
			await chat?.quit().catch(() => {});
			clearTimeout(late);
			done(code);
		};
		// Hanya induk yang memutuskan kapan chat berhenti; sinyal untuk seluruh grup diabaikan.
		for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => {});
		process.on("disconnect", () => void end(0));
		process.on("message", (m: KeChat) => {
			if (m.t === "start") {
				const services = openServices(m.lang);
				const crash = (e: unknown) => {
					services.log("chat crash", e);
					process.exit(70);
				};
				process.on("uncaughtException", crash);
				process.on("unhandledRejection", crash);
				const pace = process.env.GRIPHUB_TEST_PACE;
				const patience = process.env.GRIPHUB_TEST_MCP;
				chat = new Obrolan(m, services, send, { ...(pace && { pace: Number(pace), settleDelays: [0, 50, 200] }), ...(patience && { mcpPatience: Number(patience) }) });
			} else if (m.t === "quit") void end(0);
			else chat?.receive(m);
		});
		setInterval(() => send({ t: "beat", mb: Math.round(process.memoryUsage.rss() / (1024 * 1024)) }), BEAT_MS).unref();
	});
}
