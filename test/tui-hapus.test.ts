/** Menghapus chat: yang dipilih benar-benar hilang, dan tidak ada lainnya yang ikut. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { type Script, scripted } from "./fixtures/scenario.ts";
import { Tui, type TuiOptions } from "./fixtures/tui.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withTui(mock: Script[], o: TuiOptions, body: (u: Tui) => Promise<void>): Promise<void> {
	const u = await Tui.start({ reply: scripted(mock) }, o);
	try {
		await body(u);
	} finally {
		await u.stop();
	}
}

function tree(dir: string): Map<string, string> {
	const out = new Map<string, string>();
	if (!existsSync(dir)) return out;
	for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" })) if (statSync(join(dir, f)).isFile()) out.set(f, readFileSync(join(dir, f), "latin1"));
	return out;
}
const chats = (u: Tui) => [...tree(join(u.bench.data, "agent", "sessions"))].filter(([f]) => f.endsWith(".jsonl"));
/** Berkas di folder data yang memuat [word]. */
const holding = (u: Tui, word: string) => [...tree(u.bench.data)].filter(([, body]) => body.includes(word)).map(([f]) => f);

const TALK: Script[] = [[/zebra/, [{ text: "Jawaban satu." }]], [/kelinci/, [{ text: "Jawaban dua." }]], [/gajah/, [{ text: "Jawaban tiga." }]]];
/** Dua kartu berturut-turut: tombol diabaikan 300 ms pertama. */
const yes = async (u: Tui) => {
	await u.see("Hapus chat ini?");
	await wait(350);
	u.key("down", "enter");
};

describe("hapus chat", { concurrency: 4 }, () => {
	test("dari /resume: bawaannya tidak, dan hanya chat terpilih yang hilang", () =>
		withTui(TALK, { columns: 66, rows: 30 }, async (u) => {
			await u.say("soal zebra");
			await u.see("Jawaban satu.");
			await u.see(/✓ Selesai[^~]*kredit/);
			await u.say("/baru");
			await u.gone("Jawaban satu.");
			await u.say("soal kelinci");
			await u.see("Jawaban dua.");
			await u.see(/✓ Selesai[^~]*kredit/);
			await u.say("/resume");
			await u.see("Ctrl+X hapus");
			const before = tree(u.bench.data);
			const project = tree(u.bench.project);
			assert.equal(chats(u).length, 2);

			// Esc, dan Enter tanpa memilih, sama-sama tidak menghapus dan kembali ke daftar.
			u.key("down", "ctrlX");
			const card = await u.see("Hapus chat ini?");
			assert.match(card, /soal zebra/);
			assert.match(card, /baru saja|lalu/);
			assert.match(card.replace(/[│\s]+/g, " "), /Tidak bisa dikembalikan, dan \/undo untuk chat ini ikut hilang\. Berkas proyek dan chat lain tidak berubah\./);
			await wait(350);
			u.key("esc");
			await u.see("Lanjutkan chat");
			u.key("ctrlX");
			await u.see("Hapus chat ini?");
			await wait(350);
			u.key("enter");
			await u.see("Lanjutkan chat");
			assert.equal(chats(u).length, 2);

			u.key("ctrlX");
			assert.match(await u.see("Hapus chat ini?"), /soal/);
			await wait(350);
			u.key("esc");
			await u.see("Lanjutkan chat");
			// Dicari dulu, lalu dihapus dengan tombol Del.
			u.type("zebra");
			await u.gone(/soal kelinci.*lalu|soal kelinci +baru/);
			u.key("del");
			assert.match(await u.see("Hapus chat ini?"), /soal zebra/);
			await yes(u);
			await u.see("Chat dihapus.");
			await u.see("Lanjutkan chat");
			assert.equal(chats(u).length, 1);
			assert.deepEqual(holding(u, "zebra"), []);
			assert.deepEqual(holding(u, "Jawaban satu."), []);

			// Selain riwayat chat itu dan daftar pesan, tidak ada yang berubah.
			const after = tree(u.bench.data);
			const gone = [...before.keys()].filter((f) => !after.has(f));
			assert.equal(gone.length, 1, gone.join(", "));
			assert.match(gone[0]!, /agent\/sessions\/.*\.jsonl$/);
			for (const [f, body] of before) if (after.has(f) && !f.startsWith("cache/")) assert.equal(after.get(f), body, f);
			assert.equal(after.get("cache/usage.json"), before.get("cache/usage.json"));
			assert.deepEqual(tree(u.bench.project), project);

			assert.doesNotMatch(await u.screen(), /Contoh:|Chat terakhir:/);
			// Chat yang terbuka tetap utuh, dan pesan yang dihapus tidak kembali lewat Ctrl+P.
			u.key("esc");
			await u.see("Jawaban dua.");
			u.key("ctrlP", "ctrlP", "ctrlP", "ctrlP", "ctrlP", "ctrlP");
			await wait(150);
			assert.doesNotMatch(await u.screen(), /zebra/);
		}));

	test("/hapus: chat terbuka hilang, lanjut di chat baru, dan -c membuka yang tersisa", () =>
		withTui(TALK, { columns: 66, rows: 30 }, async (u) => {
			await u.say("/hapus");
			await u.see("Chat ini masih kosong");
			await u.say("soal zebra");
			await u.see("Jawaban satu.");
			await u.say("/baru");
			await u.gone("Jawaban satu.");
			await u.say("soal kelinci");
			await u.see("Jawaban dua.");
			// Biayanya belum tentu selesai dicocokkan: catatan yang terlambat tidak boleh menghidupkan berkasnya lagi.
			await u.see("✓ Selesai");
			// Nama yang diketik juga isi chat, jadi ikut hilang.
			await u.say("/rename urusan kelinci");
			await u.say("/pin");
			await u.see("Disematkan");
			assert.notDeepEqual(holding(u, "urusan"), []);
			await u.say("/hapus");
			assert.match(await u.see("Hapus chat ini?"), /kelinci/);
			await yes(u);
			await u.see("Chat dihapus. Sekarang di chat baru.");
			await u.gone("Jawaban dua.");
			await wait(500);
			assert.equal(chats(u).length, 1);
			assert.deepEqual(holding(u, "kelinci"), []);
			await u.say("soal gajah");
			await u.see("Jawaban tiga.");
			assert.equal(chats(u).length, 2);
			await u.say("/hapus");
			await yes(u);
			await u.see("Chat dihapus. Sekarang di chat baru.");
			u.key("ctrlD");
			assert.equal((await u.exited).code, 0);
			assert.deepEqual([...tree(join(u.bench.data, "cache", "open")).keys()], []);
			const again = u.again({ open: "last", columns: 66, rows: 30 });
			await again.see("Jawaban satu.");
			await again.kill();
			await again.exited;
			// Yang tampil di kepala layar ikut hilang saat dihapus.
			const third = u.again({ columns: 66, rows: 30 });
			await third.see(/Chat terakhir:[\s\S]*soal zebra/);
			await third.say("/resume");
			await third.see("Lanjutkan chat");
			third.key("ctrlX");
			await yes(third);
			await third.gone("soal zebra");
			assert.equal(chats(u).length, 0);
			await third.kill();
			await third.exited;
		}));

	test("cabang tetap utuh, dan /undo di dalamnya tetap jalan setelah chat asalnya dihapus", () =>
		withTui([[/ubah/, [{ tools: [{ name: "write", arguments: { path: "catatan.txt", content: "isi agent\n" } }] }, { text: "Sudah ditulis." }]], ...TALK], { columns: 66, rows: 34, env: {} }, async (u) => {
			writeFileSync(join(u.bench.project, "catatan.txt"), "isi asli\n");
			await u.say("tolong ubah");
			await u.see(/Sudah ditulis\.|Izinkan/);
			if ((await u.screen()).includes("Izinkan")) {
				await wait(350);
				u.raw("1");
				await u.see("Sudah ditulis.");
			}
			await u.see("✓ Selesai");
			assert.equal(readFileSync(join(u.bench.project, "catatan.txt"), "utf8"), "isi agent\n");
			await u.say("soal zebra");
			await u.see("Jawaban satu.");
			await u.see(/Jawaban satu\.[\s\S]*✓ Selesai/);
			await u.say("/cabang");
			await u.see("Mulai arah baru dari pesan mana?");
			u.key("enter");
			await u.see("Chat baru dibuat dari titik itu.");
			u.key("ctrlC");
			assert.equal(chats(u).length, 2);
			await u.say("/resume");
			await u.see("Lanjutkan chat");
			u.type("zebra");
			await wait(150);
			u.key("ctrlX");
			assert.match(await u.see("Hapus chat ini?"), /tolong ubah[\s│]+Pesan terakhir: soal zebra/);
			await yes(u);
			await u.see("Chat dihapus.");
			await u.see("Lanjutkan chat"); // daftarnya dibaca lagi dulu; Esc sebelum itu tidak menutup apa-apa
			u.key("esc");
			assert.equal(chats(u).length, 1);
			assert.equal(readFileSync(join(u.bench.project, "catatan.txt"), "utf8"), "isi agent\n");
			// Pesan yang juga ada di cabang tidak ikut hilang dari riwayat pesan.
			assert.ok(holding(u, "tolong ubah").some((f) => f.startsWith("cache/history/")));
			assert.ok(!holding(u, "zebra").some((f) => f.startsWith("cache/history/")));
			await u.say("/undo");
			await u.answer("Kembali ke sebelum", "1");
			for (let i = 0; i < 400 && readFileSync(join(u.bench.project, "catatan.txt"), "utf8") !== "isi asli\n"; i++) await wait(25);
			assert.equal(readFileSync(join(u.bench.project, "catatan.txt"), "utf8"), "isi asli\n");
		}));

	test("sedang dibuka di terminal lain: ditolak; setelah terminal itu mati, bisa", () =>
		withTui(TALK, { columns: 66, rows: 30 }, async (u) => {
			await u.say("soal zebra");
			await u.see("Jawaban satu.");
			await u.see(/✓ Selesai[^~]*kredit/);
			const other = u.again({ open: "new", columns: 66, rows: 30 });
			await other.say("/resume");
			await other.see("Lanjutkan chat");
			other.key("ctrlX");
			await yes(other);
			await other.see("sedang dibuka di terminal lain");
			assert.equal(chats(u).length, 1);
			// Terminal pertama tetap bisa bekerja di chatnya.
			await u.say("soal kelinci");
			await u.see("Jawaban dua.");
			// Mati mendadak meninggalkan penanda, yang tidak boleh mengunci chat selamanya.
			await u.stopKeeping();
			await other.see("Lanjutkan chat");
			other.key("ctrlX");
			await yes(other);
			await other.see("Chat dihapus.");
			assert.equal(chats(u).length, 0);
			await other.kill();
			await other.exited;
		}));

	test("sedang dikerjakan lewat HP: tidak bisa dibuka sampai layanan melepasnya", () =>
		withTui(TALK, { columns: 66, rows: 30 }, async (u) => {
			await u.say("soal zebra");
			await u.see("Jawaban satu.");
			await u.see(/✓ Selesai[^~]*kredit/);
			await u.stopKeeping();
			const mark = join(u.bench.data, "cache", "open", "layanan.json");
			const [chat] = chats(u);
			writeFileSync(mark, JSON.stringify({ pid: process.pid, host: hostname(), chat: join(u.bench.data, "agent", "sessions", chat![0]), by: "server" }));
			// Lewat `griphub -c` dibukakan chat baru, lewat daftarnya ditolak.
			const other = u.again({ open: "last", columns: 66, rows: 30 });
			await other.see("sedang dikerjakan lewat HP");
			await other.say("/resume");
			await other.see("Lanjutkan chat");
			await wait(350);
			other.key("enter");
			await wait(300);
			assert.doesNotMatch(await other.see("sedang dikerjakan lewat HP"), /Jawaban satu/);
			writeFileSync(mark, "{}");
			await other.say("/resume");
			await other.see("Lanjutkan chat");
			await wait(350);
			other.key("enter");
			await other.see("Jawaban satu.");
			await other.kill();
			await other.exited;
		}));

	test("lebar 32 sampai 120, Inggris, dan tanpa warna: tombol dan pertanyaannya terbaca utuh", () =>
		withTui(TALK, { columns: 120, rows: 24, lang: "en", env: { NO_COLOR: "1" } }, async (u) => {
			await u.say("soal zebra dengan judul yang cukup panjang supaya terpotong di layar yang sempit");
			await u.see("Jawaban satu.");
			for (const c of [120, 66, 50, 40, 32]) {
				u.resize(c, 24);
				await wait(80);
				await u.see("Write a message");
				u.paste("/resume");
				await wait(150);
				u.key("enter");
				let now = await u.see("Ctrl+X delete");
				for (const l of now.split("\n")) assert.ok(l.length <= c, `${c}: ${l}`);
				u.key("ctrlX");
				now = await u.see("Yes, delete");
				for (const l of now.split("\n")) assert.ok(l.length <= c, `${c}: ${l}`);
				assert.match(now.replace(/[│|\s]+/g, " "), /Delete this chat\?.*It cannot be brought back, and \/undo for this chat goes with it\. Project files and other chats do not change\. .*1 No, keep it 2 Yes, delete/);
				await wait(350);
				u.key("esc");
				await u.see("Continue a chat");
				u.key("esc");
				await u.gone("Continue a chat");
			}
			assert.equal(chats(u).length, 1);
		}));
});
