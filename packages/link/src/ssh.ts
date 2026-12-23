/**
 * Menghubungkan ghc ke agent GripHub di server lewat SSH, dengan aturan yang sama seperti app
 * (`lib/agent/remote_profile.dart`): kunci khusus tanpa sandi, config dan `known_hosts` sendiri, identitas server
 * dipin, `StrictHostKeyChecking yes`, `BatchMode yes`. `~/.ssh` milik pengguna tidak pernah dibaca atau ditulis.
 *
 * Memasangkan (rancangan sinkron 10.1, "Terminal di app"): ghc menampilkan satu baris untuk ditempel di terminal server
 * di app. Baris itu menambah kunci laptop ke `authorized_keys` tanpa menghapus kunci lain, dengan pembatasan yang sama
 * seperti kunci app, lalu mencetak kode `griphubcode1:` berisi akun dan identitas server untuk ditempel balik ke ghc.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { atomicWrite, isObject } from "@griphub-code/core";
import { LinkError, type Wire } from "./client.ts";
import { processWire } from "./wire.ts";

/** Sama dengan `KEY_OPTIONS` di `server/bootstrap.sh`: shell, rsync, dan forward port lokal saja. */
export const KEY_OPTIONS = 'restrict,pty,port-forwarding,permitopen="127.0.0.1:*",permitlisten="127.0.0.1:1"';
export const ALIAS = "griphub-code-server";
const KEY_TYPES = /^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)$/;

export interface ServerProfile {
	v: 1;
	host: string;
	port: number;
	user: string;
	/** `<jenis> <base64>`, dipin. */
	hostKey: string;
	/** Folder agent di server, relatif ke home. */
	remoteDir: string;
	addedAt: number;
}

export function linkPaths(dataDir: string) {
	const dir = join(dataDir, "link");
	return {
		dir,
		key: join(dir, "id_ed25519"),
		config: join(dir, "ssh_config"),
		knownHosts: join(dir, "known_hosts"),
		profile: join(dir, "server.json"),
		projects: join(dir, "projects.json"),
		handoffs: join(dir, "handoffs"),
		device: join(dir, "device.json"),
	};
}
export type LinkPaths = ReturnType<typeof linkPaths>;

export function hasSsh(): boolean {
	return spawnSync("ssh", ["-V"], { stdio: "ignore" }).error === undefined;
}

// --- kunci ----------------------------------------------------------------------------------------------------------

/** Nama perangkat untuk komentar kunci: huruf, angka, titik, dan tanda hubung saja. */
export function deviceName(raw = hostname()): string {
	return raw.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "laptop";
}

/** Membuat kunci ed25519 khusus ghc bila belum ada. Mengembalikan baris kunci publiknya. */
export function ensureKey(p: LinkPaths, name = deviceName()): string {
	mkdirSync(p.dir, { recursive: true, mode: 0o700 });
	if (!existsSync(p.key)) {
		const r = spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", `griphub-code@${name}`, "-f", p.key], { encoding: "utf8" });
		if (r.error) throw new LinkError("no_ssh", "ssh-keygen not found");
		if (r.status !== 0) throw new LinkError("other", r.stderr.trim() || "ssh-keygen failed");
	}
	return readFileSync(`${p.key}.pub`, "utf8").trim();
}

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Baris untuk terminal server di app. Hanya memakai `sh`, `grep`, `cut`, `tr`, dan `id`; kunci lain di
 * `authorized_keys` dipertahankan, dan baris untuk kunci yang sama diganti, seperti `authorize_key` di bootstrap.
 * `etcSsh` hanya untuk uji.
 */
export function pairLine(publicKey: string, etcSsh = "/etc/ssh"): string {
	const parts = publicKey.trim().split(/\s+/);
	if (parts.length < 2 || !KEY_TYPES.test(parts[0]!)) throw new LinkError("other", "bad public key");
	const body = parts[1]!;
	const entry = `${KEY_OPTIONS} ${parts.slice(0, 3).join(" ")}`;
	return [
		`umask 077; mkdir -p ~/.ssh`,
		`f=~/.ssh/authorized_keys; { grep -vF ${shellQuote(body)} "$f" 2>/dev/null; echo ${shellQuote(entry)}; } > "$f.ghc" && mv "$f.ghc" "$f"`,
		`for k in ${etcSsh}/ssh_host_ed25519_key.pub ${etcSsh}/ssh_host_ecdsa_key.pub ${etcSsh}/ssh_host_rsa_key.pub; do [ -r "$k" ] && break; done`,
		`echo "griphubcode1:$(id -un):$(cut -d' ' -f1,2 "$k" | tr ' ' ':')"`,
	].join("; ");
}

export interface ParsedCode {
	user: string;
	hostKey: string;
	host?: string;
	port?: number;
}

/** Kode dari baris di atas (`griphubcode1:`) atau setup code app dari `bootstrap.sh` (`griphub1:`). */
export function parseCode(text: string): ParsedCode | null {
	const t = text.trim().replace(/\s+/g, "");
	let m = /griphubcode1:([a-z_][a-z0-9_.-]{0,31}):([a-z0-9-]+):([A-Za-z0-9+/]+={0,2})/.exec(t);
	if (m) {
		if (!KEY_TYPES.test(m[2]!) || !validKeyBody(m[2]!, m[3]!)) return null;
		return { user: m[1]!, hostKey: `${m[2]} ${m[3]}` };
	}
	m = /griphub1:([A-Za-z0-9+/]+={0,2})/.exec(t);
	if (!m) return null;
	try {
		const v = JSON.parse(Buffer.from(m[1]!, "base64").toString("utf8"));
		if (!isObject(v) || v.v !== 1) return null;
		const [type, body] = String(v.hostKey ?? "").split(" ");
		if (!type || !body || !KEY_TYPES.test(type) || !validKeyBody(type, body)) return null;
		const port = Number(v.port);
		if (typeof v.user !== "string" || !/^[a-z_][a-z0-9_.-]{0,31}$/.test(v.user)) return null;
		if (typeof v.host !== "string" || !validHost(v.host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
		return { user: v.user, hostKey: `${type} ${body}`, host: v.host, port };
	} catch {
		return null;
	}
}

/** Kunci publik SSH mengawali isinya dengan nama jenisnya sendiri; kode yang terpotong tidak lolos. */
function validKeyBody(type: string, body: string): boolean {
	const raw = Buffer.from(body, "base64");
	if (raw.length < 4 + type.length) return false;
	const len = raw.readUInt32BE(0);
	return len === type.length && raw.subarray(4, 4 + len).toString("latin1") === type && (type !== "ssh-ed25519" || raw.length === 51);
}

export function validHost(h: string): boolean {
	return /^[a-zA-Z0-9.-]{1,253}$/.test(h) || /^\[?[0-9a-fA-F:]+\]?$/.test(h);
}

/** `alamat`, `alamat:port`, atau `[ipv6]:port`. */
export function parseAddress(text: string): { host: string; port: number } | null {
	const t = text.trim();
	let m = /^\[([0-9a-fA-F:]+)\](?::(\d+))?$/.exec(t);
	if (m) return { host: m[1]!, port: m[2] ? Number(m[2]) : 22 };
	m = /^([a-zA-Z0-9.-]+)(?::(\d+))?$/.exec(t);
	if (!m || !validHost(m[1]!)) return null;
	const port = m[2] ? Number(m[2]) : 22;
	return port >= 1 && port <= 65535 ? { host: m[1]!, port } : null;
}

// --- profil ---------------------------------------------------------------------------------------------------------

export function readProfile(p: LinkPaths): ServerProfile | null {
	try {
		const v = JSON.parse(readFileSync(p.profile, "utf8"));
		if (!isObject(v) || v.v !== 1 || typeof v.host !== "string" || typeof v.hostKey !== "string") return null;
		return v as unknown as ServerProfile;
	} catch {
		return null;
	}
}

const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Menulis profil, config SSH, dan identitas server yang dipin. Berkas lama diganti utuh. */
export function saveProfile(p: LinkPaths, profile: ServerProfile) {
	mkdirSync(p.dir, { recursive: true, mode: 0o700 });
	const type = profile.hostKey.split(" ")[0]!;
	const algorithms = type === "ssh-rsa" ? "rsa-sha2-512,rsa-sha2-256" : type;
	atomicWrite(
		p.config,
		[
			"# Ditulis GripHub Code untuk agent di server. Perubahan akan ditimpa.",
			`Host ${ALIAS}`,
			`  HostName ${profile.host}`,
			`  Port ${profile.port}`,
			`  User ${profile.user}`,
			`  IdentityFile ${q(p.key)}`,
			"  IdentitiesOnly yes",
			"  IdentityAgent none",
			`  UserKnownHostsFile ${q(p.knownHosts)}`,
			"  GlobalKnownHostsFile /dev/null",
			`  HostKeyAlias ${ALIAS}`,
			"  StrictHostKeyChecking yes",
			"  UpdateHostKeys no",
			`  HostKeyAlgorithms ${algorithms}`,
			"  BatchMode yes",
			"  PasswordAuthentication no",
			"  KbdInteractiveAuthentication no",
			"  ForwardAgent no",
			"  ForwardX11 no",
			"  ConnectTimeout 15",
			"  ServerAliveInterval 15",
			"  ServerAliveCountMax 3",
			"  LogLevel ERROR",
			"",
		].join("\n"),
	);
	atomicWrite(p.knownHosts, `${ALIAS} ${profile.hostKey}\n`);
	atomicWrite(p.profile, `${JSON.stringify(profile, null, 2)}\n`);
}

export function forgetProfile(p: LinkPaths) {
	for (const f of [p.profile, p.config, p.knownHosts]) rmSync(f, { force: true });
}

// --- menjalankan ----------------------------------------------------------------------------------------------------

export interface Remote {
	/** Sambungan protokol ke agent (`griphub-attach`). */
	attach(): Promise<Wire>;
	/** Menjalankan satu skrip `sh` di server. stdin opsional. */
	run(script: string, opts?: { input?: Buffer | string; timeoutMs?: number }): Promise<RunResult>;
	/** Penjelasan singkat, mis. `griphub@1.2.3.4`. */
	label: string;
}

export interface RunResult {
	code: number | null;
	stdout: Buffer;
	stderr: string;
}

export function sshRemote(p: LinkPaths, profile: ServerProfile): Remote {
	const base = ["-F", p.config, "-T", ALIAS];
	return {
		label: `${profile.user}@${profile.host}${profile.port === 22 ? "" : `:${profile.port}`}`,
		attach: () => processWire("ssh", [...base, `${profile.remoteDir}/bin/griphub-attach`]),
		run: (script, opts) => runProcess("ssh", [...base, `sh -c ${shellQuote(script)}`], opts),
	};
}

/** ghc berjalan di server itu sendiri: skrip dijalankan langsung, sambungan lewat soket (rancangan sinkron G21). */
export function localRemote(home: string, wire: () => Promise<Wire>): Remote {
	return {
		label: "lokal",
		attach: wire,
		run: (script, opts) => runProcess("sh", ["-c", script], { ...opts, cwd: home }),
	};
}

export function runProcess(command: string, args: string[], opts: { input?: Buffer | string; timeoutMs?: number; cwd?: string } = {}): Promise<RunResult> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], cwd: opts.cwd });
		const out: Buffer[] = [];
		let err = "";
		child.stdout.on("data", (d: Buffer) => out.push(d));
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (d: string) => {
			if (err.length < 64 * 1024) err += d;
		});
		const timer = setTimeout(() => child.kill("SIGTERM"), opts.timeoutMs ?? 120_000);
		timer.unref();
		child.once("error", (e: NodeJS.ErrnoException) => {
			clearTimeout(timer);
			reject(e.code === "ENOENT" ? new LinkError("no_ssh", `${command} not found`) : e);
		});
		child.once("close", (code) => {
			clearTimeout(timer);
			resolve({ code, stdout: Buffer.concat(out), stderr: err });
		});
		child.stdin.on("error", () => {});
		child.stdin.end(opts.input ?? "");
	});
}

export interface HostInfo {
	v: 1;
	epoch?: string;
	protocol?: number;
	features: string[];
}

export interface Probe {
	/** `griphub-attach` ada di server. */
	setup: boolean;
	/** `~/.griphub/host.json` (host baru). `null` berarti host versi sekarang: satu perangkat pada satu waktu. */
	info: HostInfo | null;
}

/** Memeriksa server tanpa tersambung ke agent, jadi HP tidak terputus. */
export async function probe(remote: Remote, remoteDir = ".griphub"): Promise<Probe> {
	const r = await remote.run(`if [ -x ${remoteDir}/bin/griphub-attach ]; then echo GRIPHUB:ok; cat ${remoteDir}/host.json 2>/dev/null; else echo GRIPHUB:attach-missing; fi`, { timeoutMs: 30_000 });
	const text = r.stdout.toString("utf8");
	if (!text.includes("GRIPHUB:")) {
		const { explainClose } = await import("./client.ts");
		throw explainClose(r.code, r.stderr);
	}
	if (text.includes("GRIPHUB:attach-missing")) return { setup: false, info: null };
	const json = text.slice(text.indexOf("GRIPHUB:ok") + "GRIPHUB:ok".length).trim();
	let info: HostInfo | null = null;
	if (json) {
		try {
			const v = JSON.parse(json);
			if (isObject(v) && Array.isArray(v.features)) info = { v: 1, epoch: v.epoch as string, protocol: v.protocol as number, features: v.features.map(String) };
		} catch {
			// Berkas rusak: perlakukan seperti host versi sekarang, yang paling hati-hati.
		}
	}
	return { setup: true, info };
}

/** Host bisa melayani beberapa perangkat sekaligus, jadi tersambung tidak memutus HP. */
export const sharesConnection = (info: HostInfo | null) => !!info?.features.includes("multi_client");
