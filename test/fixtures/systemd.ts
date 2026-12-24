/**
 * Pengelola systemd pengguna yang sungguhan, di ruang mount dan cgroup sendiri: `/run`-nya kosong setiap kali menyala,
 * seperti mesin yang baru dihidupkan. Mesin yang menjalankan tes tidak tersentuh. Butuh root di Linux.
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SYSTEMD = ["/usr/lib/systemd/systemd", "/lib/systemd/systemd"].find((p) => existsSync(p));
const CGROUP = ["/sys/fs/cgroup/unified", "/sys/fs/cgroup"].find((p) => existsSync(join(p, "cgroup.procs")) && existsSync(join(p, "cgroup.controllers")));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SETUP = `
mount -t tmpfs tmpfs /run
mkdir -p /run/systemd/system /run/user/0
chmod 700 /run/user/0
umount -R /sys/fs/cgroup
mkdir -p /sys/fs/cgroup 2>/dev/null
mount -t cgroup2 none /sys/fs/cgroup
`;

export const canRunSystemd = (): boolean => {
	if (process.getuid?.() !== 0 || !SYSTEMD || !CGROUP) return false;
	return spawnSync("unshare", ["-m", "-C", "--propagation", "private", "sh", "-ec", `${SETUP}\ntrue`], { stdio: "ignore" }).status === 0;
};

export class Mesin {
	private readonly env: NodeJS.ProcessEnv;
	private readonly cg: string;
	private child: ChildProcess | null = null;

	constructor(env: NodeJS.ProcessEnv) {
		this.env = { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", XDG_RUNTIME_DIR: "/run/user/0", ...env };
		this.cg = join(CGROUP!, `griphub-uji-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
	}

	/** Menyalakan mesin. Yang dijadwalkan hidup sendiri akan hidup dari sini. */
	async boot(): Promise<void> {
		mkdirSync(this.cg, { recursive: true });
		const child = (this.child = spawn("sh", ["-ec", `echo $$ > "$CG/cgroup.procs"; exec unshare -m -C --propagation private sh -ec '${SETUP}\nexec "${SYSTEMD}" --user'`], { env: { ...this.env, CG: this.cg }, stdio: "ignore", cwd: "/" }));
		for (let i = 0; i < 200; i++) {
			if (/^(?:running|degraded)$/.test(this.run(["systemctl", "--user", "is-system-running"]).out.trim())) return;
			if (child.exitCode !== null) break;
			await wait(50);
		}
		throw new Error("systemd tidak menyala");
	}

	/** Menjalankan perintah di dalam mesinnya. */
	run(argv: string[], input = ""): { code: number | null; out: string } {
		const r = spawnSync("nsenter", ["-t", String(this.child!.pid), "-m", "-C", ...argv], { encoding: "utf8", env: this.env, input, timeout: 60_000 });
		return { code: r.status, out: `${r.stdout}${r.stderr}` };
	}

	private tree(dir = this.cg): string[] {
		return [...readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory()).flatMap((f) => this.tree(join(dir, f))), dir];
	}

	/** Listrik padam: semua proses hilang seketika, tanpa sempat pamit. */
	async cut(): Promise<void> {
		if (!existsSync(this.cg)) return;
		for (let i = 0; i < 100; i++) {
			const pids = this.tree().flatMap((d) => readFileSync(join(d, "cgroup.procs"), "utf8").split("\n").filter(Boolean).map(Number));
			if (!pids.length) break;
			for (const p of pids) {
				try {
					process.kill(p, "SIGKILL");
				} catch {}
			}
			await wait(20);
		}
		for (const d of this.tree()) {
			try {
				rmdirSync(d);
			} catch {}
		}
	}
}

