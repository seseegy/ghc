import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { autoSnapshot, createBackup, restoreBackup, restoreLastSnapshot } from "@griphub-code/core";
import { BIN } from "./fixtures/griphub.ts";

function makeTmp(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

test("Tahap 4 (#12): restore --last mengganti berkas & chat rusak, menyimpan cadangan keadaan sekarang, dan memisahkan skippedChats", () => {
	const dir = makeTmp("ghc-r12-");
	const otherOut = join(makeTmp("ghc-r12-out-"), "bak.tgz");
	try {
		mkdirSync(join(dir, "agent/sessions/p1"), { recursive: true });
		const goodSettings = JSON.stringify({ version: 1, data: { theme: "dark" } });
		const goodChat = '{"type":"session","id":"c1","cwd":"/proj"}\n';
		writeFileSync(join(dir, "settings.json"), goodSettings);
		writeFileSync(join(dir, "agent/sessions/p1/c1.jsonl"), goodChat);
		autoSnapshot(dir, "0.5.2");
		createBackup({ dir, out: otherOut, appVersion: "0.5.2" });

		// Rusak settings dan chat.
		writeFileSync(join(dir, "settings.json"), "{rusak");
		writeFileSync(join(dir, "agent/sessions/p1/c1.jsonl"), "korup\n");

		// Merge biasa melaporkan chat berbeda terpisah dari yang sama persis.
		const merged = restoreBackup(otherOut, { dir, dryRun: true });
		assert.deepEqual(merged.skippedChats, ["agent/sessions/p1/c1.jsonl"]);
		assert.deepEqual(merged.skippedSame, []);

		// restoreLastSnapshot memulihkan keduanya dan menyimpan cadangan pre-restore.
		const restored = restoreLastSnapshot({ dir, overwrite: true, replaceChats: true });
		assert.ok(restored.safetyBackup && existsSync(restored.safetyBackup));
		assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), goodSettings);
		assert.equal(readFileSync(join(dir, "agent/sessions/p1/c1.jsonl"), "utf8"), goodChat);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("Tahap 4 (#13): backup --github memakai stdin (--input -) dan menolak repo publik", () => {
	const dataDir = makeTmp("ghc-r13-data-");
	const binDir = makeTmp("ghc-r13-bin-");
	const logFile = join(binDir, "gh.log");
	try {
		mkdirSync(join(dataDir, "memory"), { recursive: true });
		// Buat berkas > 150 KB agar melewati batas argumen Linux 128 KB (E2BIG).
		writeFileSync(join(dataDir, "memory/big.md"), "x".repeat(180_000));

		const fakeGh = join(binDir, "gh");
		writeFileSync(
			fakeGh,
			`#!/usr/bin/env bash
set -e
if [[ "$*" == *"--jq .private"* ]]; then
  echo "$FAKE_PRIVATE"
  exit 0
fi
cat > "${logFile}"
echo "$@" > "${logFile}.args"
exit 0
`,
		);
		chmodSync(fakeGh, 0o755);

		const envPub = { ...process.env, GRIPHUB_DATA_DIR: dataDir, PATH: `${binDir}:${process.env.PATH}`, FAKE_PRIVATE: "false" };
		const pub = spawnSync(process.execPath, [BIN, "backup", "--github", "seseegy/public-repo"], {
			env: envPub,
			input: "passphrase-uji\npassphrase-uji\n",
			encoding: "utf8",
		});
		assert.notEqual(pub.status, 0, "repo publik harus ditolak");

		const envPriv = { ...envPub, FAKE_PRIVATE: "true" };
		const priv = spawnSync(process.execPath, [BIN, "backup", "--github", "seseegy/private-repo"], {
			env: envPriv,
			input: "passphrase-uji\npassphrase-uji\n",
			encoding: "utf8",
		});
		assert.equal(priv.status, 0, `upload repo privat harus sukses: ${priv.stderr}`);
		const args = readFileSync(`${logFile}.args`, "utf8");
		assert.ok(args.includes("--input -"), `harus memakai --input -, bukan argumen konten: ${args}`);
		assert.ok(readFileSync(logFile, "utf8").includes('"content"'));
	} finally {
		rmSync(dataDir, { recursive: true, force: true });
		rmSync(binDir, { recursive: true, force: true });
	}
});

test("Tahap 4 (#15): pesan biasa dimulai dengan backup/restore tidak dibajak sebagai perintah CLI", () => {
	const proj = makeTmp("ghc-r15-");
	try {
		const res = spawnSync(process.execPath, [BIN, "restore", "the", "deleted", "login", "function", "--help"], {
			cwd: proj,
			encoding: "utf8",
		});
		// Karena bukan perintah restore (kata kedua bukan opsi/.tgz/berkas ada), harus masuk ke parse/help biasa, bukan crash ENOENT.
		assert.equal(res.status, 0, `tidak boleh crash: ${res.stderr}`);
		assert.doesNotMatch(res.stderr, /ENOENT/);

		const badFile = spawnSync(process.execPath, [BIN, "restore", "tidak-ada-arsip.tgz"], {
			cwd: proj,
			encoding: "utf8",
		});
		assert.notEqual(badFile.status, 0);
		assert.doesNotMatch(badFile.stderr, /at Object\./, "berkas hilang tidak boleh mencetak stack trace");
	} finally {
		rmSync(proj, { recursive: true, force: true });
	}
});

test("Tahap 4 (#14): backup --to memisahkan salin berkas dari restore (ssh -t) dan menolak passphrase kosong", () => {
	const dataDir = makeTmp("ghc-r14-data-");
	const binDir = makeTmp("ghc-r14-bin-");
	const logFile = join(binDir, "ssh.log");
	try {
		writeFileSync(join(dataDir, "settings.json"), '{"version":1,"data":{}}');
		const fakeSsh = join(binDir, "ssh");
		writeFileSync(
			fakeSsh,
			`#!/usr/bin/env bash
set -e
if [[ "$1" == "-t" ]]; then
  echo "RUN:$*" >> "${logFile}"
  exit 0
fi
cat > /dev/null
echo "COPY:$*" >> "${logFile}"
echo "/tmp/remote-backup.tgz"
`,
		);
		chmodSync(fakeSsh, 0o755);

		const env = { ...process.env, GRIPHUB_DATA_DIR: dataDir, PATH: `${binDir}:${process.env.PATH}` };
		const empty = spawnSync(process.execPath, [BIN, "backup", "--encrypt"], { env, input: "\n", encoding: "utf8" });
		assert.notEqual(empty.status, 0);
		assert.match(empty.stderr, /passphrase/i);

		const ok = spawnSync(process.execPath, [BIN, "backup", "--encrypt", "--to", "user@example.test"], {
			env,
			input: "rahasia-panjang-123\n",
			encoding: "utf8",
		});
		assert.equal(ok.status, 0, `ssh 2 tahap harus sukses: ${ok.stderr}`);
		const log = readFileSync(logFile, "utf8");
		assert.match(log, /COPY:/);
		assert.match(log, /RUN:-t user@example\.test/);
		assert.ok(!log.includes("rahasia-panjang-123"), "passphrase tidak boleh masuk argumen/log");
	} finally {
		rmSync(dataDir, { recursive: true, force: true });
		rmSync(binDir, { recursive: true, force: true });
	}
});
