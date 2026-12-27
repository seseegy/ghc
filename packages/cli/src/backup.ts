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
import { createInterface } from "node:readline/promises";
import { BackupError, createBackup, dataPaths, isBackupEncrypted, restoreBackup, restoreLastSnapshot } from "@griphub-code/core";
import { bytes } from "./format.ts";
import { readSecret } from "./terminal.ts";
import { type Lang, TEXT } from "./text.ts";

const HELP_ID = `Pemakaian:
  griphub backup [--out <berkas>] [--with-checkpoints] [--with-keys] [--encrypt] [--mask-secrets] [--to <user@host>] [--github <owner/repo>] [--json]
  griphub restore <berkas>|--last [--dry-run] [--overwrite] [--yes] [--json]`;

const HELP_EN = `Usage:
  griphub backup [--out <file>] [--with-checkpoints] [--with-keys] [--encrypt] [--mask-secrets] [--to <user@host>] [--github <owner/repo>] [--json]
  griphub restore <file>|--last [--dry-run] [--overwrite] [--yes] [--json]`;

function valueOf(argv: string[], flag: string): string | undefined {
	const i = argv.indexOf(flag);
	if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
	const pref = `${flag}=`;
	return argv.find((a) => a.startsWith(pref))?.slice(pref.length);
}

async function askPassphrase(lang: Lang, confirm: boolean): Promise<string | null> {
	const first = await readSecret(lang === "id" ? "Passphrase cadangan: " : "Backup passphrase: ");
	if (!first) {
		console.error(lang === "id" ? "Passphrase tidak boleh kosong." : "Passphrase cannot be empty.");
		return null;
	}
	if (confirm && process.stdin.isTTY) {
		const second = await readSecret(lang === "id" ? "Ulangi passphrase: " : "Repeat passphrase: ");
		if (first !== second) {
			console.error(lang === "id" ? "Passphrase tidak cocok." : "Passphrases do not match.");
			return null;
		}
	}
	return first;
}

async function confirmReplace(lang: Lang): Promise<boolean> {
	if (!process.stdin.isTTY) return false;
	const rl = createInterface({ input: process.stdin, output: process.stderr });
	try {
		const ans = (await rl.question(lang === "id" ? "Timpa berkas & chat yang berbeda dengan snapshot terakhir? (cadangan keadaan sekarang disimpan dulu) [y/N]: " : "Overwrite differing files & chats from latest snapshot? (current state backed up first) [y/N]: ")).trim().toLowerCase();
		return ans === "y" || ans === "ya" || ans === "yes";
	} finally {
		rl.close();
	}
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
			// Pisahkan pengiriman berkas dari pemulihan agar restore bisa membaca passphrase dari TTY (ssh -t).
			if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+(?::\d+)?$|^[A-Za-z0-9._-]+$/.test(to)) {
				console.error(lang === "id" ? "Tujuan SSH tidak valid." : "Invalid SSH target.");
				return 2;
			}
			const data = readFileSync(res.file);
			const copy = spawnSync("ssh", [to, `set -e; f=$(mktemp); cat > "$f"; printf '%s' "$f"`], {
				input: data,
				stdio: ["pipe", "pipe", "inherit"],
				encoding: "utf8",
			});
			if (copy.error) {
				console.error(copy.error.message);
				return 1;
			}
			if (copy.status !== 0) return copy.status ?? 1;
			const remoteFile = (copy.stdout ?? "").trim();
			if (!remoteFile || !/^\/[\w./-]+$/.test(remoteFile)) {
				console.error(lang === "id" ? "Gagal menyiapkan berkas sementara di server tujuan." : "Failed to prepare temporary file on remote server.");
				return 1;
			}
			const run = spawnSync("ssh", ["-t", to, `trap 'rm -f "${remoteFile}"' EXIT; griphub restore "${remoteFile}"`], {
				stdio: "inherit",
			});
			if (run.error) {
				console.error(run.error.message);
				return 1;
			}
			if (run.status !== 0) return run.status ?? 1;
		}

		if (github) {
			if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(github)) {
				console.error(lang === "id" ? "Format repo harus owner/repo." : "Repository must be owner/repo.");
				return 2;
			}
			const check = spawnSync("gh", ["api", `repos/${github}`, "--jq", ".private"], {
				stdio: ["ignore", "pipe", "pipe"],
				encoding: "utf8",
			});
			if (check.error) {
				console.error(check.error.message);
				return 1;
			}
			if (check.status !== 0) {
				console.error(check.stderr || (lang === "id" ? "Gagal memeriksa repo GitHub." : "Failed to verify GitHub repository."));
				return check.status ?? 1;
			}
			if ((check.stdout ?? "").trim() !== "true") {
				console.error(lang === "id" ? "Repo tujuan harus privat sebelum mengunggah cadangan." : "Target repository must be private before uploading backups.");
				return 1;
			}
			const content = readFileSync(res.file).toString("base64");
			const remotePath = `backups/${basename(res.file)}.b64`;
			const body = JSON.stringify({ message: `backup ${res.manifest.createdAt}`, content });
			// Kirim JSON lewat stdin agar tidak terkena batas panjang argumen OS (E2BIG).
			const api = spawnSync("gh", ["api", "--method", "PUT", `repos/${github}/contents/${remotePath}`, "--input", "-"], {
				input: body,
				stdio: ["pipe", "pipe", "pipe"],
				encoding: "utf8",
			});
			if (api.error) {
				console.error(api.error.message);
				return 1;
			}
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
	const yes = argv.includes("--yes") || argv.includes("-y");
	let overwrite = argv.includes("--overwrite");
	let replaceChats = false;
	const fileArg = argv.find((a) => !a.startsWith("-"));
	if (!last && !fileArg) {
		console.error(lang === "id" ? HELP_ID : HELP_EN);
		return 2;
	}

	try {
		let passphrase: string | undefined;
		if (!last && fileArg) {
			if (!existsSync(fileArg)) {
				console.error(lang === "id" ? `Berkas cadangan tidak ditemukan: ${fileArg}` : `Backup file not found: ${fileArg}`);
				return 1;
			}
			if (isBackupEncrypted(fileArg)) {
				const p = await askPassphrase(lang, false);
				if (!p) return 1;
				passphrase = p;
			}
		}
		if (last && !dryRun) {
			if (yes || overwrite || (await confirmReplace(lang))) {
				overwrite = true;
				replaceChats = true;
			}
		}
		const opts = { dir: dataPaths().dir, dryRun, overwrite, replaceChats, ...(passphrase && { passphrase }) };
		const result = last ? restoreLastSnapshot(opts) : { file: fileArg!, plan: restoreBackup(fileArg!, opts), safetyBackup: undefined };
		const { plan, file, safetyBackup } = result;
		const changed = plan.added.length + plan.overwritten.length;
		if (json) {
			console.log(JSON.stringify({ file, dryRun, ...(safetyBackup && { safetyBackup }), ...plan }));
		} else {
			const label = dryRun
				? (lang === "id" ? "Pratinjau pemulihan" : "Restore preview")
				: changed === 0
					? (lang === "id" ? "Tidak ada yang dipulihkan" : "Nothing restored")
					: lang === "id"
						? "Pulih selesai"
						: "Restore done";
			console.log(
				`${label}: ${file}\n  ${lang === "id" ? "Ditambah" : "Added"}: ${plan.added.length} · ${lang === "id" ? "Ditulis ulang" : "Overwritten"}: ${plan.overwritten.length} · ${lang === "id" ? "Sama persis" : "Identical"}: ${plan.skippedSame.length} · ${lang === "id" ? "Chat berbeda dilewati" : "Different chats skipped"}: ${plan.skippedChats.length} · ${lang === "id" ? "Bentrok" : "Conflicts"}: ${plan.conflicts.length}`,
			);
			if (safetyBackup) {
				console.log(lang === "id" ? `  Salinan keadaan sebelumnya: ${safetyBackup}` : `  Previous state backup: ${safetyBackup}`);
			}
			if (plan.conflicts.length) {
				console.log(lang === "id" ? `  Berkas bentrok (pakai --overwrite untuk mengganti): ${plan.conflicts.join(", ")}` : `  Conflicting files (use --overwrite to replace): ${plan.conflicts.join(", ")}`);
			}
			if (plan.skippedChats.length) {
				console.log(lang === "id" ? `  Chat berbeda yang dilewati: ${plan.skippedChats.join(", ")}` : `  Differing chats skipped: ${plan.skippedChats.join(", ")}`);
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
