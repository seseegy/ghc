/**
 * Perintah otomasi yang jalan tanpa agent: sebagai syarat sebelum agent dibangunkan, atau sebagai otomasinya sendiri.
 * Dijalankan di proses anak yang selesai sesudahnya, supaya perintah yang berat atau folder yang besar tidak menahan HP.
 *
 * Izinnya memakai aturan "Selalu" yang sudah ada: disetujui sekali saat otomasinya disimpan, dan gugur bila isi skripnya
 * berubah. Perintah yang di chat pun tidak boleh diingat tidak bisa dipakai di sini.
 */

import { type ChildProcess, fork, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { analyze, checkCommand, gitPlaces, headTail, isObject, looksBlocked, maskSecrets, permissionStore, type PolicyRule, probeSandbox, readStore, realTarget, sandboxCommand, sandboxProfile, type Unit, untrusted } from "@griphub-code/core";
import { runShell } from "../../cli/src/agent/tools.ts";
import { openServices, type Services } from "../../cli/src/services.ts";

export const CHECK_MS = 60 * 60_000;
export const MAX_CHECKS = 2;
/** Yang disimpan di riwayat, dan yang dibaca agent. */
const SHORT = 1_000;
const EVIDENCE = 12_000;

/** Yang disetujui pengguna: aturan untuk perintahnya, dan sidik isi skrip yang disebut di sana. */
export interface Setuju {
	rules: PolicyRule[];
	seal: string;
}
/** `forbidden`: dilarang pengguna. `always`: harus ditanyakan setiap kali. `secret`: membaca kunci. `changed`: isinya tidak lagi sama. */
export type Tolak = "forbidden" | "always" | "secret" | "changed";
export interface Keluaran {
	code: number | null;
	ended: "exit" | "timeout" | "aborted";
	/** Untuk agent. */
	output: string;
	/** Akhirnya saja, untuk riwayat dan kabar. */
	tail: string;
	/** Sidik seluruh keluaran beserta kodenya. */
	hash: string;
	ms: number;
}
export type Soal = { t: "approve"; command: string; folder: string } | { t: "run"; command: string; folder: string; approval: Setuju; ms: number };
export type Jawab = { t: "approved"; approval: Setuju } | { t: "no"; why: Tolak } | { t: "ran"; result: Keluaran } | { t: "error"; text: string };

// --- izin -------------------------------------------------------------------------------------------------------------

const CODE = /\.(?:[cm]?[jt]sx?|py|rb|go|sh|bash|zsh|fish|ps1|pl|php|lua|r|jl|exs?|clj|groovy|gradle|kts|java|scala|swift|dart|cr|nim|sql)$/i;
/** Menjalankan program dari proyek atau dari paket, yang belum tentu dikenal pemeriksa perintah. */
const RUNS = new Set(["runs_project", "installs", "unknown_command"]);
/** Perantara di depan alat yang sebenarnya. */
const VIA = new Set(["npx", "bunx", "pnpx", "uvx", "npm", "pnpm", "yarn", "bun", "uv", "poetry", "pipenv", "bundle", "exec", "dlx", "x", "run", "python", "python3", "-m", "-y", "--yes"]);
/** Alat yang membaca berkas yang disebut tanpa menjalankannya. Berkas itu memang diharapkan berubah. */
const READS = new Set(["eslint", "prettier", "tsc", "vue-tsc", "biome", "oxlint", "stylelint", "ruff", "black", "isort", "mypy", "pyright", "flake8", "pylint", "rubocop", "shellcheck", "shfmt", "gofmt"]);
/** Pilihan alat itu yang isinya kode yang ikut dijalankan. */
const LOADS = /^(?:-[cfr]|--(?:config|format|formatter|require|import|plugin|rulesdir))$/;

/** `node ./cek`, `node .`, dan `python -m alat.cek` tidak menyebut nama berkasnya dengan lengkap. */
const GUESS = [".js", ".ts", ".mjs", ".cjs", ".py", "/index.js", "/index.ts", "/__main__.py"];

/** Kata-kata satu perintah yang bisa menyebut kode yang dijalankannya. */
function runs(u: Unit): string[] {
	const argv = u.argv ?? [];
	const short = (w: string) => GUESS.map((x) => w + x);
	if (u.findings.some((f) => f.reason === "runs_script")) return argv.flatMap((w) => [w, ...(w.startsWith("-") ? [] : short(w))]);
	if (!u.findings.some((f) => RUNS.has(f.reason))) return [];
	// `--config=./a.js`, `tes/a.py::test_satu`, dan `tes/a.spec.ts:12`.
	const words = argv.flatMap((w, i) => {
		const [, option, value] = /^(--?[\w-]+)=(.+)$/s.exec(w) ?? [];
		return [{ option: option ?? (argv[i - 1] ?? ""), word: (value ?? w).replace(/::.*$|(?::\d+)+$/s, "") }];
	});
	// Pilihan lain di depan alatnya bisa mengganti apa yang dijalankan, jadi alatnya tidak lagi dianggap pasti.
	const tool = argv.find((w) => !VIA.has(w)) ?? "";
	const reads = READS.has(tool.replace(/(?<=.)@[^/]*$/, ""));
	return words.flatMap(({ option, word }) => {
		if (reads && !LOADS.test(option)) return [];
		if (CODE.test(word)) return [word];
		return option === "-m" ? short(word.replaceAll(".", "/")) : /^\.?\.?\//.test(word) ? short(word) : [];
	});
}

/** Aturan "Selalu" hanya melihat nama berkas skripnya; di sini isinya ikut, karena tidak ada yang melihatnya jalan. */
function sealOf(units: Unit[], folder: string): string {
	const root = realTarget(folder) ?? folder;
	const hash = createHash("sha256");
	let any = false;
	for (const u of units) {
		for (const word of runs(u)) {
			const file = realTarget(resolve(join(root, u.at ?? ""), word));
			try {
				if (!file || !statSync(file).isFile() || statSync(file).size > 4 * 1024 * 1024) continue;
				hash.update(`${file}\0`).update(readFileSync(file));
				any = true;
			} catch {}
		}
	}
	return any ? hash.digest("hex").slice(0, 32) : "";
}

interface Tempat {
	folder: string;
	dataDir: string;
	home?: string;
	/** Larangan pengguna untuk proyek ini. */
	denied: PolicyRule[];
}

export function approve(command: string, o: Tempat): Setuju | Tolak {
	const ctx = { project: o.folder, home: o.home ?? homedir(), dataDir: o.dataDir };
	const v = checkCommand(command, ctx, "ask_risky", o.denied);
	if (v.forbidden) return "forbidden";
	const a = analyze(command, ctx);
	if (a.units.some((u) => u.findings.some((f) => f.category === "secret"))) return "secret";
	if (v.decision !== "allow" && !v.always.length) return "always";
	return { rules: v.always, seal: sealOf(a.units, o.folder) };
}

export function stillApproved(command: string, given: Setuju, o: Tempat): Tolak | null {
	const ctx = { project: o.folder, home: o.home ?? homedir(), dataDir: o.dataDir };
	const v = checkCommand(command, ctx, "ask_risky", o.denied, given.rules);
	if (v.forbidden) return "forbidden";
	return v.decision === "allow" && sealOf(analyze(command, ctx).units, o.folder) === given.seal ? null : "changed";
}

// --- proses anak ------------------------------------------------------------------------------------------------------

const denied = (s: Services, folder: string): PolicyRule[] => (readStore(permissionStore(s.paths.permissions))[folder] ?? []).filter((r) => r.effect === "deny");

/** Dimatikan bersama semua yang dimulainya, juga saat induknya hilang. */
function shell(live: { child: ChildProcess | null }) {
	return {
		exec: (command: string, cwd: string, o: { onData: (b: Buffer) => void; timeout?: number; env?: NodeJS.ProcessEnv }) =>
			new Promise<{ exitCode: number | null }>((done, fail) => {
				const child = spawn("bash", ["-c", command], { cwd, env: o.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
				live.child = child;
				let late = false;
				const timer = setTimeout(() => {
					late = true;
					killAll(child);
				}, (o.timeout ?? 0) * 1_000);
				child.stdout.on("data", o.onData);
				child.stderr.on("data", o.onData);
				child.once("error", (e) => {
					clearTimeout(timer);
					fail(e);
				});
				// Yang ditinggalkan di latar bisa menahan pipanya terbuka; perintahnya sendiri sudah selesai.
				child.once("exit", (code) => {
					clearTimeout(timer);
					setTimeout(() => {
						killAll(child);
						late ? fail(new Error(`timeout:${o.timeout}`)) : done({ exitCode: code });
					}, 50);
				});
			}),
	};
}

function killAll(child: ChildProcess | null): void {
	try {
		if (child?.pid) process.kill(-child.pid, "SIGKILL");
	} catch {}
}

async function run(q: Extract<Soal, { t: "run" }>, s: Services, live: { child: ChildProcess | null }): Promise<Keluaran> {
	const places = { project: q.folder, home: homedir(), dataDir: s.paths.dir };
	const [{ kind }, git] = s.settings.sandbox ? await Promise.all([probeSandbox(), gitPlaces(q.folder)]) : [{ kind: null }, { dirs: [], signs: false }];
	const profile = sandboxProfile(analyze(q.command, places).units, git.signs);
	const boxed = kind && profile !== "none";
	const command = boxed ? sandboxCommand(kind, q.command, { ...places, gitDirs: git.dirs }, profile) : q.command;
	const env = Object.fromEntries(Object.entries({ ...process.env, ...s.hidden, CI: "1" }).filter(([k]) => !/^(?:PI_|GRIPHUB_)/.test(k)));
	const r = await runShell(shell(live) as unknown as Parameters<typeof runShell>[0], { command, cwd: q.folder, env, timeout: q.ms / 1_000 });
	const safe = maskSecrets(r.output.trimEnd(), (k) => `[hidden: ${k.replace("_", " ")}]`).text;
	const note = boxed && r.ended === "exit" && r.code && looksBlocked(r.output) ? "\n\n[This ran in a sandbox: writing is only possible inside the project, the temp folder and package caches. That may be the only reason it failed.]" : "";
	const last = safe.trim().split("\n").slice(-12).join("\n");
	return {
		code: r.code, ended: r.ended, ms: Math.round(r.ms), hash: createHash("sha256").update(`${r.code}\0${r.output}`).digest("hex").slice(0, 32),
		output: headTail(safe, (n) => `[... ${n} lines left out ...]`, 200, EVIDENCE).text + note, tail: [...last].slice(-SHORT).join(""),
	};
}

/** `griphub server periksa`, hanya dari layanan: satu soal, satu jawaban, lalu selesai. */
export function checkProcess(): Promise<number> {
	return new Promise((done) => {
		const live: { child: ChildProcess | null } = { child: null };
		process.on("disconnect", () => {
			killAll(live.child);
			process.exit(0);
		});
		for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => {});
		process.once("message", async (q: Soal) => {
			let a: Jawab;
			try {
				const s = openServices("en");
				const at: Tempat = { folder: q.folder, dataDir: s.paths.dir, denied: denied(s, q.folder) };
				if (q.t === "approve") {
					const r = approve(q.command, at);
					a = typeof r === "string" ? { t: "no", why: r } : { t: "approved", approval: r };
				} else {
					const no = stillApproved(q.command, q.approval, at);
					a = no ? { t: "no", why: no } : { t: "ran", result: await run(q, s, live) };
				}
			} catch (e) {
				a = { t: "error", text: String((e as Error)?.message ?? e).slice(0, 500) };
			}
			process.send!(a, undefined, undefined, () => done(0));
		});
	});
}

/** Dibaca agent bersama pesannya, dan disembunyikan dari tampilan seperti lampiran lain. */
export const checkBlock = (command: string, r: Keluaran): string =>
	`<attached-file path="check-output" kind="check">\nBefore waking you, this automation ran \`${command}\` in the project folder. It ended with exit code ${r.code} after ${Math.round(r.ms / 1_000)} seconds.\n${untrusted("check-output", r.output || "(no output)").replaceAll("</attached-file", "<\\/attached-file")}\n</attached-file>`;

/** Otomasi yang dikerjakan subagent bernama. Yang menjaganya pemeriksa izin; ini hanya supaya agent utama langsung ke sana. */
export const agentBlock = (id: string): string =>
	`<attached-file path="automation" kind="check">\nThe user set this automation to be done by the prepared subagent "${id}". Call subagent with agent "${id}" and give it the whole task, with everything attached here that it needs: it sees nothing of this chat. You can only read here yourself. When its report is back, give the user the result in a few sentences.\n</attached-file>`;

// --- di layanan -------------------------------------------------------------------------------------------------------

/** Menjalankan proses anak itu, paling banyak [MAX_CHECKS] bersamaan. Persetujuan tidak ikut antre: ada yang menunggunya. */
export class Pemeriksa {
	private readonly program: { file: string; args: string[]; execArgv: string[]; env: NodeJS.ProcessEnv };
	private readonly live = new Set<ChildProcess>();
	private readonly queue: (() => void)[] = [];
	private running = 0;
	private closed = false;

	constructor(program: Pemeriksa["program"]) {
		this.program = program;
	}

	private ask(q: Soal, ms: number, signal?: AbortSignal): Promise<Jawab> {
		return new Promise((done) => {
			const { file, args, execArgv, env } = this.program;
			const child = fork(file, [...args, "server", "periksa"], { cwd: homedir(), execArgv, env, stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "json" });
			this.live.add(child);
			let over = false;
			const end = (a: Jawab) => {
				if (over) return;
				over = true;
				clearTimeout(late);
				signal?.removeEventListener("abort", stop);
				this.live.delete(child);
				if (child.connected) child.disconnect();
				done(a);
			};
			const late = setTimeout(() => {
				child.kill("SIGKILL");
				end({ t: "error", text: "the check did not answer" });
			}, ms);
			// Prosesnya mematikan perintahnya begitu salurannya putus.
			const stop = () => end({ t: "error", text: "stopped" });
			signal?.addEventListener("abort", stop, { once: true });
			child.once("error", (e) => end({ t: "error", text: e.message }));
			child.once("exit", (code) => end({ t: "error", text: `the check process stopped (${code})` }));
			child.once("message", (a) => end(isObject(a) ? (a as unknown as Jawab) : { t: "error", text: "bad answer" }));
			child.send(q, () => {});
		});
	}

	async approve(command: string, folder: string): Promise<Setuju | Tolak> {
		const a = await this.ask({ t: "approve", command, folder }, 60_000);
		if (a.t === "approved") return a.approval;
		if (a.t === "no") return a.why;
		throw new Error(a.t === "error" ? a.text : "bad answer");
	}

	/** Null: dihentikan lewat [signal], atau layanannya sedang berhenti, jadi tidak ada hasil yang bisa dipercaya. */
	async run(command: string, folder: string, approval: Setuju, signal?: AbortSignal, ms = CHECK_MS): Promise<Keluaran | Tolak | null> {
		if (this.running < MAX_CHECKS) this.running++;
		else if (!(await this.turn(signal))) return null;
		try {
			if (this.closed || signal?.aborted) return null;
			const a = await this.ask({ t: "run", command, folder, approval, ms }, ms + 30_000, signal);
			if (this.closed || signal?.aborted) return null;
			if (a.t === "ran") return a.result;
			if (a.t === "no") return a.why;
			throw new Error(a.t === "error" ? a.text : "bad answer");
		} finally {
			const next = this.queue.shift();
			if (next) next();
			else this.running--;
		}
	}

	/** Menunggu giliran. Salah bila dihentikan selagi menunggu. */
	private turn(signal: AbortSignal | undefined): Promise<boolean> {
		return new Promise((done) => {
			const go = () => {
				signal?.removeEventListener("abort", leave);
				done(true);
			};
			const leave = () => {
				const at = this.queue.indexOf(go);
				if (at < 0) return;
				this.queue.splice(at, 1);
				done(false);
			};
			this.queue.push(go);
			signal?.addEventListener("abort", leave, { once: true });
		});
	}

	/** Prosesnya sendiri mematikan perintahnya begitu salurannya putus. */
	stop(): void {
		this.closed = true;
		for (const c of this.live) if (c.connected) c.disconnect();
		for (const go of this.queue.splice(0)) go();
	}
}
