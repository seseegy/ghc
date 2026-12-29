/** Chat dari OpenCode sesudah diimpor: tampil di terminal dan HP, dan bisa dilanjutkan dengan model di sini. */

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { convertOpenCodeSession, OpenCodeImportError, saveOpenCodeSession } from "../packages/cli/src/import/opencode.ts";
import { Gambar } from "../packages/server/src/tampil.ts";
import { mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import { Tui } from "./fixtures/tui.ts";

after(selesai);

const T0 = Date.UTC(2026, 0, 2, 3, 4, 5);
const MODEL = { id: "model-penyedia-lain", providerID: "penyedia-lain", variant: "max" };
const tool = (id: string, name: string, input: unknown, metadata?: unknown) => ({ type: "tool", id, name, time: { created: T0 + 3, completed: T0 + 4 }, state: { status: "completed", input, content: [{ type: "text", text: `hasil ${id}` }], ...(metadata !== undefined && { metadata }) } });
const ekspor = (folder: string) => ({
	info: { id: "ses_lanjut_1", title: "Perbaiki login", time: { created: T0, updated: T0 }, location: { directory: folder } },
	messages: [
		{ id: "u1", type: "user", time: { created: T0 + 1 }, text: "Perbaiki login" },
		{
			id: "a1", type: "assistant", time: { created: T0 + 2, completed: T0 + 5 }, model: MODEL, finish: "tool-calls", tokens: { input: 10, output: 5 },
			content: [
				{ type: "reasoning", text: "Pikiran model lama" },
				tool("t1", "read", { filePath: `${folder}/src/masuk.ts` }),
				// Isi `metadata` milik OpenCode dan bisa berbentuk apa saja.
				tool("t2", "edit", { filePath: `${folder}/src/masuk.ts`, oldString: "a", newString: "b" }, { diff: { hunks: [] }, files: ["x"], sources: 3 }),
				tool("t3", "grep", { pattern: "login" }, { matches: { banyak: true } }),
				tool("t4", "web_search", { query: "x" }, { sources: "bukan daftar", problem: { a: 1 } }),
				tool("t5", "shell", { command: "npm test" }, { exit: 0, diff: 7 }),
			],
		},
		{ id: "a2", type: "assistant", time: { created: T0 + 6, completed: T0 + 7 }, model: MODEL, finish: "stop", tokens: {}, content: [{ type: "text", text: "Login sudah beres." }] },
	],
});

test("chat OpenCode yang diimpor bisa dilanjutkan dengan model yang dipilih di sini", async () => {
	const awal = await mesin();
	await awal.close();
	const { path } = saveOpenCodeSession(join(awal.data, "agent"), convertOpenCodeSession(ekspor(awal.project), { cwd: awal.project }));
	replies(() => ({ text: "Lanjut." }));
	const n = router.calls.length;
	const b = await mesin({}, { data: awal.data, project: awal.project, open: path });
	try {
		assert.equal(b.engine.currentModel(), "gpt-5.6-luna", "model penyedia lain tidak dipakai");
		await b.engine.send("teruskan");
		assert.equal(b.engine.session.getLastAssistantText(), "Lanjut.");
		const [c] = router.calls.slice(n);
		assert.equal(c!.body.model, "gpt-5.6-luna");
		const kirim = JSON.stringify(c!.body);
		for (const x of ["Perbaiki login", "Login sudah beres.", "hasil t2", "teruskan"]) assert.ok(kirim.includes(x), x);
		assert.ok(!kirim.includes("Pikiran model lama"), "pikiran model lain tidak dikirim ulang");
		// Judul langkah di HP menyebut berkasnya.
		const g = new Gambar("id", awal.project);
		const judul = b.entries().flatMap((e) => g.draw(e)).filter((x: any) => x.k === "call").map((x: any) => x.title);
		assert.deepEqual(judul.slice(0, 2), ["Membaca src/masuk.ts", "Mengubah src/masuk.ts"]);
	} finally {
		await b.close();
	}
});

test("chat OpenCode yang diimpor terbuka di terminal, juga dengan keterangan tool yang bentuknya asing", async () => {
	const u = await Tui.start({}, { open: "last" }, (b) => {
		saveOpenCodeSession(join(b.data, "agent"), convertOpenCodeSession(ekspor(b.project), { cwd: b.project }));
	});
	try {
		await u.see("Login sudah beres.");
		u.key("ctrlO");
		await u.see(/Mengubah src\/masuk\.ts/);
		await u.see(/npm test/);
	} finally {
		await u.stop();
	}
});

test("export OpenCode 1 ditolak dengan sebabnya, bukan disebut kosong", () => {
	const lama = { info: { id: "ses_1", title: "Lama", directory: "/p" }, messages: [{ info: { id: "m", role: "user" }, parts: [{ type: "text", text: "halo" }] }] };
	assert.throws(() => convertOpenCodeSession(lama, { cwd: "/p" }), (e: unknown) => e instanceof OpenCodeImportError && e.code === "old");
});
