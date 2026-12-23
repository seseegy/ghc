import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { ATTACH_SCRIPT, HostProcess } from "../../../test/fixtures/host-run.ts";
import { CommandError, HubClient, type Status, type Wire } from "../src/client.ts";
import { processWire, socketWire } from "../src/wire.ts";
import { LineBuffer } from "../src/frame.ts";

let home: string;
let host: HostProcess;
const clients: HubClient[] = [];
beforeEach(() => void (home = mkdtempSync(join(tmpdir(), "ghc-link-"))));
afterEach(() => {
	for (const c of clients.splice(0)) c.stop();
	host?.stop();
	rmSync(home, { recursive: true, force: true });
});

const fast = [20, 40, 80];

/** Klien yang menyimpan sambungannya, supaya uji bisa memutusnya di tengah jalan. */
function open(dial: () => Promise<Wire>) {
	const box: { wire: Wire | null } = { wire: null };
	const client = new HubClient({
		dial: async () => (box.wire = await dial()),
		backoffMs: fast,
	});
	clients.push(client);
	const statuses: Status[] = [];
	const records: any[] = [];
	client.on("status", (s: Status) => statuses.push(s));
	client.on("record", (r: any) => records.push(r));
	return { client, box, statuses, records };
}

const viaSocket = () => socketWire(host.sock);
const viaAttach = () => processWire(process.execPath, [ATTACH_SCRIPT], { ...process.env, HOME: home });

async function until(check: () => boolean, ms = 5000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 10));
	}
}
const live = (statuses: Status[], n = 1) => () => statuses.filter((s) => s.state === "live").length >= n;
const deltas = (records: any[]) =>
	records
		.filter((r) => r.type === "event" && r.event.type === "message_update")
		.map((r) => r.event.assistantMessageEvent.delta)
		.join("");
const userTexts = (file: string) =>
	SessionManager.open(file)
		.buildSessionContext()
		.messages.filter((m: any) => m.role === "user")
		.map((m: any) => m.content[0].text);

test("LineBuffer: LF saja, potongan besar, CR dibuang", () => {
	const b = new LineBuffer(100);
	assert.deepEqual(b.push('{"a":1}\n{"b"'), ['{"a":1}']);
	assert.deepEqual(b.push(':"\u2028"}\r\n\n'), ['{"b":"\u2028"}']);
	assert.throws(() => b.push("x".repeat(101)));
	assert.deepEqual(b.push("ok\n"), ["ok"]);
});

for (const [name, dial] of [
	["soket", viaSocket],
	["griphub-attach", viaAttach],
] as const) {
	test(`${name}: prompt, jawaban mengalir, chat tersimpan`, async () => {
		host = new HostProcess(home);
		await host.start();
		const { client, statuses, records } = open(dial);
		void client.start();
		await until(live(statuses));
		const state = await client.request("state");
		assert.equal(state.isStreaming, false);
		await client.request("prompt", { text: "halo" });
		await until(() => records.some((r) => r.type === "agent_done"));
		assert.equal(deltas(records), "balasan untuk: halo");
		const file = (await client.request("state")).sessionFile;
		assert.deepEqual(userTexts(file), ["halo"]);
	});
}

test("putus di tengah jawaban: menyusul tanpa ganda dan tanpa bolong", async () => {
	host = new HostProcess(home, { HOST_CHUNK_MS: "60", HOST_CHUNKS: "10" });
	await host.start();
	const { client, box, statuses, records } = open(viaAttach);
	void client.start();
	await until(live(statuses));
	await client.request("prompt", { text: "tulis panjang" });
	await until(() => records.filter((r) => r.event?.type === "message_update").length >= 2);
	box.wire!.close();
	await until(live(statuses, 2));
	assert.equal(statuses.find((s) => s.state === "live" && !s.first && s.replayed >= 0 && !s.gap) !== undefined, true);
	await until(() => records.some((r) => r.type === "agent_done"));
	assert.equal(deltas(records), "balasan untuk: tulis panjang");
	const seqs = records.filter((r) => typeof r.seq === "number").map((r) => r.seq);
	assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), "urut");
	assert.equal(new Set(seqs).size, seqs.length, "tidak ada yang ganda");
	assert.deepEqual(seqs, Array.from({ length: seqs.length }, (_, i) => seqs[0] + i), "tidak ada yang bolong");
});

test("prompt yang sedang di jalan saat putus: 'mungkin sudah sampai', tidak dikirim ulang", async () => {
	host = new HostProcess(home);
	await host.start();
	// Sambungan yang bisa dipotong tepat setelah prompt terkirim: jawabannya tidak pernah sampai.
	let cut = false;
	const cuttable = async (): Promise<Wire> => {
		const w = await viaSocket();
		return {
			write: (line) => w.write(line),
			close: () => w.close(),
			onData: (cb) => w.onData((chunk) => (cut ? undefined : cb(chunk))),
			onClose: (cb) => w.onClose(cb),
		};
	};
	const { client, box, statuses, records } = open(cuttable);
	void client.start();
	await until(live(statuses));
	const sending = client.request("prompt", { text: "sekali saja" });
	cut = true;
	box.wire!.close();
	await assert.rejects(sending, (e: CommandError) => e.code === "maybe_delivered");
	cut = false;
	await until(live(statuses, 2));
	await until(() => records.some((r) => r.type === "agent_done"));
	const file = (await client.request("state")).sessionFile;
	assert.deepEqual(userTexts(file), ["sekali saja"]);
});

test("ditendang perangkat lain: berhenti dan tidak menyambung sendiri", async () => {
	host = new HostProcess(home);
	await host.start();
	const a = open(viaSocket);
	void a.client.start();
	await until(live(a.statuses));
	const b = open(viaSocket);
	void b.client.start();
	await until(live(b.statuses));
	await until(() => a.statuses.some((s) => s.state === "kicked"));
	await new Promise((r) => setTimeout(r, 200));
	assert.equal(a.statuses.filter((s) => s.state === "connecting").length, 1, "tidak mencoba lagi");
	await assert.rejects(a.client.request("state"), (e: CommandError) => e.code === "not_connected");
});

test("host restart: epoch baru, keadaan dimuat ulang", async () => {
	host = new HostProcess(home);
	const first = await host.start();
	const { client, statuses } = open(viaAttach);
	let resync = 0;
	client.on("resync", () => resync++);
	void client.start();
	await until(live(statuses));
	await client.request("host_restart", { whenIdle: true });
	await host.restarted(first);
	await until(live(statuses, 2));
	assert.equal(resync, 1);
	assert.equal(client.position.epoch, host.epoch);
});

test("host mati: griphub-attach keluar 3, dicoba lagi dengan jeda", async () => {
	host = new HostProcess(home);
	const { client, statuses } = open(viaAttach);
	void client.start();
	await until(() => statuses.filter((s) => s.state === "waiting").length >= 2);
	const w = statuses.find((s) => s.state === "waiting") as Extract<Status, { state: "waiting" }>;
	assert.equal(w.error.kind, "host_down");
	await host.start();
	await until(live(statuses));
});

test("ping dijawab dengan tanda latar belakang", async () => {
	host = new HostProcess(home, { HOST_PING_MS: "50", HOST_IDLE_MS: "400" });
	await host.start();
	const { client, statuses } = open(viaSocket);
	void client.start();
	await until(live(statuses));
	// Host memutus klien yang diam 400 ms; jawaban ping menjaga sambungan tetap hidup.
	await new Promise((r) => setTimeout(r, 900));
	assert.equal(statuses.filter((s) => s.state === "live").length, 1);
});
