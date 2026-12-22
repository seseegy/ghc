/** Titik masuk `griphub`. Setiap perintah hanya memuat modul yang dipakainya, supaya `--version` dan pemeriksa tetap cepat. */

import { readFileSync } from "node:fs";
import { type Lang, TEXT } from "./text.ts";

/** Bahasa mengikuti sistem: Inggris bila sistemnya berbahasa Inggris, selain itu Indonesia. */
export function systemLang(env: NodeJS.ProcessEnv = process.env): Lang {
	return /^en/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || "") ? "en" : "id";
}

const FLAGS = new Set(["--json", "--help", "-h", "--version", "-v", "--no-session"]);
const VALUES = new Set(["--mode", "--cwd", "--lang", "--model", "-p", "--print"]);

interface Parsed {
	flags: Set<string>;
	values: Map<string, string>;
	words: string[];
	problem?: ["badOption" | "needsValue", string];
}

function parse(argv: string[]): Parsed {
	const out: Parsed = { flags: new Set(), values: new Map(), words: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!;
		const [name, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
		if (a === "--") {
			out.words.push(...argv.slice(i + 1));
			break;
		}
		if (FLAGS.has(a)) out.flags.add(a);
		else if (VALUES.has(name)) {
			const v = inline ?? argv[++i];
			if (v === undefined) return { ...out, problem: ["needsValue", name] };
			out.values.set(name, v);
		} else if (a.startsWith("-") && a !== "-") return { ...out, problem: ["badOption", name] };
		else out.words.push(a);
	}
	return out;
}

function manifest(): { version: string; pi: string } {
	const m = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	return { version: m.version, pi: m.dependencies["@earendil-works/pi-coding-agent"] };
}

async function dispatch(argv: string[]): Promise<number> {
	const p = parse(argv);
	const asked = p.values.get("--lang");
	const lang = asked === "id" || asked === "en" ? asked : systemLang();
	const t = TEXT[lang];
	const misuse = (message: string) => {
		console.error(message);
		return 2;
	};
	// Tanpa mengulang isinya: pesan galat bisa berakhir di log.
	if (argv.some((a) => /^--?(?:api-?)?key(?:=|$)/i.test(a))) return misuse(t.keyInArgs);
	if (p.problem) return misuse(t[p.problem[0]](p.problem[1]));
	if (p.flags.has("--help") || p.flags.has("-h")) {
		console.log(t.usage);
		return 0;
	}
	if (p.flags.has("--version") || p.flags.has("-v")) {
		const { version, pi } = manifest();
		console.log(`griphub ${version} (pi ${pi})`);
		return 0;
	}
	const [first, second, ...rest] = p.words;
	if (first === "policy" && second === "check") {
		// Tanpa tanda kutip, shell sudah mengubah perintahnya sebelum sampai ke sini, jadi hasilnya bisa menyesatkan.
		if (rest.length !== 1) return misuse(t.oneCommand);
		const { policyCheck } = await import("./policy-check.ts");
		return policyCheck(rest[0]!, { mode: p.values.get("--mode"), cwd: p.values.get("--cwd"), json: p.flags.has("--json"), lang });
	}
	const prompt = p.values.get("-p") ?? p.values.get("--print");
	const bench = process.env.PI_STARTUP_BENCHMARK === "1" && !first;
	if (prompt !== undefined || bench) {
		if (first) return misuse(t.unknownCommand(first));
		const { run } = await import("./run.ts");
		const { version, pi } = manifest();
		return run({ prompt, model: p.values.get("--model"), json: p.flags.has("--json"), noSession: p.flags.has("--no-session"), interactive: bench, lang, version, piVersion: pi });
	}
	if (first) return misuse(t.unknownCommand([first, second].filter(Boolean).join(" ")));
	return misuse(t.notYet);
}

export async function main(argv: string[]): Promise<void> {
	process.exitCode = await dispatch(argv);
}
