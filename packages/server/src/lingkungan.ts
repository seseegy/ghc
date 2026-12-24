/**
 * Environment shell pengguna. systemd dan sshd tidak membaca `.bashrc`, padahal `PATH` untuk nvm, cargo, dan sejenisnya
 * biasanya diatur di sana. Tanpa ini, perintah yang jalan di terminal bisa "tidak ditemukan" saat agent bekerja dari HP.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir, userInfo } from "node:os";

const LIMIT_MS = 5_000;
const LIMIT_BYTES = 4 * 1024 * 1024;

/** Milik sesi yang membacanya, bukan milik pengguna. */
const PASSING = /^(?:SSH_.*|TMUX.*|STY|WINDOW|SHLVL|PWD|OLDPWD|_|TERM|TERM_.*|COLORTERM|COLUMNS|LINES|LS_COLORS|WINDOWID|DISPLAY|XDG_SESSION_.*|INVOCATION_ID|JOURNAL_STREAM|NOTIFY_SOCKET|MAINPID|MANAGERPID|SYSTEMD_.*|MEMORY_PRESSURE_.*|GRIPHUB_LAYANAN|BASH_FUNC_.*)$/;
/** Yang sudah benar di sini dan tidak boleh digeser berkas shell. */
const OURS = new Set(["HOME", "USER", "LOGNAME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "GRIPHUB_CODE_HOME"]);

/** Membuang sisa sesi yang kebetulan menyalakan layanan, misalnya sambungan SSH HP yang pertama mengetuk. */
export function dropSession(env: NodeJS.ProcessEnv): void {
	for (const k of Object.keys(env)) if (PASSING.test(k)) delete env[k];
}

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/** Null bila shellnya macet, gagal, atau tidak dikenal; layanan lalu memakai environment yang ada. */
export function loginEnvironment(o: { shell?: string | null; ms?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Record<string, string> | null> {
	const shell = o.shell ?? userInfo().shell ?? process.env.SHELL ?? "/bin/sh";
	const base = o.env ?? process.env;
	if (!shell || /\/(?:nologin|false)$/.test(shell)) return Promise.resolve(null);
	const mark = randomBytes(12).toString("hex");
	const ask = `${quote(process.execPath)} -p ${quote(`"${mark}"+JSON.stringify(process.env)+"${mark}"`)}`;
	return new Promise((done) => {
		let text = "";
		let over = false;
		// Grup proses sendiri: berkas shell yang menyalakan program lain ikut dibersihkan.
		const child = spawn(shell, ["-ilc", ask], { cwd: homedir(), detached: true, stdio: ["ignore", "pipe", "ignore"], env: { ...base, TERM: "dumb", GRIPHUB_LAYANAN: undefined, NODE_OPTIONS: "" } });
		const end = (v: Record<string, string> | null) => {
			if (over) return;
			over = true;
			clearTimeout(late);
			try {
				process.kill(-child.pid!, "SIGKILL");
			} catch {}
			child.stdout!.destroy();
			done(v);
		};
		const late = setTimeout(() => end(null), o.ms ?? LIMIT_MS);
		child.on("error", () => end(null));
		child.stdout!.on("data", (b: Buffer) => {
			text += b.toString("utf8");
			if (text.length > LIMIT_BYTES) return end(null);
			const from = text.indexOf(mark);
			const to = from < 0 ? -1 : text.indexOf(mark, from + mark.length);
			if (to < 0) return;
			try {
				const all = JSON.parse(text.slice(from + mark.length, to)) as Record<string, string>;
				if (all.NODE_OPTIONS === "") delete all.NODE_OPTIONS;
				end(Object.fromEntries(Object.entries(all).filter(([k]) => !PASSING.test(k) && !OURS.has(k))));
			} catch {
				end(null);
			}
		});
		child.on("close", () => end(null));
	});
}
