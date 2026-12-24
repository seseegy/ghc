/** Antrean pesan dengan `ref` (potongan 1.2): tidak ada yang hilang, tertukar, atau dikabarkan ke pesan yang salah. */

import { type Event, mesin, replies, router, selesai } from "./fixtures/mesin.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { conversation } from "./fixtures/scenario.ts";
import { ERR, type MockReply } from "./fixtures/mock-router.ts";

after(selesai);

const slow = (text: string): MockReply => ({ text, paceMs: 40 });
const list = (command = "ls"): MockReply => ({ tool: { name: "bash", arguments: { command } } });
const reads = (events: Event[]) => events.flatMap((e) => (e.type === "read" ? [[e.from.ref, e.entry]] : []));
const of = (ref: string, device?: string) => [{ ref, ...(device && { device }) }];

test("pesan pertama: entri ditulis, catatannya tepat sesudahnya, lalu dikabarkan dibaca", async () => {
	replies(() => ({ text: "Halo." }));
	const b = await mesin();
	await b.engine.send("halo", [], "steer", "halo", of("p1", "d_a"));
	const all = b.entries();
	const i = all.findIndex((e) => e.message?.role === "user");
	assert.equal(all[i + 1].customType, "griphub.prompt");
	assert.deepEqual(all[i + 1].data, { v: 1, ref: "p1", device: "d_a", entry: all[i].id });
	assert.deepEqual(reads(b.events), [["p1", all[i].id]]);
	// Setiap entri yang dikabarkan memang sudah ada di berkas, sekali, dan urut.
	const told = b.events.flatMap((e) => (e.type === "entry" ? [e.entry.id] : []));
	const file = readFileSync(b.engine.session.sessionManager.getSessionFile()!, "utf8").trim().split("\n").slice(1).map((l) => JSON.parse(l).id);
	assert.deepEqual(told, file.slice(-told.length));
	assert.equal(new Set(told).size, told.length);
	const result = all.filter((e) => e.customType === "griphub.result");
	assert.ok(result.length >= 1 && result.at(-1).data.summary.settled, "ringkasan giliran ikut tersimpan");
	await b.close();
});

test("dua pesan bertulisan sama: yang diubah tepat yang diminta, dan urutannya terjaga", async () => {
	replies((c) => {
		const { user, rounds } = conversation(c.body);
		if (user === "mulai") return rounds === 0 ? { ...list("sleep 0.4"), delayMs: 0 } : { text: "Beres." };
		return { text: `jawab ${user}` };
	});
	const b = await mesin();
	const run = b.engine.send("mulai", [], "steer", "mulai", of("p0"));
	await b.until("perintah jalan", () => b.events.some((e) => e.type === "session" && e.event.type === "tool_execution_start"));
	await b.engine.send("lagi", [], "queue", "lagi", of("a"));
	await b.engine.send("lagi", [], "queue", "lagi", of("b"));
	await b.engine.send("lagi", [], "steer", "lagi", of("c"));
	await b.engine.send("lain", [], "queue", "lain", of("d"));
	assert.deepEqual(b.engine.queue().map((m) => [m.from![0]!.ref, m.how]), [["c", "steer"], ["a", "queue"], ["b", "queue"], ["d", "queue"]]);
	assert.equal(await b.engine.changeQueue({ ref: "b" }, "remove"), true);
	assert.equal(await b.engine.changeQueue({ ref: "b" }, "remove"), false);
	assert.equal(await b.engine.changeQueue({ ref: "d" }, "now"), true);
	assert.deepEqual(b.engine.queue().map((m) => [m.from![0]!.ref, m.how]), [["d", "steer"], ["c", "steer"], ["a", "queue"]]);
	await run;
	await b.until("semua dibaca", () => reads(b.events).length === 4 && !b.engine.busy);
	assert.deepEqual(reads(b.events).map((r) => r[0]), ["p0", "d", "c", "a"]);
	// Setiap ref menunjuk entri dengan tulisannya sendiri.
	const text = new Map(b.entries().filter((e) => e.message?.role === "user").map((e) => [e.id, e.message.content[0].text]));
	assert.deepEqual(reads(b.events).map((r) => text.get(r[1]!)), ["mulai", "lain", "lagi", "lagi"]);
	await b.close();
});

test("dikirim beruntun dari dua perangkat selagi agent bekerja: semuanya terbaca sekali", async () => {
	replies((c) => {
		const { rounds } = conversation(c.body);
		return rounds < 2 ? list(`echo ${Math.random()}`) : { text: "ok" };
	});
	const b = await mesin();
	const run = b.engine.send("awal", [], "steer", "awal", of("r0"));
	const refs = ["r0"];
	for (let i = 1; i <= 30; i++) {
		refs.push(`r${i}`);
		void b.engine.send(i % 3 ? "sama" : `beda ${i}`, [], i % 2 ? "steer" : "queue", "x", of(`r${i}`, i % 2 ? "d_a" : "d_b"));
		if (i % 7 === 0) await new Promise((r) => setTimeout(r, 15));
	}
	await run;
	await b.until("semua dibaca", () => reads(b.events).length >= 31 && !b.engine.busy);
	const got = reads(b.events);
	assert.deepEqual([...got.map((r) => r[0]!)].sort(), [...refs].sort());
	assert.equal(new Set(got.map((r) => r[1])).size, 31);
	const text = new Map(b.entries().filter((e) => e.message?.role === "user").map((e) => [e.id, e.message.content[0].text]));
	for (const [ref, entry] of got) {
		const i = Number(ref!.slice(1));
		assert.equal(text.get(entry!), i === 0 ? "awal" : i % 3 ? "sama" : `beda ${i}`, ref);
	}
	await b.close();
});

test("dihentikan: yang belum dibaca ditarik kembali beserta asalnya", async () => {
	replies(() => list("sleep 5"));
	const b = await mesin();
	const run = b.engine.send("mulai", [], "steer", "mulai", of("s0"));
	await b.until("perintah jalan", () => b.events.some((e) => e.type === "session" && e.event.type === "tool_execution_start"));
	await b.engine.send("nanti", [], "queue", "nanti", of("s1", "d_x"));
	assert.deepEqual(b.engine.takeWaiting(), [{ text: "nanti", how: "queue", from: [{ ref: "s1", device: "d_x" }] }]);
	await b.engine.abort();
	await run;
	assert.deepEqual(reads(b.events).map((r) => r[0]), ["s0"]);
	assert.deepEqual(b.engine.queue(), []);
	await b.close();
});

test("tidak pernah terjawab: pesannya keluar dari chat dan dikabarkan kembali", async () => {
	replies(() => ({ error: ERR.badKey as any }));
	const b = await mesin();
	await b.engine.send("gagal", [], "steer", "gagal", of("g1", "d_a"));
	const back = b.events.flatMap((e) => (e.type === "returned" ? [e.from] : []));
	assert.deepEqual(back, [[{ ref: "g1", device: "d_a" }]]);
	assert.equal(b.entries().some((e) => e.message?.role === "user" || e.customType === "griphub.prompt" || e.customType === "griphub.result"), false);
	const turn: any = b.events.find((e) => e.type === "turn");
	assert.equal(turn.summary.unsent, true);
	await b.close();
});

test("datang saat tes atau jeda: tetap satu per satu, tidak digabung", async () => {
	replies((c) => slow(`jawab ${conversation(c.body).user}`));
	const b = await mesin();
	const run = b.engine.send("satu", [], "steer", "satu", of("t1"));
	// Sebelum model mulai menjawab, pi belum menerima pesan susulan.
	await b.engine.send("dua", [], "steer", "dua", of("t2"));
	await b.engine.send("tiga", [], "queue", "tiga", of("t3"));
	assert.equal(b.engine.queue().length, 2);
	await run;
	await b.until("semua dibaca", () => reads(b.events).length === 3 && !b.engine.busy);
	assert.deepEqual(reads(b.events).map((r) => r[0]), ["t1", "t2", "t3"]);
	assert.ok(router.calls.length > 0);
	await b.close();
});

test("tanpa ref, perilaku terminal tidak berubah", async () => {
	replies(() => ({ text: "ya" }));
	const b = await mesin();
	await b.engine.send("halo");
	assert.equal(b.entries().some((e) => e.customType === "griphub.prompt"), false);
	assert.deepEqual(reads(b.events), []);
	assert.deepEqual(b.engine.takeQueue(), []);
	await b.close();
});
