/** Menjalankan host tiruan sebagai proses untuk uji, dan menyalakannya lagi seperti systemd (Restart=always). */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const HOST_SCRIPT = fileURLToPath(new URL("./host-tiruan.ts", import.meta.url));
export const ATTACH_SCRIPT = fileURLToPath(new URL("./attach-tiruan.cjs", import.meta.url));

export class HostProcess {
	child: ChildProcess | null = null;
	epoch = "";
	starts = 0;
	private wanted = true;
	readonly sock: string;
	readonly home: string;
	readonly env: Record<string, string>;
	constructor(home: string, env: Record<string, string> = {}) {
		this.home = home;
		this.env = env;
		this.sock = join(home, ".griphub", "host.sock");
		mkdirSync(join(home, ".griphub"), { recursive: true, mode: 0o700 });
	}
	start(): Promise<string> {
		return new Promise((resolve, reject) => {
			const child = spawn(process.execPath, [HOST_SCRIPT, this.sock], { env: { ...process.env, HOME: this.home, ...this.env }, stdio: ["ignore", "pipe", "inherit"] });
			this.child = child;
			this.starts++;
			let out = "";
			child.stdout!.setEncoding("utf8");
			child.stdout!.on("data", (d: string) => {
				out += d;
				const m = /ready (\w+)/.exec(out);
				if (m) {
					this.epoch = m[1]!;
					resolve(this.epoch);
				}
			});
			child.once("exit", (code) => {
				if (!this.epoch) reject(new Error(`host exited ${code}`));
				if (this.child === child && this.wanted) {
					this.epoch = "";
					void this.start().catch(() => {});
				}
			});
		});
	}
	/** Menunggu host yang dinyalakan ulang siap. */
	async restarted(previous: string): Promise<string> {
		for (let i = 0; i < 800; i++) {
			if (this.epoch && this.epoch !== previous) return this.epoch;
			await new Promise((r) => setTimeout(r, 25));
		}
		throw new Error("host did not come back");
	}
	stop() {
		this.wanted = false;
		this.child?.kill("SIGTERM");
	}
}
