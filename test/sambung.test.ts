/**
 * Syarat selesai Tahap 3: chat berpindah HP → laptop → HP tanpa pesan hilang atau ganda, juga saat koneksi diputus.
 *
 * Semuanya asli kecuali dua hal: agent di server adalah host tiruan (protokol sama dengan host v1.0.165, tanpa router),
 * dan "HP" adalah klien yang berperilaku seperti app (resume, ambil alih). `griphub` dijalankan sebagai proses, lewat
 * `sshd` asli di 127.0.0.1.
 */

import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import xterm from "@xterm/headless";
import { HubClient, type Status, ensureKey, linkPaths, pairLine, socketWire } from "../packages/link/src/index.ts";
import { HostProcess } from "./fixtures/host-run.ts";
import { canRunSshd, Sshd } from "./fixtures/sshd.ts";

const BIN = process.env.GRIPHUB_BIN ?? new URL("../packages/cli/bin/griphub.js", import.meta.url).pathname;
let skip: string | false = canRunSshd() ? false : "sshd tidak ada";
let root: string;
let sshd: Sshd;
let host: HostProcess;
let data: string;
let laptop: string;
let serverProject: string;
const REMOTE = "https://github.com/acme/site.git";

const git = (cwd: string, ...args: string[]) => {
	const r = spawnSync("git", ["-c", "user.name=Uji", "-c", "user.email=uji@contoh", ...args], { cwd, encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
	return r.stdout.trim();
};

before(async () => {
	// Path soket unix paling panjang 104 huruf di macOS, dan folder sementaranya sendiri sudah separuhnya.
	root = realpathSync(mkdtempSync(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "ghc-sambung-")));
	if (skip) return;
	sshd = new Sshd(join(root, "server"));
	await sshd.start().catch((e) => (skip = `sshd: ${e.message}`));
	if (skip) return;
	// Satu repo, diklon di server (workspace agent) dan di laptop, dengan origin yang sama.
	const origin = join(root, "origin.git");
	git(root, "init", "-q", "--bare", origin);
	const seed = join(root, "seed");
	git(root, "clone", "-q", origin, seed);
	writeFileSync(join(seed, "app.js"), "console.log('v1')\n");
	git(seed, "add", ".");
	git(seed, "commit", "-q", "-m", "awal");
	git(seed, "push", "-q", "origin", "HEAD:main");
	serverProject = join(sshd.home, "workspace", "site");
	mkdirSync(join(sshd.home, "workspace"), { recursive: true });
	git(root, "clone", "-q", "-b", "main", origin, serverProject);
	git(serverProject, "remote", "set-url", "origin", REMOTE);
	laptop = join(root, "laptop", "site");
	git(root, "clone", "-q", "-b", "main", origin, laptop);
	git(laptop, "remote", "set-url", "origin", REMOTE);

	host = new HostProcess(sshd.home, { HOST_WORKSPACE: join(sshd.home, "workspace"), HOST_CHUNK_MS: "40", HOST_CHUNKS: "8" });
	await host.start();
	data = join(root, "data");
	const pub = ensureKey(linkPaths(data), "laptop-uji");
	const code = sshd.paste(pairLine(pub, sshd.etc)).trim();
	const r = cli(["pair", "--kode", code, "--alamat", `127.0.0.1:${sshd.port}`]);
	assert.equal(r.status, 0, r.stdout + r.stderr);
});
const running = new Set<ChildProcess>();
after(() => {
	// Uji yang gagal di tengah tidak boleh meninggalkan griphub yang menahan proses uji.
	for (const c of running) c.kill("SIGKILL");
	host?.stop();
	sshd?.stop();
	rmSync(root, { recursive: true, force: true });
});

const env = () => ({ ...process.env, GRIPHUB_CODE_HOME: data, NO_COLOR: "1", LC_ALL: "C.UTF-8", HOME: join(root, "laptop-home") });
const cli = (args: string[], cwd = laptop, input = "") => spawnSync(process.execPath, [BIN, ...args], { cwd, env: env(), input, encoding: "utf8", timeout: 120_000 });

/** `griphub` yang hidup, untuk diketik baris demi baris. */
class Live {
	readonly child: ChildProcess;
	out = "";
	constructor(args: string[]) {
		this.child = spawn(process.execPath, [BIN, ...args], { cwd: laptop, env: env(), stdio: ["pipe", "pipe", "pipe"] });
		running.add(this.child);
		this.child.once("exit", () => running.delete(this.child));
		this.child.stdout!.on("data", (d) => (this.out += d));
		this.child.stderr!.on("data", (d) => (this.out += d));
	}
	type(line: string) {
		this.child.stdin!.write(`${line}\n`);
	}
	async see(text: string | RegExp, ms = 20_000) {
		const end = Date.now() + ms;
		while (!(typeof text === "string" ? this.out.includes(text) : text.test(this.out))) {
			if (Date.now() > end) throw new Error(`tidak muncul: ${text}\n---\n${this.out}`);
			await new Promise((r) => setTimeout(r, 25));
		}
	}
	count(text: string) {
		return this.out.split(text).length - 1;
	}
	exited(): Promise<number | null> {
		return this.child.exitCode !== null ? Promise.resolve(this.child.exitCode) : new Promise((r) => this.child.once("exit", r));
	}
}

/** "HP": klien seperti app, lewat soket yang sama dengan griphub-attach. */
async function phone() {
	const client = new HubClient({ dial: () => socketWire(host.sock), backoffMs: [50] });
	const statuses: Status[] = [];
	const records: any[] = [];
	client.on("status", (s: Status) => statuses.push(s));
	client.on("record", (r) => records.push(r));
	void client.start();
	for (let i = 0; !statuses.some((s) => s.state === "live") && i < 400; i++) await new Promise((r) => setTimeout(r, 10));
	const turn = async (text: string) => {
		const before = records.filter((r) => r.type === "agent_done").length;
		await client.request("prompt", { text });
		for (let i = 0; records.filter((r) => r.type === "agent_done").length === before && i < 1000; i++) await new Promise((r) => setTimeout(r, 10));
	};
	return { client, statuses, records, turn };
}

const users = (file: string) =>
	(SessionManager.open(file).buildSessionContext().messages as any[]).filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content[0].text));
const replies = (file: string) => (SessionManager.open(file).buildSessionContext().messages as any[]).filter((m) => m.role === "assistant").length;

test("HP → laptop (attach, koneksi diputus di tengah) → HP: tidak ada pesan hilang atau ganda", async (t) => {
	if (skip) return t.skip(skip);
	// 1. HP membuka chat di proyek dan mengirim dua pesan.
	const hp = await phone();
	const st = await hp.client.request("new_session", { cwd: serverProject });
	await hp.turn("hp 1");
	await hp.turn("hp 2");
	const file = (await hp.client.request("state")).sessionFile as string;
	assert.ok(st.cwd.endsWith("site"));

	// 2. Laptop mengambil alih. HP ditendang, seperti app hari ini.
	const lap = new Live(["attach", "--takeover"]);
	await lap.see("hp 2");
	await lap.see("Ketik pesan");
	for (let i = 0; !hp.statuses.some((s) => s.state === "kicked") && i < 300; i++) await new Promise((r) => setTimeout(r, 10));
	assert.ok(hp.statuses.some((s) => s.state === "kicked"), "HP ditendang");

	lap.type("laptop 1 dengan jawaban panjang");
	await lap.see(/^[›>] laptop 1 dengan jawaban panjang$/m); // tandanya mengikuti terminal; host sudah menerima dan menggemakan pesannya
	await new Promise((r) => setTimeout(r, 120)); // jawaban sedang mengalir (8 potong × 40 ms)
	host.child!.kill("SIGUSR2"); // jaringan putus di tengah jawaban
	await lap.see("Sambungan putus");
	await lap.see("Tersambung lagi");
	await lap.see("balasan untuk: laptop 1 dengan jawaban panjang");
	lap.type("laptop 2");
	await lap.see("balasan untuk: laptop 2");
	lap.type("/keluar");
	assert.equal(await lap.exited(), 0, lap.out);
	assert.equal(lap.count("balasan untuk: laptop 2"), 1, "jawaban tidak tampil ganda");

	// 3. HP mengambil alih lagi dan melanjutkan.
	const hp2 = await phone();
	assert.equal((await hp2.client.request("state")).sessionFile, file, "chat yang sama tetap terbuka");
	await hp2.turn("hp 3");
	hp2.client.stop();
	hp.client.stop();

	assert.deepEqual(users(file), ["hp 1", "hp 2", "laptop 1 dengan jawaban panjang", "laptop 2", "hp 3"]);
	assert.equal(replies(file), 5);
});

test("attach di terminal: pesan tampil sekali, kerja agent terlihat, dan yang diketik saat putus tidak hilang", async (t) => {
	if (skip) return t.skip(skip);
	// `script` memberi terminal sungguhan. Versi macOS menolak masukan dari pipa.
	if (process.platform !== "linux" || spawnSync("script", ["--version"]).status !== 0) return t.skip("script (util-linux) tidak ada");
	const screen = new xterm.Terminal({ cols: 80, rows: 40, allowProposedApi: true });
	const child = spawn("script", ["-qfec", `stty cols 80 rows 40; exec "${process.execPath}" "${BIN}" attach --takeover`, "/dev/null"], { cwd: laptop, env: { ...env(), TERM: "xterm" }, stdio: ["pipe", "pipe", "inherit"] });
	running.add(child);
	child.stdout!.on("data", (d) => screen.write(d));
	const text = () => Array.from({ length: screen.buffer.active.length }, (_, y) => screen.buffer.active.getLine(y)!.translateToString(true)).join("\n");
	const see = async (want: RegExp) => {
		for (const end = Date.now() + 20_000; !want.test(text()); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`tidak muncul: ${want}\n${text()}`);
		return text();
	};
	await see(/Ketik pesan lalu Enter[\s\S]*\n› *$/m);
	child.stdin!.write("sekali saja\r");
	await see(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] (?:bekerja|menulis) · \d+ dtk ›/);
	const done = await see(/balasan untuk: sekali saja[\s\S]*\n› *$/m);
	assert.equal(done.match(/^› sekali saja$/gm)?.length, 1, done);
	host.child!.kill("SIGUSR2");
	await see(/menyambung lagi dalam \d+ dtk ›/);
	child.stdin!.write("saat putus\r");
	await see(/pesannya belum dikirim/);
	const back = await see(/Tersambung lagi\.[\s\S]*\n› saat putus$/m);
	assert.doesNotMatch(back, /connection lost/);
	child.stdin!.write(", lengkap\r");
	await see(/balasan untuk: saat putus, lengkap/);
	child.stdin!.write("/keluar\r");
	await new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r(null)));
	running.delete(child);
});

test("agent di server dinyalakan ulang saat menunggu izin: pesan berikutnya tetap terkirim", async (t) => {
	if (skip) return t.skip(skip);
	const lap = new Live(["attach", "--takeover"]);
	await lap.see("Ketik pesan");
	lap.type("pakai alat [izin]");
	await lap.see("Izin diminta");
	const before = host.epoch;
	host.child!.kill("SIGKILL");
	await host.restarted(before);
	await lap.see(/dimuat ulang:[\s\S]*Tersambung ke/);
	lap.type("sesudah nyala ulang");
	await lap.see("balasan untuk: sesudah nyala ulang");
	const again = host.epoch;
	lap.type("/keluar");
	assert.equal(await lap.exited(), 0, lap.out);
	// Agent yang menyala ulang membuka chat lain. Saat keluar, chat semula dikembalikan dan agent diminta memulai ulang.
	assert.match(lap.out, /Mengembalikan chat semula/);
	await host.restarted(again);
});

test("pull dari server lalu send server: chat dan kode pindah, salinan asal utuh, rahasia tidak ikut", async (t) => {
	if (skip) return t.skip(skip);
	const hp = await phone();
	await hp.client.request("new_session", { cwd: serverProject });
	await hp.turn("buat fitur");
	const file = (await hp.client.request("state")).sessionFile as string;
	const id = (await hp.client.request("state")).sessionId as string;
	hp.client.stop();
	// Agent di server mengubah kode tanpa commit, dan ada berkas rahasia.
	writeFileSync(join(serverProject, "app.js"), "console.log('v2')\n");
	writeFileSync(join(serverProject, "baru.js"), "export const x = 1\n");
	writeFileSync(join(serverProject, ".env"), "TOKEN=rahasia\n");
	const serverHead = git(serverProject, "rev-parse", "HEAD");

	// Laptop menarik chat itu.
	const pulled = cli(["pull", "--chat", id]);
	assert.equal(pulled.status, 0, pulled.stdout + pulled.stderr);
	assert.match(pulled.stdout, /diterapkan/);
	assert.match(pulled.stdout, /\.env/);
	assert.equal(readFileSync(join(laptop, "app.js"), "utf8"), "console.log('v2')\n");
	assert.equal(readFileSync(join(laptop, "baru.js"), "utf8"), "export const x = 1\n");
	assert.equal(existsSync(join(laptop, ".env")), false, "rahasia tidak ikut");
	assert.equal(git(laptop, "rev-parse", "HEAD"), serverHead, "cabang laptop tidak berubah");
	const localDir = join(data, "agent", "sessions", `--${laptop.replace(/^\//, "").replace(/[/\\:]/g, "-")}--`);
	const localFiles = readdirSync(localDir).filter((n) => n.endsWith(".jsonl"));
	assert.equal(localFiles.length, 1);
	const localFile = join(localDir, localFiles[0]!);
	assert.deepEqual(users(localFile), ["buat fitur"]);
	assert.notEqual(SessionManager.open(localFile).getSessionId(), id, "chat lokal adalah fork");

	// Laptop melanjutkan: satu giliran lagi dan perubahan kode.
	const sm = SessionManager.open(localFile);
	sm.appendMessage({ role: "user", content: [{ type: "text", text: "dari laptop" }], timestamp: Date.now() } as any);
	sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "oke" }], api: "x", provider: "griphub", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } as any);
	writeFileSync(join(laptop, "app.js"), "console.log('v3')\n");

	// Kirim kembali ke server. Folder server masih punya perubahan lain, jadi worktree baru, tidak menimpa.
	const sent = cli(["send", "server", "--ya"]);
	assert.equal(sent.status, 0, sent.stdout + sent.stderr);
	assert.match(sent.stdout, /worktree/);
	assert.equal(readFileSync(join(serverProject, "app.js"), "utf8"), "console.log('v2')\n", "folder server tidak ditimpa");
	const wt = readdirSync(join(sshd.home, "workspace")).find((n) => n.startsWith("site-"));
	assert.ok(wt, "worktree dibuat");
	assert.equal(readFileSync(join(sshd.home, "workspace", wt!, "app.js"), "utf8"), "console.log('v3')\n");

	// HP melihat chat baru di daftar tanpa ditendang, dan isinya lengkap.
	const hp2 = await phone();
	const list = (await hp2.client.request("sessions")) as any[];
	const arrived = list.find((c) => c.cwd === join(sshd.home, "workspace", wt!));
	assert.ok(arrived, JSON.stringify(list.map((c) => c.cwd)));
	await hp2.client.request("open_session", { path: arrived.path });
	await hp2.turn("lanjut di hp");
	hp2.client.stop();
	assert.deepEqual(users(arrived.path), ["buat fitur", "dari laptop", "lanjut di hp"]);
	assert.deepEqual(users(file), ["buat fitur"], "chat asal tidak berubah");
	const custom = (SessionManager.open(arrived.path).buildSessionContext().messages as any[]).filter((m) => m.customType === "griphub_handoff");
	assert.equal(custom.length, 2, "catatan serah terima: tarik dan kirim");
});

test("lewat griphub-sync (app mode HP): pull --hp lalu send hp selalu chat baru, chat HP tidak diubah", async (t) => {
	if (skip) return t.skip(skip);
	// Repo sinkron seperti yang ditulis app: chat HP dengan path HP, dan projects.json.
	const bare = join(root, "griphub-sync.git");
	git(root, "init", "-q", "--bare", "-b", "main", bare);
	const phoneSide = join(root, "hp-sync");
	git(root, "clone", "-q", bare, phoneSide);
	const ws = "/data/user/0/com.griphub.app/files/home/workspace";
	const sm = SessionManager.create(`${ws}/site`, join(root, "hp-agent"));
	sm.appendMessage({ role: "user", content: [{ type: "text", text: "dari hp" }], timestamp: Date.now() } as any);
	sm.appendMessage({ role: "assistant", content: [{ type: "text", text: "siap" }], api: "x", provider: "griphub", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } as any);
	const phoneFile = sm.getSessionFile()!;
	const folder = `--${`${ws}/site`.replace(/^\//, "").replace(/[/\\:]/g, "-")}--`; // aturan folder pi
	mkdirSync(join(phoneSide, "sessions", folder), { recursive: true });
	const phoneRel = join("sessions", folder, phoneFile.split("/").at(-1)!);
	writeFileSync(join(phoneSide, phoneRel), readFileSync(phoneFile));
	writeFileSync(join(phoneSide, "projects.json"), `${JSON.stringify([{ name: "site", remote: REMOTE, branch: "main" }], null, 1)}\n`);
	git(phoneSide, "add", ".");
	git(phoneSide, "commit", "-q", "-m", "sync dari hp");
	git(phoneSide, "push", "-q", "origin", "HEAD:main");
	const phoneBytes = readFileSync(join(phoneSide, phoneRel), "utf8");

	const pulled = cli(["pull", "--hp", "--repo", `file://${bare}`, "--chat", sm.getSessionId()]);
	assert.equal(pulled.status, 0, pulled.stdout + pulled.stderr);
	assert.match(pulled.stdout, /belum di-commit di HP/);
	const localDir = join(data, "agent", "sessions", `--${laptop.replace(/^\//, "").replace(/[/\\:]/g, "-")}--`);
	const mine = readdirSync(localDir)
		.map((n) => join(localDir, n))
		.find((f) => users(f)[0] === "dari hp");
	assert.ok(mine, "chat HP ada di laptop");
	const local = SessionManager.open(mine!);
	assert.equal(local.getCwd(), laptop);
	local.appendMessage({ role: "user", content: [{ type: "text", text: "lanjut di laptop" }], timestamp: Date.now() } as any);
	local.appendMessage({ role: "assistant", content: [{ type: "text", text: "ok" }], api: "x", provider: "griphub", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() + 5000 } as any);

	const sent = cli(["send", "hp", "--ya", "--chat", local.getSessionId()]);
	assert.equal(sent.status, 0, sent.stdout + sent.stderr);
	git(phoneSide, "pull", "-q", "origin", "main");
	assert.equal(readFileSync(join(phoneSide, phoneRel), "utf8"), phoneBytes, "chat milik HP tidak diubah");
	const files = readdirSync(join(phoneSide, "sessions", folder));
	assert.equal(files.length, 2, "chat baru di folder proyek HP");
	const arrived = join(phoneSide, "sessions", folder, files.find((f) => !phoneRel.endsWith(f))!);
	const opened = SessionManager.open(arrived);
	assert.equal(opened.getCwd(), `${ws}/site`, "path HP, dipelajari dari repo");
	assert.notEqual(opened.getSessionId(), sm.getSessionId());
	assert.deepEqual(users(arrived), ["dari hp", "lanjut di laptop"]);
	assert.deepEqual(JSON.parse(readFileSync(join(phoneSide, "projects.json"), "utf8")), [{ name: "site", remote: REMOTE, branch: "main" }]);
});
