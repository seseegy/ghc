/** Layanan sungguhan (`griphub server jalan`) dengan router tiruan, dan HP yang menyambung ke soketnya. */

import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { cardSeen, type Cermin } from "@griphub-code/link/hp";
import { Klien, type Pesanan } from "../../packages/server/src/klien.ts";
import { BIN, Bench } from "./griphub.ts";
import type { MockCall, MockReply } from "./mock-router.ts";
import { env, PRELOAD } from "./proses-chat.ts";

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Rumah {
	readonly b: Bench;
	child: ChildProcess | null = null;
	code: number | null | undefined;
	private rules: Record<string, number>;
	private extra: Record<string, string> = {};
	/** Jam layanan dibanding jam sebenarnya, berlaku mulai [up] berikutnya. */
	shift = 0;
	readonly clients: Klien[] = [];

	private constructor(b: Bench, rules: Record<string, number>) {
		this.b = b;
		this.rules = rules;
	}

	static async start(reply: (c: MockCall) => MockReply, o: { setting?: Record<string, unknown>; limits?: Record<string, number>; rules?: Record<string, number>; devices?: string[]; env?: Record<string, string>; before?: (b: Bench) => void } = {}): Promise<Rumah> {
		const b = await Bench.start({ reply, logDelayMs: 0 });
		b.setting({ model: "gpt-5.6-luna", verify: false, sandbox: false, ...o.setting });
		const dir = join(b.data, "server");
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		writeFileSync(join(dir, "perangkat.json"), JSON.stringify({ version: 1, data: { devices: (o.devices ?? ["d_1", "d_2"]).map((id) => ({ id, name: `HP ${id}`, key: "", made: 1, last: null })) } }));
		if (o.limits) writeFileSync(join(dir, "atur.json"), JSON.stringify(o.limits));
		o.before?.(b);
		const r = new Rumah(b, { watch: 200, scan: 300, ...o.rules });
		r.extra = o.env ?? {};
		await r.up();
		return r;
	}

	get socket(): string {
		return join(this.b.data, "run", "server.sock");
	}

	async up(): Promise<void> {
		this.code = undefined;
		const child = (this.child = spawn(process.execPath, [...PRELOAD, BIN, "server", "jalan"], { cwd: this.b.root, env: { ...env(this.b), ...this.extra, MOCK_KEEP: "1", GRIPHUB_TEST_RULES: JSON.stringify(this.rules), ...(this.shift && { MOCK_SHIFT: String(this.shift) }) }, stdio: ["ignore", "inherit", "inherit"] }));
		child.on("exit", (c) => this.child === child && (this.code = c));
		await this.until("layanan menyala", async () => {
			if (this.code !== undefined) throw new Error(`layanan berhenti: ${this.code}`);
			try {
				return JSON.parse(readFileSync(join(this.b.data, "server", "berjalan.json"), "utf8")).pid === child.pid;
			} catch {
				return false;
			}
		});
	}

	async down(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
		if (this.code !== undefined) return;
		this.child!.kill(signal);
		await this.until("layanan berhenti", () => this.code !== undefined || this.child!.exitCode !== null || this.child!.signalCode !== null);
	}

	async until(what: string, ok: () => boolean | Promise<boolean>, ms = 15_000): Promise<void> {
		const end = Date.now() + ms;
		while (!(await ok())) {
			if (Date.now() > end) throw new Error(`menunggu terlalu lama: ${what}`);
			await wait(10);
		}
	}

	/** Sambungan mentah, seperti yang dibuka jembatan. */
	raw(device: string | null = "d_1"): Socket {
		const s = connect(this.socket);
		if (device !== null) s.write(`${JSON.stringify({ t: "bridge", device })}\n`);
		return s;
	}

	async phone(device = "d_1", lang: "id" | "en" = "id", app?: string): Promise<Klien> {
		const k = new Klien({ lang, ...(app && { app }) });
		this.clients.push(k);
		await k.attach(this.raw(device));
		return k;
	}

	/** Chat baru yang langsung ditonton. */
	async chat(k: Klien, m: Partial<Pesanan> & { ref: string; text: string }): Promise<Cermin> {
		const id = await k.send(null, { folder: this.b.project, ...m });
		return k.open(id);
	}

	async quiet(k: Klien, c: Cermin): Promise<void> {
		await this.until("diam", () => c.ready && c.state.phase === "idle" && !c.question && k.rows.get(c.chat)?.state === "done" && c.view().at(-1)?.v.some((v) => v.k === "turn") === true);
	}

	async choose(k: Klien, c: Cermin, kind: string, choice: string, note?: string): Promise<void> {
		await this.until(`pertanyaan ${kind}`, () => c.question?.kind === kind);
		await k.request({ t: "answer", chat: c.chat, q: c.question!.q, choice, seen: cardSeen(c.question!.card), ...(note !== undefined && { note }) });
	}

	log(): string {
		return readFileSync(join(this.b.data, "logs", "server.log"), "utf8");
	}

	/** Pid semua proses chat yang hidup. */
	pids(): number[] {
		const open = new Map<string, number>();
		for (const l of this.log().split("\n")) {
			const m = /^\S+ (open|exit|start) (?:chat=(\S+))?(?: pid=(\d+))?/.exec(l);
			if (m?.[1] === "start") open.clear();
			else if (m?.[1] === "open") open.set(m[2]!, Number(m[3]));
			else if (m?.[1] === "exit") open.delete(m[2]!);
		}
		return [...open.values()];
	}

	async stop(): Promise<void> {
		for (const k of this.clients) k.close();
		await this.down().catch(() => this.child?.kill("SIGKILL"));
		await this.b.stop();
	}
}
