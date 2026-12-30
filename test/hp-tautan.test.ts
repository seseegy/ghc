/** Pratinjau tautan: yang boleh diambil sendiri, yang menunggu diketuk, dan yang tidak pernah dihubungi. */

import assert from "node:assert/strict";
import { suite, type TestContext, test } from "node:test";
import { github, Pratinjauan, type Sumber, titleOf } from "../packages/server/src/pratinjau.ts";
import { Rumah } from "./fixtures/layanan.ts";

const sumber = (o: { gh?: (p: string) => any; page?: (u: string) => string } = {}) => {
	const s = { jam: 1_000_000, gh: [] as string[], page: [] as string[] };
	const from: Sumber = {
		gh: async (p) => {
			s.gh.push(p);
			return o.gh?.(p) ?? null;
		},
		page: async (u) => {
			s.page.push(u);
			if (!o.page) throw new Error("tidak ada jaringan");
			return o.page(u);
		},
		now: () => s.jam,
	};
	return { ...{ s }, p: new Pratinjauan(from) };
};

suite("pratinjau tautan", () => {
	test("hanya repo, PR, issue, dan commit di github.com yang dikenali, dan sisanya dibuang dari alamatnya", () => {
		const ada = (u: string) => {
			const a = github(u);
			return a && `${a.kind}:${a.owner}/${a.repo}:${a.id}`;
		};
		assert.equal(ada("https://github.com/a/b/pull/12/files?x=rahasia#diff"), "pr:a/b:12");
		assert.equal(ada("https://www.github.com/a/b.git"), "repo:a/b:");
		assert.equal(ada("https://github.com/a/b.js/issues/3#issuecomment-1"), "issue:a/b.js:3");
		assert.equal(ada("https://github.com/a/b/commit/0123abc"), "commit:a/b:0123abc");
		for (const u of ["https://github.com/a", "https://github.com/features/copilot", "https://github.com/a/b/tree/main", "https://github.com/a/b/pull/0", "https://github.com/a/b/pull/1x", "https://github.com.jahat.id/a/b/pull/1", `https://github.com${"@"}jahat.id/a/b`, "https://github.com:8443/a/b", "https://gist.github.com/a/b", "ftp://github.com/a/b", "bukan alamat"]) assert.equal(ada(u), null, u);
	});

	test("status PR, issue, commit, dan repo", async () => {
		const jawab: Record<string, unknown> = {
			"repos/a/b/pulls/1": { title: "Buka", state: "open", draft: false },
			"repos/a/b/pulls/2": { title: "Draf", state: "open", draft: true },
			"repos/a/b/pulls/3": { title: "Masuk", state: "closed", merged: true },
			"repos/a/b/pulls/4": { title: "Tutup", state: "closed", merged: false },
			"repos/a/b/issues/5": { title: "  Baris\n dua\u001b[31m ", state: "closed" },
			"repos/a/b/issues/6": { title: "PR lewat issue", state: "closed", pull_request: { merged_at: "2026-01-01" } },
			"repos/a/b/commits/0123abcdef": { commit: { message: "Judul commit\n\nisi" } },
			"repos/a/b": { full_name: "a/b", description: "" },
		};
		const { p, s } = sumber({ gh: (x) => jawab[x] });
		const lihat = async (x: string) => p.look(`https://github.com/a/b${x}`, false);
		assert.deepEqual(await lihat("/pull/1"), { kind: "pr", title: "Buka", ref: "a/b #1", state: "open" });
		assert.equal(((await lihat("/pull/2")) as any).state, "draft");
		assert.equal(((await lihat("/pull/3")) as any).state, "merged");
		assert.equal(((await lihat("/pull/4")) as any).state, "closed");
		const lima = (await lihat("/issues/5")) as any;
		assert.equal(lima.state, "closed");
		assert.ok(/^Baris dua/.test(lima.title) && !/[\u0000-\u001f]/.test(lima.title), JSON.stringify(lima.title));
		assert.deepEqual(await lihat("/issues/6"), { kind: "pr", title: "PR lewat issue", ref: "a/b #6", state: "merged" });
		assert.deepEqual(await lihat("/commit/0123abcdef"), { kind: "commit", title: "Judul commit", ref: "a/b 0123abc" });
		assert.deepEqual(await lihat(""), { kind: "repo", title: "a/b", ref: "a/b" });
		assert.deepEqual(s.page, [], "yang terbaca lewat gh tidak diminta lagi");
	});

	test("tanpa gh memakai API publik; hasilnya disimpan sesuai statusnya, juga yang gagal", async () => {
		let ada = true;
		const { p, s } = sumber({
			page: (u) => {
				if (!ada) throw new Error("403");
				return JSON.stringify(u.endsWith("/1") ? { title: "Buka", state: "open" } : { title: "Tutup", state: "closed" });
			},
		});
		const buka = () => p.look("https://github.com/a/b/pull/1", false), tutup = () => p.look("https://github.com/A/B/pull/2?utm=x", false);
		await Promise.all([buka(), buka(), tutup()]);
		assert.deepEqual(s.page, ["https://api.github.com/repos/a/b/pulls/1", "https://api.github.com/repos/A/B/pulls/2"], "dua permintaan bersamaan menjadi satu");
		s.jam += 11 * 60_000;
		await Promise.all([buka(), tutup()]);
		assert.equal(s.page.length, 3, "yang terbuka dibaca lagi, yang tertutup tidak");
		ada = false;
		s.jam += 25 * 3_600_000;
		await assert.rejects(tutup(), { code: "no_chat" });
		await assert.rejects(tutup(), { code: "no_chat" });
		assert.equal(s.page.length, 4, "yang gagal tidak dicoba terus");
		ada = true;
		s.jam += 6 * 60_000;
		await tutup();
	});

	test("situs lain hanya setelah diketuk, dan alamat yang memuat kunci tidak dihubungi, juga lewat gh", async () => {
		const { p, s } = sumber({ page: () => "<title>Judul &amp; isi</title>", gh: () => ({ title: "x", state: "open" }) });
		await assert.rejects(p.look("https://contoh.id/a", false), { code: "not_allowed" });
		assert.deepEqual([s.page, s.gh], [[], []]);
		assert.deepEqual(await p.look("https://contoh.id/a", true), { kind: "site", title: "Judul & isi" });
		await assert.rejects(p.look("https://github.com/a/kunci-milikku-sendiri/pull/1", false, ["kunci-milikku-sendiri"]), { code: "no_chat" });
		assert.deepEqual(s.gh, []);
	});

	test("judul halaman: og:title lebih dulu, entitas dibaca, dan HTML aneh tidak membuat macet", () => {
		assert.equal(titleOf(`<head><title>Situs | Panduan</title><meta content='Panduan &#8211; CSV' property="og:title"></head>`), "Panduan – CSV");
		assert.equal(titleOf("<TITLE lang=id>\n  Dua   baris\n</TITLE>"), "Dua baris");
		assert.equal(titleOf("<title>belum ditutup"), "");
		assert.equal(titleOf("polos"), "");
		assert.equal(titleOf(`<title>${"x".repeat(900)}</title>`).length, 200);
		const awal = performance.now();
		titleOf("<meta ".repeat(60_000));
		titleOf("<title".repeat(60_000));
		assert.ok(performance.now() - awal < 1_500, `${performance.now() - awal} ms`);
	});

	test("lewat layanan sungguhan: situs lain ditolak sebelum diketuk, dan alamat privat tidak pernah dihubungi", async (t: TestContext) => {
		const r = await Rumah.start(() => ({ text: "Lihat https://contoh.id" }));
		t.after(() => r.stop());
		const a = await r.phone();
		const c = await r.chat(a, { ref: "l1", text: "hai" });
		await r.quiet(a, c);
		await assert.rejects(a.request({ t: "link", chat: c.chat, url: "https://contoh.id" }), { code: "not_allowed" });
		for (const url of ["https://127.0.0.1/", "https://169.254.169.254/latest", "https://router.local/", "http://10.0.0.1/"]) await assert.rejects(a.request({ t: "link", chat: c.chat, url, open: true }), { code: "no_chat" }, url);
	});
});
