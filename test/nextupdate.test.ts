import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import {
	AUTO_SNAPSHOT_KEEP,
	autoSnapshot,
	BackupError,
	computeActivity,
	createBackup,
	dayWib,
	inspectAndVerifyArchive,
	listSnapshots,
	quartileLevels,
	restoreBackup,
	restoreLastSnapshot,
} from "@griphub-code/core";
import { JadwalStore } from "@griphub-code/server";
import { formatAskAnswer, parseAskQuestions } from "../packages/cli/src/agent/tools.ts";
import { mergeSuggestions, parseNextBlock, ruleSuggestions, stripNextBlock } from "../packages/cli/src/agent/suggestions.ts";
import { speed } from "../packages/cli/src/format.ts";
import { renderActivity } from "../packages/cli/src/stats.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";
import { ask as askCard } from "../packages/server/src/kartu.ts";

function makeTmp(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

// --- Draft 1: tok/s ---------------------------------------------------------------------------------------------------

test("Draft 1: speed() memformat >=100 sebagai bilangan bulat dan <100 satu desimal", () => {
	assert.equal(speed(1580.4, "id"), "1.580 tok/s");
	assert.equal(speed(1580.4, "en"), "1,580 tok/s");
	assert.equal(speed(4.24, "id"), "4,2 tok/s");
	assert.equal(speed(4.24, "en"), "4.2 tok/s");
});

// --- Draft 3: Backup & restore ----------------------------------------------------------------------------------------

test("Draft 3: backup dan restore round-trip, tanpa kunci secara bawaan, dan merge tanpa menimpa", () => {
	const src = makeTmp("ghc-bak-src-");
	const dst = makeTmp("ghc-bak-dst-");
	const out = join(makeTmp("ghc-bak-out-"), "bak.tgz");
	try {
		mkdirSync(join(src, "agent/sessions/p1"), { recursive: true });
		mkdirSync(join(src, "memory"), { recursive: true });
		writeFileSync(join(src, "settings.json"), JSON.stringify({ version: 1, data: { theme: "dark" } }));
		writeFileSync(join(src, "credentials.json"), JSON.stringify({ key: "ghp_secret_must_not_leak_1234567890" }));
		writeFileSync(join(src, "agent/sessions/p1/chat1.jsonl"), '{"type":"session","id":"c1","cwd":"/proj"}\n');
		writeFileSync(join(src, "memory/user.md"), "Suka jawaban singkat.\n");

		const res = createBackup({ dir: src, out, appVersion: "0.5.2" });
		assert.ok(!res.manifest.files.some((f) => f.path.includes("credentials")));
		assert.equal(res.manifest.encrypted, false);

		// Dry run tidak menulis apa pun.
		const dry = restoreBackup(out, { dir: dst, dryRun: true });
		assert.equal(dry.added.length, 3);
		assert.ok(!existsSync(join(dst, "settings.json")));

		// Restore penuh ke folder kosong.
		const done = restoreBackup(out, { dir: dst });
		assert.equal(done.added.length, 3);
		assert.equal(readFileSync(join(dst, "memory/user.md"), "utf8"), "Suka jawaban singkat.\n");

		// Restore ulang ke folder berisi tidak menimpa chat maupun setelan bentrok.
		writeFileSync(join(dst, "settings.json"), JSON.stringify({ version: 1, data: { theme: "light" } }));
		const again = restoreBackup(out, { dir: dst });
		assert.deepEqual(again.conflicts, ["settings.json"]);
		assert.ok(readFileSync(join(dst, "settings.json"), "utf8").includes("light"));
	} finally {
		rmSync(src, { recursive: true, force: true });
		rmSync(dst, { recursive: true, force: true });
	}
});

test("Draft 3: backup terenkripsi menolak passphrase salah dan arsip rusak tanpa menulis apa pun", () => {
	const src = makeTmp("ghc-bak-enc-");
	const dst = makeTmp("ghc-bak-enc-dst-");
	const out = join(makeTmp("ghc-bak-enc-out-"), "enc.tgz");
	try {
		writeFileSync(join(src, "credentials.json"), '{"key":"abc"}');
		writeFileSync(join(src, "settings.json"), '{"version":1,"data":{}}');
		const res = createBackup({ dir: src, out, appVersion: "0.5.2", withKeys: true, passphrase: "rahasia-panjang-123" });
		assert.equal(res.manifest.encrypted, true);
		assert.ok(res.manifest.withKeys);

		assert.throws(() => restoreBackup(out, { dir: dst, passphrase: "salah" }), (e: unknown) => e instanceof BackupError && e.code === "bad_passphrase");
		assert.ok(!existsSync(join(dst, "settings.json")));

		// Terpotong ditolak.
		const trunc = join(src, "trunc.tgz");
		writeFileSync(trunc, readFileSync(out).subarray(0, 24));
		assert.throws(() => restoreBackup(trunc, { dir: dst, passphrase: "rahasia-panjang-123" }), (e: unknown) => e instanceof BackupError);

		// Format lebih baru ditolak.
		assert.throws(() => inspectAndVerifyArchive(gzipSync(Buffer.from("not-a-tar"))), (e: unknown) => e instanceof BackupError);
	} finally {
		rmSync(src, { recursive: true, force: true });
		rmSync(dst, { recursive: true, force: true });
	}
});

test("Draft 3: autoSnapshot menyimpan paling banyak 3 snapshot dan restoreLastSnapshot memulihkan terbaru", () => {
	const dir = makeTmp("ghc-snap-");
	const dst = makeTmp("ghc-snap-dst-");
	try {
		writeFileSync(join(dir, "settings.json"), '{"version":1,"data":{"v":1}}');
		for (let i = 0; i < 5; i++) {
			autoSnapshot(dir, `0.5.${i}`, new Date(Date.UTC(2026, 11, 20 + i)));
		}
		assert.equal(listSnapshots(dir).length, AUTO_SNAPSHOT_KEEP);
		const last = restoreLastSnapshot({ fromDir: dir, dir: dst });
		assert.ok(last.plan.added.includes("settings.json"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
		rmSync(dst, { recursive: true, force: true });
	}
});

// --- Draft 5: Grafik aktivitas ----------------------------------------------------------------------------------------

test("Draft 5: batas hari WIB, abaikan unsent, kuartil rata, dan render CLI lebar 40/80/160 + ASCII", () => {
	assert.equal(dayWib(Date.parse("2026-12-26T16:59:59Z")), "2026-12-26"); // 23:59:59 WIB
	assert.equal(dayWib(Date.parse("2026-12-26T17:00:00Z")), "2026-12-27"); // 00:00:00 WIB

	// Semua nilai sama tidak boleh jadi level 4 semua.
	assert.deepEqual(quartileLevels([5, 5, 5, 0]), [2, 2, 2, 0]);

	const dir = makeTmp("ghc-act-");
	try {
		mkdirSync(join(dir, "agent/sessions/p1"), { recursive: true });
		const rows = [
			JSON.stringify({ type: "session", id: "s1", cwd: "/proj/a" }),
			JSON.stringify({ type: "custom", customType: "griphub.result", data: { at: Date.parse("2026-12-26T16:59:00Z"), summary: { requests: 1, credits: 1.2, ms: 5000, changed: true, models: ["m1"] } } }),
			JSON.stringify({ type: "custom", customType: "griphub.result", data: { at: Date.parse("2026-12-26T17:01:00Z"), summary: { requests: 1, credits: 0.8, ms: 3000, changed: false, models: ["m1"] } } }),
			// Giliran unsent tidak boleh dihitung.
			JSON.stringify({ type: "custom", customType: "griphub.result", data: { at: Date.parse("2026-12-26T17:02:00Z"), summary: { requests: 0, credits: 0, ms: 500, unsent: true, error: { kind: "network" }, models: [] } } }),
		];
		writeFileSync(join(dir, "agent/sessions/p1/s1.jsonl"), `${rows.join("\n")}\n`);
		const r = computeActivity({ dir, by: "turns", now: Date.parse("2026-12-27T05:00:00Z") });
		assert.equal(r.total, 2);
		assert.equal(r.days.find((d) => d.date === "2026-12-26")?.turns, 1);
		assert.equal(r.days.find((d) => d.date === "2026-12-27")?.turns, 1);

		const ascii = makeStyle({ depth: 0, appearance: "dark", unicode: false, animate: false, bare: true });
		for (const width of [40, 80, 160]) {
			const lines = renderActivity(r, { width, s: ascii, lang: "id", depth: 0, unicode: false });
			assert.ok(lines.length >= 10);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// --- Draft 8: ask tool ------------------------------------------------------------------------------------------------

test("Draft 8: validasi 1..10 pertanyaan, tolak 11, urutkan recommended, dan kartu HP", () => {
	const makeQ = (i: number) => ({
		question: `Pertanyaan ${i}?`,
		header: `Q${i}`,
		options: [
			{ label: "Biasa" },
			{ label: "Pilihan utama", recommended: true },
		],
	});
	const ok1 = parseAskQuestions([makeQ(1)]);
	assert.ok(ok1.ok);
	assert.equal(ok1.questions[0]!.options[0]!.label, "Pilihan utama");

	const ok10 = parseAskQuestions(Array.from({ length: 10 }, (_, i) => makeQ(i + 1)));
	assert.ok(ok10.ok);

	const bad11 = parseAskQuestions(Array.from({ length: 11 }, (_, i) => makeQ(i + 1)));
	assert.ok(!bad11.ok);

	assert.ok(formatAskAnswer({ cancelled: true }).includes("did not answer"));
	const card = askCard(ok1.questions).card("id");
	assert.ok(card.options.some((o) => o.id === "custom"));
	assert.ok(card.options.some((o) => o.id === "cancel"));
});

// --- Draft 9: Jadwal --------------------------------------------------------------------------------------------------

test("Draft 9: kirim nanti jalan sekali, rutin terlewat dilewati, wajib batas kredit, dan 3 gagal auto-jeda", () => {
	const dir = makeTmp("ghc-sch-");
	try {
		const store = new JadwalStore(join(dir, "jadwal.json"));
		assert.throws(() => store.add({ name: "tanpa batas", message: "hai", chat: null, folder: "/p", kind: "once", runAt: 1000, maxCredits: 0, mode: "ask_risky" }));

		const once = store.add({ name: "sekali", message: "lanjut", chat: null, folder: "/p", kind: "once", runAt: 1_000, maxCredits: 5, mode: "ask_risky" }, 500);
		assert.equal(store.due(2_000).run.map((x) => x.id).includes(once.id), true);

		const rec = store.add({ name: "harian", message: "tes", chat: null, folder: "/p", kind: "daily", hour: 7, minute: 0, maxCredits: 5, mode: "ask_risky" }, Date.parse("2026-12-26T20:00:00Z"));
		const dueLater = store.due(rec.nextRunAt! + 10 * 60_000);
		assert.equal(dueLater.skipped.length, 1);

		// 3 kegagalan berturut-turut menjeda jadwal.
		const fail = store.add({ name: "gagal", message: "coba", chat: null, folder: "/p", kind: "daily", hour: 9, minute: 0, maxCredits: 2, mode: "ask_risky" });
		store.markRun(fail.id, false, "e1");
		store.markRun(fail.id, false, "e2");
		const paused = store.markRun(fail.id, false, "e3");
		assert.equal(paused?.paused, true);
		assert.equal(paused?.pausedReason, "failures");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// --- Draft 11: Saran prompt lanjutan ----------------------------------------------------------------------------------

test("Draft 11: blok <next> dibuang dari teks, rahasia disaring, dan aturan tetap jalan bila blok rusak", () => {
	const raw = "Selesai.\n\n<next>\nJalankan tes\nPush ke main\nghp_abcdefghijklmnopqrstuvwxyz1234567890\n</next>";
	const parsed = parseNextBlock(raw);
	assert.equal(parsed.clean, "Selesai.");
	assert.deepEqual(parsed.suggestions, ["Jalankan tes", "Push ke main"]);
	assert.equal(stripNextBlock(raw), "Selesai.");

	const broken = "Halo.<next>tidak ditutup";
	assert.ok(!stripNextBlock(broken).includes("<next>"));

	const rules = ruleSuggestions({ testsFailed: true, changed: true }, "id");
	const merged = mergeSuggestions(rules, parsed.suggestions, 3);
	assert.equal(merged.length, 3);
	assert.equal(merged[0]!.from, "rule");
});
