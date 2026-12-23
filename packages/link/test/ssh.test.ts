import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { HostProcess } from "../../../test/fixtures/host-run.ts";
import { canRunSshd, Sshd } from "../../../test/fixtures/sshd.ts";
import { HubClient, LinkError, type Status } from "../src/client.ts";
import { ensureKey, linkPaths, pairLine, parseAddress, parseCode, probe, saveProfile, sharesConnection, sshRemote, type ServerProfile } from "../src/ssh.ts";

let skip: string | false = canRunSshd() ? false : "sshd tidak ada";
let dir: string;
let sshd: Sshd;
before(async () => {
	dir = mkdtempSync(join(tmpdir(), "ghc-ssh-"));
	if (skip) return;
	sshd = new Sshd(join(dir, "server"));
	await sshd.start().catch((e) => (skip = `sshd tidak bisa dijalankan: ${e.message}`));
});
after(() => {
	sshd?.stop();
	rmSync(dir, { recursive: true, force: true });
});

const PHONE = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBy0RW8JIvbuo6nTZMTU8kgD0xGl6UOwGVl/jUc0D3ru griphub-app";

function pairedProfile(p: ReturnType<typeof linkPaths>): ServerProfile {
	const pub = ensureKey(p, "laptop-uji");
	const out = sshd.paste(pairLine(pub, sshd.etc));
	const code = parseCode(out);
	assert.ok(code, out);
	const profile: ServerProfile = { v: 1, host: "127.0.0.1", port: sshd.port, user: code.user, hostKey: code.hostKey, remoteDir: ".griphub", addedAt: Date.now() };
	saveProfile(p, profile);
	return profile;
}

test("kode griphub1 dari bootstrap dan kode griphubcode1 dibaca; yang terpotong ditolak", () => {
	const key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBy0RW8JIvbuo6nTZMTU8kgD0xGl6UOwGVl/jUc0D3ru";
	const json = Buffer.from(JSON.stringify({ v: 1, host: "203.0.113.5", port: 2222, user: "griphub", hostKey: key })).toString("base64");
	assert.deepEqual(parseCode(`  griphub1:${json}\n`), { user: "griphub", hostKey: key, host: "203.0.113.5", port: 2222 });
	assert.deepEqual(parseCode(`griphubcode1:griphub:${key.replace(" ", ":")}`), { user: "griphub", hostKey: key });
	assert.equal(parseCode(`griphubcode1:griphub:${key.replace(" ", ":").slice(0, -6)}`), null);
	assert.equal(parseCode(`griphubcode1:griphub:`), null);
	assert.equal(parseCode("halo"), null);
	assert.equal(parseCode(`griphub1:${Buffer.from(JSON.stringify({ v: 1, host: "x; rm -rf /", port: 22, user: "griphub", hostKey: key })).toString("base64")}`), null);
	assert.deepEqual(parseAddress("vps.contoh.id:2222"), { host: "vps.contoh.id", port: 2222 });
	assert.deepEqual(parseAddress("[2001:db8::1]"), { host: "2001:db8::1", port: 22 });
	assert.equal(parseAddress("a b"), null);
});

test("pair: kunci khusus 0600, kunci HP tetap ada, baris tidak ganda", (t) => {
	if (skip) return t.skip(skip);
	const p = linkPaths(join(dir, "data-1"));
	mkdirSync(join(sshd.home, ".ssh"), { recursive: true });
	writeFileSync(join(sshd.home, ".ssh", "authorized_keys"), `${PHONE}\n`);
	const pub = ensureKey(p, "laptop-uji");
	assert.match(pub, /^ssh-ed25519 \S+ griphub-code@laptop-uji$/);
	assert.equal(statSync(p.key).mode & 0o777, 0o600);
	sshd.paste(pairLine(pub, sshd.etc));
	sshd.paste(pairLine(pub, sshd.etc));
	const lines = readFileSync(join(sshd.home, ".ssh", "authorized_keys"), "utf8").trim().split("\n");
	assert.equal(lines.length, 2);
	assert.equal(lines[0], PHONE);
	assert.ok(lines[1]!.startsWith('restrict,pty,port-forwarding,permitopen="127.0.0.1:*",permitlisten="127.0.0.1:1" ssh-ed25519 '));
	assert.ok(lines[1]!.endsWith("griphub-code@laptop-uji"));
});

test("pair lalu periksa: tersambung tanpa sandi, host versi sekarang dikenali", async (t) => {
	if (skip) return t.skip(skip);
	const p = linkPaths(join(dir, "data-2"));
	const profile = pairedProfile(p);
	assert.equal(profile.hostKey, sshd.hostKey);
	const found = await probe(sshRemote(p, profile));
	assert.deepEqual(found, { setup: true, info: null });
	assert.equal(sharesConnection(found.info), false);
	writeFileSync(join(sshd.home, ".griphub", "host.json"), JSON.stringify({ v: 1, epoch: "e", pid: 1, protocol: 1, features: ["multi_client"] }));
	const newer = await probe(sshRemote(p, profile));
	assert.equal(sharesConnection(newer.info), true);
	rmSync(join(sshd.home, ".griphub", "host.json"));
});

test("identitas server berubah: berhenti, tanpa pilihan menerima", async (t) => {
	if (skip) return t.skip(skip);
	const p = linkPaths(join(dir, "data-3"));
	const profile = pairedProfile(p);
	const other = join(dir, "lain");
	spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", other]);
	const fake = { ...profile, hostKey: readFileSync(`${other}.pub`, "utf8").split(" ").slice(0, 2).join(" ") };
	saveProfile(p, fake);
	await assert.rejects(probe(sshRemote(p, fake)), (e: LinkError) => e.kind === "host_key_changed" && e.fatal);
	// Sambungan protokol juga berhenti, tidak mencoba lagi.
	const client = new HubClient({ dial: () => sshRemote(p, fake).attach(), backoffMs: [10] });
	const statuses: Status[] = [];
	client.on("status", (s: Status) => statuses.push(s));
	await client.start();
	assert.deepEqual(statuses.map((s) => s.state), ["connecting", "failed", "closed"]);
	assert.equal((statuses[1] as Extract<Status, { state: "failed" }>).error.kind, "host_key_changed");
});

test("attach lewat SSH: prompt dan jawaban sampai", async (t) => {
	if (skip) return t.skip(skip);
	const p = linkPaths(join(dir, "data-4"));
	const profile = pairedProfile(p);
	const host = new HostProcess(sshd.home);
	await host.start();
	try {
		const client = new HubClient({ dial: () => sshRemote(p, profile).attach() });
		const records: any[] = [];
		client.on("record", (r) => records.push(r));
		let live = false;
		client.on("status", (s: Status) => (live ||= s.state === "live"));
		void client.start();
		for (let i = 0; !live && i < 300; i++) await new Promise((r) => setTimeout(r, 20));
		await client.request("prompt", { text: "dari laptop" });
		for (let i = 0; !records.some((r) => r.type === "agent_done") && i < 300; i++) await new Promise((r) => setTimeout(r, 20));
		assert.ok(records.some((r) => r.type === "agent_done"));
		client.stop();
	} finally {
		host.stop();
	}
});

test("kunci yang tidak terdaftar ditolak dengan penjelasan", async (t) => {
	if (skip) return t.skip(skip);
	const p = linkPaths(join(dir, "data-5"));
	ensureKey(p, "asing");
	const profile: ServerProfile = { v: 1, host: "127.0.0.1", port: sshd.port, user: sshd.user, hostKey: sshd.hostKey, remoteDir: ".griphub", addedAt: 0 };
	saveProfile(p, profile);
	await assert.rejects(probe(sshRemote(p, profile)), (e: LinkError) => e.kind === "auth");
});
