/**
 * Kunci di keychain sistem: `security` di macOS, `secret-tool` (libsecret) di Linux. Keduanya menerima kunci lewat
 * masukan standar, tidak pernah lewat argumen yang terlihat di daftar proses.
 *
 * `credentials.json` tetap ada sebagai penunjuk letak kunci (`{"store":"keychain"}`), jadi pembukaan tidak perlu
 * menebak dan keychain hanya dipanggil bila memang dipakai.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cleanKey, deleteKeyFile, type FoundKey, readKeyFile, saveKeyFile, takeKeyFromEnv } from "./credentials.ts";
import { atomicWrite } from "./storage.ts";

const SERVICE = "griphub-code";
const ACCOUNT = "default";

export interface Keychain {
	name: "macos" | "libsecret";
	get(): string | null;
	set(key: string): boolean;
	remove(): boolean;
}

type Run = (cmd: string, args: string[], input?: string) => { status: number | null; stdout: string };
const runTool: Run = (cmd, args, input) => {
	const r = spawnSync(cmd, args, { input: input ?? "", encoding: "utf8", timeout: 10_000, stdio: ["pipe", "pipe", "ignore"] });
	return { status: r.error ? null : r.status, stdout: r.stdout ?? "" };
};

const macos = (run: Run): Keychain => ({
	name: "macos",
	get: () => {
		const r = run("security", ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"]);
		return r.status === 0 ? cleanKey(r.stdout) : null;
	},
	// Mode -i membaca perintahnya dari masukan standar, sehingga kunci tidak menjadi argumen proses.
	set: (key) => run("security", ["-i"], `add-generic-password -U -s ${SERVICE} -a ${ACCOUNT} -w "${key.replace(/(["\\])/g, "\\$1")}"\n`).status === 0,
	remove: () => run("security", ["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT]).status === 0,
});

const libsecret = (run: Run): Keychain => ({
	name: "libsecret",
	get: () => {
		const r = run("secret-tool", ["lookup", "service", SERVICE, "account", ACCOUNT]);
		return r.status === 0 ? cleanKey(r.stdout) : null;
	},
	set: (key) => run("secret-tool", ["store", "--label=GripHub Code", "service", SERVICE, "account", ACCOUNT], key).status === 0,
	remove: () => run("secret-tool", ["clear", "service", SERVICE, "account", ACCOUNT]).status === 0,
});

/** Keychain yang mungkin tersedia. Lewat SSH tanpa sesi desktop, libsecret tidak punya tempat menyimpan. */
export function systemKeychain(env: NodeJS.ProcessEnv = process.env, platform = process.platform, run: Run = runTool): Keychain | null {
	if (platform === "darwin") return macos(run);
	if (platform === "linux" && env.DBUS_SESSION_BUS_ADDRESS && (env.DISPLAY || env.WAYLAND_DISPLAY)) return libsecret(run);
	return null;
}

function keptInKeychain(file: string): boolean {
	try {
		return existsSync(file) && JSON.parse(readFileSync(file, "utf8"))?.store === "keychain";
	} catch {
		return false;
	}
}

export type KeyPlace = "env" | "file" | "keychain";
export interface Key extends Omit<FoundKey, "source"> {
	source: KeyPlace;
}

/** `locked`: kunci pernah disimpan di keychain, tetapi sekarang tidak bisa dibaca. */
export function loadKey(file: string, env: NodeJS.ProcessEnv = process.env, chain: Keychain | null = systemKeychain(env)): Key | "locked" | null {
	const fromEnv = takeKeyFromEnv(env);
	if (fromEnv) return { key: fromEnv, source: "env" };
	if (!keptInKeychain(file)) return readKeyFile(file);
	const key = chain?.get() ?? null;
	return key ? { key, source: "keychain" } : "locked";
}

/** Menyimpan ke keychain bila bisa dan terbukti terbaca lagi; selain itu ke berkas 0600. */
export function storeKey(file: string, key: string, chain: Keychain | null = systemKeychain()): KeyPlace {
	const clean = cleanKey(key);
	if (!clean) throw new Error("not a key");
	if (chain?.set(clean) && chain.get() === clean) {
		atomicWrite(file, `${JSON.stringify({ version: 1, store: "keychain" })}\n`, 0o600);
		return "keychain";
	}
	saveKeyFile(file, clean);
	return "file";
}

export function forgetKey(file: string, chain: Keychain | null = systemKeychain()): boolean {
	const had = existsSync(file);
	if (keptInKeychain(file)) chain?.remove();
	deleteKeyFile(file);
	return had;
}
