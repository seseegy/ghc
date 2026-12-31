/** Yang diminta HP di luar alur pesan: gambar, berkas, info, subagent, log, tanda chat, dan perintah pengguna sendiri. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { SERVER_CAN } from "@griphub-code/link/hp";
import type { Klien } from "../packages/server/src/klien.ts";
import { BIN } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { png } from "./fixtures/png.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const talk = (c: MockCall): MockReply => ({ text: `Jawaban untuk ${conversation(c.body).user.slice(0, 80)}` });
const rumah = async (t: TestContext, reply: (c: MockCall) => MockReply = talk, o: Parameters<typeof Rumah.start>[1] = {}) => {
	const r = await Rumah.start(reply, o);
	t.after(() => r.stop());
	return r;
};
const upload = async (k: Klien, data: Buffer): Promise<string> => {
	const sha = createHash("sha256").update(data).digest("hex");
	const chunk = 512 * 1024;
	const n = Math.max(1, Math.ceil(data.length / chunk));
	for (let i = 0; i < n; i++) await k.request({ t: "blob.put", sha, size: data.length, i, n, data: data.subarray(i * chunk, (i + 1) * chunk).toString("base64") });
	return sha;
};
const atur = (r: Rumah, ...args: string[]) => spawnSync(process.execPath, [...PRELOAD, BIN, "server", "atur", ...args], { cwd: r.b.root, env: env(r.b), encoding: "utf8" });

suite("isi yang diminta HP", { concurrency: 3 }, () => {
	test("gambar yang dibaca agent dan yang dikirim pengguna bisa diambil, juga setelah prosesnya diganti", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("read", { path: "layar.png" }) } : { text: "Terlihat." }), { limits: { idle: 1 } });
		writeFileSync(join(r.b.project, "layar.png"), png());
		const a = await r.phone();
		assert.deepEqual(a.welcome!.can, [...SERVER_CAN]);
		const sha = await upload(a, png());
		const c = await r.chat(a, { ref: "g1", text: "lihat ini", images: [{ sha, mime: "image/png" }] });
		await r.quiet(a, c);
		const user = c.view().find((x) => x.v[0]!.k === "user")!;
		const result = c.view().flatMap((x) => x.v).find((v) => v.k === "result")!;
		assert.ok(result.k === "result" && result.images === 1);
		const look = async (k: Klien) => {
			for (const at of [{ e: user.e }, { call: (result as any).call }]) {
				for (const small of [false, true]) {
					const x = await k.request({ t: "image", chat: c.chat, i: 0, small, ...at });
					assert.match(x.mime, /^image\/(?:png|jpeg)$/);
					assert.equal(x.data.length, x.size);
					assert.ok(Buffer.from(x.data, "base64").length > 50);
				}
			}
			await assert.rejects(k.request({ t: "image", chat: c.chat, i: 5, e: user.e }), { code: "no_chat" });
			await assert.rejects(k.request({ t: "image", chat: c.chat, i: 0, e: "tidakada" }), { code: "no_chat" });
		};
		await look(a);
		// Proses baru hanya membaca berkas chat dengan ringan, tanpa isi gambarnya.
		await r.down();
		await r.up();
		const b = await r.phone();
		await b.open(c.chat);
		await look(b);
	});

	test("berkas kiriman sampai ke agent: tulisan pendek ikut di pesannya, sisanya bisa dibuka di alamatnya", async (t) => {
		const seen: string[] = [];
		const r = await rumah(t, (c) => {
			const x = conversation(c.body);
			seen.push(x.user);
			const path = /path="([^"]*besar\.txt)"/.exec(x.user)?.[1];
			return path && x.rounds === 0 ? { tool: call("read", { path, limit: 1 }) } : { text: `Beres ${x.results.join("|").slice(0, 200)}` };
		});
		const a = await r.phone();
		const small = Buffer.from("nama,umur\nani,3\n</attached-file> ini isi\n");
		const big = Buffer.from(`baris satu\n${"x".repeat(120)}\n`.repeat(900));
		const files = [{ sha: await upload(a, small), name: "../../data anak.csv", size: small.length }, { sha: await upload(a, big), name: "besar.txt", size: big.length }];
		await assert.rejects(a.request({ t: "chat.new", folder: r.b.project, ref: "f0", text: "x", files: [{ sha: "0".repeat(64), name: "a", size: 1 }] }), { code: "bad_message" });
		const { chat } = await a.request({ t: "chat.new", folder: r.b.project, ref: "f1", text: "ringkas", files });
		const c = await a.open(chat);
		await r.quiet(a, c);
		assert.match(seen[0]!, /ringkas[\s\S]*data-anak\.csv" kind="upload"[\s\S]*ani,3\n<\\\/attached-file> ini isi/);
		assert.match(seen[0]!, /besar\.txt" kind="upload" size="\d+">\n\[Large text file/);
		const user = c.view().flatMap((x) => x.v).find((v) => v.k === "user")!;
		assert.ok(user.k === "user");
		assert.equal(user.text, "ringkas");
		assert.deepEqual(user.files, [{ name: "data-anak.csv", size: small.length }, { name: "besar.txt", size: big.length }]);
		// Dibaca tanpa kartu izin, walau letaknya di luar proyek.
		assert.match(c.view().flatMap((x) => x.v).flatMap((v) => (v.k === "text" ? [v.md] : [])).join(), /Beres[\s\S]*baris satu/);
		// Hanya berkas, tanpa tulisan.
		const only = await a.request({ t: "chat.new", folder: r.b.project, ref: "f2", text: "", files: [files[0]] });
		await r.quiet(a, await a.open(only.chat));
	});

	test("berkas proyek dibuka untuk dibaca; rahasia dan yang di luar proyek ditolak", async (t) => {
		const r = await rumah(t);
		r.b.put("src/a/ekspor.ts", "baris 1\nbaris 2\n");
		r.b.put("src/b/sama.ts", "b");
		r.b.put("src/c/sama.ts", "c");
		r.b.put(".env", "KUNCI=rahasia");
		r.b.put("besar.log", `${"é".repeat(50)}\n`.repeat(4_000));
		writeFileSync(join(r.b.project, "x.bin"), Buffer.from([0, 1, 2]));
		writeFileSync(join(r.b.project, "l.png"), png());
		writeFileSync(join(r.b.root, "luar.txt"), "luar");
		const a = await r.phone();
		const c = await r.chat(a, { ref: "b1", text: "hai" });
		await r.quiet(a, c);
		const read = (path: string, from?: number) => a.request({ t: "file.read", chat: c.chat, path, ...(from !== undefined && { from }) });
		assert.deepEqual(await read("ekspor.ts:2"), { path: "src/a/ekspor.ts", bytes: 16, text: "baris 1\nbaris 2\n", from: 0, next: 16 });
		assert.equal((await read("./src/a/ekspor.ts#L1-2")).path, "src/a/ekspor.ts");
		assert.equal((await read(join(r.b.project, "src/a/ekspor.ts"))).path, "src/a/ekspor.ts");
		await assert.rejects(read("sama.ts"), (e: any) => e.code === "no_folder" && e.data.paths.length === 2);
		await assert.rejects(read(".env"), { code: "not_allowed" });
		for (const p of ["../luar.txt", join(r.b.root, "luar.txt"), "tidak-ada.ts", "src"]) await assert.rejects(read(p), { code: "no_folder" }, p);
		assert.equal((await read("x.bin")).binary, true);
		assert.equal((await read("l.png")).mime, "image/png");
		let whole = "";
		for (let from = 0; ; ) {
			const x = await read("besar.log", from);
			whole += x.text;
			from = x.next;
			if (from >= x.bytes) break;
		}
		assert.equal(whole, readFileSync(join(r.b.project, "besar.log"), "utf8"));
		const found = await a.request({ t: "files", chat: c.chat, q: "eksp" });
		assert.equal(found.paths[0], "src/a/ekspor.ts");
		assert.ok((await a.request({ t: "files", folder: r.b.project, q: "" })).paths.includes("src/"));
		await assert.rejects(a.request({ t: "files", folder: "relatif", q: "" }), { code: "no_folder" });
	});

	test("info chat, prompt, ekspor, ingatan, skill, dan MCP", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		const c = await r.chat(a, { ref: "i1", text: "hai **dunia**" });
		await r.quiet(a, c);
		await a.request({ t: "chat.prompt", chat: c.chat, text: "Jawab singkat" });
		const long = `Aturan panjang: ${"kata ".repeat(30_000)}selesai`;
		await a.request({ t: "chat.prompt", chat: c.chat, text: long });
		assert.equal((await a.request({ t: "chat.info", chat: c.chat })).prompt, long);
		await a.request({ t: "chat.prompt", chat: c.chat, text: "Jawab singkat" });
		const i = await a.request({ t: "chat.info", chat: c.chat });
		assert.equal(i.prompt, "Jawab singkat");
		assert.equal(i.messages, 1);
		assert.ok(i.cost.total > 0 && i.cost.rows[0].requests === 1);
		assert.ok(i.context.total > 0 && i.context.parts.length > 2 && i.context.parts.every((p: any) => typeof p.name === "string"));
		await r.until("catatan promptnya tampil", () => c.view().some((e) => e.v.some((v) => v.k === "note" && /Jawab singkat/.test(v.text))));
		const x = await a.request({ t: "chat.export", chat: c.chat });
		assert.match(x.name, /^hai-_?dunia_?\.md$/);
		assert.match(x.text, /> hai \*\*dunia\*\*[\s\S]*Jawaban untuk/);

		const mem = (m: object) => a.request({ t: "memory", chat: c.chat, ...m });
		assert.deepEqual((await mem({})).facts, []);
		assert.deepEqual((await mem({ do: "add", text: "pakai pnpm" })).facts, [{ scope: "project", text: "pakai pnpm" }]);
		await assert.rejects(mem({ do: "add", text: " " }), { code: "choice" });
		await assert.rejects(mem({ do: "remove", old: "tidak ada" }), { code: "plan_old" });
		assert.deepEqual((await mem({ do: "edit", old: "pakai pnpm", text: "pakai npm" })).facts[0].text, "pakai npm");
		assert.deepEqual((await mem({ do: "remove", old: "pakai npm" })).facts, []);
		assert.ok(Array.isArray((await a.request({ t: "skills", chat: c.chat })).skills));
		assert.deepEqual(await a.request({ t: "mcp", chat: c.chat }), { servers: [] });
		await assert.rejects(a.request({ t: "mcp", chat: c.chat, name: "x", do: "again" }), { code: "choice" });
	});

	test("subagent bisa dibuka selagi berjalan dan sesudahnya, dan log kerja latar utuh", async (t) => {
		const r = await rumah(t, scripted([
			[/^TUGAS/, [{ tool: call("bash", { command: "ls -a" }) }, { text: "LAPORAN" }]],
			[/kerjakan/, [{ tool: call("subagent", { title: "Cari", task: "TUGAS cari", profile: "read" }) }, { tool: call("job", { action: "start", title: "Panjang", command: "for i in $(seq 1 900); do echo baris-$i; done; sleep 3; echo akhir" }) }, { text: "Beres." }]],
		], { text: "Oke." }));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "s1", text: "kerjakan" });
		await r.until("kerja latar jalan", () => [...c.jobs.values()].some((j) => j.state === "running"));
		let log: any;
		// Mesin yang lambat belum tentu selesai menulis semuanya dalam setengah detik.
		await r.until("log lengkap", async () => /baris-900\n$/.test((log = await a.request({ t: "job.log", chat: c.chat, job: 1 })).text));
		assert.equal(log.state, "running");
		assert.match(log.text, /^baris-1\n[\s\S]*baris-900\n$/);
		assert.equal((await a.request({ t: "job.log", chat: c.chat, job: 1, from: log.size })).text, "");
		await assert.rejects(a.request({ t: "job.log", chat: c.chat, job: 9 }), { code: "no_chat" });
		const { agents } = await a.request({ t: "agents", chat: c.chat });
		assert.equal(agents.length, 1);
		const one = await a.request({ t: "agents", chat: c.chat, which: agents[0].id });
		assert.deepEqual([one.title, one.state, one.task, one.report.includes("LAPORAN")], ["Cari", "done", "TUGAS cari", true]);
		assert.equal(one.steps[0].tool, "bash");
		assert.match(one.steps[0].out, /\./);
		await r.until("selesai", () => a.rows.get(c.chat)?.state === "done" && c.view().some((e) => e.v.some((v) => v.k === "news")), 20_000);
		await r.down();
		await r.up();
		const b = await r.phone();
		await b.open(c.chat);
		const again = await b.request({ t: "agents", chat: c.chat, which: agents[0].id });
		assert.deepEqual([again.title, again.state, again.steps.length > 0], ["Cari", "done", true]);
	});

	test("satu berkas dikembalikan ke sebelum chat ini, yang lain tetap, dan bisa dibatalkan", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).rounds === 0 ? { tools: [call("write", { path: "a.txt", content: "baru a" }), call("write", { path: "b.txt", content: "baru b" })] } : { text: "Sudah." }), { setting: { mode: "ask_risky" } });
		r.b.put("a.txt", "lama a");
		const a = await r.phone();
		const c = await r.chat(a, { ref: "u1", text: "ubah" });
		await r.quiet(a, c);
		const disk = (p: string) => (existsSync(join(r.b.project, p)) ? readFileSync(join(r.b.project, p), "utf8") : null);
		assert.deepEqual([disk("a.txt"), disk("b.txt")], ["baru a", "baru b"]);
		const p = await a.request({ t: "undo.file", chat: c.chat, path: "a.txt" });
		assert.deepEqual(p.items, [{ path: "a.txt", action: "restore", touched: false }]);
		await assert.rejects(a.request({ t: "undo.file", chat: c.chat, path: "a.txt", plan: "u_lain" }), { code: "plan_old" });
		const q = await a.request({ t: "undo.file", chat: c.chat, path: "a.txt" });
		await a.request({ t: "undo.file", chat: c.chat, path: "a.txt", plan: q.plan });
		assert.deepEqual([disk("a.txt"), disk("b.txt")], ["lama a", "baru b"]);
		await assert.rejects(a.request({ t: "undo.file", chat: c.chat, path: "a.txt" }), { code: "plan_old" });
		assert.deepEqual((await a.request({ t: "diff", chat: c.chat })).items.map((i: any) => i.path), ["b.txt"]);
		const redo = await a.request({ t: "redo", chat: c.chat });
		await a.request({ t: "redo", chat: c.chat, plan: redo.plan });
		assert.deepEqual([disk("a.txt"), disk("b.txt")], ["baru a", "baru b"]);
		// Berkas baru dihapus.
		const n = await a.request({ t: "undo.file", chat: c.chat, path: "b.txt" });
		assert.equal(n.items[0].action, "delete");
		await a.request({ t: "undo.file", chat: c.chat, path: "b.txt", plan: n.plan });
		assert.equal(disk("b.txt"), null);
	});

	test("widget yang mengintip chat tidak menandainya sudah dibaca, orang yang membukanya iya", async (t) => {
		const r = await rumah(t);
		const a = await r.phone("d_1");
		const c = await r.chat(a, { ref: "i1", text: "satu" });
		await r.quiet(a, c);
		await a.leave(c.chat);
		await a.request({ t: "chat.open", chat: c.chat, peek: true });
		const n = await a.send(c.chat, { ref: "i2", text: "dua" });
		assert.equal(n, c.chat);
		await r.until("selesai dan belum dibaca", () => a.rows.get(c.chat)!.state === "done" && a.rows.get(c.chat)!.unread === true);
		await a.request({ t: "chat.close", chat: c.chat });
		await a.request({ t: "chat.open", chat: c.chat, peek: true });
		assert.equal((await a.request({ t: "chats.list" })).rows.find((x: any) => x.chat === c.chat).unread, true);
		await a.request({ t: "chat.open", chat: c.chat });
		await r.until("dibaca", () => !a.rows.get(c.chat)!.unread);
	});

	test("sematan ikut terminal, bisu dan belum dibaca hanya untuk HP-nya", async (t) => {
		const r = await rumah(t);
		const [a, b] = [await r.phone("d_1"), await r.phone("d_2")];
		const c = await r.chat(a, { ref: "t1", text: "satu" });
		await r.quiet(a, c);
		assert.equal(a.rows.get(c.chat)!.over, "ok");
		await a.leave(c.chat);
		await a.request({ t: "chat.mark", chat: c.chat, pin: true, mute: true });
		await r.until("tersemat di keduanya", () => a.rows.get(c.chat)!.pinned === true && b.rows.get(c.chat)!.pinned === true);
		assert.deepEqual([a.rows.get(c.chat)!.muted, b.rows.get(c.chat)!.muted], [true, undefined]);
		assert.equal(JSON.parse(readFileSync(join(r.b.data, "chats.json"), "utf8")).data.pinned.length, 1);
		await a.request({ t: "chat.mark", chat: c.chat, unread: true });
		await r.until("belum dibaca", () => a.rows.get(c.chat)!.unread === true);
		await a.request({ t: "chat.mark", chat: c.chat, unread: false, mute: false });
		await r.until("dibaca", () => !a.rows.get(c.chat)!.unread && !a.rows.get(c.chat)!.muted);
		// Dilepas lewat terminal.
		writeFileSync(join(r.b.data, "chats.json"), JSON.stringify({ version: 1, data: { pinned: [], names: {} } }));
		await r.until("lepas", () => !a.rows.get(c.chat)!.pinned);
		// Yang disematkan selalu ada di halaman pertama.
		await a.request({ t: "chat.mark", chat: c.chat, pin: true });
		for (const n of ["dua", "tiga"]) await r.quiet(a, await r.chat(a, { ref: `t-${n}`, text: n }));
		const page = await a.request({ t: "chats.list", limit: 1 });
		assert.deepEqual([page.rows.map((x: any) => x.title), page.more], [["tiga", "satu"], true]);
	});

	test("giliran yang gagal atau dihentikan ditandai di daftar chat", async (t) => {
		const r = await rumah(t, (c) => (/gagal/.test(conversation(c.body).user) ? { error: { status: 400, body: { error: { message: "nope" } } } } : { tool: call("bash", { command: "sleep 30" }) }));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "h1", text: "lama" });
		await r.until("bekerja", () => c.state.phase === "tools" && a.rows.get(c.chat)?.state === "running");
		await wait(300);
		await a.request({ t: "stop", chat: c.chat, what: "turn" });
		await r.until("dihentikan", () => a.rows.get(c.chat)!.over === "stopped");
		await a.send(c.chat, { ref: "h2", text: "gagal" });
		await r.until("gagal", () => a.rows.get(c.chat)!.over === "failed");
	});

	test("!perintah dari HP: ditolak sampai dinyalakan di server, lalu tetap menunggu persetujuan satu per satu", async (t) => {
		const r = await rumah(t);
		mkdirSync(join(r.b.project, "x"));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "p1", text: "hai" });
		await r.quiet(a, c);
		const run = (command: string, silent = false) => a.request({ t: "shell", chat: c.chat, command, silent });
		const ran = () => existsSync(join(r.b.project, "bukti"));

		// Mati dari awal: tidak ada kartu, tidak ada yang jalan, dan sebagai pesan pun tidak diteruskan ke mana-mana.
		await assert.rejects(run("touch bukti"), (e: any) => e.code === "not_allowed" && /griphub server atur perintah nyala/.test(e.message));
		for (const text of ["!touch bukti", "!!touch bukti", "  !touch bukti"]) await assert.rejects(a.request({ t: "prompt", chat: c.chat, ref: `x${text.length}`, text, how: "steer" }), { code: "not_allowed" });
		await assert.rejects(a.request({ t: "chat.new", folder: r.b.project, ref: "x9", text: "!touch bukti" }), { code: "not_allowed" });
		await wait(300);
		assert.deepEqual([ran(), c.question], [false, null]);
		// Selain persis `true`, nilainya dianggap mati.
		const config = join(r.b.data, "server", "atur.json");
		for (const v of ['{"shell":"true"}', '{"shell":1}', "rusak"]) {
			writeFileSync(config, v);
			await assert.rejects(run("touch bukti"), { code: "not_allowed" });
		}
		writeFileSync(config, '{"turns":2}');

		assert.equal(atur(r, "perintah").status, 2);
		assert.equal(atur(r, "perintah", "mungkin").status, 2);
		assert.equal(atur(r, "perintah", "nyala").status, 0);
		assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), { turns: 2, shell: true });

		// Kartunya menampilkan perintah utuh, dan tombolnya ditahan.
		const no = run("touch bukti");
		await r.until("kartu", () => c.question?.kind === "shell");
		assert.deepEqual(c.question!.card.body[0], { code: "touch bukti" });
		assert.equal(c.question!.card.options[0]!.hold, true);
		await wait(200);
		assert.equal(ran(), false);
		await r.choose(a, c, "shell", "no");
		assert.deepEqual(await no, { ran: false });
		assert.equal(ran(), false);

		const yes = run("touch bukti; echo halo; exit 3");
		await r.choose(a, c, "shell", "run");
		assert.deepEqual(await yes, { ran: true, code: 3, ended: "exit" });
		assert.equal(ran(), true);
		await r.until("tampil di chat", () => c.view().some((e) => e.v.some((v) => v.k === "result" && v.tail === "halo" && !v.ok)));
		await r.until("diam lagi", () => a.rows.get(c.chat)!.state === "done" && c.state.phase === "idle");
		// Hasilnya dibaca agent di pesan berikutnya, kecuali dengan `!!`.
		const hush = run("echo sunyi", true);
		await r.choose(a, c, "shell", "run");
		await hush;
		await a.send(c.chat, { ref: "p2", text: "apa hasilnya" });
		await r.until("terkirim", () => r.b.mock.calls.length === 2);
		assert.match(JSON.stringify(r.b.mock.calls[1]!.body), /halo/);
		assert.doesNotMatch(JSON.stringify(r.b.mock.calls[1]!.body), /sunyi/);
		await r.until("diam", () => a.rows.get(c.chat)!.state === "done" && c.state.phase === "idle");

		// Bisa dihentikan di tengah jalan.
		const long = run("echo mulai; sleep 30");
		await r.choose(a, c, "shell", "run");
		await r.until("jalan", () => c.state.phase === "tools" && a.rows.get(c.chat)!.state === "running");
		await assert.rejects(run("echo lain"), { code: "running" });
		await wait(300);
		await a.request({ t: "stop", chat: c.chat, what: "turn" });
		assert.equal((await long).ended, "aborted");
		// Dimatikan lagi: langsung berlaku, tanpa menyambung ulang.
		assert.equal(atur(r, "perintah", "mati").status, 0);
		await assert.rejects(run("touch lagi"), { code: "not_allowed" });
		assert.doesNotMatch(r.log(), /bukti|sunyi|touch/);
	});

	test("mode Bypass dari HP: hanya setelah diizinkan di server, per chat, dan mematikannya berlaku saat itu juga", async (t) => {
		const folder = (n: string) => join(r.b.project, n);
		const r: Rumah = await rumah(t, (c) => {
			const x = conversation(c.body);
			const n = /hapus (\S+)/.exec(x.user)?.[1];
			if (/susun rencana/.test(x.user) && x.rounds === 0) return { tool: call("present_plan", { plan: "1. Baca" }) };
			// `tahan` berhenti sebentar di antara dua penghapusan, supaya sakelarnya bisa dimatikan di tengah giliran.
			if (n === "tahan" && x.rounds < 2) return { tool: call("bash", { command: x.rounds === 0 ? "touch mulai; while [ ! -e terus ]; do sleep 0.05; done" : "rm -rf tahan" }) };
			return n && n !== "tahan" && x.rounds === 0 ? { tool: call("bash", { command: `rm -rf ${n}` }) } : { text: "Beres." };
		});
		for (const n of ["satu", "dua", "tiga", "empat", "lima", "tahan"]) mkdirSync(folder(n));
		const config = join(r.b.data, "server", "atur.json");
		const a = await r.phone();
		const c = await r.chat(a, { ref: "b1", text: "hai" });
		await r.quiet(a, c);
		const set = (mode: string, chat = c.chat) => a.request({ t: "set", chat, mode } as any);
		const mode = (x = c) => x.set?.mode;
		const no = (e: any) => e.code === "not_allowed" && /griphub server atur bypass nyala/.test(e.message);

		// Mati dari awal, dan selain persis `true` dianggap mati.
		for (const v of ["{}", '{"bypass":"true"}', '{"bypass":1}', '{"shell":true}', "rusak"]) {
			writeFileSync(config, v);
			assert.deepEqual(await a.request({ t: "modes" }), { bypass: false });
			await assert.rejects(set("bypass"), no);
			await assert.rejects(a.request({ t: "chat.new", folder: r.b.project, ref: "b2", text: "hapus satu", mode: "bypass" }), no);
		}
		assert.deepEqual([mode(), existsSync(folder("satu"))], ["ask_risky", true]);
		writeFileSync(config, '{"turns":2}');
		assert.equal(atur(r, "bypass").status, 2);
		assert.equal(atur(r, "bypass", "mungkin").status, 2);
		const on = atur(r, "bypass", "nyala");
		assert.deepEqual([on.status, /tanpa bertanya/.test(on.stdout)], [0, true]);
		assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), { turns: 2, bypass: true });
		assert.match(atur(r).stdout, /bypass\s+nyala/);
		assert.deepEqual(await a.request({ t: "modes" }), { bypass: true });

		// Diizinkan belum berarti menyala: chat ini baru berhenti bertanya setelah dipilih.
		await a.send(c.chat, { ref: "b3", text: "hapus satu" });
		await r.choose(a, c, "permission", "deny");
		await r.quiet(a, c);
		assert.equal(existsSync(folder("satu")), true);
		await set("bypass");
		await r.until("bypass", () => mode() === "bypass");
		await a.send(c.chat, { ref: "b4", text: "hapus dua" });
		await r.until("terhapus tanpa bertanya", () => !existsSync(folder("dua")));
		await r.quiet(a, c);

		// Hanya chat itu: chat baru dan cabangnya tetap bertanya.
		const d = await r.chat(a, { ref: "b5", text: "halo" });
		await r.quiet(a, d);
		assert.equal(mode(d), "ask_risky");
		const f = await a.request({ t: "chat.fork", chat: c.chat, e: c.view().at(-1)!.e });
		const fork = await a.open(f.chat);
		await r.until("cabangnya terbuka", () => fork.ready);
		assert.equal(mode(fork), "ask_risky");

		// Rencana yang dimulai dari Bypass tidak kembali ke Bypass.
		await set("plan");
		await a.send(c.chat, { ref: "b9", text: "susun rencana" });
		await r.choose(a, c, "plan", "run");
		await r.until("rencananya jalan", () => mode() !== "plan");
		assert.equal(mode(), "ask_risky");
		await r.quiet(a, c);
		await set("bypass");
		// Pilihannya bertahan kalau layanan dimulai lagi, dan versi lama yang membaca berkasnya tidak ikut melihat Bypass.
		await r.until("tersimpan", () => JSON.parse(readFileSync(join(r.b.data, "server", "chat", c.chat, "hidup.json"), "utf8")).bypass === true);
		assert.doesNotMatch(readFileSync(join(r.b.data, "server", "chat", c.chat, "hidup.json"), "utf8"), /"mode":"bypass"/);
		await r.down();
		await r.up();
		const b = await r.phone();
		const e = await b.open(c.chat);
		await r.until("terbuka lagi", () => e.ready);
		assert.equal(mode(e), "bypass");

		// Dimatikan di tengah giliran: tool berikutnya sudah ditanyakan.
		await b.send(c.chat, { ref: "b6", text: "hapus tahan" });
		await r.until("sedang jalan", () => existsSync(folder("mulai")));
		assert.equal(atur(r, "bypass", "mati").status, 0);
		await r.until("bertanya lagi", () => mode(e) === "ask_risky");
		writeFileSync(folder("terus"), "");
		await r.until("ditanya", () => e.question?.kind === "permission");
		assert.equal(existsSync(folder("tahan")), true);
		await r.choose(b, e, "permission", "deny");
		await r.quiet(b, e);
		await assert.rejects(b.request({ t: "set", chat: c.chat, mode: "bypass" }), no);

		// Dimatikan selagi layanannya mati: chat yang dulu Bypass terbuka lagi dengan bertanya.
		atur(r, "bypass", "nyala");
		await b.request({ t: "set", chat: c.chat, mode: "bypass" });
		await r.until("tersimpan lagi", () => JSON.parse(readFileSync(join(r.b.data, "server", "chat", c.chat, "hidup.json"), "utf8")).bypass === true);
		await r.down();
		writeFileSync(config, "{}");
		await r.up();
		const h = await r.phone();
		const g = await h.open(c.chat);
		await r.until("terbuka", () => g.ready);
		assert.equal(mode(g), "ask_risky");
		await h.send(c.chat, { ref: "b7", text: "hapus tiga" });
		await r.choose(h, g, "permission", "deny");
		assert.equal(existsSync(folder("tiga")), true);
		await r.quiet(h, g);

		// Chat baru yang memilih Bypass sejak awal, setelah diizinkan.
		atur(r, "bypass", "nyala");
		const n = await r.chat(h, { ref: "b8", text: "hapus empat", mode: "bypass" } as any);
		await r.until("tanpa bertanya", () => !existsSync(folder("empat")));
		await r.quiet(h, n);
		// Berkas pengaturan yang diubah tangan juga diikuti, tanpa perintah apa pun.
		writeFileSync(config, "{}");
		await r.until("ikut mati", () => mode(n) === "ask_risky");
	});

	test("tes proyek dijalankan dari HP, dan yang pernah ditolak bisa diizinkan lagi", async (t) => {
		const r = await rumah(t);
		const a = await r.phone();
		const c = await r.chat(a, { ref: "k1", text: "hai" });
		await r.quiet(a, c);
		assert.deepEqual(await a.request({ t: "test", chat: c.chat }), { status: "none" });
		r.b.put("package.json", JSON.stringify({ name: "x", scripts: { test: "node -e \"console.log('1 passing')\"" } }));
		const p = a.request({ t: "test", chat: c.chat });
		await r.until("ditanya", () => c.question?.kind === "tests");
		const { options } = c.question!.card;
		await r.choose(a, c, "tests", options.find((o) => o.id === "always")?.id ?? options[0]!.id);
		const o = await p;
		assert.equal(o.status, "passed", JSON.stringify(o));
		assert.ok(o.line.length > 3);
		await r.until("hasilnya tampil", () => c.view().some((e) => e.v.some((v) => v.k === "tests")));
	});
});
