/** Daftar chat semua proyek: 2.000 chat, dan daftar pertama di bawah 100 milidetik (potongan 1.10). */

import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { BerkasChat } from "../src/berkas.ts";
import { gitBranch, Indeks } from "../src/indeks.ts";
import { drawBranch, Gambar } from "../src/tampil.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "ghc-indeks-")));
after(() => rmSync(root, { recursive: true, force: true }));

const T0 = Date.parse("2026-12-01T00:00:00Z");
let serial = 0;
const id8 = () => (++serial).toString(16).padStart(8, "0");

function chat(dir: string, o: { id: string; cwd: string; at: number; turns: number; text?: string; name?: string; big?: number }): string {
	const lines: any[] = [{ type: "session", version: 3, id: o.id, timestamp: new Date(o.at).toISOString(), cwd: o.cwd }];
	let parentId: string | null = null;
	const add = (e: any) => {
		const id = id8();
		lines.push({ ...e, id, parentId, timestamp: new Date(o.at + lines.length * 1000).toISOString() });
		parentId = id;
	};
	add({ type: "model_change", provider: "griphub", modelId: "auto" });
	for (let i = 0; i < o.turns; i++) {
		add({ type: "message", message: { role: "user", content: [{ type: "text", text: i ? `lanjut ${i} "type":"message"` : (o.text ?? `Pertanyaan ${o.id}`) }], timestamp: 1 } });
		add({ type: "message", message: { role: "assistant", content: [{ type: "text", text: `Jawaban ${i} ${"kata ".repeat(o.big ?? 20)}` }], timestamp: i } });
		add({ type: "custom", customType: "griphub.cost", data: {} });
	}
	if (o.name) add({ type: "session_info", name: o.name });
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${o.id}.jsonl`);
	writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
	// Jam berkas hanya setajam beberapa milidetik; ribuan berkas yang ditulis beruntun akan seri.
	utimesSync(file, new Date(o.at), new Date(o.at));
	return file;
}

test("2.000 chat: daftar pertama di bawah 100 ms, dan indeks yang hilang dibangun ulang", async () => {
	const sessions = join(root, "besar");
	for (let i = 0; i < 2_000; i++) chat(join(sessions, `--p${i % 40}--`), { id: `c${String(i).padStart(4, "0")}`, cwd: `/srv/p${i % 40}`, at: T0 + i * 60_000, turns: 1 + (i % 12), big: 60 });
	const store = join(root, "besar.json");
	const first = new Indeks({ sessions, store });
	const began = performance.now();
	const scan = first.scan();
	// Tanpa indeks sama sekali pun yang terbaru sudah ada setelah potongan pertama.
	const early = first.list({ limit: 10 });
	const ms0 = performance.now() - began;
	assert.equal(early.rows[0]?.id, "c1999");
	await scan;
	assert.equal(first.size, 2_000);
	first.save();
	const times = [];
	for (let i = 0; i < 5; i++) {
		const t = performance.now();
		const x = new Indeks({ sessions, store });
		const page = x.list();
		for (const r of page.rows) {
			x.line(r.id);
			gitBranch(r.folder);
		}
		times.push(performance.now() - t);
		assert.equal(page.rows.length, 50);
		assert.ok(page.more);
	}
	const mid = times.sort((a, b) => a - b)[2]!;
	console.log(`daftar pertama ${mid.toFixed(1)} ms, tanpa indeks ${ms0.toFixed(1)} ms`);
	assert.ok(mid < 100, `${mid} ms`);
	const again = new Indeks({ sessions, store });
	assert.deepEqual(await again.scan(), [], "tidak ada yang berubah, jadi tidak ada yang dibaca ulang");
	// Halaman demi halaman: semuanya muncul tepat sekali.
	const seen: string[] = [];
	for (let after: string | undefined; ; ) {
		const p = again.list({ limit: 150, after });
		seen.push(...p.rows.map((r) => r.id));
		if (!p.more) break;
		after = p.next;
	}
	assert.equal(new Set(seen).size, 2_000);
	assert.equal(seen.length, 2_000);
	assert.deepEqual(again.list({ q: "srv/p7 c0007" }).rows.map((r) => r.id), ["c0007"]);
	assert.equal(again.list({ folder: "/srv/p3", limit: 200 }).rows.length, 50);
	// Isi jawaban tidak pernah disalin ke indeks.
	assert.ok(!readFileSync(store, "utf8").includes("Jawaban"));
});

test("judul, nama, jumlah pesan, dan ujungnya benar; cabang yang ditinggalkan tidak dihitung", async () => {
	const sessions = join(root, "kecil");
	const file = chat(join(sessions, "--a--"), { id: "a1", cwd: "/a", at: T0, turns: 3, text: "Judul   dari\npesan pertama" });
	const x = new Indeks({ sessions, store: join(root, "kecil.json") });
	const told: string[] = [];
	x.onChange = (ids) => told.push(...ids);
	await x.scan();
	assert.deepEqual(told, ["a1"]);
	const row = x.get("a1")!;
	const draw = () => {
		const f = new BerkasChat(file);
		f.read();
		return drawBranch(f.branch(), new Gambar("id", "/a")).at(-1)!;
	};
	assert.deepEqual([row.title, row.messages, row.tip, row.at], ["Judul dari pesan pertama", 6, draw().e, draw().at]);
	assert.match(x.line("a1"), /^Jawaban 2 kata/);
	// Undo di terminal: ujungnya pindah ke cabang baru.
	const f = new BerkasChat(file);
	f.read();
	const start = f.branch()[1].id;
	appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "griphub.undone", id: "feed0001", parentId: start, timestamp: new Date(T0 + 9e6).toISOString(), data: { v: 1, what: "chat", files: 0, label: "x", turns: [] } })}\n`);
	await x.scan();
	assert.deepEqual([x.get("a1")!.tip, x.get("a1")!.at], ["feed0001", T0 + 9e6]);
	// Pergantian model terlihat hanya bila benar-benar berganti.
	appendFileSync(file, `${JSON.stringify({ type: "model_change", provider: "griphub", modelId: "auto", id: "feed0002", parentId: "feed0001", timestamp: new Date(T0 + 9.1e6).toISOString() })}\n`);
	x.refresh(file);
	assert.equal(x.get("a1")!.tip, draw().e);
	appendFileSync(file, `${JSON.stringify({ type: "session_info", name: "Nama sendiri", id: "feed0003", parentId: "feed0002", timestamp: new Date(T0 + 9.2e6).toISOString() })}\n`);
	x.refresh(file);
	assert.equal(x.get("a1")!.title, "Nama sendiri");
});

test("arsip dan belum dibaca per perangkat bertahan, berkas rusak dilewati, dan yang hilang di disk ikut hilang", async () => {
	const sessions = join(root, "tanda");
	const store = join(root, "tanda.json");
	const file = chat(join(sessions, "--b--"), { id: "b1", cwd: "/b", at: T0, turns: 1 });
	chat(join(sessions, "--b--"), { id: "b2", cwd: "/b", at: T0 + 1, turns: 1 });
	writeFileSync(join(sessions, "--b--", "rusak.jsonl"), "{bukan json\n");
	writeFileSync(join(sessions, "--b--", "kosong.jsonl"), "");
	const x = new Indeks({ sessions, store });
	await x.scan();
	assert.equal(x.size, 2);
	x.archive("b2", true);
	assert.equal(x.unread(x.get("b1")!, "d_1"), false, "chat lama bukan kabar baru untuk perangkat baru");
	x.saw("b1", "d_1", T0 + 60_000);
	x.saw("b1", "d_2", T0 + 60_000_000);
	appendFileSync(file, `${JSON.stringify({ type: "message", id: "beef0001", parentId: null, timestamp: new Date(T0 + 120_000).toISOString(), message: { role: "user", content: "baru" } })}\n`);
	await x.scan();
	x.save();
	const y = new Indeks({ sessions, store });
	assert.deepEqual([y.unread(y.get("b1")!, "d_1"), y.unread(y.get("b1")!, "d_2")], [true, false]);
	assert.deepEqual([y.list().rows.map((r) => r.id), y.list({ archived: true }).rows.map((r) => r.id)], [["b1"], ["b2"]]);
	y.erase("b1");
	assert.ok(!existsSync(file));
	rmSync(join(sessions, "--b--", "b2.jsonl"));
	assert.deepEqual(await y.scan(), ["b2"]);
	assert.equal(y.size, 0);
	writeFileSync(store, "rusak");
	assert.equal(new Indeks({ sessions, store }).size, 0);
	y.begin("n1", "/baru", "pesan pertama");
	assert.deepEqual([y.get("n1")!.title, y.path("n1")], ["pesan pertama", null]);
	assert.deepEqual(await y.scan(), [], "chat yang belum punya berkas tidak dianggap hilang");
});

test("cabang git dibaca tanpa menjalankan git, juga di dalam subfolder dan worktree", () => {
	const repo = join(root, "repo");
	mkdirSync(join(repo, ".git", "worktrees", "w"), { recursive: true });
	mkdirSync(join(repo, "a", "b"), { recursive: true });
	writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/fitur/satu\n");
	assert.equal(gitBranch(join(repo, "a", "b")), "fitur/satu");
	const tree = join(root, "pohon");
	mkdirSync(tree);
	writeFileSync(join(tree, ".git"), `gitdir: ${join(repo, ".git", "worktrees", "w")}\n`);
	writeFileSync(join(repo, ".git", "worktrees", "w", "HEAD"), "0123456789abcdef\n");
	assert.equal(gitBranch(tree), "0123456");
	assert.equal(gitBranch(join(root, "tidak-ada")), null);
});
