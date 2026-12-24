/** HP lewat sshd asli: hanya jembatan yang bisa dijalankan, dan pencabutan berlaku saat itu juga (potongan 1.11). */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { Klien } from "../packages/server/src/klien.ts";
import { addKey, keyLine } from "../packages/server/src/kunci.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { env } from "./fixtures/proses-chat.ts";
import { conversation } from "./fixtures/scenario.ts";
import { canRunSshd } from "./fixtures/sshd.ts";
import { SshdHp } from "./fixtures/sshd-hp.ts";

const OTHER = "# milik pengguna\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB6fV1mGdYcQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5cQ5c laptop\n";

async function server(t: TestContext, rules: Record<string, number> = {}) {
	const r = await Rumah.start((c) => ({ text: `Jawaban untuk ${conversation(c.body).user}` }), { devices: ["d_hp01", "d_hp02"], rules });
	const s = new SshdHp(r.b);
	t.after(async () => {
		s.stop();
		await r.stop();
	});
	mkdirSync(join(r.b.root, ".ssh"), { mode: 0o700 });
	writeFileSync(s.keys, OTHER, { mode: 0o600 });
	for (const [name, id] of [["satu", "d_hp01"], ["dua", "d_hp02"]] as const) await addKey(keyLine({ id, key: s.key(name), program: [s.launcher] }), s.keys);
	await s.start();
	const phone = async (name: string) => {
		const k = new Klien();
		r.clients.push(k);
		const d = s.dial(name);
		await k.attach(d.stream);
		return { k, child: d.child };
	};
	return { r, s, phone };
}

suite("lewat sshd asli", { concurrency: 3, skip: canRunSshd() ? false : "tidak ada sshd" }, () => {
	test("HP menyambung dan bekerja, sedangkan perintah, terminal, sftp, dan penerusan ditolak", async (t) => {
		const { r, s, phone } = await server(t);
		const { k } = await phone("satu");
		assert.equal(k.welcome!.device, "d_hp01");
		const c = await r.chat(k, { ref: "p1", text: "halo dari HP" });
		await r.quiet(k, c);
		assert.ok(c.entries.some((e) => e.v.some((v) => v.k === "text" && v.md === "Jawaban untuk halo dari HP")));

		const proof = join(r.b.root, "bobol");
		const hello = `${JSON.stringify({ t: "hello", id: 1, v: 1, app: "0.1.0", lang: "id" })}\n`;
		// Apa pun perintah yang diminta, yang jalan tetap jembatannya.
		for (const command of [[`touch ${proof}`], ["sh", "-c", `'touch ${proof}'`], ["griphub", "sambung", "d_hp02"]]) {
			const x = await s.run("satu", [], command, hello);
			assert.ok(!existsSync(proof), command.join(" "));
			assert.match(x.out, /^\{"t":"welcome".*"device":"d_hp01"/);
		}
		const tty = await s.run("satu", ["-tt"], [], hello);
		assert.match(tty.err, /PTY allocation request failed/);
		const sftp = await s.run("satu", ["-s"], ["sftp"], hello);
		assert.ok(!sftp.out.includes("sftp") && !/^\0/.test(sftp.out));
		// Penerusan port ke dalam server: dibuka di sisi HP, ditolak begitu dipakai.
		const inside = net.createServer((x) => x.end("RAHASIA")).listen(0, "127.0.0.1");
		await new Promise((done) => inside.once("listening", done));
		const target = (inside.address() as net.AddressInfo).port;
		assert.doesNotMatch((await s.run("satu", ["-W", `127.0.0.1:${target}`], [])).out, /RAHASIA/);
		assert.notEqual((await s.run("satu", ["-N", "-o", "ExitOnForwardFailure=yes", "-R", "127.0.0.1:0:127.0.0.1:22"], [])).code, 0);
		inside.close();
		assert.match(readFileSync(join(s.dir, "log"), "utf8"), /forwarding|administratively|refused/i);
	});

	test("dicabut: sambungan yang hidup diputus, kuncinya ditolak sshd, dan baris lain tidak berubah", async (t) => {
		const { r, s, phone } = await server(t);
		const [a, b] = [await phone("satu"), await phone("dua")];
		assert.equal(s.sessions().length, 2);
		const said = await r.b.run(["perangkat"], { ...env(r.b), MOCK_KEEP: "1" });
		assert.match(said.stdout, /HP d_hp01 +d_hp01 +tersambung sekarang/);
		const at = Date.now();
		const cut = await r.b.run(["perangkat", "cabut", "hp d_hp01"], { ...env(r.b), MOCK_KEEP: "1" });
		assert.equal(cut.code, 0, cut.stderr);
		await r.until("diputus", () => a.k.bye === "revoked" && !a.k.connected);
		assert.ok(Date.now() - at < 5_000);
		await r.until("sshd-nya ikut selesai", () => s.sessions().length === 1);
		const again = await s.run("satu", [], [], "");
		assert.match(again.err, /Permission denied \(publickey\)/);
		assert.equal(again.out, "");
		assert.ok(b.k.connected);
		assert.ok(readFileSync(s.keys, "utf8").startsWith(OTHER));
		assert.ok(!readFileSync(s.keys, "utf8").includes("d_hp01"));
		// Barisnya masih ada pun (misalnya dipulihkan dari cadangan), layanan tetap menolaknya.
		await addKey(keyLine({ id: "d_hp01", key: s.key("satu"), program: [s.launcher] }), s.keys);
		const back = new Klien();
		await assert.rejects(back.attach(s.dial("satu").stream), { code: "revoked" });
		// Dari app: satu HP mencabut yang lain, dan dirinya sendiri.
		assert.deepEqual((await b.k.request({ t: "devices" })).devices.map((d: any) => [d.id, d.here, d.online]), [["d_hp02", true, true]]);
		await assert.rejects(b.k.request({ t: "device.remove", device: "d_hp01" }), { code: "closed" });
		b.k.write({ t: "device.remove", id: 9, device: "d_hp02" });
		await r.until("mencabut diri sendiri", () => b.k.bye === "revoked");
		assert.equal((await r.b.run(["perangkat"], env(r.b))).stdout.trim(), "Belum ada HP yang disambungkan. Sambungkan dengan: griphub hp");
	});

	test("HP membeku tanpa pamit: server memutus dari sisinya, dan proses sshd-nya tidak menggantung", async (t) => {
		const { r, s, phone } = await server(t, { ping: 200, silent: 900 });
		const { child } = await phone("satu");
		await wait(300);
		child.kill("SIGSTOP");
		const at = Date.now();
		await r.until("diputus server", () => /closed device=d_hp01 why=silent/.test(r.log()));
		await r.until("sshd-nya selesai", () => s.sessions().length === 0);
		assert.ok(Date.now() - at < 6_000, `${Date.now() - at} ms`);
		child.kill("SIGCONT");
		child.kill("SIGKILL");
		const { k } = await phone("satu");
		assert.ok(k.connected);
	});

	test("layanan mati: jembatan menyalakannya lagi, kecuali pemiliknya yang mematikan", async (t) => {
		const { r, s, phone } = await server(t);
		await r.down("SIGKILL");
		const { k } = await phone("satu");
		assert.ok(k.connected);
		const pid = JSON.parse(readFileSync(join(r.b.data, "server", "berjalan.json"), "utf8")).pid;
		assert.notEqual(pid, r.child!.pid);
		if (process.platform === "linux") {
			// Yang menyalakannya sambungan SSH milik HP; sisa sesinya tidak ikut ke agent.
			const c = await r.chat(k, { ref: "p1", text: "halo" });
			await r.quiet(k, c);
			const [chat] = r.pids();
			assert.doesNotMatch(readFileSync(`/proc/${chat}/environ`, "latin1"), /(?:^|\0)SSH_/);
		}
		k.close();
		process.kill(pid, "SIGTERM");
		await r.until("berhenti", () => !existsSync(join(r.b.data, "server", "berjalan.json")));
		writeFileSync(join(r.b.data, "server", "dimatikan"), "");
		const x = await s.run("satu", [], [], "");
		assert.match(x.out, /"code":"stopped"/);
		// Yang sudah telanjur dinyalakan jembatan lain juga mengalah.
		const late = spawnSync(s.launcher, ["server", "jalan"], { encoding: "utf8", env: { ...process.env, GRIPHUB_LAYANAN: "lepas" }, timeout: 20_000 });
		assert.equal(late.status, 0, late.stderr);
		assert.ok(!existsSync(join(r.b.data, "server", "berjalan.json")));
	});
});
