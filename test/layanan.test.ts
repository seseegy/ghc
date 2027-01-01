/** Layanan induk: soketnya tertutup untuk yang lain, chat yang mati tidak membawanya, dan batasnya dipegang (potongan 1.8). */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { suite, type TestContext, test } from "node:test";
import { BerkasChat } from "../packages/server/src/berkas.ts";
import { Indeks } from "../packages/server/src/indeks.ts";
import { KotakMasuk } from "../packages/server/src/masuk.ts";
import { Pemotong } from "../packages/server/src/sambungan.ts";
import { defaultLimits, readLimits, serverPaths, socketPlace } from "../packages/server/src/tempat.ts";
import { BIN } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import type { MockCall, MockReply } from "./fixtures/mock-router.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";

const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
const talk = (c: MockCall): MockReply => ({ text: `Jawaban untuk ${conversation(c.body).user}` });
const rumah = async (t: TestContext, reply: (c: MockCall) => MockReply = talk, o: Parameters<typeof Rumah.start>[1] = {}) => {
	const r = await Rumah.start(reply, o);
	t.after(() => r.stop());
	return r;
};
/** Baris-baris yang datang di sambungan mentah. */
const listen = (s: ReturnType<Rumah["raw"]>) => {
	const got: any[] = [];
	const state = { got, closed: false };
	const cut = new Pemotong(1 << 26);
	s.on("data", (b: Buffer) => got.push(...cut.push(b).map((l) => JSON.parse(l!))));
	s.on("close", () => (state.closed = true));
	s.on("error", () => {});
	return state;
};

test("baris dipotong per byte: huruf yang terbelah utuh lagi, dan baris raksasa dilewati tanpa merusak yang lain", () => {
	const all = Buffer.from(`{"a":"é日"}\n${"x".repeat(50)}\n\n{"b":1}\r\nsisa`);
	for (const size of [1, 2, 3, 7, 1000]) {
		const p = new Pemotong(20);
		const out: (string | null)[] = [];
		for (let i = 0; i < all.length; i += size) out.push(...p.push(all.subarray(i, i + size)));
		assert.deepEqual(out, ['{"a":"é日"}', null, '{"b":1}'], `potongan ${size}`);
	}
});

test("batas mengikuti memori server, dan bisa diatur", () => {
	const GB = 1024 ** 3;
	assert.deepEqual(defaultLimits(8 * GB), { turns: 4, chats: 8, idle: 10 });
	assert.deepEqual(defaultLimits(3.8 * GB), { turns: 4, chats: 8, idle: 10 });
	assert.deepEqual(defaultLimits(2 * GB), { turns: 3, chats: 6, idle: 10 });
	assert.deepEqual(defaultLimits(1 * GB), { turns: 1, chats: 3, idle: 5 });
	assert.deepEqual(defaultLimits(0.25 * GB), { turns: 1, chats: 1, idle: 5 });
	const p = serverPaths("/tidak/ada");
	assert.deepEqual(readLimits(p, 8 * GB), { turns: 4, chats: 8, idle: 10 });
	assert.equal(socketPlace(p, {}), "/tidak/ada/run/server.sock");
	assert.equal(socketPlace(serverPaths(`/${"a".repeat(120)}`), { XDG_RUNTIME_DIR: "/run/user/1" }), "/run/user/1/griphub-server.sock");
});

suite("layanan", { concurrency: 3 }, () => {
	test("chat baru dari HP selesai, HP kedua dalam bahasa lain melihat hal yang sama, dan izin tertutup di keduanya", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "rm -rf lama" }) } : { text: "Sudah." }));
		mkdirSync(join(r.b.project, "lama"));
		const [a, b] = [await r.phone("d_1"), await r.phone("d_2", "en")];
		assert.equal(a.welcome!.device, "d_1");
		const c = await r.chat(a, { ref: "p1", text: "hapus lama" });
		await r.until("chat muncul di HP kedua", () => b.rows.has(c.chat));
		const d = await b.open(c.chat);
		await r.until("pertanyaan di keduanya", () => c.question !== null && d.question !== null);
		await r.until("daftar ikut", () => b.rows.get(c.chat)!.state === "waiting");
		assert.notEqual(c.question!.card.title, d.question!.card.title);
		await r.choose(b, d, "permission", "once");
		await r.until("tertutup di keduanya", () => c.question === null && d.question === null);
		assert.deepEqual(c.closed!.by, { device: "d_2", name: "HP d_2" });
		await assert.rejects(a.request({ t: "answer", chat: c.chat, q: c.closed!.q, choice: "once", seen: "0".repeat(16) }), { code: "closed" });
		await r.quiet(a, c);
		await r.quiet(b, d);
		assert.ok(!existsSync(join(r.b.project, "lama")));
		// Biaya pastinya ditulis setelah giliran selesai, dan tiba di kedua HP tidak tepat bersamaan.
		await r.until("entrinya sama", () => String(c.entries.map((e) => e.e)) === String(d.entries.map((e) => e.e)));
		await r.until("ujungnya sama", () => a.rows.get(c.chat)!.tip === c.tip);
		assert.deepEqual([a.rows.get(c.chat)!.title, a.rows.get(c.chat)!.line], ["hapus lama", "Sudah."]);
		await r.until("biaya ikut", () => a.account!.today > 0);
		// Pesan yang sama dari kotak keluar HP: chatnya tetap satu.
		assert.equal(await a.send(null, { ref: "p1", text: "hapus lama", folder: r.b.project }), c.chat);
		assert.equal(a.rows.size, 1);
		// Log memuat jenis pesan dan ukurannya, tidak pernah isinya.
		assert.match(r.log(), /in device=d_1 t=chat\.new/);
		assert.doesNotMatch(r.log(), /lama|Sudah|proyek/);
	});

	test("alat MCP proyek sudah ada di giliran pertama chat baru, begitu foldernya dipercaya", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).rounds === 0 ? { tool: call("mcp__uji__catat", { isi: "x" }) } : { text: "Dicatat." }));
		r.b.put(".mcp.json", JSON.stringify({ mcpServers: { uji: { command: process.execPath, args: [fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url))] } } }));
		const a = await r.phone();
		const c = await r.chat(a, { ref: "m1", text: "catat" });
		await r.choose(a, c, "trust", "yes");
		await r.choose(a, c, "mcp", "once");
		await r.quiet(a, c);
	});

	test("soket hanya untuk akun ini, layanan kedua menolak jalan, dan yang tidak dikenal diputus", async (t) => {
		const r = await rumah(t, talk, { rules: { hello: 400, ping: 150, silent: 700 } });
		assert.equal(statSync(r.socket).mode & 0o777, 0o600);
		assert.equal(statSync(join(r.b.data, "run")).mode & 0o777, 0o700);
		assert.equal(statSync(join(r.b.data, "server")).mode & 0o777, 0o700);
		const second = spawnSync(process.execPath, [...PRELOAD, BIN, "server", "jalan"], { cwd: r.b.root, env: env(r.b), encoding: "utf8" });
		// Kode ini membuat systemd berhenti mencobanya.
		assert.equal(second.status, 75);
		assert.match(second.stderr, new RegExp(`already running|sudah jalan \\(pid ${r.child!.pid}\\)`));

		const hello = { t: "hello", id: 1, v: 1, app: "0.1.0", lang: "id" };
		const stranger = r.raw("d_lain");
		const s = listen(stranger);
		stranger.write(`${JSON.stringify(hello)}\n`);
		await r.until("ditolak", () => s.closed);
		assert.deepEqual([s.got[0].code, s.got[0].re], ["revoked", 1]);
		// Tanpa baris jembatan, dan pesan sebelum menyapa.
		for (const [device, first] of [[null, hello], ["d_1", { t: "chats.list", id: 1 }]] as const) {
			const x = r.raw(device);
			const y = listen(x);
			x.write(`${JSON.stringify(first)}\n`);
			await r.until("diputus", () => y.closed);
			assert.deepEqual(y.got, []);
		}
		// HP mencoba menyelipkan baris jembatan sendiri setelah yang asli.
		const fake = r.raw("d_lain");
		const f = listen(fake);
		fake.write(`${JSON.stringify({ t: "bridge", device: "d_1" })}\n${JSON.stringify(hello)}\n`);
		await r.until("tetap ditolak", () => f.closed);
		assert.ok(!f.got.some((m) => m.t === "welcome"));
		const old = r.raw();
		const o = listen(old);
		old.write(`${JSON.stringify({ ...hello, v: 99 })}\n`);
		await r.until("versi ditolak", () => o.closed);
		assert.equal(o.got[0].code, "version");

		// Sambungan yang mati diam-diam: tidak menyapa, lalu yang membeku setelah menyapa.
		const at = Date.now();
		const mute = listen(r.raw());
		await r.until("tidak menyapa", () => mute.closed);
		assert.ok(Date.now() - at >= 300 && Date.now() - at < 3_000);
		const frozen = r.raw();
		const z = listen(frozen);
		frozen.write(`${JSON.stringify(hello)}\n`);
		await r.until("disapa", () => z.got.some((m) => m.t === "welcome"));
		const began = Date.now();
		await r.until("diputus server", () => z.closed);
		assert.ok(Date.now() - began >= 500 && Date.now() - began < 3_000, `${Date.now() - began}`);
		assert.ok(z.got.some((m) => m.t === "ping"));
		await r.until("tercatat", () => /closed device=d_1 why=silent/.test(r.log()));
		// Yang membalas ping tetap tersambung, dan sambungan baru dari HP yang sama menggantikan yang lama.
		const a = await r.phone();
		await wait(1_000);
		assert.ok(a.connected);
		const b = await r.phone();
		await r.until("digantikan", () => a.bye === "replaced" && !a.connected);
		assert.ok(b.connected);
	});

	test("pesan yang salah, terlalu besar, atau terlalu banyak dijawab dengan kodenya, dan sambungan tetap hidup", async (t) => {
		const r = await rumah(t);
		const x = r.raw();
		const s = listen(x);
		const put = (m: unknown) => x.write(`${typeof m === "string" ? m : JSON.stringify(m)}\n`);
		put({ t: "hello", id: 1, v: 1, app: "0.1.0", lang: "id" });
		await r.until("disapa", () => s.got.some((m) => m.t === "account"));
		put("bukan json");
		put({ t: "prompt", id: 2, chat: "c" });
		put({ t: "chat.open", id: 3, chat: "../../etc" });
		put({ t: "chat.open", id: 6, chat: "tidak-ada" });
		put(`{"t":"ping","id":4,"x":"${"a".repeat(1_100_000)}"}`);
		put({ t: "ping", id: 5 });
		await r.until("dijawab", () => s.got.some((m) => m.re === 5));
		const errors = s.got.filter((m) => m.t === "error").map((m) => [m.re, m.code]);
		assert.deepEqual(errors, [[undefined, "bad_message"], [2, "bad_message"], [3, "bad_message"], [6, "no_chat"], [undefined, "too_large"]]);
		await wait(1_100);
		for (let i = 100; i < 180; i++) put({ t: "ping", id: i });
		await r.until("semua dijawab", () => s.got.filter((m) => m.re >= 100).length === 80);
		const rate = s.got.filter((m) => m.code === "rate").length;
		assert.ok(rate >= 20 && rate <= 32, `${rate}`);
		assert.equal(new Set(s.got.filter((m) => m.re >= 100).map((m) => m.re)).size, 80);
		x.destroy();
	});

	test("proses chat dimatikan acak berkali-kali: layanan tetap hidup, chat lain tidak terganggu", async (t) => {
		const r = await rumah(t, (c) => {
			const { user, rounds } = conversation(c.body);
			return user.startsWith("lama") && rounds < 3 ? { tool: call("bash", { command: "sleep 0.4" }) } : talk(c);
		});
		const k = await r.phone();
		const other = await r.phone("d_2");
		const calm = await r.chat(other, { ref: "t0", text: "tenang", folder: r.b.root });
		await r.quiet(other, calm);
		const chats = await Promise.all([1, 2, 3].map((n) => r.chat(k, { ref: `p${n}`, text: `lama ${n}`, shared: true })));
		let killed = 0;
		for (let i = 0; i < 12; i++) {
			await wait(120 + Math.random() * 250);
			const all = r.pids();
			const pid = all[Math.floor(Math.random() * all.length)];
			if (!pid) continue;
			try {
				process.kill(pid, "SIGKILL");
				killed++;
			} catch {}
		}
		assert.ok(killed >= 8, `${killed}`);
		assert.equal(r.code, undefined);
		// Yang terpotong ditandai, dan Lanjutkan atau pesan baru selalu bisa membukanya lagi.
		for (const [i, c] of chats.entries()) {
			await r.until("dikirim", async () => {
				try {
					await k.send(c.chat, { ref: `q${i}`, text: `akhir ${i}`, shared: true });
					return true;
				} catch {
					return false;
				}
			});
			await k.open(c.chat, c.tip ?? undefined);
			// Prosesnya bisa mati tepat setelah pesannya tersimpan dan sebelum dibaca. Pesannya tidak hilang, menunggu Lanjutkan.
			const read = () => c.entries.some((e) => e.v.some((v) => v.k === "user" && v.ref === `q${i}`));
			await r.until("dibaca atau terputus", () => c.ready && (read() || c.state.phase === "cut"));
			if (c.state.phase === "cut") {
				assert.equal(c.state.cut?.why, "crash");
				await k.request({ t: "chat.continue", chat: c.chat, ref: `lanjut${i}`, shared: true });
			}
			await r.quiet(k, c);
			assert.equal(c.gaps, 0);
			const users = c.entries.flatMap((e) => e.v.flatMap((v) => (v.k === "user" ? [v.ref] : [])));
			assert.deepEqual(users.filter((u) => u?.startsWith("p") || u?.startsWith("q")), [`p${i + 1}`, `q${i}`]);
		}
		const calmAgain = await other.open(calm.chat);
		assert.ok(calmAgain.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk tenang")));
	});

	test("mati tepat setelah pesan yang mengarahkan masuk ke chat: tidak dikirim dua kali, walau ada antrean yang lebih dulu", async (t) => {
		const r = await rumah(t);
		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "halo" });
		await r.quiet(k, c);
		k.close();
		const chats = r.pids();
		await r.down("SIGKILL");
		// Proses chatnya masih hidup sebentar tanpa layanan, dan catatan terakhirnya bisa membuat cabang di berkas yang diubah di bawah.
		const alive = (pid: number) => {
			try {
				return process.kill(pid, 0);
			} catch {
				return false;
			}
		};
		await r.until("proses chatnya berhenti", () => !chats.some(alive));
		// Seperti prosesnya mati di antara tulisan pesan dan catatan asalnya di berkas chat.
		const file = new Indeks({ sessions: serverPaths(r.b.data).sessions, store: join(r.b.root, "indeks-uji.json") });
		await file.scan();
		new BerkasChat(file.path(c.chat)!).append({ type: "message", message: { role: "user", content: [{ type: "text", text: "yang mengarahkan" }], timestamp: Date.now() } });
		const box = new KotakMasuk(join(r.b.data, "server", "chat", c.chat));
		box.add({ ref: "antre", text: "yang mengantre", how: "queue", device: "d_1" });
		box.add({ ref: "arah", text: "yang mengarahkan", how: "steer", device: "d_1" });
		await r.up();
		await k.attach(r.raw());
		await k.open(c.chat, c.tip ?? undefined);
		const users = () => c.entries.flatMap((e) => e.v.flatMap((v) => (v.k === "user" ? [`${v.ref} ${v.text}`] : [])));
		await r.until("terputus", () => c.state.phase === "cut");
		assert.deepEqual(users(), ["p1 halo", "arah yang mengarahkan"]);
		await k.request({ t: "chat.continue", chat: c.chat, ref: "lanjut", shared: true });
		await r.until("antreannya dibaca", () => users().includes("antre yang mengantre"));
		await r.quiet(k, c);
		assert.equal(users().filter((u) => u.endsWith("yang mengarahkan")).length, 1);
	});

	test("chat yang mati tiga kali berturut-turut tidak dibuka lagi sendiri, sampai pengguna yang memintanya", async (t) => {
		const r = await rumah(t);
		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "halo" });
		await r.quiet(k, c);
		const crashed: any[] = [];
		k.onMessage = (m) => m.t === "error" && m.re === undefined && crashed.push(m);
		for (let i = 0; i < 3; i++) {
			await r.until("hidup", () => r.pids().length === 1);
			const [pid] = r.pids();
			process.kill(pid!, "SIGKILL");
			await r.until("mati", () => !r.pids().includes(pid!));
		}
		await r.until("dikabarkan", () => crashed.length === 1);
		assert.equal(crashed[0].code, "crashed");
		await wait(300);
		assert.deepEqual(r.pids(), []);
		await k.open(c.chat, c.tip!);
		await k.send(c.chat, { ref: "p2", text: "lagi" });
		await r.until("jawaban", () => c.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk lagi")));
	});

	test("giliran bersamaan dibatasi: yang berikutnya antre, menyebut urutannya, lalu jalan sendiri", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "lama" && conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "while [ ! -e lanjut ]; do sleep 0.05; done" }) } : talk(c)), { limits: { turns: 1, chats: 8, idle: 10 } });
		const k = await r.phone();
		const one = await r.chat(k, { ref: "p1", text: "lama" });
		await r.until("jalan", () => one.open.size === 1);
		await assert.rejects(k.send(null, { ref: "p2", text: "dua", folder: r.b.project }), (e: any) => e.code === "folder_busy" && e.data.chat === one.chat);
		const two = await r.chat(k, { ref: "p2", text: "dua", shared: true });
		const three = await r.chat(k, { ref: "p3", text: "tiga", shared: true });
		await r.until("antre", () => two.state.place === 1 && three.state.place === 2);
		assert.equal(k.rows.get(two.chat)!.state, "queued");
		// Ditarik dari antrean: yang di belakangnya maju.
		await k.request({ t: "stop", chat: two.chat, what: "turn" });
		assert.equal(two.stages.get("p2")?.stage, "returned");
		await r.until("maju", () => three.state.place === 1);
		writeFileSync(join(r.b.project, "lanjut"), "");
		await r.quiet(k, one);
		await r.quiet(k, three);
		assert.equal(two.entries.length, 0);
	});

	test("layanan mati mendadak di tengah giliran, lalu menyala: ditandai terputus dan tidak diulang", async (t) => {
		const r = await rumah(t, (c) => (conversation(c.body).user === "kerja" && conversation(c.body).rounds === 0 ? { tool: call("bash", { command: "echo x >> hitung.txt; sleep 20" }) } : talk(c)));
		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "kerja" });
		await r.until("jalan", () => existsSync(join(r.b.project, "hitung.txt")));
		await k.send(c.chat, { ref: "p2", text: "susulan", how: "queue" });
		const epoch = k.welcome!.epoch;
		await r.down("SIGKILL");
		await r.until("HP tahu", () => !k.connected);
		// Proses chatnya ikut berhenti sendiri setelah induknya hilang.
		await r.up();
		await k.attach(r.raw());
		assert.notEqual(k.welcome!.epoch, epoch);
		await r.until("daftar ikut", () => k.rows.get(c.chat)!.state === "cut");
		await r.until("terputus", () => c.state.phase === "cut");
		assert.equal(c.state.cut!.why, "restart");
		await r.until("susulan masih ada", () => c.queue.some((q) => q.ref === "p2"));
		await k.request({ t: "chat.continue", chat: c.chat, ref: "l1" });
		await r.until("susulan dijawab", () => c.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk susulan")));
		assert.equal(readFileSync(join(r.b.project, "hitung.txt"), "utf8"), "x\n");
		assert.equal(c.gaps, 0);
		// Berhenti dengan rapi: pamit dulu, dan soketnya hilang.
		await r.down();
		assert.equal(r.code, 0);
		assert.ok(!existsSync(r.socket) && k.bye === "stopping");
	});

	test("chat yang diam ditutup, chat yang terlalu banyak bergantian, dan semuanya bisa dibuka lagi", async (t) => {
		const r = await rumah(t, talk, { limits: { turns: 2, chats: 2, idle: 10 } });
		const k = await r.phone();
		const all: Awaited<ReturnType<typeof r.chat>>[] = [];
		for (const n of [1, 2, 3, 4]) {
			const c = await r.chat(k, { ref: `p${n}`, text: `chat ${n}`, shared: true });
			await r.quiet(k, c);
			all.push(c);
		}
		await r.until("paling banyak dua", () => r.pids().length <= 2);
		// Yang prosesnya sudah ditutup tetap menerima pesan.
		await k.send(all[0]!.chat, { ref: "p5", text: "lagi", shared: true });
		await r.until("dijawab", () => all[0]!.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk lagi")));
		assert.equal(all[0]!.gaps, 0);
		await r.quiet(k, all[0]!);
		await r.until("urutan ikut", async () => (await k.request({ t: "chats.list", limit: 2 })).rows.map((x: any) => x.title).join() === "chat 1,chat 4");
	});

	test("folder, model, akun, gambar, arsip, nama, batas, dan hapus", async (t) => {
		const r = await rumah(t);
		mkdirSync(join(r.b.project, "sub"));
		mkdirSync(join(r.b.project, ".rahasia"));
		writeFileSync(join(r.b.project, "berkas.txt"), "x");
		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "halo" });
		await r.quiet(k, c);
		const f = await k.request({ t: "folders", path: r.b.project });
		assert.deepEqual(f.dirs.map((d: any) => d.name), ["sub"]);
		assert.deepEqual((await k.request({ t: "folders" })).recent.map((x: any) => x.path), [r.b.project]);
		await assert.rejects(k.request({ t: "folders", path: "/tidak/ada" }), { code: "no_folder" });
		await assert.rejects(k.send(null, { ref: "x1", text: "halo", folder: "relatif" }), { code: "no_folder" });
		const m = await k.request({ t: "models" });
		assert.ok(m.models.length > 3 && m.models.every((x: any) => typeof x.price === "string"));
		assert.equal((await k.request({ t: "account" })).login, true);

		const data = randomBytes(1_200_000);
		const sha = createHash("sha256").update(data).digest("hex");
		const n = Math.ceil(data.length / (512 * 1024));
		const put = (i: number, d = data) => k.request({ t: "blob.put", sha, size: data.length, i, n, data: d.subarray(i * 512 * 1024, (i + 1) * 512 * 1024).toString("base64") });
		assert.deepEqual([await put(0), await put(2), await put(1)], [{ have: false, next: 1 }, { have: false, next: 1 }, { have: true }]);
		assert.deepEqual(readFileSync(join(r.b.data, "server", "gambar", sha)), data);
		assert.deepEqual(await put(0), { have: true });
		await assert.rejects(k.request({ t: "blob.put", sha: "b".repeat(64), size: 3, i: 0, n: 1, data: "YWJj" }), { code: "bad_message" });
		await assert.rejects(k.send(c.chat, { ref: "x2", text: "ini", images: [{ sha: "c".repeat(64), mime: "image/png" }] }), { code: "bad_message" });

		await assert.rejects(k.send(c.chat, { ref: "x3", text: "!ls" }), { code: "not_allowed" });
		await assert.rejects(k.send(c.chat, { ref: "x4", text: `kunciku ${r.b.mock.opts.key ?? env(r.b).GRIPHUB_API_KEY}` }), { code: "not_allowed" });
		assert.ok(!readFileSync(join(r.b.data, "server", "chat", c.chat, "kotak-masuk.jsonl"), "utf8").includes("kunciku"));
		await assert.rejects(k.request({ t: "chat.new", ref: "x5", text: "a", folder: r.b.project, mode: "bypass" }), { code: "not_allowed" });

		await k.request({ t: "chat.name", chat: c.chat, name: "Nama baru" });
		await r.until("nama ikut", () => k.rows.get(c.chat)!.title === "Nama baru");
		await k.request({ t: "chat.archive", chat: c.chat, on: true });
		assert.deepEqual((await k.request({ t: "chats.list" })).rows, []);
		assert.equal((await k.request({ t: "chats.list", archived: true })).rows.length, 1);
		await k.request({ t: "limits.set", daily: 12 });
		assert.equal(JSON.parse(readFileSync(join(r.b.data, "settings.json"), "utf8")).data.dailyLimit, 12);
		await r.until("batas ikut", () => k.account!.daily === 12);
		await k.request({ t: "limits.set", chat: c.chat, session: 3 });
		assert.equal(JSON.parse(readFileSync(join(r.b.data, "server", "chat", c.chat, "hidup.json"), "utf8")).pick.limit, 3);
		await k.request({ t: "chat.delete", chat: c.chat });
		await r.until("hilang", () => !k.rows.has(c.chat));
		assert.ok(!existsSync(join(r.b.data, "server", "chat", c.chat)));
		await assert.rejects(k.open(c.chat), { code: "no_chat" });
		await assert.rejects(k.request({ t: "notify", kind: "ntfy" }), { code: "unsupported" });
	});

	test("HP yang tidak membaca: tulisan basi dibuang, lalu disusulkan dengan potret baru", async (t) => {
		const r = await rumah(t, (c) => ({ text: `${conversation(c.body).user} ${"kata yang panjang ".repeat(8_000)}` }), { rules: { silent: 60_000, outgoing: 60_000 } });
		const [k, other] = [await r.phone(), await r.phone("d_2")];
		const c = await r.chat(k, { ref: "p1", text: "satu" });
		await r.quiet(k, c);
		const d = await other.open(c.chat);
		k.pause(true);
		for (const n of [2, 3]) {
			await other.send(c.chat, { ref: `p${n}`, text: `pesan ${n}` });
			await r.until(`p${n}`, () => d.stages.get(`p${n}`)?.stage === "read" && d.entries.filter((e) => e.v.some((v) => v.k === "text")).length === n && d.state.phase === "idle");
		}
		await r.until("dibuang", () => /behind chat=\S+ device=d_1/.test(r.log()));
		k.pause(false);
		await r.until("menyusul", () => c.tip === d.tip && c.state.phase === "idle");
		assert.deepEqual(c.entries, d.entries);
		assert.equal(c.gaps, 0);
	});

	test("status, log, dan batas dari terminal; batas baru langsung berlaku", async (t) => {
		const r = await rumah(t, talk, { limits: { turns: 2 } });
		const run = (...args: string[]) => r.b.run(args, { ...env(r.b), LANG: "id_ID.UTF-8", MOCK_KEEP: "1" });
		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "rahasia besar" });
		await r.quiet(k, c);
		const s = await run("server", "status");
		assert.equal(s.code, 0, s.stderr);
		assert.match(s.stdout, /^Versi +0\.\d/);
		assert.match(s.stdout, /HP tersambung +HP d_1/);
		assert.match(s.stdout, new RegExp(`${c.chat}  \\d+ MB  diam`));
		assert.match(s.stdout, /Sedang bekerja +0 dari 2/);
		const log = await run("server", "log");
		assert.match(log.stdout, /in device=d_1 t=chat\.new/);
		assert.doesNotMatch(log.stdout, /rahasia|proyek/);
		assert.match((await run("server", "atur")).stdout, /giliran +2/);
		for (const bad of [["giliran", "0"], ["giliran", "99"], ["giliran", "dua"], ["giliran"], ["giliran", "2", "3"], ["lain", "2"], ["constructor", "2"]]) assert.equal((await run("server", "atur", ...bad)).code, 2, bad.join(" "));
		assert.equal((await run("server", "atur", "giliran", "3")).code, 0);
		assert.match((await run("server", "status")).stdout, /0 dari 3/);
		assert.deepEqual(JSON.parse(readFileSync(join(r.b.data, "server", "atur.json"), "utf8")), { turns: 3 });
		// Kata yang bukan perintah tetap menjadi pesan untuk agent.
		assert.equal((await run("server", "status", "apa")).code, 2);
		await r.down();
		assert.equal((await run("server", "status")).code, 1);
	});
});
