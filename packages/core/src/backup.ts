/**
 * Backup dan pulihkan data `griphub` (`~/.griphub-code`).
 *
 * Satu berkas `.tgz` berisi manifest (versi format, tanggal, daftar berkas, sha256) beserta riwayat chat, ingatan, dan
 * setelan. Kunci tidak pernah ikut secara bawaan; `--with-keys` wajib dienkripsi dengan `scrypt` + `AES-256-GCM`.
 * Restore selalu memverifikasi seluruh berkas dan sha256 sebelum menulis satu byte pun, dan menggabungkan tanpa menimpa.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { findSecrets, maskSecrets, type SecretKind } from "./secrets.ts";
import { atomicWrite, dataDir } from "./storage.ts";

export const BACKUP_FORMAT_VERSION = 1;
export const AUTO_SNAPSHOT_KEEP = 3;
const ENC_FORMAT = "griphub-backup-enc";
const MANIFEST_NAME = "manifest.json";

export interface BackupFileEntry {
	path: string;
	size: number;
	sha256: string;
}

export interface BackupManifest {
	formatVersion: number;
	appVersion: string;
	createdAt: string;
	encrypted: boolean;
	withKeys: boolean;
	withCheckpoints: boolean;
	files: BackupFileEntry[];
}

export interface BackupSecretHit {
	path: string;
	kinds: SecretKind[];
	count: number;
}

export interface BackupResult {
	file: string;
	manifest: BackupManifest;
	size: number;
	secrets: BackupSecretHit[];
	unscanned: string[];
}

export interface BackupOptions {
	dir?: string;
	out?: string;
	appVersion: string;
	withCheckpoints?: boolean;
	withKeys?: boolean;
	passphrase?: string;
	encrypt?: boolean;
	maskSecrets?: boolean;
	secretLabel?: (kind: SecretKind) => string;
	now?: Date;
}

export interface RestorePlan {
	manifest: BackupManifest;
	added: string[];
	skipped: string[];
	skippedSame: string[];
	skippedChats: string[];
	conflicts: string[];
	overwritten: string[];
}

export interface RestoreOptions {
	dir?: string;
	passphrase?: string;
	dryRun?: boolean;
	overwrite?: boolean;
	replaceChats?: boolean;
}

export class BackupError extends Error {
	readonly code: "bad_archive" | "newer_format" | "needs_passphrase" | "bad_passphrase" | "sha_mismatch" | "secrets_found" | "empty_keys" | "unsafe_path" | "no_snapshot" | "unscanned_files";
	readonly secrets?: BackupSecretHit[];
	readonly unscanned?: string[];
	constructor(code: BackupError["code"], message: string, secrets?: BackupSecretHit[], unscanned?: string[]) {
		super(message);
		this.name = "BackupError";
		this.code = code;
		if (secrets) this.secrets = secrets;
		if (unscanned) this.unscanned = unscanned;
	}
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

// --- arsip ustar tar sederhana (tanpa paket luar, sama di Linux & macOS) -----------------------------------------------

interface TarEntry {
	name: string;
	data: Buffer;
}

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
	const s = Math.max(0, Math.floor(value)).toString(8).padStart(length - 1, "0").slice(-(length - 1));
	buf.write(`${s}\0`, offset, length, "ascii");
}

function buildTar(entries: TarEntry[]): Buffer {
	const blocks: Buffer[] = [];
	for (const e of entries) {
		const nameBytes = Buffer.from(e.name, "utf8");
		let prefix = "";
		let name = e.name;
		if (nameBytes.length > 100) {
			const slash = e.name.lastIndexOf("/", 155);
			if (slash > 0 && Buffer.byteLength(e.name.slice(slash + 1)) <= 100 && Buffer.byteLength(e.name.slice(0, slash)) <= 155) {
				prefix = e.name.slice(0, slash);
				name = e.name.slice(slash + 1);
			} else {
				throw new BackupError("bad_archive", `path too long for archive: ${e.name}`);
			}
		}
		const h = Buffer.alloc(512, 0);
		h.write(name, 0, Math.min(100, Buffer.byteLength(name)), "utf8");
		writeOctal(h, 100, 8, 0o600);
		writeOctal(h, 108, 8, 0);
		writeOctal(h, 116, 8, 0);
		writeOctal(h, 124, 12, e.data.length);
		writeOctal(h, 136, 12, Math.floor(Date.now() / 1000));
		h.fill(0x20, 148, 156);
		h[156] = 0x30; // '0' regular file
		h.write("ustar\0", 257, 6, "ascii");
		h.write("00", 263, 2, "ascii");
		if (prefix) h.write(prefix, 345, Math.min(155, Buffer.byteLength(prefix)), "utf8");
		let sum = 0;
		for (let i = 0; i < 512; i++) sum += h[i]!;
		const chk = sum.toString(8).padStart(6, "0");
		h.write(`${chk}\0 `, 148, 8, "ascii");
		blocks.push(h);
		if (e.data.length > 0) {
			blocks.push(e.data);
			const rem = e.data.length % 512;
			if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
		}
	}
	blocks.push(Buffer.alloc(1024, 0));
	return Buffer.concat(blocks);
}

function readTar(raw: Buffer): TarEntry[] {
	const entries: TarEntry[] = [];
	let at = 0;
	while (at + 512 <= raw.length) {
		const h = raw.subarray(at, at + 512);
		at += 512;
		if (h.every((b) => b === 0)) break;
		const magic = h.subarray(257, 262).toString("ascii");
		if (magic !== "ustar") throw new BackupError("bad_archive", "invalid tar header");
		const storedSum = Number.parseInt(h.subarray(148, 156).toString("ascii").replace(/[\0 ]/g, ""), 8);
		let calcSum = 0;
		for (let i = 0; i < 512; i++) calcSum += i >= 148 && i < 156 ? 0x20 : h[i]!;
		if (!Number.isFinite(storedSum) || storedSum !== calcSum) throw new BackupError("bad_archive", "corrupt tar checksum");
		const rawName = h.subarray(0, 100).toString("utf8").split("\0")[0]!;
		const prefix = h.subarray(345, 500).toString("utf8").split("\0")[0]!;
		const name = prefix ? `${prefix}/${rawName}` : rawName;
		const sizeStr = h.subarray(124, 136).toString("ascii").replace(/[\0 ]/g, "");
		const size = sizeStr ? Number.parseInt(sizeStr, 8) : 0;
		if (!Number.isFinite(size) || size < 0 || at + size > raw.length) throw new BackupError("bad_archive", "truncated archive entry");
		const type = h[156];
		if (type === 0 || type === 0x30) entries.push({ name, data: Buffer.from(raw.subarray(at, at + size)) });
		at += Math.ceil(size / 512) * 512;
	}
	return entries;
}

// --- enkripsi scrypt + AES-256-GCM ------------------------------------------------------------------------------------

interface EncryptedEnvelope {
	format: typeof ENC_FORMAT;
	version: 1;
	salt: string;
	iv: string;
	tag: string;
	data: string;
}

function isEncryptedBytes(buf: Buffer): boolean {
	if (buf.length < 20 || buf[0] !== 0x7b) return false;
	try {
		const o = JSON.parse(buf.toString("utf8"));
		return o?.format === ENC_FORMAT;
	} catch {
		return false;
	}
}

function encryptBytes(plain: Buffer, passphrase: string): Buffer {
	const salt = randomBytes(16);
	const iv = randomBytes(12);
	const key = scryptSync(passphrase, salt, 32);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	const data = Buffer.concat([cipher.update(plain), cipher.final()]);
	const env: EncryptedEnvelope = {
		format: ENC_FORMAT,
		version: 1,
		salt: salt.toString("base64"),
		iv: iv.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
		data: data.toString("base64"),
	};
	return Buffer.from(`${JSON.stringify(env)}\n`, "utf8");
}

function decryptBytes(raw: Buffer, passphrase: string): Buffer {
	let env: EncryptedEnvelope;
	try {
		env = JSON.parse(raw.toString("utf8"));
	} catch {
		throw new BackupError("bad_archive", "invalid encrypted envelope");
	}
	if (env.format !== ENC_FORMAT || typeof env.salt !== "string" || typeof env.iv !== "string" || typeof env.tag !== "string" || typeof env.data !== "string") {
		throw new BackupError("bad_archive", "invalid encrypted envelope");
	}
	if (env.version > 1) throw new BackupError("newer_format", `backup encryption version ${env.version} is newer than supported (1)`);
	try {
		const key = scryptSync(passphrase, Buffer.from(env.salt, "base64"), 32);
		const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
		decipher.setAuthTag(Buffer.from(env.tag, "base64"));
		return Buffer.concat([decipher.update(Buffer.from(env.data, "base64")), decipher.final()]);
	} catch {
		throw new BackupError("bad_passphrase", "wrong passphrase or corrupted backup");
	}
}

// --- pengumpulan berkas -----------------------------------------------------------------------------------------------

const ROOT_FILES = ["settings.json", "permissions.json", "trust.json", "mcp.json", "mcp-allowed.json"];
const ROOT_DIRS = ["agent/sessions", "server/chat", "memory"];
const isKeyFile = (rel: string) => /^credentials(?:-[\w.-]+)?\.json$/.test(rel) || rel === "agent/auth.json";
const isSafeRel = (p: string): boolean => {
	if (!p || isAbsolute(p) || p.includes("\0") || p.includes("\\")) return false;
	const n = normalize(p);
	return n !== ".." && !n.startsWith(`..${sep}`) && !isAbsolute(n) && n !== ".";
};

function walkFiles(base: string, relDir: string, out: string[]): void {
	const full = join(base, relDir);
	if (!existsSync(full)) return;
	for (const entry of readdirSync(full, { withFileTypes: true })) {
		const rel = `${relDir}/${entry.name}`;
		if (entry.name.endsWith(".lock") || entry.name.endsWith(".tmp") || entry.name.includes(".tmp-")) continue;
		if (entry.isDirectory()) walkFiles(base, rel, out);
		else if (entry.isFile()) out.push(rel);
	}
}

export function collectBackupPaths(dir: string, o: { withCheckpoints?: boolean; withKeys?: boolean } = {}): string[] {
	const out: string[] = [];
	for (const f of ROOT_FILES) if (existsSync(join(dir, f)) && statSync(join(dir, f)).isFile()) out.push(f);
	for (const d of ROOT_DIRS) walkFiles(dir, d, out);
	if (o.withCheckpoints) walkFiles(dir, "checkpoints", out);
	if (o.withKeys) {
		for (const name of existsSync(dir) ? readdirSync(dir) : []) {
			if (isKeyFile(name) && statSync(join(dir, name)).isFile()) out.push(name);
		}
		if (existsSync(join(dir, "agent/auth.json")) && statSync(join(dir, "agent/auth.json")).isFile()) out.push("agent/auth.json");
	}
	return [...new Set(out)].filter((p) => (o.withKeys ? true : !isKeyFile(p))).sort();
}

export const defaultBackupName = (now = new Date()): string => {
	const wib = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
	return `griphub-backup-${wib}.tgz`;
};

const isTextExtension = (rel: string): boolean => /\.(?:json|jsonl|md|txt)$/i.test(rel);
const LARGE_TEXT_BYTES = 8 * 1024 * 1024;

function scanAndMaskBuffer(
	data: Buffer,
	rel: string,
	mask: boolean,
	secretLabel: (kind: SecretKind) => string,
): { data: Buffer; hit: BackupSecretHit | null } {
	if (data.length <= LARGE_TEXT_BYTES && !rel.toLowerCase().endsWith(".jsonl")) {
		const text = data.toString("utf8");
		const hits = findSecrets(text);
		if (hits.length === 0) return { data, hit: null };
		const kinds = [...new Set(hits.map((h) => h.kind))];
		const out = mask ? Buffer.from(maskSecrets(text, secretLabel, hits).text, "utf8") : data;
		return { data: out, hit: { path: rel, kinds, count: hits.length } };
	}

	// Pindai per baris agar berkas sesi besar (> 8 MB) tetap aman dan tidak melampaui batas panjang string.
	const kindSet = new Set<SecretKind>();
	let count = 0;
	let changed = false;
	const parts: Buffer[] = [];
	let start = 0;
	while (start < data.length) {
		const nl = data.indexOf(0x0a, start);
		const end = nl === -1 ? data.length : nl + 1;
		const lineBuf = data.subarray(start, end);
		const line = lineBuf.toString("utf8");
		const hits = findSecrets(line);
		if (hits.length > 0) {
			for (const h of hits) kindSet.add(h.kind);
			count += hits.length;
			if (mask) {
				parts.push(Buffer.from(maskSecrets(line, secretLabel, hits).text, "utf8"));
				changed = true;
			} else {
				parts.push(lineBuf);
			}
		} else if (mask) {
			parts.push(lineBuf);
		}
		start = end;
	}
	if (count === 0) return { data, hit: null };
	return { data: changed ? Buffer.concat(parts) : data, hit: { path: rel, kinds: [...kindSet], count } };
}

// --- backup -----------------------------------------------------------------------------------------------------------

export function createBackup(o: BackupOptions): BackupResult {
	const dir = resolve(o.dir ?? dataDir());
	const withKeys = o.withKeys === true;
	const encrypt = withKeys || o.encrypt === true;
	if (withKeys && !o.passphrase) throw new BackupError("empty_keys", "passphrase required when including keys");
	if (encrypt && !o.passphrase) throw new BackupError("needs_passphrase", "passphrase required for encrypted backup");

	const paths = collectBackupPaths(dir, { withCheckpoints: o.withCheckpoints === true, withKeys });
	const entries: TarEntry[] = [];
	const files: BackupFileEntry[] = [];
	const secrets: BackupSecretHit[] = [];
	const unscanned: string[] = [];
	const label = o.secretLabel ?? ((k: SecretKind) => `redacted:${k}`);

	for (const rel of paths) {
		let data: Buffer = readFileSync(join(dir, rel));
		if (!isKeyFile(rel)) {
			if (isTextExtension(rel) && !data.includes(0)) {
				const scanned = scanAndMaskBuffer(data, rel, o.maskSecrets === true, label);
				data = scanned.data;
				if (scanned.hit) secrets.push(scanned.hit);
			} else {
				unscanned.push(rel);
			}
		}
		entries.push({ name: rel, data });
		files.push({ path: rel, size: data.length, sha256: sha256(data) });
	}

	if (o.maskSecrets && unscanned.length > 0) {
		throw new BackupError("unscanned_files", `cannot mask secrets because files could not be scanned: ${unscanned.join(", ")}`, undefined, unscanned);
	}

	const manifest: BackupManifest = {
		formatVersion: BACKUP_FORMAT_VERSION,
		appVersion: o.appVersion,
		createdAt: (o.now ?? new Date()).toISOString(),
		encrypted: encrypt,
		withKeys,
		withCheckpoints: o.withCheckpoints === true,
		files,
	};
	entries.unshift({ name: MANIFEST_NAME, data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8") });

	const gz = gzipSync(buildTar(entries));
	const payload = encrypt ? encryptBytes(gz, o.passphrase!) : gz;
	const out = resolve(o.out ?? defaultBackupName(o.now));
	atomicWrite(out, payload, 0o600);
	return { file: out, manifest, size: payload.length, secrets, unscanned };
}

// --- snapshot otomatis sebelum update ---------------------------------------------------------------------------------

export function backupDirOf(dir = dataDir()): string {
	return join(dir, "backup");
}

export function listSnapshots(dir = dataDir()): string[] {
	const bd = backupDirOf(dir);
	if (!existsSync(bd)) return [];
	return readdirSync(bd)
		.filter((f) => /^snapshot-.*\.tgz$/.test(f))
		.sort()
		.map((f) => join(bd, f));
}

export function autoSnapshot(dir = dataDir(), appVersion: string, now = new Date()): BackupResult {
	const bd = backupDirOf(dir);
	mkdirSync(bd, { recursive: true, mode: 0o700 });
	const stamp = now.toISOString().replace(/[:.]/g, "-");
	const out = join(bd, `snapshot-${stamp}-${appVersion.replace(/[^\w.-]/g, "_")}.tgz`);
	const res = createBackup({ dir, out, appVersion, withCheckpoints: false, withKeys: false, now });
	const all = listSnapshots(dir);
	for (const old of all.slice(0, Math.max(0, all.length - AUTO_SNAPSHOT_KEEP))) rmSync(old, { force: true });
	return res;
}

// --- restore ----------------------------------------------------------------------------------------------------------

export function isBackupEncrypted(file: string): boolean {
	return isEncryptedBytes(readFileSync(file));
}

export function inspectAndVerifyArchive(raw: Buffer, passphrase?: string): { manifest: BackupManifest; map: Map<string, Buffer> } {
	let gz: Buffer;
	if (isEncryptedBytes(raw)) {
		if (!passphrase) throw new BackupError("needs_passphrase", "this backup is encrypted; passphrase required");
		gz = decryptBytes(raw, passphrase);
	} else {
		gz = raw;
	}
	let tar: Buffer;
	try {
		tar = gunzipSync(gz);
	} catch {
		throw new BackupError("bad_archive", "archive is corrupted or truncated");
	}
	const entries = readTar(tar);
	const map = new Map<string, Buffer>();
	for (const e of entries) {
		if (!isSafeRel(e.name)) throw new BackupError("unsafe_path", `unsafe path inside archive: ${e.name}`);
		map.set(e.name, e.data);
	}
	const mRaw = map.get(MANIFEST_NAME);
	if (!mRaw) throw new BackupError("bad_archive", "missing manifest.json");
	let manifest: BackupManifest;
	try {
		manifest = JSON.parse(mRaw.toString("utf8"));
	} catch {
		throw new BackupError("bad_archive", "invalid manifest.json");
	}
	if (typeof manifest?.formatVersion !== "number" || !Array.isArray(manifest.files)) throw new BackupError("bad_archive", "invalid manifest structure");
	if (manifest.formatVersion > BACKUP_FORMAT_VERSION) {
		throw new BackupError("newer_format", `backup format version ${manifest.formatVersion} is newer than supported (${BACKUP_FORMAT_VERSION})`);
	}
	for (const f of manifest.files) {
		if (!isSafeRel(f.path)) throw new BackupError("unsafe_path", `unsafe path in manifest: ${f.path}`);
		const data = map.get(f.path);
		if (!data) throw new BackupError("bad_archive", `missing file listed in manifest: ${f.path}`);
		if (data.length !== f.size || sha256(data) !== f.sha256) throw new BackupError("sha_mismatch", `checksum mismatch for ${f.path}`);
	}
	return { manifest, map };
}

export function restoreBackup(file: string, o: RestoreOptions = {}): RestorePlan {
	const dir = resolve(o.dir ?? dataDir());
	const full = resolve(file);
	if (!existsSync(full)) throw new BackupError("bad_archive", `backup file not found: ${file}`);
	const raw = readFileSync(full);
	const { manifest, map } = inspectAndVerifyArchive(raw, o.passphrase);
	const plan: RestorePlan = { manifest, added: [], skipped: [], skippedSame: [], skippedChats: [], conflicts: [], overwritten: [] };
	const writes: { target: string; data: Buffer }[] = [];

	for (const f of manifest.files) {
		const target = resolve(dir, f.path);
		const relCheck = relative(dir, target);
		if (relCheck.startsWith("..") || isAbsolute(relCheck)) throw new BackupError("unsafe_path", `path escapes data directory: ${f.path}`);
		const data = map.get(f.path)!;
		if (!existsSync(target)) {
			plan.added.push(f.path);
			writes.push({ target, data });
		} else {
			const now = readFileSync(target);
			const isChat = f.path.startsWith("agent/sessions/") || f.path.startsWith("server/chat/");
			if (now.equals(data)) {
				plan.skippedSame.push(f.path);
				plan.skipped.push(f.path);
			} else if (o.overwrite && (!isChat || o.replaceChats)) {
				plan.overwritten.push(f.path);
				writes.push({ target, data });
			} else if (isChat) {
				// Chat yang berbeda tidak pernah ditimpa diam-diam saat menggabungkan.
				plan.skippedChats.push(f.path);
				plan.skipped.push(f.path);
			} else {
				plan.conflicts.push(f.path);
			}
		}
	}

	if (!o.dryRun) {
		for (const w of writes) {
			mkdirSync(dirname(w.target), { recursive: true, mode: 0o700 });
			atomicWrite(w.target, w.data, 0o600);
		}
	}
	return plan;
}

export function restoreLastSnapshot(o: RestoreOptions & { fromDir?: string } = {}): { file: string; plan: RestorePlan; safetyBackup?: string } {
	const targetDir = resolve(o.dir ?? dataDir());
	const snaps = listSnapshots(o.fromDir ?? targetDir);
	const file = snaps.at(-1);
	if (!file) throw new BackupError("no_snapshot", "no snapshot found in backup directory");
	// Pratinjau & verifikasi arsip dulu sebelum membuat cadangan keadaan sekarang.
	const preview = restoreBackup(file, { ...o, dir: targetDir, dryRun: true });
	if (o.dryRun) return { file, plan: preview };
	let safetyBackup: string | undefined;
	if (o.overwrite && preview.overwritten.length > 0) {
		const bd = backupDirOf(targetDir);
		mkdirSync(bd, { recursive: true, mode: 0o700 });
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const safetyOut = join(bd, `pre-restore-${stamp}.tgz`);
		createBackup({ dir: targetDir, out: safetyOut, appVersion: preview.manifest.appVersion, withCheckpoints: false, withKeys: false });
		safetyBackup = safetyOut;
	}
	const plan = restoreBackup(file, { ...o, dir: targetDir });
	return { file, plan, ...(safetyBackup && { safetyBackup }) };
}
