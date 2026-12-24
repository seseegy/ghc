/** Jawaban, pikiran, dan langkah tampil selagi ditulis model, juga saat nomor letak dari router salah atau hilang. */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { Places } from "../packages/cli/src/agent/gateway.ts";
import type { MockReply } from "./fixtures/mock-router.ts";
import { call, withTui } from "./fixtures/tui.ts";

const LUNA = { model: "gpt-5.6-luna", columns: 80, rows: 40 };
const CERITA = Array.from({ length: 10 }, (_, i) => `Kalimat ke-${i} tentang isi server ini.`).join(" ");
const BERKAS = Array.from({ length: 30 }, (_, i) => `baris_${i} = ${i}`).join("\n");

/** Berapa keadaan berbeda yang sempat terlihat sampai [akhir] muncul. */
async function amati(u: { screen: () => Promise<string> }, hitung: (s: string) => number, akhir: (s: string) => boolean): Promise<number[]> {
	const lihat: number[] = [];
	for (const batas = Date.now() + 20_000; ; ) {
		const s = await u.screen();
		const n = hitung(s);
		if (n !== lihat.at(-1)) lihat.push(n);
		if (akhir(s)) return lihat;
		if (Date.now() > batas) throw new Error(`tidak selesai:\n${s}`);
		await new Promise((r) => setTimeout(r, 15));
	}
}

describe("mengalir", { concurrency: 4 }, () => {
	for (const indeks of [undefined, "hilang", "nol"] as const)
		test(`jawaban mengalir di layar, nomor letak ${indeks ?? "benar"}`, async () => {
			const balas: MockReply = { thinking: "**Memeriksa server**", text: CERITA, paceMs: 30, ...(indeks && { indeks }) };
			await withTui([[/cek/, [balas]]], LUNA, async (u) => {
				await u.say("cek");
				const n = await amati(u, (s) => (s.match(/Kalimat/g) ?? []).length, (s) => s.includes("ke-9"));
				assert.ok(n.length >= 6, `hanya ${n.join(", ")}`);
			});
		});

	test("berkas yang sedang ditulis terlihat baris demi baris sebelum dijalankan", async () => {
		await withTui([[/tulis/, [{ tool: call("write", { path: "contoh.py", content: BERKAS }), paceMs: 25 }, { text: "Beres." }]]], LUNA, async (u) => {
			await u.say("tulis");
			let ada = true;
			const n = await amati(
				u,
				(s) => {
					const m = [...s.matchAll(/baris_(\d+)/g)].at(-1);
					if (m) ada &&= !existsSync(join(u.bench.project, "contoh.py")) || s.includes("Beres.");
					return m ? Number(m[1]) : -1;
				},
				(s) => s.includes("Beres."),
			);
			assert.ok(n.filter((x) => x >= 0).length >= 5, `hanya ${n.join(", ")}`);
			assert.ok(existsSync(join(u.bench.project, "contoh.py")));
			// Setelah selesai tinggal satu baris ringkas.
			assert.ok(!(await u.screen()).includes("baris_29"));
		});
	});

	test("panggilan yang terputus di tengah tidak meninggalkan langkah", async () => {
		await withTui([[/tulis/, [{ tool: call("write", { path: "contoh.py", content: BERKAS }), paceMs: 25, cut: true }]]], LUNA, async (u) => {
			await u.say("tulis");
			await u.see("contoh.py");
			await u.see("Tidak ada koneksi ke router");
			assert.doesNotMatch(await u.screen(), /contoh\.py/);
		});
	});

	test("pikiran yang tiba sekaligus tetap digulirkan seluruhnya di tiga baris, lalu dilipat", async () => {
		const isi = Array.from({ length: 24 }, (_, i) => `Pertimbangan nomor ${i} tentang susunan berkas dan cara memeriksanya.`).join("\n");
		await withTui([[/timbang/, [{ thinking: isi, text: "Sudah kutimbang.", burst: true }]]], { model: "deepseek-v4.1-flash", columns: 80, rows: 40 }, async (u) => {
			await u.say("timbang");
			const tinggi = new Set<number>();
			const terlihat = new Set<string>();
			await amati(
				u,
				(s) => {
					const baris = s.split("\n").filter((l) => /^ {2}│/.test(l));
					if (baris.length) tinggi.add(baris.length);
					for (const m of s.matchAll(/nomor (\d+)/g)) terlihat.add(m[1]!);
					return terlihat.size;
				},
				(s) => /◆ Berpikir[^\n]*Ctrl\+O untuk lihat\s+Sudah kutimbang\./.test(s) && terlihat.size > 3,
			);
			assert.deepEqual([...tinggi], [3]);
			assert.ok(terlihat.size >= 20 && terlihat.has("23"), `hanya ${terlihat.size} baris yang sempat terlihat`);
		});
	});

	test("keluaran perintah terlihat selagi berjalan", async () => {
		await withTui([[/jalan/, [{ tool: call("bash", { command: "echo pertama; sleep 1.5; echo kedua" }) }, { text: "Beres." }]]], LUNA, async (u) => {
			await u.say("jalan");
			await u.see(/│ pertama/);
			await u.see("Beres.");
		});
	});
});

test("nomor letak yang benar tidak diubah, yang salah dibetulkan menurut id lalu jenisnya", () => {
	const p = new Places();
	const lewat = (e: any) => (p.fix(e), e.output_index);
	assert.equal(lewat({ type: "response.output_item.added", output_index: 0, item: { id: "a", type: "function_call" } }), 0);
	assert.equal(lewat({ type: "response.output_item.added", output_index: 1, item: { id: "b", type: "function_call" } }), 1);
	assert.equal(lewat({ type: "response.function_call_arguments.delta", output_index: 0, item_id: "a" }), 0);
	assert.equal(lewat({ type: "response.function_call_arguments.delta", item_id: "a" }), 0);
	assert.equal(lewat({ type: "response.function_call_arguments.delta" }), 1);
	assert.equal(lewat({ type: "response.output_item.done", output_index: 7, item: { id: "a", type: "function_call" } }), 0);
	assert.equal(lewat({ type: "response.output_item.added", item: { id: "c", type: "message" } }), 2);
	assert.equal(lewat({ type: "response.output_text.delta", output_index: 0, item_id: "c" }), 2);
	assert.equal(lewat({ type: "response.completed", response: {} }), undefined);
});
