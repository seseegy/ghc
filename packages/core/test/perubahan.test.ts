/** Rahasia, potongan terdekat, meninjau, membatalkan undo, dan commit. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { Checkpoints, cleanMessage, commitDiff, commitFiles, findSecrets, maskSecrets, nearest, recentSubjects, repoState } from "../src/index.ts";

const temp = (name: string) => mkdtempSync(join(tmpdir(), `ghc-${name}-`));
const env = { ...process.env, HOME: temp("home"), GIT_AUTHOR_NAME: "Uji", GIT_AUTHOR_EMAIL: "uji@example.com", GIT_COMMITTER_NAME: "Uji", GIT_COMMITTER_EMAIL: "uji@example.com" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const put = (dir: string, f: string, body: string | Buffer, mode?: number) => {
	mkdirSync(dirname(join(dir, f)), { recursive: true });
	writeFileSync(join(dir, f), body);
	if (mode) chmodSync(join(dir, f), mode);
};
/** Dirakit saat jalan, supaya pemindai rahasia repo ini tidak menganggapnya bocor. */
const fake = { github: `ghp_${"a1B2".repeat(9)}`, aws: `AKIA${"Q7".repeat(8)}`, key: `sk-proj-${"x9Yz".repeat(8)}`, pem: `-----BEGIN RSA ${"PRIVATE"} KEY-----\n${"MIIE".repeat(12)}\n-----END RSA ${"PRIVATE"} KEY-----` };

test("rahasia dikenali, contoh dan kode biasa tidak", () => {
	for (const [name, s] of Object.entries(fake)) {
		const hits = findSecrets(`awal ${s} akhir`);
		assert.equal(hits.length, 1, name);
		assert.ok(hits[0]!.strong, name);
		assert.equal(maskSecrets(`awal ${s} akhir`, () => "x").text, "awal [x] akhir", name);
	}
	assert.equal(findSecrets('DB_PASSWORD="k3kuatan-Rahasia9"')[0]?.kind, "named");
	assert.equal(findSecrets("postgres://toko:s4ndi-panjang@db.example.com/toko")[0]?.kind, "url_password");
	const fine = ["const token = process.env.TOKEN_1234567890;", "password: your-password-1234", "apiKey: getKey12345678901()", "sk-learn dipakai di sini", "tokens: 1234", "https://example.com:8080/a@b", 'api_key = "${API_KEY_1234567}"', "import { secretStorage1234567 } from './x'"];
	for (const s of fine) assert.deepEqual(findSecrets(s), [], s);
});

test("potongan terdekat: beda spasi, beda kata, sisipan, dan yang memang tidak ada", () => {
	const file = Array.from({ length: 200 }, (_, i) => (i === 120 ? "\tif (user.age >= 17 && user.active) {" : i === 121 ? "\t\treturn allow(user);" : `const baris${i} = ${i};`)).join("\n");
	const n = nearest(file, "  if (user.age > 17 && user.active) {\n    return allow(user)")!;
	assert.ok(n.from <= 121 && n.to >= 122 && n.text.includes("user.age >= 17"));
	assert.equal(nearest(file, "SELECT nama FROM pelanggan WHERE kota = 'Bandung'"), null);
	assert.equal(nearest(file, "   \n"), null);
	const big = "x".repeat(200).concat("\n").repeat(20_000);
	const began = performance.now();
	nearest(big, "y".repeat(300));
	assert.ok(performance.now() - began < 3_000);
});

test("tinjauan: perubahan bersih, jumlah baris, biner, dan tanda yang gugur", async () => {
	const dir = temp("proyek");
	put(dir, "a.txt", "satu\ndua\ntiga\n");
	put(dir, "hapus.txt", "isi\n");
	put(dir, "bolak.txt", "tetap\n");
	put(dir, "gambar.bin", Buffer.from([0, 1, 2]));
	put(dir, "skrip.sh", "#!/bin/sh\n", 0o644);
	const cp = new Checkpoints(temp("titik"), dir);
	const before = await cp.take();
	put(dir, "a.txt", "satu\nDUA\ntiga\nempat\n");
	put(dir, "baru.txt", "x\ny\n");
	put(dir, "bolak.txt", "berubah\n");
	put(dir, "gambar.bin", Buffer.from([0, 9]));
	chmodSync(join(dir, "skrip.sh"), 0o755);
	rmSync(join(dir, "hapus.txt"));
	const one = { label: "1", before, after: await cp.take() };
	const second = await cp.take();
	put(dir, "bolak.txt", "tetap\n");
	const turns = [one, { label: "2", before: second, after: await cp.take() }];
	const items = await cp.review(turns);
	assert.deepEqual(items.map((i) => [i.path, i.action, i.plus, i.minus, i.binary]), [["a.txt", "changed", 2, 1, false], ["baru.txt", "created", 2, 0, false], ["gambar.bin", "changed", 0, 0, true], ["hapus.txt", "deleted", 0, 1, false], ["skrip.sh", "changed", 0, 0, false]]);
	assert.deepEqual(await cp.patch(items[0]!), ["@@ -1,3 +1,4 @@", " satu", "-dua", "+DUA", " tiga", "+empat"]);
	put(dir, "a.txt", "satu\nDUA!\ntiga\nempat\n");
	const later = await cp.review(turns);
	assert.notEqual(later[0]!.id, items[0]!.id);
	assert.equal(later[0]!.touchedSince, true);
	assert.equal(later[1]!.id, items[1]!.id);
});

test("undo lalu redo mengembalikan byte demi byte, juga izin berkas", async () => {
	const dir = temp("proyek");
	put(dir, "a.bin", Buffer.from([13, 10, 0, 255]));
	const cp = new Checkpoints(temp("titik"), dir);
	const before = await cp.take();
	put(dir, "a.bin", Buffer.from([1, 2, 3, 13, 10]));
	put(dir, "rahasia/kunci", "x", 0o600);
	const turn = { label: "1", before, after: await cp.take() };
	const plan = await cp.plan([turn]);
	const saved = await cp.apply(plan);
	assert.ok(!existsSync(join(dir, "rahasia")));
	const after = await cp.take();
	const back = await cp.plan([{ label: "redo", before: saved, after }]);
	await cp.apply(back);
	assert.deepEqual([...readFileSync(join(dir, "a.bin"))], [1, 2, 3, 13, 10]);
	assert.equal(statSync(join(dir, "rahasia/kunci")).mode & 0o777, 0o600);
});

test("commit: tepat berkas yang dipilih, stage milik pengguna tidak tersentuh", async () => {
	const dir = temp("repo");
	git(dir, "init", "-qb", "main");
	// Repo tanpa commit pun bisa.
	put(dir, "a.js", "1\n");
	let repo = (await repoState(dir))!;
	assert.deepEqual([repo.branch, repo.hasCommits, repo.changes.length], ["main", false, 1]);
	assert.match(await commitDiff(repo, ["a.js"]), /\+1/);
	assert.ok((await commitFiles(repo, ["a.js"], "Awal", { env })).ok);
	put(dir, "a.js", "1\n2\n");
	put(dir, "b c.js", "baru\n");
	put(dir, ":aneh*.js", "nama aneh\n");
	put(dir, "milikku.js", "di-stage\n");
	git(dir, "add", "milikku.js");
	repo = (await repoState(dir))!;
	assert.deepEqual(repo.changes.map((c) => [c.path, c.kind, c.staged]), [[":aneh*.js", "new", false], ["a.js", "changed", false], ["b c.js", "new", false], ["milikku.js", "new", true]]);
	const r = await commitFiles(repo, ["a.js", ":aneh*.js"], "Dua berkas\n\nKarena perlu.", { env });
	assert.ok(r.ok, r.output);
	assert.deepEqual(git(dir, "-c", "core.quotepath=false", "show", "--name-only", "--format=%B", "HEAD").trim().split("\n").filter(Boolean), ["Dua berkas", "Karena perlu.", ":aneh*.js", "a.js"]);
	assert.equal(git(dir, "status", "--short").trim(), 'A  milikku.js\n?? "b c.js"');
	assert.deepEqual(await recentSubjects(repo), ["Dua berkas", "Awal"]);

	// Sebagian isi yang di-stage tetap dihormati.
	put(dir, "a.js", "1\n2\n3\n");
	git(dir, "add", "a.js");
	put(dir, "a.js", "1\n2\n3\nbelum\n");
	repo = (await repoState(dir))!;
	assert.ok(repo.changes.find((c) => c.path === "a.js")!.partial);
	assert.ok((await commitFiles(repo, ["a.js", "milikku.js"], "Yang di-stage", { env })).ok);
	assert.equal(git(dir, "show", "HEAD:a.js"), "1\n2\n3\n");
	assert.equal(readFileSync(join(dir, "a.js"), "utf8"), "1\n2\n3\nbelum\n");
});

test("commit: hook yang menolak, identitas kosong, dan bukan repo", async () => {
	const dir = temp("repo");
	git(dir, "init", "-qb", "main");
	put(dir, "a.js", "1\n");
	put(dir, ".git/hooks/pre-commit", "#!/bin/sh\necho 'lint gagal'\nexit 1\n", 0o755);
	const repo = (await repoState(dir))!;
	const r = await commitFiles(repo, ["a.js"], "x", { env });
	assert.equal(r.ok, false);
	assert.match(r.output, /lint gagal/);
	// Kegagalan tidak meninggalkan berkas yang ter-stage.
	assert.equal(git(dir, "status", "--short").trim(), "?? a.js");
	rmSync(join(dir, ".git/hooks/pre-commit"));
	const nobody = await commitFiles(repo, ["a.js"], "x", { env: { PATH: process.env.PATH, HOME: temp("home"), GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.useConfigOnly", GIT_CONFIG_VALUE_0: "true" } });
	assert.match(nobody.output, /user\.email|tell me who you are/i);
	assert.equal(await repoState(temp("bukan")), null);
	// Hook yang menunggu masukan tidak menggantung.
	put(dir, ".git/hooks/pre-commit", "#!/bin/sh\nsleep 30\n", 0o755);
	const began = Date.now();
	const slow = await commitFiles(repo, ["a.js"], "x", { env, timeoutMs: 500 });
	assert.deepEqual([slow.ok, slow.ended], [false, "timeout"]);
	assert.ok(Date.now() - began < 5_000);
});

test("pesan commit dirapikan", () => {
	assert.equal(cleanMessage('```\nTambah validasi\n\nIsi.\n```'), "Tambah validasi\n\nIsi.");
	assert.equal(cleanMessage('"Tambah validasi"'), "Tambah validasi");
	assert.equal(cleanMessage("Commit message: Tambah validasi\n"), "Tambah validasi");
});
