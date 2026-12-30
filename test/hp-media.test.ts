/** Gambar, berkas, dan tautan satu chat yang diminta HP sekaligus. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { linksIn, media } from "../packages/server/src/media.ts";
import { Rumah } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { png } from "./fixtures/png.ts";
import { conversation } from "./fixtures/scenario.ts";

let jam = 0;
const pesan = (id: string, role: string, content: unknown, lain: object = {}) => ({ type: "message", id, timestamp: new Date(1_767_000_000_000 + ++jam * 60_000).toISOString(), message: { role, content, ...lain } });
const teks = (text: string) => ({ type: "text", text });
const panggil = (id: string, name: string, args: object) => ({ type: "toolCall", id, name, arguments: args });
const hasil = (id: string, call: string, toolName: string, details: object = {}, content: unknown[] = [teks("ok")], isError = false) => pesan(id, "toolResult", content, { toolCallId: call, toolName, details, isError });
const urut = (l: { items: any[] }, k: string) => l.items.map((x) => x[k]);

suite("daftar media", () => {
	test("tautan: Markdown dan telanjang, tanpa gambar, kode, rahasia, dan jaringan sendiri", () => {
		const l = linksIn(
			[
				"Lihat [PR **ekspor**](https://github.com/a/b/pull/4) dan https://contoh.id/x?y=1.",
				"![gambar](https://contoh.id/g.png) <https://situs.id/a_(b)>, http://lama.id/a;",
				`[lokal](http://localhost:3000) http://192.168.1.4/x https://user:sandi${"@"}situs.id/ https://contoh.id/?token=${"ghp_"}abcdefghijklmnopqrstuvwxyz0123456789`,
				"```sh\ncurl https://kode.id/x\n```",
				"~~~\nhttps://kode2.id\n~~~",
				"[a](https://id.wikipedia.org/wiki/Kopi_(minuman)) [https://sama.id](https://sama.id)",
				"https://situs.id/kunci-milikku-sendiri (lihat https://kurung.id)",
			].join("\n"),
			["kunci-milikku-sendiri"],
		);
		assert.deepEqual(l, [
			{ url: "https://github.com/a/b/pull/4", label: "PR ekspor" },
			{ url: "https://contoh.id/x?y=1" },
			{ url: "https://situs.id/a_(b)" },
			{ url: "http://lama.id/a" },
			{ url: "https://id.wikipedia.org/wiki/Kopi_(minuman)", label: "a" },
			{ url: "https://sama.id" },
			{ url: "https://kurung.id" },
		]);
		assert.deepEqual(linksIn("```\nhttps://belum-ditutup.id"), []);
		// Tulisan panjang yang mirip tautan tidak boleh membuat server macet.
		const awal = performance.now();
		linksIn(`${"[".repeat(20_000)}${"(https://a".repeat(5_000)}`);
		linksIn(`[a](https://b.id/${"(x".repeat(20_000)}`);
		assert.ok(performance.now() - awal < 1_500, `${performance.now() - awal} ms`);
	});

	test("berkas: diubah agent disatukan per berkas, kiriman ditandai bila sudah dihapus", (t) => {
		const project = mkdtempSync(join(tmpdir(), "media-"));
		t.after(() => rmSync(project, { recursive: true, force: true }));
		mkdirSync(join(project, "src"));
		writeFileSync(join(project, "src/a.ts"), "x");
		const kirim = join(project, "hp-0123abcd-data.csv");
		writeFileSync(kirim, "x");
		const lampir = (path: string, size: number) => `<attached-file path="${path}" kind="upload" size="${size}">\nisi\n</attached-file>`;
		const branch = [
			pesan("u1", "user", [teks(`olah ini\n\n${lampir(kirim, 12)}\n\n${lampir("/tmp/x/hp-89abcdef-lama.pdf", 9)}`)]),
			pesan("a1", "assistant", [panggil("c1", "write", { path: "src/a.ts", content: "1\n2\n" }), panggil("c2", "edit", { path: "./src/a.ts" }), panggil("c3", "write", { path: "/luar/b.ts", content: "1" }), panggil("c4", "write", { path: "src/gagal.ts", content: "1" }), panggil("c5", "read", { path: "src/a.ts" })]),
			hasil("r1", "c1", "write"),
			hasil("r3", "c3", "write"),
			hasil("r4", "c4", "write", {}, [teks("ditolak")], true),
			hasil("r5", "c5", "read"),
			// Ringkasan tidak memutus daftarnya.
			{ type: "compaction", id: "k1", timestamp: new Date().toISOString(), tokensBefore: 9 },
			pesan("u2", "user", "lanjut"),
			hasil("r2", "c2", "edit", { diff: "+baru\n-lama\n sama" }),
		];
		const l = media(branch, { kind: "file" }, { project });
		assert.deepEqual(l.items.map(({ at, ...x }: any) => x), [
			{ e: "r2", call: "c2", u: "u2", key: "p:src/a.ts", path: "src/a.ts", plus: 3, minus: 1 },
			{ e: "r3", call: "c3", u: "u1", key: "p:/luar/b.ts", path: "/luar/b.ts", plus: 1, minus: 0, gone: true },
			{ e: "u1", key: "s:u1:0", name: "data.csv", size: 12 },
			{ e: "u1", key: "s:u1:1", name: "lama.pdf", size: 9, gone: true },
		]);
		assert.equal(l.more, false);
	});

	test("gambar dan tautan: terbaru dulu, per halaman, tanpa yang sama dua kali", () => {
		const g = { type: "image", mimeType: "image/png", size: 3 };
		const branch = [
			pesan("u1", "user", [teks("lihat https://a.id"), g]),
			pesan("a1", "assistant", [teks("ada di [A](https://a.id) dan https://b.id")]),
			hasil("r1", "c1", "read", {}, [g, g]),
			pesan("a2", "assistant", [teks("https://c.id")]),
		];
		assert.deepEqual(urut(media(branch, { kind: "image" }, { project: "/x" }), "key"), ["c1:1", "c1:0", "u1:0"]);
		const l = media(branch, { kind: "link" }, { project: "/x" });
		assert.deepEqual(l.items.map((x: any) => [x.url, x.label, x.e]), [["https://c.id", undefined, "a2"], ["https://b.id", undefined, "a1"], ["https://a.id", "A", "a1"]]);
		const satu = media(branch, { kind: "link", limit: 2 }, { project: "/x" });
		assert.equal(satu.more, true);
		const dua = media(branch, { kind: "link", limit: 2, after: "https://b.id" }, { project: "/x" });
		assert.deepEqual([urut(dua, "url"), dua.more], [["https://a.id"], false]);
		assert.deepEqual(media(branch, { kind: "link", after: "https://hilang.id" }, { project: "/x" }), { items: [], more: false });
	});

	test("lewat layanan sungguhan, juga dari berkas chat yang baru dibaca", async (t: TestContext) => {
		const reply = (c: MockCall): MockReply => (conversation(c.body).rounds === 0 ? { tool: { name: "read", arguments: { path: "layar.png" } } } : { text: "Lihat [panduan](https://contoh.id/panduan)." });
		const r = await Rumah.start(reply, { limits: { idle: 1 } });
		t.after(() => r.stop());
		writeFileSync(join(r.b.project, "layar.png"), png());
		const a = await r.phone();
		const data = png(), sha = createHash("sha256").update(data).digest("hex");
		await a.request({ t: "blob.put", sha, size: data.length, i: 0, n: 1, data: data.toString("base64") });
		const c = await r.chat(a, { ref: "m1", text: "bandingkan", images: [{ sha, mime: "image/png" }] });
		await r.quiet(a, c);
		const lihat = async (k: typeof a) => {
			const g = await k.request({ t: "media", chat: c.chat, kind: "image" });
			assert.equal(g.items.length, 2);
			for (const x of g.items) {
				// Letaknya bisa langsung dipakai untuk meminta gambarnya, dan entrinya memang ada di chat.
				assert.ok((await k.request({ t: "image", chat: c.chat, i: x.i, small: true, ...(x.call ? { call: x.call } : { e: x.e }) })).size > 0);
				assert.ok(c.view().some((v) => v.e === x.e));
			}
			assert.deepEqual((await k.request({ t: "media", chat: c.chat, kind: "link" })).items.map((x: any) => [x.url, x.label]), [["https://contoh.id/panduan", "panduan"]]);
		};
		await lihat(a);
		await r.down();
		await r.up();
		const b = await r.phone();
		await b.open(c.chat);
		await lihat(b);
	});
});
