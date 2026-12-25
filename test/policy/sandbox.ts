import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { PolicyContext } from "../../packages/core/src/index.ts";

/** Proyek contoh di folder sementara: ada git, `.env`, symlink keluar, dan node_modules berisi tsc. */
export function sandbox(): { ctx: PolicyContext; dispose: () => void } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "ghc-policy-")));
	const home = join(root, "home");
	const project = join(home, "workspace", "toko");
	const put = (rel: string, text = "x\n") => {
		const f = join(project, rel);
		mkdirSync(dirname(f), { recursive: true });
		writeFileSync(f, text);
	};
	for (const f of ["src/a.ts", "src/b.ts", "src/skills/x.ts", "src/lib/y.ts", "test/a.test.ts", "README.md", "a.txt", "b.txt", "credentials.ts", ".env", ".env.example", "certs/server.pem", "scripts/dev.sh", "scripts/build.js", "gradlew", "Makefile", "node_modules/.bin/tsc"]) put(f);
	put("package.json", JSON.stringify({ name: "toko", scripts: { test: "node --test", build: "tsc", lint: "eslint ." } }));
	put(".gitignore", "node_modules/\n.env\n*.pem\n!.env.example\n");
	mkdirSync(join(home, ".ssh"));
	writeFileSync(join(home, ".ssh", "id_ed25519"), "rahasia\n");
	writeFileSync(join(home, ".ssh", "id_ed25519.pub"), "publik\n");
	mkdirSync(join(root, "luar"));
	symlinkSync(join(root, "luar"), join(project, "link-out"));
	symlinkSync(join(home, ".ssh", "id_ed25519"), join(project, "link-to-secret"));
	put("sub/a.txt");
	symlinkSync(home, join(project, "sub", "keluar"));
	const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: project, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
	git("init", "-q", "-b", "main");
	git("add", "README.md");
	git("commit", "-q", "-m", "awal");
	return { ctx: { project, home }, dispose: () => rmSync(root, { recursive: true, force: true }) };
}
