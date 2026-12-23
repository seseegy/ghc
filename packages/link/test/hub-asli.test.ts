/**
 * Klien ghc melawan `Hub` asli dari app (agent/src/transport.ts), bukan host tiruan. Hanya jalan bila sumber app ada:
 *   GRIPHUB_APP_DIR=/jalan/ke/griphub npm test
 * Kode app tidak disalin ke repo ini; berkasnya digabung esbuild ke folder sementara saat uji.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { HubClient, type Status } from "../src/client.ts";
import { socketWire } from "../src/wire.ts";

const APP = process.env.GRIPHUB_APP_DIR;
const source = APP ? join(APP, "agent", "src", "transport.ts") : "";
const skip = APP && existsSync(source) ? false : "GRIPHUB_APP_DIR tidak diisi";
let dir: string;
let mod: any;

before(async () => {
	if (skip) return;
	dir = mkdtempSync(join(tmpdir(), "ghc-hub-asli-"));
	symlinkSync(fileURLToPath(new URL("../../../node_modules", import.meta.url)), join(dir, "node_modules"));
	await build({ entryPoints: [source], bundle: true, platform: "node", format: "esm", outfile: join(dir, "hub.mjs"), external: ["@earendil-works/*", "typebox", "smol-toml"], logLevel: "error" });
	mod = await import(join(dir, "hub.mjs"));
});
after(() => dir && rmSync(dir, { recursive: true, force: true }));

async function until(check: () => boolean, ms = 5000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 10));
	}
}

function client(sock: string) {
	const box: { wire: any } = { wire: null };
	const c = new HubClient({ dial: async () => (box.wire = await socketWire(sock)), backoffMs: [20, 40] });
	const statuses: Status[] = [];
	const records: any[] = [];
	c.on("status", (s: Status) => statuses.push(s));
	c.on("record", (r) => records.push(r));
	void c.start();
	return { c, box, statuses, records };
}

test("Hub asli: resume tanpa ganda dan tanpa bolong, ditendang, gap saat daemon baru", async (t) => {
	if (skip) return t.skip(skip);
	const sock = join(dir, "host.sock");
	const hub = new mod.Hub({ replay: true, pingIntervalMs: 0, handle: async (cmd: any) => (cmd.type === "state" ? { ok: 1 } : null) });
	const server = await mod.listenOnSocket(hub, sock);
	const a = client(sock);
	await until(() => a.statuses.some((s) => s.state === "live"));
	assert.deepEqual(await a.c.request("state"), { ok: 1 });
	for (let i = 0; i < 5; i++) hub.emit({ type: "event", event: { n: i } });
	await until(() => a.records.length === 5);
	a.box.wire.close();
	for (let i = 5; i < 10; i++) hub.emit({ type: "event", event: { n: i } });
	await until(() => a.statuses.filter((s) => s.state === "live").length === 2);
	await until(() => a.records.length === 10);
	assert.deepEqual(a.records.map((r) => r.event.n), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

	const b = client(sock);
	await until(() => a.statuses.some((s) => s.state === "kicked"));
	await until(() => b.statuses.some((s) => s.state === "live"));
	b.c.stop();
	a.c.stop();
	await server.close();

	// Daemon baru (epoch lain) di soket yang sama: klien lama mendapat gap dan memuat ulang.
	const c = client(sock);
	const hub1 = new mod.Hub({ replay: true, pingIntervalMs: 0, handle: async () => null });
	const s1 = await mod.listenOnSocket(hub1, sock);
	await until(() => c.statuses.some((s) => s.state === "live"));
	hub1.emit({ type: "event", event: { n: 1 } });
	await until(() => c.records.length === 1);
	await s1.close();
	const hub2 = new mod.Hub({ replay: true, pingIntervalMs: 0, handle: async () => null });
	let resync = 0;
	c.c.on("resync", () => resync++);
	const s2 = await mod.listenOnSocket(hub2, sock);
	await until(() => resync === 1, 8000);
	c.c.stop();
	await s2.close();
	hub.close();
	hub1.close();
	hub2.close();
});

test("Hub asli: jawaban ping menjaga sambungan", async (t) => {
	if (skip) return t.skip(skip);
	const sock = join(dir, "ping.sock");
	const hub = new mod.Hub({ replay: true, pingIntervalMs: 50, idleTimeoutMs: 300, handle: async () => null });
	const server = await mod.listenOnSocket(hub, sock);
	const a = client(sock);
	await until(() => a.statuses.some((s) => s.state === "live"));
	await new Promise((r) => setTimeout(r, 800));
	assert.equal(a.statuses.filter((s) => s.state === "live").length, 1);
	assert.equal(hub.clientInBackground(), false);
	a.c.stop();
	await server.close();
	hub.close();
});
