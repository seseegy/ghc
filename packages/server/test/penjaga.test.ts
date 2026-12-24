/** Penjaga layanan: unit systemd, crontab, dan environment shell pengguna (potongan 1.13). */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { loginEnvironment } from "../src/lingkungan.ts";
import { crontab, cronLine, keeper, unitText } from "../src/unit.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ghc-penjaga-")));
after(() => rmSync(root, { recursive: true, force: true }));

test("unit: kata yang aneh tidak diartikan systemd, dan isinya lulus pemeriksa systemd", () => {
	const text = unitText(["/usr/bin/env", `GRIPHUB_CODE_HOME=/x y/100%h $HOME"\\`, "/usr/bin/true"]);
	assert.match(text, /^ExecStart="\/usr\/bin\/env" "GRIPHUB_CODE_HOME=\/x y\/100%%h \$\$HOME\\"\\\\" "\/usr\/bin\/true" "server" "jalan"$/m);
	assert.match(unitText(["env", "A=1", "/usr/bin/true"]), /^ExecStart="\/usr\/bin\/env" "A=1"/m);
	assert.throws(() => unitText(["/x\nExecStartPre=/bin/id"]));
	for (const line of ["Restart=always", "KillMode=mixed", "TimeoutStopSec=30", "OOMPolicy=continue", "WantedBy=default.target", "RestartPreventExitStatus=75"]) assert.ok(text.includes(`\n${line}\n`), line);
	const file = join(root, "griphub.service");
	writeFileSync(file, text);
	const r = spawnSync("systemd-analyze", ["--user", "verify", file], { encoding: "utf8", env: { ...process.env, XDG_RUNTIME_DIR: root } });
	if (r.error || /initialize manager/.test(r.stderr)) return;
	assert.equal(r.stderr.split("\n").filter((l) => l.includes("griphub.service")).join("\n"), "");
});

test("crontab: satu baris milik kita, baris lain utuh, dan tanda persen tidak memotong perintahnya", () => {
	const bin = join(root, "bin");
	mkdirSync(bin);
	const fake = process.env.XDG_CONFIG_HOME;
	process.env.XDG_CONFIG_HOME = join(root, "config");
	after(() => (fake === undefined ? delete process.env.XDG_CONFIG_HOME : (process.env.XDG_CONFIG_HOME = fake)));
	const store = join(root, "crontab.txt");
	writeFileSync(join(bin, "crontab"), `#!/bin/sh\nif [ "$1" = -l ]; then [ -f "${store}" ] && cat "${store}" || { echo "no crontab for budi" >&2; exit 1; }; else cat > "${store}"; fi\n`);
	writeFileSync(join(bin, "systemctl"), "#!/bin/sh\necho offline\nexit 1\n");
	for (const f of ["crontab", "systemctl"]) chmodSync(join(bin, f), 0o755);
	const line = cronLine(["/opt/a b/node", "/x/100%/it's.js"]);
	assert.match(line, /^@reboot GRIPHUB_LAYANAN=cron /);
	// cron mengubah `%` telanjang menjadi baris baru dan `\%` menjadi `%`, lalu menyerahkannya ke sh.
	assert.ok(!/(?<!\\)%/.test(line));
	const seen = execFileSync("sh", ["-c", line.replace("@reboot GRIPHUB_LAYANAN=cron", "printf '%s|'").replaceAll("\\%", "%").replace(/ >\/dev\/null.*$/, "")], { encoding: "utf8" });
	assert.equal(seen, "/opt/a b/node|/x/100%/it's.js|server|jalan|");

	const path = process.env.PATH;
	process.env.PATH = `${bin}:${path}`;
	try {
		const mine = "# punyaku\n0 3 * * * /usr/bin/cadangkan 50\\%  \n\n@reboot /usr/bin/lain\n";
		writeFileSync(store, mine);
		assert.equal(crontab(line), true);
		assert.equal(crontab(cronLine(["/lain"])), true);
		assert.equal(readFileSync(store, "utf8"), `${mine}${cronLine(["/lain"])}\n`);
		assert.equal(keeper().keeper, "cron");
		assert.equal(crontab(null), true);
		assert.equal(readFileSync(store, "utf8"), mine);
		assert.equal(keeper().keeper, "none");
		// Belum pernah punya crontab.
		rmSync(store);
		assert.equal(crontab(line), true);
		assert.equal(readFileSync(store, "utf8"), `${line}\n`);
		// Akun yang tidak boleh memakai cron: tidak ada yang ditulis.
		writeFileSync(join(bin, "crontab"), "#!/bin/sh\necho 'You (budi) are not allowed to use this program' >&2\nexit 1\n");
		assert.equal(crontab(line), null);
	} finally {
		process.env.PATH = path;
	}
});

test("environment shell: PATH dari berkas shell ikut, sisa sesi SSH tidak, dan shell yang macet tidak menahan layanan", async () => {
	const home = join(root, "shell");
	mkdirSync(home);
	const shell = join(root, "shellku");
	const rc = join(home, "rc");
	// Seperti bash: berkas shell dibaca dulu dan boleh mencetak apa saja, lalu perintahnya dijalankan.
	writeFileSync(shell, `#!/bin/sh\n[ "$1" = -ilc ] || exit 9\n. "${rc}"\neval "$2"\n`);
	chmodSync(shell, 0o755);
	const env = { PATH: "/usr/bin:/bin", HOME: home, SSH_CONNECTION: "1.2.3.4 1 5.6.7.8 22", TMUX: "x", XDG_RUNTIME_DIR: "/run/user/7" };
	writeFileSync(rc, `echo "Selamat datang!"\nexport PATH="$HOME/.nvm/bin:$PATH" KUNCIKU='baris satu\nbaris "dua"' HOME=/salah XDG_RUNTIME_DIR=/salah SSH_AUTH_SOCK=/x\n`);
	const got = await loginEnvironment({ shell, env });
	assert.equal(got!.PATH, `${home}/.nvm/bin:/usr/bin:/bin`);
	assert.equal(got!.KUNCIKU, 'baris satu\nbaris "dua"');
	for (const k of ["HOME", "XDG_RUNTIME_DIR", "SSH_CONNECTION", "SSH_AUTH_SOCK", "TMUX", "PWD", "SHLVL", "_", "TERM", "NODE_OPTIONS", "GRIPHUB_LAYANAN"]) assert.ok(!(k in got!), k);

	const stray = join(root, "tertinggal");
	writeFileSync(rc, `(sleep 1.2; touch "${stray}") &\nsleep 30\n`);
	const at = performance.now();
	assert.equal(await loginEnvironment({ shell, env, ms: 400 }), null);
	assert.ok(performance.now() - at < 1_000);
	await new Promise((r) => setTimeout(r, 1_300));
	assert.ok(!existsSync(stray), "program yang dinyalakan berkas shell ikut dihentikan");
	writeFileSync(rc, "exit 3\n");
	assert.equal(await loginEnvironment({ shell, env }), null);
	assert.equal(await loginEnvironment({ shell: "/usr/sbin/nologin", env }), null);
	assert.equal(await loginEnvironment({ shell: "/tidak/ada", env }), null);
	if (existsSync("/bin/bash")) {
		// Seperti bawaan Ubuntu dan Debian: `.profile` membaca `.bashrc`, dan `.bashrc` berhenti bila tidak interaktif.
		writeFileSync(join(home, ".profile"), '[ -n "$BASH_VERSION" ] && . "$HOME/.bashrc"\n');
		writeFileSync(join(home, ".bashrc"), 'case $- in *i*) ;; *) return ;; esac\nexport DARI_BASHRC=ya\n');
		assert.equal((await loginEnvironment({ shell: "/bin/bash", env }))?.DARI_BASHRC, "ya");
	}
});
