/** Nempel: gambar pikselnya, warnanya di setiap jenis terminal, kata yang bergiliran, dan tempatnya di layar. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import * as nempel from "../packages/cli/src/ui/nempel.ts";
import { ARRIVE, MINI, PUDDLE, RING } from "../packages/cli/src/ui/nempel-bentuk.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import { bash, withTui } from "./fixtures/tui.ts";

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

describe("Nempel berubah bentuk", () => {
	/** Bentuk yang tampil, dari gambar pikselnya. */
	const name = (px: readonly string[]) => {
		const key = px.join("/").replace("SSSS", "WPPW");
		for (const [k, v] of Object.entries(MINI)) if (k !== "nempel" && v.still.join("/") === key) return k;
		return nempel.TALL.some((t) => t.join("/") === px.join("/")) ? "nempel" : RING.some((r) => r.join("/") === key) ? "ring" : "~";
	};
	/** Menggambar 10 kali sedetik, seperti baris kerja, dan mengembalikan yang tampil setiap gambar. */
	const play = (steps: [nempel.Shape, number][], s = style(24)) => {
		const shapes = new nempel.Shapes();
		const out: string[] = [];
		let now = 1_000_000;
		for (const [want, ms] of steps) for (const end = now + ms; now < end; now += nempel.FRAME_MS) out.push(name(shapes.pixels(s, want, now, 1_000_000)));
		return out;
	};

	test("data untuk app dan terminal sama dengan nempel/bentuk.json", () => {
		execFileSync(process.execPath, [new URL("../scripts/nempel.mjs", import.meta.url).pathname, "--periksa"]);
		const { bentuk } = JSON.parse(readFileSync(new URL("../nempel/bentuk.json", import.meta.url), "utf8"));
		for (const [k, v] of Object.entries<{ piksel: string[]; mini?: string[] }>(bentuk)) {
			assert.ok(v.piksel.length === 12 && v.piksel.every((r) => r.length === 14 && /^[.1-8BTGWPFcSZ]+$/.test(r)), k);
			assert.ok(v.piksel.join("").replaceAll(".", "").length <= 124, `${k}: lebih banyak dari piksel yang bergerak`);
			if (v.mini) assert.ok(v.mini.length === 4 && v.mini.every((r) => r.length === 8), k);
		}
	});

	test("setiap gambar kecil dan gambar pembuka seukuran yang dijanjikan", () => {
		for (const px of [PUDDLE, ...RING, ...Object.values(MINI).flatMap((m) => [m.still, m.half])]) assert.ok(px.length === 4 && px.every((r) => r.length === 8), px.join("/"));
		for (const px of ARRIVE) assert.ok(px.length === 12 && px.every((r) => r.length === 14));
		for (const px of [...RING, PUDDLE]) assert.match(px.join(""), /WPPW/, "matanya selalu utuh");
	});

	test("bentuk diikuti setelah 0,7 detik, lewat genangan, dan tampil paling sedikit 1,5 detik", () => {
		const seen = play([["awan", 1_600], ["gir", 1_900]]);
		assert.deepEqual(seen.slice(0, 7), Array(7).fill("nempel"));
		assert.deepEqual(seen.slice(7, 10), ["~", "~", "~"]);
		assert.equal(seen[10], "awan");
		const gone = seen.findIndex((x, i) => i > 10 && x !== "awan");
		assert.ok(gone >= 22, `awan hanya sampai gambar ke-${gone}`);
		assert.equal(seen.at(-1), "gir");
	});

	test("langkah yang bertubi-tubi tidak membuatnya gelisah", () => {
		const seen = play(Array.from({ length: 20 }, (_, i) => [(["kertas", "pembesar", "gir", "awan"] as const)[i % 4]!, 250] as [nempel.Shape, number]));
		assert.deepEqual([...new Set(seen)], ["nempel"]);
	});

	test("cincin berputar selagi menunggu lama; gerak dikurangi dan 16 warna langsung berganti", () => {
		const ring = play([["ring", 2_000]]);
		assert.equal(ring.at(-1), "ring");
		assert.deepEqual([...new Set(play([["ring", 2_000]], style(24, { animate: false })))], ["nempel"]);
		assert.deepEqual([...new Set(play([["awan", 2_000]], style(24, { animate: false })))], ["nempel", "awan"]);
		assert.deepEqual([...new Set(play([["awan", 2_000]], style(16)))], ["nempel", "awan"]);
	});

	test("alat menentukan bentuk; yang tidak dikenal tetap Nempel", () => {
		for (const [tool, want] of [["read", "kertas"], ["grep", "pembesar"], ["web_search", "pembesar"], ["bash", "gir"], ["write", "nempel"], ["constructor", "nempel"], [undefined, "nempel"]] as const) assert.equal(nempel.shapeOfTool(tool), want, String(tool));
	});

	test("kirimannya tidak lebih besar dari Nempel biasa", () => {
		const size = (lines: string[]) => Buffer.byteLength(lines.join("\r\n"));
		const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
		for (const depth of [24, 256] as const) {
			const s = style(depth);
			const plainSmall = mean(nempel.TALL.map((_, i) => size(nempel.small(s, i, 2))));
			const shapes = mean([PUDDLE, ...RING, ...Object.values(MINI).flatMap((m) => [m.still, m.half])].map((p) => size(nempel.cells(p, s))));
			assert.ok(shapes <= plainSmall, `${depth}: ${Math.round(shapes)} > ${Math.round(plainSmall)} byte`);
			const plainBig = mean(nempel.BIG.map((_, i) => size(nempel.big(s, i))));
			const arrive = mean(ARRIVE.map((p) => size(nempel.cells(p, s))));
			assert.ok(arrive <= plainBig * 1.6, `${depth}: pembuka ${Math.round(arrive)} byte, biasa ${Math.round(plainBig)}`);
		}
	});

	test("pembuka: tersusun sekali lalu gerak biasa; tanpa gerak langsung jadi", () => {
		const s = style(24);
		assert.notDeepEqual(nempel.opening(s, 1_000, 1_000), nempel.big(s, 0));
		assert.deepEqual(nempel.opening(s, 1_000 + nempel.ARRIVE_MS, 1_000), nempel.big(s, 0));
		const still = style(24, { animate: false });
		assert.deepEqual(nempel.opening(still, 1_000, 1_000), nempel.big(still, 0));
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
			// Di komputer yang sibuk, gambar ulang karena saldo itu bisa menyusul. Yang diperiksa keadaan setelah kepalanya tenang.
			let moving = "";
			for (let i = 0; i < 6; i++) {
				const before = (await u.written()).length;
				await sleep(500);
				moving = (await u.written()).slice(before);
				if (moving.length > 0 && !/Contoh:/.test(moving)) break;
			}
			assert.ok(moving.length > 0, "Nempel bergerak");
			assert.doesNotMatch(moving, /Contoh:|Tulis pesan/, "baris yang tidak berubah tidak dikirim lagi");
			u.raw("\x1b[O");
			await sleep(300);
			const left = (await u.written()).length;
			await sleep(600);
			assert.equal((await u.written()).length, left, "terminal tidak difokus: Nempel diam");
		}));

	test("baris kerja mengikuti alat yang sedang jalan, dan kembali Nempel di kerjaan berikutnya", () =>
		withTui([[/^cari/, [{ tool: bash("sleep 3") }, { text: "Sudah.", delayMs: 100 }]], [/./, [{ text: "Halo.", delayMs: 2_000 }]]] as any, { columns: 92, rows: 34 }, async (u) => {
			const art = (m: readonly string[]) => nempel.cells(m, style(24)).map(plain).map((l) => l.trimEnd());
			await u.see("Tulis pesan");
			u.type("cari");
			u.key("enter");
			if (/Izinkan|Jalankan perintah/.test(await u.see(/Izinkan|sleep 3/))) {
				await sleep(400);
				u.raw("1");
			}
			const [head] = art(MINI.gir.still);
			for (const end = Date.now() + 10_000; ; await sleep(40)) {
				if ((await u.screen()).split("\n").some((l) => l.trimEnd().endsWith(head!.trimStart()) && l.trim() === head!.trim())) break;
				assert.ok(Date.now() < end, await u.screen());
			}
			await u.see(/Sudah\.[\s\S]*✓ Selesai/);
		}));
});
