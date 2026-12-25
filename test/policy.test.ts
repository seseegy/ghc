import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
		rmSync(join(ctx.project, "a"));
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
	const files = new Set(["src/a.ts", "app-web/.env", "folder saya/.env", ".env"]);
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
