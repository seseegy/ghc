import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { BadShape, block, CODES, fromPhone, fromServer, isCode, LIMITS, olderThan, PHASES, readPhone, readServer } from "../src/hp/index.ts";
import * as cermin from "../../../test/fixtures/hp/cermin.ts";
import * as pasangan from "../../../test/fixtures/hp/pasangan.ts";

const lines = (name: string) => readFileSync(new URL(`../../../test/fixtures/hp/${name}.jsonl`, import.meta.url), "utf8").trim().split("\n");
const app = lines("app");
const server = lines("server");

describe("bahasa antara layanan dan HP", () => {
	test("semua contoh lolos pemeriksa dan tidak ada kolom yang hilang", () => {
		for (const l of app) assert.deepEqual(readPhone(l), JSON.parse(l), l);
		for (const l of server) assert.deepEqual(readServer(l), JSON.parse(l), l);
	});

	test("setiap jenis pesan dan setiap jenis isi entri punya contoh", () => {
		const seen = (all: string[]) => new Set(all.map((l) => JSON.parse(l).t));
		assert.deepEqual(fromPhone.names.filter((n) => !seen(app).has(n)), []);
		assert.deepEqual(fromServer.names.filter((n) => !seen(server).has(n)), []);
		const parts = new Set(server.flatMap((l) => (JSON.parse(l).v ?? []).map?.((b: any) => b.k) ?? []));
		assert.deepEqual(block.names.filter((n) => !parts.has(n)), []);
	});

	test("setiap kolom wajib yang dihapus dari contoh membuatnya ditolak atau memang boleh tidak ada", () => {
		// Tidak boleh ada jalan lain: melempar selain BadShape berarti pemeriksanya sendiri rusak.
		let refused = 0;
		for (const [read, all] of [[readPhone, app], [readServer, server]] as const) {
			for (const l of all) {
				const whole = JSON.parse(l);
				for (const k of Object.keys(whole)) {
					const { [k]: _, ...rest } = whole;
					for (const broken of [rest, { ...whole, [k]: { aneh: true } }, { ...whole, [k]: null }]) {
						try {
							read(JSON.stringify(broken));
						} catch (e) {
							assert.ok(e instanceof BadShape, `${l}: ${e}`);
							refused++;
						}
					}
				}
			}
		}
		assert.ok(refused > 400);
	});

	test("bentuk yang salah ditolak tanpa mengulang isinya", () => {
		const bad = (m: object, at: RegExp) => assert.throws(() => readPhone(JSON.stringify(m)), (e: any) => e instanceof BadShape && at.test(e.at) && !e.message.includes("rahasia"));
		const p = { t: "prompt", id: 1, chat: "c1", ref: "r1", text: "rahasia", how: "steer" };
		assert.equal(readPhone(JSON.stringify(p)).t, "prompt");
		bad({ ...p, t: "rahasia" }, /^t$/);
		bad({ ...p, how: "rahasia" }, /^how$/);
		// Id menjadi nama berkas: pemisah path dan titik dua tidak pernah lolos.
		for (const chat of ["../rahasia", "a/b", ".", "", "-x", "a b", "x".repeat(81)]) bad({ ...p, chat }, /^chat$/);
		bad({ ...p, text: "x".repeat(LIMITS.text + 1) }, /^text$/);
		bad({ ...p, images: Array.from({ length: LIMITS.attachments + 1 }, () => ({ sha: "a".repeat(64), mime: "image/png" })) }, /^images$/);
		bad({ ...p, images: [{ sha: "../".repeat(21) + "a", mime: "image/png" }] }, /^images\[0\]\.sha$/);
		bad({ ...p, images: [{ sha: "a".repeat(64), mime: "image/svg+xml" }] }, /^images\[0\]\.mime$/);
		bad({ ...p, id: 1.5 }, /^id$/);
		for (const x of [null, 1, "x", [], [p]]) assert.throws(() => fromPhone(x, ""), BadShape);
	});

	test("kolom baru dari versi lain diabaikan, dan __proto__ tidak pernah ikut", () => {
		const m: any = readPhone('{"t":"chat.close","id":1,"chat":"c1","baru":true,"__proto__":{"jahat":1}}');
		assert.deepEqual(Object.keys(m), ["t", "id", "chat"]);
		assert.equal(m.jahat, undefined);
		assert.throws(() => readPhone('{"t":"__proto__","id":1}'), BadShape);
		assert.throws(() => readPhone('{"t":"constructor","id":1}'), BadShape);
	});

	test("berkas contoh untuk app sama dengan yang dihitung sekarang", () => {
		const file = (name: string) => readFileSync(new URL(`../../../test/fixtures/hp/${name}.json`, import.meta.url), "utf8");
		assert.equal(file("cermin"), cermin.text(), "jalankan: node test/fixtures/hp/cermin.ts");
		assert.equal(file("pasangan"), pasangan.text(), "jalankan: node test/fixtures/hp/pasangan.ts");
	});

	test("kode galat dan versi", () => {
		assert.ok(isCode("in_terminal") && !isCode("toString") && !isCode(3));
		assert.equal(Object.values(CODES).every((v) => typeof v === "boolean"), true);
		assert.ok(PHASES.includes("cut"));
		assert.ok(olderThan("0.1.9", "0.1.10") && olderThan("0.1", "0.1.1") && !olderThan("1.0.0", "0.9.9") && !olderThan("0.4.0-uji.1", "0.4.0"));
	});
});
