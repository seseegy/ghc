/** Penyempurnaan Tahap 2 dari ujung ke ujung: kunci terbatas, jawaban yang putus, cari web, dan perintah baru. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { describe, test } from "node:test";
import { TEXT } from "../packages/cli/src/text.ts";
import { Completion, PromptEditor } from "../packages/cli/src/ui/editor.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import type { Bench } from "./fixtures/griphub.ts";
import { type MockCall, type MockReply } from "./fixtures/mock-router.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";
import { call, type Tui, withTui } from "./fixtures/tui.ts";

const denied = { error: { status: 403, body: { error: { message: "Model not allowed for this key" } } } };
const copied = async (u: Tui) => [...(await u.written()).matchAll(/\x1b\]52;c;([A-Za-z0-9+/=]*)\x07/g)].map((m) => Buffer.from(m[1]!, "base64").toString()).at(-1);
const user = (c: MockCall) => conversation(c.body).user;

describe("penyempurnaan", { concurrency: 3 }, () => {
	test("model yang dilarang untuk kunci ini dilewati, dan tidak dicoba lagi di pesan berikutnya", () => {
		const refused: string[] = [];
		return withTui({ reply: (c) => (c.model === "gpt-6.1-terra" ? (refused.push(user(c)), denied) : { text: "Bisa." }) }, {}, async (u) => {
			await u.say("tolong kerjakan satu");
			await u.see(/Bisa\.[\s\S]*✓ Selesai/);
			const all = await u.all();
			assert.match(all, /gpt-6\.1-terra tidak boleh dipakai kunci ini\. Pindah ke/);
			assert.doesNotMatch(all, /Kunci ditolak/);
			await u.say("tolong kerjakan dua");
			await u.see(/dua[\s\S]*Bisa\.[\s\S]*✓ Selesai/);
			assert.deepEqual(refused, ["tolong kerjakan satu"]);
		});
	});

	test("batas kunci sendiri tidak disebut saldo habis", () =>
		withTui({ reply: () => ({ error: { status: 403, body: { error: "Key credit limit reached" } } }) }, {}, async (u) => {
			await u.say("halo semua");
			await u.see(/Batas pemakaian kunci ini sudah tercapai/);
			assert.doesNotMatch(await u.screen(), /Saldo habis/);
		}));

	test("jawaban yang putus lalu diulang: isinya tidak ganda, dan yang sempat ditagih ikut dihitung", () => {
		let n = 0;
		return withTui({ reply: () => (++n === 1 ? { text: "Jawaban yang cukup panjang untuk terpotong.", cut: true } : { text: "Jawaban utuh." }) }, {}, async (u) => {
			// Router menagih yang sempat dijawab, walaupun sambungannya putus.
			const log = u.bench.mock.log;
			const push = log.push.bind(log);
			let added = false;
			log.push = (...rows: any[]) => {
				if (!added) {
					added = true;
					push({ ...rows[0], id: rows[0].id - 1_000, creditsCharged: 0.5, timestamp: new Date(Date.now() - 200).toISOString() });
				}
				return push(...rows);
			};
			await u.say("tolong jelaskan");
			await u.see(/Jawaban utuh\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(await u.all(), /cukup panjang/);
			await u.see(/sesi 0,51/);
		});
	});

	test("cari web pindah ke model lain bila yang pertama sedang gangguan", () => {
		const tried: string[] = [];
		const main = scripted([[/versi/, [{ tool: call("web_search", { query: "versi node" }) }, { text: "Node 24." }]]]);
		const reply = (c: MockCall, n: number): MockReply => {
			if (!Array.isArray(c.body.tools) || !c.body.tools.some((t: any) => t.type === "web_search")) return main(c);
			tried.push(c.model);
			return tried.length === 1 ? { error: { status: 429, body: { error: { message: "Model is out of quota" } } } } : { text: "Node 24 terbaru.", search: [{ url: "https://nodejs.org/en", title: "Node" }] };
		};
		return withTui({ reply: reply as any }, {}, async (u) => {
			await u.say("cek versi node");
			await u.see(/Mencari di web "versi node" · 1 sumber[\s\S]*✓ Selesai/);
			assert.equal(new Set(tried).size, 2);
		});
	});

	test("kegagalan web dijelaskan untuk pengguna, bukan kalimat untuk model", () =>
		withTui({ reply: scripted([[/web/, [{ tools: [call("web_search", { query: "x" }), call("web_fetch", { url: "https://nodejs.org/tidak-ada" })] }, { text: "Selesai." }]]]) }, {}, async (u) => {
			await u.say("web https://nodejs.org");
			await u.see(/✓ Selesai/);
			const all = await u.all();
			assert.match(all, /Pencarian tidak berhasil, jadi agent bekerja tanpa hasil web/);
			assert.match(all, /Situsnya menjawab dengan galat/);
			assert.doesNotMatch(all, /Do not present|could not be read/);
		}));

	test("/copy menyalin jawaban atau blok kodenya, dan alasan model terlihat di detail", () =>
		withTui({ reply: scripted([[/refactor/, [{ text: "Pakai ini:\n\n```js\nconst a = 1;\n```\n\nSelesai." }]], [/^lanjut$/, [{ text: "Tanpa kode." }]]]) }, {}, async (u) => {
			u.paste("/copy");
			u.key("enter");
			await u.see("Belum ada jawaban untuk disalin");
			await u.say("oke, refactor form");
			await u.see(/✓ Selesai/);
			u.paste("/copy code");
			u.key("enter");
			await u.see("Blok kode terakhir disalin");
			assert.equal(await copied(u), "const a = 1;");
			u.paste("/salin");
			u.key("enter");
			await u.see("Jawaban terakhir disalin");
			assert.match((await copied(u))!, /^Pakai ini:[\s\S]*Selesai\.$/);
			u.key("ctrlO");
			await u.see(/Dipilih otomatis: kelas berat \(pekerjaan sulit, termurah yang sanggup\)/);
			await u.say("lanjut");
			await u.see(/kelas berat \(melanjutkan yang tadi/);
			u.paste("/copy code");
			u.key("enter");
			await u.see("Tidak ada blok kode di jawaban terakhir");
		}));

	test("@folder melampirkan nama berkasnya, tanpa isinya", () => {
		const files = (b: Bench) => {
			b.put("src/a.ts", "isi-rahasia-a");
			b.put("src/dalam/b.ts", "isi-b");
			b.put("lain.ts", "x");
			execFileSync("git", ["init", "-q"], { cwd: b.project });
		};
		return withTui({ reply: () => ({ text: "Oke." }) }, {}, async (u) => {
			await u.say("lihat @src/ dulu");
			await u.see(/✓ Selesai/);
			const sent = JSON.stringify(u.bench.mock.calls[0]!.body);
			assert.match(sent, /attached-file path=\\+"src\/\\+" kind=\\+"folder\\+">\\+nsrc\/a\.ts\\+nsrc\/dalam\/b\.ts\\+n/);
			assert.doesNotMatch(sent, /isi-rahasia-a|lain\.ts/);
			// Di layar pesannya tetap seperti diketik.
			assert.doesNotMatch(await u.all(), /attached-file/);
		}, files);
	});

	test("/init meminta AGENTS.md, dan menyebut yang sudah ada", () =>
		withTui({ reply: () => ({ text: "Oke." }) }, {}, async (u) => {
			u.paste("/init");
			u.key("enter");
			await u.see(/✓ Selesai/);
			assert.match(user(u.bench.mock.calls[0]!), /^Perbarui AGENTS\.md[\s\S]*Pertahankan aturan yang sudah ditulis/);
		}, (b) => b.put("AGENTS.md", "Pakai pnpm.\n")));

	test("/skills menampilkan yang terpasang", () =>
		withTui({ reply: () => ({ text: "Oke." }) }, {}, async (u) => {
			u.paste("/skills");
			u.key("enter");
			await u.see(/\/skill:rapikan[\s\S]*Merapikan berkas/);
			assert.match(await u.screen(), /griphub skill list/);
		}, (b) => b.put("../data/agent/skills/rapikan/SKILL.md", "---\nname: rapikan\ndescription: Merapikan berkas\n---\nIsi\n")));

	test("isi konteks diukur ke titik ringkas, dan riwayat pesan tidak penuh perintah", () =>
		withTui({ reply: () => ({ text: "Oke.", usage: { input: 60_000, output: 10 } }) }, { columns: 50 }, async (u) => {
			await u.say("tolong baca semuanya");
			await u.see(/✓ Selesai/);
			await u.see(/konteks 50% · sesi [\d,]+\/50 · saldo/);
			u.paste("/context");
			u.key("enter");
			await u.see(/60k dari 120k token/);
			assert.match(await u.screen(), /50%[\s\S]*Diringkas sendiri di 120k/);
			u.key("esc");
			u.paste("/history");
			u.key("enter");
			const s = await u.see("Pesan yang pernah dikirim");
			assert.match(s, /tolong baca semuanya/);
			assert.doesNotMatch(s, /\/context/);
		}));

	// Dulu pesan ini terkirim ke chat lama yang sedang ditutup: hilang, dan layar menunggu selamanya.
	test("pesan yang diketik tepat setelah /new masuk ke chat baru", () =>
		withTui([[/^pertama/, [{ text: "Balasan satu." }]], [/^kedua/, [{ text: "Balasan dua." }]]], {}, async (u) => {
			await u.say("pertama");
			await u.see(/Balasan satu\.[\s\S]*✓ Selesai/);
			u.paste("/new");
			u.key("enter");
			u.paste("kedua");
			u.key("enter");
			const s = await u.see(/Balasan dua\.[\s\S]*✓ Selesai/);
			assert.equal(s.match(/^› kedua\s*$/gm)?.length, 1, s);
			assert.doesNotMatch(s, /Balasan satu/);
			assert.doesNotMatch(user(u.bench.mock.calls.at(-1)!), /pertama/);
			assert.equal(u.bench.mock.calls.length, 2);
		}));

	// Menu `/` menyusul ketikan. Dulu Enter memakai pilihan menu yang lama: `/agents` membuka `/help`.
	test("perintah yang diketik cepat dijalankan sesuai ketikannya, bukan menu yang belum menyusul", async () => {
		const tui = { requestRender() {}, terminal: { rows: 40, columns: 80 } } as any;
		const env = { style: () => makeStyle({ depth: 0, appearance: "dark", unicode: true, animate: false }), t: () => TEXT.id, placeholder: () => "", tone: () => "accent" as const };
		const names = ["help", "model", "mode", "agents", "new"].map((name) => ({ name, description: "" }));
		const run = async (typed: string, menu = 1) => {
			const e = new PromptEditor(tui, env);
			e.setAutocompleteProvider(new Completion(tmpdir(), () => names));
			let sent = "";
			e.onSubmit = (text) => void (sent = text);
			for (const [n, c] of [...typed].entries()) {
				e.handleInput(c);
				if (n < menu) for (let k = 0; k < 20 && !e.isShowingAutocomplete(); k++) await new Promise((r) => setTimeout(r, 1));
			}
			e.handleInput("\r");
			return sent.trim();
		};
		assert.equal(await run("/agents"), "/agents");
		assert.equal(await run("/mode"), "/mode");
		assert.equal(await run("/ag"), "/agents", "yang belum utuh tetap dilengkapi");
		assert.equal(await run("/salah"), "/salah", "yang tidak dikenal tidak diganti perintah lain");
	});
});
