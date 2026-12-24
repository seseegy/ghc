/** Satu proses chat sungguhan dengan router tiruan. Tes berperan sebagai layanan induknya. */

import { type ChildProcess, fork } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cardSeen, Cermin, type FromServer, fromServer } from "@griphub-code/link/hp";
import type { DariChat, Hidup, KeChat, Masuk } from "../../packages/server/src/antar.ts";
import { BIN, type Bench } from "./griphub.ts";
import { MOCK_KEY } from "./mock-router.ts";

export const env = (b: Bench): NodeJS.ProcessEnv => ({
	PATH: process.env.PATH, HOME: b.root, LANG: "C", GRIPHUB_CODE_HOME: b.data, GRIPHUB_API_KEY: b.mock.opts.key ?? MOCK_KEY, MOCK_ORIGIN: b.mock.origin, MOCK_BLOCKED: join(b.root, "blocked"), GRIPHUB_TEST_PACE: "0",
	GIT_AUTHOR_NAME: "Uji", GIT_COMMITTER_NAME: "Uji", GIT_AUTHOR_EMAIL: "uji@example.com", GIT_COMMITTER_EMAIL: "uji@example.com",
});
export const PRELOAD = ["--import", fileURLToPath(new URL("./redirect-router.mjs", import.meta.url))];

export class Induk {
	readonly child: ChildProcess;
	readonly got: DariChat[] = [];
	readonly screen: Cermin;
	live: Hidup | null = null;
	file: string | null = null;
	code: number | null | undefined;
	/** Dimatikan untuk menguji antrean giliran. */
	allow = true;
	private n = 0;
	private readonly v = "v1";
	private watching = false;

	constructor(b: Bench, o: Partial<Extract<KeChat, { t: "start" }>> = {}) {
		this.child = fork(BIN, ["server", "chat"], { cwd: b.root, execArgv: PRELOAD, env: env(b), stdio: ["ignore", "inherit", "inherit", "ipc"] });
		this.child.on("exit", (code) => (this.code = code));
		this.file = o.file ?? null;
		const images = join(b.data, "server", "gambar");
		mkdirSync(images, { recursive: true });
		this.screen = new Cermin("c1");
		this.child.on("message", (m: DariChat) => {
			this.got.push(m);
			if (m.t === "want" && this.allow) this.send({ t: "go" });
			if (m.t === "live") this.live = m.live;
			if (m.t === "file") this.file = m.path;
			if (m.t === "join") this.watching = true;
			if (m.t === "to" || (m.t === "out" && this.watching && m.lang !== "en")) {
				const whole = { ...m.m, chat: "c1" } as FromServer;
				this.screen.apply(fromServer(whole, ""));
			}
		});
		this.send({ t: "start", chat: "0199aaaa-0000-7000-8000-000000000001", folder: b.project, file: null, pick: {}, left: [], cut: null, mark: "a", lang: "id", images, daily: null, ...o });
	}

	send(m: KeChat): void {
		if (this.child.connected) this.child.send(m, () => {});
	}

	async until(what: string, ok: () => boolean, ms = 25_000): Promise<void> {
		const end = Date.now() + ms;
		while (!ok()) {
			if (Date.now() > end) throw new Error(`menunggu terlalu lama: ${what}; ${JSON.stringify(this.live)} ${JSON.stringify(this.got.slice(-6)).slice(0, 1_500)}`);
			await new Promise((r) => setTimeout(r, 10));
		}
	}

	private async reply(n: number): Promise<any> {
		await this.until(`jawaban ${n}`, () => this.got.some((m) => (m.t === "ok" || m.t === "fail") && m.n === n));
		const m = this.got.find((x) => (x.t === "ok" || x.t === "fail") && x.n === n)!;
		if (m.t === "fail") throw Object.assign(new Error(m.text), { code: m.code, extra: m.extra });
		return (m as any).data;
	}

	open(after?: string, limit?: number): Promise<any> {
		const n = ++this.n;
		this.send({ t: "watching", on: true });
		this.send({ t: "open", v: this.v, lang: "id", n, ...(after && { after }), ...(limit && { limit }) });
		return this.reply(n);
	}

	ask(m: Record<string, unknown>): Promise<any> {
		const n = ++this.n;
		this.send({ t: "ask", n, by: { device: "d_1", name: "HP" }, lang: "id", m: { id: n, chat: "c1", ...m } as any });
		return this.reply(n);
	}

	prompt(ref: string, text: string, more: Partial<Masuk> = {}): void {
		this.send({ t: "prompt", item: { ref, text, how: "steer", device: "d_1", lang: "id", ...more } });
	}

	/** Menjawab pertanyaan yang sedang terlihat di layar. */
	async choose(kind: string, choice: string, note?: string): Promise<void> {
		await this.until(`pertanyaan ${kind}`, () => this.screen.question?.kind === kind);
		const { q, card } = this.screen.question!;
		await this.ask({ t: "answer", q, choice, seen: cardSeen(card), ...(note !== undefined && { note }) });
	}

	stages(ref: string): string[] {
		return this.got.flatMap((m) => (m.t === "stage" && m.ref === ref ? [m.stage] : []));
	}

	/** Giliran selesai dan semuanya sudah dilepas. */
	quiet(): Promise<void> {
		return this.until("diam", () => this.live?.state === "idle" && !this.live.running && this.screen.state.phase === "idle");
	}

	async quit(): Promise<void> {
		if (this.code !== undefined) return;
		this.send({ t: "quit" });
		await this.until("proses berhenti", () => this.code !== undefined);
	}
}
