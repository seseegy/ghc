/** Bagian layar yang membantu mengikuti pekerjaan: lipatan langkah, keadaan memuat, subagent, dan kemampuan model. */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Engine } from "../packages/cli/src/agent/engine.ts";
import { TEXT } from "../packages/cli/src/text.ts";
import { behind, shortCommand, ThinkingBlock, Thought } from "../packages/cli/src/ui/blocks.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import { conversation } from "./fixtures/scenario.ts";
import { bash, call, type Tui, withTui } from "./fixtures/tui.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const agent = (title: string, task: string) => call("subagent", { title, task });
/** Baris di antara chat dan kolom tulis. */
const above = (screen: string) => screen.slice(0, screen.lastIndexOf("╭─")).split("\n").filter((l) => l.trim());
const fits = (screen: string, columns: number) => {
	for (const l of screen.split("\n")) assert.ok(l.trimEnd().length <= columns, l);
};

describe("lipatan langkah", { concurrency: 3 }, () => {
	const LONG = "src/fitur/pembayaran/komponen/dalam/sekali/berkas-dengan-nama-yang-sangat-panjang.js";
	const script = [
		[/^kerja/, [
			{ tools: [call("read", { path: "a.js" }), call("read", { path: LONG }), call("grep", { pattern: "x" })] },
			{ tools: [call("edit", { path: "a.js", edits: [{ oldText: "const x = 1;", newText: "const x = 2;" }] }), call("read", { path: "hilang.js" }), bash("echo satu")] },
			{ tool: bash("npm install left-pad") },
			{ text: "Beres." },
		]],
		[/^lagi/, [{ tool: call("read", { path: "a.js" }) }, { text: "Sudah." }]],
	] as const;
	const seed = (b: any) => (b.put("a.js", "const x = 1;\n"), b.put(LONG, "1;\n"));

	for (const lang of ["id", "en"] as const)
		test(`setelah selesai menjadi satu ringkasan; perubahan, kegagalan, dan penolakan tetap terlihat (${lang})`, () =>
			withTui(script as any, { columns: 60, rows: 40, lang }, async (u) => {
				await u.say("kerja");
				await u.answer(/npm install left-pad[\s\S]*3 {2}/, "3");
				await u.see(lang === "id" ? "Apa yang sebaiknya dilakukan?" : /instead|do\?/);
				u.key("enter");
				await u.see(/Beres\.[\s\S]*✓/);
				const all = await u.all();
				assert.match(all, lang === "id" ? /✓ 4 langkah · 2 berkas dibaca · 1 pencarian +Ctrl\+O\n +1 perintah\n/ : /✓ 4 steps · 2 files read · 1 search · 1 command/);
				assert.match(all, lang === "id" ? /✓ Mengubah a\.js · \+1 −1/ : /✓ Edit a\.js · \+1 −1/);
				assert.match(all, lang === "id" ? /✗ Membaca hilang\.js/ : /✗ Read hilang\.js/);
				assert.match(all, /■ .*npm install left-pad +\S+/);
				// Isi perubahan dan bacaan tidak ikut memakan layar.
				assert.doesNotMatch(all, /const x = 2|berkas-dengan-nama/);

				// Dibuka: path panjang dilipat, bukan dipotong.
				u.key("ctrlO");
				await u.see(/const x = 2|Detail/);
				const open = await u.all();
				assert.ok(open.replace(/\n +/g, "").includes(LONG), open);
				assert.doesNotMatch(open, /…/);
				fits(open, 60);
				u.key("ctrlO");

				// Satu langkah saja tetap ditulis lengkap.
				await u.say("lagi");
				await u.see(/Sudah\.[\s\S]*✓/);
				assert.match(await u.all(), lang === "id" ? /› lagi\s+✓ Membaca a\.js/ : /› lagi\s+✓ Read a\.js/);

				await u.stopKeeping();
				const again = u.again({ columns: 60, rows: 40, lang, open: "last" });
				await again.see("Sudah.");
				assert.match(await again.all(), lang === "id" ? /✓ 4 langkah · 2 berkas dibaca/ : /✓ 4 steps · 2 files read/);
				await again.kill();
				await again.exited;
			}, seed));

	test("sebelum selesai langkahnya tampil satu per satu, dan yang sedang dibaca tidak bergeser saat dilipat", () =>
		withTui([[/^kerja/, [...Array.from({ length: 12 }, (_, i) => ({ tool: call("grep", { pattern: `kata${i}` }) })), { text: "Tunggu.", tool: call("find", {}) }, { delayMs: 2_500, text: "Beres." }]]], { rows: 20 }, async (u) => {
			await u.say("kerja");
			await u.see(/kata11[\s\S]*Tunggu\./);
			u.key("home");
			await u.see(/› kerja[\s\S]*Mencari "kata2"/);
			await wait(2_800);
			const after = await u.screen();
			assert.match(after, /› kerja/);
			assert.match(after, /12 pencarian/);
		}));
});

describe("keadaan memuat", { concurrency: 3 }, () => {
	test("setiap perintah jaringan langsung menyebut yang diambil; Esc membatalkannya", () =>
		withTui([], {}, async (u) => {
			await u.see("saldo 100");
			await wait(300);
			u.bench.mock.opts.getDelayMs = 4_000;
			for (const [command, label] of [["/cost", "Mengambil biaya hari ini"], ["/balance", "Mengambil saldo dan pemakaian hari ini"], ["/doctor", "Memeriksa"], ["/report", "Memeriksa pemasangan untuk laporan"], ["/limit harian 50", "Membaca pemakaian hari ini"]] as const) {
				await u.say(command);
				const now = await u.see(new RegExp(`${label}.*Esc untuk batal`), 1_500);
				assert.ok(above(now).at(-1)!.includes(label), now);
				u.key("esc");
				await u.gone(label);
				await u.see(command.startsWith("/limit") ? /Batas harian|Dibatalkan/ : "Dibatalkan");
			}
			// Yang dibatalkan tidak muncul belakangan.
			u.bench.mock.opts.getDelayMs = 0;
			await wait(300);
			assert.doesNotMatch(await u.screen(), /╭─ (?:Saldo|Biaya|Pemeriksaan)/);
			await u.say("/cost");
			await u.see(/╭─ Biaya/);
		}));

	test("tanpa koneksi: kalimatnya jelas, dan data terakhir tetap tampil", () =>
		withTui([], { lang: "en" }, async (u) => {
			await u.see("balance 100");
			await wait(300);
			u.bench.mock.opts.offline = true;
			await u.say("/balance");
			assert.match(await u.see(/╭─ Balance/), /! No connection to the router\.[\s\S]*Balance 100 credits/);
			u.key("esc");
			await u.say("/cost");
			assert.match(await u.see(/╭─ Cost/), /! No connection to the router\./);
		}));

	test("selagi agent bekerja: Esc hanya berhenti menunggu, agent tetap jalan", () =>
		withTui([[/^kerja/, [{ delayMs: 3_000, text: "Beres." }]]], {}, async (u) => {
			await u.see("saldo 100");
			await wait(300);
			await u.say("kerja");
			await u.see("Esc untuk berhenti");
			u.bench.mock.opts.getDelayMs = 5_000;
			await u.say("/cost");
			await u.see(/Mengambil biaya hari ini.*Esc untuk batal menunggu/);
			u.key("esc");
			await u.gone("Mengambil biaya hari ini");
			await u.see(/Beres\.[\s\S]*✓ Selesai/);
		}));
});

describe("subagent di layar", { concurrency: 3 }, () => {
	const slow = (n: number, ms: number) => [
		[/^cari/, [{ tools: Array.from({ length: n }, (_, i) => agent(`Bagian ${i + 1}`, `TUGAS ${i + 1}`)) }, { text: "Beres." }]],
		[/^TUGAS/, [{ text: "Saya mulai dari berkas utama.", tools: [call("read", { path: "a.js" }), bash("git status")] }, { delayMs: ms, text: "## Temuan\n\nAda di `a.js`." }]],
	] as any;
	const seed = (b: any) => b.put("a.js", "1;\n");

	test("satu berjalan: satu baris di atas kolom tulis, dan Ctrl+T langsung membukanya", () =>
		withTui(slow(1, 2_500), { columns: 88 }, async (u) => {
			await u.say("cari");
			const now = await u.see(/◐ Bagian 1 · membaca · berpikir +.*Ctrl\+T/);
			assert.match(above(now).at(-1)!, /Bagian 1/);
			assert.equal(above(now).filter((l) => /Bagian 1/.test(l)).length, 2, "satu di chat, satu di atas kolom tulis");
			u.key("ctrlT");
			await u.see(/╭─ Bagian 1[\s\S]*bekerja ·[\s\S]*Tugas\s+│\n│ TUGAS 1[\s\S]*│ Saya mulai dari berkas utama\.[\s\S]*✓ Membaca a\.js[\s\S]*Menjalankan git status[\s\S]*◐ berpikir[\s\S]*1 {2}Berhenti dan tulis laporan/);
			// Tetap terbuka saat selesai, dan laporannya muncul di sana.
			const done = await u.see(/╭─ Bagian 1[\s\S]*Laporan[\s\S]*Temuan[\s\S]*Ada di a\.js\.[\s\S]*Langkah \(3\)[\s\S]*1 {2}Tugas susulan[\s\S]*2 {2}Kembali/);
			assert.doesNotMatch(done, /##|`a\.js`/);
			u.key("ctrlT");
			await u.see(/Beres\.[\s\S]*✓ Selesai/);
			assert.doesNotMatch(above(await u.screen()).at(-1)!, /Bagian 1/);

			// Chat yang dibuka lagi masih menyimpan langkah dan laporannya.
			await u.stopKeeping();
			const again = u.again({ open: "last" });
			await again.see("Beres.");
			await again.say("/agents");
			await again.see(/1 {2}Bagian 1/);
			again.raw("1");
			await again.see(/╭─ Bagian 1[\s\S]*TUGAS 1[\s\S]*Ada di a\.js\.[\s\S]*Langkah \(3\)[\s\S]*Membaca a\.js/);
			await again.kill();
			await again.exited;
		}, seed));

	test("beberapa: satu baris masing-masing selama muat, dan satu ringkasan di layar pendek", () =>
		withTui(slow(4, 4_000), { columns: 60, rows: 36 }, async (u) => {
			await u.say("cari");
			const tall = above(await u.see(/◐ Bagian 4 · /)).slice(-4);
			assert.deepEqual(tall.map((l) => /Bagian (\d)/.exec(l)?.[1]), ["1", "2", "3", "4"]);
			assert.equal(tall.filter((l) => l.includes("Ctrl+T")).length, 1);
			// Keyboard HP terbuka.
			for (const [c, r] of [[60, 14], [44, 16], [32, 14]] as const) {
				u.resize(c, r);
				await u.see(/◐ 4 subagent · 4 jalan/);
				let small = "";
				for (let i = 0; i < 40 && (!small || small.split("\n").some((l) => l.trimEnd().length > c)); i++) {
					await wait(50);
					small = await u.screen();
				}
				assert.ok(!above(small).slice(-2).some((l) => /[○◐] Bagian/.test(l)), small);
				fits(small, c);
				if (c >= 44) assert.match(small, /Ctrl\+T/);
			}
		}, seed));

	test("lebih dari lima: ringkasannya menghitung yang menunggu, dan daftarnya di Ctrl+T", () =>
		withTui(slow(12, 4_000), { columns: 88, lang: "en" }, async (u) => {
			await u.say("cari");
			await u.see(/◐ 12 subagents · 10 working, 2 waiting +Ctrl\+T see all\n/);
			u.key("ctrlT");
			const list = await u.see(/╭─ Subagents and background jobs/);
			assert.match(list, /1 {2}Bagian 1 [\s\S]*9 {2}Bagian 9 [\s\S]*Bagian 11 +waiting its turn/);
			for (let i = 0; i < 10; i++) u.key("down");
			u.key("enter");
			await u.see(/╭─ Bagian 11[\s\S]*waiting its turn/);
		}, seed));

	test("pertanyaan izin tidak tertahan di belakang layar subagent, dan layarnya kembali sesudahnya", () =>
		withTui([
			[/^cari/, [{ tool: call("subagent", { title: "Pasang", task: "TUGAS", profile: "full" }) }, { text: "Beres." }]],
			[/^TUGAS/, [{ tool: call("read", { path: "a.js" }) }, { delayMs: 1_500, tool: bash("npm install left-pad") }, (r) => ({ delayMs: 1_500, text: /denied/i.test(r.at(-1)!) ? "Ditolak." : "Jalan." })]],
		], {}, async (u) => {
			await u.say("cari");
			await u.see("Ctrl+T");
			u.key("ctrlT");
			await u.see(/╭─ Pasang/);
			await u.answer('Subagent "Pasang" · Jalankan perintah ini?', "3");
			await u.see("Apa yang sebaiknya dilakukan?");
			u.key("enter");
			await u.see(/╭─ Pasang[\s\S]*■ .*npm install left-pad/);
			assert.match(await u.see(/╭─ Pasang[\s\S]*Laporan/), /Ditolak\./);
		}, seed));
});

describe("lama berpikir yang datang terlambat", () => {
	/** Hitungannya dengan jam yang ditentukan: jam nyata di mesin yang sibuk tidak bisa ditebak. Waktu dalam milidetik. */
	const time = (o: { ms: number; ended: number; replyAt: number | null; sentAt?: number | null }) =>
		Engine.prototype["thoughtTime"].call({ thought: { ms: o.ms, since: null, ended: o.ended }, gateway: { sentAt: 0, ...o } } as never);
	test("yang mengalir dan diam setelah jawaban dimulai: selama yang terukur", () => {
		assert.deepEqual(time({ ms: 2_200, ended: 2_400, replyAt: 150 }), { ms: 2_200 });
		assert.deepEqual(time({ ms: 300, ended: 1_000, replyAt: 600 }), { ms: 300 });
	});
	test("router sudah menjawab jauh sebelum pikirannya tiba: sejak jawaban dimulai", () =>
		assert.deepEqual(time({ ms: 3, ended: 6_000, replyAt: 400 }), { ms: 5_600 }));
	test("semuanya tiba sekaligus setelah lama: perkiraan, juga bila kirimannya terpecah sedikit", () => {
		assert.deepEqual(time({ ms: 2, ended: 5_600, replyAt: 5_598 }), { ms: 5_600, atMost: true });
		assert.deepEqual(time({ ms: 120, ended: 10_000, replyAt: 9_870 }), { ms: 10_000, atMost: true });
	});
	test("berpikir sungguhan sebentar setelah lama menunggu tetap terukur", () =>
		assert.deepEqual(time({ ms: 700, ended: 20_000, replyAt: 19_200 }), { ms: 700 }));
	test("perkiraan ditandai ~, yang terukur tidak", () => {
		const style = makeStyle({ depth: 0, appearance: "dark", unicode: true, animate: false });
		const line = (t: { ms: number; atMost?: true }) => {
			const thought = new Thought();
			thought.add(1, t);
			const b = new ThinkingBlock({ style: () => style, t: () => TEXT.id, lang: () => "id", open: () => false, project: "/", rows: () => 40, custom: () => false }, thought, 1, true);
			b.set("Dihitung dulu.");
			return b.render(66).join("\n").replace(/\x1b\[\d+m/g, "");
		};
		assert.match(line({ ms: 5_600, atMost: true }), /Berpikir ~[56](?:,\d)? dtk · Ctrl\+O/);
		assert.match(line({ ms: 2_200 }), /Berpikir 2,2 dtk · Ctrl\+O/);
	});
	test("tampil di layar setelah jawabannya selesai", () =>
		withTui([[/./, [{ thinking: "Dihitung dulu.", text: "Tiga.", thinkMs: 400 }]]], { model: "deepseek-v4.1-flash", columns: 66 }, async (u) => {
			await u.say("hitung");
			await u.see(/◆ Berpikir [~<]?[\d,]+ dtk · Ctrl\+O[\s\S]*Tiga\.[\s\S]*✓ Selesai/);
		}));
});

describe("kemampuan model", { concurrency: 3 }, () => {
	const rowOf = (screen: string, id: string) => screen.split("\n").find((l) => l.includes(id)) ?? "";
	test("keterangan model yang disorot, tanda di daftar, dan saringan yang membaca gambar", () =>
		withTui([], { columns: 88, rows: 40 }, async (u) => {
			await u.see("saldo 100");
			await wait(400);
			u.key("ctrlL");
			await u.see(/╭─ Model/);
			u.key("down");
			const now = await u.see(/Gambar bisa · Berpikir Rendah sampai Maks · Tool bisa/);
			assert.match(now, /Konteks \S+ · Jawaban \S+ · Tarif [\d,]+\/1jt · min [\d,]+/);
			assert.match(now, /Keadaan bekerja · 99% berhasil · mulai menjawab [\d,]+ dtk · 80 token\/dtk/);
			assert.match(now, /G membaca gambar · P bisa berpikir/);
			assert.match(rowOf(now, "gpt-6.1-terra"), / GP /);
			assert.match(rowOf(now, "gpt-6.2-sol"), / P /);
			assert.match(now, /← yang baca gambar/);
			u.key("left");
			const only = await u.see("Model · hanya yang membaca gambar");
			assert.doesNotMatch(only, /gpt-6\.2-sol|Otomatis \(Pintar\)/);
			assert.match(only, /← semua model/);
			u.type("claude");
			await u.see(/! Hitungan token model Claude[\s\S]*Gambar bisa/);
		}));

	test("mati dan lambat tetap ditandai di layar sempit; yang tidak disebut router ditulis belum diketahui", async () => {
		for (const columns of [88, 60, 44, 34])
			await withTui([], { columns, rows: 36 }, async (u: Tui) => {
				await u.see("100");
				await wait(400);
				u.key("ctrlL");
				await u.see("Pintar");
				u.type("fable");
				const now = await u.see(/✗ mati/);
				for (const l of now.split("\n").filter((x) => /claude-fable-/.test(x))) assert.match(l, /✗ mati/, `${columns}: ${l}`);
				fits(now, columns);
				u.key("esc");
				u.type("samar");
				await u.see(/Gambar belum diketahui/);
				assert.match(await u.screen(), /lambat/);
			}, (b) => (b.mock.opts.extraModels = [{ id: "model-samar", object: "model", capabilities: {} }], b.mock.opts.slowModels = ["model-samar"]));
	});
});

test("satu pesan subagent tidak membawa langkahnya ke model", () =>
	withTui([[/^cari/, [{ tool: agent("A", "TUGAS") }, { text: "Beres." }]], [/^TUGAS/, [{ tool: call("grep", { pattern: "rahasia-langkah" }) }, { text: "Laporan." }]]], {}, async (u) => {
		await u.say("cari");
		await u.see(/Beres\.[\s\S]*✓ Selesai/);
		assert.deepEqual(conversation(u.bench.mock.calls.at(-1)!.body).results, ["Laporan.\n\n[subagent 1]"]);
		assert.doesNotMatch(JSON.stringify(u.bench.mock.calls.at(-1)!.body), /rahasia-langkah/);
	}));

describe("baris langkah", { concurrency: 3 }, () => {
	/** Folder proyek, dibaca dari hasil `pwd` di langkah pertama: perintah berikutnya memakai path lengkapnya. */
	const folder = (results: string[]) => /\/\S*proyek/.exec(results.join("\n"))?.[0] ?? "/tidak-ada";
	const work = [
		[/^info/, [
			{ thinking: "Cek folder dulu.", tool: bash("pwd") },
			(r: string[]) => ({ thinking: "Lihat isinya.", tool: bash(`ls -la ${folder(r)} && git -C ${folder(r)} log --oneline -10 2>/dev/null | head -20`) }),
			{ thinking: "Daftar berkas.", tool: call("find", {}) },
			(r: string[]) => ({ thinking: "Baca catatan.", tool: bash(`tail -80 ${folder(r)}/catatan.md`) }),
			{ thinking: "Selesai, tulis ringkasan.", delayMs: 2_500, text: "Proyeknya rapi." },
		]],
	] as const;
	const seed = (b: any) => b.put("catatan.md", "sejauh ini\n");
	/** Baris langkah (✓, ◐, ✗) di layar, dan apakah ada baris kosong di antara yang pertama dan yang terakhir. */
	const steps = (screen: string) => {
		const lines = screen.split("\n");
		const idx = lines.map((l, i) => (/^ *[✓◐✗■] /.test(l) ? i : -1)).filter((i) => i >= 0);
		return { lines: idx.map((i) => lines[i]!), gaps: idx.length ? lines.slice(idx[0], idx.at(-1)! + 1).filter((l) => !l.trim()).length : 0 };
	};

	test("pikiran tersembunyi di antara langkah tidak meninggalkan baris kosong; hasil langsung di belakang nama (92 kolom)", () =>
		withTui(work as any, { columns: 92, rows: 40, model: "deepseek-v4.1-flash" }, async (u) => {
			await u.say("info proyek");
			await u.see(/Menjalankan tail -80 catatan\.md/);
			// Jendela pikiran yang terakhir habis dulu, lalu dilipat.
			const working = await u.gone(/│ Baca catat/);
			const live = steps(working);
			assert.equal(live.gaps, 0, working);
			assert.ok(live.lines.length >= 4, working);
			assert.match(working, /✓ Menjalankan ls -la \. && git -C \. log --oneline -10 2>\/dev\/null \| head -20/);
			assert.match(working, /✓ Melihat isi folder ini · \d+ berkas/);
			for (const l of live.lines) assert.doesNotMatch(l, /\/proyek/, "path proyek tidak ditulis di langkah");
			fits(working, 92);

			await u.see(/Proyeknya rapi\.[\s\S]*✓ Selesai/);
			// Detail dibuka: pikirannya tergambar, dan setiap langkah sesudahnya diberi jarak darinya.
			u.key("ctrlO");
			const open = await u.see(/Lihat isinya\./);
			assert.match(open, /Lihat isinya\.\n\n +✓ Menjalankan ls -la \./);
			assert.doesNotMatch(open, /✓ Menjalankan pwd[^\n]*\n\n+ +│/, "pikiran tepat di bawah langkah tidak diberi jarak ganda");
			fits(open, 92);
		}, seed));

	for (const columns of [40, 60, 92])
		test(`perintah panjang: judulnya dipotong, kode keluarnya selalu terlihat (${columns} kolom)`, () =>
			withTui([[/^jalan/, [{ tool: bash(`echo ${"isi-yang-panjang-sekali ".repeat(8).trim()}; exit 3`) }, { text: "Gagal." }]]], { columns, rows: 30 }, async (u) => {
				await u.say("jalan");
				const screen = await u.see(/Gagal\./);
				const line = screen.split("\n").find((l) => /✗ Menjalankan/.test(l));
				assert.ok(line, screen);
				assert.match(line!, /… · kode 3( · [\d,]+ dtk)?$/);
				fits(screen, columns);
			}));

	test("kartu izin tetap menunjukkan perintah utuh dengan path proyek", () =>
		withTui([[/^hapus/, [{ tool: bash("pwd") }, (r: string[]) => ({ tool: bash(`rm -rf ${folder(r)}/build`) }), { text: "Dihapus." }]]], { columns: 92, rows: 40 }, async (u) => {
			await u.say("hapus");
			// Path sementara di macOS panjang, jadi kartu bisa memindahkan path-nya ke baris berikutnya.
			const card = await u.see(/rm -rf[\s│]*\/\S*proyek\/build/);
			assert.match(card, /Menjalankan rm -rf build · menunggu izinmu/);
		}));
});

describe("judul langkah", () => {
	const s = makeStyle({ depth: 0, appearance: "dark", unicode: true, animate: false, bare: true });
	test("folder proyek tidak ditulis di perintah, hanya di tampilan", () => {
		const p = "/home/rosdi/pakar";
		assert.equal(shortCommand(`ls -la ${p} && git -C ${p} log --oneline -10 2>/dev/null`, p), "ls -la . && git -C . log --oneline -10 2>/dev/null");
		assert.equal(shortCommand(`tail -80 ${p}/sofar.md`, p), "tail -80 sofar.md");
		assert.equal(shortCommand(`cd ${p} && npm test`, p), "npm test");
		assert.equal(shortCommand(`cd "${p}"; npm test`, p), "npm test");
		assert.equal(shortCommand(`cat "${p}/a b.txt"`, p), `cat "a b.txt"`);
		assert.equal(shortCommand(`ls ${p}-lama /x${p}/y ${p}x`, p), `ls ${p}-lama /x${p}/y ${p}x`, "folder lain yang mirip tidak diubah");
		assert.equal(shortCommand(`ls ${p}/`, p), "ls .");
		assert.equal(shortCommand("ls /", "/"), "ls /");
	});
	test("sesudah perintah pindah ke folder atau mesin lain, path asli ditulis utuh", () => {
		const p = "/home/rosdi/pakar";
		assert.equal(shortCommand(`cd /tmp && rm -rf ${p}/x`, p), `cd /tmp && rm -rf ${p}/x`);
		assert.equal(shortCommand(`pushd /tmp && rm ${p}/x`, p), `pushd /tmp && rm ${p}/x`);
		assert.equal(shortCommand(`(cd /tmp; rm ${p}/x)`, p), `(cd /tmp; rm ${p}/x)`);
		assert.equal(shortCommand(`bash -c 'cd /tmp && rm ${p}/x'`, p), `bash -c 'cd /tmp && rm ${p}/x'`);
		assert.equal(shortCommand(`ssh vps cat ${p}/x`, p), `ssh vps cat ${p}/x`);
		assert.equal(shortCommand(`docker exec app ls ${p}`, p), `docker exec app ls ${p}`);
		assert.equal(shortCommand(`git -C /tmp/lain rm ${p}/x`, p), `git -C /tmp/lain rm ${p}/x`);
		assert.equal(shortCommand(`cd src && cat ${p}/a`, p), `cd src && cat ${p}/a`, "cd ke subfolder juga mengubah arti path pendek");
		assert.equal(shortCommand(`cat ${p}/a && cd /tmp && rm ${p}/b`, p), `cat a && cd /tmp && rm ${p}/b`, "yang sebelum pindah tetap dipendekkan");
		assert.equal(shortCommand(`cd ${p} && cd /tmp && rm ${p}/x`, p), `cd /tmp && rm ${p}/x`);
		assert.equal(shortCommand(`cd ${p}; ls ${p}/src`, p), "ls src");
		assert.equal(shortCommand(`git -C ${p} status && git -C . log`, p), "git -C . status && git -C . log");
		assert.equal(shortCommand(`ls ${p}/cdrom ${p}/sshd`, p), "ls cdrom sshd", "kata yang hanya mirip tidak dihitung pindah");
	});
	test("hasil di belakang nama; judul yang dipotong, bukan hasilnya", () => {
		assert.equal(behind("Melihat isi folder ini", "218 berkas", 80, s).replace(/\x1b\[[0-9;]*m/g, ""), "Melihat isi folder ini · 218 berkas");
		const plain = (x: string) => x.replace(/\x1b\[[0-9;]*m/g, "");
		const cut = plain(behind(`Menjalankan ${"x".repeat(100)}`, "kode 1", 40, s));
		assert.equal(cut.length, 40);
		assert.ok(cut.endsWith("… · kode 1"), cut);
		assert.equal(behind("Membaca a.js", "", 40, s), "Membaca a.js");
		assert.ok(plain(behind("Menjalankan sesuatu", "kode 127 · 12,3 dtk", 20, s)).length <= 20);
	});
});
