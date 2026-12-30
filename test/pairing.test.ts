/** Pairing: dua sisi harus setuju, dan tautan yang bocor tidak bisa menyetujui dirinya sendiri (potongan 1.12). */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { commitment, type FromServer, readLink } from "@griphub-code/link/hp";
import { Klien } from "../packages/server/src/klien.ts";
import { pairPhone } from "../packages/server/src/klien-pairing.ts";
import { dialSsh, oneTimeKey } from "../packages/server/src/klien-ssh.ts";
import { BIN } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { canRunPty, Pty } from "./fixtures/pty.ts";
import { conversation } from "./fixtures/scenario.ts";
import { canRunSshd } from "./fixtures/sshd.ts";
import { SshdHp } from "./fixtures/sshd-hp.ts";

const HOST = `ssh-ed25519 ${"A".repeat(43)}`;
const OTHER = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB6fV1mGdYcQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5c laptop\n";

/** `griphub hp` tanpa layarnya: sambungan perintah di server. */
class Terminal {
	readonly s: Socket;
	readonly got: any[] = [];
	closed = false;
	constructor(r: Rumah, host = HOST) {
		this.s = connect(r.socket);
		let text = "";
		this.s.on("data", (b) => {
			text += b;
			for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n")) {
				this.got.push(JSON.parse(text.slice(0, nl)));
				text = text.slice(nl + 1);
			}
		});
		this.s.on("error", () => {});
		this.s.on("close", () => (this.closed = true));
		this.s.write(`${JSON.stringify({ t: "admin", do: "pair", host, lang: "id" })}\n`);
	}
	say(ok: boolean): void {
		this.s.write(`${JSON.stringify({ ok })}\n`);
	}
	stage(s: string): any {
		return this.got.find((m) => m.stage === s);
	}
}

/** Sambungan yang dibuka sshd dengan kunci sekali pakai. */
class Mentah {
	readonly s: Socket;
	readonly got: FromServer[] = [];
	closed = false;
	constructor(r: Rumah, pairing: string) {
		this.s = r.raw(null);
		this.s.write(`${JSON.stringify({ t: "bridge", pairing })}\n`);
		let text = "";
		this.s.on("data", (b) => {
			text += b;
			for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n")) {
				this.got.push(JSON.parse(text.slice(0, nl)));
				text = text.slice(nl + 1);
			}
		});
		this.s.on("error", () => {});
		this.s.on("close", () => (this.closed = true));
	}
	write(m: unknown): this {
		this.s.write(`${JSON.stringify(m)}\n`);
		return this;
	}
	find(t: string): any {
		return this.got.find((m) => m.t === t);
	}
}

const NONCE = "ab".repeat(32);
const hello = (key: string, name = "Pixel") => ({ t: "pair.hello", id: 1, v: 1, app: "0.1.0", lang: "id", name, commit: commitment(NONCE, key) });

const devices = (r: Rumah): any[] => JSON.parse(readFileSync(join(r.b.data, "server", "perangkat.json"), "utf8")).data.devices.filter((d: any) => !d.gone);
const lines = (s: SshdHp) => readFileSync(s.keys, "utf8").split("\n").filter((l) => l.includes(" griphub:"));

async function server(t: TestContext, o: Parameters<typeof Rumah.start>[1] = {}, sshd = false) {
	const r = await Rumah.start((c) => ({ text: `Jawaban untuk ${conversation(c.body).user}` }), { devices: [], ...o });
	const s = new SshdHp(r.b);
	t.after(async () => {
		s.stop();
		await r.stop();
	});
	mkdirSync(join(r.b.root, ".ssh"), { mode: 0o700, recursive: true });
	writeFileSync(s.keys, OTHER, { mode: 0o600 });
	if (sshd) await s.start();
	/** Kode baru yang siap dipakai. */
	const begin = async () => {
		const term = new Terminal(r);
		await r.until("kode", () => term.got.length > 0);
		return { term, id: term.got[0].data?.pairing as string, data: term.got[0].data };
	};
	/** Sampai kedua sisi sudah punya empat katanya. */
	const words = async (id: string, key: string, name?: string) => {
		const p = new Mentah(r, id);
		p.write(hello(key, name));
		await r.until("angka server", () => p.find("pair.nonce"));
		p.write({ t: "pair.reveal", id: 2, nonce: NONCE, key });
		await r.until("dibalas", () => p.find("ok") || p.closed);
		return p;
	};
	return { r, s, begin, words };
}

suite("tanpa sshd", { concurrency: 4, skip: canRunSshd() ? false : "tidak ada ssh-keygen" }, () => {
	test("tautan bocor: tanpa persetujuan di server, sambungan pairing tidak bisa berbuat apa pun", async (t) => {
		const { r, s, begin, words } = await server(t);
		const key = s.key("maling");
		const { term, id } = await begin();
		assert.equal(lines(s).length, 1);
		const p = await words(id, key, "HP kamu");
		// Baris sementaranya sudah hilang begitu kodenya dipakai: tautan yang sama tidak bisa menyambung lagi.
		await r.until("baris sementara hilang", () => lines(s).length === 0);
		// Katanya hanya disebut ke terminal, tidak pernah ke HP.
		await r.until("tanya", () => term.stage("ask"));
		assert.equal(term.stage("ask").words.length, 4);
		assert.ok(!JSON.stringify(p.got).includes(term.stage("ask").words[0]));
		p.write({ t: "pair.same", id: 3, ok: true });
		await r.until("sama di HP", () => term.stage("same"));
		await wait(300);
		assert.deepEqual(devices(r), []);
		assert.equal(p.find("pair.done"), undefined);
		assert.ok(!p.closed);
		// Mencoba menyetujui sendiri, dengan semua cara yang ada di protokolnya.
		p.write({ t: "pair.approve", id: 4, pairing: id, ok: true });
		await r.until("diputus", () => p.closed && term.stage("over"));
		assert.deepEqual(devices(r), []);
		assert.equal(term.stage("over").why, "lost");
		for (const tries of [
			[{ t: "pair.approve", id: 1, pairing: id, ok: true }], [{ ok: true }], [{ t: "admin", do: "pair", host: HOST }], [{ t: "bridge", device: "d_1" }, { t: "hello", id: 1, v: 1, app: "0.1.0", lang: "id" }], [{ t: "chats.list", id: 1 }],
			[{ t: "hello", id: 1, v: 1, app: "0.1.0", lang: "id" }, { t: "chats.list", id: 2 }], [{ t: "devices", id: 1 }], [hello(key), { t: "pair.start", id: 2, host: HOST }],
		]) {
			const { term, id } = await begin();
			const x = new Mentah(r, id);
			for (const m of tries) x.write(m);
			await r.until(`ditutup: ${JSON.stringify(tries).slice(0, 80)}`, () => x.closed);
			assert.ok(x.got.every((m) => m.t === "error" || m.t === "pair.nonce"), JSON.stringify(x.got));
			term.s.destroy();
		}
		assert.deepEqual(devices(r), []);
		await r.until("bersih", () => lines(s).length === 0);
		assert.equal(readFileSync(s.keys, "utf8"), OTHER);
	});

	test("urutan setuju bebas, tetapi keduanya wajib; tolak di salah satu sisi membatalkan", async (t) => {
		const { r, s, begin, words } = await server(t);
		const key = s.key("hp");
		// Y lebih dulu dari Sama.
		const a = await begin();
		// Y sebelum ada kata tidak berlaku untuk kata yang datang kemudian.
		a.term.say(true);
		const p = await words(a.id, key, "Pixel\x1b[31m 8");
		p.write({ t: "pair.same", id: 3, ok: true });
		await r.until("sama", () => a.term.stage("same"));
		await wait(200);
		assert.deepEqual(devices(r), []);
		a.term.say(true);
		await r.until("selesai", () => p.find("pair.done") && a.term.stage("over"));
		assert.equal(a.term.stage("over").why, "ok");
		const [d] = devices(r);
		assert.deepEqual([d.name, d.key, d.id], ["Pixel[31m 8", key, p.find("pair.done").device]);
		assert.match(lines(s).join("\n"), new RegExp(`^restrict,command="[^"]+ sambung ${d.id}" ecdsa-sha2-nistp256 \\S+ griphub:${d.id}$`));
		// Pairing ulang HP yang sama mengganti yang lama: tidak ada dua baris untuk satu kunci.
		const again = await begin();
		const q = await words(again.id, key);
		again.term.say(true);
		await wait(100);
		q.write({ t: "pair.same", id: 3, ok: true });
		await r.until("selesai lagi", () => q.find("pair.done"));
		assert.equal(devices(r).length, 1);
		assert.notEqual(devices(r)[0].id, d.id);
		assert.equal(lines(s).length, 1);

		const other = s.key("lain");
		for (const [why, act] of [["refused", (x: { term: Terminal }) => x.term.say(false)], ["differs", (_: unknown, p: Mentah) => p.write({ t: "pair.same", id: 3, ok: false })], ["lost", (_: unknown, p: Mentah) => p.s.destroy()]] as const) {
			const c = await begin();
			const p = await words(c.id, other);
			act(c, p);
			await r.until(why, () => c.term.stage("over") && p.closed);
			assert.equal(c.term.stage("over").why, why);
			if (why !== "lost") assert.deepEqual([p.find("error").code, p.find("error").kind], ["pair", why]);
			await r.until("terminal ditutup", () => c.term.closed);
		}
		assert.equal(devices(r).length, 1);
	});

	test("satu kode untuk satu HP, bukti yang tidak cocok ditolak, dan kode basi atau ditinggalkan ikut terhapus", async (t) => {
		const { r, s, begin, words } = await server(t, { rules: { code: 1_500, confirm: 700 } });
		const [key, evil] = [s.key("hp"), s.key("maling")];
		const a = await begin();
		const first = new Mentah(r, a.id).write(hello(key));
		await r.until("yang pertama", () => first.find("pair.nonce"));
		const second = new Mentah(r, a.id).write(hello(evil));
		await r.until("yang kedua ditolak", () => second.find("error"));
		assert.match(second.find("error").text, /sudah dipakai HP lain/);
		second.write({ t: "pair.reveal", id: 2, nonce: NONCE, key: evil });
		await wait(100);
		assert.equal(a.term.stage("ask"), undefined);
		// Kunci yang diganti setelah angka server terlihat tidak cocok dengan ikatannya.
		first.write({ t: "pair.reveal", id: 2, nonce: NONCE, key: evil });
		await r.until("ditolak", () => first.closed && a.term.stage("over"));
		assert.equal(a.term.stage("over").why, "proof");
		// Kunci yang bukan P-256 ditolak walau ikatannya cocok.
		const b = await begin();
		const p = await words(b.id, s.key("ed", "ed25519"));
		await r.until("bukan P-256", () => p.closed && b.term.stage("over"));
		assert.equal(b.term.stage("over").why, "proof");
		// Tidak dijawab: habis waktunya di kedua sisi.
		const c = await begin();
		const q = await words(c.id, key);
		await r.until("habis", () => q.closed && c.term.stage("over"), 5_000);
		assert.equal(c.term.stage("over").why, "expired");
		c.term.say(true);
		// Tidak pernah dipakai.
		const d = await begin();
		assert.equal(lines(s).length, 1);
		await r.until("basi", () => d.term.stage("over")?.why === "expired", 5_000);
		await r.until("barisnya hilang", () => lines(s).length === 0);
		const late = new Mentah(r, d.id).write(hello(key));
		await r.until("kode basi", () => late.find("error"));
		assert.match(late.find("error").text, /sudah tidak berlaku/);
		// Terminal ditutup, lalu layanan mati mendadak: barisnya tetap tidak tertinggal.
		const e = await begin();
		e.term.s.destroy();
		await r.until("dibatalkan", () => lines(s).length === 0);
		await begin();
		assert.equal(lines(s).length, 1);
		await r.down("SIGKILL");
		await r.up();
		assert.equal(lines(s).length, 0);
		assert.deepEqual(devices(r), []);
		assert.equal(readFileSync(s.keys, "utf8"), OTHER);
	});

	test("dari app yang sudah tersambung: hanya app pemulainya yang bisa menyetujui, juga setelah putus sebentar", async (t) => {
		const { r, s, words } = await server(t, { devices: ["d_1", "d_2"] });
		const [a, b] = [await r.phone("d_1"), await r.phone("d_2")];
		const asks: any[] = [];
		const told: string[] = [];
		const watch = (k: Klien) => (k.onMessage = (m) => {
			if (m.t.startsWith("pair.")) asks.push([k === b ? "b" : "a", m]);
			else if (m.t === "notice" && k === b) told.push(m.text);
		});
		watch(a);
		watch(b);
		const { pairing, seed, until, nama } = await a.request({ t: "pair.start", host: HOST });
		assert.ok(Buffer.from(seed, "base64url").length === 32 && until > Date.now() && nama);
		assert.ok(!r.log().includes(seed));
		const p = await words(pairing, s.key("baru"), "Tablet");
		await r.until("ditanya", () => asks.length === 1);
		assert.deepEqual([asks[0][0], asks[0][1].t, asks[0][1].name, asks[0][1].words.length], ["a", "pair.ask", "Tablet", 4]);
		await assert.rejects(b.request({ t: "pair.approve", pairing, ok: true }), { code: "pair" });
		p.write({ t: "pair.same", id: 3, ok: true });
		a.close();
		await wait(100);
		assert.equal(devices(r).length, 2);
		const back = new Klien();
		r.clients.push(back);
		watch(back);
		await back.attach(r.raw("d_1"));
		await r.until("ditanya lagi", () => asks.length === 2);
		assert.deepEqual(asks[1][1].words, asks[0][1].words);
		await back.request({ t: "pair.approve", pairing, ok: true });
		await r.until("selesai", () => p.find("pair.done") && asks.length === 3);
		assert.deepEqual([asks[2][1].t, asks[2][1].ok, asks[2][1].name], ["pair.over", true, "Tablet"]);
		await r.until("HP lain diberi tahu", () => told.length === 1);
		assert.match(told[0]!, /^Tablet baru saja disambungkan/);
		assert.equal((await b.request({ t: "devices" })).devices.length, 3);
		// Pemulainya dicabut di tengah jalan: kodenya ikut mati.
		const more = await back.request({ t: "pair.start", host: HOST });
		assert.equal(lines(s).filter((l) => l.includes("p_")).length, 1);
		await b.request({ t: "device.remove", device: "d_1" });
		await r.until("kode mati", () => !lines(s).some((l) => l.includes("p_")));
		const late = new Mentah(r, more.pairing).write(hello(s.key("maling")));
		await r.until("ditolak", () => late.find("error"));
	});

	test("paling banyak 10 perangkat", async (t) => {
		const { r, begin } = await server(t, { devices: Array.from({ length: 10 }, (_, i) => `d_x${i}`) });
		const { term } = await begin();
		assert.equal(term.got[0].ok, false);
		assert.match(term.got[0].text, /Sudah ada 10 HP/);
		await r.until("ditutup", () => term.closed);
	});
});

suite("griphub hp di terminal, HP lewat sshd asli", { concurrency: 2, skip: canRunSshd() && canRunPty() ? false : "tidak ada sshd atau python3" }, () => {
	const open = (r: Rumah, s: SshdHp, args: string[] = [], more: NodeJS.ProcessEnv = {}) => new Pty([process.execPath, ...PRELOAD, BIN, "hp", ...args], { cwd: r.b.project, env: { ...env(r.b), MOCK_KEEP: "1", LANG: "id_ID.UTF-8", SSH_CONNECTION: `127.0.0.1 5 127.0.0.1 ${s.port}`, ...more } });

	test("dari tautan sampai chat pertama, lalu kunci sekali pakainya tidak bisa apa-apa lagi", async (t) => {
		const { r, s } = await server(t, {}, true);
		const term = open(r, s, ["--alamat", `127.0.0.1:${s.port}`]);
		// Y yang telanjur diketik sebelum katanya muncul tidak pernah menjadi jawaban.
		term.type("y");
		const link = readLink((await term.see(/griphub-code:\/\/sambung\?\S+(?=\s)/))[0])!;
		assert.deepEqual([link.address, link.port], ["127.0.0.1", s.port]);
		assert.match(term.text, /█/);
		await term.see(/hanya bisa dibuka dari jaringan yang sama/);
		term.type("y");
		const once = oneTimeKey(link.seed);
		assert.ok(lines(s)[0]!.includes(once.pub));
		assert.match(lines(s)[0]!, /^restrict,command="[^"]+ sambung --pasangan p_\w+",expiry-time="\d{14}" /);
		const file = join(s.dir, "sekali");
		writeFileSync(file, once.file, { mode: 0o600 });
		// Sidik di tautan memang sidik server yang menjawab.
		const hostPub = readFileSync(join(s.dir, "host.pub"), "utf8").split(" ").slice(0, 2);
		const known = join(s.dir, "known-hp");
		writeFileSync(known, `[127.0.0.1]:${s.port} ${hostPub.join(" ")}\n`);
		const target = { ...link, known, key: file };
		const proof = join(r.b.root, "bobol");
		assert.ok(!existsSync(proof));
		await s.run("sekali", [], [`touch ${proof}`], "", 300);
		assert.ok(!existsSync(proof));

		const key = s.key("hp-asli");
		let shown: string[] = [];
		const done = pairPhone(dialSsh(target).stream, {
			host: `${link.hostType} ${link.hostPrint}`, once: once.pub, key, name: "Xiaomi 13T",
			compare: async (w) => {
				shown = w;
				return true;
			},
		});
		const screen = await term.see(/1\. (\w+) {3}2\. (\w+) {3}3\. (\w+) {3}4\. (\w+)/);
		assert.match(term.text, /Cocokkan empat kata ini dengan yang tampil di Xiaomi 13T/);
		await r.until("kata di HP", () => shown.length === 4);
		assert.deepEqual(screen.slice(1, 5), shown);
		await term.see(/HP sudah menekan Sama/);
		await wait(900);
		assert.deepEqual(devices(r), []);
		term.type("y");
		const made = await done;
		assert.equal(await term.exit(), 0);
		assert.match(term.text, /Xiaomi 13T tersambung/);
		assert.equal(made.name, "Xiaomi 13T");
		// Menyambung lagi dengan kunci tetapnya, dan langsung bekerja.
		const k = new Klien();
		r.clients.push(k);
		await k.attach(dialSsh({ ...target, key: join(s.dir, "hp-asli") }).stream);
		assert.equal(k.welcome!.device, made.device);
		const c = await r.chat(k, { ref: "p1", text: "halo dari HP baru" });
		await r.quiet(k, c);
		// Kunci sekali pakainya ditolak sshd.
		let said = "";
		const { child } = dialSsh(target, (x) => (said += x));
		await r.until("ditolak", () => child.exitCode !== null);
		assert.match(said, /Permission denied/);
		assert.ok(readFileSync(s.keys, "utf8").startsWith(OTHER));
		assert.ok(!r.log().includes(link.seed.toString("base64url")));
	});

	test("T di terminal menolak, Ctrl+C membatalkan, dan tanpa terminal perintahnya tidak mau jalan", async (t) => {
		const { r, s } = await server(t, {}, true);
		const piped = await r.b.run(["hp"], { ...env(r.b), MOCK_KEEP: "1" }, BIN, "y\ny\ny\n");
		assert.equal(piped.code, 2);
		assert.match(piped.stderr, /harus dijalankan langsung di terminal/);

		const known = join(s.dir, "known-hp");
		writeFileSync(known, `[127.0.0.1]:${s.port} ${readFileSync(join(s.dir, "host.pub"), "utf8")}`);
		const term = open(r, s, ["--alamat", `127.0.0.1:${s.port}`]);
		const link = readLink((await term.see(/griphub-code:\/\/sambung\?\S+(?=\s)/))[0])!;
		const once = oneTimeKey(link.seed);
		const file = join(s.dir, "sekali");
		writeFileSync(file, once.file, { mode: 0o600 });
		const phone = pairPhone(dialSsh({ ...link, known, key: file }).stream, { host: `${link.hostType} ${link.hostPrint}`, once: once.pub, key: s.key("hp"), name: "HP asing", compare: async () => true });
		phone.catch(() => {});
		await term.see(/Sama\? \[Y\/T\]/);
		await wait(900);
		term.type("t");
		await assert.rejects(phone, { code: "pair" });
		assert.equal(await term.exit(), 1);
		assert.match(term.text, /Ditolak\. HP itu tidak disambungkan/);

		// IP publiknya ditanyakan bila alamat sesinya internal; bila tidak ketahuan, diketik.
		const again = open(r, s, [], { GRIPHUB_TEST_IP: "http://127.0.0.1:1" });
		await again.see(/Alamat publik server ini tidak ketahuan/);
		again.type("salah alamat\r");
		await again.see(/salah alamat bukan alamat yang benar/);
		again.type("vps.contoh.id\r");
		const second = readLink((await again.see(/griphub-code:\/\/sambung\?\S+(?=\s)/))[0])!;
		assert.deepEqual([second.address, second.port], ["vps.contoh.id", s.port]);
		assert.doesNotMatch(again.text, /hanya bisa dibuka dari jaringan yang sama/);
		assert.equal(lines(s).length, 1);
		await again.see(/Menunggu HP/);
		again.type("\x03");
		assert.equal(await again.exit(), 130);
		await r.until("barisnya hilang", () => lines(s).length === 0);
		assert.deepEqual(devices(r), []);
	});
});
