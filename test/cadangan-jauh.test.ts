/** Cadangan yang keluar dari mesin ini, dan yang berjalan sendiri: sebelum pembaruan, ke GitHub, terjadwal, dan lewat SSH. */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { backupDue } from "../packages/cli/src/backup/github.ts";
import { sessionFolder } from "../packages/link/src/session.ts";
import { ensureKey, linkPaths, pairLine } from "../packages/link/src/ssh.ts";
import { BIN } from "./fixtures/griphub.ts";
import "./fixtures/keychain.ts";
import { Rumah } from "./fixtures/layanan.ts";
import { canRunSshd, Sshd } from "./fixtures/sshd.ts";

const PASS = "kuda baterai staples benar";
const KEY = ["grip", "9f8e7d6c5b4a39281706"].join("_");
const SKIP = existsSync(join(BIN, "..", "..", "dist", "griphub.js")) ? false : "dist belum dibuat";

/** Satu mesin dengan folder home dan data sendiri; `griphub` dijalankan seperti oleh pengguna. */
class Mesin {
	readonly home: string;
	readonly env: NodeJS.ProcessEnv;
	/** Yang dihentikan sebelum foldernya dihapus. */
	readonly first: (() => unknown)[] = [];

	constructor(t: TestContext, name: string, extra: NodeJS.ProcessEnv = {}) {
		this.home = realpathSync(mkdtempSync(join(tmpdir(), `ghc-${name}-`)));
		t.after(async () => {
			for (const stop of this.first) await stop();
			rmSync(this.home, { recursive: true, force: true, maxRetries: 5 });
		});
		mkdirSync(join(this.home, "tmp"));
		this.env = { PATH: process.env.PATH, HOME: this.home, TMPDIR: join(this.home, "tmp"), LANG: "id_ID.UTF-8", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(this.home, ".gitconfig"), ...extra };
		writeFileSync(join(this.home, ".gitconfig"), "");
	}

	get root(): string {
		return join(this.home, ".griphub-code");
	}

	put(rel: string, text: string, mode = 0o600): string {
		const file = join(this.home, rel);
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, text, { mode });
		return file;
	}

	chat(name: string, text: string): void {
		const cwd = join(this.home, name);
		mkdirSync(cwd, { recursive: true });
		const id = `0199f7a0-0000-7000-8000-${Buffer.from(name.padEnd(6, "_")).toString("hex")}`;
		this.put(`.griphub-code/agent/sessions/${sessionFolder(cwd)}/2026-12-20T03-04-05-000Z_${id}.jsonl`, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-20T03:04:05.000Z", cwd })}\n${JSON.stringify({ type: "message", id: "aaaa0001", parentId: null, message: { role: "user", content: text } })}\n`);
	}

	chats(): string {
		const dir = join(this.root, "agent", "sessions");
		return existsSync(dir) ? readdirSync(dir).flatMap((d) => readdirSync(join(dir, d)).map((f) => readFileSync(join(dir, d, f), "utf8"))).join("") : "";
	}

	run(args: string[], env: NodeJS.ProcessEnv = {}): { code: number | null; out: string } {
		const r = spawnSync(process.execPath, [BIN, ...args], { cwd: this.home, encoding: "utf8", env: { ...this.env, ...env }, timeout: 60_000 });
		return { code: r.status, out: r.stdout + r.stderr };
	}
}

/** Pengganti GitHub: repo di disk, dan `gh` yang menjawab dari berkas `privat`. */
function github(t: TestContext): { bin: string; at: (name: string) => string; say: (what: string) => void; vars: NodeJS.ProcessEnv; log: () => string } {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "ghc-github-")));
	t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
	const bin = join(dir, "bin");
	mkdirSync(bin);
	writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$*" >> "${dir}/log"\ncase "$*" in\n"api user --jq .login") echo budi;;\n"api repos/"*) v=$(cat "${dir}/privat"); case $v in hilang) echo "gh: Not Found (HTTP 404)" >&2; exit 1;; mati) echo "tidak ada jaringan" >&2; exit 1;; *) echo "$v";; esac;;\n*) exit 1;;\nesac\n`);
	chmodSync(join(bin, "gh"), 0o755);
	const at = (name: string) => join(dir, `${name}.git`);
	return {
		bin, at,
		say: (what) => writeFileSync(join(dir, "privat"), what),
		log: () => (existsSync(join(dir, "log")) ? readFileSync(join(dir, "log"), "utf8") : ""),
		vars: { PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.file://${dir}/.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/budi/" },
	};
}

const bare = (dir: string) => execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir]);
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();

suite("cadangan keluar mesin", { concurrency: 3, skip: SKIP }, () => {
	test("griphub update menyimpan dulu, sebelum pemasangnya jalan, dan hanya tiga simpanan terakhir yang tersisa", (t) => {
		const m = new Mesin(t, "update");
		m.chat("toko", "keranjang");
		m.put(".griphub-code/credentials.json", JSON.stringify({ version: 1, key: KEY }));
		// Pemasang tiruan mencatat simpanan yang sudah ada saat ia mulai.
		const preload = m.put("tiruan.mjs", `globalThis.fetch = async () => new Response('VERSI="${"99.0.0"}"\\nls "$HOME/.griphub-code/backup" | wc -l >> "$HOME/dipasang"\\n');\n`);
		const update = (now = preload) => {
			const r = spawnSync(process.execPath, ["--import", now, BIN, "update"], { encoding: "utf8", env: m.env, cwd: m.home });
			assert.equal(r.status, 0, r.stdout + r.stderr);
			return r.stdout + r.stderr;
		};
		assert.match(update(), /Chat dan setelan disimpan dulu .*griphub restore --last/);
		for (let i = 0; i < 4; i++) update();
		const kept = readdirSync(join(m.root, "backup"));
		assert.equal(kept.length, 3, kept.join(" "));
		assert.deepEqual(readFileSync(join(m.home, "dipasang"), "utf8").trim().split(/\s+/), ["1", "2", "3", "3", "3"]);
		for (const f of kept) assert.ok(!execFileSync("tar", ["-xzOf", join(m.root, "backup", f)], { encoding: "utf8" }).includes(KEY));
		// Yang terpasang sudah lebih baru: tidak ada yang dipasang, jadi tidak ada yang disimpan.
		const old = m.put("lama.mjs", `globalThis.fetch = async () => new Response('VERSI="0.0.1"\\nexit 1\\n');\n`);
		update(old);
		assert.deepEqual(readdirSync(join(m.root, "backup")), kept);
		// Folder simpanan yang tidak bisa ditulis tidak menahan pembaruan.
		rmSync(join(m.root, "backup"), { recursive: true });
		writeFileSync(join(m.root, "backup"), "");
		assert.match(update(), /gagal dibuat .*Pembaruan tetap dilanjutkan/);

		rmSync(join(m.root, "backup"));
		update();
		rmSync(join(m.root, "agent"), { recursive: true });
		assert.equal(m.run(["restore", "--last", "--ya"]).code, 0);
		assert.match(m.chats(), /keranjang/);
	});

	test("GitHub: hanya menerima berkas terkunci, repo publik dan repo berisi hal lain ditolak, riwayatnya satu commit", (t) => {
		const hub = github(t);
		const repo = hub.at("griphub-backup");
		const m = new Mesin(t, "satu", hub.vars);
		m.chat("toko", "keranjang rahasia");
		const push = (args: string[] = [], env: NodeJS.ProcessEnv = { GRIPHUB_BACKUP_PASSPHRASE: PASS }) => m.run(["backup", "--github", ...args], env);

		hub.say("false");
		bare(repo);
		assert.match(push().out, /budi\/griphub-backup bersifat publik/);
		hub.say("hilang");
		assert.match(push().out, /belum ada atau tidak bisa dibuka\. Buat dulu sebagai repo privat/);
		assert.doesNotMatch(hub.log(), /create/, "repo tidak pernah dibuat tanpa ditanya");
		hub.say("mati");
		assert.match(push().out, /Tidak bisa memastikan repo itu privat/);
		assert.equal(git(repo, "for-each-ref"), "", "belum ada yang dikirim");
		hub.say("true");
		assert.match(push([], {}).out, /perlu passphrase/);
		assert.equal(git(repo, "for-each-ref"), "");

		// Repo dengan isi milik orang lain tidak pernah ditimpa.
		const other = hub.at("proyek");
		bare(other);
		const work = join(m.home, "kerja");
		execFileSync("git", ["clone", "-q", other, work], { stdio: "ignore" });
		writeFileSync(join(work, "kode.js"), "1\n");
		git(work, "add", "-A");
		git(work, "-c", "user.name=u", "-c", "user.email=u@example.com", "commit", "-qm", "kode");
		git(work, "push", "-q", "origin", "HEAD:main");
		const tip = git(other, "rev-parse", "main");
		assert.match(push(["--repo", "budi/proyek"]).out, /berisi hal lain/);
		assert.equal(git(other, "rev-parse", "main"), tip);

		for (let i = 0; i < 9; i++) {
			m.chat("toko", `keranjang rahasia ${i}`);
			const r = push();
			assert.equal(r.code, 0, r.out);
		}
		assert.equal(git(repo, "rev-list", "--count", "main"), "1");
		const files = git(repo, "ls-tree", "-r", "--name-only", "main").split("\n");
		assert.equal(new Set(files.filter((f) => f.includes("/")).map((f) => f.split("/")[0])).size, 7, files.join(" "));
		for (const f of files.filter((f) => f.includes("/"))) assert.ok(execFileSync("git", ["-C", repo, "show", `main:${f}`]).subarray(0, 15).equals(Buffer.from("GRIPHUB-BACKUP-")));
		assert.ok(!existsSync(join(m.root, "backup", "passphrase")), "passphrase hanya disimpan untuk jadwal harian");

		// Mesin kedua memakai repo yang sama tanpa menghapus milik yang pertama, lalu mengambil yang terbaru.
		const dua = new Mesin(t, "dua", hub.vars);
		assert.match(dua.run(["restore", "--github", "--ya"], { GRIPHUB_BACKUP_PASSPHRASE: "salah salah salah" }).out, /Passphrase salah/);
		assert.equal(dua.chats(), "");
		const back = dua.run(["restore", "--github", "--ya"], { GRIPHUB_BACKUP_PASSPHRASE: PASS });
		assert.equal(back.code, 0, back.out);
		assert.match(dua.chats(), /keranjang rahasia 8/);
		assert.deepEqual(readdirSync(join(dua.root, "backup")).filter((f) => f.startsWith(".")), [], "tidak ada berkas sementara yang tertinggal");
	});

	test("terjadwal: layanan mengirim sendiri sekali sehari, dan hari tanpa perubahan tidak mengirim apa pun", async (t) => {
		const hub = github(t);
		const repo = hub.at("griphub-backup");
		bare(repo);
		hub.say("true");
		const m = new Mesin(t, "harian", hub.vars);
		m.chat("toko", "keranjang");
		const on = m.run(["backup", "--github", "--daily", "--repo", `file://${repo}`], { GRIPHUB_BACKUP_PASSPHRASE: PASS });
		assert.equal(on.code, 0, on.out);
		assert.match(on.out, /Cadangan harian menyala[\s\S]*griphub server sedang tidak jalan/);
		const secret = join(m.root, "backup", "passphrase");
		assert.equal(statSync(secret).mode & 0o777, 0o600);
		const state = join(m.root, "backup", "github.json");
		const read = () => JSON.parse(readFileSync(state, "utf8"));
		assert.equal(backupDue(m.root), false, "baru saja");
		assert.equal(backupDue(m.root, Date.now() + 25 * 3_600_000), true);
		assert.ok(!readFileSync(state, "utf8").includes(PASS));

		// Sehari kemudian, di layanan yang sungguhan.
		const r = await Rumah.start(() => ({ text: "Ya." }), { rules: { backup: 200 } });
		t.after(() => r.stop());
		mkdirSync(join(r.b.data, "backup"), { recursive: true });
		const cwd = join(r.b.root, "proyek");
		mkdirSync(join(r.b.data, "agent", "sessions", sessionFolder(cwd)), { recursive: true });
		writeFileSync(join(r.b.data, "agent", "sessions", sessionFolder(cwd), "2026-12-20T03-04-05-000Z_0199f7a0-0000-7000-8000-000000000009.jsonl"), `${JSON.stringify({ type: "session", version: 3, id: "0199f7a0-0000-7000-8000-000000000009", timestamp: "2026-12-20T03:04:05.000Z", cwd })}\n`);
		writeFileSync(join(r.b.data, "backup", "passphrase"), `${PASS}\n`);
		const tip = git(repo, "rev-parse", "main");
		writeFileSync(join(r.b.data, "backup", "github.json"), JSON.stringify({ ...read(), digest: "lama", last: 1, tried: 1 }));
		await r.until("terkirim", () => /backup result=ok/.test(r.log()), 40_000);
		assert.notEqual(git(repo, "rev-parse", "main"), tip);
		assert.ok(!r.log().includes(PASS));

		const now = read();
		const sent = git(repo, "rev-parse", "main");
		writeFileSync(state, JSON.stringify({ ...now, last: 1, tried: 1 }));
		const same = m.run(["backup", "--github", "--scheduled"]);
		assert.match(same.out, /Tidak ada yang berubah/);
		assert.equal(git(repo, "rev-parse", "main"), sent);
		assert.ok(read().last > 1);

		assert.match(m.run(["backup", "--github", "--daily=off"]).out, /Cadangan harian dimatikan/);
		assert.ok(!existsSync(secret));
		assert.equal(backupDue(m.root, Date.now() + 99 * 3_600_000), false);
	});

	test("rahasia yang disamarkan di cadangan pertama tetap disamarkan di cadangan hariannya", (t) => {
		const hub = github(t);
		const repo = hub.at("griphub-backup");
		bare(repo);
		hub.say("true");
		const m = new Mesin(t, "samar", hub.vars);
		const token = `ghp_${"aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dF3hJ5"}`;
		m.chat("toko", `kuncinya ${token}`);
		const on = m.run(["backup", "--github", "--daily", "--mask", "--repo", `file://${repo}`], { GRIPHUB_BACKUP_PASSPHRASE: PASS });
		assert.equal(on.code, 0, on.out);
		m.chat("gudang", `masih ${token}`);
		const lagi = m.run(["backup", "--github", "--scheduled"]);
		assert.equal(lagi.code, 0, lagi.out);
		const lain = new Mesin(t, "samar-dua", hub.vars);
		const back = lain.run(["restore", "--github", "--repo", `file://${repo}`, "--ya"], { GRIPHUB_BACKUP_PASSPHRASE: PASS });
		assert.equal(back.code, 0, back.out);
		assert.match(lain.chats(), /kuncinya[\s\S]*masih|masih[\s\S]*kuncinya/);
		assert.ok(!lain.chats().includes(token));
	});

	test("pindah mesin lewat SSH: terkirim terkunci, dipulihkan di sana, dan yang sudah ada di sana tidak ditimpa", { skip: canRunSshd() ? false : "tidak ada sshd" }, async (t) => {
		const m = new Mesin(t, "ssh");
		m.chat("toko", "dari laptop");
		// "Server"-nya berbagi disk dengan mesin ini; di mesin yang sungguh lain, folder lamanya tidak ada.
		rmSync(join(m.home, "toko"), { recursive: true });
		m.put(".griphub-code/settings.json", JSON.stringify({ version: 1, data: { theme: "dark", sessionLimit: 70 } }));
		m.put(".griphub-code/credentials.json", JSON.stringify({ version: 1, key: KEY }));
		const s = new Sshd(join(m.home, "server"));
		await s.start();
		m.first.push(() => s.stop());
		const key = linkPaths(join(m.home, "kunci"));
		s.paste(pairLine(ensureKey(key, "uji"), s.etc));
		const known = m.put("known_hosts", `[127.0.0.1]:${s.port} ${s.hostKey}\n`);
		const cfg = m.put("ssh_config", `IdentityFile ${key.key}\nIdentitiesOnly yes\nUserKnownHostsFile ${known}\nStrictHostKeyChecking yes\nBatchMode yes\n`);
		// Mencatat argumennya: passphrase dan isi cadangan tidak boleh lewat sini.
		const ssh = m.put("ssh.sh", `#!/bin/sh\necho "$*" >> "${m.home}/argumen"\nexec ssh -F "${cfg}" "$@"\n`, 0o755);
		const send = (...args: string[]) => m.run(["backup", "--to", `${s.user}@127.0.0.1:${s.port}`, "--ya", ...args], { GRIPHUB_SSH: ssh });

		assert.match(send().out, /GripHub Code belum ada di .*Pasang dulu di sana: curl/);
		const there = (text: string) => {
			mkdirSync(join(s.home, ".local", "bin"), { recursive: true });
			writeFileSync(join(s.home, ".local", "bin", "griphub"), text, { mode: 0o755 });
		};
		there("#!/bin/sh\necho 'griphub 0.5.2 (pi 1.11.0)'\n");
		assert.match(send().out, /memakai griphub 0\.5\.2, yang belum bisa memulihkan/);
		const data = join(s.home, ".griphub-code");
		assert.ok(!existsSync(data));

		there(`#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$@"\n`);
		mkdirSync(data);
		writeFileSync(join(data, "settings.json"), JSON.stringify({ version: 1, data: { theme: "light" } }));
		const r = send();
		assert.equal(r.code, 0, r.out);
		assert.match(r.out, /1 chat ditambahkan[\s\S]*Selesai\. Data mesin ini sudah ada di/);
		assert.deepEqual(JSON.parse(readFileSync(join(data, "settings.json"), "utf8")).data, { theme: "light", sessionLimit: 70 });
		// Folder proyeknya mengikuti home akun di sana.
		const [dir] = readdirSync(join(data, "agent", "sessions"));
		assert.equal(dir, sessionFolder(join(s.home, "toko")));
		assert.ok(!existsSync(join(data, "credentials.json")), "kunci tidak ikut tanpa diminta");
		assert.equal(send("--with-keys").code, 0);
		assert.equal(JSON.parse(readFileSync(join(data, "credentials.json"), "utf8")).key, KEY);
		for (const at of [data, m.root]) assert.deepEqual(readdirSync(join(at, "backup")).filter((f) => f.startsWith(".")), []);
		assert.deepEqual(readdirSync(join(m.home, "tmp")).filter((f) => f.startsWith("ghc-")), [], "sambungan dan folder sementaranya sudah ditutup saat perintahnya selesai");
		const said = readFileSync(join(m.home, "argumen"), "utf8");
		assert.ok(!said.includes(KEY) && !/[\w-]{43}/.test(said.replaceAll(m.home, "")), said);
		assert.match(readFileSync(join(m.root, "settings.json"), "utf8"), /dark/, "mesin asal tidak berubah");
	});
});
