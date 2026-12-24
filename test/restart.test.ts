/** Layanan di bawah systemd sungguhan: hidup lagi setelah mati, dan setelah mesinnya dihidupkan ulang (potongan 1.13). */

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, type TestContext, test } from "node:test";
import { Rumah } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";
import { SshdHp } from "./fixtures/sshd-hp.ts";
import { canRunSystemd, Mesin } from "./fixtures/systemd.ts";

async function machine(t: TestContext) {
	const r = await Rumah.start((c) => {
		const { user, rounds } = conversation(c.body);
		return user.startsWith("lama") && rounds < 1 ? { tool: { name: "bash", arguments: { command: "sleep 30" } } } : { text: `Jawaban untuk ${user}` };
	});
	await r.down();
	const s = new SshdHp(r.b);
	const m = new Mesin({ HOME: r.b.root, LANG: "id_ID.UTF-8", SHELL: "/bin/sh" });
	t.after(async () => {
		await m.cut();
		await r.stop();
	});
	await m.boot();
	const pid = (): number | null => {
		try {
			return JSON.parse(readFileSync(join(r.b.data, "server", "berjalan.json"), "utf8")).pid;
		} catch {
			return null;
		}
	};
	/** Proses yang sudah mati tetapi belum dipungut induknya masih punya folder di /proc. */
	const alive = (n: number | null) => {
		try {
			return n !== null && !/\) Z /.test(readFileSync(`/proc/${n}/stat`, "latin1"));
		} catch {
			return false;
		}
	};
	const another = async (old: number | null) => {
		await r.until("layanan yang baru", () => pid() !== old && alive(pid()), 25_000);
		return pid()!;
	};
	return { r, s, m, pid, alive, another, griphub: (...args: string[]) => m.run([s.launcher, ...args]) };
}

suite("systemd", { concurrency: 2, skip: canRunSystemd() ? false : "butuh root dan systemd" }, () => {
	test("dipasang satu perintah, hidup lagi setelah dibunuh, dan setelah listrik padam di tengah giliran", async (t) => {
		const { r, m, pid, alive, another, griphub } = await machine(t);
		writeFileSync(join(r.b.root, ".profile"), "echo halo dari profil\nexport DARI_PROFIL=ya\n");
		const on = griphub("server");
		assert.equal(on.code, 0, on.out);
		assert.match(on.out, /Dijaga systemd: hidup lagi sendiri/);
		// Yang butuh admin hanya ditampilkan, tidak dijalankan.
		assert.match(on.out, /Jalankan sekali: sudo loginctl enable-linger root/);
		const first = pid();
		assert.ok(alive(first));
		assert.equal(griphub("server").code, 0);
		assert.equal(pid(), first, "menjalankannya lagi tidak mengganggu yang sudah jalan");
		assert.match(griphub("server", "status").out, /Dijaga +systemd/);

		const k = await r.phone();
		const c = await r.chat(k, { ref: "p1", text: "lama sekali" });
		await r.until("bekerja", () => c.state.phase === "tools");
		// Agent mendapat environment yang sama dengan terminal pengguna, bukan environment systemd yang kosong.
		assert.match(readFileSync(`/proc/${r.pids()[0]}/environ`, "latin1"), /(?:^|\0)DARI_PROFIL=ya\0/);
		process.kill(first!, "SIGKILL");
		const second = await another(first);
		const again = await r.phone();
		const d = await again.open(c.chat);
		await r.until("ditandai terputus", () => d.state.phase === "cut" && d.state.cut?.why === "restart");
		await again.request({ t: "chat.continue", chat: c.chat, ref: "l1", shared: true });
		await r.quiet(again, d);

		const e = await r.chat(again, { ref: "p2", text: "lama lagi", shared: true });
		await r.until("bekerja lagi", () => e.state.phase === "tools");
		await m.cut();
		assert.ok(!alive(second));
		await m.boot();
		// Tidak ada perintah apa pun setelah menyala: systemd sendiri yang menghidupkannya.
		await another(second);
		const last = await r.phone();
		const f = await last.open(e.chat);
		await r.until("chatnya terputus, bukan hilang", () => f.state.phase === "cut");
		assert.ok(f.entries.some((x) => x.v.some((v) => v.k === "user" && v.ref === "p2")));
		assert.equal(last.rows.get(c.chat)?.state, "done");
	});

	test("dimatikan pemiliknya: tetap mati setelah restart dan walau HP mengetuk; dinyalakan lagi satu perintah", async (t) => {
		const { r, m, pid, alive, another, griphub } = await machine(t);
		assert.equal(griphub("server").code, 0);
		const first = pid();
		const knock = () => griphub("sambung", "d_hp01").out;
		// Dihentikan systemctl saja, bukan lewat griphub: jembatan boleh menyalakannya lagi.
		m.run(["systemctl", "--user", "stop", "griphub"]);
		await r.until("berhenti", () => !alive(first));
		knock();
		const second = await another(first);
		const off = griphub("server", "berhenti");
		assert.equal(off.code, 0, off.out);
		assert.ok(!alive(second));
		assert.match(knock(), /"code":"stopped"/);
		await m.cut();
		await m.boot();
		assert.match(knock(), /"code":"stopped"/);
		assert.equal(pid(), null);
		assert.match(griphub("server", "status").out, /tidak jalan/);
		assert.equal(griphub("server").code, 0);
		assert.ok(alive(pid()));
	});
});
