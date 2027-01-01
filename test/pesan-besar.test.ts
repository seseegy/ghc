/** Pesan yang sangat besar, biasanya tempelan log: biayanya ditunjukkan sebelum terkirim. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { withTui } from "./fixtures/tui.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = Array.from({ length: 2_000 }, (_, i) => `baris ${i + 1} ${"x".repeat(40)}`).join("\n");

test("tempelan besar ditanyakan dulu: kembali tidak mengirim apa pun, dan kirim mengirimnya utuh", () =>
	withTui({ reply: () => ({ text: "Siap." }) }, { columns: 80, rows: 30 }, async (u) => {
		await u.see(/^│ ›/m);
		u.paste(log);
		await u.see(/Tempelan 2000 baris/);
		u.key("enter");
		const card = await u.see(/Pesan ini sangat besar/);
		assert.match(card, /token/);
		assert.match(card, /kredit/);
		await sleep(350);
		// Enter tidak memilih apa pun: yang mahal harus dipilih dengan sengaja.
		u.key("enter");
		await sleep(200);
		assert.match(await u.screen(), /Pesan ini sangat besar/);
		assert.equal(u.bench.mock.calls.length, 0);
		u.raw("1");
		await u.gone(/Pesan ini sangat besar/);
		await u.see(/› \[Tempelan 2000 baris\]/);
		assert.equal(u.bench.mock.calls.length, 0);

		u.key("enter");
		await u.answer("Pesan ini sangat besar", "2");
		await u.see(/Siap\./);
		assert.match(JSON.stringify(u.bench.mock.calls.at(-1)!.body), /baris 2000 x/);
	}));

test("dimatikan di setelan: tempelan besar langsung terkirim", () =>
	withTui({ reply: () => ({ text: "Siap." }) }, { columns: 80, rows: 30, settled: false }, async (u) => {
		await u.see(/^│ ›/m);
		u.paste(log);
		await u.see(/Tempelan 2000 baris/);
		u.key("enter");
		await u.see(/Siap\./);
		assert.match(JSON.stringify(u.bench.mock.calls.at(-1)!.body), /baris 2000 x/);
	}, (b) => b.setting({ language: "id", askBig: false })));

test("pesan biasa langsung terkirim tanpa kartu", () =>
	withTui({ reply: () => ({ text: "Siap." }) }, {}, async (u) => {
		await u.say("halo");
		await u.see(/Siap\./);
		assert.doesNotMatch(await u.all(), /Pesan ini sangat besar/);
	}));
