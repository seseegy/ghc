/** Satu proses untuk satu chat: giliran selesai tanpa terminal, dan semua permintaan dari HP dijawab (potongan 1.7). */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BerkasChat } from "../packages/server/src/berkas.ts";
import { drawBranch, Gambar } from "../packages/server/src/tampil.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { Bench } from "./fixtures/griphub.ts";
import { env, Induk } from "./fixtures/proses-chat.ts";
import { png } from "./fixtures/png.ts";
import { conversation } from "./fixtures/scenario.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const BASE = { model: "gpt-5.6-luna", verify: false, sandbox: false };

async function bench(t: TestContext, reply: (c: MockCall) => MockReply, setting: Record<string, unknown> = {}) {
	const b = await Bench.start({ reply, logDelayMs: 0 });
	b.setting({ ...BASE, ...setting });
	const all: Induk[] = [];
	t.after(async () => {
		for (const p of all) if (p.code === undefined) p.child.kill("SIGKILL");
		await b.stop();
	});
	const chat = (o: ConstructorParameters<typeof Induk>[1] = {}) => {
		const p = new Induk(b, o);
		all.push(p);
		return p;
	};
	return { b, chat };
}

const onDisk = (p: Induk, project: string) => {
	const f = new BerkasChat(p.file!);
	f.read();
	return JSON.parse(JSON.stringify(drawBranch(f.branch(), new Gambar("id", project))));
};
/** Biaya pastinya ditulis sebentar setelah giliran selesai. */
const same = async (p: Induk, project: string) => {
	// Dibandingkan dengan satu bacaan yang sama: berkasnya masih bisa bertambah di antara dua bacaan.
	for (const end = Date.now() + 5_000; ; await new Promise((r) => setTimeout(r, 25))) {
		const disk = onDisk(p, project);
		if (isDeepStrictEqual(p.screen.entries, disk)) return;
		if (Date.now() > end) return assert.deepEqual(p.screen.entries, disk);
	}
};
const talk = (c: MockCall): MockReply => ({ text: `Jawaban untuk ${conversation(c.body).user}` });

suite("proses chat", { concurrency: 4 }, () => {
test("satu giliran selesai di proses tanpa terminal, dan layar HP sama dengan isi berkasnya", async (t) => {
	const { b, chat } = await bench(t, (c) => (conversation(c.body).rounds === 0 ? { text: "Mulai.", tool: call("write", { path: "a.txt", content: "halo\n" }) } : { text: "Selesai." }));
	const p = chat();
	await p.open();
	p.prompt("p1", "tulis a.txt");
	await p.until("dibaca", () => p.stages("p1").includes("read"));
	await p.quiet();
	assert.equal(readFileSync(join(b.project, "a.txt"), "utf8"), "halo\n");
	await same(p, b.project);
	assert.equal(p.screen.gaps, 0);
	// Batasnya terlihat di atas pesan pertama.
	assert.deepEqual(p.screen.entries[0]!.v, [{ k: "note", text: "Batas chat ini 50 kredit. Agent bertanya di 90% dan berhenti di batasnya." }]);
	assert.deepEqual(p.screen.entries[1]!.v, [{ k: "user", text: "tulis a.txt", ref: "p1", device: "d_1" }]);
	// Id chat dari induk menjadi id di kepala berkasnya.
	assert.equal(JSON.parse(readFileSync(p.file!, "utf8").split("\n")[0]!).id, "0199aaaa-0000-7000-8000-000000000001");
	assert.ok(p.got.some((m) => m.t === "spent" && m.credits > 0));
	assert.deepEqual(p.got.filter((m) => ["want", "taken", "free"].includes(m.t)).map((m) => m.t), ["want", "free"]);
	// Pesan yang sama tidak pernah masuk dua kali.
	p.prompt("p1", "tulis a.txt");
	await p.ask({ t: "set", thinking: "high" });
	assert.equal(p.screen.set?.thinking, "high");
	await p.quit();
	assert.equal(p.code, 0);
	assert.equal(onDisk(p, b.project).filter((e: any) => e.v[0].k === "user").length, 1);
	assert.deepEqual(b.strangers, []);
});

test("membuka chat lama: hanya yang terbaru dikirim, sisanya diminta, dan mesinnya tidak dimuat", async (t) => {
	const { b, chat } = await bench(t, talk);
	const p = chat();
	await p.open();
	for (const n of [1, 2, 3, 4]) {
		p.prompt(`p${n}`, `pesan ${n}`);
		await p.until(`dibaca ${n}`, () => p.stages(`p${n}`).includes("read"));
		await p.quiet();
	}
	await p.quit();
	const whole = onDisk(p, b.project);
	const again = chat({ file: p.file, mark: "b" });
	await again.open(undefined, 3);
	assert.deepEqual(again.screen.entries, whole.slice(-3));
	assert.equal(again.screen.older, true);
	const more = await again.ask({ t: "chat.older", before: whole.at(-3).e, limit: 5 });
	assert.deepEqual(more, { entries: whole.slice(-8, -3), more: true });
	again.screen.prepend(more.entries, more.more);
	// Menyusul dari tengah: hanya yang terlewat, dan tahunya soal yang lebih lama tidak berubah.
	const late = chat({ file: p.file, mark: "c" });
	await late.open(whole[4].e);
	assert.deepEqual(late.screen.entries, whole.slice(5));
	assert.equal(late.screen.older, false);
	// Ujung yang tidak dikenal: mulai lagi dari yang terbaru.
	const lost = chat({ file: p.file, mark: "d" });
	await lost.open("tidakada");
	assert.ok(lost.got.some((m) => m.t === "to" && m.m.t === "reset"));
	assert.deepEqual(lost.screen.entries, whole);
	await assert.rejects(again.ask({ t: "chat.older", before: "hilang" }), { code: "no_chat" });
	await again.ask({ t: "chat.name", name: " Nama  baru " });
	assert.ok(readFileSync(p.file!, "utf8").trimEnd().endsWith("}") && readFileSync(p.file!, "utf8").includes('"name":"Nama baru"'));
	await Promise.all([again.quit(), late.quit(), lost.quit()]);
});

test("izin ditanyakan ke HP, hanya kartu yang terlihat yang bisa dijawab, dan prosesnya melapor sedang menunggu", async (t) => {
	const { b, chat } = await bench(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "rm -rf lama" }) } : { text: "Sudah." }));
	mkdirSync(join(b.project, "lama"));
	const p = chat();
	await p.open();
	p.prompt("p1", "hapus lama");
	await p.until("kartu", () => p.screen.question?.kind === "permission");
	// Laporan keadaannya menyusul sesaat setelah kartunya.
	await p.until("melapor menunggu", () => p.live?.state === "waiting" && p.live.question === "permission" && p.live.running);
	const q = p.screen.question!.q;
	await assert.rejects(p.ask({ t: "answer", q, choice: "once", seen: "0".repeat(16) }), (e: any) => e.code === "changed" && e.extra.question.q === q);
	await assert.rejects(p.ask({ t: "answer", q: "q_lain", choice: "once", seen: "0".repeat(16) }), { code: "closed" });
	await assert.rejects(p.ask({ t: "undo.plan", e: p.screen.entries.find((x) => x.v[0]!.k === "user")!.e }), { code: "running" });
	assert.ok(existsSync(join(b.project, "lama")));
	await p.choose("permission", "once");
	await p.quiet();
	assert.ok(!existsSync(join(b.project, "lama")));
	assert.deepEqual(p.screen.closed?.by, { device: "d_1", name: "HP" });
	await p.quit();
});

test("Hentikan: pesan yang belum dibaca dikembalikan beserta tulisannya, dan chat siap dipakai lagi", async (t) => {
	const { chat } = await bench(t, (c) => (conversation(c.body).user === "lama" && conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "sleep 30" }) } : talk(c)));
	const p = chat();
	await p.open();
	p.prompt("p1", "lama");
	await p.until("perintah jalan", () => p.screen.open.size === 1);
	p.prompt("p2", "sela ini", { how: "queue" });
	p.prompt("p3", "dan ini");
	await p.until("dua mengantre", () => p.screen.queue.length === 2);
	await p.ask({ t: "queue.change", ref: "p2", do: "remove" });
	await p.until("tinggal satu", () => p.screen.queue.length === 1);
	await p.ask({ t: "stop", what: "turn" });
	await p.quiet();
	assert.deepEqual([p.stages("p1"), p.stages("p2"), p.stages("p3")], [["read"], ["returned"], ["returned"]]);
	assert.ok(p.got.some((m) => m.t === "stage" && m.ref === "p3" && m.text === "dan ini"));
	assert.equal(p.screen.queue.length, 0);
	// Yang dikembalikan boleh dikirim lagi dengan ref yang sama.
	p.prompt("p3", "dan ini");
	await p.until("dibaca", () => p.stages("p3").includes("read"));
	await p.quiet();
	assert.ok(p.screen.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk dan ini")));
	await p.quit();
});

test("diff, undo, redo, commit, cabang, dan keluaran penuh", async (t) => {
	const { b, chat } = await bench(t, (c) => {
		const { user, rounds } = conversation(c.body);
		if (!user) return { text: "Tambah b" };
		if (user === "buat a") return rounds === 0 ? { tool: call("write", { path: "a.txt", content: "satu\n" }) } : { text: "a jadi" };
		if (user === "ubah") return [{ tool: call("edit", { path: "a.txt", edits: [{ oldText: "satu", newText: "dua" }] }) }, { tool: call("bash", { command: "seq 1 5000" }) }, { text: "sudah" }][rounds]!;
		return { text: "Tambah a.txt" };
	});
	execFileSync("git", ["init", "-q"], { cwd: b.project });
	const p = chat();
	await p.open();
	for (const [ref, text] of [["p1", "buat a"], ["p2", "ubah"]] as const) {
		p.prompt(ref, text);
		await p.until(ref, () => p.stages(ref).includes("read"));
		await p.quiet();
	}
	const id = (text: string) => p.screen.entries.find((e) => e.v.some((v) => v.k === "user" && v.text === text))!.e;
	const calls = p.screen.entries.flatMap((e) => e.v.flatMap((v) => (v.k === "call" ? [v] : [])));
	const seq = await p.ask({ t: "output", call: calls.find((c) => c.tool === "bash")!.call });
	assert.ok(seq.text.startsWith("1\n2\n3\n") && seq.text.includes("\n5000"), "keluaran utuh dari berkasnya");
	const rest = await p.ask({ t: "output", call: calls.find((c) => c.tool === "bash")!.call, from: 10 });
	assert.equal(rest.text, seq.text.slice(10));
	assert.equal((await p.ask({ t: "output", call: calls.find((c) => c.tool === "write")!.call })).text, "satu\n");
	await assert.rejects(p.ask({ t: "output", call: "tidak-ada" }), { code: "no_chat" });

	const { items } = await p.ask({ t: "diff" });
	assert.deepEqual(items.map((i: any) => [i.path, i.action, i.plus, i.reviewed]), [["a.txt", "created", 1, false]]);
	assert.ok((await p.ask({ t: "diff", path: "a.txt" })).patch.includes("+dua"));
	await p.ask({ t: "diff.mark", ids: [items[0].id], on: true });
	assert.equal((await p.ask({ t: "diff" })).items[0].reviewed, true);

	const plan = await p.ask({ t: "undo.plan", e: id("ubah") });
	assert.deepEqual(plan.items, [{ path: "a.txt", action: "restore", touched: false }]);
	writeFileSync(join(b.project, "a.txt"), "diubah tangan\n");
	await assert.rejects(p.ask({ t: "undo", e: id("ubah"), what: "both", plan: plan.plan }), { code: "plan_old" });
	assert.equal(readFileSync(join(b.project, "a.txt"), "utf8"), "diubah tangan\n");
	const fresh = await p.ask({ t: "undo.plan", e: id("ubah") });
	assert.equal(fresh.items[0].touched, true);
	const before = [...p.screen.entries];
	assert.deepEqual(await p.ask({ t: "undo", e: id("ubah"), what: "both", plan: fresh.plan }), { text: "ubah" });
	assert.equal(readFileSync(join(b.project, "a.txt"), "utf8"), "satu\n");
	await same(p, b.project);
	assert.ok(!p.screen.entries.some((e) => e.v.some((v) => v.k === "user" && v.text === "ubah")));
	const again = await p.ask({ t: "redo" });
	assert.equal(again.what, "both");
	await p.ask({ t: "redo", plan: again.plan });
	assert.equal(readFileSync(join(b.project, "a.txt"), "utf8"), "diubah tangan\n");
	assert.deepEqual(p.screen.entries.slice(0, before.length), before);
	assert.equal(p.screen.gaps, 0);

	writeFileSync(join(b.project, ".env"), "KUNCI=rahasia\n");
	const c = await p.ask({ t: "commit.plan" });
	assert.deepEqual(c.files.map((f: any) => [f.path, f.secret, f.chosen]).sort(), [[".env", true, false], ["a.txt", false, true]]);
	assert.equal((await p.ask({ t: "commit.title", paths: ["a.txt"] })).message, "Tambah a.txt");
	await assert.rejects(p.ask({ t: "commit", paths: ["hilang.txt"], message: "x" }), { code: "plan_old" });
	await p.ask({ t: "commit", paths: ["a.txt"], message: "Tambah a.txt" });
	assert.equal(execFileSync("git", ["log", "--format=%s", "--name-only"], { cwd: b.project, encoding: "utf8" }), "Tambah a.txt\n\na.txt\n");

	const f = await p.ask({ t: "chat.fork", e: id("ubah") });
	assert.equal(f.text, "ubah");
	const made = p.got.find((m) => m.t === "made")!.path;
	assert.equal(JSON.parse(readFileSync(made, "utf8").split("\n")[0]!).id, f.chat);
	assert.ok(!readFileSync(made, "utf8").includes('"ubah"'));
	assert.deepEqual(await p.ask({ t: "chat.fork", e: id("buat a") }).then((x) => x.text), "buat a");
	// Dari entri terakhir: seluruh isinya ikut, tanpa teks untuk ditulis ulang.
	p.got.length = 0;
	const all = await p.ask({ t: "chat.fork", e: p.screen.entries.at(-1)!.e });
	assert.equal(all.text, "");
	assert.ok(readFileSync(p.got.find((m) => m.t === "made")!.path, "utf8").includes('"ubah"'));
	await assert.rejects(p.ask({ t: "chat.fork", e: "tidak-ada" }), { code: "no_chat" });
	await assert.rejects(p.ask({ t: "set", mode: "bypass" }), { code: "not_allowed" });
	await assert.rejects(p.ask({ t: "set", model: "tidak-ada" }), { code: "choice" });
	await p.ask({ t: "set", mode: "plan", model: "kimi-k3" });
	assert.deepEqual([p.screen.set?.mode, p.screen.set?.model], ["plan", "kimi-k3"]);
	await p.quit();
});

test("proses mati di tengah giliran: tidak ada yang diulang sendiri, dan Lanjutkan meneruskannya", async (t) => {
	let slow = true;
	const { b, chat } = await bench(t, (c) => {
		const { user, rounds } = conversation(c.body);
		if (user === "kerja" && slow) return rounds === 0 ? { tool: call("bash", { command: "echo x >> hitung.txt; sleep 30" }) } : { text: "?" };
		return talk(c);
	});
	const p = chat();
	await p.open();
	p.prompt("p1", "kerja");
	await p.until("perintah jalan", () => existsSync(join(b.project, "hitung.txt")));
	const tip = p.screen.tip!;
	p.child.kill("SIGKILL");
	await p.until("mati", () => p.code !== undefined);
	slow = false;
	const left = [{ ref: "p2", text: "susulan", how: "steer" as const, device: "d_1" }];
	const q = chat({ file: p.file, mark: "b", left, cut: { at: 1_000, why: "crash" } });
	await q.open(tip);
	await new Promise((r) => setTimeout(r, 400));
	assert.deepEqual([q.screen.state.phase, q.screen.state.cut, q.live?.state], ["cut", { at: 1_000, why: "crash" }, "cut"]);
	assert.deepEqual(q.screen.queue.map((x) => x.ref), ["p2"]);
	assert.ok(!q.got.some((m) => m.t === "want"));
	q.prompt("l1", "", { resume: true });
	await q.until("susulan dibaca", () => q.stages("p2").includes("read"));
	await q.quiet();
	const said = onDisk(q, b.project).flatMap((e: any) => e.v.flatMap((v: any) => (v.k === "user" ? [[v.text, v.ref]] : [])));
	assert.deepEqual(said, [["kerja", "p1"], ["Lanjutkan dari yang terputus.", "l1"], ["susulan", "p2"]]);
	assert.equal(readFileSync(join(b.project, "hitung.txt"), "utf8"), "x\n");
	await q.quit();
});

test("mati di antara pesan masuk dan catatannya: dicocokkan sekali, tidak dikirim lagi", async (t) => {
	const { b, chat } = await bench(t, talk);
	const p = chat();
	await p.open();
	p.prompt("p1", "sama");
	await p.until("p1", () => p.stages("p1").includes("read"));
	await p.quiet();
	await p.quit();
	// Seperti proses yang mati tepat setelah pesan keduanya tertulis.
	const f = new BerkasChat(p.file!);
	f.append({ type: "message", message: { role: "user", content: [{ type: "text", text: "sama" }], timestamp: Date.now() } });
	const q = chat({ file: p.file, mark: "b", left: [{ ref: "p2", text: "sama", how: "steer" }, { ref: "p3", text: "sama", how: "steer" }], cut: { at: 1, why: "restart" } });
	await q.open();
	assert.deepEqual([q.stages("p2"), q.stages("p3")], [["read"], []]);
	assert.deepEqual(q.screen.queue.map((x) => x.ref), ["p3"]);
	assert.deepEqual(q.screen.entries.flatMap((e) => e.v.flatMap((v) => (v.k === "user" ? [v.ref] : []))), ["p1", "p2"]);
	await q.quit();
	assert.ok(b);
});

test("layanan berhenti di tengah giliran: yang belum terjawab tetap menunggu, bukan dikembalikan", async (t) => {
	const { b, chat } = await bench(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "sleep 30" }) } : talk(c)));
	const p = chat();
	await p.open();
	p.prompt("p1", "kerja");
	await p.until("jalan", () => p.screen.open.size === 1);
	p.prompt("p2", "nanti");
	await p.until("antre", () => p.screen.queue.length === 1);
	const at = Date.now();
	await p.quit();
	assert.ok(Date.now() - at < 8_000);
	assert.deepEqual(p.got.flatMap((m) => (m.t === "keep" ? [m.item.ref] : [])), ["p2"]);
	assert.deepEqual(p.stages("p2"), []);
	assert.equal(p.live?.running, true, "keadaan terakhir di induk tetap sedang jalan");
	const q = chat({ file: p.file, mark: "b", left: [{ ref: "p2", text: "nanti", how: "steer" }], cut: { at: 5, why: "restart" } });
	await q.open();
	q.prompt("l1", "", { resume: true });
	await q.until("p2 dibaca", () => q.stages("p2").includes("read"));
	assert.deepEqual(q.stages("l1"), ["read"]);
	await q.ask({ t: "stop", what: "turn" });
	await q.quit();
	assert.ok(b);
});

test("dibuka di terminal: hanya bisa dibaca, isinya diikuti, dan bisa dipakai lagi setelah ditutup di sana", async (t) => {
	const { b, chat } = await bench(t, talk);
	const p = chat();
	await p.open();
	p.prompt("p1", "satu");
	await p.until("p1", () => p.stages("p1").includes("read"));
	await p.quiet();
	const marks = join(b.data, "cache", "open");
	// Selama diam, chatnya tidak dipegang siapa pun, jadi terminal boleh membukanya.
	await p.until("dilepas", () => !existsSync(join(marks, `${hostname().replace(/[^\w.-]/g, "_")}.${p.child.pid}.json`)));
	const mark = join(marks, "terminal.json");
	writeFileSync(mark, JSON.stringify({ pid: process.pid, host: hostname(), chat: p.file }));
	await p.until("terlihat di HP", () => p.screen.terminal && p.live?.state === "terminal");
	const f = new BerkasChat(p.file!);
	f.append({ type: "message", message: { role: "user", content: "dari terminal", timestamp: Date.now() } });
	await p.until("isinya ikut", () => p.screen.entries.at(-1)?.v.some((v) => v.k === "user" && v.text === "dari terminal") === true);
	await assert.rejects(p.ask({ t: "chat.name", name: "x" }), { code: "in_terminal" });
	p.prompt("p2", "dua");
	await p.until("dikembalikan", () => p.stages("p2").includes("returned"));
	assert.ok(p.screen.notices.some((n) => n.code === "in_terminal"));
	writeFileSync(mark, "{}");
	await p.until("kembali", () => !p.screen.terminal);
	p.prompt("p2", "dua");
	await p.until("p2", () => p.stages("p2").includes("read"));
	await p.quiet();
	await same(p, b.project);
	assert.equal(p.screen.gaps, 0);
	await p.quit();
});

test("gambar dari HP sampai ke model, dan gambar yang rusak mengembalikan pesannya", async (t) => {
	const { b, chat } = await bench(t, talk);
	const data = png();
	const sha = createHash("sha256").update(data).digest("hex");
	const p = chat();
	writeFileSync(join(b.data, "server", "gambar", sha), data);
	await p.open();
	p.prompt("p1", "apa ini", { images: [{ sha, mime: "image/png" }] });
	await p.until("p1", () => p.stages("p1").length > 0);
	await p.quiet();
	assert.deepEqual(p.stages("p1"), ["read"], JSON.stringify(p.screen.notices));
	assert.equal((p.screen.entries.find((x) => x.v[0]!.k === "user")!.v[0] as any).images.length, 1);
	p.prompt("p2", "yang ini", { images: [{ sha: "a".repeat(64), mime: "image/png" }] });
	await p.until("p2", () => p.stages("p2").includes("returned") && p.screen.notices.length > 0);
	assert.ok(p.screen.notices.at(-1)!.text.includes("Gambarnya belum sampai"));
	await p.quit();
});

test("folder yang membawa setelan sendiri: ditanya dulu, dan sebelum dijawab tidak ada yang dipakai", async (t) => {
	const { b, chat } = await bench(t, talk);
	b.put(".griphub-code/settings.json", JSON.stringify({ model: "kimi-k3" }));
	const p = chat();
	await p.open();
	// Melihat perubahan tidak perlu izin apa pun, dan tidak memunculkan pertanyaan.
	assert.deepEqual(await p.ask({ t: "diff" }), { items: [] });
	assert.equal(p.screen.question, null);
	p.prompt("p1", "halo");
	await p.choose("trust", "yes");
	await p.quiet();
	await p.until("p1", () => p.stages("p1").includes("read"));
	assert.ok(b.mock.calls.some((c) => c.body?.model === "kimi-k3"), "setelan proyek baru dipakai setelah dipercaya");
	await p.quit();
});

test("rencana yang ditulis sebagai jawaban biasa mendapat kartu, dan Jalankan memulainya", async (t) => {
	const { chat } = await bench(t, (c) => (conversation(c.body).user === "rencanakan" ? { text: "Rencananya:\n1. Baca berkas\n2. Ubah isinya" } : talk(c)));
	const p = chat({ pick: { mode: "plan" } });
	await p.open();
	assert.equal(p.screen.set?.mode, "plan");
	p.prompt("p1", "rencanakan");
	await p.choose("plan", "run");
	await p.until("dijalankan", () => p.screen.entries.some((e) => e.v.some((v) => v.k === "user" && v.text === "Jalankan rencana ini.")));
	await p.quiet();
	assert.equal(p.screen.set?.mode, "ask_risky");
	await p.quit();
});

test("batas chat: dinaikkan lewat kartu atau dari HP, dan tetap berlaku di proses berikutnya", async (t) => {
	const { chat } = await bench(t, talk, { sessionLimit: 0.000001 });
	const p = chat();
	await p.open();
	p.prompt("p1", "halo");
	await p.choose("budget", "raise");
	await p.quiet();
	assert.ok(p.screen.entries.some((e) => e.v.some((v) => v.k === "text")));
	const kept = () => readFileSync(p.file!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.customType === "griphub.limit" && !e.data.start).map((e) => e.data.credits);
	assert.equal(kept().length, 1);
	assert.ok(kept()[0] > 0.000001);
	// Di antara dua giliran berkasnya mungkin milik terminal, jadi baru ditulis saat giliran berikutnya.
	p.send({ t: "limit", n: 900, credits: 7 });
	await p.until("batas diterima", () => p.got.some((m) => m.t === "ok" && m.n === 900));
	assert.equal(kept().length, 1);
	p.prompt("p2", "lagi");
	await p.until("p2", () => p.stages("p2").includes("read"));
	await p.quiet();
	assert.equal(kept().at(-1), 7);
	await p.quit();
	const q = chat({ file: p.file! });
	await q.open();
	q.prompt("p3", "sekali lagi");
	await q.until("p3", () => q.stages("p3").includes("read"));
	await q.quiet();
	assert.equal(q.screen.question, null, "batas 7 kredit masih berlaku, jadi tidak ditanya lagi");
	await q.quit();
});

test("batas harian dinaikkan di chat lain: pertanyaan yang sama di sini ikut tertutup dan kerjanya lanjut", async (t) => {
	const { b, chat } = await bench(t, talk);
	const p = chat({ daily: 0.000001 });
	await p.open();
	p.prompt("p1", "halo");
	await p.until("kartu batas", () => p.screen.question?.kind === "budget");
	p.send({ t: "daily", limit: 100 });
	await p.quiet();
	assert.equal(p.screen.question, null);
	assert.ok(p.screen.entries.some((e) => e.v.some((v) => v.k === "text")));
	await p.quit();
	assert.ok(env(b));
});
});
