/** Tanya jawab di terminal untuk `backup` dan `restore`. Tes menyerahkan masukan dan keluarannya sendiri. */

import { createInterface } from "node:readline";
import type { Lang } from "../text.ts";
import { appearanceFromEnv, colorDepth, makeStyle, type Style, unicodeTerminal } from "../ui/style.ts";
import { canSpin, waiting } from "../wait.ts";
import { MIN_PASSPHRASE } from "./seal.ts";
import { BACKUP_TEXT, type BackupText } from "./text.ts";

export interface Io {
	input?: NodeJS.ReadableStream;
	output?: NodeJS.WritableStream;
}

export interface Screen {
	lang: Lang;
	t: BackupText;
	s: Style;
	/** Benar bila ada orang yang bisa menjawab. */
	interactive: boolean;
	say(line?: string): void;
	ok(line: string): void;
	warn(line: string): void;
	/** Null bila masukannya habis. */
	ask(q: string): Promise<string | null>;
	yes(q: string): Promise<boolean>;
	secret(q: string): Promise<string | null>;
	/** Satu langkah yang lama. [still]: programnya bisa bertanya sendiri di terminal. */
	step<T>(label: string, run: () => Promise<T>, still?: boolean): Promise<T>;
}

export function openScreen(lang: Lang, io: Io = {}): Screen {
	const output = io.output ?? process.stdout;
	const tty = output === process.stdout && process.stdout.isTTY === true;
	const s = makeStyle({ depth: tty ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: false, bare: !tty });
	const say = (line = "") => void output.write(`${line}\n`);
	const lines = io.input ? createInterface({ input: io.input, terminal: false })[Symbol.asyncIterator]() : null;
	const ask = async (q: string): Promise<string | null> => {
		if (lines) {
			output.write(q);
			const r = await lines.next();
			return r.done ? null : String(r.value).trim();
		}
		// Dibuka per pertanyaan: selama terbuka ia menahan masukan, dan passphrase dibaca dengan cara lain.
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		try {
			return await new Promise<string | null>((done) => {
				rl.once("close", () => done(null));
				rl.question(q, (a) => done(a.trim()));
			});
		} finally {
			rl.close();
		}
	};
	return {
		lang, t: BACKUP_TEXT[lang], s, say, ask,
		interactive: lines !== null || (process.stdin.isTTY === true && process.stdout.isTTY === true),
		ok: (line) => say(s.ok(`${s.sym.ok} ${line}`)),
		warn: (line) => say(s.warn(line)),
		yes: async (q) => /^(?:y|ya|yes)$/i.test((await ask(q)) ?? ""),
		secret: async (q) => (lines ? ask(q) : (await import("../terminal.ts")).readSecret(q)),
		step: (label, run, still = false) => {
			if (!still && !io.output && canSpin()) return waiting(label, lang, run);
			say(s.dim(label));
			return run();
		},
	};
}

const ENV = "GRIPHUB_BACKUP_PASSPHRASE";
let fromEnv: string | undefined;

/** Dicabut dari environment begitu dibaca, supaya tidak diwarisi git, gh, atau ssh. */
export function envPassphrase(): string | undefined {
	fromEnv ??= process.env[ENV];
	delete process.env[ENV];
	return fromEnv || undefined;
}

/** Passphrase baru, diketik dua kali. Null bila batal atau tidak ada yang bisa mengetiknya. */
export async function newPassphrase(ui: Screen): Promise<string | null> {
	const given = envPassphrase();
	if (given !== undefined) {
		if (given.length >= MIN_PASSPHRASE) return given;
		console.error(ui.t.short);
		return null;
	}
	if (!ui.interactive) {
		console.error(ui.t.needPassphrase);
		return null;
	}
	for (let left = 3; left > 0; left--) {
		const a = await ui.secret(ui.t.newPassphrase);
		if (a === null) return null;
		if (a.length < MIN_PASSPHRASE) {
			ui.warn(ui.t.short);
			continue;
		}
		const b = await ui.secret(ui.t.again);
		if (b === null) return null;
		if (a === b) return a;
		ui.warn(ui.t.differs);
	}
	return null;
}
