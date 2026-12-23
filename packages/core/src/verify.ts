/**
 * Verifikasi: perintah tes milik proyek, arti hasilnya, dan apakah tesnya ikut dilemahkan.
 *
 * Tidak ada yang dijalankan di sini. Yang tidak bisa dipastikan tidak pernah disebut lulus: perintah yang keluar dengan 0
 * tetapi tidak menjalankan satu tes pun, atau tes yang pemeriksaannya hilang, punya keadaan sendiri.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listFiles } from "./files.ts";
import { plainText } from "./untrusted.ts";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

export interface TestCommand {
	command: string;
	/** Berkas yang menentukan perintahnya. */
	from: string;
	/** Yang sebenarnya dijalankan, untuk ditunjukkan sebelum disetujui. */
	runs: string;
	/** Persetujuan terikat pada ini: berubah bila perintah atau isinya berubah. */
	hash: string;
}

const hashOf = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);

function text(project: string, file: string): string | null {
	try {
		return readFileSync(join(project, file), "utf8");
	} catch {
		return null;
	}
}

function npm(project: string): TestCommand | null {
	const raw = text(project, "package.json");
	if (!raw) return null;
	let pkg: any;
	try {
		pkg = JSON.parse(raw);
	} catch {
		return null;
	}
	const s = isObject(pkg?.scripts) ? (pkg.scripts as Record<string, unknown>) : {};
	// Isi bawaan `npm init` selalu gagal dan tidak menguji apa pun.
	const real = (k: string) => typeof s[k] === "string" && (s[k] as string).trim() !== "" && !/no test specified/i.test(s[k] as string);
	const name = ["test", "test:unit", "test:ci"].find(real);
	if (!name) return null;
	const has = (f: string) => existsSync(join(project, f));
	const by = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
	const tool = name === "test" ? (by === "bun" ? "bun run test" : `${by} test`) : `${by} run ${name}`;
	const runs = [s[`pre${name}`], s[name], s[`post${name}`]].filter((x): x is string => typeof x === "string").join("\n");
	return { command: tool, from: "package.json", runs, hash: hashOf(tool, runs) };
}

const plain = (command: string, from: string): TestCommand => ({ command, from, runs: command, hash: hashOf(command) });

/**
 * Urutan rancangan 4.7: setelan proyek → package.json → pubspec.yaml → Gradle → Cargo → Go → pytest → Makefile. Di antara
 * pytest dan Makefile: Maven, .NET, PHP, Ruby, Elixir, Deno, dan Swift. Hanya bila berkas tesnya memang ada.
 * [setting] hanya boleh diisi dari folder yang sudah dipercaya.
 */
export async function detectTests(project: string, setting?: string): Promise<TestCommand | null> {
	if (setting?.trim()) return plain(setting.trim(), ".griphub-code/settings.json");
	const has = (f: string) => existsSync(join(project, f));
	const found = npm(project);
	if (found) return found;
	let list: string[] | null = null;
	const files = async () => (list ??= (await listFiles(project)).files);
	const pubspec = text(project, "pubspec.yaml");
	if (pubspec !== null && (await files()).some((f) => /^test\/.*_test\.dart$/.test(f))) return plain(/^\s+sdk:\s*flutter\b/m.test(pubspec) ? "flutter test" : "dart test", "pubspec.yaml");
	const gradle = ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"].find(has);
	if (gradle) return has("gradlew") ? plain("./gradlew test", "gradlew") : plain("gradle test", gradle);
	if (has("Cargo.toml")) return plain("cargo test", "Cargo.toml");
	if (has("go.mod")) return (await files()).some((f) => f.endsWith("_test.go")) ? plain("go test ./...", "go.mod") : null;
	const pytest = pytestSource(project) ?? (await files()).find((f) => /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(f));
	if (pytest) {
		const venv = [".venv/bin/python", "venv/bin/python"].find(has);
		return plain(venv ? `${venv} -m pytest` : has("uv.lock") ? "uv run pytest" : has("poetry.lock") ? "poetry run pytest" : "python3 -m pytest", pytest);
	}
	const more = await others(project, has, files);
	if (more) return more;
	const make = ["GNUmakefile", "makefile", "Makefile"].find(has);
	const recipe = make && /^test\s*:(?!=).*(?:\n[\t ].*)*/m.exec(text(project, make) ?? "")?.[0];
	return make && recipe ? { command: "make test", from: make, runs: recipe, hash: hashOf("make test", recipe) } : null;
}

async function others(project: string, has: (f: string) => boolean, files: () => Promise<string[]>): Promise<TestCommand | null> {
	const any = async (re: RegExp) => (await files()).some((f) => re.test(f));
	if (has("pom.xml") && (await any(/(?:^|\/)src\/test\//))) return plain(has("mvnw") ? "./mvnw test" : "mvn test", "pom.xml");
	const net = (await files()).find((f) => /^[^/]+\.(?:slnx?|[cf]sproj)$/.test(f));
	if (net && (await any(/tests?\.[cf]sproj$/i))) return plain("dotnet test", net);
	if (has("composer.json")) {
		let script: unknown;
		try {
			script = JSON.parse(text(project, "composer.json") ?? "")?.scripts?.test;
		} catch {}
		const runs = (Array.isArray(script) ? script : [script]).filter((x): x is string => typeof x === "string" && x.trim() !== "").join("\n");
		if (runs) return { command: "composer test", from: "composer.json", runs, hash: hashOf("composer test", runs) };
		const config = ["phpunit.xml", "phpunit.xml.dist"].find(has);
		if (config) return plain(has("vendor/bin/pest") ? "vendor/bin/pest" : "vendor/bin/phpunit", config);
	}
	if (has("Gemfile")) {
		if (await any(/^spec\/.*_spec\.rb$/)) return plain("bundle exec rspec", "Gemfile");
		if (await any(/^test\/.*_test\.rb$/)) return plain(has("bin/rails") ? "bin/rails test" : "bundle exec rake test", has("bin/rails") ? "bin/rails" : "Gemfile");
	}
	if (has("mix.exs") && (await any(/^test\/.*_test\.exs$/))) return plain("mix test", "mix.exs");
	const deno = ["deno.json", "deno.jsonc"].find(has);
	if (deno) {
		const task = /"test"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(text(project, deno) ?? "")?.[1];
		if (task) return { command: "deno task test", from: deno, runs: task, hash: hashOf("deno task test", task) };
		if (await any(/(?:^|[/_.])test\.[jt]sx?$/)) return plain("deno test", deno);
	}
	return has("Package.swift") && (await any(/^Tests\//)) ? plain("swift test", "Package.swift") : null;
}

function pytestSource(project: string): string | null {
	if (existsSync(join(project, "pytest.ini"))) return "pytest.ini";
	if (/^\[tool\.pytest\b/m.test(text(project, "pyproject.toml") ?? "")) return "pyproject.toml";
	if (/^\[tool:pytest\]/m.test(text(project, "setup.cfg") ?? "")) return "setup.cfg";
	return null;
}

// --- persetujuan per folder -----------------------------------------------------------------------------------------

type Approvals = Record<string, { hash: string; allowed: boolean }>;
const approvals = (file: string): StoreSpec<Approvals> => ({ file, version: 1, empty: () => ({}), valid: (v) => isObject(v) && Object.values(v).every((x: any) => typeof x?.hash === "string" && typeof x?.allowed === "boolean") });

/** `ask`: belum pernah ditanya, atau perintahnya sudah lain. */
export function testApproval(file: string, project: string, cmd: TestCommand): "allowed" | "refused" | "ask" {
	const a = readStore(approvals(file))[project];
	return !a || a.hash !== cmd.hash ? "ask" : a.allowed ? "allowed" : "refused";
}

export async function saveTestApproval(file: string, project: string, cmd: TestCommand, allowed: boolean): Promise<void> {
	await updateStore(approvals(file), (all) => ({ ...all, [project]: { hash: cmd.hash, allowed } }));
}

// --- arti hasil ------------------------------------------------------------------------------------------------------

/**
 * `empty`: keluar dengan 0, tetapi tidak ada tes yang jalan. `missing`: programnya tidak ada, jadi bukan salah kodenya.
 */
export type TestResult = "passed" | "failed" | "empty" | "missing" | "timeout" | "stopped";

export interface TestCounts {
	total: number;
	failed: number;
	skipped: number;
}

const sum = (out: string, re: RegExp) => [...out.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0);
const lastOf = (out: string, re: RegExp) => Number([...out.matchAll(re)].at(-1)?.[1] ?? Number.NaN);

/** Jumlah tes dari ringkasan alat yang dikenal; null bila tidak terbaca. */
export function countTests(output: string): TestCounts | null {
	const out = plainText(output);
	// node:test, TAP, dan reporter spec.
	if (/^(?:#|ℹ) tests \d+/m.test(out)) return { total: sum(out, /^(?:#|ℹ) tests (\d+)/gm), failed: sum(out, /^(?:#|ℹ) fail (\d+)/gm), skipped: sum(out, /^(?:#|ℹ) skipped (\d+)/gm) + sum(out, /^(?:#|ℹ) todo (\d+)/gm) };
	// jest dan vitest: "Tests:  1 failed, 2 skipped, 5 passed, 8 total" atau "Tests  1 failed | 5 passed (6)".
	const jest = /^\s*Tests:?\s+(.*(?:passed|failed|skipped|todo|total).*)$/m.exec(out)?.[1];
	if (jest) {
		const n = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(jest)?.[1] ?? 0);
		const parts = n("passed") + n("failed") + n("skipped") + n("todo");
		return { total: n("total") || Number(/\((\d+)\)/.exec(jest)?.[1] ?? parts), failed: n("failed"), skipped: n("skipped") + n("todo") };
	}
	// pytest: "== 1 failed, 5 passed, 2 skipped in 0.12s ==".
	const py = /^=*\s*((?:\d+ (?:failed|passed|skipped|errors?|xfailed|xpassed|deselected|warnings?),? ?)+)in [\d.]+/m.exec(out)?.[1];
	if (py) {
		const n = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(py)?.[1] ?? 0);
		return { total: n("passed") + n("failed") + n("error") + n("skipped") + n("xfailed") + n("xpassed"), failed: n("failed") + n("error"), skipped: n("skipped") };
	}
	if (/no tests ran in/.test(out)) return { total: 0, failed: 0, skipped: 0 };
	// cargo, satu ringkasan per berkas uji.
	if (/^test result: /m.test(out)) {
		const [ok, bad, skip] = [sum(out, /^test result: .*?(\d+) passed/gm), sum(out, /^test result: .*?(\d+) failed/gm), sum(out, /^test result: .*?(\d+) ignored/gm)];
		return { total: ok + bad + skip, failed: bad, skipped: skip };
	}
	// mocha.
	if (/^\s*\d+ passing/m.test(out)) {
		const [ok, bad, skip] = [sum(out, /^\s*(\d+) passing/gm), sum(out, /^\s*(\d+) failing/gm), sum(out, /^\s*(\d+) pending/gm)];
		return { total: ok + bad + skip, failed: bad, skipped: skip };
	}
	// flutter dan dart: "00:03 +12 ~1 -2: Some tests failed."
	if (/^\d\d:\d\d \+\d+.*: (?:All tests passed!|Some tests failed\.)/m.test(out)) {
		const line = [...out.matchAll(/^\d\d:\d\d (\+\d+.*): (?:All tests passed!|Some tests failed\.)/gm)].at(-1)![1]!;
		const [ok, bad, skip] = [lastOf(line, /\+(\d+)/g) || 0, lastOf(line, /-(\d+)/g) || 0, lastOf(line, /~(\d+)/g) || 0];
		return { total: ok + bad + skip, failed: bad, skipped: skip };
	}
	const more = countOthers(out);
	if (more) return more;
	// go tanpa -v hanya menyebut paket; jumlahnya tidak diketahui kecuali memang tidak ada tesnya.
	const go = out.split("\n").filter((l) => /^(?:ok|FAIL|\?)\s+\S+/.test(l));
	if (go.length && go.every((l) => l.startsWith("?") || /\[no tests to run\]/.test(l))) return { total: 0, failed: 0, skipped: 0 };
	return null;
}

/** Ringkasan alat lain, masing-masing dalam satu bentuk yang tetap. */
function countOthers(out: string): TestCounts | null {
	const last = (re: RegExp) => [...out.matchAll(re)].at(-1);
	const n = (v: string | undefined) => Number(v ?? 0) || 0;
	const of = (total: number, failed: number, skipped = 0): TestCounts => ({ total, failed, skipped });
	let m: RegExpMatchArray | undefined;
	// Maven: baris per kelas juga mirip, tetapi hanya jumlah akhirnya yang tanpa waktu.
	const maven = [...out.matchAll(/Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)\s*$/gm)];
	if (maven.length) return of(maven.reduce((a, x) => a + n(x[1]), 0), maven.reduce((a, x) => a + n(x[2]) + n(x[3]), 0), maven.reduce((a, x) => a + n(x[4]), 0));
	const net = [...out.matchAll(/^\s*(?:Passed|Failed|Skipped)!\s+-\s+Failed:\s*(\d+), Passed:\s*(\d+), Skipped:\s*(\d+), Total:\s*(\d+)/gm)];
	if (net.length) return of(net.reduce((a, x) => a + n(x[4]), 0), net.reduce((a, x) => a + n(x[1]), 0), net.reduce((a, x) => a + n(x[3]), 0));
	if ((m = last(/^OK \((\d+) tests?, \d+ assertions?\)/gm))) return of(n(m[1]), 0);
	if ((m = last(/^Tests: (\d+), Assertions: \d+(.*)$/gm))) return of(n(m[1]), n(/Failures: (\d+)/.exec(m[2]!)?.[1]) + n(/Errors: (\d+)/.exec(m[2]!)?.[1]), n(/Skipped: (\d+)/.exec(m[2]!)?.[1]) + n(/Incomplete: (\d+)/.exec(m[2]!)?.[1]));
	if ((m = last(/^(\d+) examples?, (\d+) failures?(?:, (\d+) pending)?/gm))) return of(n(m[1]), n(m[2]), n(m[3]));
	// minitest dan rake.
	if ((m = last(/^(\d+) (?:runs|tests), \d+ assertions, (\d+) failures, (\d+) errors, (\d+) skips/gm))) return of(n(m[1]), n(m[2]) + n(m[3]), n(m[4]));
	if ((m = last(/^(?:\d+ doctests?, )?(\d+) tests?, (\d+) failures?(?:, (?:\d+ excluded, )?(\d+) skipped)?/gm))) return of(n(m[1]), n(m[2]), n(m[3]));
	if ((m = last(/^(?:ok|FAILED) \| (\d+) passed(?: \([^)]*\))? \| (\d+) failed(?: \([^)]*\))?(?: \| (\d+) ignored)?/gm))) return of(n(m[1]) + n(m[2]) + n(m[3]), n(m[2]), n(m[3]));
	// bun: " 5 pass", " 1 fail", lalu "Ran 6 tests across 1 file".
	if ((m = last(/^Ran (\d+) tests? across \d+ files?/gm))) return of(n(m[1]), n(last(/^\s*(\d+) fail$/gm)?.[1]), n(last(/^\s*(\d+) skip$/gm)?.[1]) + n(last(/^\s*(\d+) todo$/gm)?.[1]));
	// unittest.
	if ((m = last(/^Ran (\d+) tests? in [\d.]+s$/gm))) return of(n(m[1]), n(last(/^FAILED \(.*?failures=(\d+)/gm)?.[1]) + n(last(/^FAILED \(.*?errors=(\d+)/gm)?.[1]), n(last(/^(?:OK|FAILED) \(.*?skipped=(\d+)/gm)?.[1]));
	if ((m = last(/^(\d+) tests completed(?:, (\d+) failed)?(?:, (\d+) skipped)?/gm))) return of(n(m[1]), n(m[2]), n(m[3]));
	if ((m = last(/Executed (\d+) tests?, with (?:(\d+) tests? skipped and )?(\d+) failures?/g))) return of(n(m[1]), n(m[3]), n(m[2]));
	// Playwright: "  4 passed (3.2s)", dengan "  1 failed" di atasnya.
	if ((m = last(/^\s{2}(\d+) passed \([\d.]+m?s\)$/gm))) {
		const [bad, skip] = [n(last(/^\s{2}(\d+) failed$/gm)?.[1]), n(last(/^\s{2}(\d+) skipped$/gm)?.[1])];
		return of(n(m[1]) + bad + skip, bad, skip);
	}
	return null;
}

export function testResult(r: { code: number | null; ended: "exit" | "timeout" | "aborted"; output: string }): { result: TestResult; counts: TestCounts | null } {
	const counts = countTests(r.output);
	const of = (result: TestResult) => ({ result, counts });
	if (r.ended === "aborted") return of("stopped");
	if (r.ended === "timeout") return of("timeout");
	if (r.code === 0) return of(counts && counts.total - counts.skipped <= 0 ? "empty" : "passed");
	if (!counts && (r.code === 127 || r.code === 126 || /(?:: (?:command )?not found$|No module named '?pytest|Cannot find module .*(?:jest|vitest|mocha)|is not recognized as an internal)/m.test(r.output))) return of("missing");
	// pytest memakai 5 untuk "tidak ada tes yang terkumpul".
	if (counts?.total === 0 && r.code === 5) return of("empty");
	return of("failed");
}

/** Sidik jari kegagalan tanpa angka, waktu, dan letak: dua putaran dengan sidik yang sama berarti tidak ada kemajuan. */
export function failureKey(output: string): string {
	const lines = plainText(output).split("\n").map((l) => l.replace(/0x[\da-f]+/gi, "").replace(/\d+(?:[.,]\d+)*/g, "#").replace(/\s+/g, " ").trim()).filter(Boolean);
	return hashOf(...[...new Set(lines)].sort());
}

const FAILURE = /^\s*(?:not ok \d|✖|✗|✕|×|●|FAIL\b|FAILED\b|--- FAIL|_{3,} .+ _{3,}$|E {3}|thread '.*' panicked|\d+\) |(?:\w*Error|error(?:\[\w+\])?):)/;
const NOISE = /^\s*(?:---|\.\.\.|\|-|duration_ms:?|type: |location: |failureType: |stack: |at .+:\d+|code: |name: |operator: |diff: |[#ℹ] |\d+\.\.\d+$|TAP version|> |npm (?:error|ERR!)|$)/;

/** Beberapa baris yang menjelaskan kegagalan pertama, untuk layar. Tanpa penanda yang dikenal: akhir keluarannya. */
export function failureExcerpt(output: string, max = 10): string[] {
	const lines = plainText(output).split("\n");
	const at = lines.findIndex((l) => FAILURE.test(l));
	const useful = lines.slice(at < 0 ? 0 : at).filter((l) => !NOISE.test(l));
	if (!useful.length) return lines.filter((l) => l.trim()).slice(-max);
	return at < 0 ? useful.slice(-max) : useful.slice(0, max);
}

// --- tes yang ikut berubah ------------------------------------------------------------------------------------------

const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?|androidTest|integration_test|testdata|__snapshots__)\/|(?:^|\/)(?:test_[^/]+|conftest)\.py$|(?:^|[\w)\]-])[._-](?:test|spec)s?\.[cm]?[jt]sx?$|_test\.(?:go|dart|py|rb|exs?|cc|cpp)$|(?:Tests?|Spec|IT)\.(?:java|kt|kts|swift|cs|scala|groovy|php)$|_spec\.rb$|\.snap$/;
const TEST_CONFIG = /(?:^|\/)(?:jest|vitest|playwright|karma|cypress)\.config\.[cm]?[jt]s$|(?:^|\/)(?:\.mocharc(?:\.\w+)?|pytest\.ini|tox\.ini|phpunit\.xml(?:\.dist)?|dart_test\.yaml)$/;

export const isTestFile = (path: string): boolean => TEST_FILE.test(path) || TEST_CONFIG.test(path);

/** Berkas yang perubahannya tidak perlu dites. */
export const isDocs = (path: string): boolean => !isTestFile(path) && /(?:\.(?:md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|webp|svg|ico|pdf)$|(?:^|\/)(?:LICENSE|NOTICE|AUTHORS|CHANGELOG|\.gitignore|\.editorconfig)$)/i.test(path);

export interface Strength {
	tests: number;
	checks: number;
	skips: number;
}

const TESTS = /(?:^|[^\w.$])(?:it|test|testWidgets|specify|scenario)(?:\.(?:each|concurrent|serial|for)\b[^(\n]*)?\s*\(|^\s*(?:async\s+)?def test\w*|^\s*func Test\w+|#\[(?:\w+::)?test\]|^\s*@(?:ParameterizedTest|Test|RepeatedTest)\b|^\s*(?:it|test|scenario) ["']/gm;
const CHECKS = /\bexpect(?:Later|Async|Error|Type)?\s*\(|\bassert(?:_\w+|[A-Z]\w*|\.\w+)*!?\s*[(]|^\s*assert\s+(?!\()|\b(?:t|b|tb)\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\s*\(|\b(?:require|assert)\.\w+\s*\(\s*t\b|\bXCT\w+\s*\(|\bshould(?:\.\w+|\s*\()|\bpytest\.raises\b|\bverify\s*\(/gm;
const SKIPS = /\b(?:it|test|describe|context|suite)\.(?:skip|todo|only|failing|fixme)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|@pytest\.mark\.(?:skip|skipif|xfail)|\bpytest\.skip\(|\bunittest\.skip|\bt\.Skip(?:f|Now)?\s*\(|#\[ignore\b|@(?:Ignore|Disabled)\b|\bskip:\s*(?:true|['"])|\|\|\s*true\b/gm;
/** Pemeriksaan yang selalu benar tidak dihitung. */
const EMPTY_CHECK = /\bexpect\(\s*(true|false|\d+|'[^'\n]*'|"[^"\n]*")\s*\)\s*\.(?:to(?:Be|Equal|StrictEqual)\(\s*\1\s*\)|toBeTruthy\(\s*\))|\bassert(?:\.(?:ok|equal|strictEqual))?\(\s*(?:true|(\d+)\s*,\s*\2)\s*(?:,[^)\n]*)?\)|\bassertTrue\(\s*(?:true|True)\s*\)|\bassert!\(\s*true\s*\)|^\s*assert\s+(?:True|1)\s*$/gm;

const code = (path: string, s: string) => (/\.py$|\.rb$|\.exs?$/.test(path) ? s.replace(/^\s*#(?!\[).*$/gm, "") : s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""));

export function strength(path: string, body: string | null): Strength {
	if (!body) return { tests: 0, checks: 0, skips: 0 };
	const s = code(path, body);
	const count = (re: RegExp) => s.match(re)?.length ?? 0;
	return { tests: count(TESTS), checks: Math.max(0, count(CHECKS) - count(EMPTY_CHECK)), skips: count(SKIPS) };
}

export interface TestChange {
	path: string;
	before: string | null;
	after: string | null;
}

export interface TestShift {
	/** `added`: hanya bertambah. `changed`: isinya lain, kekuatannya tidak berkurang. `weakened`: pemeriksaannya berkurang. */
	state: "same" | "added" | "changed" | "weakened";
	/** Tes dan pemeriksaan yang hilang, dan yang baru dilewati. */
	tests: number;
	checks: number;
	skips: number;
	files: string[];
}

/** Dinilai dari semua berkas bersama-sama: tes yang dipindah ke berkas lain tidak hilang. */
export function compareTests(changes: TestChange[]): TestShift {
	const all = changes.filter((c) => isTestFile(c.path) && c.before !== c.after);
	const files = all.map((c) => c.path);
	if (!all.length) return { state: "same", tests: 0, checks: 0, skips: 0, files };
	const total = (side: "before" | "after") => all.map((c) => strength(c.path, c[side])).reduce((a, b) => ({ tests: a.tests + b.tests, checks: a.checks + b.checks, skips: a.skips + b.skips }), { tests: 0, checks: 0, skips: 0 });
	const [was, now] = [total("before"), total("after")];
	const lost = { tests: Math.max(0, was.tests - now.tests), checks: Math.max(0, was.checks - now.checks), skips: Math.max(0, now.skips - was.skips) };
	const only = all.every((c) => c.before === null || keeps(c.before, c.after));
	return { state: lost.tests || lost.checks || lost.skips ? "weakened" : only ? "added" : "changed", ...lost, files };
}

/** Semua baris lama masih ada, berurutan. */
function keeps(before: string, after: string | null): boolean {
	const rows = (after ?? "").split("\n");
	let at = 0;
	for (const line of before.split("\n")) {
		if (!line.trim()) continue;
		while (at < rows.length && rows[at] !== line) at++;
		if (at++ >= rows.length) return false;
	}
	return true;
}
