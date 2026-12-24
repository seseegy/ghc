/** Hitungan pairing, tautannya, kode QR-nya, dan pemilihan alamat (potongan 1.12). */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { commitment, fingerprint, fourWords, isAddress, KATA_PAIRING, makeLink, readLink, readPhone } from "@griphub-code/link/hp";
import { fromSession, isInternal, parseAddress, publicIp, showAddress } from "../src/alamat.ts";
import { deviceName } from "../src/pairing.ts";
import { makeQr } from "../src/qr.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

test("daftar katanya tetap: 2.048 kata berbeda, dan urutannya tidak pernah berubah", () => {
	assert.equal(KATA_PAIRING.length, 2_048);
	assert.equal(new Set(KATA_PAIRING).size, 2_048);
	assert.ok(KATA_PAIRING.every((w) => /^[a-z]{3,8}$/.test(w)));
	assert.equal(sha(KATA_PAIRING.join(" ")), "794ee9dd74b410bed96b3efb8554c87e549441c4a9b9f86cf9fddd6694860a41");
});

test("contoh hitungan untuk app: ikatan dan empat kata", () => {
	const phone = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBA==";
	const base = { host: `ssh-ed25519 ${"A".repeat(43)}`, once: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA==", phone, noncePhone: "11".repeat(32), nonceServer: "22".repeat(32) };
	assert.equal(commitment(base.noncePhone, phone), "a0e2f8b5a21d8b4d3f7a266e08c8858d5a359912b5c4d83d4521d264a4458202");
	assert.deepEqual(fourWords(base), "cicil sanggar tapak sabit".split(" "));
	// Mengganti satu bahan apa pun mengganti katanya.
	const other = { host: `ssh-ed25519 ${"B".repeat(43)}`, once: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIQ==", phone: phone.replace("BBBA", "BBBB"), noncePhone: "12".repeat(32), nonceServer: "23".repeat(32) };
	for (const k of Object.keys(base) as (keyof typeof base)[]) assert.notDeepEqual(fourWords({ ...base, [k]: other[k] }), fourWords(base), k);
	// Bagian yang digeser ke tetangganya tidak menghasilkan kata yang sama.
	assert.notDeepEqual(fourWords({ ...base, noncePhone: base.nonceServer, nonceServer: base.noncePhone }), fourWords(base));
	assert.equal(fingerprint(Buffer.from("x").toString("base64")).length, 43);
});

test("tautan: bolak-balik utuh, tahan baris yang terpotong, dan yang aneh ditolak", () => {
	const t = { address: "203.0.113.10", port: 2222, user: "budi.s", hostType: "ssh-ed25519", hostPrint: `${"a+/".repeat(14)}b`, name: "VPS & rumah=1 ✓", until: 1_798_160_000, seed: Buffer.alloc(32, 251) };
	const link = makeLink(t);
	assert.match(link, /^griphub-code:\/\/sambung\?[\w.%&=~!*'()-]+$/);
	assert.deepEqual(readLink(link), t);
	assert.deepEqual(readLink(`  ${link.slice(0, 60)}\r\n${link.slice(60)}\n`), t);
	assert.deepEqual(readLink(makeLink({ ...t, address: "2001:db8::5" }))!.address, "2001:db8::5");
	for (const bad of [
		"", "https://contoh.id/", link.slice(0, -40), link.replace("v=1", "v=2"), link.replace("p=2222", "p=0"), link.replace("p=2222", "p=70000"), `${link}&a=203.0.113.99`, link.replace("a=203.0.113.10", "a=-oProxyCommand"),
		link.replace("u=budi.s", "u=-l"), link.replace("u=budi.s", "u=a%40b"), link.replace("h=ssh-ed25519", "h=ssh-dss"), link.replace(/k=[^&]+/, "k=AAAA"),
	]) assert.equal(readLink(bad), null, bad);
	assert.ok(!isAddress("a b") && !isAddress("a/b") && !isAddress("") && isAddress("vps.contoh.id"));
});

test("kode QR semua ukuran sama dengan yang sudah dibaca pemindai", () => {
	// Dibandingkan dengan pustaka QR lain dan dibaca ZXing pada 24 Desember 2026: 44 kode, versi 1 sampai 20, semuanya sama.
	const sizes = [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858];
	const all = sizes.map((n) => makeQr("griphub-code://sambung?".repeat(40).slice(0, n)));
	assert.deepEqual(all.map((m) => (m.length - 17) / 4), sizes.map((_, i) => i + 1));
	assert.equal(sha(all.map((m) => m.flat().map(Number).join("")).join("\n")), "18d72aec3a7f9a0f14ec98523d8ed0052493df2c34d7e87e22bbb37464962c25");
	assert.throws(() => makeQr("x".repeat(859)));
});

test("alamat: yang internal dikenali, dan yang diketik dibaca dengan portnya", () => {
	for (const a of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "192.168.1.5", "172.16.0.1", "172.31.255.255", "100.64.0.1", "100.127.1.1", "0.0.0.0", "::1", "fe80::1%eth0", "fd00::1", "::ffff:10.0.0.1", "localhost", "vps", "vps.local"]) assert.ok(isInternal(a), a);
	for (const a of ["203.0.113.10", "8.8.8.8", "172.32.0.1", "100.128.0.1", "11.0.0.1", "192.169.0.1", "2001:db8::1", "2606:4700::1111", "::ffff:8.8.8.8", "vps.contoh.id"]) assert.ok(!isInternal(a), a);
	assert.deepEqual(parseAddress("vps.contoh.id", 22), { address: "vps.contoh.id", port: 22 });
	assert.deepEqual(parseAddress(" 203.0.113.10:2222 ", 22), { address: "203.0.113.10", port: 2222 });
	assert.deepEqual(parseAddress("[2001:db8::5]:2200", 22), { address: "2001:db8::5", port: 2200 });
	assert.deepEqual(parseAddress("2001:db8::5", 22), { address: "2001:db8::5", port: 22 });
	for (const bad of ["", "a b", "300.1.1.1", "1.2.3", "x:0", "x:99999", "-oProxyCommand=x", "x:22:33", "a@b"]) assert.equal(parseAddress(bad, 22), null, bad);
	assert.equal(showAddress({ address: "2001:db8::5", port: 22 }), "[2001:db8::5]:22");
	assert.deepEqual(fromSession({ SSH_CONNECTION: "198.51.100.7 51234 203.0.113.10 2222" }), { address: "203.0.113.10", port: 2222 });
	assert.equal(fromSession({}), null);
	assert.equal(fromSession({ SSH_CONNECTION: "ngawur" }), null);
});

test("IP publik: yang pertama gagal atau ngawur dilewati, dan alamat internal tidak dipercaya", async () => {
	let body = "";
	const s = createServer((_, r) => (body === "putus" ? r.destroy() : r.end(body))).listen(0, "127.0.0.1");
	await new Promise((r) => s.once("listening", r));
	const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
	const good = createServer((_, r) => r.end("203.0.113.77\n")).listen(0, "127.0.0.1");
	await new Promise((r) => good.once("listening", r));
	const second = `http://127.0.0.1:${(good.address() as AddressInfo).port}`;
	for (body of ["putus", "<html>masuk dulu</html>", "10.0.0.5", ""]) {
		assert.equal(await publicIp([url, second]), "203.0.113.77");
		assert.equal(await publicIp([url]), null, body);
	}
	s.close();
	good.close();
});

test("nama HP bersih dari kode terminal, pendek, dan tidak kembar", () => {
	assert.equal(deviceName("Xiaomi\x1b[2J\u202e 13\r\n T "), "Xiaomi[2J 13 T");
	assert.equal(deviceName("\u200b\n"), "HP");
	assert.equal(deviceName("a".repeat(200)).length, 40);
	assert.equal(deviceName("Pixel", ["pixel", "Pixel 2"]), "Pixel 3");
});

test("bentuk pesan pairing diperiksa ketat", () => {
	const ok = { t: "pair.hello", id: 1, v: 1, app: "0.1.0", lang: "id", name: "HP", commit: "a".repeat(64) };
	assert.equal(readPhone(JSON.stringify(ok)).t, "pair.hello");
	for (const bad of [{ ...ok, commit: "A".repeat(64) }, { ...ok, commit: "a" }, { t: "pair.reveal", id: 1, nonce: "a".repeat(63), key: "x" }, { t: "pair.same", id: 1, ok: "true" }, { t: "pair.start", id: 1, host: "ssh-ed25519 x\ny" }]) assert.throws(() => readPhone(JSON.stringify(bad)));
});
