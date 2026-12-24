import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const json = (f: string) => JSON.parse(readFileSync(join(root, f), "utf8"));

test("core tidak memakai cli, pi, atau paket luar", () => {
	const files = globSync("packages/core/src/**/*.ts", { cwd: root });
	assert.ok(files.length > 10);
	for (const f of files) {
		for (const m of readFileSync(join(root, f), "utf8").matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gm)) {
			assert.ok(m[1]!.startsWith("node:") || (m[1]!.startsWith(".") && !m[1]!.includes("/cli/")), `${f} memakai ${m[1]}`);
		}
	}
});

test("bahasa HP tidak memakai mesin, core, atau paket luar: app dan klien uji membacanya apa adanya", () => {
	const files = globSync("packages/link/src/hp/*.ts", { cwd: root });
	assert.ok(files.length > 5);
	for (const f of files) for (const m of readFileSync(join(root, f), "utf8").matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gm)) assert.ok(m[1]!.startsWith("node:") || m[1]!.startsWith("./"), `${f} memakai ${m[1]}`);
});

test("versi pi dikunci tepat, dan tidak ada skrip pemasangan", () => {
	const cli = json("packages/cli/package.json");
	const lock = json("package-lock.json").packages;
	for (const [name, version] of Object.entries<string>(cli.dependencies)) {
		assert.match(version, /^\d+\.\d+\.\d+$/, name);
		assert.equal(lock[`node_modules/${name}`].version, version);
	}
	for (const f of ["package.json", "packages/cli/package.json", "packages/core/package.json"]) {
		for (const s of Object.keys(json(f).scripts ?? {})) assert.ok(!/^(?:pre|post)?install$|^prepare$/.test(s), `${f}: ${s}`);
	}
});

test("cek-biaya.mjs dan cek-alir.mjs di repo sama dengan hasil bangun dari sumbernya", () => {
	const dir = mkdtempSync(join(tmpdir(), "ghc-build-"));
	try {
		execFileSync(process.execPath, [join(root, "scripts/build-cek.mjs"), dir]);
		for (const f of ["cek-biaya.mjs", "cek-alir.mjs"]) assert.equal(readFileSync(join(dir, f), "utf8"), readFileSync(join(root, f), "utf8"), `jalankan \`npm run build\` lalu simpan ${f}`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
