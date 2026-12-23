/** Sambungan ke host: lewat proses (`ssh … griphub-attach`) atau langsung ke soket unix di mesin yang sama. */

import { spawn } from "node:child_process";
import net from "node:net";
import { explainClose, LinkError, type Wire } from "./client.ts";

/** Menjalankan satu proses dan memakai stdin/stdout-nya sebagai sambungan. stderr disimpan untuk penjelasan. */
export function processWire(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<Wire> {
	return new Promise((resolve, reject) => {
		let child;
		try {
			child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env });
		} catch (e) {
			reject(new LinkError("other", String((e as Error).message)));
			return;
		}
		let stderr = "";
		let ended = false;
		const closers: ((info: { code?: number | null; reason?: string }) => void)[] = [];
		const finish = (code: number | null) => {
			if (ended) return;
			ended = true;
			for (const cb of closers) cb({ code, reason: stderr.slice(-2000) });
		};
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (d: string) => {
			if (stderr.length < 64 * 1024) stderr += d;
		});
		child.once("error", (e: NodeJS.ErrnoException) => {
			if (e.code === "ENOENT") reject(new LinkError("no_ssh", `${command} not found`));
			else reject(new LinkError("other", e.message));
			finish(null);
		});
		child.once("close", (code) => finish(code));
		child.stdin.on("error", () => {});
		child.stdout.setEncoding("utf8");
		child.once("spawn", () =>
			resolve({
				write: (line) => void child.stdin.write(line),
				close: () => {
					if (!ended) {
						child.stdin.end();
						setTimeout(() => !ended && child.kill("SIGTERM"), 500).unref();
					}
				},
				onData: (cb) => child.stdout.on("data", cb),
				onClose: (cb) => (ended ? cb({ code: child.exitCode, reason: stderr }) : closers.push(cb)),
			}),
		);
	});
}

/** Untuk ghc yang berjalan di server itu sendiri, sebagai akun agent (rancangan sinkron G21). */
export function socketWire(path: string): Promise<Wire> {
	return new Promise((resolve, reject) => {
		const socket = net.connect(path);
		let ended = false;
		const closers: ((info: { code?: number | null; reason?: string }) => void)[] = [];
		const finish = (reason?: string) => {
			if (ended) return;
			ended = true;
			for (const cb of closers) cb({ code: null, reason });
		};
		socket.once("error", (e: NodeJS.ErrnoException) => {
			if (e.code === "ENOENT" || e.code === "ECONNREFUSED") reject(explainClose(3, "the host is not running"));
			else reject(new LinkError("other", e.message));
			finish(e.message);
		});
		socket.once("connect", () => {
			socket.setEncoding("utf8");
			socket.on("error", () => {});
			resolve({
				write: (line) => void socket.write(line),
				close: () => socket.destroy(),
				onData: (cb) => socket.on("data", cb),
				onClose: (cb) => (ended ? cb({}) : closers.push(cb)),
			});
		});
		socket.once("close", () => finish());
	});
}
