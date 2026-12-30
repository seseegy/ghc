/** `griphub schedule` dan `/schedule`, dengan layanan sungguhan. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { atText, readArgs, readAt, readDraftArgs, readIn, readTime, readDays, readEvery, readTimes, readWeek, SCHEDULE, whenText } from "../packages/cli/src/schedule.ts";
import { BIN, type Bench } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { Tui } from "./fixtures/tui.ts";

const wib = (s: string) => Date.parse(`${s}:00+07:00`);

test("waktu yang diketik: jam, tanggal, jarak, dan hari, dalam dua bahasa", () => {
	const now = wib("2026-12-28T23:30");
	assert.equal(readTime("7:05"), "07:05");
	assert.equal(readTime("07.05"), "07:05");
	assert.equal(readTime("24:00"), null);
	assert.equal(readAt("23:45", now), wib("2026-12-28T23:45"));
	assert.equal(readAt("07:00", now), wib("2026-12-29T07:00"));
	assert.equal(readAt("2027-01-01 00:00", now), wib("2027-01-01T00:00"));
	assert.equal(readAt("2026-02-30 07:00", now), null);
	assert.equal(readAt("besok", now), null);
	assert.equal(readIn("2h", now), now + 7_200_000);
	assert.equal(readIn("30 menit", now), now + 1_800_000);
	assert.equal(readIn("0m", now), null);
	assert.deepEqual(readWeek("Senin 07.00"), { kind: "weekly", day: 1, time: "07:00" });
	assert.deepEqual(readWeek("sunday 7:00"), { kind: "weekly", day: 0, time: "07:00" });
	assert.equal(readWeek("hari 07:00"), null);
	assert.deepEqual(readWeek("kamis, senin 18:00,7.30"), { kind: "days", days: [1, 4], times: ["07:30", "18:00"] });
	assert.deepEqual(readTimes("07:00, 18:00", "workdays"), { kind: "days", days: [1, 2, 3, 4, 5], times: ["07:00", "18:00"] });
	assert.deepEqual(readTimes("07:00", "workdays"), { kind: "workdays", time: "07:00" });
	assert.equal(readTimes("07:00,25:00", "daily"), null);
	assert.deepEqual(readDays("sabtu minggu"), [0, 6]);
	assert.deepEqual(readEvery("30m"), { kind: "every", every: 30 });
	assert.deepEqual(readEvery("2 jam 08:00-22:00"), { kind: "every", every: 120, from: "08:00", to: "22:00" });
	assert.deepEqual(readEvery("30m", "22.00 - 6.00", "sen,kam"), { kind: "every", every: 30, from: "22:00", to: "06:00", days: [1, 4] });
	for (const bad of ["4m", "2d", "30", "30m 08:00", "30m 08:00-08:00", "sering"]) assert.equal(readEvery(bad), null, bad);
	assert.equal(whenText({ kind: "every", every: 90, from: "08:00", to: "22:00", days: [1, 0] }, "id"), "tiap 1 jam 30 menit dari 08.00 sampai 22.00, hanya Sen, Min");
	assert.equal(whenText({ kind: "days", days: [0, 1, 2, 3, 4, 5, 6], times: ["07:00", "18:00"] }, "id"), "setiap hari 07.00, 18.00");
	assert.equal(whenText({ kind: "days", days: [1, 4], times: ["07:00"] }, "en"), "every Mon, Thu 07:00");
	assert.equal(atText(wib("2026-12-28T23:45"), "id", now), "hari ini 23.45");
	assert.equal(atText(wib("2026-12-29T00:05"), "id", now), "besok 00.05");
	assert.equal(atText(wib("2027-01-01T02:00"), "id", now), "Jum 1 Jan 2027 02.00");
	assert.equal(atText(wib("2027-01-01T02:00"), "en", now), "Fri 1 Jan 2027 02:00");
	assert.equal(whenText({ kind: "weekly", day: 1, time: "07:00" }, "id"), "setiap Senin 07.00");
});

test("pilihan baris perintah: satu waktu, batas yang masuk akal, dan yang tidak dikenal ditolak", () => {
	const read = (...a: string[]) => {
		const x = readArgs(a);
		return x.bad ?? readDraftArgs(x, "id", process.cwd(), wib("2026-12-28T12:00"), { credits: 10, minutes: 30 });
	};
	const t = SCHEDULE.id;
	assert.equal(read("pesan"), t.noWhen);
	assert.equal(read("pesan", "--daily", "02:00", "--in", "1h"), t.noWhen);
	assert.equal(read("--daily", "02:00"), t.noText);
	assert.equal(read("pesan", "--daily", "25:00"), t.badWhen("25:00"));
	assert.equal(read("pesan", "--daily", "02:00", "--credits", "0"), t.badNumber("--credits"));
	assert.equal(read("pesan", "--daily", "02:00", "--credits", "banyak"), t.badNumber("--credits"));
	assert.equal(read("pesan", "--daily", "02:00", "--chat", "x", "--folder", "."), t.twoTargets);
	assert.equal(read("pesan", "--dayli", "02:00"), "--dayli");
	const d = read("jalankan tes", "--daily=02:00", "--read", "--allow", "npm run lint", "--allow=make cek", "--branch", "--suggest-after", "15", "--credits", "2,5");
	assert.equal(read("pesan", "--daily", "02:00", "--deny", "--wait"), t.badOption("--deny --wait"));
	const e = read("pesan", "--daily", "02:00", "--per-day", "30", "--wait");
	assert.ok(typeof e === "object" && e.perDay === 30 && e.need === "wait");
	assert.equal(read("pesan", "--every", "30m"), t.noDay);
	assert.equal(read("pesan", "--daily", "02:00", "--between", "08:00-22:00"), t.onlyEvery);
	assert.equal(read("pesan", "--daily", "02:00", "--when", "ok"), t.noCommand);
	assert.equal(read("pesan", "--daily", "02:00", "--if", "npm test", "--when", "always"), t.badOption("--when always"));
	assert.equal(read("pesan", "--daily", "02:00", "--run", "npm audit"), t.twoTasks);
	const f = read("cari sebabnya", "--every", "30m", "--if", "npm test", "--per-day", "30");
	assert.ok(typeof f === "object");
	assert.deepEqual([f.when, f.check, f.only, f.perDay], [{ kind: "every", every: 30 }, { command: "npm test", on: "failed", approved: true }, undefined, 30]);
	const g = read("--run", "npm audit", "--daily", "08:00", "--tell", "changed");
	assert.ok(typeof g === "object");
	assert.deepEqual([g.text, g.check, g.only], ["npm audit", { command: "npm audit", on: "changed", approved: true }, true]);
	assert.deepEqual(d, { text: "jalankan tes", when: { kind: "daily", time: "02:00" }, credits: 2.5, minutes: 30, perm: "read", allow: ["npm run lint", "make cek"], branch: true, folder: process.cwd(), answer: 15 });
});

/** Tanpa spawnSync: router tiruan tes di sebelahnya hidup di proses ini juga, dan ikut berhenti menjawab. */
const cli = async (b: Bench, ...args: string[]) => {
	const r = await b.run(["automation", ...args], { ...env(b), LANG: "id_ID.UTF-8" });
	return { code: r.code, out: r.stdout.trim(), err: r.stderr.trim() };
};

suite("jadwal dari terminal", { concurrency: 2 }, () => {
	test("griphub schedule: tambah, daftar, jeda, lanjut, hapus, dan --json", async (t) => {
		const r = await Rumah.start((c) => ({ text: conversation(c.body).user }), { rules: { schedule: 50 }, setting: { language: "id" } });
		t.after(() => r.stop());
		assert.match((await cli(r.b)).out, /Belum ada otomasi/);
		const add = await cli(r.b, "add", "jalankan tes", "--daily", "02:00", "--credits", "5", "--name", "Malam");
		assert.equal(add.out, "Dijadwalkan: Malam, setiap hari 02.00.");
		assert.equal(add.code, 0);
		await cli(r.b, "add", "sekali", "--at", "2027-06-01 07:00");
		const list = (await cli(r.b, "list")).out;
		assert.match(list, /^1 {2}Malam {2}setiap hari 02\.00, berikutnya .* 02\.00\n {3}chat baru di proyek, 5 kredit, tanya\n2 {2}sekali {2}sekali, Sel 1 Jun( 2027)? 07\.00/);
		const rows = (await cli(r.b, "list", "--json")).out.split("\n").map((l) => JSON.parse(l));
		assert.equal(rows[0].credits, 5);
		assert.equal(rows[0].on, true);
		assert.equal((await cli(r.b, "history", "1")).out, "Malam belum pernah jalan.");
		assert.equal((await cli(r.b, "run", "1")).out, "Dijalankan sekarang: Malam. Jadwalnya tidak bergeser.");
		await r.until("jalannya selesai", async () => /berhasil/.test((await cli(r.b, "history", "1")).out));
		assert.match((await cli(r.b, "history", "1")).out, /^hari ini \d\d\.\d\d {2}berhasil, .*dijalankan sendiri$/);
		// Nama lamanya tetap jalan.
		assert.equal((await r.b.run(["schedule", "list", "--json"], env(r.b))).stdout.trim().split("\n").length, 2);
		assert.equal((await cli(r.b, "pause", "1")).out, "Dijeda: Malam.");
		assert.match((await cli(r.b, "list")).out, /Malam {2}setiap hari 02\.00, dijeda/);
		assert.match((await cli(r.b, "resume", rows[0].id)).out, /^Dilanjutkan: Malam, berikutnya .* 02\.00\.$/);
		assert.equal((await cli(r.b, "remove", rows[0].id)).out, "Dihapus: Malam.");
		assert.equal((await cli(r.b, "remove", "9")).code, 2);
		const no = await cli(r.b, "add", "x", "--daily", "02:00", "--bypass");
		assert.equal(no.code, 1);
		assert.match(no.err, /Bypass/);
		assert.equal((await cli(r.b, "add", "x", "--at", "2020-01-01 00:00")).code, 1);
		// Layanan mati: daftarnya masih terbaca, tetapi tidak ada yang bisa diubah.
		await r.down();
		const off = await cli(r.b, "list");
		assert.match(off.out, /sekali/);
		assert.match(off.err, /Layanan server tidak jalan/);
		assert.match((await cli(r.b, "add", "x", "--daily", "02:00")).err, /Layanan server belum jalan/);
	});

	test("griphub automation: perintah saja dan syarat, lalu disetujui lagi setelah skripnya berubah", async (t) => {
		const r = await Rumah.start((c) => ({ text: conversation(c.body).user }), { rules: { schedule: 50 }, setting: { language: "id" } });
		t.after(() => r.stop());
		const script = join(r.b.project, "cek.sh");
		writeFileSync(script, "#!/bin/sh\necho aman\n", { mode: 0o755 });
		const add = await cli(r.b, "add", "--run", "./cek.sh", "--weekly", "senin,kamis 08:00,20:00", "--tell", "always", "--name", "Audit");
		assert.equal(add.err, "");
		assert.equal(add.out, "Dijadwalkan: Audit, setiap Sen, Kam 08.00, 20.00.\nPerintah saja, tanpa agent, dikabari setiap selesai.");
		assert.equal((await cli(r.b, "add", "perbaiki", "--every", "30m", "--if", "./cek.sh")).code, 2, "selang dengan agent wajib punya batas sehari");
		await cli(r.b, "run", "1");
		await r.until("perintahnya selesai", async () => /aman/.test((await cli(r.b, "history", "1")).out));
		assert.match((await cli(r.b, "list")).out, /Audit {2}setiap Sen, Kam 08\.00, 20\.00, berikutnya .*\n {3}perintah saja, tanpa agent, dikabari setiap selesai, /);
		writeFileSync(script, "#!/bin/sh\necho lain\n", { mode: 0o755 });
		await cli(r.b, "run", "1");
		await r.until("dijeda", async () => /skrip yang dijalankannya berubah/.test((await cli(r.b, "list")).out));
		assert.match((await cli(r.b, "resume", "1")).out, /Audit/);
		assert.doesNotMatch((await cli(r.b, "list")).out, /berubah,|dijeda/);
	});

	test("/schedule: memilih waktu dan batas di kartu, diurus dari daftar, dan hasilnya terbaca di terminal", async () => {
		const u = await Tui.start({ reply: (c) => ({ text: `Beres: ${conversation(c.body).user}` }) }, { columns: 100 });
		const serve = () => spawn(process.execPath, [...PRELOAD, BIN, "server", "jalan"], { cwd: u.bench.root, env: { ...env(u.bench), MOCK_KEEP: "1", GRIPHUB_TEST_RULES: JSON.stringify({ schedule: 50, scan: 300 }) }, stdio: "ignore" });
		let service = serve();
		try {
			await u.see("saldo 100");
			for (let i = 0; i < 600 && !existsSync(join(u.bench.data, "server", "berjalan.json")); i++) await wait(25);
			await u.say("/schedule jalankan semua tes");
			await u.see("Kapan dikirim?");
			u.type("1");
			await u.see(/Jadwalkan[\s\S]*Batas +10 kredit[\s\S]*Izin +tanya/);
			// Batas diubah di tempat.
			u.type("4");
			await u.see("Batas kredit sekali jalan");
			u.key("backspace", "backspace");
			u.type("3");
			u.key("enter");
			await u.see(/Batas +3 kredit/);
			u.type("1");
			await u.see(/Dijadwalkan: jalankan semua tes, sekali, (?:hari ini|besok) \d\d\.\d\d\./);
			const file = join(u.bench.data, "server", "jadwal.json");
			const s = JSON.parse(readFileSync(file, "utf8")).data[0];
			assert.equal(s.credits, 3);
			assert.equal(s.chat, null);
			assert.equal(s.perm, "ask");
			await u.say("/jadwal");
			await u.see(/Otomasi baru[\s\S]*jalankan semua tes/);
			u.type("2");
			await u.see(/3\.? *Jeda/);
			u.type("3");
			await u.see("Dijeda: jalankan semua tes.");
			await u.see(/jalankan semua tes[\s\S]*dijeda/);
			u.key("esc");
			const down = new Promise((r) => service.once("exit", r));
			service.kill();
			await down;
			const at = Date.now() - 2_000;
			writeFileSync(file, JSON.stringify({ version: 1, data: [{ ...s, when: { kind: "once", at }, next: at, on: true }] }));
			service = serve();
			const last = () => JSON.parse(readFileSync(file, "utf8")).data[0].last;
			for (let i = 0; i < 800 && last()?.over !== "ok"; i++) await wait(25);
			assert.equal(last().over, "ok", JSON.stringify(last()));
			service.kill();
			const again = u.again({ open: "last", columns: 100 });
			try {
				await again.see(/jalankan semua tes\s*\n\s*Otomasi · hari ini \d\d\.\d\d[\s\S]*Beres: jalankan semua tes/);
			} finally {
				await again.kill();
			}
		} finally {
			service.kill();
			await u.stop();
		}
	});

	test("tanpa layanan, /schedule menjelaskan apa yang harus dinyalakan", async () => {
		const u = await Tui.start({}, { columns: 100 });
		try {
			await u.see("saldo 100");
			await u.say("/schedule nanti saja");
			await u.see("Layanan server belum jalan");
		} finally {
			await u.stop();
		}
	});
});
