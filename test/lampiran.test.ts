/** Lampiran dari HP tanpa batas ukuran dan jumlah: potongan ke disk, dilanjutkan setelah putus, dan disebut bila disknya tidak muat. */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { Unggahan } from "../packages/server/src/unggahan.ts";
import { LIMITS } from "../packages/link/src/hp/versi.ts";
import { Rumah } from "./fixtures/layanan.ts";
import { png } from "./fixtures/png.ts";
import { conversation } from "./fixtures/scenario.ts";

const CHUNK = LIMITS.blobChunk;
const sidik = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const folder = (t: TestContext) => {
	const dir = mkdtempSync(join(tmpdir(), "lampiran-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
};
const piece = (b: Buffer, sha: string, i: number) => ({ sha, size: b.length, i, n: Math.ceil(b.length / CHUNK), data: b.subarray(i * CHUNK, (i + 1) * CHUNK).toString("base64") });

test("80 MB tersimpan utuh tanpa menahan isinya di memori, dan dilanjutkan dari potongan yang kurang", async (t) => {
	const dir = folder(t);
	const u = new Unggahan(dir);
	const big = randomBytes(80 * 1024 * 1024);
	const sha = sidik(big);
	const n = Math.ceil(big.length / CHUNK);
	for (let i = 0; i < n - 5; i++) assert.deepEqual(await u.put(piece(big, sha, i)), { have: false, next: i + 1 });
	// HP menyambung lagi dan mulai dari awal: diberi tahu mana yang masih kurang.
	assert.deepEqual(await u.put(piece(big, sha, 0)), { have: false, next: n - 5 });
	for (let i = n - 5; i < n; i++) await u.put(piece(big, sha, i));
	assert.deepEqual(readdirSync(dir), [sha]);
	assert.equal(statSync(join(dir, sha)).size, big.length);
	assert.ok(readFileSync(join(dir, sha)).equals(big));
	assert.deepEqual(await u.put(piece(big, sha, 0)), { have: true });
});

test("yang rusak, tidak muat, atau ditinggalkan tidak meninggalkan sisa", async (t) => {
	const dir = folder(t);
	const data = randomBytes(CHUNK + 10);
	const u = new Unggahan(dir);
	const wrong = "a".repeat(64);
	await u.put(piece(data, wrong, 0));
	await assert.rejects(u.put(piece(data, wrong, 1)), { code: "bad_message" });
	assert.deepEqual(readdirSync(dir), []);
	await assert.rejects(u.put({ ...piece(data, wrong, 0), data: "AAAA" }), { code: "bad_message" });

	const full = new Unggahan(dir, () => 100 * 1024 * 1024);
	await assert.rejects(full.put(piece(data, sidik(data), 0)), (e: any) => e.code === "disk" && /512\.0 KB|512 KB|0\.5 MB/.test(e.say("id")) && /Kosongkan ruang/.test(e.say("id")));

	await u.put(piece(data, sidik(data), 0));
	u.prune(7);
	assert.equal(readdirSync(dir).length, 1, "yang sedang berjalan dibiarkan");
	u.prune(7, Date.now() + 7 * 3_600_000);
	assert.deepEqual(readdirSync(dir), []);
	await u.put(piece(data, sidik(data), 0));
	new Unggahan(dir).prune(7);
	assert.deepEqual(readdirSync(dir), [], "sisa dari layanan yang mati di tengah unggahan");
});

test("dua perangkat mengirim berkas yang sama bersamaan", async (t) => {
	const dir = folder(t);
	const u = new Unggahan(dir);
	const data = randomBytes(3 * CHUNK);
	const sha = sidik(data);
	const one = async () => {
		for (let i = 0; i < 3; i++) if ((await u.put(piece(data, sha, i))).have) break;
	};
	await Promise.all([one(), one(), one()]);
	assert.ok(readFileSync(join(dir, sha)).equals(data));
	assert.deepEqual(readdirSync(dir), [sha]);
});

test("tiga puluh berkas dan dua belas gambar dalam satu pesan, termasuk yang 25 MB, sampai ke agent", async (t) => {
	const r = await Rumah.start((c) => (conversation(c.body).rounds === 0 ? { tool: { name: "bash", arguments: { command: "echo ok" } } } : { text: "Diterima." }));
	t.after(() => r.stop());
	const k = await r.phone();
	const send = async (data: Buffer) => {
		const sha = sidik(data);
		for (let i = 0; i < Math.ceil(data.length / CHUNK); i++) await k.request({ t: "blob.put", ...piece(data, sha, i) });
		return sha;
	};
	const images = [];
	// Byte sesudah akhir PNG tidak dibaca, tetapi membuat sidiknya berbeda.
	for (let i = 0; i < 12; i++) images.push({ sha: await send(Buffer.concat([png(), Buffer.from([i])])), mime: "image/png" as const });
	const files = [];
	for (let i = 0; i < 29; i++) {
		const d = Buffer.from(`isi berkas ${i}\n`);
		files.push({ sha: await send(d), name: `catatan-${i}.txt`, size: d.length });
	}
	const big = randomBytes(25 * 1024 * 1024);
	files.push({ sha: await send(big), name: "besar.zip", size: big.length });
	const c = await r.chat(k, { ref: "l1", text: "periksa semuanya", images, files });
	await r.quiet(k, c);
	const body = JSON.stringify(r.b.mock.calls[0]!.body);
	for (let i = 0; i < 29; i++) assert.ok(body.includes(`isi berkas ${i}\\n`), `berkas ${i}`);
	assert.match(body, /besar\.zip[^>]*size=\\"26214400\\"/);
	const path = /path=\\"([^"\\]*besar\.zip)\\"/.exec(body)![1]!;
	assert.ok(readFileSync(path).equals(big));
	assert.equal(body.match(/data:image\//g)!.length, 12);
	const user: any = c.view().find((x) => x.v[0]!.k === "user")!.v[0];
	assert.deepEqual([user.images.length, user.files.length], [12, 30]);
});
