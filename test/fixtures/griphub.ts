/** Menjalankan `griphub` sungguhan di folder sementara, dengan router tiruan dan tanpa jaringan lain. */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK_KEY, type MockOptions, MockRouter } from "./mock-router.ts";

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
export const BIN = process.env.GRIPHUB_BIN ?? path("../../packages/cli/bin/griphub.js");

export interface Ran {
	code: number | null;
	stdout: string;
	stderr: string;
	ms: number;
}

export class Bench {
	readonly root = realpathSync(mkdtempSync(join(tmpdir(), "ghc-e2e-")));
	readonly project = join(this.root, "proyek");
	readonly data = join(this.root, "data");
	readonly mock: MockRouter;

	constructor(opts: MockOptions = {}) {
		this.mock = new MockRouter(opts);
		mkdirSync(this.project);
	}

	static async start(opts?: MockOptions): Promise<Bench> {
		const b = new Bench(opts);
		await b.mock.start();
		return b;
	}

	/** Setelan pengguna, sebelum griphub dibuka. */
	setting(data: Record<string, unknown>): void {
		mkdirSync(this.data, { recursive: true, mode: 0o700 });
		writeFileSync(join(this.data, "settings.json"), JSON.stringify({ version: 1, data }));
	}

	put(rel: string, text: string): void {
		mkdirSync(dirname(join(this.project, rel)), { recursive: true });
		writeFileSync(join(this.project, rel), text);
	}

	run(args: string[], env: NodeJS.ProcessEnv = {}, entry = BIN, input?: string): Promise<Ran> {
		const began = performance.now();
		const child = spawn(process.execPath, ["--import", path("./redirect-router.mjs"), entry, ...args], {
			cwd: this.project,
			stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
			env: { PATH: process.env.PATH, HOME: this.root, LANG: "C", GRIPHUB_CODE_HOME: this.data, GRIPHUB_API_KEY: this.mock.opts.key ?? MOCK_KEY, MOCK_ORIGIN: this.mock.origin, MOCK_BLOCKED: join(this.root, "blocked"), ...env },
		});
		let [stdout, stderr] = ["", ""];
		if (input !== undefined) child.stdin!.end(input);
		child.stdout!.on("data", (d) => (stdout += d));
		child.stderr!.on("data", (d) => (stderr += d));
		return new Promise((done, fail) => {
			child.on("error", fail);
			child.on("close", (code) => done({ code, stdout, stderr, ms: performance.now() - began }));
		});
	}

	/** Alamat selain router yang dicoba dihubungi. */
	get strangers(): string[] {
		const file = join(this.root, "blocked");
		return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
	}

	/** Isi semua berkas yang ditulis griphub; tautan ke berkas pi dilewati. */
	written(): Map<string, string> {
		const out = new Map<string, string>();
		const walk = (dir: string) => {
			for (const e of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
				if (e.isDirectory()) walk(join(dir, e.name));
				else if (e.isFile()) {
					try {
						out.set(join(dir, e.name), readFileSync(join(dir, e.name), "utf8"));
					} catch (x) {
						// Berkas sementara git milik titik simpan bisa sudah dihapus git di antara didaftar dan dibaca.
						if ((x as NodeJS.ErrnoException).code !== "ENOENT") throw x;
					}
				}
			}
		};
		walk(this.root);
		return out;
	}

	/** Baris riwayat chat, dari satu-satunya sesi yang ada. */
	session(): any[] {
		const files = [...this.written()].filter(([f]) => f.endsWith(".jsonl"));
		if (files.length !== 1) throw new Error(`expected one session, found ${files.length}`);
		return files[0]![1].trim().split("\n").map((l) => JSON.parse(l));
	}

	async stop(): Promise<void> {
		await this.mock.stop();
		// git milik titik simpan bisa masih menulis sebentar setelah griphub dimatikan, dan di mesin Mac GitHub itu bisa
		// belasan detik. Ditunggu tanpa menahan proses tes, bukan dihapus paksa sekali.
		for (let left = 60; ; left--) {
			try {
				return rmSync(this.root, { recursive: true, force: true });
			} catch (e) {
				if (left === 0 || !/^(?:ENOTEMPTY|EBUSY|EPERM)$/.test((e as NodeJS.ErrnoException).code ?? "")) throw e;
				await new Promise((r) => setTimeout(r, 500));
			}
		}
	}
}
