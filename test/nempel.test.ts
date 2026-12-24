/** Nempel: gambar pikselnya, warnanya di setiap jenis terminal, kata yang bergiliran, dan tempatnya di layar. */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import * as nempel from "../packages/cli/src/ui/nempel.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import { withTui } from "./fixtures/tui.ts";

const style = (depth: 0 | 16 | 256 | 24, o: { unicode?: boolean; animate?: boolean; appearance?: "dark" | "light" } = {}) => makeStyle({ depth, appearance: o.appearance ?? "dark", unicode: o.unicode ?? true, animate: o.animate ?? true });
const plain = (x: string) => x.replace(/\x1b\[[0-9;]*m/g, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("gambar Nempel", () => {
	test("setiap gambar selebar dan setinggi yang dijanjikan, di semua jenis warna", () => {
		for (const depth of [16, 256, 24] as const) {
			for (const appearance of ["dark", "light"] as const) {
				const s = style(depth, { appearance });
				for (let f = 0; f < 24; f++) {
					const b = nempel.big(s, f);
					assert.equal(b.length, nempel.BIG_ROWS);
					for (const l of b) assert.equal(visibleWidth(l), nempel.BIG_COLUMNS);
					for (const rows of [1, 2] as const) {
						const m = nempel.small(s, f, rows);
						assert.equal(m.length, rows);
						for (const l of m) {
							assert.equal(visibleWidth(l), nempel.SMALL_COLUMNS);
							assert.match(plain(l), /^[ ▀▄█]+$/);
							assert.ok(l.endsWith("\x1b[39m") || l.endsWith("\x1b[49m") || l.endsWith("\x1b[39;49m") || !l.includes("\x1b"), "warnanya ditutup lagi");
						}
					}
				}
			}
		}
	});

	test("kode warna hanya dikirim saat warnanya berubah", () => {
		const [line] = nempel.cells(["1111", "1111"], style(24));
		assert.equal(line!.match(/\x1b\[/g)!.length, 2, JSON.stringify(line));
		assert.equal(plain(line!), "████");
	});

	test("256 warna: badan tetap dari biru ke ungu, bukan satu warna", () => {
		const body = (key: string) => /38;5;(\d+)/.exec(nempel.cells([key, key], style(256))[0]!)![1];
		assert.equal(body("1"), "33", "biru");
		assert.equal(body("8"), "171", "ungu");
		assert.ok(new Set([..."12345678"].map(body)).size >= 4);
		assert.doesNotMatch(nempel.cells(["1", "1"], style(16))[0]!, /38;[25];/, "16 warna memakai warna milik terminal");
	});

	test("tanpa Unicode atau warna tidak digambar; gerak dikurangi membuatnya diam", () => {
		assert.equal(nempel.drawable(style(0)), false);
		assert.equal(nempel.drawable(style(256, { unicode: false })), false);
		assert.equal(nempel.drawable(style(16)), true);
		const still = style(24, { animate: false });
		for (const now of [0, 150, 1_234, 99_999]) assert.equal(nempel.frameAt(still, now, 0), 0);
		assert.equal(nempel.frameAt(style(24), 250, 0), 2);
	});

	test("Nempel kecil berbeda dari rancangan satu baris yang pertama: bermata, berkutub, dan dua baris bila muat", () => {
		assert.equal(nempel.TALL[0]!.length, 4, "empat baris piksel = dua baris terminal");
		assert.equal(nempel.SHORT[0]!.length, 2);
		for (const set of [nempel.TALL, nempel.SHORT]) assert.ok(set.filter((f) => /W/.test(f.join("")) && /P/.test(f.join(""))).length >= 20, "matanya kelihatan, kecuali saat berkedip");
	});
});

describe("kata yang bergiliran", () => {
	test("satu kata bertahan dua putaran, hanya berganti di awal putaran, dan tidak pernah sama dua kali berturut-turut", () => {
		assert.equal(nempel.WORD_MS % (24 * nempel.FRAME_MS), 0);
		for (const since of [0, 1_700_000_000_000, 1_766_000_123_457]) {
			for (const lang of ["id", "en"] as const) {
				const at = (turn: number, ms = 0) => nempel.wordAt(lang, since, since + turn * nempel.WORD_MS + ms);
				assert.equal(at(0), at(0, nempel.WORD_MS - 1));
				const seen = new Set<string>();
				for (let i = 0; i < 60; i++) {
					assert.notEqual(at(i), at(i + 1));
					if (i < nempel.WORDS[lang].length) seen.add(at(i));
				}
				assert.equal(seen.size, nempel.WORDS[lang].length, "semua kata muncul sebelum ada yang diulang");
			}
		}
	});

	test("kata milik GripHub sendiri, bukan daftar Claude Code", () => {
		const theirs = /^(?:Accomplishing|Actualizing|Baking|Brewing|Calculating|Cerebrating|Churning|Clauding|Coalescing|Cogitating|Computing|Conjuring|Considering|Cooking|Crafting|Creating|Crunching|Deliberating|Determining|Doing|Effecting|Finagling|Forging|Forming|Generating|Hatching|Herding|Honking|Hustling|Ideating|Inferring|Manifesting|Marinating|Moseying|Mulling|Mustering|Musing|Noodling|Percolating|Pondering|Processing|Puttering|Reticulating|Ruminating|Schlepping|Shucking|Simmering|Smooshing|Spinning|Stewing|Synthesizing|Thinking|Tinkering|Transmuting|Vibing|Working)$/;
		for (const w of nempel.WORDS.en) assert.doesNotMatch(w, theirs);
		assert.equal(nempel.WORDS.id.length, nempel.WORDS.en.length);
	});
});

describe("Nempel di layar", { concurrency: 3 }, () => {
	const SLOW = [[/./, [{ text: "Sudah.", delayMs: 4_000 }]]] as any;
	const words = new RegExp(`(?:${nempel.WORDS.id.join("|")})…`);

	test("92 kolom: Nempel besar di samping nama, Nempel kecil dua baris dengan kata, lama, dan Esc", () =>
		withTui(SLOW, { columns: 92, rows: 34 }, async (u) => {
			const start = (await u.see("Tulis pesan")).split("\n");
			const name = start.findIndex((l) => /GripHub Code/.test(l));
			assert.ok(name >= 1 && name <= 4, start.join("\n"));
			assert.match(start[name]!, /^ *[ ▀▄█]{14} {2}GripHub Code/);
			assert.match(start[name + 1]!, /[▀▄█].*~\/proyek/);
			u.type("halo");
			u.key("enter");
			const now = (await u.see(words)).split("\n");
			const line = now.findIndex((l) => words.test(l));
			assert.match(now[line]!, /^ *[ ▀▄█]{8} (?:\S+ )*\S+… · \d+ dtk +Esc untuk berhenti$/);
			assert.match(now[line - 1]!, /^ *[ ▀▄█]{8} *$/, "kepala Nempel di baris atasnya");
			for (const l of now) assert.ok(l.length <= 92, l);
		}));

	test("40 kolom: versi tidak terpotong, Esc naik ke samping kepala Nempel", () =>
		withTui(SLOW, { columns: 40, rows: 30, version: "0.3.0-uji.10" }, async (u) => {
			await u.see("Tulis pesan");
			assert.match(await u.all(), /GripHub Code\s*\n[^\n]*0\.3\.0-uji\.10/);
			u.type("halo");
			u.key("enter");
			const now = (await u.see(words)).split("\n");
			const line = now.findIndex((l) => words.test(l));
			assert.match(now[line]!, /· \d+ dtk/);
			assert.match(now[line - 1]!, /[▀▄█] +Esc untuk berhenti$/);
			for (const l of now) assert.ok(l.length <= 40, l);
		}));

	test("keyboard HP terbuka: tanpa Nempel besar, satu baris kerja, lama dan Esc tetap terlihat", () =>
		withTui(SLOW, { columns: 92, rows: 16 }, async (u) => {
			const start = await u.see("Tulis pesan");
			assert.doesNotMatch(start, /[▀▄█]/);
			u.type("halo");
			u.key("enter");
			const now = (await u.see(words)).split("\n");
			const line = now.find((l) => words.test(l))!;
			assert.match(line, /^ *[ ▀▄█]{8} \S.*· \d+ dtk +Esc untuk berhenti$/);
			u.resize(40, 16);
			// Terminal berganti ukuran seketika, griphub menggambar ulang sesudahnya; yang diperiksa adalah hasil akhirnya.
			for (const end = Date.now() + 10_000; ; await sleep(50)) {
				const narrow = await u.see(/ · \d+ dtk/);
				const ok = /· \d+ dtk +Esc untuk berhenti/.test(narrow) && narrow.split("\n").every((l) => l.length <= 40);
				if (ok) break;
				assert.ok(Date.now() < end, narrow);
			}
		}));

	test("tanpa warna: tidak ada gambar, tanda putar dan Bekerja seperti sebelumnya", () =>
		withTui(SLOW, { columns: 92, rows: 34, env: { NO_COLOR: "1" } }, async (u) => {
			assert.doesNotMatch(await u.see("Tulis pesan"), /[▀▄█]/);
			u.type("halo");
			u.key("enter");
			const now = await u.see(/Bekerja · \d+ dtk/);
			assert.doesNotMatch(now, /[▀▄█]/);
			assert.doesNotMatch(now, words);
		}));

	test("gerak dikurangi: Nempel diam di layar pembuka dan di baris kerja", () =>
		withTui(
			SLOW,
			{ columns: 92, rows: 34, settled: false },
			async (u) => {
				const art = (screen: string) =>
					screen
						.split("\n")
						.filter((l) => /[▀▄█]/.test(l))
						.map((l) => l.replace(/[^▀▄█ ].*$/, ""));
				const a = art(await u.see("Tulis pesan"));
				await sleep(450);
				assert.deepEqual(art(await u.screen()), a);
				u.type("halo");
				u.key("enter");
				const b = art(await u.see(/· \d+ dtk/));
				await sleep(450);
				assert.deepEqual(art(await u.screen()), b);
			},
			(b) => b.setting({ language: "id", animation: false }),
		));

	test("yang berubah saja yang dikirim, dan layar yang ditinggal tidak mengirim apa pun", () =>
		withTui([], { columns: 92, rows: 34 }, async (u) => {
			// Saldo yang tiba belakangan mengubah kepala layar dan menggeser semua di bawahnya.
			await u.see(/Contoh:/);
			await u.see(/saldo 100 kredit/);
			await sleep(300);
			const before = (await u.written()).length;
			await sleep(500);
			const moving = (await u.written()).slice(before);
			assert.ok(moving.length > 0, "Nempel bergerak");
			assert.doesNotMatch(moving, /Contoh:|Tulis pesan/, "baris yang tidak berubah tidak dikirim lagi");
			u.raw("\x1b[O");
			await sleep(300);
			const left = (await u.written()).length;
			await sleep(600);
			assert.equal((await u.written()).length, left, "terminal tidak difokus: Nempel diam");
		}));
});
