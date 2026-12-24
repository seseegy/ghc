/** Menjalankan tes proyek setelah agent mengubah kode, dan menilai hasilnya. Putaran perbaikannya ada di Engine. */

import { compareTests, detectTests, failureKey, headTail, isDocs, isTestFile, type Checkpoints, type Point, saveTestApproval, testApproval, type TestChange, type TestCommand, type TestCounts, testResult, type TestResult, type TestShift } from "@griphub-code/core";
import type { runShell } from "./tools.ts";

/** `none`: proyek ini tidak punya tes. `declined`: pengguna memilih tidak. `not_run`: tidak boleh dijalankan di sini. */
export type TestStatus = TestResult | "none" | "declined" | "not_run";

export interface TestOutcome {
	v: 1;
	status: TestStatus;
	command: string | null;
	ms: number;
	counts: TestCounts | null;
	/** Apa yang terjadi pada tesnya sendiri; null bila tidak bisa diperiksa. */
	shift: TestShift | null;
	/** Perintah tesnya sendiri berubah di giliran ini. */
	redefined: boolean;
	/** Putaran perbaikan yang sudah dijalankan sebelum hasil ini. */
	round: number;
	rounds: number;
	/** Agent sudah menjalankannya sendiri setelah perubahan terakhir. */
	byAgent: boolean;
	/** Awal dan akhir keluarannya, untuk layar. */
	tail: string;
}

/** Lulus tanpa catatan. Tes yang berkurang atau perintah yang diganti tidak dihitung. */
export const cleanPass = (o: TestOutcome): boolean => o.status === "passed" && o.shift?.state !== "weakened" && !o.redefined;

export type TestAnswer = "always" | "once" | "never" | "skip";

export interface VerifyHost {
	project: string;
	store: string;
	setting: () => string;
	shell: (command: string, signal: AbortSignal, onData: (tail: string) => void) => ReturnType<typeof runShell>;
	/** Boleh tanpa bertanya, misalnya lewat `--allow`; `never` bila aturan keras menolaknya. */
	policy: (command: string) => "allow" | "bypass" | "ask" | "never";
	/** null: tidak ada yang bisa ditanya. */
	ask: ((cmd: TestCommand, signal: AbortSignal) => Promise<TestAnswer>) | null;
	started: (command: string, round: number) => void;
	output: (tail: string) => void;
}

export class Verifier {
	private readonly h: VerifyHost;
	/** Jumlah tes yang terakhir lulus di chat ini, per perintah. */
	private readonly most = new Map<string, number>();
	/** Sudah dijawab "sekali ini" atau "lewati" untuk isi yang sama; tidak ditanyakan lagi di giliran yang sama. */
	private answered: { hash: string; run: boolean } | null = null;

	constructor(h: VerifyHost) {
		this.h = h;
	}

	detect(): Promise<TestCommand | null> {
		return detectTests(this.h.project, this.h.setting() || undefined);
	}

	/** Dipanggil di awal setiap giliran. */
	fresh(): void {
		this.answered = null;
	}

	/** Berkas yang berubah sejak [before], dan perubahan pada tesnya. */
	async changes(cp: Checkpoints, before: Point): Promise<{ code: boolean; tests: TestChange[] }> {
		const all = await cp.states([{ label: "", before, after: null }]);
		const tests: TestChange[] = [];
		for (const c of all.slice(0, 2_000)) {
			if (!isTestFile(c.path)) continue;
			tests.push({ path: c.path, before: await cp.text(c.was), after: await cp.text(c.now) });
			if (tests.length >= 200) break;
		}
		return { code: all.some((c) => !isDocs(c.path)), tests };
	}

	/** Perintah agent ini adalah perintah tes yang sudah disetujui, dengan isi yang sama. */
	async approved(command: string): Promise<boolean> {
		const cmd = await this.detect();
		return cmd !== null && sameCommand(command, cmd) && testApproval(this.h.store, this.h.project, cmd) === "allowed";
	}

	/** Apakah boleh jalan sekarang; bertanya bila perlu. */
	private async allowed(cmd: TestCommand, redefined: boolean, signal: AbortSignal): Promise<"run" | "declined" | "not_run"> {
		const policy = this.h.policy(cmd.command);
		if (policy === "never") return "not_run";
		const saved = testApproval(this.h.store, this.h.project, cmd);
		if (saved === "refused") return "declined";
		// Aturan "Selalu" menyebut nama perintahnya, bukan isinya: isi yang baru saja diganti agent tetap ditanyakan.
		if (saved === "allowed" || policy === "bypass" || (policy === "allow" && !(redefined && this.h.ask))) return "run";
		if (this.answered?.hash === cmd.hash) return this.answered.run ? "run" : "declined";
		if (!this.h.ask) return "not_run";
		const a = await this.h.ask(cmd, signal);
		if (signal.aborted) return "declined";
		if (a === "always" || a === "never") await saveTestApproval(this.h.store, this.h.project, cmd, a === "always");
		const run = a === "always" || a === "once";
		this.answered = { hash: cmd.hash, run };
		return run ? "run" : "declined";
	}

	async check(o: { round: number; rounds: number; baseline: TestCommand | null; tests: TestChange[] | null; agentRan: { command: string; ms: number; output: string } | null; signal: AbortSignal }): Promise<{ outcome: TestOutcome; evidence: string; key: string }> {
		const cmd = await this.detect();
		const shift = o.tests && compareTests(o.tests);
		const base: TestOutcome = { v: 1, status: "none", command: cmd?.command ?? null, ms: 0, counts: null, shift, redefined: false, round: o.round, rounds: o.rounds, byAgent: false, tail: "" };
		if (!cmd) {
			// Perintah tesnya dihapus di giliran ini: bukan proyek tanpa tes.
			return { outcome: { ...base, redefined: o.baseline !== null }, evidence: "", key: "" };
		}
		const redefined = o.baseline !== null && o.baseline.hash !== cmd.hash;
		if (o.agentRan && !redefined && sameCommand(o.agentRan.command, cmd)) {
			const { result, counts } = testResult({ code: 0, ended: "exit", output: o.agentRan.output });
			if (result === "passed") return { outcome: this.fewer({ ...base, status: "passed", counts, ms: o.agentRan.ms, byAgent: true }), evidence: "", key: "" };
		}
		const may = await this.allowed(cmd, redefined, o.signal);
		if (may !== "run") return { outcome: { ...base, redefined, status: may }, evidence: "", key: "" };
		const cut = (body: string, lines: number, bytes: number) => headTail(body, (n) => `[... ${n} lines left out ...]`, lines, bytes).text;
		this.h.started(cmd.command, o.round);
		const r = await this.h.shell(cmd.command, o.signal, (tail) => this.h.output(tail));
		const { result, counts } = testResult(r);
		const text = r.output.trimEnd();
		const outcome = this.fewer({ ...base, redefined, status: result, counts, ms: Math.round(r.ms), tail: cut(text, 120, 6_000) });
		const evidence = cut(text, 200, 12_000);
		return { outcome, evidence, key: failureKey(text) };
	}

	/** Tes yang tidak lagi jalan ketahuan juga dari jumlahnya, misalnya bila yang diubah adalah pola pencarian berkasnya. */
	private fewer(o: TestOutcome): TestOutcome {
		if (o.status !== "passed" || !o.command || !o.counts) return o;
		const ran = o.counts.total - o.counts.skipped;
		const most = this.most.get(o.command) ?? 0;
		// Pengurangan yang sudah dilaporkan sekali tidak dilaporkan lagi.
		this.most.set(o.command, ran);
		const gone = most - ran;
		if (gone <= 0 || !o.shift || o.shift.state === "weakened") return o;
		return { ...o, shift: { ...o.shift, state: "weakened", tests: gone } };
	}
}

/** `npm test`, `npm run test`, dan isinya sendiri sama saja; pipa tidak, karena menyembunyikan kode keluarnya. */
export function sameCommand(ran: string, cmd: TestCommand): boolean {
	const tidy = (s: string) => s.trim().replace(/^cd\s+\S+\s*&&\s*/, "").replace(/\s+2>&1$/, "").replace(/^CI=\S+\s+/, "").replace(/\s+/g, " ");
	const a = tidy(ran);
	return a === cmd.command || a.replace(/^(npm|pnpm|yarn|bun) (?:run )?(?:test|t)$/, "$1 test") === cmd.command.replace(" run ", " ") || (!cmd.runs.includes("\n") && a === tidy(cmd.runs));
}

export const failurePrompt = (o: TestOutcome, evidence: string): string => {
	const how = o.status === "timeout" ? "did not finish in time and was stopped" : o.counts?.failed ? `failed: ${o.counts.failed} of ${o.counts.total} tests` : "failed";
	return `The project's tests ran after your changes and ${how}.
Command: ${o.command}

<test-output>
${evidence}
</test-output>

Find the cause and fix the code. Do not delete, skip or loosen tests to make them pass; change a test only when the behaviour the user asked for makes it wrong, and say so. If these failures are not caused by your changes, leave them and say that in one short sentence. The same command runs again by itself after you finish.`;
};

export const weakenedPrompt = (o: TestOutcome): string => `The tests pass now, but the test code lost checks while you were fixing the failure (${[o.shift!.tests && `${o.shift!.tests} tests removed`, o.shift!.checks && `${o.shift!.checks} assertions removed`, o.shift!.skips && `${o.shift!.skips} tests skipped`].filter(Boolean).join(", ")}; files: ${o.shift!.files.slice(0, 10).join(", ")}). Put them back and fix the code instead. If the user asked for exactly this, or the old check was wrong for the requested behaviour, keep it and explain that in one or two sentences.`;
