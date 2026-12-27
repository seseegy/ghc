/** Bagian layar yang lebih kecil: pemilih, pengumuman, notifikasi, gambar, editor luar, aturan proyek, masuk dan keluar. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { newer, scriptVersion } from "../packages/cli/src/update.ts";
import { QR_URL, qrMatrix } from "../packages/cli/src/ui/qr.ts";
import { BIN, Bench } from "./fixtures/griphub.ts";
import { MOCK_KEY, type MockOptions, type MockTool } from "./fixtures/mock-router.ts";
import { conversation, type Script, scripted } from "./fixtures/scenario.ts";
import { Tui, type TuiOptions } from "./fixtures/tui.ts";

const t = (name: string, args: Record<string, unknown>): MockTool => ({ name, arguments: args });
const bash = (command: string) => t("bash", { command });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withTui(mock: Script[] | MockOptions, o: TuiOptions, body: (u: Tui) => Promise<void>, prepare?: Parameters<typeof Tui.start>[2]): Promise<void> {
	const u = await Tui.start(Array.isArray(mock) ? { reply: scripted(mock) } : mock, o, prepare);
	try {
		await body(u);
	} finally {
		await u.stop();
	}
}
/** PNG 1x1. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("bagian layar lain", { concurrency: 4 }, () => {
	test("pemilih model: cari, urutkan, berpikir, tanda mati, dan peringatan model Claude", () =>
		withTui([], {}, async (u) => {
			await u.see("saldo 100");
			u.key("ctrlL");
			const first = await u.see(/✦ Otomatis \(Pintar\) ✓ +termurah yang sanggup/);
			// Yang tagihannya belum terbukti wajar tidak direkomendasikan lebih dulu.
			assert.match(first, /Model · Rekomendasi untuk coding[\s\S]*Pintar[^\n]*\n.*gpt-6\.1-terra/);
			u.key("tab");
			await u.see("Termurah per giliran");
			await u.see(/gpt-5\.6-luna +0,3\/1jt · min 0,01 +\S+ +G?P? +bekerja/);
			u.key("tab");
			await u.see("Tercepat menjawab");
			u.key("tab");
			await u.see("Paling banyak dipakai di GripHub");
			u.type("fable");
			await u.see(/claude-fable\S* .*✗ mati/);
			for (let i = 0; i < 5; i++) u.key("backspace");
			u.type("haiku 4.5");
			await u.see(/› claude-haiku-4\.5/);
			u.key("right");
			await u.see("Tingkat berpikir");
			await u.see("Hitungan token model Claude di router bisa jauh di atas");
			u.raw("1");
			await u.see(/Yang berisiko · claude-haiku-4\.5/);
			// Model tanpa pilihan "Mati" tidak menawarkannya.
			await u.say("/model auto");
			await u.see("✦ Otomatis · ");
			await u.say("/berpikir tinggi");
			await u.see("Tingkat berpikir: Tinggi");
			assert.match(readFileSync(join(u.bench.data, "settings.json"), "utf8"), /"thinking": ?"high"/);
		}));

	test("layar ponsel: kartu setelan dan model tidak melebihi layar, dan nilainya terlihat", () =>
		withTui([], { columns: 40, rows: 24 }, async (u) => {
			await u.see("saldo 100");
			await u.say("/settings");
			const top = await u.see(/╭─ Setelan/);
			assert.match(top, /› 1 {2}Bahasa +Indonesia/);
			assert.match(top, /1 dari 22/);
			for (let i = 0; i < 20; i++) u.key("down");
			assert.match(await u.see("21 dari 22"), /╭─ Setelan[\s\S]*› +Sandbox untuk perintah agent/);
			u.key("down");
			assert.match(await u.see("22 dari 22"), /╭─ Setelan[\s\S]*› +Saran prompt lanjutan[\s\S]*Model sesi \(<next>\)/);
			u.key("esc");
			await u.gone("Setelan");
			u.key("ctrlL");
			assert.match(await u.see("Tab urutkan"), /╭─ Model[\s\S]*gpt-6\.1-terra +1,5\/1jt +GP/);
		}));

	test("pengumuman satu baris, bisa ditutup, dan tidak muncul lagi", () =>
		withTui({ messages: [{ id: "m1", title: "Pemeliharaan malam ini", message: "Router mati 23.00 sampai 23.30\u001b[31m" }] }, {}, async (u) => {
			await u.see("! Pemeliharaan malam ini: Router mati 23.00 sampai 23.30");
			await u.say("/tutup");
			await u.gone("Pemeliharaan malam ini");
			await u.kill();
			const again = u.again();
			await again.see("saldo 100");
			await wait(500);
			assert.ok(!(await again.screen()).includes("Pemeliharaan"));
			await again.kill();
		}));

	test("notifikasi hanya saat jendela tidak aktif", () =>
		withTui([[/./, [{ text: "Oke." }]]], {}, async (u) => {
			const bells = async () => ((await u.written()).match(/\x1b\]9;GripHub Code: selesai\x07/g) ?? []).length;
			await u.see("saldo 100");
			u.raw("\x1b[I");
			await u.say("satu");
			await u.see("✓ Selesai");
			assert.equal(await bells(), 0);
			u.type("dua");
			u.key("enter");
			u.raw("\x1b[O");
			for (let i = 0; i < 100 && !(await bells()); i++) await wait(50);
			assert.equal(await bells(), 1);
		}));

	test("gambar lewat @ dan path yang diseret; model tanpa mata menolak dengan jelas", () =>
		withTui([[/./, [{ text: "Terlihat." }]]], {}, async (u) => {
			await u.say("apa isi @layar.png");
			await u.see("Terlihat.");
			await u.see("1 gambar");
			assert.match(JSON.stringify(u.bench.mock.calls.at(-1)!.body), /image/);
			await u.say(`lihat '${join(u.bench.project, "foto saya.png")}'`);
			await u.see(/foto saya\.png'[\s\S]*1 gambar[\s\S]*Terlihat\./);
			const blind = "gpt-6-luna";
			await u.say(`/model ${blind}`);
			await u.see(`Model sekarang: ${blind}`);
			await u.say("apa isi @layar.png");
			await u.answer(`${blind} tidak bisa melihat gambar`, "2");
			await u.see(/│ › apa isi @layar\.png/);
		}, (b) => {
			writeFileSync(join(b.project, "layar.png"), PNG);
			writeFileSync(join(b.project, "foto saya.png"), PNG);
		}));

	test("aturan proyek dibaca dari AGENTS.md, dan hasil panjang dipotong dengan salinan penuh", () =>
		withTui([[/baca/, [{ tool: t("bash", { command: "cat besar.txt" }) }, { text: "Sudah." }]]], {}, async (u) => {
			await u.say("baca");
			await u.see("Sudah.");
			const { system, results } = conversation(u.bench.mock.calls.at(-1)!.body);
			assert.match(system, /Selalu pakai tab/);
			assert.doesNotMatch(system, /Jangan dibaca/);
			assert.match(system, /You are GripHub Code/);
			assert.match(system, /After the user confirms, or picks an option you offered, you MUST do exactly that/);
			assert.match(results[0]!, /baris 1\n[\s\S]*lines \(\d+ KB\) left out here\. Full output: (\S+)[\s\S]*baris 9000/);
			const file = /Full output: (\S+)/.exec(results[0]!)![1]!;
			assert.equal(readFileSync(file, "utf8").trim().split("\n").length, 9_000);
			assert.ok(Buffer.byteLength(results[0]!) < 55 * 1024);
		}, (b) => {
			b.put("AGENTS.md", "Selalu pakai tab.\n");
			b.put("CLAUDE.md", "Jangan dibaca.\n");
			b.put("besar.txt", Array.from({ length: 9_000 }, (_, i) => `baris ${i + 1}`).join("\n"));
		}));

	test("batas harian menghitung pemakaian perangkat lain", () =>
		withTui([[/./, [{ text: "Oke." }]]], {}, async (u) => {
			await u.see("saldo 100");
			// Pemakaian dari HP: tercatat di server, tidak lewat terminal ini.
			await fetch(`${u.bench.mock.origin}/v1/responses`, { method: "POST", headers: { authorization: `Bearer ${MOCK_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ model: "gpt-5.6-luna", input: [{ role: "user", content: "x".repeat(2_000_000) }] }) });
			await u.say("/limit harian 0,1");
			await u.see(/Batas harian 0,1 kredit untuk seluruh akun, menurut hari WIB \(terpakai\s+0,15/);
			await u.say("halo");
			await u.answer("Batas harian tercapai", "\x1b");
			await u.see("! Batas harian tercapai: terpakai ~0,15 dari 0,1 kredit");
			await u.see(/│ › halo/);
			assert.equal(u.bench.mock.calls.length, 1);
		}));

	test("editor luar, setelan, periksa, lapor", () =>
		withTui([], { env: { EDITOR: "../editor.sh" } }, async (u) => {
			await u.say("/setelan");
			await u.see("Setelan ");
			for (let i = 0; i < 12; i++) u.key("down");
			u.key("enter");
			await u.see(/Animasi[\s\S]*Nyala ✓ +bawaan/);
			u.raw("2");
			await u.see(/Animasi +Mati/);
			u.key("esc");
			await u.say("/doctor");
			await u.see(/✓ Router +terjangkau/);
			await u.say("/lapor");
			await u.see("Laporan masalah");
			u.raw("1");
			await u.see("Tersimpan di");
			const logs = join(u.bench.data, "logs");
			const report = readFileSync(join(logs, readdirSync(logs).find((f) => f.startsWith("laporan-"))!), "utf8");
			assert.ok(!report.includes(MOCK_KEY) && !report.includes(u.bench.root) && !/Saldo/.test(report));
			await u.see(/^│ ›/m);
			u.type("awal");
			await u.see("│ › awal");
			u.key("ctrlG");
			await u.see("awal dan editor");
		}, (b) => {
			const file = join(b.root, "editor.sh");
			writeFileSync(file, '#!/bin/sh\nprintf " dan editor" >> "$1"\n');
			chmodSync(file, 0o755);
		}));

	test("peringatan bila dibuka di folder home", () =>
		withTui([], { homeIsProject: true }, async (u) => {
			await u.see("! Ini folder home-mu.");
		}));

	test("keluar dari akun menghapus kunci, chat tetap ada, dan bisa masuk lagi dari chat", () =>
		withTui([[/./, [{ text: "Oke." }]]], { env: { GRIPHUB_API_KEY: undefined } }, async (u) => {
			await u.see("saldo 100");
			await u.say("halo");
			await u.see("Oke.");
			await u.say("/logout");
			await u.see("Kunci dihapus dari perangkat ini");
			assert.ok(!existsSync(join(u.bench.data, "credentials.json")));
			await u.say("lagi");
			await u.see("Kunci API GripHub");
			u.paste(MOCK_KEY);
			u.key("enter");
			await u.see("Masuk. Saldomu");
			u.key("enter");
			await u.see(/› lagi[\s\S]*Oke\./);
		}, (b) => {
			b.setting({ language: "id" });
			writeFileSync(join(b.data, "credentials.json"), JSON.stringify({ version: 1, key: MOCK_KEY }), { mode: 0o600 });
		}));
});

test("QR isi saldo: matriksnya sama dengan yang sudah dibaca pemindai sebagai alamat portal", () => {
	// Diperiksa dengan pemindai QR OpenCV pada 22 Desember 2026, dari matriks dan dari baris terminalnya.
	assert.equal(QR_URL, "https://griphubrouter.web.id");
	assert.equal(createHash("sha256").update(qrMatrix().flat().map(Number).join("")).digest("hex"), "18a6812fddbb5d94565e1ff8243830021cfb237b9e9c00c82a7f2418427fedd7");
});

test("versi baru dikenali, dan versi yang sama atau lebih lama tidak ditawarkan", () => {
	for (const [a, b] of [["0.1.1", "0.1.0"], ["0.1.0-uji.10", "0.1.0-uji.9"], ["0.1.0", "0.1.0-uji.3"], ["0.2.0-uji.1", "0.1.0"]] as const) {
		assert.equal(newer(a, b), true, `${a} ${b}`);
		assert.equal(newer(b, a), false, `${b} ${a}`);
	}
	assert.equal(newer("0.1.0", "0.1.0"), false);
	assert.equal(newer("0.4.0", "0.4.0-uji.9"), true);
});

test("versi yang akan dipasang dibaca dari pasang.sh, supaya update tidak memasang yang lebih lama", () => {
	const { version } = JSON.parse(readFileSync(new URL("../packages/cli/package.json", import.meta.url), "utf8"));
	assert.equal(scriptVersion(readFileSync(new URL("../pasang.sh", import.meta.url), "utf8")), version, "pasang.sh dan package.json harus satu versi: npm run rilis");
	assert.equal(scriptVersion("echo halo"), null);
});

describe("perintah terminal", { concurrency: 4 }, () => {
	const withBench = async (o: MockOptions, body: (b: Bench) => Promise<void>) => {
		const b = await Bench.start(o);
		try {
			await body(b);
		} finally {
			await b.stop();
		}
	};
	const none = { GRIPHUB_API_KEY: undefined };

	test("login dari masukan, balance, models, doctor, logout", () =>
		withBench({ balance: 1_250 }, async (b) => {
			assert.equal((await b.run(["balance"], none)).code, 4);
			assert.equal((await b.run(["login"], none, BIN, "kunci-salah-000000000000\n")).code, 4);
			b.mock.opts.portalDown = b.mock.opts.creditsDown = true;
			assert.equal((await b.run(["login"], none, BIN, `${MOCK_KEY}\n`)).code, 1, "router bermasalah bukan kunci yang salah");
			b.mock.opts.portalDown = b.mock.opts.creditsDown = false;
			const login = await b.run(["login"], none, BIN, `${MOCK_KEY}\n`);
			assert.equal(login.code, 0, login.stderr);
			assert.match(login.stdout, /Saldomu 1\.250 kredit/);
			assert.ok(!(login.stdout + login.stderr).includes(MOCK_KEY));
			const balance = await b.run(["balance"], none);
			assert.match(balance.stdout, /Saldo 1\.250 kredit \(Rp 375\.000\)/);
			assert.doesNotMatch(balance.stdout, /\x1b/);
			assert.equal(JSON.parse((await b.run(["balance", "--json"], none)).stdout).balance, 1_250);
			const { stdout } = await b.run(["models"], none);
			assert.match(stdout, /gpt-5\.6-luna +bekerja .* [A-Z] [A-Z] [A-Z] - W\n/);
			assert.match(stdout, /claude-fable-5 +(?:✗|x) mati/);
			assert.match(stdout, /G gambar, P berpikir, T tool, D PDF, W cari web, \? belum diketahui[\s\S]*Hitungan token model Claude/);
			assert.equal((await b.run(["doctor"], none)).code, 0);
			const out = await b.run(["logout"], none);
			assert.match(out.stdout, /Kunci dihapus/);
			assert.ok(![...b.written().values()].some((x) => x.includes(MOCK_KEY)));
			assert.match((await b.run(["logout"])).stdout, /GRIPHUB_API_KEY/);
		}));

	test("kunci di argumen ditolak tanpa diulang", () =>
		withBench({}, async (b) => {
			const r = await b.run(["login", `--key=${MOCK_KEY}`]);
			assert.equal(r.code, 2);
			assert.ok(!(r.stdout + r.stderr).includes(MOCK_KEY));
		}));
});
