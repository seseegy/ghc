/** Potongan 1.5: riwayat contoh menghasilkan pesan yang sama setiap kali, dan sama dengan yang mengalir langsung. */

import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { block } from "@griphub-code/link/hp";
import { BerkasChat } from "../src/berkas.ts";
import { drawBranch, Gambar, tail } from "../src/tampil.ts";

const file = (name: string) => new URL(`../../../test/fixtures/hp/${name}`, import.meta.url);
const read = (path: string) => {
	const b = new BerkasChat(path);
	b.read();
	return b;
};
const lines = (path: string, lang: "id" | "en") => drawBranch(read(path).branch(), new Gambar(lang, "/home/kamu/toko")).map((x) => JSON.stringify(x));

describe("isi berkas chat menjadi pesan", () => {
	for (const lang of ["id", "en"] as const) {
		test(`riwayat contoh selalu menghasilkan pesan yang sama (${lang})`, () => {
			const got = lines(file("riwayat.jsonl").pathname, lang);
			// GRIPHUB_TULIS_CONTOH=1 menulis ulang contohnya; selisihnya ditinjau di git.
			if (process.env.GRIPHUB_TULIS_CONTOH) writeFileSync(file(`riwayat.${lang}.jsonl`), `${got.join("\n")}\n`);
			assert.deepEqual(got, readFileSync(file(`riwayat.${lang}.jsonl`), "utf8").trim().split("\n"));
			assert.deepEqual(lines(file("riwayat.jsonl").pathname, lang), got);
			for (const l of got) for (const b of JSON.parse(l).v) assert.deepEqual(block(b, ""), b, l);
		});
	}

	test("yang tidak boleh sampai ke HP memang tidak ada di sana", () => {
		const all = lines(file("riwayat.jsonl").pathname, "id").join("\n");
		for (const no of ["isi rahasia lampiran", "isi berkas yang panjang", "Tombol", "ditinggalkan", "aGFsbzEy", "Steps saved", "Background job"]) assert.ok(!all.includes(no), no);
	});

	test("dibaca bertahap, juga dengan baris yang terpotong di tengah huruf, hasilnya sama", () => {
		const dir = mkdtempSync(join(tmpdir(), "ghc-berkas-"));
		try {
			const whole = readFileSync(file("riwayat.jsonl"));
			const path = join(dir, "a.jsonl");
			writeFileSync(path, "");
			const b = new BerkasChat(path);
			let n = 0;
			for (let i = 0; i < whole.length; i += 777) {
				appendFileSync(path, whole.subarray(i, i + 777));
				const r = b.read();
				assert.equal(r.reset, false);
				n += r.added.length;
			}
			assert.equal(n, whole.toString().trim().split("\n").length - 1);
			assert.deepEqual(b.branch().map((e) => e.id), read(file("riwayat.jsonl").pathname).branch().map((e) => e.id));
			assert.equal(b.name(), "Ekspor CSV");
			// Ditulis ulang lebih pendek: yang lama tidak berlaku.
			writeFileSync(path, whole.toString().split("\n").slice(0, 4).join("\n") + "\n{rusak\n");
			assert.deepEqual([b.read().reset, b.branch().length], [true, 3]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("keluaran panjang dipotong di batas baris", () => {
		assert.deepEqual(tail("abc", 10), { text: "abc", more: false });
		assert.deepEqual(tail(`${"x".repeat(50)}\nakhir satu\nakhir dua`, 22), { text: "akhir satu\nakhir dua", more: true });
		assert.equal(tail("😀".repeat(20), 5).text.includes("\ufffd"), false);
	});
});
