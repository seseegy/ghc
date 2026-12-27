/**
 * Perintah `griphub backup` dan `griphub restore`.
 *
 * - `griphub backup [--out <file>] [--with-checkpoints] [--with-keys] [--encrypt] [--mask-secrets] [--to <user@host>] [--github <owner/repo>] [--json]`
 * - `griphub restore <file>|--last [--dry-run] [--overwrite] [--json]`
 *
 * Passphrase selalu ditanyakan di kolom tersembunyi, tidak pernah lewat argumen perintah.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { BackupError, createBackup, dataPaths, isBackupEncrypted, restoreBackup, restoreLastSnapshot } from "@griphub-code/core";
import { bytes } from "./format.ts";
import { readSecret } from "./terminal.ts";
import { type Lang, TEXT } from "./text.ts";

const HELP_ID = `Pemakaian:
  griphub backup [--out <berkas>] [--with-checkpoints] [--with-keys] [--encrypt] [--mask-secrets] [--to <user@host>] [--github <owner/repo>] [--json]
  griphub restore <berkas>|--last [--dry-run] [--overwrite] [--json]`;

const HELP_EN = `Usage:
  griphub backup [--out <file>] [--with-checkpoints] [--with-keys] [--encrypt] [--mask-secrets] [--to <user@host>] [--github <owner/repo>] [--json]
  griphub restore <file>|--last [--dry-run] [--overwrite] [--json]`;

function valueOf(argv: string[], flag: string): string | undefined {
	const i = argv.indexOf(flag);
	if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
	const pref = `${flag}=`;
	return argv.find((a) => a.startsWith(pref))?.slice(pref.length);
}

async function askPassphrase(lang: Lang, confirm: boolean): Promise<string | null> {
	const first = await readSecret(lang === "id" ? "Passphrase cadangan: " : "Backup passphrase: ");
	if (!first) return null;
	if (confirm) {
		const second = await readSecret(lang === "id" ? "Ulangi passphrase: " : "Repeat passphrase: ");
		if (first !== second) {
			console.error(lang === "id" ? "Passphrase tidak cocok." : "Passphrases do not match.");
			return null;
		}
	}
	return first;
}

export async function backupCommand(argv: string[], lang: Lang, version: string): Promise<number> {
	if (argv.includes("--help") || argv.includes("-h")) {
		console.log(lang === "id" ? HELP_ID : HELP_EN);
		return 0;
	}
	const json = argv.includes("--json");
	const withKeys = argv.includes("--with-keys");
	const withCheckpoints = argv.includes("--with-checkpoints");
	const maskSecrets = argv.includes("--mask-secrets");
	const to = valueOf(argv, "--to");
	const github = valueOf(argv, "--github");
	const encrypt = withKeys || Boolean(github) || argv.includes("--encrypt");
	const outArg = valueOf(argv, "--out");

	let passphrase: string | undefined;
	if (encrypt) {
		const p = await askPassphrase(lang, true);
		if (!p) return 1;
		passphrase = p;
	}

	const tempOut = (to || github) && !outArg ? join(tmpdir(), `griphub-backup-${Date.now()}.tgz`) : undefined;
	try {
		const res = createBackup({
			dir: dataPaths().dir,
			appVersion: version,
			withCheckpoints,
			withKeys,
			encrypt,
			maskSecrets,
			secretLabel: (k) => TEXT[lang].secret[k],
			...(passphrase && { passphrase }),
			...((outArg ?? tempOut) && { out: outArg ?? tempOut }),
		});

		if (res.secrets.length && !encrypt && !maskSecrets && !json) {
			console.error(
				lang === "id"
					? `Perhatian: ditemukan ${res.secrets.length} berkas yang tampak memuat rahasia. Gunakan --mask-secrets untuk menyamarkan atau --encrypt untuk mengenkripsi.`
					: `Warning: found ${res.secrets.length} file(s) that appear to contain secrets. Use --mask-secrets to redact or --encrypt to encrypt.`,
			);
		}
		if (res.unscanned.length && !json) {
			console.error(
				lang === "id"
					? `Perhatian: ${res.unscanned.length} berkas tidak bisa dipindai rahasia: ${res.unscanned.join(", ")}`
					: `Warning: ${res.unscanned.length} file(s) could not be scanned for secrets: ${res.unscanned.join(", ")}`,
			);
		}

		if (to) {
			// Kirim cadangan lewat SSH lalu jalankan restore di server tujuan.
			if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+(?::\d+)?$|^[A-Za-z0-9._-]+$/.test(to)) {
				console.error(lang === "id" ? "Tujuan SSH tidak valid." : "Invalid SSH target.");
				return 2;
			}
			const data = readFileSync(res.file);
			const remote = `set -e; f=$(mktemp); trap 'rm -f "$f"' EXIT; cat > "$f"; griphub restore "$f"`;
			const sent = spawnSync("ssh", [to, remote], { input: data, stdio: ["pipe", "inherit", "inherit"] });
			if (sent.status !== 0) return sent.status ?? 1;
		}

		if (github) {
			if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(github)) {
				console.error(lang === "id" ? "Format repo harus owner/repo." : "Repository must be owner/repo.");
				return 2;
			}
			const content = readFileSync(res.file).toString("base64");
			const remotePath = `backups/${basename(res.file)}.b64`;
			const api = spawnSync("gh", ["api", "-X", "PUT", `repos/${github}/contents/${remotePath}`, "-f", `message=backup ${res.manifest.createdAt}`, "-f", `content=${content}`], {
				stdio: ["ignore", "pipe", "pipe"],
				encoding: "utf8",
			});
			if (api.status !== 0) {
				console.error(api.stderr || (lang === "id" ? "Gagal mengirim cadangan ke GitHub." : "Failed to upload backup to GitHub."));
				return api.status ?? 1;
			}
		}

		if (json) {
			console.log(JSON.stringify({ file: to || github ? null : res.file, size: res.size, files: res.manifest.files.length, encrypted: res.manifest.encrypted, withKeys: res.manifest.withKeys, secrets: res.secrets, unscanned: res.unscanned, ...(to && { to }), ...(github && { github }) }));
		} else {
			console.log(
				lang === "id"
					? `Cadangan tersimpan: ${to ? `${to} (terkirim lewat SSH)` : github ? `github:${github}` : res.file} (${res.manifest.files.length} berkas, ${bytes(res.size)}${res.manifest.encrypted ? ", terenkripsi" : ""}).`
					: `Backup saved: ${to ? `${to} (sent via SSH)` : github ? `github:${github}` : res.file} (${res.manifest.files.length} files, ${bytes(res.size)}${res.manifest.encrypted ? ", encrypted" : ""}).`,
			);
		}
		return 0;
	} catch (e) {
		if (e instanceof BackupError) {
			console.error(e.message);
			return 1;
		}
		throw e;
	} finally {
		if (tempOut && existsSync(tempOut)) rmSync(tempOut, { force: true });
	}
}

export async function restoreCommand(argv: string[], lang: Lang): Promise<number> {
	if (argv.includes("--help") || argv.includes("-h")) {
		console.log(lang === "id" ? HELP_ID : HELP_EN);
		return 0;
	}
	const json = argv.includes("--json");
	const last = argv.includes("--last");
	const dryRun = argv.includes("--dry-run");
	const overwrite = argv.includes("--overwrite");
	const fileArg = argv.find((a) => !a.startsWith("-"));
	if (!last && !fileArg) {
		console.error(lang === "id" ? HELP_ID : HELP_EN);
		return 2;
	}

	try {
		let targetFile = fileArg;
		let passphrase: string | undefined;
		if (!last && targetFile && existsSync(targetFile) && isBackupEncrypted(targetFile)) {
			const p = await askPassphrase(lang, false);
			if (!p) return 1;
			passphrase = p;
		}
		const opts = { dir: dataPaths().dir, dryRun, overwrite, ...(passphrase && { passphrase }) };
		const result = last ? restoreLastSnapshot(opts) : { file: targetFile!, plan: restoreBackup(targetFile!, opts) };
		const { plan, file } = result;
		if (json) {
			console.log(JSON.stringify({ file, dryRun, ...plan }));
		} else {
			const label = dryRun ? (lang === "id" ? "Pratinjau pemulihan" : "Restore preview") : lang === "id" ? "Pulih selesai" : "Restore done";
			console.log(
				`${label}: ${file}\n  ${lang === "id" ? "Ditambah" : "Added"}: ${plan.added.length} · ${lang === "id" ? "Dilewati" : "Skipped"}: ${plan.skipped.length} · ${lang === "id" ? "Bentrok" : "Conflicts"}: ${plan.conflicts.length}${plan.overwritten.length ? ` · ${lang === "id" ? "Ditulis ulang" : "Overwritten"}: ${plan.overwritten.length}` : ""}`,
			);
			if (plan.conflicts.length) {
				console.log(lang === "id" ? `  Berkas bentrok (pakai --overwrite untuk mengganti): ${plan.conflicts.join(", ")}` : `  Conflicting files (use --overwrite to replace): ${plan.conflicts.join(", ")}`);
			}
		}
		return 0;
	} catch (e) {
		if (e instanceof BackupError) {
			console.error(e.message);
			return 1;
		}
		throw e;
	}
}
