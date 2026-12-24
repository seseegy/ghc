/** `griphub server …`: perintah layanan di server. Setiap perintah hanya memuat modul yang dipakainya. */

import { readFileSync } from "node:fs";
import type { Lang } from "../../cli/src/text.ts";

const KNOWN: Record<string, string[]> = { server: ["chat", "jalan"] };

/** Kata lain sesudahnya berarti ini pesan biasa untuk agent. */
export const isServerCommand = (argv: string[]): boolean => {
	const all = argv[0] !== undefined && Object.hasOwn(KNOWN, argv[0]) ? KNOWN[argv[0]]! : null;
	return all !== null && (argv.length === 1 || all.includes(argv[1]!) || argv[1] === "--help");
};

const version = (): string => {
	// Letaknya berbeda setelah dibundel: di dist, bukan di src paket ini.
	for (const at of ["../package.json", "../../cli/package.json"]) {
		try {
			const m = JSON.parse(readFileSync(new URL(at, import.meta.url), "utf8"));
			if (m.name === "@griphub-code/cli" || m.name === "griphub-code") return m.version;
		} catch {}
	}
	return "0.0.0";
};

export async function serverCommand(argv: string[], lang: Lang): Promise<number> {
	if (argv[1] === "chat" && process.send) return (await import("./chat-proses.ts")).chatProcess();
	if (argv[1] === "jalan") {
		const rules = process.env.GRIPHUB_TEST_RULES;
		const r = await (await import("./jalan.ts")).runServer({ lang, version: version(), ...(rules && { rules: JSON.parse(rules) }) });
		if (r.ok) return 0;
		console.error(lang === "id" ? `Layanan griphub sudah jalan${r.pid ? ` (pid ${r.pid})` : ""}.` : `The griphub service is already running${r.pid ? ` (pid ${r.pid})` : ""}.`);
		return 1;
	}
	return 2;
}
