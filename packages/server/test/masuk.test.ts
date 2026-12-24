/** Kotak masuk: yang sudah dinyatakan tersimpan selamat, dan `ref` yang sama dikenali 30 hari (potongan 1.9). */

import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { KotakMasuk } from "../src/masuk.ts";

const root = mkdtempSync(join(tmpdir(), "ghc-masuk-"));
after(() => rmSync(root, { recursive: true, force: true }));
const DAY = 24 * 3_600_000;

test("tahap, urutan, dan isi bertahan setelah dibuka lagi; tulisan yang sudah dibaca dibuang", () => {
	const dir = join(root, "a");
	const k = new KotakMasuk(dir);
	k.add({ ref: "p1", text: "rahasia satu", how: "steer", device: "d_1" });
	k.add({ ref: "p2", text: "dua\n\"baris\"", how: "queue", images: [{ sha: "a", mime: "image/png" }] });
	k.add({ ref: "p3", text: "tiga", how: "steer" });
	assert.equal(statSync(k.file).mode & 0o777, 0o600);
	k.stage("p1", "read", "e1");
	k.stage("p3", "returned");
	const again = new KotakMasuk(dir);
	assert.deepEqual([again.get("p1"), again.get("p2"), again.get("p3"), again.get("p4")], [{ stage: "read", e: "e1" }, { stage: "saved" }, { stage: "returned" }, null]);
	assert.deepEqual(again.unread().map((m) => [m.ref, m.text, m.how, m.images?.length]), [["p2", "dua\n\"baris\"", "queue", 1]]);
	assert.ok(!readFileSync(k.file, "utf8").includes("rahasia satu"), "dibuang saat dibuka lagi");
	// Dikirim lagi setelah dikembalikan: menunggu lagi, di belakang.
	again.add({ ref: "p3", text: "tiga", how: "steer" });
	assert.deepEqual(new KotakMasuk(dir).unread().map((m) => m.ref), ["p2", "p3"]);
});

test("baris yang terpotong saat listrik padam tidak merusak yang sebelum dan sesudahnya", () => {
	const dir = join(root, "b");
	const k = new KotakMasuk(dir);
	k.add({ ref: "p1", text: "satu", how: "steer" });
	const whole = readFileSync(k.file);
	for (const cut of [1, 5, whole.length - 1]) {
		writeFileSync(k.file, Buffer.concat([whole, whole.subarray(0, cut)]));
		const x = new KotakMasuk(dir);
		assert.deepEqual(x.unread().map((m) => m.ref), ["p1"]);
		x.add({ ref: "p2", text: "dua", how: "steer" });
		assert.deepEqual(new KotakMasuk(dir).unread().map((m) => m.ref), ["p1", "p2"], `terpotong di ${cut}`);
	}
});

test("ref yang sudah lewat 30 hari dilupakan, yang belum dibaca tidak pernah", () => {
	const dir = join(root, "c");
	const k = new KotakMasuk(dir);
	k.add({ ref: "lama", text: "x", how: "steer" }, Date.now() - 31 * DAY);
	k.add({ ref: "tunggu", text: "y", how: "steer" }, Date.now() - 90 * DAY);
	k.add({ ref: "baru", text: "z", how: "steer" }, Date.now() - 29 * DAY);
	k.stage("lama", "read");
	k.stage("baru", "read");
	assert.deepEqual(new KotakMasuk(dir).refs(), ["tunggu", "baru"]);
	appendFileSync(k.file, "[1,2]\n{\"ref\":3}\nnull\n");
	assert.equal(new KotakMasuk(dir).refs().length, 2);
});
