/** `/diff`, `/commit`, dan `/redo` dari ujung ke ujung, dan petunjuk saat `edit` gagal. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, test } from "node:test";
import { conversation, type Script } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Uji", "-c", "user.email=uji@example.com", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const WHO = { GIT_AUTHOR_NAME: "Uji", GIT_AUTHOR_EMAIL: "uji@example.com", GIT_COMMITTER_NAME: "Uji", GIT_COMMITTER_EMAIL: "uji@example.com" };
const repo = (b: { project: string; put: (f: string, x: string) => void }) => {
	b.put("src/form.js", "export function validate(email) {\n\treturn email.length > 0;\n}\n");
	b.put("milikku.txt", "lama\n");
	git(b.project, "init", "-qb", "main");
	git(b.project, "add", "-A");
	git(b.project, "commit", "-qm", "Buat form pendaftaran");
	b.put("milikku.txt", "sedang kukerjakan\n");
};
const work: Script = [
	/validasi/i,
	[
		{ tools: [call("edit", { path: "src/form.js", edits: [{ oldText: "email.length > 0", newText: "isEmail(email)" }] }), call("write", { path: "src/email.js", content: "export const isEmail = (s) => /@/.test(s);\n" })] },
		{ text: "Validasi selesai." },
	],
];
const message: Script = [/^What the user asked for|^Recent commit/, [{ text: "Tambah validasi email" }]];

const until = async (ok: () => boolean) => {
	for (let i = 0; i < 400 && !ok(); i++) await sleep(25);
};

describe("perubahan", { concurrency: 3 }, () => {
	test("tinjau per berkas, tandai, lalu commit hanya yang diubah agent", () =>
		withTui([message, work], { env: WHO }, async (u) => {
			const all = () => readFileSync(join(u.bench.project, "src/form.js"), "utf8");
			await u.say("Tambahkan validasi email");
			await u.see("✓ Selesai");
			await u.say("/diff");
			await u.see("Perubahan di chat ini · 2 berkas");
			assert.match(await u.see(/2 belum ditinjau/), /src\/form\.js +\+1 −1/);
			u.key("enter");
			const first = await u.see("src/email.js · 1/2");
			assert.match(first, /1 \+ export const isEmail/);
			assert.match(first, /1 \+/);
			u.raw("1");
			const second = await u.see("src/form.js · 2/2");
			assert.match(second, /2 − *return email\.length > 0/);
			assert.match(second, /2 \+ *return isEmail\(email\)/);
			u.raw("2");
			await u.see(/1 belum ditinjau/);
			assert.match(await u.screen(), /src\/email\.js ✓/);
			u.key("esc");

			await u.say("/commit");
			const list = await u.see("Berkas untuk commit · 2 dari 3");
			assert.match(list, /milikku\.txt +diubah/);
			assert.ok(!/milikku\.txt ✓/.test(list));
			u.key("enter");
			await u.answer("Commit 2 berkas ke main", "1");
			await u.see(/Commit [0-9a-f]{7}: Tambah validasi email/);
			assert.deepEqual(git(u.bench.project, "show", "--name-only", "--format=%s", "HEAD").trim().split("\n").filter(Boolean), ["Tambah validasi email", "src/email.js", "src/form.js"]);
			assert.equal(git(u.bench.project, "status", "--short").trim(), "M milikku.txt");
			assert.match(all(), /isEmail/);
			// Model pembuat pesan melihat permintaan, gaya commit lama, dan diff, dan biayanya tercatat.
			const asked = u.bench.mock.calls.find((c) => /^What the user asked for/.test(conversation(c.body).user))!;
			const text = conversation(asked.body).user;
			assert.match(text, /Tambahkan validasi email[\s\S]*Buat form pendaftaran[\s\S]*isEmail/);
			assert.ok(!text.includes("sedang kukerjakan"));
			await u.say("/cost");
			await u.see(/Termasuk: pesan commit 0,01/);
		}, repo));

	test("pesan otomatis gagal: ditulis sendiri; hook menolak: alasannya tampil dan bisa diulang", () =>
		withTui([[/^What the user asked for/, [{ error: { status: 400, body: { error: "Invalid request", code: "invalid_request" } } }]], work], { env: WHO }, async (u) => {
			await u.say("Tambahkan validasi email");
			await u.see("✓ Selesai");
			await u.say("/commit");
			await u.see("Berkas untuk commit");
			u.key("enter");
			await u.answer("Pesan tidak bisa dibuat otomatis", "1");
			await u.see("Judul commit");
			u.type("Judulku");
			u.key("enter");
			await u.answer(/Judulku[\s\S]*1 {2}Commit/, "1");
			await u.see("Git menolak commit ini");
			await u.see("lint gagal");
			writeFileSync(join(u.bench.project, ".git/hooks/pre-commit"), "#!/bin/sh\nexit 0\n");
			await u.answer("lint gagal", "1");
			await u.see(/Commit [0-9a-f]{7}: Judulku/);
		}, (b) => {
			repo(b);
			b.put(".git/hooks/pre-commit", "#!/bin/sh\necho 'lint gagal'\nexit 1\n");
			execFileSync("chmod", ["+x", join(b.project, ".git/hooks/pre-commit")]);
		}));

	test("rahasia di isi commit diperingatkan, dan .env tidak terpilih sendiri", () =>
		withTui([[/^Recent|^What/, [{ text: "Tambah setelan" }]]], { env: WHO }, async (u) => {
			await u.say("/commit");
			const list = await u.see("Berkas untuk commit · 2 dari 3");
			assert.match(list, /\.env +baru · ! berkas rahasia/);
			u.key("enter");
			await u.see(/Isinya tampak memuat rahasia: src\/setelan\.js \(token GitHub\)/);
			await sleep(350);
			u.key("esc");
			await u.see("Commit dibatalkan");
			// Rahasianya disamarkan sebelum dikirim ke model.
			assert.ok(!JSON.stringify(u.bench.mock.calls.map((c) => c.body)).includes("ghp_"));
			assert.equal(git(u.bench.project, "rev-list", "--count", "HEAD").trim(), "1");
		}, (b) => {
			repo(b);
			b.put(".env", "KUNCI=rahasia\n");
			b.put("src/setelan.js", `export const token = "ghp_${"a1B2".repeat(9)}";\n`);
		}));

	test("undo berkas dan chat, lalu redo mengembalikan keduanya; pesan baru menutupnya", () =>
		withTui([work, [/apa kabar/, [{ text: "Baik." }]]], {}, async (u) => {
			const form = () => readFileSync(join(u.bench.project, "src/form.js"), "utf8");
			await u.say("Tambahkan validasi email");
			await u.see("✓ Selesai");
			const done = form();
			await u.say("/redo");
			await u.see("Tidak ada undo yang bisa dibatalkan");
			u.key("esc");
			await u.say("/undo");
			await u.see("Kembali ke sebelum");
			u.raw("1");
			await u.see("2 berkas dikembalikan.");
			assert.notEqual(form(), done);
			u.key("ctrlC");
			await u.say("/redo");
			await u.see('Batalkan undo "Tambahkan validasi email"');
			u.raw("1");
			await u.see("Undo dibatalkan, 2 berkas kembali.");
			assert.equal(form(), done);
			assert.match(await u.all(), /Validasi selesai\./);
			// Undo berkas saja, lalu redo, lalu undo lagi: gilirannya tetap dikenal.
			for (let i = 0; i < 2; i++) {
				await u.say("/undo");
				await u.see("Kembali ke sebelum");
				u.raw("2");
				await until(() => form() !== done);
				await u.see(/2 berkas dikembalikan\.\s+╭/);
				assert.ok(!existsSync(join(u.bench.project, "src/email.js")));
				await u.say("/redo");
				await u.see("Berkas kembali seperti sebelum undo.");
				u.raw("1");
				await u.see(/Undo dibatalkan, 2 berkas kembali\.\s+╭/);
				assert.equal(form(), done);
			}
			await u.say("apa kabar");
			await u.see("Baik.");
			await u.see(/Baik\.[\s\S]*✓ Selesai/);
			await u.say("/redo");
			await u.see("Tidak ada undo yang bisa dibatalkan");
		}, repo));

	test("edit yang meleset mendapat potongan terdekat", () =>
		withTui([[/ubah/, [{ tool: call("edit", { path: "src/form.js", edits: [{ oldText: "return email.length >= 0", newText: "return true" }] }) }, { text: "Oke." }]]], {}, async (u) => {
			await u.say("ubah form");
			await u.see("Oke.");
			assert.match(conversation(u.bench.mock.calls.at(-1)!.body).results[0]!, /closest text in the file is at lines 1-\d+[\s\S]*return email\.length > 0;/);
		}, repo));
});
