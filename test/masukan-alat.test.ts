/** Catatan di hasil alat yang mencegah model mengulang perintah yang sama, dan daftar repo untuk chat di folder rumah. */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { failureNote, gitProjects, withoutNotes } from "@griphub-code/core";
import { Bench } from "./fixtures/griphub.ts";
import type { MockReply } from "./fixtures/mock-router.ts";

const tool = (name: string, args: Record<string, unknown>): MockReply => ({ tool: { name, arguments: args } });

/** Yang dibaca model dari satu pemanggilan alat, dan prompt sistemnya. */
async function lihat(first: MockReply, siapkan?: (b: Bench) => void): Promise<{ hasil: string; semua: string }> {
	const b = await Bench.start({ reply: (_: unknown, n: number) => (n === 1 ? first : { text: "Selesai." }) });
	try {
		siapkan?.(b);
		const r = await b.run(["-p", "halo", "--model", "deepseek-v4.1-flash"]);
		assert.equal(r.code, 0, r.stderr);
		const body = b.mock.calls.findLast((c) => c.path.endsWith("/chat/completions"))!.body as any;
		const pesan = body.messages.findLast((m: any) => m.role === "tool");
		const hasil = !pesan ? "" : typeof pesan.content === "string" ? pesan.content : pesan.content.map((c: any) => c.text).join("");
		return { hasil, semua: JSON.stringify(body) };
	} finally {
		await b.stop();
	}
}

describe("masukan soal alat", { concurrency: 3 }, () => {
	test("galat yang dibuang ke /dev/null: hasilnya bilang begitu, sekali saja, dan tidak tampil ke pengguna", async () => {
		const { hasil } = await lihat(tool("bash", { command: "ls tidak-ada 2>/dev/null" }));
		assert.match(hasil, /hides its errors[\s\S]*Command exited with code \d\.$/);
		assert.equal(withoutNotes(hasil), "");
		// Yang berhasil, dan yang galatnya terbaca, tidak ditambahi apa-apa.
		assert.doesNotMatch((await lihat(tool("bash", { command: "echo ada 2>/dev/null" }))).hasil, /hides/);
		assert.doesNotMatch((await lihat(tool("bash", { command: "ls tidak-ada" }))).hasil, /hides/);
	});

	test("find yang hanya terhalang izin: sisanya disebut lengkap", () => {
		const out = "./a/x.ts\nfind: './root': Permission denied\n";
		assert.match(failureNote("find . -name '*.ts'", out), /rest of this result is complete/);
		assert.equal(failureNote("find . -name '*.ts'", `${out}find: './b': Input/output error\n`), "");
		assert.equal(failureNote("find . -name '*.ts'; npm test", out), "");
		assert.equal(withoutNotes(`${out.trimEnd()}\n\n${failureNote("find .", out)}\n\nCommand exited with code 1.`), out.trimEnd());
	});

	test("find dengan regex: diberi tahu bahwa polanya glob", async () => {
		assert.match((await lihat(tool("find", { pattern: ".*\\.tsx$" }))).hasil, /not a regular expression/);
		assert.equal((await lihat(tool("find", { pattern: "*.tsx" }))).hasil, "No files found.");
	});

	test("chat di folder kumpulan proyek: repo di dalamnya disebut; di dalam sebuah repo tidak", async () => {
		const { semua } = await lihat({ text: "Hai." }, (b) => {
			for (const d of ["toko/.git", "kerja/pakar/.git", ".rahasia/x/.git", "kerja/pakar/node_modules/y/.git"]) mkdirSync(join(b.project, d), { recursive: true });
		});
		assert.match(semua, /Git repositories inside it: \\"kerja\/pakar\\", \\"toko\\"\./);
		assert.doesNotMatch((await lihat({ text: "Hai." })).semua, /Git repositories inside/);
		const root = mkdtempSync(join(tmpdir(), "ghc-repo-"));
		try {
			for (const d of ["toko/.git", "kerja/pakar/.git", ".rahasia/x/.git", "kerja/pakar/node_modules/y/.git", "a/b/c/d/.git"]) mkdirSync(join(root, d), { recursive: true });
			assert.deepEqual(gitProjects(root), ["kerja/pakar", "toko"]);
			mkdirSync(join(root, ".git"));
			assert.deepEqual(gitProjects(root), []);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
