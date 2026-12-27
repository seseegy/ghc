import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BackupError, createBackup, inspectAndVerifyArchive } from "@griphub-code/core";
import { readFileSync } from "node:fs";

function makeTmp(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

test("backup #5: berkas teks > 8 MB dipindai dan disamarkan sampai baris terakhir", () => {
	const src = makeTmp("ghc-bak5-");
	const out = join(makeTmp("ghc-bak5-out-"), "bak.tgz");
	try {
		mkdirSync(join(src, "agent/sessions/p1"), { recursive: true });
		const line = JSON.stringify({ type: "message", text: "a".repeat(1000) }) + "\n";
		const secret = `${"ghp"}_${"1234567890abcdefghijklmnopqrstuvwx9999"}`;
		const big = line.repeat(8500) + JSON.stringify({ type: "message", text: `token=${secret}` }) + "\n";
		assert.ok(Buffer.byteLength(big) > 8 * 1024 * 1024);
		writeFileSync(join(src, "agent/sessions/p1/big.jsonl"), big);

		const res = createBackup({ dir: src, out, appVersion: "0.5.2", maskSecrets: true });
		assert.ok(res.secrets.some((s) => s.path === "agent/sessions/p1/big.jsonl"), "rahasia di berkas > 8 MB harus terdeteksi");
		const { map } = inspectAndVerifyArchive(readFileSync(out));
		const archived = map.get("agent/sessions/p1/big.jsonl")!.toString("utf8");
		assert.ok(!archived.includes(secret), "rahasia di baris terakhir harus tersamarkan");
	} finally {
		rmSync(src, { recursive: true, force: true });
	}
});

test("backup #5: berkas biner yang tidak bisa dipindai dilaporkan dan menghentikan --mask-secrets", () => {
	const src = makeTmp("ghc-bak5b-");
	const out = join(makeTmp("ghc-bak5b-out-"), "bak.tgz");
	try {
		mkdirSync(join(src, "memory"), { recursive: true });
		writeFileSync(join(src, "memory/blob.bin"), Buffer.from([0x00, 0x01, 0x02, 0xff]));

		const res = createBackup({ dir: src, out, appVersion: "0.5.2" });
		assert.ok(res.unscanned.includes("memory/blob.bin"));

		assert.throws(
			() => createBackup({ dir: src, out, appVersion: "0.5.2", maskSecrets: true }),
			(e: unknown) => e instanceof BackupError && e.code === "unscanned_files" && e.message.includes("memory/blob.bin"),
		);
	} finally {
		rmSync(src, { recursive: true, force: true });
	}
});
