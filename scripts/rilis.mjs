// Menyusun paket yang dipasang pasang.sh: rilis/griphub-code.tgz berisi bin, dist, dan lockfile dengan versi yang sama
// persis seperti yang diuji di repo ini. Jumlah sha256-nya ditulis ke pasang.sh, jadi unduhan yang berubah ditolak.
//   npm run rilis
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, readdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
await import("./build.mjs");
const tmp = mkdtempSync(join(tmpdir(), "ghc-rilis-"));
const out = join(tmp, "griphub-code");
mkdirSync(out);
const cli = join(root, "packages/cli");
for (const d of ["bin", "dist"]) cpSync(join(cli, d), join(out, d), { recursive: true });
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));
cpSync(join(root, "LICENSES"), join(out, "LICENSES"), { recursive: true });

const { devDependencies: _, files: _f, ...manifest } = JSON.parse(readFileSync(join(cli, "package.json"), "utf8"));
// Perbaikan celah yang belum diambil pi; sama dengan yang dipakai repo saat diuji.
manifest.overrides = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).overrides;
writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
// Lockfile repo dipakai sebagai dasar supaya versi turunannya tidak bergeser dari yang diuji.
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
for (const k of Object.keys(lock.packages)) if (k.startsWith("packages/") || lock.packages[k].link) delete lock.packages[k];
lock.name = manifest.name;
lock.packages[""] = { name: manifest.name, version: manifest.version, dependencies: manifest.dependencies };
writeFileSync(join(out, "package-lock.json"), JSON.stringify(lock));
execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: out, stdio: ["ignore", "ignore", "inherit"] });
const made = JSON.parse(readFileSync(join(out, "package-lock.json"), "utf8")).packages;
const tested = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages;
for (const [k, p] of Object.entries(made)) if (k && (!tested[k] || tested[k].version !== p.version || !p.integrity)) throw new Error(`versi bergeser atau tanpa integrity: ${k}`);

// Isi, urutan, waktu, dan izin tetap, supaya paket yang sama menghasilkan jumlah yang sama.
const when = new Date("2026-01-01T00:00:00Z");
const files = [];
const walk = (dir, rel) => {
	for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
		const p = join(dir, e.name);
		const r = join(rel, e.name);
		if (e.isDirectory()) walk(p, r);
		else {
			chmodSync(p, 0o644);
			utimesSync(p, when, when);
			files.push(r);
		}
	}
};
walk(out, "griphub-code");
const tgz = join(root, "rilis/griphub-code.tgz");
mkdirSync(join(root, "rilis"), { recursive: true });
execFileSync("sh", ["-c", 'tar --owner=0 --group=0 --numeric-owner --format=ustar -cf - "$@" | gzip -9n > "$OUT"', "sh", ...files], { cwd: tmp, env: { ...process.env, OUT: tgz } });
rmSync(tmp, { recursive: true, force: true });
const sha = createHash("sha256").update(readFileSync(tgz)).digest("hex");
const script = join(root, "pasang.sh");
writeFileSync(script, readFileSync(script, "utf8").replace(/^VERSI=.*$/m, `VERSI="${manifest.version}"`).replace(/^SHA256=.*$/m, `SHA256="${sha}"`));
console.log(`${manifest.version}  ${sha}  ${Math.round(readFileSync(tgz).length / 1024)} KB, ${Object.keys(made).length - 1} paket`);
