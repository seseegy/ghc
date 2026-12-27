/** Layar chat dari ujung ke ujung, dengan tombol dan teks seperti yang dilihat pengguna. Termasuk syarat selesai Tahap 1. */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { ERR, MOCK_KEY, type MockOptions, type MockTool } from "./fixtures/mock-router.ts";
import { type Script, scripted } from "./fixtures/scenario.ts";
import { Tui, type TuiOptions } from "./fixtures/tui.ts";

const t = (name: string, args: Record<string, unknown>): MockTool => ({ name, arguments: args });
const bash = (command: string) => t("bash", { command });
const gitIn = (cwd: string) => (...args: string[]) => execFileSync("git", ["-c", "user.name=Uji", "-c", "user.email=uji@example.com", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

async function withTui(scripts: Script[] | MockOptions, o: TuiOptions, body: (u: Tui) => Promise<void>, prepare?: Parameters<typeof Tui.start>[2]): Promise<void> {
	const u = await Tui.start(Array.isArray(scripts) ? { reply: scripted(scripts) } : scripts, o, prepare);
	try {
		await body(u);
	} finally {
		await u.stop();
	}
}
const shop = (b: { project: string; put: (f: string, x: string) => void }) => {
	b.put("src/form.js", "export function validate(email) {\n\treturn email.length > 0;\n}\n");
	b.put("package.json", '{"name":"toko","type":"module"}\n');
	const git = gitIn(b.project);
	git("init", "-qb", "main");
	git("add", "-A");
	git("commit", "-qm", "awal");
};

describe("syarat selesai Tahap 1", { concurrency: 3 }, () => {
	test("1. pengguna baru: bahasa, kunci, cara kerja, lalu jawaban pertama dalam satu menit", async () => {
		const began = Date.now();
		await withTui([[/halo/i, [{ text: "Halo juga." }]]], { settled: false, env: { GRIPHUB_API_KEY: undefined, LANG: "id_ID.UTF-8" } }, async (u) => {
			await u.see("Bahasa / Language");
			u.key("enter");
			await u.answer("Mau memakai layanan yang mana?", "1");
			await u.see("Kunci API GripHub");
			await u.see("Isi chat, termasuk kode yang dibaca agent");
			u.paste("kunci-salah-000000000000");
			u.key("enter");
			await u.see("Kunci ditolak router");
			u.paste(MOCK_KEY);
			assert.ok(!(await u.screen()).includes(MOCK_KEY.slice(0, 12)));
			u.key("enter");
			await u.see("Kapan agent perlu bertanya dulu?");
			u.key("enter");
			await u.see("Saldomu 100 kredit");
			await u.say("Halo");
			await u.see("Halo juga.");
			await u.see(/✓ Selesai · .* gpt-.* · [\d.k]+ token · 0,01 kredit/);
			assert.ok(Date.now() - began < 60_000);
			// Kunci hanya ada di satu berkas, dan tidak pernah tampil.
			const holders = [...u.bench.written()].filter(([, x]) => x.includes(MOCK_KEY)).map(([f]) => f);
			assert.deepEqual(holders, [join(u.bench.data, "credentials.json")]);
			assert.ok(!(await u.written()).includes(MOCK_KEY));
		});
	});

	test("2 dan 3. pekerjaan dari pesan sampai commit, lalu undo mengembalikan semua berkas", async () => {
		const scripts: Script[] = [
			[
				/validasi/i,
				[
					{ text: "Saya lihat dulu.", tools: [t("read", { path: "src/form.js" }), t("grep", { pattern: "validate" })] },
					{ tools: [t("edit", { path: "src/form.js", edits: [{ oldText: "email.length > 0", newText: "isEmail(email)" }] }), t("write", { path: "src/email.js", content: "export const isEmail = (s) => /@/.test(s);\n" })] },
					{ tool: bash("mkdir -p docs && printf 'catatan\\n' > docs/baru.md && mv package.json paket.json") },
					{ text: "Validasi selesai." },
				],
			],
			[/commit/i, [{ tool: bash('git add -A && git commit -m "Tambah validasi email"') }, { text: "Sudah di-commit." }]],
		];
		await withTui(scripts, { env: { GIT_AUTHOR_NAME: "Uji", GIT_AUTHOR_EMAIL: "uji@example.com", GIT_COMMITTER_NAME: "Uji", GIT_COMMITTER_EMAIL: "uji@example.com" } }, async (u) => {
			const file = (f: string) => join(u.bench.project, f);
			const before = readFileSync(file("src/form.js"), "utf8");
			await u.say("Tambahkan validasi email");
			await u.see("Validasi selesai.");
			await u.see("✓ Selesai");
			assert.match(readFileSync(file("src/form.js"), "utf8"), /isEmail\(email\)/);
			assert.ok(existsSync(file("docs/baru.md")) && existsSync(file("paket.json")) && !existsSync(file("package.json")));
			await u.say("Sekarang commit");
			// Esc saat giliran masih berjalan berarti berhenti, jadi tunggu sampai benar-benar selesai.
			await u.see(/Sudah di-commit\.[\s\S]*✓ Selesai/);
			assert.match(gitIn(u.bench.project)("log", "--oneline"), /Tambah validasi email/);

			// Esc dua kali, pilih pesan pertama, lalu berkas dan chat.
			u.key("esc", "esc");
			await u.see('Kembali ke sebelum "Sekarang commit"');
			await u.answer("Pilih pesan lain", "2");
			await u.see("Kembali ke sebelum pesan mana?");
			u.type("validasi");
			await u.gone(/Sekarang commit .*baru saja/);
			u.key("enter");
			const card = await u.see('Kembali ke sebelum "Tambahkan validasi email"');
			for (const f of ["src/form.js", "src/email.js", "docs/baru.md", "paket.json", "package.json"]) assert.ok(card.includes(f), f);
			assert.match(card, /Tidak ikut dikembalikan: .*commit/s);
			u.raw("1");
			await u.see("5 berkas dikembalikan.");
			assert.equal(readFileSync(file("src/form.js"), "utf8"), before);
			assert.ok(existsSync(file("package.json")) && !existsSync(file("paket.json")) && !existsSync(file("src/email.js")) && !existsSync(file("docs")));
			assert.equal(gitIn(u.bench.project)("status", "--short", "--", "src/email.js").trim(), "D src/email.js");
			// Pesannya kembali ke kolom tulis.
			await u.see(/│ › Tambahkan validasi email/);
		}, shop);
	});

	test("4. kunci tidak ada di log, riwayat chat, layar, atau environment perintah", async () => {
		await withTui([[/cek/i, [{ tool: bash("env > lingkungan.txt; echo selesai") }, { text: "Beres." }]]], {}, async (u) => {
			await u.say("cek lingkungan");
			await u.answer("Jalankan perintah ini?", "1");
			await u.see("Beres.");
			u.type(`tolong pakai ${MOCK_KEY}`);
			u.key("enter");
			await u.see("Pesan ini memuat kunci GripHub-mu");
			assert.ok(!readFileSync(join(u.bench.project, "lingkungan.txt"), "utf8").includes(MOCK_KEY));
			assert.ok(!/^(?:GRIPHUB_|PI_)/m.test(readFileSync(join(u.bench.project, "lingkungan.txt"), "utf8")));
			for (const [f, x] of u.bench.written()) assert.ok(!x.includes(MOCK_KEY), f);
			assert.ok(!u.bench.mock.calls.some((c) => JSON.stringify(c.body).includes(MOCK_KEY)));
			assert.deepEqual(u.bench.strangers.filter((x) => !x.startsWith("https://raw.githubusercontent.com/seseegy/ghc/")), []);
		});
	});
});
