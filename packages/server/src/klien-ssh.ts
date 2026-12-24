/** Menyambung ke layanan lewat program `ssh`, seperti yang dilakukan app dengan pustakanya sendiri. */

import { type ChildProcess, spawn } from "node:child_process";
import { createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import { Duplex } from "node:stream";
import type { Tautan } from "@griphub-code/link/hp";

const part = (b: Buffer | string) => {
	const v = Buffer.from(b as string);
	const n = Buffer.alloc(4);
	n.writeUInt32BE(v.length);
	return Buffer.concat([n, v]);
};

/** Kunci Ed25519 dari benih di tautan: bagian publiknya, dan berkas kunci dalam bentuk OpenSSH. */
export function oneTimeKey(seed: Buffer): { pub: string; file: string } {
	const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
	const pub = Buffer.from(createPublicKey(createPrivateKey({ key: der, format: "der", type: "pkcs8" })).export({ format: "jwk" }).x!, "base64url");
	const blob = Buffer.concat([part("ssh-ed25519"), part(pub)]);
	const check = randomBytes(4);
	let inner = Buffer.concat([check, check, blob, part(Buffer.concat([seed, pub])), part("")]);
	for (let i = 1; inner.length % 8; i++) inner = Buffer.concat([inner, Buffer.from([i])]);
	const count = Buffer.from([0, 0, 0, 1]);
	const all = Buffer.concat([Buffer.from("openssh-key-v1\0"), part("none"), part("none"), part(""), count, part(blob), part(inner)]);
	return { pub: `ssh-ed25519 ${blob.toString("base64")}`, file: `-----BEGIN OPENSSH PRIVATE KEY-----\n${all.toString("base64").replace(/.{70}/g, "$&\n")}\n-----END OPENSSH PRIVATE KEY-----\n` };
}

export interface Tujuan extends Pick<Tautan, "address" | "port" | "user" | "hostType"> {
	/** Berkas kunci dan berkas `known_hosts` yang hanya berisi kunci server ini. */
	key: string;
	known: string;
}

export function sshArgs(o: Tujuan): string[] {
	const algorithms = o.hostType === "ssh-rsa" ? "rsa-sha2-512,rsa-sha2-256" : o.hostType;
	const set = { IdentitiesOnly: "yes", IdentityAgent: "none", BatchMode: "yes", UserKnownHostsFile: o.known, GlobalKnownHostsFile: "/dev/null", StrictHostKeyChecking: "yes", HostKeyAlgorithms: algorithms, ConnectTimeout: "10", ServerAliveInterval: "15", ServerAliveCountMax: "3" };
	return ["-F", "/dev/null", "-T", "-i", o.key, ...Object.entries(set).flatMap(([k, v]) => ["-o", `${k}=${v}`]), "-p", String(o.port), "-l", o.user, "--", o.address];
}

/** Satu sambungan: masukan dan keluaran satu proses `ssh`. [said] menerima keluhannya, misalnya kunci ditolak. */
export function dialSsh(o: Tujuan, said: (text: string) => void = () => {}): { stream: Duplex; child: ChildProcess } {
	const child = spawn("ssh", sshArgs(o), { stdio: ["pipe", "pipe", "pipe"] });
	child.stderr!.on("data", (b: Buffer) => said(b.toString("utf8")));
	child.stdin!.on("error", () => {});
	const stream = Duplex.from({ readable: child.stdout!, writable: child.stdin! });
	stream.on("error", () => {});
	child.on("error", () => stream.destroy());
	child.on("exit", () => stream.destroy());
	stream.on("close", () => child.kill());
	return { stream, child };
}
