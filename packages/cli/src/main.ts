/** Titik masuk `griphub`. Setiap perintah hanya memuat modul yang dipakainya, supaya `--version` dan pemeriksa tetap cepat. */

import { existsSync, readFileSync } from "node:fs";
import { dataPaths, readSettings, type Thinking } from "@griphub-code/core";
import { cleanInstructions, MAX_INSTRUCTIONS } from "./agent/entries.ts";
import { type Lang, systemLang, TEXT } from "./text.ts";

const FLAGS = new Set(["--json", "--help", "-h", "--version", "-v", "--no-session", "--trust", "-c", "--continue", "-r", "--resume"]);
const VALUES = new Set(["--mode", "--cwd", "--lang", "--model", "--thinking", "--max-credits", "--max-turns", "-p", "--print", "--prompt"]);
const MANY = new Set(["--allow"]);
const PRINT_ONLY = ["--json", "--no-session", "--allow", "--max-credits", "--max-turns"];
const LEVELS: Thinking[] = ["off", "low", "medium", "high", "max"];

interface Parsed {
	flags: Set<string>;
	values: Map<string, string>;
	many: Map<string, string[]>;
	words: string[];
	/** Kata setelah `--` selalu isi pesan. */
	literal: boolean;
	problem?: ["badOption" | "needsValue", string];
}

function parse(argv: string[]): Parsed {
	const out: Parsed = { flags: new Set(), values: new Map(), many: new Map(), words: [], literal: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i]!;
		const [name, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
		if (a === "--") {
			out.words.push(...argv.slice(i + 1));
			out.literal = true;
			break;
		}
		if (FLAGS.has(a)) out.flags.add(a);
		else if (VALUES.has(name) || MANY.has(name)) {
			const v = inline ?? argv[++i];
			if (v === undefined) return { ...out, problem: ["needsValue", name] };
			if (MANY.has(name)) out.many.set(name, [...(out.many.get(name) ?? []), v]);
			else out.values.set(name, v);
		} else if (a.startsWith("-") && a !== "-") return { ...out, problem: ["badOption", name] };
		else out.words.push(a);
	}
	return out;
}

export function manifest(): { version: string; pi: string } {
	const m = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	return { version: m.version, pi: m.dependencies["@earendil-works/pi-coding-agent"] };
}

/** Pilihan bahasa pengguna, atau bahasa sistem bila belum memilih. */
function usualLang(): Lang {
	const { language } = readSettings(dataPaths().settings);
	return language === "auto" ? systemLang() : language;
}

async function stdinText(): Promise<string> {
	if (process.stdin.isTTY) return "";
	const chunks: Buffer[] = [];
	for await (const c of process.stdin) chunks.push(c as Buffer);
	return Buffer.concat(chunks).toString("utf8");
}

/** Kata yang tampak seperti perintah terminal; salah ketik tidak boleh terkirim ke model sebagai pesan berbayar. */
const COMMAND_LIKE = /^[a-z][\w-]*$/i;

/** Punya opsi sendiri, jadi tidak lewat [parse]. Kata lain sesudahnya berarti ini pesan biasa. */
const EXTRAS: Record<string, string[]> = { mcp: ["list", "add", "remove"], skill: ["list", "add", "remove", "update"], key: ["rotate"] };

async function dispatch(argv: string[]): Promise<number> {
	const extra = argv[0] !== undefined && Object.hasOwn(EXTRAS, argv[0]) && (argv.length === 1 || EXTRAS[argv[0]]!.includes(argv[1]!) || argv[1] === "--help") ? argv[0] : null;
	if (extra) {
		const { openServices } = await import("./services.ts");
		const c = await import("./extras.ts");
		const sv = openServices(usualLang());
		if (extra === "key") return (await import("./terminal.ts")).keyCommand(sv, argv[1]);
		return extra === "mcp" ? c.mcpCommand(sv, argv.slice(1)) : c.skillCommand(sv, argv.slice(1));
	}
	const cmd0 = argv[0];
	const cmd1 = argv[1];
	const isFlag = cmd1 !== undefined && cmd1.startsWith("-");
	const looksLikeArchive = (x: string | undefined) => x !== undefined && (/\.tgz$|[\\/]/i.test(x) || existsSync(x));
	if (cmd0 === "backup" && (cmd1 === undefined || isFlag)) {
		const b = await import("./backup.ts");
		return b.backupCommand(argv.slice(1), usualLang(), manifest().version);
	}
	if (cmd0 === "restore" && (cmd1 === undefined || isFlag || looksLikeArchive(cmd1))) {
		const b = await import("./backup.ts");
		return b.restoreCommand(argv.slice(1), usualLang());
	}
	if (cmd0 === "stats" && (cmd1 === undefined || isFlag)) {
		const { openServices } = await import("./services.ts");
		const lang = usualLang();
		const sv = openServices(lang);
		return (await import("./stats.ts")).statsCommand(argv.slice(1), lang, sv.isCustom());
	}
	if (cmd0 === "schedule" && (cmd1 === undefined || isFlag || ["list", "add", "pause", "resume", "remove"].includes(cmd1))) {
		return (await import("./schedule.ts")).scheduleCommand(argv.slice(1), usualLang());
	}
	{
		const link = await import("./link/command.ts");
		if (link.isLinkCommand(argv)) return link.linkCommand(argv, usualLang());
	}
	{
		const server = await import("@griphub-code/server");
		if (server.isServerCommand(argv)) return server.serverCommand(argv, usualLang());
	}
	const p = parse(argv);
	const asked = p.values.get("--lang");
	const early: Lang = asked === "id" || asked === "en" ? asked : usualLang();
	const misuse = (message: string) => {
		console.error(message);
		return 2;
	};
	// Tanpa mengulang isinya: pesan galat bisa berakhir di log.
	if (argv.some((a) => /^--?(?:api-?)?key(?:=|$)/i.test(a))) return misuse(TEXT[early].keyInArgs);
	if (p.problem) return misuse(TEXT[early][p.problem[0]](p.problem[1]));
	if (p.flags.has("--version") || p.flags.has("-v")) {
		const { version, pi } = manifest();
		console.log(`griphub ${version} (pi ${pi})`);
		return 0;
	}
	if (p.flags.has("--help") || p.flags.has("-h")) {
		console.log(TEXT[early].usage);
		return 0;
	}
	const json = p.flags.has("--json");
	const [first, second, ...rest] = p.words;
	if (first === "policy" && second === "check" && !p.literal) {
		// Tanpa tanda kutip, shell sudah mengubah perintahnya sebelum sampai ke sini, jadi hasilnya bisa menyesatkan.
		if (rest.length !== 1) return misuse(TEXT[early].oneCommand);
		const { policyCheck } = await import("./policy-check.ts");
		return policyCheck(rest[0]!, { mode: p.values.get("--mode"), cwd: p.values.get("--cwd"), json, lang: early });
	}
	const { openServices } = await import("./services.ts");
	const sv = openServices(early);
	const t = TEXT[early];
	// Berhenti di sini, bukan diam-diam memakai GripHub. `doctor` dan `logout` tetap jalan untuk memeriksa dan membereskan.
	if (sv.baseError && !["doctor", "logout", "help", "update"].includes(p.words[0] ?? "")) {
		return misuse(t.badEndpoint(sv.baseError.fromEnv ? "GRIPHUB_BASE_URL" : sv.paths.settings, t.settings.baseUrlBad[sv.baseError.problem]));
	}
	const printing = p.values.get("-p") ?? p.values.get("--print");
	const thinking = p.values.get("--thinking") as Thinking | undefined;
	if (thinking !== undefined && !LEVELS.includes(thinking)) return misuse(t.badThinking);
	const model = p.values.get("--model");
	const { version } = manifest();
	const ownPrompt = p.values.get("--prompt");
	const sessionPrompt = ownPrompt === undefined ? undefined : cleanInstructions(ownPrompt);
	if (sessionPrompt !== undefined && sessionPrompt.length > MAX_INSTRUCTIONS) return misuse(t.sessionPrompt.tooLong(sessionPrompt.length, MAX_INSTRUCTIONS));
	const key = sessionPrompt ? sv.key() : null;
	if (key && sessionPrompt!.includes(key)) return misuse(t.keyInArgs);

	if (printing !== undefined) {
		if (first) return misuse(t.unknownCommand(first));
		const { run } = await import("./run.ts");
		const number = (name: string) => (p.values.has(name) ? Number(p.values.get(name)) : undefined);
		return run({
			prompt: printing === "-" ? await stdinText() : printing,
			services: sv,
			model,
			thinking,
			json,
			noSession: p.flags.has("--no-session"),
			trust: p.flags.has("--trust"),
			allow: p.many.get("--allow") ?? [],
			maxCredits: number("--max-credits"),
			maxTurns: number("--max-turns"),
			sessionPrompt,
			resume: p.flags.has("-c") || p.flags.has("--continue"),
		});
	}
	if (first && !second && !p.literal) {
		const c = await import("./terminal.ts");
		switch (first) {
			case "login":
				return c.loginCommand(sv);
			case "logout":
				return c.logoutCommand(sv);
			case "balance":
			case "saldo":
				return c.balanceCommand(sv, json);
			case "models":
			case "model":
				return c.modelsCommand(sv, json);
			case "doctor":
				return c.doctorCommand(sv, version);
			case "update":
				return (await import("./update.ts")).runInstaller(early, version);
			case "help":
				console.log(t.usage);
				return 0;
		}
		if (COMMAND_LIKE.test(first)) return misuse(`${t.unknownCommand(first)}\n${t.asMessage(first)}`);
	}
	const stray = PRINT_ONLY.find((f) => p.flags.has(f) || p.values.has(f) || p.many.has(f));
	if (stray) return misuse(t.onlyWithPrint(stray));
	if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.TERM === "dumb") return misuse(t.noTerminal);
	const { openApp } = await import("./ui/app.ts");
	return openApp({
		services: sv,
		version,
		prompt: p.words.length ? p.words.join(" ") : undefined,
		sessionPrompt,
		open: p.flags.has("-c") || p.flags.has("--continue") ? "last" : p.flags.has("-r") || p.flags.has("--resume") ? "pick" : "new",
		model,
		thinking,
		trust: p.flags.has("--trust"),
	});
}

export async function main(argv: string[]): Promise<void> {
	process.exitCode = await dispatch(argv);
	// pi meninggalkan pewaktu dan koneksi yang menahan proses; semua yang penting sudah ditulis saat sampai di sini.
	await new Promise<void>((r) => process.stdout.write("", () => process.stderr.write("", () => r())));
	process.exit();
}
