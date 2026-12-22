/** Tata letak layar penuh: kolom tulis di bawah, chat yang digulir, dan panel info yang bisa ditutup. */

import assert from "node:assert/strict";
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
			assert.match((await u.screen()).split("\n")[0]!, /GripHub Code/);
			await u.say("yang panjang");
			atBottom(await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/), 30);
			// Keyboard HP dibuka, ditutup, lalu layar diputar.
			for (const [c, r] of [[66, 16], [66, 30], [120, 12], [40, 34], [32, 20]] as const) {
				u.resize(c, r);
				await wait(80);
				const now = await u.see("✓ Selesai");
				if (c >= 40) atBottom(now, r);
				for (const l of now.split("\n")) assert.ok(l.length <= c, `${c}: ${l}`);
			}
		}));

	test("usap, PgUp, dan End: posisi baca bertahan saat isi baru datang, dan ada jalan kembali", () =>
		withTui([LONG, [/susul/, [{ text: lines(20).replaceAll("Baris", "Susulan"), paceMs: 15 }]]], { columns: 66, rows: 24 }, async (u) => {
			await u.say("yang panjang");
			await u.see(/Baris ke-60\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(await u.screen(), /Terbaru/);
			swipe(u, "up", 12);
			let now = await u.see("↓ Terbaru · End");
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
			u.key("pageDown");
			u.key("pageDown");
			await u.see("!!perintah");
			u.type("apa ini?");
			await u.see("› apa ini?");
			assert.match(await u.screen(), /Bantuan/);
			u.key("esc");
			assert.match(await u.gone("Bantuan"), /› apa ini\?/);
			assert.doesNotMatch(await u.all(), /Perintah/);
		}));

	test("saldo, biaya, periksa, dan isi saldo: perintah yang sama menutup, dan tidak ada yang masuk chat", () =>
		withTui([[/halo/, [{ text: "Hai." }]]], { columns: 66, rows: 34 }, async (u) => {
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
				await wait(80);
				const now = await u.see("Esc tutup");
				const all = now.split("\n");
				assert.ok(all.length <= r, `${c}x${r}\n${now}`);
				assert.match(now, /›/);
				for (const l of all) assert.ok(l.length <= c);
			}
		}));
});

test("proses berpikir: satu baris saat dilipat, sekali per giliran, dan hanya bila ada isinya", () =>
	withTui(
		[
			[/hitung/, [{ thinking: "Perlu dicek dulu.\nPakai echo.", tool: { name: "bash", arguments: { command: "echo 3" } } }, { thinking: "Hasilnya cocok.", text: "Hasilnya 3." }]],
			[/halo/, [{ text: "Hai." }]],
		],
		{ columns: 66, rows: 34, model: "deepseek-v4.1-flash" },
		async (u) => {
			const mark = /Berpikir · Ctrl\+O untuk lihat/g;
			await u.see("Tulis pesan");
			await u.say("hitung ini");
			await u.see(/Hasilnya 3\.[\s\S]*✓ Selesai/);
			let all = await u.all();
			assert.equal(all.match(mark)?.length, 1, all);
			assert.match(all, /› hitung ini\s+Berpikir · Ctrl\+O untuk lihat\s+✓ Menjalankan echo 3/);
			assert.doesNotMatch(all, /Perlu dicek|Hasilnya cocok/);
			u.key("ctrlO");
			await u.see(/Perlu dicek dulu\.[\s\S]*Pakai echo\.[\s\S]*Hasilnya cocok\./);
			assert.doesNotMatch(await u.all(), mark);
			u.key("ctrlO");
			await u.gone("Perlu dicek");

			// Jawaban tanpa isi pikiran tidak ditandai; giliran baru punya baris sendiri.
			await u.say("halo");
			await u.see(/Hai\.[\s\S]*✓ Selesai/);
			assert.equal((await u.all()).match(mark)?.length, 1);
			await u.say("hitung lagi");
			await u.see(/lagi[\s\S]*Hasilnya 3\.[\s\S]*✓ Selesai/);
			assert.equal((await u.all()).match(mark)?.length, 2);
			for (const c of [40, 32, 24]) {
				u.resize(c, 34);
				await wait(80);
				all = await u.all();
				assert.equal(all.split("\n").filter((l) => /^\s*Berpikir ·/.test(l)).length, 2, all);
				assert.doesNotMatch(all, /^\s*(?:untuk )?lihat$/m);
			}
			await u.stopKeeping();
			const again = u.again({ open: "last", columns: 66, rows: 34, lang: "en" });
			try {
				await again.see("Hasilnya 3.");
				all = await again.all();
				assert.equal(all.match(/(?:Thinking · Ctrl\+O to view|Berpikir · Ctrl\+O untuk lihat)/g)?.length, 2, all);
			} finally {
				await again.kill();
			}
		},
	));

test("saldo dibaca lagi sampai tagihannya terhitung", () =>
	withTui({ balance: 9.05, staleBalance: 2, reply: () => ({ text: "Hai." }) }, {}, async (u) => {
		await u.see("9,05");
		await u.say("halo");
		await u.see("✓ Selesai");
		const now = await u.see("9,04");
		assert.match(now.split("\n")[0]!, /9,04/);
	}));
