/** `griphub server`, `griphub hp`, dan `griphub perangkat`. Setiap perintah hanya memuat modul yang dipakainya. */

import { readFileSync } from "node:fs";
import type { Lang } from "../../cli/src/text.ts";

/** Kata kedua yang membuat kata pertama menjadi perintah; kata lain berarti ini pesan biasa untuk agent. */
const KNOWN: Record<string, string[]> = {
	server: ["chat", "periksa", "jalan", "status", "log", "atur", "berhenti", "cek", "kembali", "coba"],
	hp: [],
	perangkat: ["cabut", "remove"],
};

export const isServerCommand = (argv: string[]): boolean => {
	const all = argv[0] !== undefined && Object.hasOwn(KNOWN, argv[0]) ? KNOWN[argv[0]]! : null;
	return all !== null && (argv.length === 1 || all.includes(argv[1]!) || argv[1]!.startsWith("-"));
};

export const version = (): string => {
	// Letaknya berbeda setelah dibundel: di dist, bukan di src paket ini.
	for (const at of ["../package.json", "../../cli/package.json"]) {
		try {
			const m = JSON.parse(readFileSync(new URL(at, import.meta.url), "utf8"));
			if (m.name === "griphub-code") return m.version;
		} catch {}
	}
	return "0.0.0";
};

export async function serverCommand(argv: string[], usual: Lang): Promise<number> {
	const [cmd, sub] = argv;
	if (cmd === "server" && sub === "chat" && process.send) return (await import("./chat-proses.ts")).chatProcess();
	if (cmd === "server" && sub === "periksa" && process.send) return (await import("./pemeriksa.ts")).checkProcess();
	const at = argv.indexOf("--lang");
	const lang: Lang = at >= 0 && (argv[at + 1] === "id" || argv[at + 1] === "en") ? (argv[at + 1] as Lang) : usual;
	const args = at >= 0 ? argv.filter((_, i) => i !== at && i !== at + 1).slice(1) : argv.slice(1);
	const { KATA } = await import("./kata.ts");
	const t = KATA[lang];
	if (args.includes("--help") || args.includes("-h")) {
		console.log(t.usage);
		return 0;
	}
	if (cmd === "perangkat") return (await import("./perangkat-perintah.ts")).devicesCommand(args, lang);
	if (cmd === "hp") return (await import("./hp-perintah.ts")).phoneCommand(args, lang);
	if (cmd === "server" && sub === "jalan") {
		const rules = process.env.GRIPHUB_TEST_RULES;
		const r = await (await import("./jalan.ts")).runServer({ lang, version: version(), ...(rules && { rules: JSON.parse(rules) }) });
		if (r.ok) {
			// systemd menyalakannya lagi sendiri; penjaga lain hanya bekerja saat mesin dihidupkan.
			if (r.again && r.keeper !== "systemd") (await import("./nyala.ts")).startDetached();
			return 0;
		}
		console.error(t.running(r.pid));
		return (await import("./unit.ts")).EXIT_RUNNING;
	}
	if (cmd === "server") return (await import("./server-perintah.ts")).manageCommand(args, lang);
	console.error(t.usage);
	return 2;
}
