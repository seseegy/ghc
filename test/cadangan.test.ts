/** `griphub backup` dan `griphub restore`: isinya sama persis, tidak ada yang ditimpa diam-diam, dan kunci tidak pernah bocor. */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Writable } from "node:stream";
import { suite, type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type FileRow, readArchive, tarEntry, writeArchive } from "../packages/cli/src/backup/archive.ts";
import { collect, Masker, partOf, secretHits } from "../packages/cli/src/backup/collect.ts";
import { backupCommand, isBackupCommand } from "../packages/cli/src/backup/command.ts";
import { seal, unseal } from "../packages/cli/src/backup/seal.ts";
import { KEEP, snapshot, snapshots } from "../packages/cli/src/backup/snapshot.ts";
import { parseTarget } from "../packages/cli/src/backup/to.ts";
import { findSecrets, memoryFiles } from "../packages/core/src/index.ts";
import { parseSession, sessionFolder } from "../packages/link/src/session.ts";
import { KEPT, openKeychain } from "./fixtures/keychain.ts";

const repo = fileURLToPath(new URL("..", import.meta.url));
const PASS = "kuda baterai staples benar";
// Disusun dari potongan, supaya pemindai rahasia repo ini tidak mengira berkas tesnya memuat kunci sungguhan.
const OWN = ["grip", "9f8e7d6c5b4a39281706"].join("_");
const TOKEN = ["ghp", "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5"].join("_");
const MCP = ["tok", "Zx81Qw92Er73Ty64Ui55"].join("");

/** Sebuah rumah dengan folder data, dan perintah yang dijalankan di dalam proses ini dengan jawaban yang sudah disiapkan. */
class Mesin {
	readonly home = realpathSync(mkdtempSync(join(tmpdir(), "ghc-cadangan-")));
	readonly root = join(this.home, ".griphub-code");
	private n = 0;

	put(rel: string, data: string | object): string {
		const file = join(this.root, rel);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, typeof data === "string" ? data : `${JSON.stringify(data, null, 2)}\n`);
		return file;
	}

	store(name: string, data: unknown): string {
		return this.put(name, { version: 1, data });
	}

	folder(name: string): string {
		const dir = join(this.home, name);
		mkdirSync(dir, { recursive: true });
		return dir;
	}

	/** Berkas chat seperti yang ditulis pi. [said]: teks bergantian pengguna dan agent. */
	chat(cwd: string, said: string[], o: { id?: string; at?: number } = {}): { file: string; id: string } {
		const id = o.id ?? `0199f7a0-0000-7000-8000-${String(++this.n).padStart(12, "0")}`;
		const lines: object[] = [{ type: "session", version: 3, id, timestamp: "2026-12-20T03:04:05.000Z", cwd }];
		said.forEach((text, i) => lines.push({ type: "message", id: `${id.slice(-4)}${String(i).padStart(4, "0")}`, parentId: i ? `${id.slice(-4)}${String(i - 1).padStart(4, "0")}` : null, timestamp: "2026-12-20T03:04:06.000Z", message: { role: i % 2 ? "assistant" : "user", content: [{ type: "text", text }] } }));
		const file = this.put(`agent/sessions/${sessionFolder(cwd)}/2026-12-20T03-04-05-000Z_${id}.jsonl`, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
		const at = o.at ?? 1_766_000_000 + this.n;
		utimesSync(file, at, at);
		return { file, id };
	}

	async run(args: string[], answers: string[] | null = null): Promise<{ code: number; out: string; err: string }> {
		let [out, err] = ["", ""];
		const said = console.error;
		console.error = (...a: unknown[]) => void (err += `${a.join(" ")}\n`);
		try {
			const code = await backupCommand(args, {
				lang: "id", version: "9.9.9", root: this.root, home: this.home,
				...(answers && { input: Readable.from(answers.map((a) => `${a}\n`)) }),
				output: new Writable({ write: (b, _e, done) => (out += b, done()) }),
			});
			return { code, out, err };
		} finally {
			console.error = said;
		}
	}

	/** Isi folder data, tanpa folder cadangannya sendiri. */
	files(): Record<string, string> {
		const out: Record<string, string> = {};
		const walk = (dir: string, rel: string) => {
			for (const e of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
				const at = rel ? `${rel}/${e.name}` : e.name;
				if (at === "backup") continue;
				if (e.isDirectory()) walk(join(dir, e.name), at);
				else out[at] = readFileSync(join(dir, e.name), "latin1");
			}
		};
		walk(this.root, "");
		return out;
	}

	/** Cadangan yang dibuat di folder home. */
	backups(): string[] {
		return readdirSync(this.home).filter((f) => f.startsWith("griphub-backup-")).sort().map((f) => join(this.home, f));
	}
}

const mesin = (t: TestContext): Mesin => {
	const m = new Mesin();
	t.after(() => rmSync(m.home, { recursive: true, force: true }));
	return m;
};

/** Data yang mewakili semua jenis: chat di dua proyek, ingatan umum dan proyek, dan semua berkas setelan. */
function filled(t: TestContext): { m: Mesin; toko: string } {
	const m = mesin(t);
	const toko = m.folder("toko");
	m.chat(toko, ["betulkan keranjang", "Sudah saya betulkan."]);
	m.chat(m.folder("blog"), ["tulis artikel é日本", "Ini drafnya."]);
	m.put("server/chat/0199f7a0-0000-7000-8000-000000000001/kotak-masuk.jsonl", `${JSON.stringify({ ref: "p1", at: 1, stage: "read" })}\n`);
	m.put("server/chat/0199f7a0-0000-7000-8000-000000000001/hidup.json", "1\n");
	m.put("memory/umum.md", "# Tentang saya\n\n- Suka jawaban singkat\n- Pakai pnpm\n");
	m.put(memoryFiles(m.root, toko).project.slice(m.root.length + 1), "# toko\n\n- Harga disimpan dalam sen\n");
	m.store("settings.json", { theme: "dark", sessionLimit: 80 });
	m.store("permissions.json", { [toko]: [{ effect: "allow", argv: ["npm", "test"], redirects: [], env: [], at: "", createdAt: 5 }] });
	m.store("trust.json", { [toko]: { hash: "abc", trusted: true, at: 1 } });
	m.put("mcp.json", { mcpServers: { catatan: { command: "npx", args: ["-y", "catatan-mcp"], env: { CATATAN_TOKEN: MCP, MODE: "cepat" } }, jauh: { url: "https://mcp.contoh.id/sse", headers: { Authorization: `Bearer ${MCP}`, "X-Tim": "satu" } } } });
	m.store("mcp-allowed.json", { [toko]: ["catatan/cari:123"] });
	m.store("chats.json", { pinned: ["a.jsonl"], names: { "a.jsonl": "Keranjang" } });
	m.put("credentials.json", { version: 1, key: OWN });
	m.put("credentials-custom-0123456789ab.json", { version: 1, key: `${OWN}lain` });
	m.put("agent/auth.json", {});
	m.put("logs/griphub.log", "log\n");
	m.put("cache/account.json", "{}");
	m.put("link/id_ed25519", "kunci ssh\n");
	m.put("server/perangkat.json", "{}");
	return { m, toko };
}

const NEVER = /^(?:credentials|agent\/auth|logs|cache|link|server\/perangkat|server\/chat\/[^/]+\/hidup)/;

/** Semua isi cadangan sebagai satu teks, sudah dibuka. */
async function inside(file: string, passphrase?: string): Promise<{ text: string; paths: string[] }> {
	const parts: string[] = [];
	const m = await readArchive(file, passphrase, (_row, data) => void parts.push(data.toString("latin1")));
	return { text: JSON.stringify(m) + parts.join("\n"), paths: m.files.map((f) => f.path) };
}

suite("backup dan restore", () => {
	test("dipulihkan ke folder data kosong: chat, ingatan, dan setelan sama persis; kunci, log, dan data HP tidak ikut", async (t) => {
		const { m } = filled(t);
		// Tanpa token di konfigurasi MCP, supaya seluruh isinya bisa dibandingkan byte demi byte.
		m.put("mcp.json", { mcpServers: { catatan: { command: "npx", args: ["-y", "catatan-mcp"], env: { MODE: "cepat", CATATAN_TOKEN: "${CATATAN_TOKEN}" } } } });
		const made = await m.run(["backup"]);
		assert.equal(made.code, 0, made.err);
		assert.match(made.out, /Cadangan dibuat: ~\/griphub-backup-\d{4}-\d\d-\d\d\.tgz/);
		assert.match(made.out, /2 chat, 3 fakta di ingatan, dan setelan\.[\s\S]*Kunci API dan token MCP tidak ikut/);
		const [file] = m.backups();
		assert.equal(statSync(file!).mode & 0o777, 0o600);
		// Bisa dibuka tanpa griphub, dan manifest-nya isi pertama.
		const names = execFileSync("tar", ["-tzf", file!], { encoding: "utf8" }).trim().split("\n");
		assert.equal(names[0], "manifest.json");
		assert.ok(names.every((n) => !NEVER.test(n)), names.join("\n"));

		const before = m.files();
		const times = Object.keys(before).filter((f) => f.endsWith(".jsonl")).map((f) => [f, Math.floor(statSync(join(m.root, f)).mtimeMs / 1000)] as const);
		rmSync(m.root, { recursive: true });
		const back = await m.run(["restore", file!, "--ya"]);
		assert.equal(back.code, 0, back.err);
		assert.match(back.out, /2 chat ditambahkan/);
		assert.match(back.out, /Belum ada kunci API di mesin ini/);
		assert.deepEqual(m.files(), Object.fromEntries(Object.entries(before).filter(([f]) => !NEVER.test(f))));
		for (const [f, at] of times) assert.equal(Math.floor(statSync(join(m.root, f)).mtimeMs / 1000), at, "urutan chat tetap");
		// Yang kedua kalinya tidak menulis apa pun.
		const again = await m.run(["restore", file!, "--ya"]);
		assert.match(again.out, /Semuanya sudah ada di sini/);
	});

	test("percakapan subagent ikut bersama chatnya, tersaring, dan yang di sini lebih lengkap tidak dimundurkan", async (t) => {
		const { m } = filled(t);
		const baris = (n: number, text: string) => `${JSON.stringify({ type: "message", id: `s${n}`, parentId: n ? `s${n - 1}` : null, timestamp: "2026-12-20T03:04:06.000Z", message: { role: "assistant", content: [{ type: "text", text }] } })}\n`;
		const rel = "agent/subagents/0199f7a0-0000-7000-8000-000000000001/1.jsonl";
		const kepala = `${JSON.stringify({ type: "session", version: 3, id: "sub1", timestamp: "2026-12-20T03:04:05.000Z", cwd: join(m.home, "toko") })}\n`;
		m.put(rel, kepala + baris(0, "Dipanggil di dua tempat."));
		m.put("agent/subagents/0199f7a0-0000-7000-8000-000000000001/catatan.txt", "bukan percakapan\n");
		await m.run(["backup"]);
		const [file] = m.backups();
		const isi = await inside(file!);
		assert.deepEqual(isi.paths.filter((p) => p.includes("subagents")), [rel]);
		assert.match(isi.text, /"format":2/);

		// Tanpa subagent, cadangannya tetap bisa dibaca griphub lama.
		const lama = mesin(t);
		lama.chat(lama.folder("x"), ["halo", "Halo."]);
		await lama.run(["backup"]);
		assert.match((await inside(lama.backups()[0]!)).text, /"format":1/);

		const at = join(m.root, rel);
		const utuh = readFileSync(at, "utf8");
		rmSync(at);
		assert.equal((await m.run(["restore", file!, "--ya"])).code, 0);
		assert.equal(readFileSync(at, "utf8"), utuh);
		m.put(rel, utuh + baris(1, "Tugas susulan sudah selesai."));
		assert.match((await m.run(["restore", file!, "--ya"])).out, /Semuanya sudah ada di sini/);
		assert.match(readFileSync(at, "utf8"), /Tugas susulan sudah selesai/);
		m.put(rel, kepala);
		await m.run(["restore", file!, "--ya"]);
		assert.equal(readFileSync(at, "utf8"), utuh, "yang baru sebagian dilengkapi");

		// Rahasia yang dibaca subagent ditutup seperti di chat.
		m.put(rel, kepala + baris(0, `kuncinya ${OWN} dan ${TOKEN}`));
		rmSync(file!);
		assert.equal((await m.run(["backup"])).code, 2, "ditanyakan dulu");
		const lagi = await m.run(["backup", "--mask"]);
		assert.equal(lagi.code, 0, lagi.err);
		const kedua = await inside(m.backups()[0]!);
		assert.ok(!kedua.text.includes(OWN) && !kedua.text.includes(TOKEN));
	});

	test("subagent buatan sendiri ikut, tersaring, dan yang bernama sama di sini tidak ditimpa", async (t) => {
		const { m } = filled(t);
		m.put("agents/penerjemah.md", "---\ndescription: Menerjemahkan\n---\nPeran.\n");
		m.put("agents/Bukan Id.md", "x\n");
		m.put("agents/catatan.txt", "x\n");
		await m.run(["backup"]);
		const [file] = m.backups();
		const isi = await inside(file!);
		assert.deepEqual(isi.paths.filter((p) => p.startsWith("agents/")), ["agents/penerjemah.md"]);
		assert.match(isi.text, /"format":3/);
		m.put("agents/penerjemah.md", "di sini\n");
		assert.match((await m.run(["restore", file!, "--ya"])).out, /Semuanya sudah ada di sini/);
		assert.equal(readFileSync(join(m.root, "agents/penerjemah.md"), "utf8"), "di sini\n");
		rmSync(join(m.root, "agents/penerjemah.md"));
		assert.match((await m.run(["restore", file!, "--ya"])).out, /1 subagent buatan sendiri ditambahkan/);
		assert.match(readFileSync(join(m.root, "agents/penerjemah.md"), "utf8"), /Peran\./);
		m.put("agents/penerjemah.md", `---\ndescription: x\n---\npakai ${TOKEN}\n`);
		rmSync(file!);
		assert.equal((await m.run(["backup", "--mask"])).code, 0);
		assert.ok(!(await inside(m.backups()[0]!)).text.includes(TOKEN));
	});

	test("data yang sudah berisi: tidak ada yang ditimpa tanpa ditanya, dan yang diganti selalu disimpan dulu", async (t) => {
		const { m, toko } = filled(t);
		const long = m.chat(toko, ["satu", "dua", "tiga", "empat"]);
		await m.run(["backup"]);
		const [file] = m.backups();
		// Mesin ini lalu berbeda: chat yang tertinggal, chat yang lebih maju, setelan dan server MCP yang lain.
		const lines = readFileSync(long.file, "utf8").split("\n");
		writeFileSync(long.file, `${lines.slice(0, 3).join("\n")}\n`);
		const ahead = Object.keys(m.files()).find((f) => f.includes("000000000001.jsonl"))!;
		writeFileSync(join(m.root, ahead), readFileSync(join(m.root, ahead), "utf8") + `${JSON.stringify({ type: "message", id: "baru0001", parentId: "00010001", message: { role: "user", content: "lanjut" } })}\n`);
		m.store("settings.json", { theme: "light", animation: false });
		m.put("memory/umum.md", "# Tentang saya\n\n- Pakai pnpm.\n- Bekerja malam\n");
		m.put("mcp.json", { mcpServers: { catatan: { command: "lain" } } });
		m.store("permissions.json", { [toko]: [{ effect: "allow", argv: ["npm", "run", "lint"], redirects: [], env: [], at: "" }] });
		const before = m.files();

		const dry = await m.run(["restore", file!, "--dry-run"]);
		assert.equal(dry.code, 0);
		assert.deepEqual(m.files(), before, "--dry-run tidak menulis apa pun");
		assert.deepEqual(readdirSync(join(m.root, "backup")), ["terakhir.json"], "hanya catatan kapan backup terakhir dibuat");
		assert.match(dry.out, /setelan theme: di sini light, di cadangan dark/);
		assert.match(dry.out, /server MCP catatan: di sini .*lain/);
		assert.match(dry.out, /chat "satu": cadangan punya 2 pesan lebih banyak/);
		assert.match(dry.out, /Hanya pemeriksaan/);

		// Tanpa terminal dan tanpa --ya, tidak ada yang ditulis; begitu juga bila dijawab tidak.
		assert.equal((await m.run(["restore", file!])).code, 2);
		assert.equal((await m.run(["restore", file!], ["d", "t"])).code, 1);
		assert.deepEqual(m.files(), before);

		// --ya mempertahankan semua yang berbeda, dan hanya menambah.
		const kept = await m.run(["restore", file!, "--ya"]);
		assert.equal(kept.code, 0, kept.err);
		const now = m.files();
		assert.equal(now[ahead], before[ahead]);
		assert.equal(readFileSync(long.file, "utf8"), before[long.file.slice(m.root.length + 1)]);
		assert.deepEqual(JSON.parse(now["settings.json"]!).data, { theme: "light", animation: false, sessionLimit: 80 });
		assert.equal(now["memory/umum.md"], "# Tentang saya\n\n- Pakai pnpm.\n- Bekerja malam\n- Suka jawaban singkat\n");
		assert.deepEqual(JSON.parse(now["mcp.json"]!).mcpServers.catatan, { command: "lain" });
		assert.ok(JSON.parse(now["mcp.json"]!).mcpServers.jauh, "server lain ditambahkan");
		assert.deepEqual(JSON.parse(now["permissions.json"]!).data[toko].map((r: any) => r.argv.join(" ")), ["npm run lint", "npm test"]);
		assert.match(kept.out, /3 hal yang berbeda dibiarkan/);

		// Dipilih satu per satu: hanya yang dijawab "c" yang memakai cadangan.
		const picked = await m.run(["restore", file!], ["s", "c", "c", "d", "y"]);
		assert.equal(picked.code, 0, picked.err);
		assert.equal(readFileSync(long.file, "utf8"), lines.join("\n"));
		assert.equal(JSON.parse(m.files()["settings.json"]!).data.theme, "dark");
		assert.deepEqual(JSON.parse(m.files()["mcp.json"]!).mcpServers.catatan, { command: "lain" });
		const aside = join(m.root, "backup", "diganti");
		const saved = join(aside, readdirSync(aside).at(-1)!);
		assert.equal(readFileSync(join(saved, long.file.slice(m.root.length + 1)), "latin1"), before[long.file.slice(m.root.length + 1)]);
		assert.equal(JSON.parse(readFileSync(join(saved, "settings.json"), "utf8")).data.theme, "light");
	});

	test("tanpa --with-keys tidak ada kunci di dalam berkas, juga yang tertulis di chat, ingatan, dan konfigurasi MCP", async (t) => {
		const { m, toko } = filled(t);
		m.chat(toko, [`pakai ${TOKEN} ya`, `Kunci saya ${OWN}, dan password: Rahasia12345`]);
		m.put("memory/umum.md", `- token = "${TOKEN}"\n`);
		// Tanpa jawaban atau pilihan, cadangannya tidak dibuat.
		const none = await m.run(["backup"]);
		assert.equal(none.code, 2);
		assert.match(none.out, /rahasia di dalam chat atau ingatan \(.*token GitHub/);
		assert.match(none.err, /--mask .* --encrypt/);
		assert.equal((await m.run(["backup"], ["b"])).code, 1);
		assert.deepEqual(m.backups(), []);

		const masked = await m.run(["backup"], ["s"]);
		assert.equal(masked.code, 0, masked.err);
		const plain = await inside(m.backups()[0]!);
		assert.deepEqual(findSecrets(plain.text), []);
		for (const s of [OWN, TOKEN, MCP, "Rahasia12345"]) assert.ok(!plain.text.includes(s), s.slice(0, 4));
		assert.ok(plain.paths.every((p) => !NEVER.test(p)));
		assert.match(plain.text, /\[token GitHub\]/);
		// Konfigurasi MCP tetap bisa dipakai: tokennya menjadi variabel yang diminta.
		assert.match(plain.text, /"CATATAN_TOKEN": "\$\{CATATAN_TOKEN\}"/);
		assert.match(plain.text, /"MODE": "cepat"/);
		assert.match(plain.text, /"X-Tim": "satu"/);

		// Terenkripsi tanpa kunci: rahasia di chat ikut, tetapi kunci sendiri dan token MCP tetap tidak.
		const locked = await m.run(["backup", "--encrypt"], [PASS, PASS]);
		assert.equal(locked.code, 0, locked.err);
		const enc = m.backups().find((f) => f.endsWith(".tgz.enc"))!;
		const raw = readFileSync(enc);
		assert.ok(!raw.includes("betulkan keranjang") && !raw.includes("manifest"));
		const opened = await inside(enc, PASS);
		assert.ok(opened.text.includes(TOKEN));
		assert.ok(!opened.text.includes(OWN) && !opened.text.includes(MCP));
	});

	test("--with-keys selalu terenkripsi, dan kuncinya kembali di mesin baru", async (t) => {
		const { m } = filled(t);
		assert.equal((await m.run(["backup", "--with-keys"])).code, 2, "tanpa passphrase tidak ada berkas");
		assert.deepEqual(m.backups(), []);
		assert.match((await m.run(["backup", "--with-keys"], ["pendek", PASS, "beda sekali", PASS, PASS])).out, /terlalu pendek[\s\S]*Keduanya tidak sama[\s\S]*Kunci API dan token MCP ikut, terenkripsi/);
		const [file] = m.backups();
		assert.ok(file!.endsWith(".tgz.enc"));
		assert.ok(!readFileSync(file!).includes(OWN));
		const before = m.files();
		rmSync(m.root, { recursive: true });
		const back = await m.run(["restore", file!], ["salah salah salah", PASS, "y"]);
		assert.equal(back.code, 0, back.err);
		for (const f of ["credentials.json", "credentials-custom-0123456789ab.json"]) {
			assert.equal(JSON.parse(m.files()[f]!).key, JSON.parse(before[f]!).key);
			assert.equal(statSync(join(m.root, f)).mode & 0o777, 0o600);
		}
		assert.deepEqual(JSON.parse(m.files()["mcp.json"]!), JSON.parse(before["mcp.json"]!));
		assert.doesNotMatch(back.out, /Belum ada kunci API/);
		// Kunci yang sudah ada di sini tidak diganti tanpa ditanya.
		m.put("credentials.json", { version: 1, key: "grip_yanglain123456789" });
		const other = await m.run(["restore", file!, "--dry-run"], [PASS]);
		assert.match(other.out, /credentials\.json: kuncinya berbeda/);
		assert.ok(!other.out.includes(OWN));
	});

	test("kunci di keychain sistem ikut dengan --with-keys, dan kembali ke keychain", async (t) => {
		const m = mesin(t);
		m.chat(m.folder("x"), ["satu", "dua"]);
		m.put("credentials.json", { version: 1, store: "keychain" });
		t.after(openKeychain());
		writeFileSync(KEPT, `${OWN}\n`);
		assert.equal((await m.run(["backup", "--with-keys"], [PASS, PASS])).code, 0);
		rmSync(KEPT);
		rmSync(m.root, { recursive: true });
		const [file] = m.backups();
		assert.equal((await m.run(["restore", file!], [PASS, "y"])).code, 0);
		assert.equal(readFileSync(KEPT, "utf8").trim(), OWN);
		assert.deepEqual(JSON.parse(m.files()["credentials.json"]!), { version: 1, store: "keychain" });
	});

	test("passphrase salah, berkas terpotong, isi yang diubah, dan format baru ditolak tanpa menulis apa pun", async (t) => {
		const { m } = filled(t);
		await m.run(["backup", "--mask"]);
		await m.run(["backup", "--encrypt"], [PASS, PASS]);
		const [plain, locked] = m.backups() as [string, string];
		rmSync(m.root, { recursive: true });
		const refuse = async (name: string, data: Buffer, why: RegExp, answers: string[] | null = null) => {
			const file = join(m.home, name);
			writeFileSync(file, data);
			const r = await m.run(["restore", file, "--ya"], answers);
			assert.equal(r.code, 1, `${name}: ${r.out}`);
			assert.match(r.err, why, name);
			assert.ok(!existsSync(m.root), `${name}: tidak ada yang ditulis`);
		};
		const wrong = await m.run(["restore", locked], ["salah salah salah", "masih salah juga", "tetap salah terus"]);
		assert.deepEqual([wrong.code, existsSync(m.root)], [1, false]);
		assert.match(wrong.err, /Passphrase salah\. Tidak ada yang ditulis/);

		const [a, b] = [readFileSync(plain), readFileSync(locked)];
		for (const cut of [10, 200, Math.floor(a.length / 2), a.length - 9, a.length - 1]) await refuse("a.tgz", a.subarray(0, cut), /rusak, terpotong/);
		for (const cut of [20, 40, 60, Math.floor(b.length / 2), b.length - 1]) await refuse("b.tgz.enc", b.subarray(0, cut), /rusak, terpotong/, [PASS]);
		await refuse("b.tgz.enc", Buffer.concat([b, Buffer.from("x")]), /rusak, terpotong/, [PASS]);
		await refuse("c.tgz", Buffer.from("bukan cadangan"), /rusak, terpotong/);

		// Satu huruf chat diubah di dalam tar, lalu dibungkus lagi dengan gzip yang sah: hanya sha256 yang mengetahuinya.
		const work = join(m.home, "bongkar");
		mkdirSync(work);
		execFileSync("tar", ["-xzf", plain, "-C", work]);
		const list = execFileSync("tar", ["-tzf", plain], { encoding: "utf8" }).trim().split("\n");
		const chat = list.find((f) => f.endsWith(".jsonl") && f.includes("toko"))!;
		const pack = (name: string) => {
			execFileSync("tar", ["--format=ustar", "-czf", join(m.home, name), "-C", work, ...list]);
			return readFileSync(join(m.home, name));
		};
		const good = readFileSync(join(work, chat), "utf8");
		// Dibungkus ulang tanpa perubahan tetap diterima, jadi yang ditolak di bawah memang karena isinya.
		pack("utuh.tgz");
		const whole = await m.run(["restore", join(m.home, "utuh.tgz"), "--dry-run"]);
		assert.equal(whole.code, 0, whole.err);
		assert.match(whole.out, /2 chat ditambahkan/);
		writeFileSync(join(work, chat), good.replace("keranjang", "keranjanG"));
		await refuse("d.tgz", pack("d.tgz"), /rusak, terpotong/);
		writeFileSync(join(work, chat), good);
		// Isi tambahan yang tidak ada di manifest, dan isi yang hilang.
		writeFileSync(join(work, "settings2.json"), "{}");
		execFileSync("tar", ["--format=ustar", "-czf", join(m.home, "e.tgz"), "-C", work, ...list, "settings2.json"]);
		await refuse("e.tgz", readFileSync(join(m.home, "e.tgz")), /rusak, terpotong/);
		execFileSync("tar", ["--format=ustar", "-czf", join(m.home, "f.tgz"), "-C", work, ...list.slice(0, -1)]);
		await refuse("f.tgz", readFileSync(join(m.home, "f.tgz")), /rusak, terpotong/);

		const manifest = JSON.parse(readFileSync(join(work, "manifest.json"), "utf8"));
		writeFileSync(join(work, "manifest.json"), JSON.stringify({ kind: "griphub-backup", format: 4, griphub: "12.0.0", baru: true }));
		await refuse("g.tgz", pack("g.tgz"), /griphub yang lebih baru \(12\.0\.0\)/);
		writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest));
	});

	test("nama di luar yang dikenal ditolak: cadangan tidak bisa menulis ke luar folder data atau menitipkan hook git", async (t) => {
		const m = mesin(t);
		for (const bad of ["../keluar", "agent/sessions/../../x.jsonl", "/etc/x", "agent/sessions/a/b.sh", "link/id_ed25519", "server/atur.json", "checkpoints/0123456789abcdef/config", "checkpoints/0123456789abcdef/hooks/post-commit", "memory/a\\b.md", "skills/x/SKILL.md"]) {
			assert.equal(partOf(bad), null, bad);
			const file = join(m.home, "jahat.tgz");
			rmSync(file, { force: true });
			const data = Buffer.from("x");
			const row: FileRow = { path: bad, size: 1, sha256: createHash("sha256").update(data).digest("hex"), mtime: 1 };
			await writeArchive(file, { kind: "griphub-backup", format: 1, griphub: "1", at: new Date().toISOString(), home: "/", keys: false, checkpoints: false, masked: 0, projects: [], files: [row] }, () => data);
			const r = await m.run(["restore", file, "--ya"]);
			assert.equal(r.code, 1, bad);
			assert.ok(!existsSync(m.root));
		}
	});

	test("titik simpan ikut hanya bila diminta, selalu terenkripsi, dan tanpa berkas yang bisa menjalankan program", async (t) => {
		const { m } = filled(t);
		const at = "checkpoints/0123456789abcdef";
		for (const [f, x] of [["HEAD", "ref: refs/heads/x\n"], ["project", "/x\n"], [`objects/ab/${"c".repeat(38)}`, "isi"], ["config", "[core]\n"], ["hooks/post-commit", "#!/bin/sh\n"], ["index.12.abc", "i"], ["refs/titik/1", "a\n"]]) m.put(`${at}/${f}`, x!);
		await m.run(["backup", "--mask"]);
		assert.ok((await inside(m.backups()[0]!)).paths.every((p) => !p.startsWith("checkpoints")));
		assert.equal((await m.run(["backup", "--with-checkpoints"])).code, 2);
		const r = await m.run(["backup", "--with-checkpoints"], [PASS, PASS]);
		assert.match(r.out, /dengan titik simpan undo/);
		const paths = (await inside(m.backups().find((f) => f.endsWith(".enc"))!, PASS)).paths.filter((p) => p.startsWith("checkpoints")).map((p) => p.slice(at.length + 1));
		assert.deepEqual(paths.sort(), ["HEAD", `objects/ab/${"c".repeat(38)}`, "project", "refs/titik/1"]);
	});

	test("folder proyek di mesin lain: lewat folder home baru, --map, dan ditanyakan; ingatan dan izinnya ikut pindah", async (t) => {
		const { m, toko } = filled(t);
		const luar = join(tmpdir(), "ghc-tidak-ada-lagi", "luar");
		m.chat(luar, ["di luar home", "Ya."]);
		await m.run(["backup", "--mask"]);
		const [file] = m.backups();

		const baru = mesin(t);
		const rumah = baru.folder("proyek-luar");
		const seen = await baru.run(["restore", file!, "--dry-run"]);
		// Folder lama masih ada di mesin tes ini, jadi dipetakan hanya setelah benar-benar hilang.
		assert.match(seen.out, /1 folder proyek tidak ada di mesin ini/);
		rmSync(toko, { recursive: true });
		rmSync(join(m.home, "blog"), { recursive: true });
		const r = await baru.run(["restore", file!], [rumah, "y"]);
		assert.equal(r.code, 0, r.err);
		assert.match(r.out, /Folder .*luar tidak ada di mesin ini\. Letaknya sekarang/);
		const files = baru.files();
		const chats = Object.entries(files).filter(([f]) => f.startsWith("agent/sessions/")).map(([f, x]) => [f, parseSession(Buffer.from(x, "latin1").toString("utf8"))] as const);
		assert.deepEqual(chats.map(([, s]) => s.header.cwd).sort(), [join(baru.home, "blog"), rumah, join(baru.home, "toko")].sort());
		for (const [f, s] of chats) {
			assert.ok(f.startsWith(`agent/sessions/${sessionFolder(s.header.cwd)}/`), f);
			assert.equal(s.entries.at(-1)!.customType, "griphub_handoff");
		}
		const project = memoryFiles(baru.root, join(baru.home, "toko")).project.slice(baru.root.length + 1);
		assert.match(files[project]!, /Harga disimpan dalam sen/);
		assert.deepEqual(Object.keys(JSON.parse(files["permissions.json"]!).data), [join(baru.home, "toko")]);
		assert.deepEqual(Object.keys(JSON.parse(files["trust.json"]!).data), [join(baru.home, "toko")]);
		// Id chat-nya tetap, jadi memulihkan sekali lagi tidak menggandakannya.
		const again = await baru.run(["restore", file!, "--ya", "--map", `${luar}=${rumah}`]);
		assert.match(again.out, /3 chat sudah ada di sini/);

		const peta = mesin(t);
		const lain = peta.folder("lain");
		assert.equal((await peta.run(["restore", file!, "--ya", "--map", `${dirname(luar)}=${lain}`])).code, 0);
		assert.ok(Object.keys(peta.files()).some((f) => f.startsWith(`agent/sessions/${sessionFolder(join(lain, "luar"))}/`)));
	});

	test("simpanan sebelum pembaruan: hanya tiga terakhir, tanpa kunci, dan memperbaiki yang dirusak versi baru", async (t) => {
		const { m, toko } = filled(t);
		m.chat(toko, [`pakai ${TOKEN} ya`, "Baik."]);
		assert.equal((await m.run(["restore", "--last"])).code, 1);
		const mulai = Date.UTC(2026, 11, 27);
		for (let i = 0; i < 5; i++) assert.ok(await snapshot("0.6.0", "id", m.root, new Date(mulai + i * 1000)));
		const all = snapshots(m.root);
		assert.equal(all.length, KEEP);
		assert.match(all[0]!, /sebelum-update-20261227T000004000Z-v0\.6\.0\.tgz$/);
		assert.equal(statSync(join(m.root, "backup")).mode & 0o777, 0o700);
		const { text, paths } = await inside(all[0]!);
		assert.ok(!text.includes(OWN) && !text.includes(MCP) && paths.every((p) => !NEVER.test(p) && !p.startsWith("checkpoints") && !p.startsWith("backup")));

		const before = m.files();
		const chat = Object.keys(before).find((f) => f.includes("000000000002.jsonl"))!;
		const lost = Object.keys(before).find((f) => f.includes("000000000003.jsonl"))!;
		writeFileSync(join(m.root, chat), "\0\0\0rusak");
		rmSync(join(m.root, lost));
		writeFileSync(join(m.root, "settings.json"), "{ rusak");
		const r = await m.run(["restore", "--last"], ["y"]);
		assert.equal(r.code, 0, r.err);
		assert.match(r.out, /1 chat di sini tidak bisa dibaca, diganti dari cadangan/);
		assert.match(r.out, /setelan: yang di sini tidak bisa dibaca/);
		const now = m.files();
		for (const f of [chat, lost, "settings.json"]) assert.equal(now[f], before[f], f);
		const aside = join(m.root, "backup", "diganti");
		assert.equal(readFileSync(join(aside, readdirSync(aside)[0]!, "settings.json"), "utf8"), "{ rusak");
		// Belum ada apa pun untuk disimpan.
		assert.equal(await snapshot("0.6.0", "id", join(m.home, "kosong")), null);
	});

	test("alamat API dari cadangan selalu disebut, dan di mesin yang sudah diatur ditanyakan dulu", async (t) => {
		const m = mesin(t);
		m.chat(m.folder("x"), ["satu", "dua"]);
		m.store("settings.json", { baseUrl: "https://api.contoh.id/v1", theme: "dark" });
		await m.run(["backup"]);
		const [file] = m.backups();
		const baru = mesin(t);
		assert.match((await baru.run(["restore", file!, "--dry-run"])).out, /endpoint dari cadangan: https:\/\/api\.contoh\.id\/v1/);
		baru.store("settings.json", { animation: false });
		const r = await baru.run(["restore", file!, "--ya"]);
		assert.match(r.out, /setelan baseUrl: di sini GripHub, di cadangan https:/);
		assert.doesNotMatch(r.out, /endpoint dari cadangan/);
		assert.deepEqual(JSON.parse(baru.files()["settings.json"]!).data, { animation: false, theme: "dark" });
	});

	test("chat yang sedang ditulis tidak dianggap rusak, dan baris yang belum selesai tidak ikut", async (t) => {
		const m = mesin(t);
		const c = m.chat(m.folder("x"), ["satu", "dua"]);
		const whole = readFileSync(c.file, "utf8");
		writeFileSync(c.file, `${whole}{"type":"message","id":"sete`);
		await m.run(["backup"]);
		const { text } = await inside(m.backups()[0]!);
		assert.ok(!text.includes("sete"));
		assert.match((await m.run(["restore", m.backups()[0]!, "--dry-run"])).out, /1 chat sudah ada di sini, dilewati/);
	});

	test("kata yang bukan perintah tetap menjadi pesan, dan salah pakai tidak menulis apa pun", async (t) => {
		const m = mesin(t);
		for (const yes of [["backup"], ["restore"], ["backup", "--help"], ["restore", "a/b"], ["restore", "x.tgz"], ["backup", "x.tgz.enc"]]) assert.ok(isBackupCommand(yes), yes.join(" "));
		for (const no of [["backup", "database"], ["restore", "tombol", "lama"], ["backups"], []]) assert.ok(!isBackupCommand(no), no.join(" "));
		for (const bad of [["restore"], ["backup", "--aneh"], ["backup", "--last"], ["restore", "--encrypt", "a.tgz"], ["backup", "--daily"], ["restore", "a.tgz", "--last"], ["restore", "a.tgz", "--map", "tanpa"], ["backup", "--to", "server"], ["backup", "--to", "-oProxyCommand=x@y"]]) assert.equal((await m.run(bad)).code, 2, bad.join(" "));
		assert.equal((await m.run(["restore", "tidak-ada.tgz"])).code, 2);
		assert.match((await m.run(["backup"])).out, /Belum ada chat/);
		m.chat(m.folder("x"), ["satu", "dua"]);
		const named = join(m.home, "punya saya.tgz");
		assert.equal((await m.run(["backup", named])).code, 0);
		const kept = readFileSync(named);
		assert.match((await m.run(["backup", named])).err, /sudah ada, dan tidak ditimpa/);
		assert.ok(readFileSync(named).equals(kept));
	});
});

suite("bagian-bagiannya", () => {
	test("enkripsi: batas potong, urutan, dan ujungnya terjaga", async () => {
		const cheap = { n: 4, r: 1, p: 1 };
		const all = async (x: AsyncIterable<Buffer>) => {
			const out: Buffer[] = [];
			for await (const b of x) out.push(b);
			return Buffer.concat(out);
		};
		async function* pieces(b: Buffer, n: number) {
			for (let i = 0; i < b.length; i += n) yield b.subarray(i, i + n);
		}
		const MB = 1 << 20;
		for (const size of [0, 1, MB - 1, MB, MB + 1, 2 * MB, 2 * MB + 5]) {
			const data = Buffer.alloc(size, "abc");
			const box = await all(seal(pieces(data, 300_001), PASS, cheap));
			assert.ok((await all(unseal(pieces(box, 70_001), PASS))).equals(data), String(size));
			await assert.rejects(all(unseal(pieces(box, 1 << 16), `${PASS}!`)), { kind: "passphrase" });
			await assert.rejects(all(unseal(pieces(box.subarray(0, box.length - 1), 1 << 16), PASS)), { kind: "damaged" });
			const flipped = Buffer.from(box);
			flipped[flipped.length - 20]! ^= 1;
			await assert.rejects(all(unseal(pieces(flipped, 1 << 16), PASS)));
			assert.ok(!box.equals(await all(seal(pieces(data, 300_001), PASS, cheap))), "garam dan nonce selalu baru");
		}
		// Potong yang dibuang tepat di batasnya, atau ditukar, tidak lolos.
		const three = await all(seal(pieces(Buffer.alloc(3 * MB, 7), MB), PASS, cheap));
		const [head, one] = [42, MB + 20];
		assert.equal(three.length, head + 3 * one);
		await assert.rejects(all(unseal(pieces(three.subarray(0, head + 2 * one), MB), PASS)), { kind: "damaged" });
		const swapped = Buffer.concat([three.subarray(0, head), three.subarray(head, head + one), three.subarray(head + 2 * one), three.subarray(head + one, head + 2 * one)]);
		await assert.rejects(all(unseal(pieces(swapped, MB), PASS)), { kind: "damaged" });
		// Biaya yang mengada-ada ditolak sebelum memorinya dipesan.
		const greedy = Buffer.from(three);
		greedy[16] = 40;
		await assert.rejects(all(unseal(pieces(greedy, MB), PASS)), { kind: "damaged" });
	});

	test("nama yang panjang dan bukan ASCII tetap utuh, juga menurut `tar`", async (t) => {
		const m = mesin(t);
		const names = ["memory/é日本.md", `agent/sessions/--${"folder-yang-sangat-panjang-".repeat(7)}--/${"a".repeat(60)}.jsonl`];
		const tar = join(m.home, "x.tar");
		writeFileSync(tar, Buffer.concat([...names.flatMap((n) => [...tarEntry(n, Buffer.from(n), 5)]), Buffer.alloc(1024)]));
		assert.deepEqual(execFileSync("tar", ["-tf", tar], { encoding: "utf8", env: { ...process.env, LC_ALL: "C.UTF-8" } }).trim().split("\n").map((n) => (n.includes("\\") ? Buffer.from(n.replace(/\\(\d{3})/g, (_x, o) => String.fromCharCode(Number.parseInt(o, 8))), "latin1").toString("utf8") : n)), names);
	});

	test("teks panjang tanpa jeda tidak membuat pemindai berhenti, dan rahasia di dalamnya tetap ditemukan", () => {
		const long = `${"A".repeat(300_000)} ${TOKEN} ${"b".repeat(5_000)}${"-"}${"c".repeat(200_000)}`;
		const at = performance.now();
		const hits = secretHits(long);
		assert.ok(performance.now() - at < 5_000);
		assert.deepEqual(hits.map((h) => long.slice(h.start, h.end)), [TOKEN]);
		const mask = new Masker([OWN], (k) => k);
		const found = { count: 0, kinds: new Set<any>() };
		const same = Buffer.from(`{"a":"biasa","n":1.0}\n`);
		assert.equal(mask.lines(same, found), same, "baris bersih tidak ditulis ulang");
		assert.equal(mask.lines(Buffer.from(`${JSON.stringify({ api_key: "Abcdef1234567890", x: `ini ${OWN}` })}\n`), found).toString(), `{"api_key":"[named]","x":"ini [api_key]"}\n`);
		assert.equal(found.count, 2);
	});

	test("tujuan SSH: hanya akun@alamat, tidak pernah opsi", () => {
		assert.deepEqual(parseTarget("budi@vps.contoh.id:2222"), { user: "budi", host: "vps.contoh.id", port: 2222 });
		assert.deepEqual(parseTarget("root@[2001:db8::1]"), { user: "root", host: "2001:db8::1", port: null });
		for (const bad of ["vps", "a b@c", "budi@-oX", "-l@x", "budi@x;id", "budi@x:0", "budi@x:99999", "budi@$(id)"]) assert.equal(parseTarget(bad), null, bad);
	});
});
