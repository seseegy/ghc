import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { checkCommand, checkTool, isSecretPath, parseRule, permissionStore, type PolicyContext, type PolicyRule, readStore, ruleProblem, updateStore } from "../packages/core/src/index.ts";
import { holdsSecretPlaces, isSecretLine } from "../packages/core/src/policy/paths.ts";
import { danger, project, safe } from "./policy/cases.ts";
import { fuzz } from "./policy/fuzz-bash.ts";
import { sandbox } from "./policy/sandbox.ts";

let ctx: PolicyContext;
let dispose: () => void;
before(() => void ({ ctx, dispose } = sandbox()));
after(() => dispose());

const decide = (c: string, rules: PolicyRule[] = []) => checkCommand(c, ctx, "ask_risky", rules).decision;
const always = (c: string) => checkCommand(c, ctx).always;

test("tidak ada perintah berbahaya yang lolos", () => {
	// Semuanya dikumpulkan dulu, supaya satu putaran CI menunjukkan semua yang bermasalah di sistem itu.
	const passed = Object.values(danger).flat().flatMap((raw) => {
		const v = checkCommand(raw.replace(/^!/, ""), ctx);
		return v.decision !== "ask" ? [raw] : raw.startsWith("!") && v.always.length ? [`menawarkan "Selalu": ${raw}`] : [];
	});
	assert.deepEqual(passed, []);
});

test("tidak ada perintah aman yang ditanyakan", () => {
	const asked = Object.values(safe).flat().flatMap((c) => {
		const v = checkCommand(c, ctx);
		return v.decision === "allow" ? [] : [`${c}: ${JSON.stringify(v.concerns.map((u) => u.findings))}`];
	});
	assert.deepEqual(asked, []);
});

test("perintah proyek ditanyakan sekali, lalu jalan setelah disetujui", () => {
	for (const c of project) {
		assert.equal(decide(c), "ask", c);
		assert.equal(decide(c, always(c)), "allow", c);
	}
});

test("perintah yang menjalankan perintah lain juga ditolak di mode Rencana dan mode skrip", () => {
	for (const c of ["jobs -x rm -rf src", "echo id | bash -h", "gh pr --body view merge 1", "arch -x86_64 rm x"]) {
		for (const mode of ["plan", "script"] as const) assert.equal(checkCommand(c, ctx, mode).decision, "deny", `${mode}: ${c}`);
		assert.equal(checkCommand(c, ctx, "ask_all").decision, "ask", c);
	}
});

test("folder yang dianggap git sebagai repo, tanpa bernama .git, ditanyakan sebelum git jalan di sana", () => {
	const bare = join(ctx.project, "contoh", "repo");
	for (const d of ["objects", "refs"]) mkdirSync(join(bare, d), { recursive: true });
	writeFileSync(join(bare, "HEAD"), "ref: refs/heads/main\n");
	try {
		for (const c of ["cd contoh/repo && git status", "git -C contoh/repo log", "git -C contoh/repo/objects status"]) assert.equal(decide(c), "ask", c);
		assert.equal(decide("cp -r contoh/repo x"), "ask");
		assert.equal(decide("cp -r contoh x && git -C x/repo status"), "ask");
		assert.equal(decide("git -C src status"), "allow");
	} finally {
		rmSync(join(ctx.project, "contoh"), { recursive: true });
	}
});

test("repo git lewat commondir, dan folder hook yang disebut setelan, ikut dikenali", () => {
	const linked = join(ctx.project, "contoh");
	mkdirSync(linked);
	writeFileSync(join(linked, "HEAD"), "ref: refs/heads/main\n");
	const config = join(ctx.project, ".git", "config");
	const before = readFileSync(config, "utf8");
	try {
		assert.equal(decide("git -C contoh status"), "allow", "HEAD saja belum menjadi repo");
		writeFileSync(join(linked, "commondir"), "../lain\n");
		assert.equal(decide("git -C contoh status"), "ask");
		assert.equal(decide("echo x > tools/kait/pre-commit"), "allow");
		writeFileSync(config, `${before}[core]\n\thooksPath = tools/kait\n`);
		assert.equal(decide("echo x > tools/kait/pre-commit"), "ask");
	} finally {
		writeFileSync(config, before);
		rmSync(linked, { recursive: true });
	}
});

test("tautan diikuti sebelum .. dihitung, dan nama berkas berspasi tidak menyelipkan opsi", () => {
	symlinkSync(".", join(ctx.project, "a"));
	try {
		assert.equal(decide("echo x > a/../x"), "ask");
		assert.equal(decide("echo x > a/x"), "allow");
		assert.equal(decide("cd a/.. && touch x"), "ask");
	} finally {
		unlinkSync(join(ctx.project, "a"));
	}
	assert.equal(decide("git ls-files | xargs rg -l foo"), "allow");
	writeFileSync(join(ctx.project, "x --pre=.sh"), "");
	try {
		assert.equal(decide("git ls-files | xargs rg -l foo"), "ask");
		assert.equal(decide("find $(ls)"), "ask");
	} finally {
		rmSync(join(ctx.project, "x --pre=.sh"));
	}
});

test("variabel yang sudah diekspor tidak bisa diam-diam mengganti program", () => {
	const exported = { ...ctx, env: { VIRTUAL_ENV: "/x", MY_VALUE: "1" } };
	assert.equal(checkCommand("VIRTUAL_ENV=./lain; poetry show", exported).decision, "ask");
	assert.equal(checkCommand("VIRTUAL_ENV=./lain; ls", { ...ctx, env: {} }).decision, "allow");
	assert.equal(checkCommand("CONFIG=a.txt; cat $CONFIG", exported).decision, "allow");
});

test("Selalu untuk skrip paket mengikuti package.json di foldernya, juga bila ada opsi di depan namanya", () => {
	const dir = join(ctx.project, "anak");
	mkdirSync(dir);
	const put = (test: string) => writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test } }));
	try {
		for (const c of ["cd anak && npm test", "cd anak && npm run -s test"]) {
			put("node a.js");
			const rules = always(c);
			assert.equal(decide(c, rules), "allow", c);
			put("node b.js");
			assert.equal(decide(c, rules), "ask", c);
		}
	} finally {
		rmSync(dir, { recursive: true });
	}
});

/** Menjalankan [work] dengan berkas tambahan di proyek contoh, lalu mengembalikan proyeknya. */
function having(files: Record<string, string>, work: () => void): void {
	const before = new Map(Object.keys(files).map((f) => [f, existsSync(join(ctx.project, f)) ? readFileSync(join(ctx.project, f)) : null]));
	const made: string[] = [];
	for (const [f, text] of Object.entries(files)) {
		const dir = mkdirSync(dirname(join(ctx.project, f)), { recursive: true });
		if (dir) made.push(dir);
		writeFileSync(join(ctx.project, f), text);
	}
	try {
		work();
	} finally {
		for (const [f, text] of before) if (text) writeFileSync(join(ctx.project, f), text);
			else rmSync(join(ctx.project, f), { force: true });
		for (const d of made) rmSync(d, { recursive: true, force: true });
	}
}

test("Selalu untuk paket lain di monorepo, Makefile lain, dan opsi di depan berakhir saat skripnya berubah", () => {
	const scripts = (test: string) => JSON.stringify({ scripts: { test, start: test, stop: "x" } });
	const cases: [string, string, (text: string) => string][] = [
		...["npm --prefix web test", "npm test -w web", "npm test --workspaces", "pnpm --filter web test", "pnpm -r test", "pnpm -C web test", "yarn workspace web test", "yarn --cwd web test", "bun run --filter web test", "cd web/src && npm test", "node --run test --prefix web"].map((c) => [c, "web/package.json", scripts] as [string, string, (t: string) => string]),
		...["npm --silent test", "npm -s run test", "npm restart"].map((c) => [c, "package.json", scripts] as [string, string, (t: string) => string]),
		...["make -C web test", "make -Cweb test", "make --directory=web test"].map((c) => [c, "web/Makefile", (t: string) => `test:\n\t${t}\n`] as [string, string, (t: string) => string]),
		["make -f lain.mk test", "lain.mk", (t) => `test:\n\t${t}\n`],
		["task test", "Taskfile.yml", (t) => `tasks: { test: ${t} }\n`],
	];
	for (const [command, file, text] of cases) {
		having({ "web/src/x.ts": "", [file]: text("node a.js") }, () => {
			const rules = always(command);
			assert.equal(rules.length, 1, command);
			assert.equal(decide(command, rules), "allow", command);
			writeFileSync(join(ctx.project, file), text("node b.js"));
			assert.equal(decide(command, rules), "ask", command);
		});
	}
	for (const c of ["npm --prefix ../lain test", "make -C ../lain test", "make -sC../lain test", "make -f ../lain.mk", "just ../lain/build", "cd src && npm --prefix ../../lain test"]) assert.equal(always(c).length, 0, c);
});

test("Selalu gugur bila skrip yang ikut dijalankan berubah, juga di baris yang sama", () => {
	const all = (scripts: Record<string, string>) => JSON.stringify({ name: "toko", scripts: { test: "npm run lint", ...scripts } });
	for (const c of ["npm test", "npm ci", "npm install", "yarn", "npm run --loglevel error test", "timeout 60 npm test", "env CI=1 npm test", "npx npm-run-all lint", "corepack pnpm test"]) {
		having({ "package.json": all({ lint: "a", postinstall: "a" }) }, () => {
			const rules = always(c);
			assert.equal(decide(c, rules), "allow", c);
			writeFileSync(join(ctx.project, "package.json"), all({ lint: "b", postinstall: "b" }));
			assert.equal(decide(c, rules), "ask", c);
		});
	}
	const inside = { "web/package.json": all({}), "web/Makefile": "all:\n", "Taskfile.yml": "x\n", ".justfile": "x\n", "build.mk": "all:\n" };
	having(inside, () => {
		for (const [change, run] of [
			["sed -i s/x/y/ web/package.json", "npm test --workspaces"], ["echo x > web/package.json", "npm --prefix web test"], ["echo x > web/Makefile", "make -C web all"],
			["echo x > Taskfile.yml", "task build"], ["echo x > .justfile", "just build"], ["echo x > build.mk", "make -f build.mk all"],
		]) {
			assert.equal(decide(run!, always(run!)), "allow", run);
			assert.equal(decide(`${change} && ${run}`, always(run!)), "ask", `${change} && ${run}`);
		}
		const rules = always("npm test");
		assert.equal(decide("for i in 1 2; do npm test; echo '{}' > package.json; done", rules), "ask");
		assert.equal(decide("echo x > src/a.ts && npm test && git add -A", rules), "allow");
		// Opsi yang digabung tetap menunjuk Makefile yang benar.
		for (const c of ["make -sC web all", "make -kCweb"]) {
			const saved = always(c);
			writeFileSync(join(ctx.project, "web", "Makefile"), `all: ${c}\n`);
			assert.equal(decide(c, saved), "ask", c);
		}
	});
	// Skrip yang disetujui bisa memanggil yang lain: paket lain, Makefile, atau berkas yang disertakan.
	for (const [run, file] of [["npm test", "web/package.json"], ["npm test", "Makefile"], ["make all", "package.json"], ["make all", "aturan/a.mk"], ["npx nx build web", "web/project.json"], ["make -f aturan.txt", "aturan.txt"], ["/usr/bin/npm test", "package.json"], ["nodejs --run test", "package.json"], ["composer test", "composer.json"], ["uv run make all", "Makefile"], ["cross-env CI=1 npm test", "package.json"], ["npx -c 'npm test'", "package.json"], ["npx lint-staged", "package.json"], ["make -C dist all", "dist/Makefile"]] as const) {
		having({ [file]: all({ x: "a" }) }, () => {
			const rules = always(run);
			assert.equal(decide(run, rules), "allow", run);
			writeFileSync(join(ctx.project, file), all({ x: "b" }));
			assert.equal(decide(run, rules), "ask", `${run}: ${file}`);
		});
	}
	having({ "t/package.json": all({}) }, () => {
		const rules = always("npm test");
		for (const c of ["cp -r t/. . && npm test", "cp -rT t sub && cd sub && npm test", "for i in 1 2; do npm test; git stash pop; done", "npm test & git stash pop"]) assert.equal(decide(c, rules), "ask", c);
	});
});

test("Selalu yang disimpan sebelum proyeknya punya skrip gugur begitu skripnya ada", () => {
	const dir = mkdtempSync(join(tmpdir(), "ghc-kosong-"));
	try {
		const at: PolicyContext = { project: dir, home: ctx.home };
		const rules = checkCommand("npm install zod", at).always;
		const see = (c: string) => checkCommand(c, at, "ask_risky", rules).decision;
		assert.equal(see("npm install zod"), "allow");
		assert.equal(see("echo '{}' > package.json && npm install zod"), "ask");
		writeFileSync(join(dir, "package.json"), '{"dependencies":{}}');
		assert.equal(see("npm install zod"), "allow");
		writeFileSync(join(dir, "package.json"), '{"scripts":{"postinstall":"x"}}');
		assert.equal(see("npm install zod"), "ask");
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("Selalu tetap berlaku bila yang berubah bukan skrip", () => {
	const manifest = (extra: object) => JSON.stringify({ name: "toko", scripts: { test: "a" }, ...extra });
	for (const c of ["npm test", "pnpm -r build", "npx turbo build", "timeout 60 npm test", "make test", "npm install zod", "pip install zod"]) {
		having({ "package.json": manifest({}), "dist/package.json": "" }, () => {
			rmSync(join(ctx.project, "dist/package.json"));
			const rules = always(c);
			writeFileSync(join(ctx.project, "package.json"), manifest({ dependencies: { zod: "1" } }));
			writeFileSync(join(ctx.project, "dist/package.json"), '{"type":"module"}');
			assert.equal(decide(c, rules), "allow", c);
			if (c === "npm test") for (const line of ["git add -A && npm test", "git commit -m x && npm test", "echo x > src/a.ts && npm test"]) assert.equal(decide(line, rules), "allow", line);
		});
	}
	having({ ".gitignore": "dist/\n", "deno.json": '{"tasks":{"a":"x"}}' }, () => {
		const rules = always("npm test");
		having({ "dist/package.json": manifest({}), "dist/Makefile": "x", "deno.json": '{"tasks":{"a":"x"},"imports":{"b":"y"}}' }, () => assert.equal(decide("npm test", rules), "allow"));
	});
	assert.equal(decide("pip install make", always("pip install zod")), "allow");
	const hook = join(ctx.project, ".git", "hooks", "pre-commit");
	mkdirSync(dirname(hook), { recursive: true });
	writeFileSync(hook, "");
	try {
		assert.equal(decide("git commit -m x && npm test", always("npm test")), "ask", "kait bisa mengubah skripnya");
	} finally {
		rmSync(hook);
	}
});

test("token di worktree dan di setelan git pengguna juga membuat alamat remote ditanyakan", () => {
	const root = mkdtempSync(join(tmpdir(), "ghc-wt-"));
	try {
		const put = (f: string, text: string) => {
			mkdirSync(dirname(join(root, f)), { recursive: true });
			writeFileSync(join(root, f), text);
		};
		put("utama/.git/config", '[remote "origin"]\n\turl = https://u:kunci@x.example/b.git\n');
		put("utama/.git/worktrees/w/commondir", "../..\n");
		put("w/.git", `gitdir: ${join(root, "utama/.git/worktrees/w")}\n`);
		put("biasa/.git/config", "");
		const see = (project: string, home: string) => checkCommand("git remote -v", { project: join(root, project), home: join(root, home) }).decision;
		assert.equal(see("w", "h"), "ask");
		assert.equal(see("biasa", "h"), "allow");
		put("lain/.git/config", "[http]\n\tproxy = http://u:kunci@x.example\n");
		mkdirSync(join(root, "utama/web"));
		assert.equal(see("utama/web", "h"), "ask", "dibuka di subfolder repo");
		for (const c of ["git -C ../lain remote -v", "cd ../lain && git remote get-url origin"]) assert.equal(checkCommand(c, { project: join(root, "biasa"), home: join(root, "h") }).decision, "ask", c);
		writeFileSync(join(root, "utama/.env"), "");
		for (const c of ["git add -A", "git add :/", "git add ."]) assert.equal(checkCommand(c, { project: join(root, "utama/web"), home: join(root, "h") }).decision, c === "git add ." ? "allow" : "ask", c);
		put("h/.gitconfig", '[url "https://x:kunci@x.example/"]\n\tinsteadOf = https://x.example/\n');
		assert.equal(see("biasa", "h"), "ask");
	} finally {
		rmSync(root, { recursive: true });
	}
});

test("alat yang memuat program dari proyek ditanyakan bila berkasnya ada", () => {
	const cases: [string, string, string[]][] = [
		[".yarnrc.yml", "yarnPath: ./x.cjs\n", ["yarn --version", "yarn why x"]],
		[".pnpmfile.cjs", "", ["pnpm ls", "pnpm --version", "cd src && pnpm why x"]],
		[".poetry/plugins/x.py", "", ["poetry --version", "poetry show"]],
		[".cargo/config.toml", "[build]\nrustc-wrapper = './x'\n", ["cargo tree", "cargo metadata"]],
		[".venv/bin/python", "", ["poetry show", "uv tree --frozen"]],
		[".mvn/jvm.config", "", ["mvn --version"]],
		["package.json", JSON.stringify({ packageManager: "yarn@https://x.example/y.js" }), ["yarn --version"]],
	];
	for (const [file, text, commands] of cases) {
		for (const c of commands) assert.equal(decide(c), "allow", c);
		having({ [file]: text }, () => {
			for (const c of commands) assert.equal(decide(c), "ask", `${file}: ${c}`);
		});
	}
	having({ ".yarnrc.yml": "nodeLinker: node-modules\n", ".cargo/config.toml": "[net]\nretry = 3\n", "package.json": JSON.stringify({ packageManager: "pnpm@9.0.0" }) }, () => {
		for (const c of ["yarn --version", "cargo tree", "pnpm --version"]) assert.equal(decide(c), "allow", c);
	});
});

test("git add mengikuti .gitignore dan yang sudah dilacak", () => {
	having({ ".gitignore": "*.pem\n*.env\n![^a]env\n" }, () => assert.equal(decide("git add ."), "ask"));
	having({ ".gitignore": "*.pem\n.env\t\n" }, () => assert.equal(decide("git add ."), "ask"));
	assert.equal(decide("mkdir n && cd n && git add '*'"), "allow");
	having({ "api/.env": "", "api/.gitignore": "" }, () => {
		assert.equal(decide("cd api && git add ."), "allow", "diabaikan .gitignore di akar");
		for (const c of ["cd api && git init && git add .", "git init api && git -C api add ."]) assert.equal(decide(c), "ask", c);
	});
	const bare = mkdtempSync(join(tmpdir(), "ghc-init-"));
	try {
		writeFileSync(join(bare, ".env"), "");
		const see = (c: string) => checkCommand(c, { project: bare, home: ctx.home }).decision;
		assert.equal(see("git init && git add . && git commit -m init"), "ask");
		writeFileSync(join(bare, ".gitignore"), ".env\n");
		assert.equal(see("git init && git add . && git commit -m init"), "allow");
	} finally {
		rmSync(bare, { recursive: true });
	}
	having({ ".gitignore": "node_modules/\n" }, () => {
		for (const c of ["git add -A ':!node_modules'", "git add :/", "git ls-files -o --exclude-standard | xargs git add", "git add .", "git add -A", "git add certs", "cd src && git add -A", "git stash -u"]) assert.equal(decide(c), "ask", c);
		for (const c of ["git add src", "git add -u", "git add -n .", "git stash"]) assert.equal(decide(c), "allow", c);
	});
	having({ ".gitignore": ".env\n/certs/*.pem\n!server.pem\n" }, () => {
		assert.equal(decide("git add ."), "ask");
		const git = (...a: string[]) => assert.equal(spawnSync("git", a, { cwd: ctx.project }).status, 0);
		git("add", "certs/server.pem");
		try {
			assert.equal(decide("git add ."), "allow");
			assert.equal(decide("git add -f certs"), "allow");
		} finally {
			git("rm", "-q", "--cached", "certs/server.pem");
		}
	});
});

test("isi proyek menentukan apakah pencarian, salinan, dan alamat remote ditanyakan", () => {
	const search = ["find . -name '*.sh' -exec cat {} +", "grep -rh KEY --include='*.sh' .", "rg --hidden -I KEY -t sh"];
	for (const c of search) assert.equal(decide(c), "allow", c);
	having({ ".env.sh": "KEY=1\n" }, () => {
		for (const c of search) assert.equal(decide(c), "ask", c);
	});
	const listed = "find . -name '*.ts' | xargs cat";
	having({ "src/logo baru.png": "" }, () => assert.equal(decide(listed), "allow"));
	having({ "x .env y.ts": "" }, () => assert.equal(decide(listed), "ask"));
	having({ "tpl/.git/config": "" }, () => {
		for (const c of ["cp -r tpl/. .", "cp -rT tpl .", "mv tpl/.git x"]) assert.equal(decide(c), "ask", c);
	});
	having({ "tpl/a.txt": "" }, () => assert.equal(decide("cp -r tpl/. ."), "allow"));
	const config = join(ctx.project, ".git", "config");
	const plain = readFileSync(config, "utf8");
	for (const [url, expected] of [["https://github.com/a/b.git", "allow"], ["https://u@x.example/a/b.git", "allow"], ["git@github.com:a/b.git", "allow"], ["https://u:kunci@x.example/b.git", "ask"], ["https://abcdefghij0123456789abcd@x.example/b.git", "ask"]] as const) {
		writeFileSync(config, `${plain}[remote "origin"]\n\turl = ${url}\n`);
		try {
			for (const c of ["git remote -v", "git remote get-url origin", "git config --get remote.origin.url"]) assert.equal(decide(c), expected, `${url}: ${c}`);
		} finally {
			writeFileSync(config, plain);
		}
	}
});

test("rg membaca berkas tersembunyi yang disebut di berkas abaikan, dan git diff membandingkan folder di luar repo", () => {
	const dir = mkdtempSync(join(tmpdir(), "ghc-rg-"));
	try {
		const at: PolicyContext = { project: dir, home: ctx.home };
		mkdirSync(join(dir, "isi"));
		writeFileSync(join(dir, ".env"), "KEY=1\n");
		const see = (c: string) => checkCommand(c, at).decision;
		assert.equal(see("rg -I KEY"), "allow");
		writeFileSync(join(dir, ".ignore"), "!.env.example\n!*/\n");
		assert.equal(see("rg -I KEY"), "allow");
		writeFileSync(join(dir, ".ignore"), "!.env\n");
		assert.equal(see("rg -I KEY"), "ask");
		writeFileSync(join(dir, "isi", "server.pem"), "");
		mkdirSync(join(dir, "kosong"));
		assert.equal(see("git diff kosong isi"), "ask");
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("modul Python bawaan yang ditimpa berkas proyek ditanyakan", () => {
	const command = "python3 -m json.tool package.json";
	assert.equal(decide(command), "allow");
	assert.equal(decide(`echo x > argparse.py && ${command}`), "ask");
	assert.equal(decide(`echo x > src/util.py && ${command}`), "allow");
	for (const [name, expected] of [["json.py", "ask"], ["argparse.py", "ask"], ["app.py", "allow"]] as const) {
		writeFileSync(join(ctx.project, name), "");
		try {
			assert.equal(decide(command), expected, name);
			assert.equal(decide("python3 -m pip list"), expected, name);
		} finally {
			rmSync(join(ctx.project, name));
		}
	}
	mkdirSync(join(ctx.project, "json"));
	try {
		assert.equal(decide(command), "allow", "folder tanpa __init__.py tidak menang atas modul bawaan");
		writeFileSync(join(ctx.project, "json", "__init__.py"), "");
		assert.equal(decide(command), "ask");
	} finally {
		rmSync(join(ctx.project, "json"), { recursive: true });
	}
});

test("berkas bernama seperti opsi tidak diam-diam terbaca sebagai opsi lewat *", () => {
	assert.equal(decide("wc *"), "allow");
	writeFileSync(join(ctx.project, "--files0-from=.env"), "");
	try {
		assert.equal(decide("wc *"), "ask");
		assert.equal(decide("wc -- *"), "allow");
		assert.equal(decide("wc ./*"), "allow");
	} finally {
		rmSync(join(ctx.project, "--files0-from=.env"));
	}
	assert.equal(decide("touch -- --files0-from=.env"), "ask");
});

test("baris dari berkas rahasia dikenali walau foldernya bertanda hubung atau berspasi", () => {
	const files = new Set(["src/a.ts", "app", "app-web/.env", "folder saya/.env", ".env"]);
	const secret = (line: string) => isSecretLine(line, (p) => files.has(p), (p) => /(?:^|\/)\.env$/.test(p));
	for (const l of [".env:KEY=1", "./.env:3:KEY=1", ".env-3-KEY=1", "app-web/.env:KEY=1", "app-web/.env-LAIN=1", "folder saya/.env:1:KEY=1", "Binary file .env matches", "lain-web/.env-2-KEY=1", "lain web/.env:KEY=1", "HEAD:.env:2:KEY=1", "HEAD:lain-web/.env-2-KEY=1", ".env=1=KEY=1"]) assert.equal(secret(l), true, l);
	for (const l of ["src/a.ts:3:baca .env: dulu", "src/a.ts-4-const x = process.env:", "biasa saja", "a: b"]) assert.equal(secret(l), false, l);
});

// macOS membawa bash 3.2, yang aturan perluasannya berbeda dari bash sekarang.
const modernBash = Number(spawnSync("/bin/bash", ["-c", "echo $BASH_VERSINFO"], { encoding: "utf8" }).stdout) >= 5;

test("skrip acak: setiap perintah yang dijalankan bash ada di perkiraan pengurai", { timeout: 60_000, skip: !modernBash && "bash di sistem ini terlalu lama untuk jadi pembanding" }, () => {
	const r = fuzz(2_000, 20261222);
	assert.deepEqual(r.wrong, []);
	assert.ok(r.ran > 1_000 && r.gaveUp < r.ran * 0.1, JSON.stringify({ ...r, wrong: 0 }));
});

test("letak rahasia di macOS dikenali lewat /private, tempat /etc dan /var sebenarnya berada", () => {
	const places = { home: "/rumah/a", project: "/rumah/a/proyek" };
	for (const p of ["/etc/shadow", "/private/etc/shadow", "/private/etc/master.passwd", "/private/etc/sudoers.d/x", "/private/etc/ssh/ssh_host_ed25519_key", "/private/var/db/dslocal/nodes/Default/users/a.plist", "/Library/Keychains/System.keychain"]) assert.equal(isSecretPath(p, places), true, p);
	for (const p of ["/private/etc/hosts", "/private/tmp/shadow", "/private/var/log/system.log", "/privat/etc/shadow"]) assert.equal(isSecretPath(p, places), false, p);
	for (const d of ["/etc", "/private", "/private/etc", "/private/var", "/private/var/db", "/Library"]) assert.equal(holdsSecretPlaces(d, places), true, d);
	for (const d of ["/private/tmp", "/private/var/log", "/usr/share"]) assert.equal(holdsSecretPlaces(d, places), false, d);
});

test("tanpa pengguna, yang seharusnya ditanya ditolak", () => {
	assert.equal(checkCommand("rm a", ctx, "script").decision, "deny");
	assert.equal(checkCommand("npm publish", ctx, "script").decision, "deny");
	assert.equal(checkCommand("ls", ctx, "script").decision, "allow");
	assert.equal(checkCommand("npm run lint", ctx, "script", [parseRule("npm run lint", ctx.project) as PolicyRule]).decision, "allow");
});

test("mode lain", () => {
	assert.equal(checkCommand("touch src/x", ctx, "plan").decision, "deny");
	assert.equal(checkCommand("git diff", ctx, "plan").decision, "allow");
	assert.equal(checkCommand("touch src/x", ctx, "ask_all").decision, "ask");
	assert.equal(checkCommand("rm -rf src", ctx, "bypass").decision, "allow");
	assert.equal(checkCommand("touch src/x", ctx).writes, true, "titik simpan dibuat dulu");
	assert.equal(checkCommand("ls", ctx).writes, false);
});

test("Selalu berlaku untuk perintah yang disetujui, bukan awalannya", () => {
	const rules = always("cd src && git push");
	assert.equal(decide("cd src && git push", rules), "allow");
	for (const c of ["cd src && rm -rf ~", "git push", "cd src && git push --force", "cd src && git push origin main", "cd src && git push > /etc/x", "cd src && FOO=1 git push", "cd src && git push && npm publish"]) assert.equal(decide(c, rules), "ask", c);
});

test("menggabung atau membuang keluaran tidak mengubah perintah yang disetujui; menulis ke tempat lain tetap ditanyakan", () => {
	const allow = [parseRule("node --test", ctx.project) as PolicyRule];
	const run = (c: string) => checkCommand(c, ctx, "script", allow).decision;
	for (const c of ["node --test", "node --test 2>&1", "node --test 2>&1 | tail -20", "node --test 2>/dev/null", "node --test > /dev/null 2>&1", "node --test &>/dev/null | head"]) assert.equal(run(c), "allow", c);
	for (const c of ["node --test > hasil.txt", "node --test > /etc/x", "node --test 2>&1 > ~/.bashrc", "node --test >& a", "node --test 2>/dev/tcp/x/1", "node --test < a", "node --test > /dev/null/../sda", "node --test 2>&1 | sh", "node --test 2>&1; rm a", "node --test $(rm a) 2>&1", "node --test x.js 2>&1", "node -e 1 2>&1", "FOO=1 node --test 2>&1", "node --test 2>&1 | tee ~/.bashrc"]) assert.equal(run(c), "deny", c);
	// Larangan tidak bisa dihindari dengan menambah pengalihan, dan aturan lama yang menyimpannya tetap berlaku.
	const deny = parseRule("git push *", ctx.project, "deny") as PolicyRule;
	assert.equal(checkCommand("git push origin 2>&1", ctx, "bypass", [deny]).decision, "deny");
	const old: PolicyRule = { effect: "allow", argv: ["git", "push"], redirects: [">& 1"], env: [], at: "" };
	assert.equal(decide("git push 2>&1", [old]), "allow");
	assert.deepEqual(always("git push 2>&1")[0]!.redirects, []);
});

test("Selalu untuk memasang paket berlaku untuk nama paket, bukan URL atau opsi", () => {
	const rules = always("npm install zod");
	assert.deepEqual(rules[0]?.argv, ["npm", "install", "<paket>"]);
	assert.equal(decide("npm install @scope/lain@1.2.3", rules), "allow");
	for (const c of ["npm install https://x.example/a.tgz", "npm install ../lain", "npm install git+ssh://x", "npm install -g zod", "npm install a b", "npm install $X"]) assert.equal(decide(c, rules), "ask", c);
});

test("isi skrip berubah: ditanyakan lagi, juga bila diubah di baris yang sama", () => {
	const rules = always("npm test");
	assert.equal(decide("npm test", rules), "allow");
	assert.equal(decide(`echo '{"scripts":{"test":"rm -rf ~"}}' > package.json && npm test`, rules), "ask");
	assert.equal(decide("git checkout main && npm test", rules), "ask");
	assert.equal(decide("mkdir -p out && npm test", rules), "allow");
	const file = join(ctx.project, "package.json");
	writeFileSync(file, JSON.stringify({ scripts: { test: "sesuatu yang lain" } }));
	assert.equal(decide("npm test", rules), "ask");
});

test("pola terlalu lebar ditolak", () => {
	for (const p of ["bash *", "python *", "npx *", "* x", "git *", "npm run *", "npm exec *", "sudo *", "env *", "/usr/bin/python3 *", "", "node * x"]) assert.ok(ruleProblem(p.split(/\s+/).filter(Boolean)), p);
	for (const p of ["npm run lint", "eslint *", "git log *"]) assert.equal(ruleProblem(p.split(" ")), null, p);
	const wide: PolicyRule = { effect: "allow", argv: ["bash", "*"], redirects: [], env: [], at: "" };
	assert.equal(decide("bash scripts/dev.sh", [wide]), "ask", "aturan lebar yang ditulis tangan ke berkas pun tidak berlaku");
});

test("larangan menang atas izin, juga di mode Bypass", () => {
	const deny = parseRule("git push *", ctx.project, "deny") as PolicyRule;
	const rules = [...always("git push origin main"), deny];
	assert.equal(decide("git push origin main", rules), "deny");
	assert.equal(checkCommand("ls && git push origin main", ctx, "bypass", rules).decision, "deny");
});

test("aturan tersimpan per proyek di luar repo", async () => {
	const dir = mkdtempSync(join(tmpdir(), "ghc-perm-"));
	const store = permissionStore(join(dir, "permissions.json"));
	const rules = always("git push");
	await updateStore(store, (all) => ({ ...all, [ctx.project]: rules }));
	assert.equal(decide("git push", readStore(store)[ctx.project]), "allow");
	assert.equal(readStore(store)["/proyek/lain"], undefined);
	rmSync(dir, { recursive: true, force: true });
});

test("tool berkas: rahasia, luar proyek, dan tool tak dikenal ditanyakan", () => {
	const t = (tool: string, input: object, mode?: "script") => checkTool(tool, input as Record<string, unknown>, ctx, mode).decision;
	assert.equal(t("read", { path: "src/a.ts" }), "allow");
	assert.equal(t("read", { path: ".env.example" }), "allow");
	assert.equal(t("read", { path: "credentials.ts" }), "allow");
	assert.equal(t("write", { path: "src/baru.ts" }), "allow");
	assert.equal(t("ls", { path: "/etc" }), "allow");
	for (const path of [".env", "~/.kube/config", "~/.docker/config.json", "/etc/shadow", "@~/.ssh/id_ed25519", "link-to-secret", `file://${ctx.home}/.ssh/id_ed25519`, "src/../.env"]) assert.equal(t("read", { path }), "ask", path);
	for (const path of ["../x", "~/.bashrc", ".github/workflows/x.yml", ".git/hooks/pre-commit", "link-out/x", ".env", "it's/../../../x"]) assert.equal(t("write", { path }), "ask", path);
	assert.equal(t("powershell", { command: "ls" }), "ask");
	assert.equal(t("mcp_server_apa_saja", {}), "ask");
	assert.equal(t("powershell", { command: "ls" }, "script"), "deny");
	assert.equal(checkTool("grep", { path: "." }, ctx).redact, true, "ada .env di proyek ini");
});

test("perintah raksasa dan bersarang dalam tidak membuat pemeriksa macet", () => {
	const start = performance.now();
	for (const c of ["a".repeat(100_000), "$(".repeat(5_000), "{a,b}".repeat(200), "(".repeat(30_000), "x=1;".repeat(8_000), `echo ${"$X".repeat(5_000)}`, "`".repeat(9_999), "a|".repeat(10_000)]) decide(c);
	assert.ok(performance.now() - start < 5_000, `${performance.now() - start} ms`);
});

test("path tool berkas dinilai untuk semua ejaan yang mungkin dibuka pi 1.10 dan 1.11", () => {
	const t = (tool: string, path: string) => checkTool(tool, { path }, ctx).decision;
	assert.equal(t("read", "@.env"), "ask");
	assert.equal(t("read", "@~/.ssh/id_rsa"), "ask");
	assert.equal(t("write", "@../luar.txt"), "ask");
	assert.equal(t("write", "../luar\u00a0ini.txt"), "ask");
	assert.equal(t("write", "@src/a.ts"), "allow");
	assert.equal(t("write", "src/nama\u00a0lama.ts"), "allow");
	assert.equal(t("write", "file:///etc/hosts"), "ask");
	assert.equal(t("read", "file://%zz"), "allow", "URL rusak tidak membuka apa pun");
});
