/**
 * `sshd` asli di 127.0.0.1 untuk uji Tahap 3: kunci host sendiri, `authorized_keys` di "home server" tiruan, dan
 * `ForceCommand` yang menjalankan perintah klien dengan HOME itu, jadi ghc memakai path relatif yang sama seperti di
 * server sungguhan (`.griphub/bin/griphub-attach`). Tidak menyentuh `/etc/ssh` maupun `~/.ssh` milik mesin uji.
 */

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { ATTACH_SCRIPT } from "./host-run.ts";

export const SSHD = ["/usr/sbin/sshd", "/usr/bin/sshd", "/usr/local/sbin/sshd"].find((p) => existsSync(p));
export const canRunSshd = (): boolean => !!SSHD && spawnSync("ssh", ["-V"]).error === undefined && spawnSync("ssh-keygen", ["-?"]).error === undefined;

async function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const s = net.createServer().listen(0, "127.0.0.1", () => {
			const port = (s.address() as net.AddressInfo).port;
			s.close(() => resolve(port));
		});
	});
}

export class Sshd {
	readonly dir: string;
	/** Home akun agent di "server". */
	readonly home: string;
	/** Pengganti `/etc/ssh` untuk baris pair. */
	readonly etc: string;
	readonly user = userInfo().username;
	port = 0;
	private child: ChildProcess | null = null;

	constructor(dir: string) {
		this.dir = dir;
		this.home = join(dir, "home");
		this.etc = join(dir, "etc");
		mkdirSync(join(this.home, ".griphub", "bin"), { recursive: true, mode: 0o700 });
		mkdirSync(this.etc, { recursive: true });
		spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(this.etc, "ssh_host_ed25519_key")]);
		// Sama seperti launcher host: griphub-attach dipasang di ~/.griphub/bin.
		copyFileSync(ATTACH_SCRIPT, join(this.home, ".griphub", "bin", "griphub-attach"));
		chmodSync(join(this.home, ".griphub", "bin", "griphub-attach"), 0o755);
		// `npm test` menaruh perintah repo ini di PATH; server yang sungguhan tidak mengenalnya.
		const path = (process.env.PATH ?? "").split(":").filter((p) => !p.endsWith("node_modules/.bin")).join(":");
		writeFileSync(
			join(dir, "wrap.sh"),
			`#!/bin/sh\nexport HOME=${JSON.stringify(this.home)}\nexport PATH=${JSON.stringify(`${join(process.execPath, "..")}:${path}`)}\ncd "$HOME" || exit 1\nexec /bin/sh -c "$SSH_ORIGINAL_COMMAND"\n`,
			{ mode: 0o755 },
		);
	}

	get hostKey(): string {
		return readFileSync(join(this.etc, "ssh_host_ed25519_key.pub"), "utf8").split(" ").slice(0, 2).join(" ");
	}

	async start(): Promise<void> {
		// sshd yang dijalankan root membutuhkan folder ini; pengguna biasa tidak.
		if (process.getuid?.() === 0 && !existsSync("/run/sshd")) mkdirSync("/run/sshd", { mode: 0o755 });
		this.port = await freePort();
		const cfg = join(this.dir, "sshd_config");
		writeFileSync(
			cfg,
			[
				`Port ${this.port}`,
				"ListenAddress 127.0.0.1",
				`HostKey ${join(this.etc, "ssh_host_ed25519_key")}`,
				`PidFile ${join(this.dir, "sshd.pid")}`,
				`AuthorizedKeysFile ${join(this.home, ".ssh", "authorized_keys")}`,
				"StrictModes no",
				"PasswordAuthentication no",
				"KbdInteractiveAuthentication no",
				"UsePAM no",
				"PermitRootLogin prohibit-password",
				`ForceCommand ${join(this.dir, "wrap.sh")}`,
				"LogLevel ERROR",
				"",
			].join("\n"),
		);
		this.child = spawn(SSHD!, ["-D", "-e", "-f", cfg], { stdio: ["ignore", "ignore", "pipe"] });
		let err = "";
		this.child.stderr!.on("data", (d) => (err += d));
		for (let i = 0; i < 100; i++) {
			const up = await new Promise<boolean>((r) => {
				const s = net.connect(this.port, "127.0.0.1");
				s.once("connect", () => (s.destroy(), r(true)));
				s.once("error", () => r(false));
			});
			if (up) return;
			if (this.child.exitCode !== null) throw new Error(`sshd: ${err}`);
			await new Promise((r) => setTimeout(r, 50));
		}
		throw new Error(`sshd did not start: ${err}`);
	}

	/** Seolah baris pair ditempel di terminal server di app. */
	paste(line: string): string {
		const r = spawnSync("/bin/sh", ["-c", line], { env: { ...process.env, HOME: this.home }, cwd: this.home, encoding: "utf8" });
		return r.stdout + r.stderr;
	}

	stop() {
		this.child?.kill("SIGTERM");
	}
}
