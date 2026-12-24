/** Menyalakan layanan dari luar, dan mengingat bila pengguna sendiri yang mematikannya. */

import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { privateDir, serverPaths } from "./tempat.ts";

/** Ada selama layanan sengaja dimatikan dengan `griphub server berhenti`. */
export const offMark = () => join(serverPaths().dir, "dimatikan");

export function markOff(on: boolean): void {
	if (!on) return rmSync(offMark(), { force: true });
	privateDir(serverPaths().dir);
	writeFileSync(offMark(), `${new Date().toISOString()}\n`, { mode: 0o600 });
}

/** Menjalankan layanan sebagai proses lepas. Dipakai bila tidak ada systemd, atau systemd-nya tidak bisa dihubungi. */
export function startDetached(): void {
	const { program } = programWords();
	const child = spawn(program[0]!, [...program.slice(1), "server", "jalan"], { cwd: homedir(), detached: true, stdio: "ignore" });
	child.on("error", () => {});
	child.unref();
}

const programWords = () => ({ program: [process.execPath, ...process.execArgv, process.argv[1]!] });

/** Dipanggil jembatan saat soketnya tidak menjawab. False: pengguna mematikannya, jadi jangan dinyalakan. */
export async function wake(): Promise<boolean> {
	if (existsSync(offMark())) return false;
	const { startUnit } = await import("./unit.ts");
	if (!(await startUnit())) startDetached();
	return true;
}
