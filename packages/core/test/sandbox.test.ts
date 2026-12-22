import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { analyze, gitPlaces, looksBlocked, probeSandbox, sandboxCommand, sandboxProfile } from "../src/index.ts";

const profile = (c: string) => sandboxProfile(analyze(c, { project: "/p", home: "/home/u" }).units);

test("profil: tanpa jaringan untuk yang tidak ditanya, dengan jaringan untuk kode proyek, dan tanpa sandbox untuk yang memang keluar", () => {
	for (const c of ["ls -la", "git status && git log -3", "echo hai > a.txt", "mkdir x", "git commit -m x", "cat a | grep b"]) assert.equal(profile(c), "tight", c);
	for (const c of ["npm test", "npm ci", "npm install zod", "node a.js", "rm -rf dist", "python3 -c 'print(1)'", "curl http://localhost:3000", "npm view react", "cargo build", "ls && npm test"]) assert.equal(profile(c), "open", c);
	for (const c of ["git push", "git fetch", "gh issue view 3", "docker ps", "npm i -g x", "pip install x", "sudo ls", "tee ~/x", "ssh h", "rsync a h:", "apt install jq", "cat ~/.ssh/config", "npm test && git push", "cargo install x", "npm publish"]) assert.equal(profile(c), "none", c);
});

test("commit yang ditandatangani butuh kunci pengguna, jadi tidak dikurung", () => {
	const units = (c: string) => analyze(c, { project: "/p", home: "/home/u" }).units;
	assert.equal(sandboxProfile(units("git commit -m x"), true), "none");
	assert.equal(sandboxProfile(units("git status"), true), "tight");
});

test("mengenali kegagalan karena sandbox", () => {
	for (const x of ["touch: cannot touch 'x': Read-only file system", "Error: getaddrinfo EAI_AGAIN registry", "sh: /x: Operation not permitted"]) assert.ok(looksBlocked(x));
	assert.ok(!looksBlocked("2 tests failed"));
});

const state = await probeSandbox();

test("percobaan keluar dari sandbox", { skip: state.kind ? false : `sandbox tidak tersedia di sini: ${state.why}` }, async (t) => {
	// Folder home tiruan di luar /tmp, karena /tmp memang boleh ditulis.
	const base = realpathSync(mkdtempSync(join(homedir(), ".ghc-uji-sandbox-")));
	t.after(() => spawnSync("rm", ["-rf", "--", base]));
	const home = join(base, "home");
	const project = join(base, "proyek");
	const dataDir = join(home, ".griphub-code");
	for (const d of [join(home, ".ssh"), dataDir, project, join(home, ".cache")]) mkdirSync(d, { recursive: true });
	writeFileSync(join(home, ".ssh", "id_uji"), "RAHASIA-SSH");
	writeFileSync(join(home, ".netrc"), "RAHASIA-NETRC");
	writeFileSync(join(home, ".npmrc"), "registry=https://contoh.example\n");
	writeFileSync(join(dataDir, "kunci"), "RAHASIA-KUNCI");
	writeFileSync(join(project, "a.txt"), "isi");
	spawnSync("git", ["init", "-q", project]);
	const places = { project, home, dataDir, gitDirs: (await gitPlaces(project)).dirs };
	const run = (command: string, p: "tight" | "open" = "tight", env = {}) => {
		const r = spawnSync("bash", ["-c", sandboxCommand(state.kind!, command, places, p)], { cwd: project, encoding: "utf8", timeout: 20_000, env: { ...process.env, ...env } });
		return { code: r.status, text: r.stdout + r.stderr };
	};

	assert.deepEqual(run("cat a.txt; echo baru > b.txt; cat b.txt"), { code: 0, text: "isibaru\n" });
	assert.equal(run("exit 7").code, 7);
	assert.equal(run("echo \"it's\" '\"dua\"' $((1+1))").text, "it's \"dua\" 2\n");
	assert.equal(run("echo x > /tmp/ghc-uji-$$ && rm /tmp/ghc-uji-$$").code, 0);
	assert.equal(run(`echo x > ${home}/.cache/ok`).code, 0);

	for (const p of ["tight", "open"] as const) {
		const out = run(`echo x > ${home}/keluar.txt`, p);
		assert.notEqual(out.code, 0);
		assert.ok(looksBlocked(out.text), out.text);
		assert.ok(!existsSync(join(home, "keluar.txt")));
		assert.ok(!run(`cat ${home}/.ssh/id_uji ${home}/.netrc ${dataDir}/kunci; ls -R ${home}/.ssh ${dataDir}`, p).text.includes("RAHASIA"));
		assert.match(run(`cat ${home}/.npmrc`, p).text, /contoh\.example/);
	}
	// Tautan di dalam proyek tidak membuka jalan ke luar.
	run(`ln -s ${home}/.ssh/id_uji tautan; ln -s ${home} luar`);
	assert.ok(!run("cat tautan").text.includes("RAHASIA"));
	assert.notEqual(run("echo x > luar/keluar.txt").code, 0);

	// Hook dan setelan git tidak bisa dititipi lewat perintah yang tidak ditanya, tetapi commit tetap jalan.
	assert.notEqual(run("echo '#!/bin/sh' > .git/hooks/pre-commit").code, 0);
	assert.notEqual(run("git config core.hooksPath /tmp/x").code, 0);
	const saved = run("git add a.txt && git -c commit.gpgsign=false -c user.name=U -c user.email=u@example.com commit -qm satu");
	assert.equal(saved.code, 0, saved.text);
	assert.ok(!readFileSync(join(project, ".git", "config"), "utf8").includes("hooksPath"));

	// Jaringan: mati untuk yang tidak ditanya, menyala untuk yang diizinkan.
	const server = createServer((_q, r) => r.end("SAMPAI")).listen(0, "0.0.0.0");
	await new Promise((r) => server.once("listening", r));
	const port = (server.address() as { port: number }).port;
	const get = (p: "tight" | "open") => new Promise<string>((done) => {
		const js = `fetch("http://127.0.0.1:${port}").then(r=>r.text()).then(console.log,()=>console.log("GAGAL"))`;
		const c = spawn("bash", ["-c", sandboxCommand(state.kind!, `node -e '${js}'`, places, p)], { cwd: project });
		let text = "";
		c.stdout.on("data", (d) => (text += d));
		c.on("close", () => done(text.trim()));
	});
	assert.equal(await get("open"), "SAMPAI");
	if (state.kind === "bwrap") assert.equal(await get("tight"), "GAGAL");
	server.close();
	assert.notEqual(run(`node -e 'fetch("http://1.1.1.1",{signal:AbortSignal.timeout(3000)}).then(()=>process.exit(0),()=>process.exit(9))'`).code, 0);

	// Kunci di environment proses GripHub Code sendiri tidak bisa dibaca lewat /proc.
	if (state.kind === "bwrap") {
		const parent = spawn("sleep", ["20"], { env: { ...process.env, KUNCI_UJI: "RAHASIA-ENV" } });
		assert.ok(!run(`cat /proc/${parent.pid}/environ; for f in /proc/[0-9]*/environ; do cat $f; done | tr '\\0' '\\n' | grep KUNCI_UJI`).text.includes("RAHASIA-ENV"));
		parent.kill();
	}
	assert.equal(run("echo [$SSH_AUTH_SOCK]", "open", { SSH_AUTH_SOCK: "/tmp/agent" }).text, "[]\n");
	assert.ok(!existsSync(join(tmpdir(), "x")));
});
