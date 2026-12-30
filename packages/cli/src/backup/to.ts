/**
 * `griphub backup --to akun@server`: pindah mesin dalam satu langkah. Cadangannya dikunci dengan passphrase acak sekali
 * pakai, dikirim lewat SSH, dan dipulihkan di sana dengan aturan yang sama: yang sudah ada di sana tidak ditimpa.
 *
 * Memakai `ssh` dan setelan SSH milik pengguna sendiri, jadi alamat yang bisa dibuka dengan `ssh` juga bisa di sini.
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { validHost } from "@griphub-code/link";
import { INSTALL_URL, newer } from "../update.ts";
import { collect, writeBackup } from "./collect.ts";
import { noteBackup } from "./snapshot.ts";
import { options, type RestoreOptions, restoreFile, type Run, summary, type What, withTemp } from "./command.ts";

/** Versi pertama yang mengenal `restore --stdin`. */
export const SINCE = "0.6.0";

export function parseTarget(text: string): { user: string; host: string; port: number | null } | null {
	const m = /^([A-Za-z_][\w.-]{0,63})@(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(text.trim());
	if (!m || !validHost(m[2]!) || m[2]!.startsWith("-")) return null;
	const port = m[3] ? Number(m[3]) : null;
	return port !== null && (port < 1 || port > 65535) ? null : { user: m[1]!, host: m[2]!.replace(/^\[|\]$/g, ""), port };
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** Perintah lewat SSH tidak membaca profil shell, sedangkan pemasang menaruh griphub di sini. */
const remote = (script: string) => `sh -c ${quote(`PATH="$HOME/.local/bin:$PATH"; ${script}`)}`;

interface Tunnel {
	run(script: string, o?: { feed?: (to: NodeJS.WritableStream) => Promise<void>; show?: boolean }): Promise<{ code: number | null; out: string }>;
	close(): Promise<void>;
}

/** Satu sambungan untuk semua langkah, supaya kata sandi paling banyak diminta sekali. */
function openTunnel(target: { user: string; host: string; port: number | null }): Tunnel {
	// Alamat soket paling panjang 103 huruf di macOS, dan ssh menambah 17 huruf sementara di belakangnya.
	const dir = mkdtempSync(join(tmpdir().length > 70 ? "/tmp" : tmpdir(), "ghc-"));
	const base = ["-o", "ControlMaster=auto", "-o", `ControlPath=${join(dir, "c")}`, "-o", "ControlPersist=120", "-o", "ConnectTimeout=20", ...(target.port ? ["-p", String(target.port)] : []), "-l", target.user];
	const program = process.env.GRIPHUB_SSH || "ssh";
	return {
		run: async (script, o = {}) => {
			const child = spawn(program, [...base, "-T", "--", target.host, remote(script)], { stdio: [o.feed ? "pipe" : "ignore", o.show ? "inherit" : "pipe", "inherit"] });
			let out = "";
			child.stdout?.setEncoding("utf8").on("data", (d: string) => {
				if (out.length < 64 * 1024) out += d;
			});
			const ended = new Promise<number | null>((done) => {
				child.on("error", () => done(null));
				child.on("close", (code) => done(code));
			});
			if (o.feed && child.stdin) {
				child.stdin.on("error", () => {});
				await Promise.race([o.feed(child.stdin), ended]).catch(() => {});
				child.stdin.end();
			}
			return { code: await ended, out };
		},
		// Ditunggu, karena program ini langsung keluar sesudahnya dan folder sementaranya akan tertinggal.
		close: async () => {
			const end = spawn(program, [...base, "-O", "exit", "--", target.host], { stdio: "ignore", timeout: 5_000 });
			await new Promise<void>((done) => {
				end.on("error", () => done());
				end.on("close", () => done());
			});
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

export async function sendBackup(c: Run, to: string, what: What): Promise<number> {
	const { ui } = c;
	const t = ui.t.to;
	const target = parseTarget(to);
	if (!target) {
		console.error(t.bad);
		return 2;
	}
	const label = `${target.user}@${target.host}`;
	const o = options(c, what, what.mask ? "mask" : "own");
	const got = collect(o);
	if (!got.manifest.files.length) {
		ui.say(ui.t.empty);
		return 0;
	}
	const ssh = openTunnel(target);
	try {
		// `ssh` bisa menanyakan kata sandi atau identitas server di terminal, jadi tanpa tanda yang bergerak.
		const there = async () => {
			const r = await ssh.run('if command -v griphub >/dev/null 2>&1; then echo "GRIPHUB:$(griphub --version)"; else echo GRIPHUB:none; fi');
			return /GRIPHUB:(?:griphub (\d[\w.-]*)|(none))/.exec(r.out);
		};
		let found = await ui.step(t.reaching(label), there, true);
		if (!found) {
			console.error(t.unreachable(label));
			return 1;
		}
		if (found[2]) {
			const install = `curl -fsSL ${INSTALL_URL} | sh`;
			if (!ui.interactive || c.yes) {
				console.error(t.installFirst(label, install));
				return 1;
			}
			if (!(await ui.yes(t.installAsk(label)))) {
				ui.say(ui.t.cancelled);
				return 1;
			}
			await ssh.run(install, { show: true });
			found = await there();
			if (!found?.[1]) {
				console.error(t.installFailed(label));
				return 1;
			}
		}
		if (newer(SINCE, found[1]!)) {
			console.error(t.old(label, found[1]!));
			return 1;
		}
		if (!c.yes) {
			if (!ui.interactive) {
				console.error(ui.t.restore.needYes);
				return 2;
			}
			if (!(await ui.yes(t.confirm(label, got.chats, got.facts, what.keys)))) {
				ui.say(ui.t.cancelled);
				return 1;
			}
		}
		const passphrase = randomBytes(32).toString("base64url");
		return await withTemp(c.root, "kirim", async (file) => {
			const { collected } = await writeBackup(file, o, passphrase, got);
			ui.say(ui.s.dim(t.sending(label)));
			const r = await ssh.run(`griphub restore --stdin --ya --lang ${c.lang}`, {
				show: true,
				feed: async (pipe) => {
					// Passphrase-nya lewat masukan standar, tidak pernah lewat argumen yang terlihat di daftar proses.
					pipe.write(`${passphrase}\n`);
					for await (const b of createReadStream(file)) if (!pipe.write(b)) await once(pipe, "drain");
				},
			});
			if (r.code !== 0) {
				console.error(t.failed(label));
				return 1;
			}
			noteBackup(c.root);
			ui.ok(t.done(label));
			summary(ui, collected, what);
			return 0;
		});
	} finally {
		await ssh.close();
	}
}

/** Sisi penerima: baris pertama passphrase, sisanya berkas terenkripsi. */
export async function receiveBackup(c: Run, o: RestoreOptions): Promise<number> {
	return withTemp(c.root, "masuk", async (file) => {
		const out = createWriteStream(file, { flags: "wx", mode: 0o600 });
		let head: Buffer | null = Buffer.alloc(0);
		let passphrase = "";
		for await (const chunk of (c.input ?? process.stdin) as AsyncIterable<Buffer>) {
			let b: Buffer = Buffer.from(chunk);
			if (head) {
				head = Buffer.concat([head, b]);
				const nl = head.indexOf(10);
				if (nl < 0 && head.length < 1024) continue;
				if (nl < 0 || nl > 512) break;
				passphrase = head.toString("utf8", 0, nl);
				b = head.subarray(nl + 1);
				head = null;
			}
			if (b.length && !out.write(b)) await once(out, "drain");
		}
		out.end();
		await once(out, "close");
		return restoreFile({ ...c, yes: true }, file, { ...o, passphrase });
	});
}
