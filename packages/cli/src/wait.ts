/** Keadaan memuat untuk perintah terminal: `⠋ Mengambil saldo · 2 dtk` di stderr, dan hilang setelah selesai. */

import { duration } from "./format.ts";
import type { Lang } from "./text.ts";
import { ASCII, UNICODE, unicodeTerminal } from "./ui/style.ts";

export async function waiting<T>(label: string, lang: Lang, run: () => Promise<T>): Promise<T> {
	const out = process.stderr;
	if (!out.isTTY || process.env.TERM === "dumb") return run();
	const { spinner } = unicodeTerminal() ? UNICODE : ASCII;
	const start = Date.now();
	const room = Math.max(8, (out.columns || 80) - 12);
	const timer = setInterval(() => {
		const ms = Date.now() - start;
		out.write(`\r\x1b[K${spinner[Math.floor(ms / 100) % spinner.length]} ${label.slice(0, room)}${ms >= 1_000 ? ` · ${duration(ms, lang)}` : ""}`);
	}, 100);
	try {
		return await run();
	} finally {
		clearInterval(timer);
		out.write("\r\x1b[K");
	}
}
