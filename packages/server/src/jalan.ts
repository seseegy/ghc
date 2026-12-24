/** `griphub server jalan`: layanan di latar depan. systemd, cron, atau pengguna sendiri yang menjaganya tetap hidup. */

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { connect } from "node:net";
import { hostname, uptime } from "node:os";
import { LockTimeout, withLock } from "@griphub-code/core";
import { openServices } from "../../cli/src/services.ts";
import type { Lang } from "../../cli/src/text.ts";
import { type Aturan, Layanan } from "./layanan.ts";
import { privateDir, readLimits, readRunning, serverPaths, socketPlace, type Tempat } from "./tempat.ts";

/** Ada yang menjawab di soketnya. */
export function answers(socket: string, ms = 1_000): Promise<boolean> {
	return new Promise((done) => {
		const s = connect(socket);
		const end = (v: boolean) => {
			clearTimeout(t);
			s.destroy();
			done(v);
		};
		const t = setTimeout(() => end(false), ms);
		s.once("connect", () => end(true));
		s.once("error", () => end(false));
	});
}

const commandOf = (pid: number): string => {
	try {
		return readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
	} catch {
		try {
			return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
		} catch {
			return "";
		}
	}
};

/**
 * Kunci yang ditinggalkan sebelum mesin menyala ulang. Nomor prosesnya bisa sudah milik program lain, sehingga kuncinya
 * tampak masih dipegang selamanya.
 */
function dropStaleLock(p: Tempat): void {
	const lock = `${p.lock}.lock`;
	try {
		const v = JSON.parse(readFileSync(lock, "utf8"));
		if (v?.host !== hostname() || typeof v.pid !== "number") return;
		const before = statSync(lock).mtimeMs < Date.now() - uptime() * 1000 - 1_000;
		if (before || !/server\s+jalan/.test(commandOf(v.pid))) rmSync(lock, { force: true });
	} catch {}
}

export type Jalan = { ok: true } | { ok: false; why: "running"; pid: number | null };

export async function runServer(o: { lang: Lang; version: string; env?: NodeJS.ProcessEnv; rules?: Partial<Aturan>; ready?: (s: Layanan) => void }): Promise<Jalan> {
	const paths = serverPaths();
	privateDir(paths.dir);
	privateDir(paths.run);
	const socket = socketPlace(paths);
	const busy = (): Jalan => ({ ok: false, why: "running", pid: readRunning(paths)?.pid ?? null });
	if (await answers(socket)) return busy();
	dropStaleLock(paths);
	try {
		return await withLock(paths.lock, async (): Promise<Jalan> => {
			const services = openServices(o.lang);
			const file = realpathSync(process.argv[1]!);
			// Kunci dari environment sudah dicabut dari sini saat dibaca; proses chat membacanya dengan cara yang sama.
			const key = services.keyInfo();
			const own = key && key !== "locked" && key.source === "env" ? { GRIPHUB_API_KEY: key.key } : {};
			const service = new Layanan({
				services, paths, socket, version: o.version, limits: readLimits(paths), ...(o.rules && { rules: o.rules }),
				program: { file, args: [], execArgv: process.execArgv, env: { ...process.env, ...services.hidden, ...o.env, ...own } },
			});
			await new Promise<void>((done, fail) => {
				const end = () => void service.stop().then(done, fail);
				for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, end);
				process.on("uncaughtException", (e) => {
					services.log("server crash", e);
					process.exit(70);
				});
				process.on("unhandledRejection", (e) => services.log("server promise", e));
				service.start().then(() => o.ready?.(service), fail);
			});
			return { ok: true };
		}, { timeoutMs: 300 });
	} catch (e) {
		if (e instanceof LockTimeout) return busy();
		throw e;
	}
}
