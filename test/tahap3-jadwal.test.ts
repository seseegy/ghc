import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { JadwalStore } from "@griphub-code/server";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";

test("Tahap 3 (#7, #10): schedule.add tanpa folder dengan chat diterima, tanpa keduanya ditolak, dan jadwal once selesai menolak resume", async () => {
	const r = await Rumah.start((call) => ({ text: `ok ${conversation(call.body).user}` }), { rules: { schedule: 100 } });
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "halo" });
		await r.quiet(k, c);

		await assert.rejects(() => k.request({ t: "schedule.add", message: "tanpa target", kind: "once", runAt: Date.now() + 60_000, maxCredits: 2, mode: "ask_risky" }));

		const added = (await k.request({ t: "schedule.add", message: "TERJADWAL_7", chat: c.chat, kind: "once", runAt: Date.now() - 1000, maxCredits: 2, mode: "ask_risky" })) as { item: { id: string; folder: string } };
		assert.equal(added.item.folder, r.b.project);

		await r.until("jadwal once selesai", () => {
			const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id);
			return Boolean(s?.done);
		}, 10_000);
		await assert.rejects(() => k.request({ t: "schedule.resume", schedule: added.item.id }));
		const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id)!;
		assert.equal(s.done, true);
		assert.equal(s.paused, false);
	} finally {
		await r.stop();
	}
});

test("Tahap 3 (#8): pesan terjadwal ke chat yang prosesnya sudah ditutup tetap berjalan", async () => {
	let sawClosed = false;
	const r = await Rumah.start(
		(call) => {
			const { user } = conversation(call.body);
			if (user.includes("CHAT_TUTUP")) sawClosed = true;
			return { text: `jawab ${user}` };
		},
		{ rules: { schedule: 100, idle: 0, watch: 100 } },
	);
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "awal" });
		await r.quiet(k, c);
		const chatId = c.chat;
		// Restart layanan agar proses chat lama pasti sudah tidak hidup.
		await r.down();
		await r.up();
		const k2 = await r.phone();
		const added = (await k2.request({ t: "schedule.add", message: "CHAT_TUTUP", chat: chatId, kind: "once", runAt: Date.now() - 1000, maxCredits: 3, mode: "ask_risky" })) as { item: { id: string } };
		await r.until("model menerima pesan terjadwal pada chat tertutup", () => sawClosed, 10_000);
		await r.until("jadwal tercatat selesai", () => new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id)?.done === true, 10_000);
	} finally {
		await r.stop();
	}
});

test("Tahap 3 (#9): kegagalan router dicatat sebagai gagal dan jadwal pending tidak jalan dobel", async () => {
	let failMode = false;
	const r = await Rumah.start(
		(call) => {
			if (failMode) return { error: { status: 401, body: { error: { message: "unauthorized" } } } };
			return { text: `ok ${conversation(call.body).user}` };
		},
		{ rules: { schedule: 100 } },
	);
	try {
		const k = await r.phone();
		const c = await r.chat(k, { ref: "r1", text: "awal" });
		await r.quiet(k, c);

		failMode = true;
		const added = (await k.request({ t: "schedule.add", message: "HARUS_GAGAL", chat: c.chat, kind: "once", runAt: Date.now() - 1000, maxCredits: 2, mode: "ask_risky" })) as { item: { id: string } };
		await r.until("jadwal gagal tercatat", () => {
			const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id);
			return Boolean(s && s.failures >= 1 && s.lastError);
		}, 10_000);
		const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id)!;
		assert.equal(Boolean(s.done), false, "jadwal yang gagal 401 tidak boleh tercatat selesai");

		// Simulasikan pending yang bertahan melewati restart: tidak boleh ikut due().
		const store = new JadwalStore(join(r.b.data, "server", "jadwal.json"));
		const pend = store.add({ name: "pending", message: "halo", chat: null, folder: r.b.project, kind: "once", runAt: Date.now() - 1000, maxCredits: 2, mode: "ask_risky" });
		store.markPending(pend.id);
		const reloaded = new JadwalStore(join(r.b.data, "server", "jadwal.json"));
		assert.equal(reloaded.due().run.some((x) => x.id === pend.id), false);
	} finally {
		await r.stop();
	}
});

test("Tahap 3 (#11): --branch di folder kotor gagal tegas tanpa berjalan di branch aktif", async () => {
	let ran = false;
	const r = await Rumah.start(
		(call) => {
			if (conversation(call.body).user.includes("BRANCH_KOTOR")) ran = true;
			return { text: "ok" };
		},
		{ rules: { schedule: 100 } },
	);
	try {
		spawnSync("git", ["init"], { cwd: r.b.project });
		spawnSync("git", ["config", "user.email", "t@example.com"], { cwd: r.b.project });
		spawnSync("git", ["config", "user.name", "Test"], { cwd: r.b.project });
		writeFileSync(join(r.b.project, "a.txt"), "1\n");
		spawnSync("git", ["add", "."], { cwd: r.b.project });
		spawnSync("git", ["commit", "-m", "init"], { cwd: r.b.project });
		// Buat working tree kotor.
		writeFileSync(join(r.b.project, "a.txt"), "kotor\n");

		const k = await r.phone();
		const added = (await k.request({ t: "schedule.add", message: "BRANCH_KOTOR", folder: r.b.project, kind: "once", runAt: Date.now() - 1000, maxCredits: 2, mode: "ask_risky", branch: true })) as { item: { id: string } };
		await r.until("jadwal branch kotor gagal tercatat", () => {
			const s = new JadwalStore(join(r.b.data, "server", "jadwal.json")).get(added.item.id);
			return Boolean(s && s.failures >= 1 && /dirty/i.test(s.lastError ?? ""));
		}, 10_000);
		await wait(300);
		assert.equal(ran, false, "pesan tidak boleh jalan di branch aktif saat --branch gagal");
	} finally {
		await r.stop();
	}
});
