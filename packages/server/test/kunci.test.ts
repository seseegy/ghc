/** Baris HP di authorized_keys: hanya milik sendiri yang ditambah dan dihapus, dan tidak ada yang bisa diselipkan (1.11). */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { addKey, isPhoneKey, keyLine, listedKeys, looseModes, removeKeys } from "../src/kunci.ts";

const root = mkdtempSync(join(tmpdir(), "ghc-kunci-"));
after(() => rmSync(root, { recursive: true, force: true }));
const make = (name: string, type = ["-t", "ecdsa", "-b", "256"]) => {
	execFileSync("ssh-keygen", ["-q", ...type, "-N", "", "-C", "", "-f", join(root, name)]);
	return readFileSync(join(root, `${name}.pub`), "utf8").trim().split(" ").slice(0, 2).join(" ");
};
const key = make("a");

test("hanya kunci P-256 yang utuh yang diterima", () => {
	assert.ok(isPhoneKey(key));
	const body = Buffer.from(key.split(" ")[1]!, "base64");
	const as = (b: Buffer) => `ecdsa-sha2-nistp256 ${b.toString("base64")}`;
	assert.ok(!isPhoneKey(as(body.subarray(0, -1))) && !isPhoneKey(as(Buffer.concat([body, Buffer.from([0])]))));
	assert.ok(!isPhoneKey(make("ed", ["-t", "ed25519"])) && !isPhoneKey(make("b384", ["-t", "ecdsa", "-b", "384"])));
	for (const bad of ["", `${key} catatan`, ` ${key}`, `${key}\nssh-rsa AAAA`, `restrict ${key}`, "ecdsa-sha2-nistp256 AAAA", "ecdsa-sha2-nistp256 "]) assert.ok(!isPhoneKey(bad), JSON.stringify(bad));
	const wrong = Buffer.from(body);
	wrong[wrong.length - 65] = 2;
	assert.ok(!isPhoneKey(as(wrong)));
});

test("path yang aneh dikutip, dan id atau kunci yang tidak dikenal ditolak", () => {
	assert.equal(keyLine({ id: "d_ab12", key, program: ["/home/a/.local/bin/griphub"] }), `restrict,command="/home/a/.local/bin/griphub sambung d_ab12" ${key} griphub:d_ab12`);
	const odd = keyLine({ id: "d_ab12", key, program: ["env", "GRIPHUB_CODE_HOME=/x y/\"z\"'$(id)", "/usr/bin/griphub"] });
	const command = /command="((?:\\"|[^"])*)"/.exec(odd)![1]!.replaceAll('\\"', '"');
	assert.equal(execFileSync("sh", ["-c", `set -- ${command}; for a; do echo "$a"; done`], { encoding: "utf8" }), "env\nGRIPHUB_CODE_HOME=/x y/\"z\"'$(id)\n/usr/bin/griphub\nsambung\nd_ab12\n");
	assert.match(keyLine({ id: "p_ab12", key: make("t", ["-t", "ed25519"]), program: ["g"], expires: new Date(2027, 0, 2, 3, 4, 5) }), /^restrict,command="g sambung --pasangan p_ab12",expiry-time="20270102030405" ssh-ed25519 \S+ griphub:p_ab12$/);
	for (const id of ["d_", "x_ab12", "d_ab12 x", "d_AB12", "d_ab12\"", "../d_ab12"]) assert.throws(() => keyLine({ id, key, program: ["g"] }));
	assert.throws(() => keyLine({ id: "d_ab12", key: `${key} x`, program: ["g"] }));
	assert.throws(() => keyLine({ id: "d_ab12", key, program: ["a\nssh-rsa AAAA"] }));
});

test("baris lain utuh sampai byte terakhir, juga yang mirip, yang bukan UTF-8, dan yang tanpa baris baru di ujung", async () => {
	const file = join(root, "h1", ".ssh", "authorized_keys");
	mkdirSync(join(root, "h1", ".ssh"), { recursive: true });
	const other = Buffer.concat([
		Buffer.from(`# catatan\n\n   \nssh-rsa AAAAB3 saya@laptop\r\nrestrict,command="/x/griphub sambung d_ab12" ${key} griphub:d_lain\nrestrict,command="id" ${key} griphub:d_ab12\n`),
		Buffer.from([0x73, 0x73, 0x68, 0xff, 0xfe, 0x20, 0x41]),
	]);
	writeFileSync(file, other, { mode: 0o644 });
	await addKey(keyLine({ id: "d_ab12", key, program: ["g"] }), file);
	await addKey(keyLine({ id: "d_cd34", key, program: ["g"] }), file);
	// Menambah id yang sama mengganti barisnya.
	await addKey(keyLine({ id: "d_ab12", key, program: ["g2"] }), file);
	assert.deepEqual(listedKeys(file), ["d_cd34", "d_ab12"]);
	assert.ok(readFileSync(file).subarray(0, other.length).equals(other));
	assert.equal(statSync(file).mode & 0o777, 0o644);
	await removeKeys(["d_ab12", "d_cd34"], file);
	assert.ok(readFileSync(file).equals(Buffer.concat([other, Buffer.from("\n")])));
	await assert.rejects(addKey(`ssh-rsa AAAA griphub:d_ab12`, file));
	await removeKeys(["d_ab12"], join(root, "tidak-ada", "authorized_keys"));
});

test("symlink ke berkas dotfiles tetap symlink, banyak perubahan sekaligus tidak saling menimpa, dan izin longgar disebut", async () => {
	const home = join(root, "h2");
	mkdirSync(join(home, ".ssh"), { recursive: true, mode: 0o700 });
	const real = join(root, "dotfiles-keys");
	writeFileSync(real, "ssh-rsa AAAA saya\n", { mode: 0o600 });
	const file = join(home, ".ssh", "authorized_keys");
	symlinkSync(real, file);
	const ids = Array.from({ length: 20 }, (_, i) => `d_x${String(i).padStart(3, "0")}`);
	await Promise.all(ids.map((id) => addKey(keyLine({ id, key, program: ["g"] }), file)));
	assert.ok(lstatSync(file).isSymbolicLink());
	assert.deepEqual(listedKeys(real).sort(), ids);
	await Promise.all(ids.slice(5).map((id) => removeKeys([id], file)));
	assert.deepEqual(listedKeys(file).sort(), ids.slice(0, 5));
	assert.ok(readFileSync(real, "utf8").startsWith("ssh-rsa AAAA saya\n"));
	assert.deepEqual(looseModes(home), []);
	const fresh = join(root, "h3", ".ssh", "authorized_keys");
	mkdirSync(join(root, "h3"), { mode: 0o755 });
	await addKey(keyLine({ id: "d_ab12", key, program: ["g"] }), fresh);
	assert.deepEqual([statSync(fresh).mode & 0o777, statSync(join(root, "h3", ".ssh")).mode & 0o777], [0o600, 0o700]);
});
