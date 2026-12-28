import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { Checkpoints, type Turn } from "../src/index.ts";

const temp = (name: string) => mkdtempSync(join(tmpdir(), `ghc-${name}-`));

/** Semua berkas proyek: isi, izin, dan sasaran symlink. */
function photo(root: string, skip = /(?:^|\/)(?:\.git|node_modules)(?:\/|$)/): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (dir: string) => {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			const p = join(dir, e.name);
			const rel = relative(root, p);
			if (skip.test(rel)) continue;
			if (e.isDirectory()) {
				if (!readdirSync(p).length) out[`${rel}/`] = "kosong";
				walk(p);
			} else if (e.isSymbolicLink()) out[rel] = `-> ${readlinkSync(p)}`;
			else out[rel] = `${(statSync(p).mode & 0o777).toString(8)} ${readFileSync(p).toString("base64")}`;
		}
	};
	walk(root);
	return out;
}

function project(git: boolean): string {
	const dir = temp("proyek");
	const put = (p: string, body: string | Buffer, mode = 0o644) => {
		mkdirSync(join(dir, p, ".."), { recursive: true });
		writeFileSync(join(dir, p), body);
		chmodSync(join(dir, p), mode);
	};
	put("src/a.ts", "satu\r\ndua\r\n");
	put("src/b.ts", "tetap\n");
	put("nama dengan spasi é.txt", "x");
	put("biner.bin", Buffer.from([0, 255, 13, 10, 0, 1]));
	put("jalan.sh", "#!/bin/sh\n", 0o755);
	put(".env", "RAHASIA=1\n", 0o600);
	put("abaikan/kecil.txt", "diabaikan git tetapi kecil");
	put("node_modules/x/index.js", "paket");
	put(".gitignore", ".env\nabaikan/\nnode_modules/\n");
	put(".gitattributes", "* text=auto eol=lf\n*.bin filter=lfs\n");
	mkdirSync(join(dir, "logs"));
	symlinkSync("src/a.ts", join(dir, "tautan"));
	if (git) {
		const run = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "pipe" });
		run("init", "-q");
		run("-c", "user.name=u", "-c", "user.email=u@localhost", "add", "-A");
		run("-c", "user.name=u", "-c", "user.email=u@localhost", "commit", "-qm", "awal");
	}
	return dir;
}

function damage(dir: string): void {
	writeFileSync(join(dir, "src/a.ts"), "diganti\n");
	rmSync(join(dir, "nama dengan spasi é.txt"));
	renameSync(join(dir, "biner.bin"), join(dir, "pindah.bin"));
	rmSync(join(dir, ".env"));
	writeFileSync(join(dir, "abaikan/kecil.txt"), "rusak");
	chmodSync(join(dir, "jalan.sh"), 0o644);
	mkdirSync(join(dir, "baru/dalam"), { recursive: true });
	writeFileSync(join(dir, "baru/dalam/c.ts"), "baru");
	writeFileSync(join(dir, "logs/x.log"), "isi");
	rmSync(join(dir, "tautan"));
	writeFileSync(join(dir, "tautan"), "bukan tautan lagi");
	writeFileSync(join(dir, ".gitignore"), "src/\n");
}

for (const git of [true, false]) {
	test(`undo mengembalikan semua berkas byte demi byte (${git ? "dengan" : "tanpa"} git)`, async () => {
		const dir = project(git);
		const cp = new Checkpoints(temp("cp"), dir);
		const was = photo(dir);
		const head = git ? readFileSync(join(dir, ".git/index")) : null;
		const turn: Turn = { label: "uji", before: await cp.take(), after: null };
		damage(dir);
		turn.after = await cp.take();
		const plan = await cp.plan([turn]);
		assert.deepEqual(plan.items.find((i) => i.path === ".env"), { path: ".env", action: "recreate", touchedSince: false });
		assert.deepEqual(plan.items.find((i) => i.path === "baru/dalam/c.ts"), { path: "baru/dalam/c.ts", action: "delete", touchedSince: false });
		assert.ok(plan.skipped.includes("node_modules/"));
		await cp.apply(plan);
		assert.deepEqual(photo(dir), was);
		assert.equal(readFileSync(join(dir, "node_modules/x/index.js"), "utf8"), "paket");
		if (head) assert.deepEqual(readFileSync(join(dir, ".git/index")), head, "indeks git pengguna tidak disentuh");
	});
}

test("perubahan pengguna setelah giliran selesai tidak ikut dibatalkan, kecuali di berkas yang sama", async () => {
	const dir = project(false);
	const cp = new Checkpoints(temp("cp"), dir);
	const turn: Turn = { label: "", before: await cp.take(), after: null };
	writeFileSync(join(dir, "src/a.ts"), "agent");
	turn.after = await cp.take();
	writeFileSync(join(dir, "src/b.ts"), "pengguna");
	writeFileSync(join(dir, "milik-pengguna.txt"), "baru");
	let plan = await cp.plan([turn]);
	assert.deepEqual(plan.items, [{ path: "src/a.ts", action: "restore", touchedSince: false }]);
	writeFileSync(join(dir, "src/a.ts"), "agent lalu pengguna");
	plan = await cp.plan([turn]);
	assert.equal(plan.items[0]!.touchedSince, true);
	const saved = await cp.apply(plan);
	assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), "satu\r\ndua\r\n");
	assert.equal(readFileSync(join(dir, "src/b.ts"), "utf8"), "pengguna");
	assert.ok(existsSync(join(dir, "milik-pengguna.txt")));
	// Undo-nya sendiri bisa dibatalkan.
	await cp.apply(await cp.plan([{ label: "", before: saved, after: null }]));
	assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), "agent lalu pengguna");
});

test("beberapa giliran sekaligus kembali ke yang paling awal", async () => {
	const dir = project(true);
	const cp = new Checkpoints(temp("cp"), dir);
	const was = photo(dir);
	const turns: Turn[] = [];
	for (const n of [1, 2, 3]) {
		const before = await cp.take();
		writeFileSync(join(dir, "src/a.ts"), `putaran ${n}`);
		writeFileSync(join(dir, `berkas-${n}.txt`), "x");
		turns.push({ label: String(n), before, after: await cp.take() });
	}
	await cp.apply(await cp.plan(turns.slice(1)));
	assert.equal(readFileSync(join(dir, "src/a.ts"), "utf8"), "putaran 1");
	assert.ok(existsSync(join(dir, "berkas-1.txt")) && !existsSync(join(dir, "berkas-2.txt")));
	await cp.apply(await cp.plan(turns));
	assert.deepEqual(photo(dir), was);
});

test("repo di dalam proyek ikut dikembalikan isinya", async () => {
	const dir = project(true);
	const inner = join(dir, "pustaka");
	mkdirSync(inner);
	writeFileSync(join(inner, "kode.ts"), "asli");
	for (const a of [["init", "-q"], ["add", "-A"], ["-c", "user.name=u", "-c", "user.email=u@localhost", "commit", "-qm", "x"]]) execFileSync("git", a, { cwd: inner, stdio: "pipe" });
	const cp = new Checkpoints(temp("cp"), dir);
	const was = photo(dir);
	const before = await cp.take();
	writeFileSync(join(inner, "kode.ts"), "diubah");
	writeFileSync(join(inner, "baru.ts"), "x");
	await cp.apply(await cp.plan([{ label: "", before, after: await cp.take() }]));
	assert.deepEqual(photo(dir), was);
});

test("berkas yang disentuh tool selalu bisa kembali: di luar proyek, di node_modules, dan di folder terlalu besar", async () => {
	const dir = project(true);
	const outside = join(temp("luar"), "setelan.json");
	writeFileSync(outside, "{}", { mode: 0o600 });
	for (const full of [true, false]) {
		const cp = new Checkpoints(temp("cp"), dir, full);
		const before = await cp.take();
		for (const f of [outside, "node_modules/x/index.js", "src/b.ts", "baru.txt"]) await cp.keep(before, f);
		writeFileSync(outside, "{1}");
		for (const f of ["node_modules/x/index.js", "src/b.ts", "baru.txt"]) writeFileSync(join(dir, f), "diubah");
		const plan = await cp.plan([{ label: "", before, after: await cp.take() }]);
		assert.equal(plan.items.length, 4, `full=${full}`);
		await cp.apply(plan);
		assert.equal(readFileSync(outside, "utf8"), "{}");
		assert.equal(statSync(outside).mode & 0o777, 0o600);
		assert.equal(readFileSync(join(dir, "node_modules/x/index.js"), "utf8"), "paket");
		assert.equal(existsSync(join(dir, "baru.txt")), false);
	}
});

test("symlink yang dibuat agent dihapus tanpa menyentuh sasarannya", async () => {
	const dir = project(false);
	const target = join(temp("luar"), "penting.txt");
	writeFileSync(target, "penting");
	const cp = new Checkpoints(temp("cp"), dir);
	const before = await cp.take();
	rmSync(join(dir, "src/b.ts"));
	symlinkSync(target, join(dir, "src/b.ts"));
	await cp.apply(await cp.plan([{ label: "", before, after: await cp.take() }]));
	assert.equal(readFileSync(target, "utf8"), "penting");
	assert.ok(lstatSync(join(dir, "src/b.ts")).isFile());
});

test("berkas yang diubah lewat folder symlink milik pengguna dikembalikan di sasarannya, dan symlink-nya tetap", async () => {
	for (const full of [true, false]) {
		const dir = project(true);
		// Path aslinya: di macOS folder sementara sendiri berada di balik symlink.
		const outside = realpathSync(temp("bersama"));
		writeFileSync(join(outside, "x.ts"), "asli\n");
		mkdirSync(join(dir, "packages/docs"), { recursive: true });
		writeFileSync(join(dir, "packages/docs/y.ts"), "asli\n");
		symlinkSync("packages/docs", join(dir, "dokumen"));
		symlinkSync(outside, join(dir, "bersama"));
		const cp = new Checkpoints(temp("cp"), dir, full);
		const before = await cp.take();
		// Tool ubah dan tulis menyimpan berkasnya lewat path yang ditulis agent.
		await cp.keep(before, "dokumen/y.ts");
		await cp.keep(before, "bersama/x.ts");
		writeFileSync(join(dir, "dokumen/y.ts"), "diubah agent\n");
		writeFileSync(join(dir, "bersama/x.ts"), "diubah agent\n");
		const plan = await cp.plan([{ label: "", before, after: await cp.take() }]);
		assert.deepEqual(plan.items.map((i) => i.path).sort(), [join(outside, "x.ts"), "packages/docs/y.ts"].sort(), `full=${full}`);
		await cp.apply(plan);
		assert.ok(lstatSync(join(dir, "dokumen")).isSymbolicLink(), `full=${full}`);
		assert.ok(lstatSync(join(dir, "bersama")).isSymbolicLink(), `full=${full}`);
		assert.equal(readFileSync(join(dir, "packages/docs/y.ts"), "utf8"), "asli\n");
		assert.equal(readFileSync(join(outside, "x.ts"), "utf8"), "asli\n");
	}
});

test("folder bernama build milik kode sumber tetap disimpan bila tidak diabaikan", async () => {
	const dir = temp("proyek");
	mkdirSync(join(dir, "build"));
	writeFileSync(join(dir, "build/skrip.ts"), "sumber");
	mkdirSync(join(dir, "node_modules"));
	writeFileSync(join(dir, "node_modules/a.js"), "x");
	const cp = new Checkpoints(temp("cp"), dir);
	const before = await cp.take();
	assert.deepEqual(before.skipped, ["node_modules/"]);
	writeFileSync(join(dir, "build/skrip.ts"), "rusak");
	await cp.apply(await cp.plan([{ label: "", before, after: await cp.take() }]));
	assert.equal(readFileSync(join(dir, "build/skrip.ts"), "utf8"), "sumber");
});

test("pembersihan membuang titik lama dan mempertahankan yang baru", async () => {
	const dir = project(false);
	const cp = new Checkpoints(temp("cp"), dir);
	const before = await cp.take();
	writeFileSync(join(dir, "src/a.ts"), "x");
	const after = await cp.take();
	await cp.prune();
	assert.equal((await cp.plan([{ label: "", before, after }])).items.length, 1);
	await cp.prune(1000, Date.now() + 10_000);
});

test("beberapa griphub membuka proyek yang sama bersamaan: tidak ada titik simpan yang gagal karena berebut kunci git", async () => {
	for (let n = 0; n < 4; n++) {
		const dir = temp("proyek");
		writeFileSync(join(dir, "a.txt"), "isi\n");
		const root = temp("cp");
		const all = Array.from({ length: 6 }, () => new Checkpoints(root, dir));
		const points = await Promise.all(all.map((c) => c.take()));
		assert.equal(new Set(points.map((p) => JSON.stringify(p.trees))).size, 1);
		for (const c of all) c.dispose();
	}
});
