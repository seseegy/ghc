/**
 * Yang menjaga layanan tetap hidup: systemd milik pengguna sendiri, atau `@reboot` di crontab bila systemd tidak ada.
 * Tidak pernah memakai root. Satu-satunya langkah yang mungkin perlu admin, `loginctl enable-linger`, hanya ditampilkan.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { atomicWrite } from "@griphub-code/core";
import type { Lang } from "../../cli/src/text.ts";
import { admin } from "./hubungi.ts";
import { KATA } from "./kata.ts";
import { markOff, startDetached } from "./nyala.ts";
import { program } from "./program.ts";
import { readRunning, serverPaths } from "./tempat.ts";

export const UNIT = "griphub.service";
/** Layanan sudah jalan di tempat lain: systemd tidak perlu mencobanya terus. */
export const EXIT_RUNNING = 75;
const CRON_MARK = "# griphub-code: layanan untuk HP";

const unitFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user", UNIT);

/** Sesi dari cron, `su`, dan sebagian sshd tidak menyebut letak soket systemd pengguna. */
const environment = (): NodeJS.ProcessEnv => {
	const usual = `/run/user/${process.getuid?.() ?? 0}`;
	return { ...process.env, ...(!process.env.XDG_RUNTIME_DIR && existsSync(usual) && { XDG_RUNTIME_DIR: usual }) };
};

const run = (cmd: string, args: string[], input?: string) => {
	const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 40_000, env: environment(), ...(input !== undefined && { input }) });
	return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() || (r.error?.message ?? "") };
};
const systemctl = (...args: string[]) => run("systemctl", ["--user", "--no-ask-password", ...args]);

/** systemd milik akun ini bisa diajak bicara dari sini. */
const hasSystemd = () => /^(?:running|degraded|starting|initializing|maintenance)$/.test(systemctl("is-system-running").out);

/** Satu kata di ExecStart: `%` dan `$` punya arti sendiri di sana. */
const word = (s: string) => {
	if (/[\r\n\0]/.test(s)) throw new Error("bad program path");
	return `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`;
};

export function unitText(words: string[] = program()): string {
	const [first, ...rest] = words;
	// systemd lama menuntut path lengkap di kata pertama.
	const all = [first === "env" ? "/usr/bin/env" : first!, ...rest, "server", "jalan"];
	return `# Dibuat griphub server. Perubahan di sini tertimpa saat perintah itu dijalankan lagi.
[Unit]
Description=GripHub Code: chat yang tetap jalan dan bisa dibuka dari HP
StartLimitIntervalSec=0

[Service]
ExecStart=${all.map(word).join(" ")}
Environment=GRIPHUB_LAYANAN=systemd
WorkingDirectory=~
Restart=always
RestartSec=2
RestartPreventExitStatus=${EXIT_RUNNING}
KillMode=mixed
TimeoutStopSec=30
OOMPolicy=continue

[Install]
WantedBy=default.target
`;
}

const linger = (user: string): boolean => existsSync(join("/var/lib/systemd/linger", user));

// --- crontab ----------------------------------------------------------------------------------------------------------

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
/** Baris `@reboot`; `%` di crontab berarti baris baru, jadi harus di-escape. */
export const cronLine = (words: string[] = program()): string => `@reboot GRIPHUB_LAYANAN=cron ${[...words, "server", "jalan"].map(quote).join(" ").replaceAll("%", "\\%")} >/dev/null 2>&1 ${CRON_MARK}`;

/** Null: crontab tidak ada atau tidak boleh dipakai. Baris lain tidak pernah disentuh. */
export function crontab(line: string | null): boolean | null {
	const now = run("crontab", ["-l"]);
	// "no crontab for budi" juga berstatus gagal; yang benar-benar tidak ada tidak menghasilkan kalimat itu.
	if (!now.ok && !/no crontab/i.test(now.err)) return null;
	const old = now.ok ? spawnSync("crontab", ["-l"], { encoding: "utf8", env: environment() }).stdout : "";
	const kept = old.split("\n").filter((l) => !l.endsWith(CRON_MARK));
	while (kept.at(-1) === "") kept.pop();
	const next = [...kept, ...(line ? [line] : [])];
	const text = next.length ? `${next.join("\n")}\n` : "";
	if (text === old) return true;
	return run("crontab", ["-"], text).ok;
}
const inCron = (): boolean => run("crontab", ["-l"]).out.split("\n").some((l) => l.endsWith(CRON_MARK));

// --- menyalakan dan mematikan -------------------------------------------------------------------------------------------

export type Penjaga = "systemd" | "cron" | "none";
export interface Terpasang {
	keeper: Penjaga;
	/** Tidak hidup lagi setelah mesin restart sebelum pengguna masuk; ini perintah yang memperbaikinya. */
	linger?: string;
}

/** Penjaga yang sedang terpasang. */
export function keeper(): Terpasang {
	const user = userInfo().username;
	if (existsSync(unitFile()) && /^enabled/.test(systemctl("is-enabled", UNIT).out)) return { keeper: "systemd", ...(!linger(user) && { linger: `sudo loginctl enable-linger ${user}` }) };
	return { keeper: inCron() ? "cron" : "none" };
}

/** Menyalakan lewat systemd bila sudah terpasang di sana. Dipakai jembatan, jadi tidak memasang apa pun. */
export async function startUnit(): Promise<boolean> {
	return existsSync(unitFile()) && systemctl("start", "--no-block", UNIT).ok;
}

/** Menunggu layanannya menjawab. */
export async function answering(ms = 15_000): Promise<boolean> {
	for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 150))) {
		if ((await admin({ do: "status" }, 2_000))?.ok) return true;
		if (Date.now() > end) return false;
	}
}

/** Memasang penjaganya, lalu memastikan layanannya jalan di bawah penjaga itu. */
export async function install(): Promise<Terpasang & { up: boolean }> {
	markOff(false);
	const now = await admin({ do: "status" });
	if (hasSystemd()) {
		const text = unitText();
		const file = unitFile();
		const same = existsSync(file) && readFileSync(file, "utf8") === text;
		if (!same) {
			mkdirSync(join(file, ".."), { recursive: true });
			atomicWrite(file, text, 0o644);
			systemctl("daemon-reload");
		}
		if (systemctl("enable", UNIT).ok) {
			crontab(null);
			// Yang dinyalakan dengan cara lain diganti, supaya systemd yang menjaganya. Chatnya menutup diri dengan rapi.
			if (now?.ok && now.data?.keeper !== "systemd") await stopRunning();
			const user = userInfo().username;
			if (!linger(user)) run("loginctl", ["--no-ask-password", "enable-linger", user]);
			systemctl("start", UNIT);
			const up = await answering();
			return { ...keeper(), up };
		}
	}
	const cron = crontab(cronLine());
	if (!now?.ok) startDetached();
	return { keeper: cron ? "cron" : "none", up: await answering() };
}

/** Menghentikan layanan yang sedang jalan, siapa pun penjaganya. */
async function stopRunning(): Promise<boolean> {
	// Pidnya dari layanan itu sendiri lewat soketnya, jadi bukan nomor basi milik program lain.
	const pid = (await admin({ do: "status" }))?.data?.pid;
	if (typeof pid !== "number") return true;
	try {
		process.kill(pid, "SIGTERM");
	} catch {}
	for (const end = Date.now() + 30_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (!readRunning(serverPaths())) return true;
	return false;
}

/** Dimatikan sampai pengguna menyalakannya lagi: juga tidak hidup setelah restart, dan jembatan tidak menghidupkannya. */
export async function uninstall(): Promise<boolean> {
	markOff(true);
	if (existsSync(unitFile())) {
		systemctl("disable", "--now", UNIT);
		rmSync(unitFile(), { force: true });
		systemctl("daemon-reload");
	}
	crontab(null);
	return stopRunning();
}

/** Menyalakannya bila mati. Pengguna yang meminta, jadi penjaganya ikut dipasang. */
export async function ensureRunning(lang: Lang): Promise<boolean> {
	if ((await admin({ do: "status" }))?.ok) return true;
	const t = KATA[lang];
	console.log(t.server.starting);
	const r = await install();
	if (r.up) return true;
	console.error(t.server.failed);
	return false;
}
