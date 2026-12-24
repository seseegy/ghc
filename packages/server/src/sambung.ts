/**
 * `griphub sambung <id>`: dijalankan sshd untuk setiap HP, dan hanya meneruskan baris antara SSH dan soket layanan. Id
 * perangkatnya datang dari `authorized_keys`, bukan dari HP. Berkas ini tidak memuat apa pun selain Node, supaya HP
 * tidak menunggu.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const WAIT_MS = 12_000;

const dataDir = () => (process.env.GRIPHUB_CODE_HOME ? resolve(process.env.GRIPHUB_CODE_HOME) : join(homedir(), ".griphub-code"));

function socketPath(dir: string): string {
	try {
		const v = JSON.parse(readFileSync(join(dir, "server", "berjalan.json"), "utf8"));
		if (typeof v?.soket === "string") return v.soket;
	} catch {}
	return join(dir, "run", "server.sock");
}

/** Hanya soket milik akun ini sendiri: di folder bersama, akun lain bisa memasang soket palsu dengan nama yang sama. */
const mine = (path: string): boolean => {
	try {
		return process.getuid === undefined || statSync(path).uid === process.getuid();
	} catch {
		return false;
	}
};

const dial = (path: string): Promise<Socket | null> =>
	new Promise((done) => {
		if (!mine(path)) return done(null);
		const s = connect(path);
		s.once("connect", () => {
			s.removeAllListeners("error");
			done(s);
		});
		s.once("error", () => done(null));
	});

/** [wake] menyalakan layanan yang mati; mengembalikan false bila pengguna sendiri yang mematikannya. */
export async function bridge(first: Record<string, unknown>, wake?: () => Promise<boolean>): Promise<number> {
	const dir = dataDir();
	const say = (code: string, text: string) => new Promise<void>((r) => process.stdout.write(`${JSON.stringify({ t: "error", code, text, retry: code !== "stopped" })}\n`, () => r()));
	let s = await dial(socketPath(dir));
	if (!s && wake && !(await wake().catch(() => true))) {
		await say("stopped", "Layanan griphub di server dimatikan. Nyalakan dengan: griphub server");
		return 1;
	}
	for (const end = Date.now() + WAIT_MS; !s && Date.now() < end; ) {
		await new Promise((r) => setTimeout(r, 150));
		s = await dial(socketPath(dir));
	}
	if (!s) {
		await say("internal", "Layanan griphub di server tidak menjawab. Periksa dengan: griphub server status");
		return 1;
	}
	const socket = s;
	socket.write(`${JSON.stringify(first)}\n`);
	return new Promise((done) => {
		let over = false;
		let hung = false;
		const end = (code: number) => {
			if (over) return;
			over = true;
			socket.destroy();
			done(code);
		};
		process.stdin.pipe(socket);
		socket.pipe(process.stdout, { end: false });
		process.stdin.on("end", () => end(0));
		process.stdin.on("error", () => end(0));
		process.stdout.on("error", () => end(0));
		socket.on("error", () => {});
		socket.on("close", () => {
			if (over || hung) return;
			hung = true;
			// Layanan yang menutup. HP yang masih hidup sudah menerima alasannya dan akan menutup sendiri; yang membeku
			// tidak, jadi proses sshd-nya ikut dihentikan supaya tidak menggantung berjam-jam.
			setTimeout(() => {
				endSession();
				end(0);
			}, 1_500);
		});
	});
}

/** Nama program dan induk satu proses. macOS tidak punya /proc, jadi di sana `ps` yang ditanya. */
function look(pid: number): { name: string; parent: number } {
	let raw: string;
	try {
		raw = readFileSync(`/proc/${pid}/stat`, "latin1");
	} catch {
		const m = /^\s*(\d+)\s+(.*\S)/.exec(execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))!;
		return { name: m[2]!.replace(/:.*$/, "").replace(/^.*\//, "").replace(/^-/, ""), parent: Number(m[1]) };
	}
	return { name: raw.slice(raw.indexOf("(") + 1, raw.lastIndexOf(")")), parent: Number(raw.slice(raw.lastIndexOf(")") + 2).split(" ")[1]) };
}

/** Menghentikan proses sshd milik sambungan ini saja: induk langsung kita, atau induk shell yang menjalankan kita. */
function endSession(): void {
	try {
		let pid = process.ppid;
		for (let i = 0; i < 2 && pid > 1; i++) {
			const { name, parent } = look(pid);
			if (/^sshd(?:-session)?$/.test(name)) return void process.kill(pid, "SIGTERM");
			if (!/^(?:sh|bash|dash|zsh|fish|ash|ksh)$/.test(name)) return;
			pid = parent;
		}
	} catch {
		// Tidak ketahuan induknya: sshd menutupnya sendiri begitu jaringannya dinyatakan mati.
	}
}

/** Titik masuk cepat dari `bin/griphub.js`. */
export async function main(args: string[]): Promise<void> {
	const [a, b] = args;
	const pairing = a === "--pasangan" && args.length === 2 && /^p_[a-z0-9]{4,20}$/.test(b ?? "");
	const device = args.length === 1 && /^d_[a-z0-9]{4,20}$/.test(a ?? "");
	if (!pairing && !device) {
		console.error("griphub sambung dijalankan oleh sshd, bukan langsung.");
		process.exit(2);
	}
	const code = await bridge(pairing ? { t: "bridge", pairing: b } : { t: "bridge", device: a }, async () => (await import("./nyala.ts")).wake());
	process.exit(code);
}
