/** Alamat server yang bisa dicapai HP dari luar, port SSH-nya, dan sidik kunci servernya. */

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { fingerprint, isAddress } from "@griphub-code/link/hp";

export interface Alamat {
	address: string;
	port: number;
}

const v4 = (ip: string): number | null => (isIP(ip) === 4 ? ip.split(".").reduce((a, b) => a * 256 + Number(b), 0) : null);
const RANGES: [string, number][] = [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]];

/** Alamat yang hanya berlaku di jaringan server itu sendiri. Nama host tidak ikut dinilai. */
export function isInternal(address: string): boolean {
	const ip = plain(address);
	const n = v4(ip);
	if (n !== null) return RANGES.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4(base)! / 2 ** (32 - bits)));
	if (isIP(ip) === 6) {
		// Yang bisa dicapai dari internet hanya 2000::/3.
		const first = Number.parseInt(ip.split(":")[0] || "0", 16);
		return (first & 0xe000) !== 0x2000;
	}
	return /^localhost\.?$|\.(?:local|localhost|internal|lan|home\.arpa)\.?$/i.test(address) || !address.includes(".");
}

/** Tanpa zona antarmuka dan tanpa bungkus IPv6 untuk alamat IPv4. */
export const plain = (ip: string): string => ip.replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");

/** `host`, `host:port`, `[ipv6]:port`, atau `ipv6`. */
export function parseAddress(text: string, port: number): Alamat | null {
	const s = text.trim().replace(/^ssh:\/\//, "").replace(/\/$/, "");
	const m = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(s) ?? (isIP(s) === 6 ? [s, s, undefined] : /^([^:]+)(?::(\d{1,5}))?$/.exec(s));
	if (!m) return null;
	const p = m[2] === undefined ? port : Number(m[2]);
	const address = m[1]!;
	// Empat angka yang bukan IP adalah salah ketik, bukan nama host.
	if (!isAddress(address) || p < 1 || p > 65_535 || (/^[\d.]+$/.test(address) && !isIP(address))) return null;
	return { address, port: p };
}

export const showAddress = (a: Alamat): string => (isIP(a.address) === 6 ? `[${a.address}]:${a.port}` : `${a.address}:${a.port}`);

/** Alamat dan port sisi server dari sesi SSH ini. */
export function fromSession(env: NodeJS.ProcessEnv = process.env): Alamat | null {
	const [, , ip, port] = (env.SSH_CONNECTION ?? "").trim().split(/\s+/);
	return ip && isIP(plain(ip)) && Number(port) > 0 ? { address: plain(ip), port: Number(port) } : null;
}

/** Port pertama di setelan sshd; 22 bila tidak disebut atau tidak terbaca. */
export function sshdPort(dir = "/etc/ssh"): number {
	let extra: string[] = [];
	try {
		extra = readdirSync(join(dir, "sshd_config.d")).filter((f) => f.endsWith(".conf")).sort().map((f) => join(dir, "sshd_config.d", f));
	} catch {}
	for (const f of [...extra, join(dir, "sshd_config")]) {
		try {
			const m = /^[ \t]*Port[ \t=]+(\d+)/im.exec(readFileSync(f, "utf8").replace(/^[ \t]*Match\b[\s\S]*/im, ""));
			if (m) return Number(m[1]);
		} catch {}
	}
	return 22;
}

/** Bertanya ke dua layanan yang hanya menjawab alamat penanyanya. Tidak ada yang ikut dikirim. */
export async function publicIp(urls = (process.env.GRIPHUB_TEST_IP ?? "https://api.ipify.org https://ipv4.icanhazip.com").split(" ").filter(Boolean), ms = 4_000): Promise<string | null> {
	for (const url of urls) {
		try {
			const r = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: "error" });
			const ip = (await r.text()).slice(0, 100).trim();
			if (r.ok && isIP(ip) && !isInternal(ip)) return ip;
		} catch {}
	}
	return null;
}

const ORDER = ["ssh-ed25519", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "ssh-rsa"];

/** `ssh-ed25519 <sidik>` dari sshd yang benar-benar menjawab di port itu; dari berkasnya bila tidak bisa ditanya. */
export function hostKey(port: number, at: string[] = ["127.0.0.1"], dir = "/etc/ssh"): string | null {
	const pick = (text: string, skip: number): string | null => {
		const all = text.split("\n").flatMap((l) => {
			const [type, key] = l.trim().split(/\s+/).slice(skip);
			return type && key && ORDER.includes(type) && /^[A-Za-z0-9+/]+=*$/.test(key) ? [{ type, key }] : [];
		}).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
		return all[0] ? `${all[0].type} ${fingerprint(all[0].key)}` : null;
	};
	for (const host of new Set(at)) {
		const r = spawnSync("ssh-keyscan", ["-T", "3", "-p", String(port), "-t", "ed25519,ecdsa,rsa", host], { encoding: "utf8", timeout: 8_000 });
		const found = pick((r.stdout ?? "").split("\n").filter((l) => !l.startsWith("#")).join("\n"), 1);
		if (found) return found;
	}
	const files = ["ed25519", "ecdsa", "rsa"].map((k) => {
		try {
			return readFileSync(join(dir, `ssh_host_${k}_key.pub`), "utf8");
		} catch {
			return "";
		}
	});
	return pick(files.join("\n"), 0);
}
