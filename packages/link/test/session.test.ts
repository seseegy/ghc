import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { identify, keyFromRemote } from "../src/project.ts";
import { type Entry, fork, HANDOFF_TYPE, nameOf, parseSession, readSession, relation, relocate, revision, secretsIn, type Session, serialize, sessionPath, tooNew, writeSessionFile } from "../src/session.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "ghc-sesi-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Chat pi asli dengan beberapa pesan, ditulis oleh SessionManager. */
function realChat(cwd: string, texts: string[], name?: string): string {
	const sm = SessionManager.create(cwd, join(dir, "sesi"));
	for (const t of texts) {
		sm.appendMessage({ role: "user", content: [{ type: "text", text: t }], timestamp: Date.now() } as any);
		sm.appendMessage({ role: "assistant", content: [{ type: "text", text: `jawab ${t}` }], api: "x", provider: "griphub", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: Date.now() } as any);
	}
	if (name) sm.appendSessionInfo(name);
	return sm.getSessionFile()!;
}

const msg = (id: string, parentId: string | null, text: string): Entry => ({ type: "message", id, parentId, message: { role: "user", content: text } });
const S = (entries: Entry[]): Session => ({ header: { type: "session", version: 3, id: "x", timestamp: "t", cwd: "/a" }, entries });

test("proyek: ssh dan https sama, tanpa kredensial dan .git (T18)", () => {
	const want = "git:github.com/acme/site";
	for (const url of ["git@github.com:acme/site.git", "git@GitHub.com:Acme/Site", "ssh://git@github.com:22/acme/site.git", "https://github.com/acme/site", "https://x-access-token:ghp_abc@github.com/acme/site.git/", "http://github.com/acme/site"]) {
		assert.equal(keyFromRemote(url), want, url);
	}
	assert.equal(keyFromRemote("git@gitlab.com:grup/sub/proj.git"), "git:gitlab.com/grup/sub/proj");
	assert.equal(keyFromRemote("/home/budi/repo"), null);
	assert.equal(keyFromRemote("https://github.com/../etc"), null);
});

test("proyek dari folder: remote, subfolder, tanpa remote, folder biasa", () => {
	const repo = join(dir, "kode site");
	mkdirSync(join(repo, "web", "src"), { recursive: true });
	spawnSync("git", ["init", "-q", repo]);
	assert.deepEqual(identify(join(repo, "web", "src")).key, "name:kode site");
	spawnSync("git", ["-C", repo, "remote", "add", "origin", "https://tok@github.com/acme/site.git"]);
	const id = identify(join(repo, "web", "src"));
	assert.equal(id.key, "git:github.com/acme/site");
	assert.equal(id.rel, "web/src");
	assert.equal(id.remote, "https://github.com/acme/site.git");
	symlinkSync(repo, join(dir, "pintasan"));
	assert.equal(identify(join(dir, "pintasan", "web", "src")).rel, "web/src", "lewat symlink");
	assert.equal(identify(repo).rel, "");
	assert.equal(identify(join(dir)).key.startsWith("name:"), true);
	assert.equal(identify(join(dir, ".chats"), join(dir, ".chats")).key, "chat:");
});

test("hubungan dua salinan per id pesan (9.3)", () => {
	const a = msg("a1", null, "1");
	const b = msg("b2", "a1", "2");
	const c = msg("c3", "b2", "3");
	const d = msg("d4", "b2", "lain");
	const info: Entry = { type: "session_info", id: "e5", parentId: "b2", name: "nama" };
	assert.equal(relation(S([a, b]), S([a, b])), "same");
	assert.equal(relation(S([a]), S([a, b])), "behind");
	assert.equal(relation(S([a, b, c]), S([a, b])), "ahead");
	assert.equal(relation(S([a, b, c]), S([a, b, d])), "diverged");
	assert.equal(relation(S([a, b, c]), S([a, b, info])), "diverged_meta_local");
	assert.equal(relation(S([a, b, info]), S([a, b, c])), "diverged_meta_remote");
	assert.equal(relation(S([a, { ...b, message: { role: "user", content: "ubah" } }]), S([a, b])), "diverged");
	assert.notEqual(revision(S([a, b])).idsHash, revision(S([b, a])).idsHash);
});

test("sifat: apa pun hubungannya, aturan tidak pernah membuang pesan (T20)", () => {
	let seed = 7;
	const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
	for (let round = 0; round < 300; round++) {
		const base = Array.from({ length: rnd(5) }, (_, i) => msg(`b${i}`, i ? `b${i - 1}` : null, `b${i}`));
		const grow = (tag: string) => {
			const out = [...base];
			for (let i = 0, k = rnd(4); i < k; i++) out.push(rnd(4) === 0 ? { type: "label", id: `${tag}l${i}`, parentId: null } : msg(`${tag}${i}`, out.at(-1)?.id ?? null, `${tag}${i}`));
			return out;
		};
		const L = S(grow("L"));
		const R = S(grow("R"));
		const rel = relation(L, R);
		// Yang disimpan menurut aturan: satu salinan, atau keduanya bila fork.
		const kept = rel === "same" || rel === "ahead" || rel === "diverged_meta_local" ? [L] : rel === "behind" || rel === "diverged_meta_remote" ? [R] : [L, R];
		const keptIds = new Set(kept.flatMap((s) => s.entries.map((e) => e.id)));
		for (const e of [...L.entries, ...R.entries]) if (e.type === "message") assert.ok(keptIds.has(e.id), `${rel}: ${e.id} hilang`);
	}
});

test("fork dibuka pi asli: id baru, isi dan nama sama, hanya header berubah, catatan tidak tampil (T19)", () => {
	const file = realChat("/data/user/0/app/files/home/workspace/site", ["satu", "dua"], "Perbaiki checkout");
	const src = readSession(file);
	const copy = fork(src, { cwd: join(dir, "site"), note: { from: "HP", to: "laptop", oldCwd: src.header.cwd, newCwd: join(dir, "site"), leftBehind: [".env"] } });
	assert.notEqual(copy.header.id, src.header.id);
	assert.equal(copy.header.parentSession, src.header.id);
	const path = sessionPath(join(dir, "agent"), copy);
	writeSessionFile(path, serialize(copy));
	const sm = SessionManager.open(path);
	assert.equal(sm.getSessionId(), copy.header.id);
	assert.equal(sm.getCwd(), join(dir, "site"));
	assert.equal(sm.getSessionName(), "Perbaiki checkout");
	const messages = sm.buildSessionContext().messages as any[];
	const before = SessionManager.open(file).buildSessionContext().messages as any[];
	assert.deepEqual(
		messages.filter((m) => m.role === "user" || m.role === "assistant"),
		before.filter((m) => m.role === "user" || m.role === "assistant"),
	);
	const note = messages.find((m) => m.customType === HANDOFF_TYPE);
	assert.ok(note, "catatan sampai ke model");
	assert.equal(note.display, false);
	assert.match(note.content, /Tidak ikut dipindah: \.env/);
	assert.equal(nameOf(copy), "Perbaiki checkout");
	const moved = relocate(src, { cwd: "/srv/site" });
	assert.equal(moved.header.id, src.header.id);
	assert.equal(moved.entries.length, src.entries.length);
});

test("berkas rusak, ganda, atau versi lebih baru ditolak atau hanya-baca", () => {
	assert.throws(() => parseSession('{"type":"session","id":"x","cwd":"/a","version":3}\n{"type":"message","id":"a1"'));
	assert.throws(() => parseSession('{"type":"message","id":"a1"}\n'));
	assert.throws(() => parseSession('{"type":"session","id":"x","cwd":"/a"}\n{"type":"message","id":"a1"}\n{"type":"message","id":"a1"}\n'));
	assert.equal(tooNew(parseSession('{"type":"session","id":"x","cwd":"/a","version":4}\n')), true);
});

test("tulis berkas chat: tidak pernah menimpa, tidak meninggalkan sisa", () => {
	const path = join(dir, "s", "a.jsonl");
	writeSessionFile(path, "satu\n");
	assert.throws(() => writeSessionFile(path, "dua\n"));
	assert.deepEqual(readdirSync(join(dir, "s")), ["a.jsonl"]);
});

test("rahasia di chat: jenis dan jumlah saja", () => {
	const file = realChat("/a", [`kuncinya ghp_${"a1B2c3D4e5F6".repeat(3)}`]);
	const found = secretsIn(readSession(file));
	assert.ok(found.count >= 1);
	assert.ok(found.kinds.includes("github"));
	writeFileSync(join(dir, "x"), "");
});
