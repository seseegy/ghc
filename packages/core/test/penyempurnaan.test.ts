/** Kasus tepi yang ditemukan saat meninjau Tahap 2. Setiap tes gagal pada versi sebelum 0.2.0-uji.4. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { Checkpoints, classify, classifyError, countTests, detectTests, isContinuation, isLight, nextState, RunGuard, type RouterState } from "../src/index.ts";

const folder = (files: Record<string, string>) => {
	const d = mkdtempSync(join(tmpdir(), "ghc-sempurna-"));
	for (const [k, v] of Object.entries(files)) {
		mkdirSync(dirname(join(d, k)), { recursive: true });
		writeFileSync(join(d, k), v);
	}
	return d;
};

test("undo tetap bisa saat di dalam proyek ada repo git tanpa commit", async () => {
	const project = folder({ "a.txt": "satu", "sub/x.js": "x1", "sub/dalam/y.js": "y1", "lain b/z": "z1" });
	for (const d of ["sub", "lain b"]) execFileSync("git", ["init", "-q"], { cwd: join(project, d) });
	const cp = new Checkpoints(folder({}), project);
	const before = await cp.take();
	writeFileSync(join(project, "a.txt"), "dua");
	writeFileSync(join(project, "sub/x.js"), "x2");
	writeFileSync(join(project, "sub/baru.js"), "baru");
	rmSync(join(project, "lain b/z"));
	const after = await cp.take();
	const plan = await cp.plan([{ label: "", before, after }]);
	assert.deepEqual(plan.items.map((i) => [i.path, i.action]), [["a.txt", "restore"], ["lain b/z", "recreate"], ["sub/baru.js", "delete"], ["sub/x.js", "restore"]]);
	await cp.apply(plan);
	assert.equal(readFileSync(join(project, "sub/x.js"), "utf8"), "x1");
	assert.equal(readFileSync(join(project, "lain b/z"), "utf8"), "z1");
	assert.ok(!existsSync(join(project, "sub/baru.js")) && existsSync(join(project, "sub/.git/HEAD")));
	// Setelah repo itu punya commit, titik simpan yang lama tetap bisa dibandingkan.
	execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: join(project, "sub") });
	writeFileSync(join(project, "sub/x.js"), "x3");
	assert.deepEqual((await cp.plan([{ label: "", before, after: await cp.take() }])).items.map((i) => i.path), ["sub/x.js"]);
});

test("pemadatan titik simpan paling sering sekali sehari, bukan di setiap pembukaan", async () => {
	const project = folder({ "a.txt": "satu" });
	const root = folder({});
	const packs = () => readdirSync(join(root, readdirSync(root)[0]!, "objects/pack")).filter((f) => f.endsWith(".pack")).length;
	const cp = new Checkpoints(root, project);
	const point = await cp.take();
	await cp.prune();
	assert.equal(packs(), 0, "baru dibuat: belum ada yang perlu dipadatkan");
	const stamp = join(root, readdirSync(root)[0]!, "gc");
	const old = new Date(Date.now() - 25 * 3_600_000);
	utimesSync(stamp, old, old);
	await new Checkpoints(root, project).prune();
	assert.equal(packs(), 1);
	writeFileSync(join(project, "a.txt"), "dua");
	await cp.take();
	await cp.prune();
	assert.equal(packs(), 1, "sudah hari ini");
	assert.deepEqual((await cp.plan([{ label: "", before: point, after: null }])).items.map((i) => i.path), ["a.txt"]);
});

const level = (text: string, contextTokens = 5_000) => {
	const s = { text, images: 0, contextTokens };
	return isLight(s) ? 0 : classify(s).level;
};

test("sapaan di depan tidak menjadikan pekerjaan berat sebagai pertanyaan ringan", () => {
	for (const heavy of ["oke, refactor modul auth supaya aman dari race condition", "apa bisa kamu cari penyebab deadlock di queue.ts", "is there a race condition in queue.ts? fix it"]) assert.equal(level(heavy), 2, heavy);
	for (const work of ["ok, perbaiki login", "apakah tes sudah lulus? kalau belum betulkan", "siap, tambahkan tombolnya", "ok add a button"]) assert.equal(level(work), 1, work);
	for (const light of ["halo", "apa itu closure?", "berapa baris berkas ini", "what does this do", "terima kasih"]) assert.equal(level(light), 0, light);
});

test("menyuruh lanjut memakai kelas pekerjaan sebelumnya, dan mengulanginya bukan tanda gagal", () => {
	for (const x of ["lanjut", "ok lanjut", "gas", "gasss", "ya, kerjakan semuanya", "iya", "Lanjutkan!", "go ahead", "oke gas lanjut dong"]) assert.ok(isContinuation(x), x);
	for (const x of ["lanjut ke halaman pembayaran", "ok tapi jangan ubah tesnya", "ya ampun salah", "", "ulangi"]) assert.ok(!isContinuation(x), x);
	const s: RouterState = { floor: 0, calm: 0, last: { model: "m", band: 1, text: "lanjut", level: 2 } };
	assert.equal(nextState(s, "lanjut").floor, 0);
	assert.equal(nextState({ ...s, last: { ...s.last!, text: "cari bugnya" } }, "cari bugnya").floor, 2);
	assert.equal(nextState({ ...s, last: { ...s.last!, failed: true } }, "lanjut").floor, 2);
});

test("rem mengenali hasil yang sama walaupun lama dan jamnya berbeda", () => {
	const g = new RunGuard();
	const run = (out: string) => g.after("bash", { command: "npm test" }, [{ type: "text", text: out }], false);
	for (let i = 1; i <= 4; i++) assert.equal(run(`1 failing (${10 + i}ms)\nduration_ms ${i}.${i}5\nselesai 12:00:0${i}`), i);
	assert.equal(g.before("bash", { command: "npm test" }), "loop");
	assert.equal(run("2 failing (11ms)\nduration_ms 1.15\nselesai 12:00:01"), 1, "jumlah yang gagal berubah: ada kemajuan");
});

test("perintah tes untuk Maven, .NET, PHP, Ruby, Elixir, Deno, Swift, dan nama skrip npm lain", async () => {
	const cases: [Record<string, string>, string | null][] = [
		[{ "pom.xml": "", "src/test/java/ATest.java": "" }, "mvn test"],
		[{ "pom.xml": "", mvnw: "", "app/src/test/java/ATest.java": "" }, "./mvnw test"],
		[{ "pom.xml": "" }, null],
		[{ "Toko.sln": "", "tests/Toko.Tests/Toko.Tests.csproj": "" }, "dotnet test"],
		[{ "Toko.sln": "", "Toko/Toko.csproj": "" }, null],
		[{ "composer.json": '{"scripts":{"test":["@lint","phpunit"]}}' }, "composer test"],
		[{ "composer.json": "{}", "phpunit.xml.dist": "" }, "vendor/bin/phpunit"],
		[{ Gemfile: "", "spec/a_spec.rb": "" }, "bundle exec rspec"],
		[{ Gemfile: "", "bin/rails": "", "test/models/a_test.rb": "" }, "bin/rails test"],
		[{ "mix.exs": "", "test/a_test.exs": "" }, "mix test"],
		[{ "deno.json": '{"tasks":{"test":"deno test -A"}}' }, "deno task test"],
		[{ "deno.json": "{}", "a_test.ts": "" }, "deno test"],
		[{ "Package.swift": "", "Tests/ATests/a.swift": "" }, "swift test"],
		[{ "package.json": '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1","test:unit":"vitest run"}}' }, "npm run test:unit"],
		[{ "package.json": '{"scripts":{"test":"a","test:unit":"b"}}' }, "npm test"],
	];
	for (const [files, want] of cases) assert.equal((await detectTests(folder(files)))?.command ?? null, want, JSON.stringify(files));
	const php = (await detectTests(folder({ "composer.json": '{"scripts":{"test":["@lint","phpunit"]}}' })))!;
	assert.equal(php.runs, "@lint\nphpunit", "isinya ditunjukkan sebelum disetujui");
});

test("jumlah tes dibaca dari ringkasan alat lain", () => {
	const cases: [string, [number, number, number] | null][] = [
		["bun test v1.3\n 5 pass\n 1 skip\n 1 fail\nRan 7 tests across 2 files. [12.00ms]", [7, 1, 1]],
		["ok | 5 passed | 0 failed (10ms)", [5, 0, 0]],
		["FAILED | 4 passed (2 steps) | 1 failed | 2 ignored (10ms)", [7, 1, 2]],
		["OK (5 tests, 9 assertions)", [5, 0, 0]],
		["FAILURES!\nTests: 5, Assertions: 9, Failures: 1, Errors: 1, Skipped: 1.", [5, 2, 1]],
		["5 examples, 1 failure, 2 pending", [5, 1, 2]],
		["12 runs, 30 assertions, 1 failures, 1 errors, 3 skips", [12, 2, 3]],
		["[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 0.1 s - in A\n[INFO] Results:\n[ERROR] Tests run: 5, Failures: 1, Errors: 1, Skipped: 1\n", [5, 2, 1]],
		["Failed!  - Failed:     1, Passed:     4, Skipped:     0, Total:     5, Duration: 1 s", [5, 1, 0]],
		["Ran 5 tests in 0.001s\n\nFAILED (failures=1, errors=1, skipped=1)", [5, 2, 1]],
		["Ran 0 tests in 0.000s\n\nOK", [0, 0, 0]],
		["2 doctests, 5 tests, 1 failure, 1 skipped", [5, 1, 1]],
		["\t Executed 5 tests, with 2 tests skipped and 1 failure (0 unexpected) in 0.1 seconds", [5, 1, 2]],
		["  1 failed\n    a.spec.ts:3:1\n  4 passed (3.2s)", [5, 1, 0]],
		["semua beres, 5 tests ditulis", null],
	];
	for (const [out, want] of cases) assert.deepEqual(countTests(out), want && { total: want[0], failed: want[1], skipped: want[2] }, out);
});

test("kunci yang dibatasi dibedakan dari kunci yang salah", () => {
	const of = (status: number, message: string) => {
		const e = classifyError(status, JSON.stringify({ error: { message } }));
		return [e.kind, e.recovery, e.code];
	};
	assert.deepEqual(of(403, "Model not allowed for this key"), ["forbidden", "switch_model", undefined]);
	assert.deepEqual(of(403, "Account suspended"), ["forbidden", "stop", undefined]);
	assert.deepEqual(of(403, "Invalid key"), ["invalid_key", "stop", undefined]);
	assert.deepEqual(of(401, "Model not allowed"), ["invalid_key", "stop", undefined]);
	assert.deepEqual(of(403, "Key credit limit reached"), ["credits_exhausted", "stop", "key_limit"]);
	assert.deepEqual(of(429, "Daily key limit exceeded"), ["credits_exhausted", "stop", "key_limit"]);
	assert.deepEqual(of(402, "Insufficient credits"), ["credits_exhausted", "stop", undefined]);
	assert.deepEqual(of(429, "Too many requests, rate limit exceeded"), ["rate_limit", "wait", undefined]);
});
