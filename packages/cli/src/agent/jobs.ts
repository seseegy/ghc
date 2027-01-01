/**
 * Pekerjaan latar: perintah panjang yang tetap berjalan sementara agent dan pengguna bekerja. Saat selesai, chat dipanggil
 * dengan hasilnya. Semuanya berhenti bila chat ditutup; tidak ada yang tertinggal di perangkat.
 */

export type JobState = "running" | "done" | "failed" | "timeout" | "stopped";

export interface Job {
	id: number;
	title: string;
	command: string;
	state: JobState;
	started: number;
	ended: number | null;
	code: number | null;
	/** Akhir keluarannya selama berjalan; setelah selesai, keluaran penuh. */
	output: string;
	/** Seluruh keluarannya sejauh ini, selagi berjalan. */
	whole?: () => string;
	/** Siapa yang menghentikan. */
	by: "user" | "agent" | null;
	/** Diizinkan berjalan di luar sandbox. */
	outside: boolean;
}

export interface JobResult {
	output: string;
	code: number | null;
	ended: "exit" | "timeout" | "aborted";
}

export interface JobHost {
	run(j: Job, signal: AbortSignal, seconds: number, onData: (tail: string) => void): Promise<JobResult>;
	/** Selesai dengan cara apa pun, kecuali karena chat ditutup. */
	ended(j: Job): void;
}

export const MAX_JOBS = 5;
export const JOB_MINUTES = 60;
/** Giliran yang dimulai pekerjaan latar tanpa pesan pengguna di antaranya. */
export const MAX_AUTO_TURNS = 30;

export class Jobs {
	private readonly h: JobHost;
	readonly all: Job[] = [];
	private readonly running = new Map<Job, { abort: AbortController; done: Promise<void> }>();
	private closing = false;

	constructor(h: JobHost) {
		this.h = h;
	}

	get active(): Job[] {
		return [...this.running.keys()];
	}

	find(id: unknown): Job | undefined {
		return this.all.find((j) => j.id === Number(id));
	}

	start(title: string, command: string, outside = false): Job {
		const j: Job = { id: this.all.length + 1, title, command, state: "running", started: Date.now(), ended: null, code: null, output: "", by: null, outside };
		const abort = new AbortController();
		this.all.push(j);
		const done = this.h
			.run(j, abort.signal, JOB_MINUTES * 60, (tail) => (j.output = tail))
			.catch((e): JobResult => ({ output: String((e as Error).message), code: null, ended: "exit" }))
			.then((r) => {
				j.output = r.output;
				delete j.whole;
				j.code = r.code;
				j.ended = Date.now();
				j.state = r.ended === "aborted" ? "stopped" : r.ended === "timeout" ? "timeout" : r.code === 0 ? "done" : "failed";
				this.running.delete(j);
				if (!this.closing) this.h.ended(j);
			});
		this.running.set(j, { abort, done });
		return j;
	}

	async stop(j: Job, by: "user" | "agent"): Promise<void> {
		const r = this.running.get(j);
		if (!r) return;
		j.by = by;
		r.abort.abort();
		await r.done;
	}

	/** Chat ditutup: semuanya berhenti tanpa memanggil siapa pun. */
	async close(): Promise<void> {
		this.closing = true;
		const all = [...this.running.values()];
		for (const r of all) r.abort.abort();
		await Promise.race([Promise.all(all.map((r) => r.done)), new Promise((r) => setTimeout(r, 3_000).unref())]);
		this.all.length = 0;
		this.running.clear();
		this.closing = false;
	}
}

/** Yang dibaca model saat pekerjaannya selesai. [text] sudah disaring dan dipotong. */
export function jobNews(j: Job, text: string): string {
	const how = j.state === "stopped" ? "was stopped by the user" : j.state === "timeout" ? `was stopped after ${JOB_MINUTES} minutes` : j.code === 0 ? "finished successfully" : `failed with exit code ${j.code ?? "unknown"}`;
	return `Background job ${j.id} (${j.title}) ${how} after ${Math.max(1, Math.round(((j.ended ?? Date.now()) - j.started) / 1000))} seconds.\nCommand: ${j.command}\n\n<job-output>\n${text || "(no output)"}\n</job-output>\n\nThis message is automatic, not from the user. Continue the task it belongs to; if nothing is left to do, tell the user the result in one or two sentences.`;
}
