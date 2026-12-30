/** 1.000 kali putus di saat acak, ditambah proses chat dan layanan yang dimatikan: tidak ada pesan hilang atau ganda (1.9). */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Cermin } from "@griphub-code/link/hp";
import { BerkasChat } from "../packages/server/src/berkas.ts";
import { Indeks } from "../packages/server/src/indeks.ts";
import { drawBranch, Gambar } from "../packages/server/src/tampil.ts";
import { serverPaths } from "../packages/server/src/tempat.ts";
import { Rumah, wait } from "./fixtures/layanan.ts";
import { conversation } from "./fixtures/scenario.ts";

const CUTS = 1_000;
const CHATS = 4;
const PROMPTS = 160;

test("1.000 kali putus acak: setiap pesan masuk tepat sekali, dan layar HP sama dengan berkasnya", { timeout: 110_000 }, async (t) => {
	const r = await Rumah.start((c) => ({ text: `Jawaban ${conversation(c.body).user}` }), { rules: { hello: 5_000 } });
	t.after(() => r.stop());
	const k = await r.phone();
	const chats: Cermin[] = [];
	for (let i = 0; i < CHATS; i++) chats.push(await r.chat(k, { ref: `n${i}`, text: `mulai ${i}`, shared: true }));
	let cuts = 0;
	let rebirths = 0;
	let busy = true;
	const sent: Promise<string>[] = [];
	const failed: string[] = [];
	const refs = new Map<string, string>();
	const writer = (async () => {
		for (let i = 0; i < PROMPTS; i++) {
			const c = chats[i % CHATS]!;
			const ref = `r${i}`;
			refs.set(ref, c.chat);
			sent.push(k.send(c.chat, { ref, text: `pesan ${ref}`, how: i % 3 ? "steer" : "queue", shared: true }).catch((e) => (failed.push(`${ref} ${e.code ?? e.message}`), "")));
			await wait(Math.random() * 180);
		}
	})();
	const cutter = (async () => {
		while (cuts < CUTS) {
			// Kadang di tengah baris, kadang sebelum sempat menyapa, kadang setelah lama tersambung.
			await wait(Math.random() < 0.7 ? Math.random() * 6 : Math.random() * 60);
			if (Math.random() < 0.3) k.half('{"t":"prompt","id":999999,"chat":"');
			k.close();
			cuts++;
			if (cuts % 250 === 0) {
				await r.down("SIGKILL");
				await r.up();
				rebirths++;
			} else if (cuts % 90 === 0) {
				const pid = r.pids()[0];
				if (pid) process.kill(pid, "SIGKILL");
			}
			const joined = k.attach(r.raw()).catch(() => null);
			if (Math.random() < 0.6) await joined;
		}
		busy = false;
	})();
	await Promise.all([writer, cutter]);
	assert.equal(busy, false);
	await k.attach(r.raw());
	await Promise.all(sent);
	assert.deepEqual(failed, []);
	assert.equal(k.outbox.size, 0);
	// Yang tersisa dari sebelum layanan atau prosesnya mati menunggu tombol Lanjutkan.
	const index = new Indeks({ sessions: serverPaths(r.b.data).sessions, store: join(r.b.root, "indeks-uji.json") });
	const read = (c: Cermin) => c.entries.flatMap((e) => e.v.flatMap((v) => (v.k === "user" && v.ref ? [v.ref] : [])));
	/** Tahap terakhir yang tertulis di kotak masuk server. */
	const stored = (chat: string, ref: string): string | undefined => {
		const lines = readFileSync(join(r.b.data, "server", "chat", chat, "kotak-masuk.jsonl"), "utf8").split("\n").filter((l) => l.includes(`"ref":"${ref}"`) && l.endsWith("}"));
		return lines.length ? (JSON.parse(lines.at(-1)!).stage ?? "saved") : undefined;
	};
	for (const [i, c] of chats.entries()) {
		await k.open(c.chat, c.tip ?? undefined);
		const mine = [...refs].filter(([, id]) => id === c.chat).map(([ref]) => ref);
		let n = 0;
		const end = Date.now() + 30_000;
		while (Date.now() < end) {
			// Bisa juga dikembalikan selagi HP putus. App menanyakannya lagi saat tersambung; di sini dibaca langsung di server.
			const back = mine.filter((ref) => !read(c).includes(ref) && (c.stages.get(ref)?.stage === "returned" || stored(c.chat, ref) === "returned"));
			for (const ref of back) {
				// Dikembalikan ke kolom tulis: pengguna mengirimnya lagi.
				c.stages.delete(ref);
				await k.send(c.chat, { ref, text: `pesan ${ref}`, shared: true });
			}
			if (c.state.phase === "cut") await k.request({ t: "chat.continue", chat: c.chat, ref: `l${i}_${n++}`, shared: true });
			if (mine.every((ref) => read(c).includes(ref)) && c.state.phase === "idle" && !c.queue.length) break;
			await wait(30);
		}
		const got = read(c).filter((x) => x.startsWith("r"));
		assert.deepEqual([...got].sort(), [...mine].sort(), `chat ${i}: ${JSON.stringify({ phase: c.state.phase, queue: c.queue.map((q) => q.ref), hilang: mine.filter((x) => !got.includes(x)).map((x) => [x, c.stages.get(x)?.stage, stored(c.chat, x)]) })}`);
		assert.equal(new Set(got).size, got.length);
		assert.equal(c.gaps, 0);
	}
	await wait(1_500);
	await index.scan();
	for (const c of chats) {
		const f = new BerkasChat(index.path(c.chat)!);
		f.read();
		const disk = JSON.parse(JSON.stringify(drawBranch(f.branch(), new Gambar("id", r.b.project))));
		assert.deepEqual(c.entries, disk);
		// Tulisannya sendiri juga hanya sekali di seluruh berkas, bukan hanya di cabang yang tampil.
		const texts = disk.flatMap((e: any) => e.v.flatMap((v: any) => (v.k === "user" && /^pesan r\d+$/.test(v.text) ? [v.text] : [])));
		assert.equal(new Set(texts).size, texts.length);
	}
	console.log(`${cuts} kali putus, layanan dimatikan ${rebirths} kali, ${refs.size} pesan`);
});
