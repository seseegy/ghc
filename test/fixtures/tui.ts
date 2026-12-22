/** Mengendalikan [tui-host] dari tes: mengetik, menunggu teks muncul, dan membaca layar. */

import { type ChildProcess, fork } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Bench } from "./griphub.ts";
import { MOCK_KEY, type MockOptions, type MockTool } from "./mock-router.ts";
import { type Script, scripted } from "./scenario.ts";

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
export const KEYS = { enter: "\r", esc: "\x1b", tab: "\t", shiftTab: "\x1b[Z", ctrlC: "\x03", ctrlD: "\x04", ctrlG: "\x07", ctrlJ: "\n", ctrlL: "\x0c", ctrlO: "\x0f", ctrlR: "\x12", ctrlT: "\x14", left: "\x1b[D", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", backspace: "\x7f", pageDown: "\x1b[6~", pageUp: "\x1b[5~", home: "\x1b[H", end: "\x1b[F", ctrlP: "\x10", ctrlN: "\x0e", ctrlX: "\x18", del: "\x1b[3~" } as const;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TuiOptions {
	columns?: number;
	rows?: number;
	env?: NodeJS.ProcessEnv;
	open?: "new" | "last" | "pick";
	prompt?: string;
	model?: string;
	version?: string;
	lang?: "id" | "en";
	/** Lewati layar pertama: setelan dianggap sudah ada. */
	settled?: boolean;
	/** Folder home sama dengan folder proyek. */
	homeIsProject?: boolean;
}

/** Mesin Mac di GitHub kadang terhenti belasan detik saat banyak program dimulai bersamaan. */
const PATIENCE = process.platform === "darwin" && process.env.CI ? 45_000 : 15_000;

export class Tui {
	readonly bench: Bench;
	private child!: ChildProcess;
	private asks = 0;
	private readonly waiting = new Map<number, (m: any) => void>();
	exited: Promise<{ code: number; text: string; written: string }>;
	private done!: (r: { code: number; text: string; written: string }) => void;
	stderr = "";

	private constructor(bench: Bench) {
		this.bench = bench;
		this.exited = new Promise((r) => (this.done = r));
	}

	static async start(mock: MockOptions = {}, o: TuiOptions = {}, prepare?: (b: Bench) => void): Promise<Tui> {
		const b = await Bench.start(mock);
		prepare?.(b);
		if (o.settled !== false) b.setting({ language: o.lang ?? "id" });
		return new Tui(b).open(o);
	}

	/** Membuka lagi di folder yang sama, seperti terminal baru. */
	again(o: TuiOptions = {}): Tui {
		return new Tui(this.bench).open(o);
	}

	private open(o: TuiOptions): Tui {
		const { columns = 80, rows = 40, env = {}, settled: _s, homeIsProject, ...options } = o;
		this.child = fork(path("./tui-host.ts"), [JSON.stringify({ columns, rows, options })], {
			cwd: this.bench.project,
			execArgv: ["--import", path("./redirect-router.mjs")],
			stdio: ["ignore", "pipe", "pipe", "ipc"],
			env: { PATH: process.env.PATH, HOME: homeIsProject ? this.bench.project : this.bench.root, LANG: "C.UTF-8", TERM: "xterm-256color", GRIPHUB_CODE_HOME: this.bench.data, GRIPHUB_API_KEY: this.bench.mock.opts.key ?? MOCK_KEY, MOCK_ORIGIN: this.bench.mock.origin, MOCK_BLOCKED: join(this.bench.root, "blocked"), GRIPHUB_TEST_PACE: "0.02", ...env },
		});
		this.child.stderr!.on("data", (d) => (this.stderr += d));
		this.child.on("message", (m: any) => {
			if (m.exit !== undefined) this.done({ code: m.exit, text: m.text, written: m.written });
			else this.waiting.get(m.id)?.(m);
		});
		this.child.on("exit", (code) => {
			for (const w of this.waiting.values()) w({ text: `(proses berhenti: ${code})\n${this.stderr}` });
			this.done({ code: code ?? -1, text: "", written: "" });
		});
		return this;
	}

	private ask(o: { all?: boolean; raw?: boolean }): Promise<{ text: string; written?: string }> {
		const id = ++this.asks;
		return new Promise((r) => {
			this.waiting.set(id, (m) => {
				this.waiting.delete(id);
				r(m);
			});
			if (!this.child.connected) return this.waiting.get(id)!({ text: `(proses berhenti)\n${this.stderr}` });
			this.child.send({ ask: id, ...o });
		});
	}

	screen = async (): Promise<string> => (await this.ask({})).text;
	all = async (): Promise<string> => (await this.ask({ all: true })).text;
	written = async (): Promise<string> => (await this.ask({ raw: true })).written ?? "";

	key(...keys: (keyof typeof KEYS)[]): void {
		for (const k of keys) this.child.send({ key: KEYS[k] });
	}
	raw(data: string): void {
		this.child.send({ key: data });
	}
	type(text: string): void {
		for (const c of text) this.child.send({ key: c });
	}
	paste(text: string): void {
		this.child.send({ key: `\x1b[200~${text}\x1b[201~` });
	}
	resize(columns: number, rows: number): void {
		this.child.send({ resize: [columns, rows] });
	}
	signal(name: NodeJS.Signals): void {
		this.child.send({ signal: name });
	}

	/** Menunggu layar memuat [want]; gagal dengan isi layar terakhir. */
	async see(want: RegExp | string, ms = PATIENCE): Promise<string> {
		const end = Date.now() + ms;
		let now = "";
		while (Date.now() < end) {
			now = await this.screen();
			if (typeof want === "string" ? now.includes(want) : want.test(now)) return now;
			await sleep(25);
		}
		throw new Error(`tidak muncul dalam ${ms} ms: ${want}\n${now}\n${this.stderr}`);
	}
	async gone(what: RegExp | string, ms = PATIENCE): Promise<string> {
		const end = Date.now() + ms;
		let now = "";
		while (Date.now() < end) {
			now = await this.screen();
			if (!(typeof what === "string" ? now.includes(what) : what.test(now))) return now;
			await sleep(25);
		}
		throw new Error(`masih ada setelah ${ms} ms: ${what}\n${now}`);
	}

	/** Mengirim pesan setelah kolom tulis siap. */
	async say(text: string): Promise<void> {
		await this.see(/^│ ›/m);
		this.paste(text);
		// Teks yang panjang terlipat di kotaknya, jadi spasi dan garis tepi di antaranya diabaikan.
		await this.see(new RegExp([...text.slice(0, 30).replace(/\s/g, "")].map((c) => c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")).join("[\\s│]*"), "u"));
		this.key("enter");
	}

	/** Menjawab kartu yang baru muncul: tombolnya diabaikan 300 ms pertama. */
	async answer(title: string | RegExp, key: string): Promise<string> {
		const now = await this.see(title);
		await sleep(350);
		this.raw(key);
		return now;
	}

	async kill(): Promise<void> {
		if (this.child.exitCode === null) this.child.kill("SIGKILL");
	}
	/** Menutup layar tetapi menyimpan foldernya, untuk [again]. */
	async stopKeeping(): Promise<void> {
		await this.kill();
		await this.exited;
	}
	async stop(): Promise<void> {
		await this.kill();
		await this.exited;
		await this.bench.stop();
	}
}

export const call = (name: string, args: Record<string, unknown>): MockTool => ({ name, arguments: args });
export const bash = (command: string): MockTool => call("bash", { command });

/** Satu layar untuk satu tes, selalu ditutup. */
export async function withTui(scripts: Script[] | MockOptions, o: TuiOptions, body: (u: Tui) => Promise<void>, prepare?: (b: Bench) => void): Promise<void> {
	const u = await Tui.start(Array.isArray(scripts) ? { reply: scripted(scripts) } : scripts, o, prepare);
	try {
		await body(u);
	} finally {
		await u.stop();
	}
}
