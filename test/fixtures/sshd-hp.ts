/** `sshd` asli tanpa ForceCommand, seperti di server pengguna: yang membatasi HP hanya baris di authorized_keys. */

import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { Duplex } from "node:stream";
import { BIN, type Bench } from "./griphub.ts";
import { env, PRELOAD } from "./proses-chat.ts";
import { SSHD } from "./sshd.ts";

const freePort = () => new Promise<number>((done) => {
	const s = net.createServer().listen(0, "127.0.0.1", () => {
		const { port } = s.address() as net.AddressInfo;
		s.close(() => done(port));
	});
});

export class SshdHp {
	readonly dir: string;
	readonly keys: string;
	/** Pembungkus seperti buatan pasang.sh, dengan environment tes. */
	readonly launcher: string;
	port = 0;
	private child: ChildProcess | null = null;
	private readonly known: string;

	constructor(b: Bench) {
		this.dir = join(b.root, "sshd");
		mkdirSync(this.dir, { recursive: true });
		this.keys = join(b.root, ".ssh", "authorized_keys");
		this.launcher = join(b.root, ".local", "bin", "griphub");
		this.known = join(this.dir, "known_hosts");
		mkdirSync(dirname(this.launcher), { recursive: true });
		const vars = Object.entries({ ...env(b), MOCK_KEEP: "1", GRIPHUB_TEST_RULES: process.env.GRIPHUB_TEST_RULES ?? "" }).map(([k, v]) => `export ${k}='${v}'`).join("\n");
		writeFileSync(this.launcher, `#!/bin/sh\n# dibuat oleh pasang.sh GripHub Code\n${vars}\nexec "${process.execPath}" ${PRELOAD.join(" ")} "${BIN}" "$@"\n`);
		chmodSync(this.launcher, 0o755);
		execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(this.dir, "host")]);
	}

	/** Membuat kunci HP dan mengembalikan bagian publiknya. */
	key(name: string, type = "ecdsa"): string {
		const file = join(this.dir, name);
		if (!existsSync(file)) execFileSync("ssh-keygen", ["-q", "-t", type, ...(type === "ecdsa" ? ["-b", "256"] : []), "-N", "", "-C", "", "-f", file]);
		return readFileSync(`${file}.pub`, "utf8").trim().split(" ").slice(0, 2).join(" ");
	}

	async start(): Promise<void> {
		if (process.getuid?.() === 0 && !existsSync("/run/sshd")) mkdirSync("/run/sshd", { mode: 0o755 });
		this.port = await freePort();
		writeFileSync(join(this.dir, "config"), [
			`Port ${this.port}`, "ListenAddress 127.0.0.1", `HostKey ${join(this.dir, "host")}`, `PidFile ${join(this.dir, "pid")}`, `AuthorizedKeysFile ${this.keys}`,
			"StrictModes no", "PasswordAuthentication no", "KbdInteractiveAuthentication no", "UsePAM no", "PermitRootLogin prohibit-password",
			"AllowTcpForwarding yes", "AllowAgentForwarding yes", "PermitTTY yes", "Subsystem sftp internal-sftp", "LogLevel VERBOSE", "",
		].join("\n"));
		writeFileSync(this.known, `[127.0.0.1]:${this.port} ${readFileSync(join(this.dir, "host.pub"), "utf8")}`);
		this.child = spawn(SSHD!, ["-D", "-E", join(this.dir, "log"), "-f", join(this.dir, "config")], { stdio: "ignore" });
		for (let i = 0; i < 100; i++) {
			const up = await new Promise<boolean>((r) => {
				const s = net.connect(this.port, "127.0.0.1");
				s.once("connect", () => (s.destroy(), r(true)));
				s.once("error", () => r(false));
			});
			if (up) return;
			await new Promise((r) => setTimeout(r, 50));
		}
		throw new Error(`sshd: ${readFileSync(join(this.dir, "log"), "utf8")}`);
	}

	args(name: string, more: string[] = []): string[] {
		return ["-F", "/dev/null", "-i", join(this.dir, name), "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", `UserKnownHostsFile=${this.known}`, "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=5", ...more, "-p", String(this.port), `${userInfo().username}@127.0.0.1`];
	}

	/** Sambungan seperti milik app: masukan dan keluaran satu perintah SSH. */
	dial(name: string): { stream: Duplex; child: ChildProcess } {
		const child = spawn("ssh", this.args(name), { stdio: ["pipe", "pipe", "ignore"] });
		const stream = Duplex.from({ readable: child.stdout!, writable: child.stdin! });
		stream.on("error", () => {});
		child.on("exit", () => stream.destroy());
		stream.on("close", () => child.kill());
		return { stream, child };
	}

	/** Masukannya dibiarkan terbuka sampai ada satu baris jawaban. Tanpa masukan: paling lama [hold] milidetik. */
	run(name: string, more: string[], command: string[], input = "", hold = 1_200): Promise<{ code: number | null; out: string; err: string }> {
		const child = spawn("ssh", [...this.args(name, more), ...command], { stdio: ["pipe", "pipe", "pipe"] });
		let [out, err] = ["", ""];
		child.stdout.on("data", (d) => {
			out += d.toString("latin1");
			if (input && out.includes("\n")) child.stdin.end();
		});
		child.stderr.on("data", (d) => (err += d));
		child.stdin.on("error", () => {});
		child.stdin.write(input);
		setTimeout(() => child.stdin.end(), input ? 10_000 : hold);
		const late = setTimeout(() => child.kill("SIGKILL"), 15_000);
		return new Promise((done) => child.on("close", (code) => {
			clearTimeout(late);
			done({ code, out, err });
		}));
	}

	/** Proses sshd yang melayani satu sambungan, tanpa pendengarnya. */
	sessions(): number[] {
		const all = spawnSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" }).stdout.trim().split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)!);
		return all.filter((m) => Number(m[2]) === this.child!.pid && m[3]!.startsWith("sshd")).map((m) => Number(m[1]));
	}

	stop(): void {
		this.child?.kill("SIGTERM");
	}
}
