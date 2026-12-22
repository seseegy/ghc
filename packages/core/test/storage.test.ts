import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { atomicWrite, backupOf, isObject, LockTimeout, NewerStore, readStore, type StoreProblem, type StoreSpec, updateStore, withLock } from "../src/storage.ts";

let dir: string;
before(() => void (dir = mkdtempSync(join(tmpdir(), "ghc-store-"))));
after(() => rmSync(dir, { recursive: true, force: true }));

type Counter = { n: number };
const spec = (name: string, problems: StoreProblem[] = []): StoreSpec<Counter> => ({
	file: join(dir, name),
	version: 1,
	empty: () => ({ n: 0 }),
	valid: (v) => isObject(v) && typeof v.n === "number",
	onProblem: (p) => problems.push(p),
});

const child = (code: string) => spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] });
const storage = JSON.stringify(new URL("../src/storage.ts", import.meta.url).href);
const exited = (p: ReturnType<typeof child>) => new Promise<number | null>((done) => p.on("exit", (code) => done(code)));

test("delapan proses menambah penghitung yang sama tanpa saling menimpa", async () => {
	const file = join(dir, "race.json");
	const code = `import { updateStore } from ${storage};
		const spec = { file: ${JSON.stringify(file)}, version: 1, empty: () => ({ n: 0 }), valid: (v) => typeof v?.n === "number" };
		for (let i = 0; i < 25; i++) await updateStore(spec, (c) => ({ n: c.n + 1 }), { timeoutMs: 60000 });`;
	const codes = await Promise.all(Array.from({ length: 8 }, () => exited(child(code))));
	assert.deepEqual(codes, Array(8).fill(0));
	assert.equal(readStore({ ...spec("race.json") }).n, 200);
	assert.deepEqual(readdirSync(dir).filter((f) => /race.*(tmp|lock)/.test(f)), [], "tidak ada sisa berkas sementara atau kunci");
});

test("kunci milik proses yang dimatikan paksa diambil alih", async () => {
	const file = join(dir, "killed.json");
	const holder = child(`import { withLock } from ${storage};
		await withLock(${JSON.stringify(file)}, async () => { console.log("held"); await new Promise((r) => setTimeout(r, 60000)); });`);
	await new Promise((done) => holder.stdout!.once("data", done));
	assert.ok(existsSync(`${file}.lock`));
	await assert.rejects(withLock(file, () => 1, { timeoutMs: 150 }), LockTimeout, "selagi hidup, kuncinya dihormati");
	holder.kill("SIGKILL");
	await exited(holder);
	assert.equal(await withLock(file, () => "dapat", { timeoutMs: 3000 }), "dapat");
});

test("berkas rusak dikarantina dan salinan cadangan dipakai", async () => {
	const problems: StoreProblem[] = [];
	const s = spec("broken.json", problems);
	await updateStore(s, () => ({ n: 1 }));
	await updateStore(s, () => ({ n: 2 }));
	const half = readFileSync(s.file, "utf8").slice(0, 12);
	writeFileSync(s.file, half);
	assert.equal(readStore(s).n, 1, "membaca memakai cadangan");
	assert.equal(readFileSync(s.file, "utf8"), half, "membaca tidak mengubah berkas");
	assert.equal((await updateStore(s, (c) => ({ n: c.n + 10 }))).n, 11);
	assert.equal(problems.at(-1)?.kind, "recovered");
	assert.equal(readFileSync(problems.at(-1)!.moved!, "utf8"), half, "yang rusak disimpan, tidak dihapus");
	assert.ok(existsSync(backupOf(s.file)));
});

test("rusak tanpa cadangan dilaporkan, bukan dianggap kosong diam-diam", () => {
	const problems: StoreProblem[] = [];
	const s = spec("alone.json", problems);
	writeFileSync(s.file, "{");
	assert.equal(readStore(s).n, 0);
	assert.equal(problems[0]?.kind, "quarantined");
});

test("berkas dari versi yang lebih baru tidak ditimpa", async () => {
	const s = spec("newer.json");
	const text = JSON.stringify({ version: 9, data: { apa: "saja" } });
	writeFileSync(s.file, text);
	await assert.rejects(updateStore(s, (c) => c), NewerStore);
	assert.equal(readFileSync(s.file, "utf8"), text);
});

test("izin 0600, dan symlink dotfiles tetap symlink", () => {
	const real = join(dir, "real.json");
	const link = join(dir, "link.json");
	writeFileSync(real, "lama");
	symlinkSync(real, link);
	atomicWrite(link, "baru");
	assert.ok(lstatSync(link).isSymbolicLink());
	assert.equal(readFileSync(real, "utf8"), "baru");
	assert.equal(statSync(real).mode & 0o777, 0o600);
});
