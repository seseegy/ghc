/** `griphub server …`: perintah layanan di server. Setiap perintah hanya memuat modul yang dipakainya. */

import type { Lang } from "../../cli/src/text.ts";

const KNOWN: Record<string, string[]> = { server: ["chat"] };

/** Kata lain sesudahnya berarti ini pesan biasa untuk agent. */
export const isServerCommand = (argv: string[]): boolean => {
	const all = argv[0] !== undefined && Object.hasOwn(KNOWN, argv[0]) ? KNOWN[argv[0]]! : null;
	return all !== null && (argv.length === 1 || all.includes(argv[1]!) || argv[1] === "--help");
};

export async function serverCommand(argv: string[], _lang: Lang): Promise<number> {
	if (argv[1] === "chat" && process.send) return (await import("./chat-proses.ts")).chatProcess();
	return 2;
}
