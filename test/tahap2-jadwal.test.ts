import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { JadwalStore } from "@griphub-code/server";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";

test("Tahap 2 (#3, #6): jadwal read_only ke chat ask_risky tidak menulis berkas dan memulihkan mode & batas", async () => {
	const r = await Rumah.start(
		(call) => {
			const { user, rounds } = conversation(call.body);
			if (user.includes("TULIS_BERKAS")) {
				if (rounds === 0) return { tool: { name: "write", arguments: { path: "terlarang.txt", content: "tidak boleh" } } };
				return { text: "Ditolak sesuai mode." };
			}
			return { text: "Siap." };
		},
		{ rules: { schedule: 100 } },
	);
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "halo" });
		await r.quiet(k, c);

		// Atur batas kredit chat menjadi 2 kredit.
		await k.request({ t: "limits.set", chat: c.chat, session: 2 });
		assert.equal(((await k.request({ t: "chat.info", chat: c.chat })) as { limit: number }).limit, 2);

		// Tambahkan jadwal read_only berbatas 5 kredit yang sudah jatuh tempo.
		const sch = (await k.request({
			t: "schedule.add",
			message: "TULIS_BERKAS",
			chat: c.chat,
			kind: "once",
			runAt: Date.now() - 1000,
			maxCredits: 5,
			mode: "read_only",
		})) as { item: { id: string } };

		await r.until("giliran terjadwal selesai", () => {
			const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(sch.item.id);
			return Boolean(s && (s.lastRunAt || s.done || s.paused));
		}, 10_000);
		await r.quiet(k, c);

		assert.equal(existsSync(join(r.b.project, "terlarang.txt")), false, "jadwal read_only tidak boleh menulis berkas");
		const info = (await k.request({ t: "chat.info", chat: c.chat })) as { limit: number };
		assert.equal(info.limit, 2, "batas kredit chat semula (2) tidak boleh naik jadi 5");
		assert.equal(c.set?.mode, "ask_risky", "mode chat harus kembali ke ask_risky");
	} finally {
		await r.stop();
	}
});

test("Tahap 2 (#3): chat Bypass dengan jadwal ask_risky tetap bertanya izin", async () => {
	let asked = false;
	const r = await Rumah.start(
		(call) => {
			const { user, rounds } = conversation(call.body);
			if (user.includes("JADWAL_IZIN")) {
				if (rounds === 0) return { tool: { name: "bash", arguments: { command: "rm -rf lama" } } };
				return { text: "Oke berhenti." };
			}
			return { text: "Siap bypass." };
		},
		{ rules: { schedule: 100 } },
	);
	try {
		mkdirSync(join(r.b.project, "lama"), { recursive: true });
		mkdirSync(join(r.b.data, "server"), { recursive: true });
		writeFileSync(join(r.b.data, "server", "atur.json"), JSON.stringify({ bypass: true }));
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "halo", mode: "bypass" });
		await r.quiet(k, c);
		assert.equal(c.set?.mode, "bypass");

		await k.request({
			t: "schedule.add",
			message: "JADWAL_IZIN",
			chat: c.chat,
			kind: "once",
			runAt: Date.now() - 1000,
			maxCredits: 5,
			mode: "ask_risky",
		});

		await r.until("kartu izin muncul", () => {
			if (c.question?.kind === "permission") {
				asked = true;
				return true;
			}
			return false;
		}, 10_000);
		assert.equal(asked, true, "chat Bypass dengan jadwal ask_risky wajib meminta izin");
		await r.choose(k, c, "permission", "deny");
		await r.quiet(k, c);
		assert.equal(c.set?.mode, "bypass", "mode chat harus kembali ke bypass setelah giliran terjadwal selesai");
	} finally {
		await r.stop();
	}
});

test("Tahap 2 (#4): jadwal hanya dengan maxTurns berhenti di batasnya", async () => {
	let calls = 0;
	const r = await Rumah.start(
		(call) => {
			const { user } = conversation(call.body);
			if (user.includes("LOOP_TOOL")) {
				calls++;
				return { tool: { name: "find", arguments: { pattern: "*.ts" } } };
			}
			return { text: "Awal." };
		},
		{ rules: { schedule: 100 } },
	);
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "halo" });
		await r.quiet(k, c);

		await k.request({
			t: "schedule.add",
			message: "LOOP_TOOL",
			chat: c.chat,
			kind: "once",
			runAt: Date.now() - 1000,
			maxCredits: 0,
			maxTurns: 2,
			mode: "ask_risky",
		});

		await r.until("berhenti karena maxTurns", () => calls >= 2, 10_000);
		await wait(800);
		assert.ok(calls <= 2, `agent seharusnya berhenti di 2 giliran, bukan ${calls}`);
	} finally {
		await r.stop();
	}
});
