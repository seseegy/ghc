/** Perintah griphub di terminal sungguhan, untuk yang menolak jalan tanpa terminal. */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./pty.py", import.meta.url));
export const canRunPty = (): boolean => spawnSync("python3", ["-I", "-c", "import pty, termios"]).status === 0;

export class Pty {
	text = "";
	code: number | null | undefined;
	readonly child: ChildProcess;

	constructor(argv: string[], o: { env: NodeJS.ProcessEnv; cwd: string; columns?: number }) {
		this.child = spawn("python3", ["-I", SCRIPT, "50", String(o.columns ?? 100), ...argv], { cwd: o.cwd, env: { ...o.env, TERM: "xterm-256color" }, stdio: ["pipe", "pipe", "inherit"] });
		this.child.stdout!.on("data", (b: Buffer) => (this.text += b.toString("utf8")));
		this.child.stdin!.on("error", () => {});
		this.child.on("exit", (c) => (this.code = c));
	}

	type(s: string): void {
		this.child.stdin!.write(s);
	}

	async see(what: RegExp, ms = 15_000): Promise<RegExpExecArray> {
		for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 20))) {
			const m = what.exec(this.text);
			if (m) return m;
			if (Date.now() > end) throw new Error(`tidak muncul: ${what}\n${this.text.slice(-3_000)}`);
		}
	}

	async exit(ms = 15_000): Promise<number | null> {
		for (const end = Date.now() + ms; this.code === undefined; await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`belum selesai\n${this.text.slice(-3_000)}`);
		return this.code;
	}
}
