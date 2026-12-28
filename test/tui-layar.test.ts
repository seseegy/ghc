/** Tata letak layar penuh: kolom tulis di bawah, chat yang digulir, dan panel info yang bisa ditutup. */

import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { MockOptions } from "./fixtures/mock-router.ts";
import { type Script, scripted } from "./fixtures/scenario.ts";
import { KEYS, Tui, type TuiOptions } from "./fixtures/tui.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lines = (n: number) => Array.from({ length: n }, (_, i) => `Baris ke-${i + 1}.`).join("\n\n");
const LONG: Script = [/panjang/, [{ text: lines(60) }]];
/** Usapan di Termux dan roda mouse tanpa pelaporan mouse: satu panah per baris, berturut-turut tanpa jeda. */
const swipe = (u: Tui, key: "up" | "down", n: number) => u.key(...Array<typeof key>(n).fill(key));

async function withTui(mock: Script[] | MockOptions, o: TuiOptions, body: (u: Tui) => Promise<void>): Promise<void> {
	const u = await Tui.start(Array.isArray(mock) ? { reply: scripted(mock) } : mock, o);
	try {
		await body(u);
	} finally {
		await u.stop();
	}
}
/** Kotak tulis dan status menempel di dasar layar. */
function atBottom(screen: string, rows: number): void {
	const all = screen.split("\n");
	assert.ok(all.length >= rows - 1 && all.length <= rows, `${all.length} baris dari ${rows}\n${screen}`);
	assert.match(all.slice(-5).join("\n"), /›[\s\S]*Yang berisiko/, screen);
}

describe("tata letak", { concurrency: 4 }, () => {
	test("kolom tulis di dasar layar sejak kosong, saat chat panjang, dan setelah ukuran berubah", () =>
		withTui([LONG], { columns: 66, rows: 30 }, async (u) => {
			atBottom(await u.see("Tulis pesan"), 30);
			// Nempel di samping nama memakai beberapa baris teratas.
			assert.match((await u.screen()).split("\n").slice(0, 6).join("\n"), /GripHub Code/);
			await u.say("yang panjang");
			atBottom(await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/), 30);
			// Keyboard HP dibuka, ditutup, lalu layar diputar.
			for (const [c, r] of [[66, 16], [66, 30], [120, 12], [40, 34], [32, 20]] as const) {
				u.resize(c, r);
				// Terminal berganti ukuran seketika, griphub menggambar ulang sesudahnya; yang diperiksa adalah hasil akhirnya.
				for (const end = Date.now() + 10_000; ; await wait(25)) {
					const now = await u.see("✓ Selesai");
					try {
						if (c >= 40) atBottom(now, r);
						for (const l of now.split("\n")) assert.ok(l.length <= c, `${c}: ${l}`);
						break;
					} catch (e) {
						if (Date.now() > end) throw e;
					}
				}
			}
		}));

	test("usap, PgUp, dan End: posisi baca bertahan saat isi baru datang, dan ada jalan kembali", () =>
		withTui([LONG, [/susul/, [{ text: lines(20).replaceAll("Baris", "Susulan"), paceMs: 15 }]]], { columns: 66, rows: 24 }, async (u) => {
			await u.say("yang panjang");
			await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(await u.screen(), /Terbaru/);
			swipe(u, "up", 12);
			await u.see("↓ Terbaru · End");
			let now = await u.gone("Baris ke-60.");
			assert.match(now, /Baris ke-52\./);
			assert.doesNotMatch(now, /Baris ke-60\./);
			// Usapan tidak pernah mengisi kolom tulis dengan pesan lama.
			assert.match(now, /› Tulis pesan/);
			atBottom(now, 24);
			swipe(u, "down", 12);
			await u.see(/Baris ke-60\./);
			await u.gone("Terbaru ·");
			u.key("pageUp", "pageUp");
			await u.see("Baris ke-45.");
			u.key("end");
			await u.see("Baris ke-60.");

			// Mengirim pesan membawa ke bawah; menggulir di tengah jawaban tidak ditarik kembali.
			u.key("home");
			await u.see("GripHub Code");
			await u.say("lalu susul");
			await u.see("Susulan ke-3.");
			u.key("pageUp");
			now = await u.see("↓ Ada yang baru · End");
			const top = now.split("\n")[0];
			await u.see(/› Tulis pesan/);
			now = await u.screen();
			assert.equal(now.split("\n")[0], top);
			assert.doesNotMatch(now, /Susulan ke-20\./);
			u.key("end");
			await u.see("Susulan ke-20.");
		}));

	test("↑ dan ↓ di pesan beberapa baris memindahkan kursor; Ctrl+P mengambil pesan lama", () =>
		withTui([LONG, [/halo/, [{ text: "Hai." }]]], { columns: 66, rows: 24 }, async (u) => {
			await u.say("halo dulu");
			await u.see("✓ Selesai");
			u.key("up");
			await u.see("Ctrl+P untuk pesan sebelumnya");
			assert.match(await u.screen(), /› Tulis pesan/);
			await u.say("yang panjang");
			await u.see("Baris ke-60.");
			await u.see(/› Tulis pesan/);
			u.key("ctrlP");
			await u.see("│ › yang panjang");
			u.key("ctrlP");
			await u.see("│ › halo dulu");
			u.key("ctrlN");
			await u.see("│ › yang panjang");
			// Pesan satu baris: panah tetap menggulir.
			swipe(u, "up", 6);
			await u.see("Ctrl+End");
			u.key("ctrlC", "end");
			await u.see("Baris ke-60.");
			u.type("satu");
			u.key("ctrlJ");
			u.type("dua");
			await u.see("dua");
			await wait(50);
			u.key("up");
			await wait(50);
			u.type("X");
			await u.see("satXu");
			assert.match(await u.screen(), /Baris ke-60\./);
			// Usapan tetap menggulir walau pesannya beberapa baris.
			await wait(50);
			swipe(u, "up", 9);
			await u.see("Ctrl+End");
		}));

	test("izin yang muncul saat membaca yang lama: kartunya terlihat, PgUp tetap menggulir chat", () =>
		withTui([LONG, [/hapus/, [{ text: "Saya hapus.", tool: { name: "bash", arguments: { command: "rm -rf src" } }, delayMs: 500 }, { text: "Sudah." }]]], { columns: 66, rows: 30 }, async (u) => {
			await u.say("yang panjang");
			await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/);
			await u.see("Tulis pesan");
			await u.say("tolong hapus");
			await u.see("bekerja", 2_000).catch(() => {});
			u.key("pageUp");
			const now = await u.see(/rm -rf src[\s\S]*Esc/);
			assert.match(now, /Baris ke-/);
			u.key("pageUp");
			await u.see("Ctrl+End");
			await u.answer("rm -rf src", KEYS.esc);
		}));

	test("keluar mengembalikan layar biasa berisi chat, tanpa kolom tulis dan panel", () =>
		withTui([LONG], { columns: 66, rows: 24 }, async (u) => {
			await u.say("yang panjang");
			await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/);
			u.key("pageUp");
			u.raw("?");
			await u.see("╭─ Bantuan");
			u.key("ctrlD");
			const end = await u.exited;
			assert.match(end.text, /Baris ke-1\.[\s\S]*Baris ke-60\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(end.text, /Bantuan|Tulis pesan|Yang berisiko/);
			assert.equal(end.written.match(/\x1b\[\?1049h/g)?.length, end.written.match(/\x1b\[\?1049l/g)?.length);
			assert.ok(end.written.lastIndexOf("\x1b[?7h") > end.written.lastIndexOf("\x1b[?7l"));
			// Mouse tidak pernah diminta: di Termux itu mematikan ketukan yang membuka keyboard.
			assert.doesNotMatch(end.written, /\x1b\[\?100[0236]h/);
		}));
});

describe("panel info", { concurrency: 4 }, () => {
	test("? membuka dan menutup bantuan, dan tetap tanda tanya di dalam pesan", () =>
		withTui([], { columns: 66, rows: 30 }, async (u) => {
			await u.see("saldo 100");
			u.raw("?");
			const now = await u.see(/╭─ Bantuan[\s\S]*\? atau Esc tutup/);
			atBottom(now, 30);
			u.raw("?");
			await u.gone("Bantuan");
			u.raw("?");
			await u.see("╭─ Bantuan");
			swipe(u, "down", 5);
			await u.see(/Bantuan ─+ 6-/);
			for (let i = 0; i < 3; i++) u.key("pageDown");
			await u.see("!!perintah");
			u.type("apa ini?");
			await u.see("› apa ini?");
			assert.match(await u.screen(), /Bantuan/);
			u.key("esc");
			assert.match(await u.gone("Bantuan"), /› apa ini\?/);
			assert.doesNotMatch(await u.all(), /Perintah/);
		}));

	test("saldo, biaya, periksa, dan isi saldo: perintah yang sama menutup, dan tidak ada yang masuk chat", () =>
		// Lewat SSH alamatnya ditampilkan sebagai QR; di desktop browser yang dibuka.
		withTui([[/halo/, [{ text: "Hai." }]]], { columns: 66, rows: 34, env: { SSH_CONNECTION: "uji" } }, async (u) => {
			await u.see("saldo 100");
			for (const [command, title, text] of [["/balance", "Saldo", "/topup untuk mengisi"], ["/biaya", "Biaya", "Chat ini"], ["/doctor", "Pemeriksaan", "Node"], ["/topup", "Isi saldo", "pindai kodenya"]] as const) {
				await u.say(command);
				await u.see(`╭─ ${title} `);
				await u.see(text);
				await u.say(command);
				await u.gone(`╭─ ${title} `);
			}
			await u.say("/saldo");
			await u.see("╭─ Saldo ");
			await u.say("/biaya");
			assert.doesNotMatch(await u.see("╭─ Biaya "), /╭─ Saldo /);
			// Mengirim pesan menutup panel; chat hanya berisi chat.
			await u.say("halo");
			await u.see("✓ Selesai");
			const all = await u.all();
			assert.doesNotMatch(all, /Biaya|Pemeriksaan|Isi saldo|pindai|Terpakai/);
			await u.stopKeeping();
			const again = u.again({ open: "last", columns: 66, rows: 34 });
			try {
				assert.doesNotMatch(await again.see("Hai."), /Biaya|Pemeriksaan/);
			} finally {
				await again.kill();
			}
		}));

	test("panel saat agent bekerja: Esc menutup panel, Ctrl+C menghentikan agent, kartu izin tetap di depan", () =>
		withTui([[/lambat/, [{ text: "Selesai menunggu.", delayMs: 5_000 }]], [/hapus/, [{ tool: { name: "bash", arguments: { command: "rm -rf src" } }, delayMs: 700 }, { text: "Sudah." }]]], { columns: 66, rows: 30, lang: "en" }, async (u) => {
			await u.see("balance 100");
			await u.say("lambat");
			await u.see("Esc to stop");
			u.raw("?");
			await u.see(/Ctrl\+C to stop[\s\S]*╭─ Help[\s\S]*\? or Esc to close/);
			u.key("esc");
			await u.gone("Help ");
			await u.see("Esc to stop");
			u.raw("?");
			await u.see("╭─ Help");
			u.key("ctrlC");
			await u.see("Stopped");
			u.key("esc");
			await u.gone("╭─ Help");
			await u.say("hapus");
			await u.see("Esc to stop");
			u.raw("?");
			await u.see("╭─ Help");
			const card = await u.see("rm -rf src");
			assert.doesNotMatch(await u.gone("╭─ Help"), /╭─ Help/);
			assert.ok(card);
			await u.answer("rm -rf src", KEYS.esc);
			await u.see("╭─ Help");
		}));

	test("layar sempit dan pendek: petunjuk menutup selalu terlihat", () =>
		withTui([], { columns: 44, rows: 14 }, async (u) => {
			await u.see("Tulis pesan");
			u.raw("?");
			await u.see("? atau Esc tutup");
			for (const [c, r] of [[32, 14], [60, 10], [120, 9], [80, 40]] as const) {
				u.resize(c, r);
				// Baris lama tetap selebar semula sampai layarnya digambar ulang; di komputer sibuk itu bisa lebih dari sekejap.
				let now = "";
				for (let i = 0; i < 40; i++) {
					await wait(80);
					now = await u.see("Esc tutup");
					if (now.split("\n").every((l) => l.length <= c)) break;
				}
				const all = now.split("\n");
				assert.ok(all.length <= r, `${c}x${r}\n${now}`);
				assert.match(now, /›/);
				for (const l of all) assert.ok(l.length <= c);
			}
		}));
});

describe("isi pembuka", { concurrency: 3 }, () => {
	const OPENING = /Contoh:|Jelaskan struktur|Chat terakhir:|\/resume untuk melanjutkan/;

	test("hilang begitu ada pesan, kembali di chat baru, dan tidak muncul di chat yang dilanjutkan", () =>
		withTui([[/zebra/, [{ text: "Jawaban satu." }]]], { columns: 66, rows: 30 }, async (u) => {
			await u.see("Tambahkan validasi di form pendaftaran");
			// Melihat info belum memulai percakapan.
			await u.say("/balance");
			await u.see("Esc tutup");
			assert.match(await u.screen(), /Contoh:/);
			u.key("esc");
			await u.say("soal zebra");
			let now = await u.see(/Jawaban satu\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(await u.all(), OPENING);
			// Versi, folder, dan saldo tetap di atas, langsung diikuti percakapan.
			assert.match(now, /GripHub Code \S+ +saldo [\d,.]+ kredit *\n[ ▀▄█]*~\/proyek[^\n]*\n(?:[ ▀▄█]*\n){0,3}\n› soal zebra/);
			await u.say("/baru");
			now = await u.see(/Chat terakhir:\s+soal zebra +baru saja\s+\/resume untuk melanjutkan salah satunya/);
			assert.doesNotMatch(now, /Jawaban satu/);
			await u.say("/resume");
			await u.see("Lanjutkan chat");
			u.key("enter");
			await u.see("Jawaban satu.");
			assert.doesNotMatch(await u.all(), OPENING);
			await u.say("/baru");
			await u.see("Chat terakhir:");
			await u.stopKeeping();
			const again = u.again({ open: "last", columns: 66, rows: 30 });
			await again.see("Jawaban satu.");
			assert.doesNotMatch(await again.all(), OPENING);
			await again.kill();
			await again.exited;
		}));

	test("hilang juga setelah !perintah, dan kembali di chat baru", () =>
		withTui([], { columns: 66, rows: 30 }, async (u) => {
			await u.see("Contoh:");
			await u.say("!echo tujuh");
			// Selama masih jalan, /baru dijawab "tunggu dulu"; tulisan perintahnya sendiri sudah memuat kata itu.
			await u.see(/✓ \$ echo tujuh/);
			await u.gone("Contoh:");
			await u.say("/baru");
			await u.see(/Contoh:|Chat terakhir:/);
		}));
});

describe("proses berpikir", { concurrency: 4 }, () => {
	const LINES = Array.from({ length: 30 }, (_, i) => `Langkah ${i + 1} dari pikiran.`).join("\n");
	const HEAD = /Berpikir (?:\d+(?:,\d)? dtk) · Ctrl\+O untuk lihat/g;
	const deep = { model: "deepseek-v4.1-flash", columns: 66, rows: 34 };

	test("mengalir dengan waktu dan tinggi tetap, lalu dilipat dengan lamanya, dan lamanya tersimpan", () =>
		withTui([[/hitung/, [{ thinking: LINES, paceMs: 12, tool: { name: "bash", arguments: { command: "echo 3" } } }, { thinking: "Hasilnya cocok.", paceMs: 150, text: "Hasilnya 3." }]], [/halo/, [{ text: "Hai." }]]], deep, async (u) => {
			await u.see("Tulis pesan");
			await u.say("hitung ini");
			const tall = new Set<number>();
			const seen = new Set<string>();
			for (let i = 0; i < 400; i++) {
				const now = await u.screen();
				if (/Hasilnya 3\./.test(now)) break;
				const rows = now.split("\n");
				const at = rows.findIndex((l) => /Berpikir \d+ dtk · Ctrl/.test(l) && !l.includes("◆"));
				if (at < 0) continue;
				tall.add(rows.slice(at + 1).findIndex((l) => !/^ {2}│/.test(l)));
				for (const l of rows.slice(at + 1, at + 4)) seen.add(l);
				await wait(15);
			}
			assert.deepEqual([...tall], [3], "cuplikan selalu tiga baris");
			assert.ok(seen.size > 8, `cuplikannya bergerak: ${seen.size}`);
			await u.see(/Hasilnya 3\.[\s\S]*✓ Selesai/);
			await u.gone("│ Hasilnya cocok.");
			let all = await u.all();
			assert.equal(all.match(HEAD)?.length, 1, all);
			assert.match(all, /› hitung ini\s+◆ Berpikir [\d,]+ dtk · Ctrl\+O untuk lihat\s+✓ Menjalankan echo 3/);
			assert.doesNotMatch(all, /Langkah|Hasilnya cocok/);
			const time = /Berpikir ([\d,]+ dtk)/.exec(all)![1]!;

			// Yang tersimpan: satu catatan per jawaban yang berpikir, dan jumlahnya sama dengan yang tampil.
			const kept = u.bench.session().filter((e) => e.customType === "griphub.thought").map((e) => e.data.ms);
			assert.equal(kept.length, 2);
			assert.equal(time, `${new Intl.NumberFormat("id", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format((kept[0] + kept[1]) / 1000)} dtk`);

			u.key("ctrlO");
			await u.see("│ Hasilnya cocok.");
			all = await u.all();
			assert.equal(all.match(/untuk lipat/g)?.length, 1);
			assert.match(all, /│ Langkah 1 dari pikiran\.[\s\S]*│ Langkah 30 dari pikiran\.[\s\S]*│ Hasilnya cocok\./);
			u.key("ctrlO");
			await u.gone("│ Hasilnya cocok.");

			// Jawaban tanpa isi pikiran tidak ditandai.
			await u.say("halo");
			await u.see(/Hai\.[\s\S]*✓ Selesai/);
			assert.equal((await u.all()).match(HEAD)?.length, 1);
			for (const c of [40, 32, 24]) {
				u.resize(c, 34);
				await wait(80);
				all = await u.all();
				assert.equal(all.split("\n").filter((l) => /◆ Berpikir/.test(l)).length, 1, all);
				for (const l of all.split("\n")) assert.ok(l.length <= c, l);
			}
			await u.stopKeeping();
			const again = u.again({ ...deep, open: "last" });
			try {
				await again.see("Hasilnya 3.");
				assert.ok((await again.all()).includes(`Berpikir ${time} · Ctrl+O untuk lihat`));
			} finally {
				await again.kill();
			}
		}));

	test("pikiran yang tiba sekaligus: lamanya tetap terlihat, sebagai batas atas, dan tersimpan", () =>
		withTui([[/singkat/, [{ thinking: "Sapaan saja.", text: "Hai juga.", burst: true, delayMs: 1_100 }]], [/kilat/, [{ thinking: "Mudah.", text: "Siap.", burst: true }]]], deep, async (u) => {
			await u.say("singkat ya");
			await u.see(/Hai juga\.[\s\S]*✓ Selesai/);
			const line = /Berpikir (<\d+ dtk) · Ctrl\+O untuk lihat/;
			const time = line.exec(await u.screen())?.[1];
			assert.ok(time === "<2 dtk" || time === "<3 dtk", `${time}\n${await u.screen()}`);
			const kept = u.bench.session().filter((e) => e.customType === "griphub.thought").map((e) => e.data);
			assert.equal(kept.length, 1);
			assert.ok(kept[0].atMost === true && kept[0].ms >= 1_000, JSON.stringify(kept));
			await u.say("kilat ya");
			await u.see(/Berpikir <1 dtk · Ctrl\+O untuk lihat\s+Siap\./);
			await u.stopKeeping();
			const again = u.again({ ...deep, open: "last" });
			const now = await again.see("Siap.");
			assert.equal(line.exec(now)?.[1], time);
			assert.match(now, /Berpikir <1 dtk/);
			await again.kill();
			await again.exited;
		}));

	test("chat dari versi yang belum mencatat lamanya: yang tampil batas atasnya", () =>
		withTui([[/hitung/, [{ thinking: LINES, paceMs: 10, text: "Tiga." }]]], deep, async (u) => {
			await u.say("hitung ini");
			await u.see(/Tiga\.[\s\S]*✓ Selesai/);
			await u.see(HEAD);
			await wait(300);
			await u.stopKeeping();
			const dir = join(u.bench.data, "agent", "sessions");
			for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".jsonl"))) {
				// Rantai chat memakai parentId, jadi catatannya diganti jenis lain, bukan dibuang.
				writeFileSync(join(dir, f), readFileSync(join(dir, f), "utf8").replaceAll('"griphub.thought"', '"lama"'));
			}
			const again = u.again({ ...deep, open: "last" });
			assert.match(await again.see("Tiga."), /Berpikir <[1-4] dtk · Ctrl/);
			await again.kill();
			await again.exited;
		}));

	test("Esc di tengah pikiran: berhenti, dan lama berpikirnya tetap ada", () =>
		withTui([[/hitung/, [{ thinking: LINES, paceMs: 60, text: "Tidak sampai." }]]], { ...deep, lang: "en" }, async (u) => {
			await u.see("Write a message");
			await u.say("hitung");
			await u.see(/Thinking \d+s · Ctrl\+O to view/);
			await u.see("Langkah 6");
			u.key("esc");
			await u.see("Stopped");
			assert.match(await u.all(), /◆ Thinking [\d.]+s · Ctrl\+O to view/);
			assert.doesNotMatch(await u.all(), /Langkah/);
		}));

	test("menggulir selagi pikiran mengalir, dan keyboard HP yang terbuka", () =>
		withTui([LONG, [/hitung/, [{ thinking: LINES.repeat(3), paceMs: 15, text: "Beres." }]]], { ...deep, rows: 30 }, async (u) => {
			await u.see("Tulis pesan");
			await u.say("yang panjang");
			await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/);
			await u.see("› Tulis pesan");
			await u.say("hitung");
			await u.see("Langkah 3");
			u.key("pageUp", "pageUp");
			const top = (await u.see("↓ Ada yang baru")).split("\n")[0];
			await wait(300);
			assert.equal((await u.screen()).split("\n")[0], top, "posisi baca tidak bergeser");
			u.key("end");
			await u.see(/Berpikir \d+ dtk/);
			u.resize(66, 14);
			await wait(80);
			const small = (await u.screen()).split("\n");
			assert.ok(small.length <= 14 && small.some((l) => l.includes("› ")), small.join("\n"));
			const at = small.findIndex((l) => /Berpikir \d+ dtk/.test(l));
			assert.equal(small.slice(at + 1).findIndex((l) => !/^ {2}│/.test(l)), 2);
			u.resize(66, 30);
			await u.see("Beres.");
		}));

	test("melipat pikiran panjang: tetap di tempat yang dibaca, dan penanda Terbaru hilang bila ujungnya terlihat", () =>
		withTui([[/hitung/, [{ thinking: LINES.repeat(3), text: lines(6) }]]], { ...deep, rows: 30 }, async (u) => {
			await u.see("Tulis pesan");
			await u.say("hitung");
			await u.see("✓ Selesai");
			await u.gone("Terbaru ·");
			u.key("ctrlO");
			await u.see("│ Langkah 30");
			u.key("pageUp", "pageUp");
			await u.see("↓ Terbaru · End");
			u.key("ctrlO");
			await u.gone("│ Langkah");
			await u.see(/◆ Berpikir[\s\S]*Baris ke-6\.[\s\S]*✓ Selesai/);
			await wait(200);
			assert.doesNotMatch(await u.screen(), /Terbaru ·/);
		}));

	test("baris yang penuh sampai tepi: tidak ada huruf miring dan tidak ada yang hilang", () =>
		withTui([[/hitung/, [{ thinking: 'whether to lie or tell the truth" likely each person independently can be truthful or liar on Friday.', text: "ok" }]]], { ...deep, columns: 92 }, async (u) => {
			await u.see("Tulis pesan");
			await u.say("hitung");
			await u.see("✓ Selesai");
			u.key("ctrlO");
			const now = await u.see("untuk lipat");
			assert.equal(now.split("\n").filter((l) => /^ {2}│/.test(l)).map((l) => l.slice(4)).join(" "), 'whether to lie or tell the truth" likely each person independently can be truthful or liar on Friday.');
			assert.doesNotMatch(await u.written(), /\x1b\[3m/);
		}));
});

test("saldo dibaca lagi sampai tagihannya terhitung", () =>
	withTui({ balance: 9.05, staleBalance: 2, reply: () => ({ text: "Hai." }) }, {}, async (u) => {
		await u.see("9,05");
		await u.say("halo");
		await u.see("✓ Selesai");
		const now = await u.see("9,04");
		assert.match(now.split("\n").slice(0, 6).join("\n"), /9,04/);
	}));
