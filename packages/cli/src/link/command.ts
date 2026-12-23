/** Perintah Tahap 3: `pair`, `attach`, `pull`, `send`. Punya opsi sendiri, jadi tidak lewat pengurai utama. */

import type { Lang } from "../text.ts";
import { LINK_TEXT } from "./text.ts";

/** Kata kedua yang membuat kata pertama menjadi perintah, bukan isi pesan. */
export const LINK_COMMANDS: Record<string, string[]> = { pair: [], attach: [], pull: [], send: ["server", "hp", "phone"] };

export const isLinkCommand = (argv: string[]): boolean => {
	const first = argv[0];
	if (first === undefined || !Object.hasOwn(LINK_COMMANDS, first)) return false;
	if (argv.length === 1) return true;
	return argv[1]!.startsWith("-") || LINK_COMMANDS[first]!.includes(argv[1]!);
};

const FLAGS = new Set(["--lupakan", "--forget", "--takeover", "--check", "--hp", "--phone", "--help", "-h", "--ya", "--yes", "--salin", "--copy"]);
const VALUES = new Set(["--alamat", "--address", "--kode", "--code", "--lang", "--chat", "--repo"]);

export async function linkCommand(argv: string[], usual: Lang): Promise<number> {
	const [cmd, ...rest] = argv as [string, ...string[]];
	const flags = new Set<string>();
	const values = new Map<string, string>();
	const words: string[] = [];
	for (let i = 0; i < rest.length; i++) {
		const a = rest[i]!;
		const [name, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
		if (FLAGS.has(a)) flags.add(a);
		else if (VALUES.has(name)) {
			const v = inline ?? rest[++i];
			if (v === undefined) return misuse(LINK_TEXT[usual].usage);
			values.set(name, v);
		} else if (a.startsWith("-")) return misuse(LINK_TEXT[usual].usage);
		else words.push(a);
	}
	const asked = values.get("--lang");
	const lang: Lang = asked === "id" || asked === "en" ? asked : usual;
	const t = LINK_TEXT[lang];
	if (flags.has("--help") || flags.has("-h")) {
		console.log(t.usage);
		return 0;
	}
	const has = (...names: string[]) => names.some((n) => flags.has(n));
	const value = (...names: string[]) => names.map((n) => values.get(n)).find((v) => v !== undefined);
	switch (cmd) {
		case "pair":
			if (words.length) return misuse(t.usage);
			return (await import("./pair.ts")).pairCommand({ lang, address: value("--alamat", "--address"), code: value("--kode", "--code"), forget: has("--lupakan", "--forget") });
		case "attach":
			if (words.length) return misuse(t.usage);
			return (await import("./attach.ts")).attachCommand({ lang, takeover: has("--takeover"), check: has("--check") });
		case "pull":
			if (words.length) return misuse(t.usage);
			return (await import("./handoff.ts")).pullCommand({ lang, phone: has("--hp", "--phone"), chat: value("--chat"), yes: has("--ya", "--yes"), repo: value("--repo") });
		case "send": {
			const to = words[0];
			if (words.length !== 1 || !to) return misuse(t.usage);
			return (await import("./handoff.ts")).sendCommand({ lang, to: to === "server" ? "server" : "phone", chat: value("--chat"), yes: has("--ya", "--yes"), repo: value("--repo") });
		}
	}
	return misuse(t.usage);
}

function misuse(text: string): number {
	console.error(text);
	return 2;
}
