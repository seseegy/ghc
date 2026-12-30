/** Klien uji di terminal: dua klien membuka satu chat, dan izin yang dijawab di satu tertutup di keduanya (potongan 1.15). */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";
import { BIN } from "./fixtures/griphub.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { env, PRELOAD } from "./fixtures/proses-chat.ts";
import { canRunPty, Pty } from "./fixtures/pty.ts";
import { conversation } from "./fixtures/scenario.ts";
import { canRunSshd } from "./fixtures/sshd.ts";
import { SshdHp } from "./fixtures/sshd-hp.ts";

suite("griphub server coba", { skip: canRunSshd() && canRunPty() ? false : "tidak ada sshd atau python3" }, () => {
	test("dua klien lewat SSH: satu chat, satu izin, tertutup di keduanya; lalu putus, menyusul, dan dicabut", async (t) => {
		const r = await Rumah.start((c) => (conversation(c.body).rounds === 0 && conversation(c.body).user.includes("hapus") ? { tool: { name: "bash", arguments: { command: "rm -rf lama" } } } : { text: `Jawaban \x1b[2Juntuk ${conversation(c.body).user}` }), { devices: [] });
		const s = new SshdHp(r.b);
		const open: Pty[] = [];
		t.after(async () => {
			for (const p of open) p.child.kill();
			s.stop();
			// Jembatan yang masih menutup diri tidak boleh menyalakannya lagi.
			writeFileSync(join(r.b.data, "server", "dimatikan"), "");
			try {
				process.kill(JSON.parse(readFileSync(join(r.b.data, "server", "berjalan.json"), "utf8")).pid, "SIGTERM");
				await r.until("layanan berhenti", () => !existsSync(join(r.b.data, "server", "berjalan.json")));
			} catch {}
			await r.stop();
		});
		mkdirSync(join(r.b.root, ".ssh"), { mode: 0o700, recursive: true });
		mkdirSync(join(r.b.project, "lama"));
		writeFileSync(s.keys, "", { mode: 0o600 });
		await s.start();
		/** Klien di "komputer lain": folder datanya sendiri. */
		const pc = (n: number) => ({ ...env(r.b), MOCK_KEEP: "1", LANG: "id_ID.UTF-8", GRIPHUB_CODE_HOME: join(r.b.root, `pc${n}`) });
		const run = (vars: NodeJS.ProcessEnv, ...args: string[]) => {
			const p = new Pty([process.execPath, ...PRELOAD, BIN, ...args], { cwd: r.b.project, env: vars });
			open.push(p);
			return p;
		};
		const join2 = async (n: number) => {
			const server = run({ ...env(r.b), MOCK_KEEP: "1", LANG: "id_ID.UTF-8", SSH_CONNECTION: `127.0.0.1 5 127.0.0.1 ${s.port}` }, "hp", "--alamat", `127.0.0.1:${s.port}`);
			const [link] = await server.see(/griphub-code:\/\/sambung\?\S+(?=\s)/);
			const p = run(pc(n), "server", "coba", link);
			const words = /1\. (\w+) {3}2\. (\w+) {3}3\. (\w+) {3}4\. (\w+)/;
			assert.deepEqual((await p.see(words)).slice(1), (await server.see(words)).slice(1));
			p.type("y\r");
			await server.see(/HP sudah menekan Sama/);
			await wait(800);
			server.type("y");
			assert.equal(await server.exit(), 0);
			await p.see(/Tersambung ke /);
			return p;
		};
		const a = await join2(1);
		a.type(`/baru ${r.b.project} tolong hapus lama\r`);
		await a.see(/Jawab dengan nomornya/);
		const b = await join2(2);
		await b.see(/ 1\. tolong hapus lama +\(menunggu jawabanmu/);
		b.type("/buka 1\r");
		await b.see(/\$ rm -rf lama/);
		await b.see(/Jawab dengan nomornya/);
		assert.ok(existsSync(join(r.b.project, "lama")));
		b.type("1\r");
		await a.see(/Sudah dijawab: .+ \(Terminal .+\)/);
		await b.see(/Sudah dijawab: /);
		// Kode terminal di tulisan agent tidak pernah sampai ke layar.
		for (const p of [a, b]) {
			await p.see(/Jawaban untuk tolong hapus lama/);
			assert.ok(!p.text.includes("\x1b[2J"));
		}
		assert.ok(!existsSync(join(r.b.project, "lama")));
		a.type("pesan kedua\r");
		await b.see(/› pesan kedua[\s\S]*Jawaban untuk pesan kedua/);

		// Layanan mati mendadak: klien yang menyambung lagi menyalakannya lewat jembatan, lalu keduanya menyusul.
		await r.down("SIGKILL");
		await a.see(/Sambungan putus\. Mencoba lagi/);
		await a.see(/Tersambung ke [\s\S]*Tersambung ke /);
		await b.see(/Tersambung ke [\s\S]*Tersambung ke /);
		a.type("setelah putus\r");
		await b.see(/› setelah putus[\s\S]*Jawaban untuk setelah putus/);
		assert.equal((b.text.match(/› pesan kedua/g) ?? []).length, 1);

		const kept = join(r.b.root, "pc1", "coba");
		assert.equal(statSync(kept).mode & 0o777, 0o700);
		const files = readdirSync(kept).sort();
		assert.equal(files.length, 3, files.join(" "));
		assert.equal(statSync(join(kept, files[0]!)).mode & 0o777, 0o600);
		assert.ok(!files.some((f) => /"seed"|PRIVATE/.test(f.endsWith(".json") ? readFileSync(join(kept, f), "utf8") : "")));

		a.type("/keluar\r");
		assert.equal(await a.exit(), 0);
		// Lain kali cukup tanpa tautan.
		const again = run(pc(1), "server", "coba");
		await again.see(/Tersambung ke /);
		const cut = await r.b.run(["perangkat", "cabut", files[0]!], { ...env(r.b), MOCK_KEEP: "1" });
		assert.equal(cut.code, 0, cut.stderr);
		await again.see(/dicabut dari server/);
		await again.exit();
	});
});
