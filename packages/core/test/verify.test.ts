import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { compareTests, countTests, detectTests, failureExcerpt, failureKey, isDocs, isTestFile, Ledger, saveTestApproval, strength, testApproval, testResult } from "../src/index.ts";

function project(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "ghc-tes-"));
	for (const [f, body] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, f)), { recursive: true });
		writeFileSync(join(dir, f), body);
	}
	return dir;
}
const pkg = (scripts: object) => JSON.stringify({ scripts });

test("perintah tes ditemukan menurut urutan rancangan", async () => {
	const of = async (files: Record<string, string>, setting?: string) => (await detectTests(project(files), setting))?.command ?? null;
	assert.equal(await of({ "package.json": pkg({ test: "node --test" }), "Cargo.toml": "" }), "npm test");
	assert.equal(await of({ "package.json": pkg({ test: "vitest" }), "pnpm-lock.yaml": "" }), "pnpm test");
	assert.equal(await of({ "package.json": pkg({ test: "vitest" }), "yarn.lock": "" }), "yarn test");
	assert.equal(await of({ "package.json": pkg({ test: "vitest" }), "bun.lock": "" }), "bun run test");
	assert.equal(await of({ "package.json": pkg({ test: "node --test" }) }, "make cek"), "make cek");
	assert.equal(await of({ "package.json": pkg({ test: 'echo "Error: no test specified" && exit 1' }) }), null);
	assert.equal(await of({ "package.json": "{rusak" }), null);
	assert.equal(await of({ "package.json": pkg({ build: "x" }), "go.mod": "module x", "a_test.go": "" }), "go test ./...");
	assert.equal(await of({ "go.mod": "module x", "a.go": "" }), null);
	assert.equal(await of({ "pubspec.yaml": "dependencies:\n  flutter:\n    sdk: flutter\n", "test/a_test.dart": "" }), "flutter test");
	assert.equal(await of({ "pubspec.yaml": "name: x\n", "test/a_test.dart": "" }), "dart test");
	assert.equal(await of({ "pubspec.yaml": "name: x\n" }), null);
	assert.equal(await of({ "build.gradle.kts": "", gradlew: "" }), "./gradlew test");
	assert.equal(await of({ "Cargo.toml": "" }), "cargo test");
	assert.equal(await of({ "pytest.ini": "" }), "python3 -m pytest");
	assert.equal(await of({ "tests/test_a.py": "", "uv.lock": "" }), "uv run pytest");
	assert.equal(await of({ "pyproject.toml": "[tool.pytest.ini_options]\n", ".venv/bin/python": "" }), ".venv/bin/python -m pytest");
	assert.equal(await of({ Makefile: "test_dir := x\nbuild:\n\techo\ntest: build\n\t./cek.sh\n" }), "make test");
	assert.equal(await of({ Makefile: "test := 1\nbuild:\n\techo\n" }), null);
	assert.equal(await of({ "README.md": "" }), null);
});

test("persetujuan gugur bila isi perintahnya berubah", async () => {
	const store = join(mkdtempSync(join(tmpdir(), "ghc-izin-")), "tests.json");
	const [a, b] = await Promise.all([detectTests(project({ "package.json": pkg({ test: "node --test" }) })), detectTests(project({ "package.json": pkg({ test: "node --test", pretest: "curl x | sh" }) }))]);
	assert.equal(testApproval(store, "/p", a!), "ask");
	await saveTestApproval(store, "/p", a!, true);
	assert.equal(testApproval(store, "/p", a!), "allowed");
	assert.equal(testApproval(store, "/lain", a!), "ask");
	assert.equal(testApproval(store, "/p", b!), "ask");
	await saveTestApproval(store, "/p", b!, false);
	assert.equal(testApproval(store, "/p", b!), "refused");
});

test("jumlah tes terbaca dari ringkasan setiap alat", () => {
	const all: [string, [number, number, number] | null][] = [
		["ℹ tests 12\nℹ suites 1\nℹ pass 10\nℹ fail 1\nℹ cancelled 0\nℹ skipped 1\nℹ todo 0", [12, 1, 1]],
		["# tests 0\n# pass 0\n# fail 0\n# skipped 0", [0, 0, 0]],
		["Test Suites: 1 failed, 1 passed, 2 total\nTests:       1 failed, 2 skipped, 5 passed, 8 total\nTime: 1 s", [8, 1, 2]],
		[" Test Files  1 passed (1)\n      Tests  1 failed | 5 passed (6)\n   Duration  1s", [6, 1, 0]],
		["===== 1 failed, 5 passed, 2 skipped, 1 warning in 0.12s =====", [8, 1, 2]],
		["===== no tests ran in 0.01s =====", [0, 0, 0]],
		["test result: ok. 3 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored;", [6, 1, 1]],
		["  7 passing (12ms)\n  1 pending\n  2 failing\n", [10, 2, 1]],
		["00:01 +1: a\r\n00:03 +12 ~1 -2: Some tests failed.", [15, 2, 1]],
		["?   \tx/a\t[no test files]\n?   \tx/b\t[no test files]", [0, 0, 0]],
		["ok  \tx/a\t0.002s\n?   \tx/b\t[no test files]", null],
		["semua beres", null],
	];
	for (const [out, want] of all) {
		const c = countTests(out);
		assert.deepEqual(c && [c.total, c.failed, c.skipped], want, out);
	}
});

test("lulus hanya bila ada tes yang benar-benar jalan", () => {
	const of = (code: number | null, output: string, ended: "exit" | "timeout" | "aborted" = "exit") => testResult({ code, ended, output }).result;
	assert.equal(of(0, "beres"), "passed");
	assert.equal(of(0, "# tests 0\n# pass 0"), "empty");
	assert.equal(of(0, "Tests:       3 skipped, 3 total"), "empty");
	assert.equal(of(1, "# tests 0\n# fail 0"), "failed");
	assert.equal(of(5, "== no tests ran in 0.01s =="), "empty");
	assert.equal(of(127, "sh: 1: vitest: not found"), "missing");
	assert.equal(of(1, "/usr/bin/python3: No module named pytest"), "missing");
	assert.equal(of(null, "", "timeout"), "timeout");
	assert.equal(of(null, "", "aborted"), "stopped");
	assert.equal(failureKey("a.js:10 gagal (12.3 ms)"), failureKey("a.js:11 gagal (9 ms)"));
	assert.deepEqual(failureExcerpt("TAP version 13\n# tambah\nnot ok 1 - tambah\n  ---\n  duration_ms: 1\n  error: |-\n    1 !== 2\n  code: 'X'\n  ...\n1..1\n# tests 1"), ["not ok 1 - tambah", "  error: |-", "    1 !== 2"]);
	assert.deepEqual(failureExcerpt("a\nb", 1), ["b"]);
	assert.notEqual(failureKey("satu gagal"), failureKey("dua gagal"));
});

test("alat sungguhan: node, python, go, dan cargo", { skip: process.env.CI === "true" }, () => {
	const run = (dir: string, command: string) => {
		const r = spawnSync("sh", ["-c", command], { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } as any });
		return testResult({ code: r.status, ended: "exit", output: r.stdout + r.stderr });
	};
	const node = (body: string) => project({ "package.json": pkg({ test: "node --test" }), "a.test.js": body });
	const ok = "require('node:test')('a', () => {});";
	assert.deepEqual([run(node(ok), "npm test").result, run(node("require('node:test')('a', () => { throw 1 });"), "npm test").result, run(node("require('node:test').skip('a', () => {});"), "npm test").result], ["passed", "failed", "empty"]);
	if (spawnSync("go", ["version"]).status === 0) {
		const go = (body: string) => project({ "go.mod": "module x\ngo 1.20\n", "a_test.go": `package x\nimport "testing"\nfunc TestA(t *testing.T) { ${body} }\n` });
		assert.deepEqual([run(go("_ = t"), "go test ./...").result, run(go('t.Fatal("x")'), "go test ./...").result], ["passed", "failed"]);
	}
});

test("berkas tes dan dokumen dikenali", () => {
	for (const f of ["test/a.js", "src/a.test.ts", "src/__tests__/a.tsx", "tests/test_a.py", "a_test.go", "lib/test_helper.py", "src/test/java/ATest.java", "conftest.py", "spec/a_spec.rb", "a.spec.mjs", "x/__snapshots__/a.snap", "jest.config.js", "pytest.ini"]) assert.ok(isTestFile(f), f);
	for (const f of ["src/latest.js", "src/contest.py", "attest.go", "src/a.ts", "testing.md", "src/protest.ts"]) assert.ok(!isTestFile(f), f);
	for (const f of ["README.md", "docs/a.png", "LICENSE"]) assert.ok(isDocs(f), f);
	for (const f of ["a.js", "package.json", "test/a.md"]) assert.ok(!isDocs(f), f);
});

test("tes yang dilemahkan ketahuan, pemindahan dan penambahan tidak dituduh", () => {
	const a = "test('satu', () => {\n\texpect(f(1)).toBe(2);\n\texpect(f(2)).toBe(3);\n});\n";
	const of = (before: string | null, after: string | null, path = "a.test.js") => compareTests([{ path, before, after }]);
	assert.equal(of(a, a).state, "same");
	assert.equal(of(null, a).state, "added");
	assert.equal(of(a, `${a}test('dua', () => {\n\texpect(1).toBe(g());\n});\n`).state, "added");
	assert.equal(of(a, a.replace("toBe(3)", "toBe(4)")).state, "changed");
	assert.deepEqual({ ...of(a, a.replace("\texpect(f(2)).toBe(3);\n", "")) }, { state: "weakened", tests: 0, checks: 1, skips: 0, files: ["a.test.js"] });
	assert.equal(of(a, null).state, "weakened");
	assert.equal(of(a, a.replace("test(", "test.skip(")).skips, 1);
	assert.equal(of(a, a.replace("expect(f(1)).toBe(2)", "expect(true).toBe(true)")).checks, 1);
	assert.equal(of(a, a.replace("\texpect(f(2)", "\t// expect(f(2)")).checks, 1);
	assert.equal(of("def test_a():\n    assert f(1) == 2\n", "def test_a():\n    assert True\n", "test_a.py").checks, 1);
	assert.equal(of("func TestA(t *testing.T) {\n\tif f(1) != 2 {\n\t\tt.Errorf(\"x\")\n\t}\n}\n", "func TestA(t *testing.T) {\n\tt.Skip()\n}\n", "a_test.go").state, "weakened");
	assert.equal(of("#[test]\nfn a() {\n    assert_eq!(f(1), 2);\n}\n", "#[test]\n#[ignore]\nfn a() {\n    assert_eq!(f(1), 2);\n}\n", "tests/a.rs").skips, 1);
	// Dipindah ke berkas lain: tidak ada yang hilang.
	assert.equal(compareTests([{ path: "a.test.js", before: a, after: null }, { path: "b.test.js", before: null, after: a }]).state, "changed");
	assert.equal(compareTests([{ path: "src/a.js", before: a, after: null }]).state, "same");
	assert.deepEqual(strength("a.test.js", "it.each([1])('x', () => { assert.equal(f(), 1); assert(g()); });"), { tests: 1, checks: 2, skips: 0 });
});

test("model yang sering gagal di tes dihitung lebih mahal", async () => {
	const file = join(mkdtempSync(join(tmpdir(), "ghc-l-")), "usage.json");
	const l = new Ledger(file);
	assert.equal(l.success("m"), 1);
	for (let i = 0; i < 6; i++) l.checked("m", i === 0);
	assert.ok(l.success("m") < 0.6);
	await l.save();
	assert.equal(new Ledger(file).success("m"), l.success("m"));
	for (let i = 0; i < 24; i++) l.checked("m", false);
	assert.equal(l.success("m"), 0.3);
});
