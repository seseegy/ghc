/** Berganti versi dengan `pasang.sh` yang sungguhan: yang rusak tidak pernah menggantikan yang jalan (potongan 1.14). */

import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";

const repo = fileURLToPath(new URL("..", import.meta.url));
const cli = join(repo, "packages/cli");

/** Tempat unduhan tiruan, dan `npm` yang hanya menyambungkan paket yang sudah ada di repo. */
async function shop(t: TestContext) {
	const r = await Rumah.start((c) => {
		const { user, rounds } = conversation(c.body);
		return user.startsWith("lama") && rounds < 1 ? { tool: { name: "bash", arguments: { command: "sleep 4" } } } : { text: `Jawaban untuk ${user}` };
	});
	await r.down();
	const bin = join(r.b.root, "alat");
	const root = join(r.b.root, ".local", "share", "griphub-code");
	mkdirSync(bin);
	writeFileSync(join(bin, "npm"), `#!/bin/sh\nln -s "${join(repo, "node_modules")}" node_modules\n`);
	chmodSync(join(bin, "npm"), 0o755);
	const vars: NodeJS.ProcessEnv = { ...env(r.b), MOCK_KEEP: "1", PATH: `${bin}:${process.env.PATH}`, LANG: "id_ID.UTF-8", SHELL: "/bin/sh", NODE_OPTIONS: PRELOAD.join(" "), GRIPHUB_TEST_RULES: JSON.stringify({ watch: 200, scan: 300 }) };
	const launcher = join(r.b.root, ".local", "bin", "griphub");
	const griphub = (...args: string[]) => {
		const x = spawnSync(launcher, args, { encoding: "utf8", env: vars, cwd: r.b.project, timeout: 60_000 });
		return { code: x.status, out: `${x.stdout}${x.stderr}` };
	};
	/** Memasang satu versi. [change] mengubah isinya sebelum dibungkus. */
	const install = (version: string, change: (dir: string) => void = () => {}) => {
		const at = join(r.b.root, `rilis-${version}`);
		const dir = join(at, "griphub-code");
		mkdirSync(join(at, "rilis"), { recursive: true });
		for (const d of ["bin", "dist"]) cpSync(join(cli, d), join(dir, d), { recursive: true });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(cli, "package.json"), "utf8")), version }));
		change(dir);
		const tgz = join(at, "rilis", "griphub-code.tgz");
		execFileSync("tar", ["-czf", tgz, "-C", at, "griphub-code"]);
		const script = readFileSync(join(repo, "pasang.sh"), "utf8").replace(/^VERSI=.*$/m, `VERSI="${version}"`).replace(/^SHA256=.*$/m, `SHA256="${createHash("sha256").update(readFileSync(tgz)).digest("hex")}"`);
		const x = spawnSync("sh", ["-s"], { input: script, encoding: "utf8", env: { ...vars, GRIPHUB_SUMBER: `file://${at}` }, timeout: 60_000 });
		assert.equal(x.status, 0, x.stdout + x.stderr);
		return x.stdout;
	};
	const info = (): any => {
		try {
			return JSON.parse(readFileSync(join(r.b.data, "server", "berjalan.json"), "utf8"));
		} catch {
			return null;
		}
	};
	/** Seperti yang dilakukan cron atau jembatan: lepas, lewat pembungkusnya. */
	const start = () => spawn(launcher, ["server", "jalan"], { env: { ...vars, GRIPHUB_LAYANAN: "lepas" }, detached: true, stdio: "ignore" }).unref();
	t.after(async () => {
		const pid = info()?.pid;
		if (pid) process.kill(pid, "SIGTERM");
		await r.until("layanan berhenti", () => info() === null).catch(() => {});
		await wait(200);
		await r.stop();
	});
	const folders = () => readdirSync(root).filter((f) => /^\d/.test(f)).map((f) => f.replace(/-\d+$/, "")).sort();
	const link = (name: string) => basename(readlinkSync(join(root, name))).replace(/-\d+$/, "");
	return { r, root, launcher, griphub, install, info, start, folders, link };
}

suite("ganti versi", { concurrency: 2, skip: existsSync(join(cli, "dist", "sambung.js")) ? false : "dist belum dibuat" }, () => {
	test("versi baru menunggu chat selesai lalu menggantikan; yang rusak tidak pernah dipakai, juga setelah layanan mati", async (t) => {
		const { r, root, griphub, install, info, start, folders, link } = await shop(t);
		install("9.0.1");
		assert.equal(griphub("server", "cek").code, 0, griphub("server", "cek").out);
		start();
		await r.until("menyala", () => info()?.versi === "9.0.1");
		await r.until("tautan layanan", () => existsSync(join(root, "layanan")));
		const first = info().pid;

		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "lama sekali" });
		await r.until("bekerja", () => c.state.phase === "tools");
		assert.match(install("9.0.2"), /Layanan untuk HP ikut pindah ke versi ini begitu semua chat diam/);
		await r.until("lulus diperiksa", () => /update versi=9\.0\.2 result=ok/.test(r.log()));
		// Terminal sudah memakai yang baru, sedangkan giliran di HP tidak dipotong.
		assert.match(griphub("--version").out, /9\.0\.2/);
		assert.equal(info().pid, first);
		assert.match(griphub("server", "status").out, /Versi 9\.0\.2 sudah terpasang, dipakai begitu semua chat diam/);
		await r.until("berganti", () => k.bye === "updating");
		assert.ok(c.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk lama sekali")), "gilirannya selesai dulu");
		await r.until("versi baru jalan", () => info()?.versi === "9.0.2");
		assert.equal(link("layanan"), "9.0.2");
		const again = await r.phone();
		assert.equal(again.welcome!.versi, "9.0.2");
		await r.until("daftarnya datang", () => again.rows.get(c.chat)?.state === "done");

		// Rusak dengan cara yang tidak ketahuan pemasangnya: `--version` masih jalan.
		const notices: any[] = [];
		again.onMessage = (m) => m.t === "notice" && notices.push(m);
		const second = info().pid;
		install("9.0.3", (dir) => {
			for (const f of readdirSync(join(dir, "dist"))) if (/^layanan-/.test(f)) writeFileSync(join(dir, "dist", f), "export const x = ;\n");
		});
		await r.until("dikabarkan", () => notices.length > 0);
		assert.equal(notices[0].code, "update_failed");
		assert.match(notices[0].text, /9\.0\.3 gagal diperiksa/);
		await wait(1_000);
		assert.deepEqual([info().pid, info().versi, notices.length, again.connected], [second, "9.0.2", 1, true]);
		assert.match(griphub("server", "status").out, /9\.0\.3 gagal diperiksa/);
		assert.notEqual(griphub("server", "cek").code, 0);
		// Layanan mati, misalnya mesinnya dihidupkan ulang: yang menyala tetap versi yang sehat, walau `aktif` menunjuk yang rusak.
		assert.equal(link("aktif"), "9.0.3");
		process.kill(second, "SIGKILL");
		start();
		await r.until("menyala lagi", () => info()?.pid !== second && info()?.versi === "9.0.2");
		assert.ok(folders().includes("9.0.2"));

		// Perbaikannya terpasang: pindah sendiri. Folder yang dipakai layanan tidak pernah dihapus pemasang.
		install("9.0.4");
		await r.until("versi perbaikan jalan", () => info()?.versi === "9.0.4");
		assert.equal(link("layanan"), "9.0.4");
		// Kembali: yang rusak dilewati, jadi yang dipakai adalah versi sehat terakhir.
		const back = griphub("server", "kembali");
		assert.equal(back.code, 0, back.out);
		await r.until("versi sehat sebelumnya", () => info()?.versi === "9.0.2");
	});

	test("kembali ke versi sebelumnya, dan versi yang belum punya layanan tidak pernah dijalankan", async (t) => {
		const { r, griphub, install, info, start, link } = await shop(t);
		install("9.1.0");
		install("9.1.1");
		start();
		await r.until("menyala", () => info()?.versi === "9.1.1");
		const back = griphub("server", "kembali");
		assert.equal(back.code, 0, back.out);
		assert.match(back.out, /kembali ke versi 9\.1\.0 \(tadinya 9\.1\.1\)/);
		await r.until("layanan ikut", () => info()?.versi === "9.1.0");
		// Versi lama mengira `server cek` pesan untuk agent, yang memakai kredit.
		const calls = r.b.mock.calls.length;
		const ran = join(r.b.root, "dijalankan");
		install("0.3.0", (dir) => {
			for (const f of readdirSync(join(dir, "dist"))) if (f.startsWith("sambung")) execFileSync("rm", [join(dir, "dist", f)]);
			writeFileSync(join(dir, "bin", "griphub.js"), `import { appendFileSync } from "node:fs";\nif (process.argv[2] === "--version") console.log("0.3.0"); else appendFileSync(${JSON.stringify(ran)}, process.argv.slice(2).join(" "));\n`);
		});
		await r.until("ditolak", () => /update versi=0\.3\.0 result=no_service/.test(r.log()));
		await wait(500);
		assert.ok(!existsSync(ran));
		assert.equal(r.b.mock.calls.length, calls);
		assert.deepEqual([info().versi, link("aktif"), link("layanan")], ["9.1.0", "0.3.0", "9.1.0"]);
	});
});
