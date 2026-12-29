// Dimuat lebih dulu di proses griphub yang diuji (node --import): membelokkan alamat router ke server tiruan di
// MOCK_ORIGIN dan menolak alamat lain. Alamat khusus (GRIPHUB_BASE_URL) boleh menunjuk ke MOCK_ORIGIN yang sama.
// MOCK_BLOCKED mencatat setiap alamat lain yang dicoba, lewat fetch maupun soket langsung.
import dns from "node:dns/promises";
import { appendFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { Socket } from "node:net";

const { MOCK_ORIGIN, MOCK_BLOCKED, MOCK_SHIFT } = process.env;
// Jam mesin yang digeser, untuk yang bergantung pada hari.
if (MOCK_SHIFT) {
	const now = Date.now.bind(Date);
	const later = () => now() + Number(MOCK_SHIFT);
	globalThis.Date = new Proxy(Date, { construct: (d, a, n) => Reflect.construct(d, a.length ? a : [later()], n), get: (d, k) => (k === "now" ? later : Reflect.get(d, k)) });
}
// Layanan menjalankan proses chat sendiri, yang juga harus dibelokkan.
if (!process.env.MOCK_KEEP) {
	delete process.env.MOCK_ORIGIN;
	delete process.env.MOCK_BLOCKED;
}
const port = Number(new URL(MOCK_ORIGIN).port);
const block = (what) => {
	if (MOCK_BLOCKED) appendFileSync(MOCK_BLOCKED, `${what}\n`);
	return new Error(`blocked in tests: ${what}`);
};

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
	const o = Array.isArray(args[0]) ? args[0][0] : args[0];
	if (o && typeof o === "object" && !o.path && Number(o.port) !== port) {
		process.nextTick(() => this.destroy(block(`${o.host ?? "localhost"}:${o.port}`)));
		return this;
	}
	return connect.apply(this, args);
};

let real = globalThis.fetch;
const redirected = (input, init) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	if (!url.startsWith("https://griphubrouter.web.id/") && !url.startsWith(`${MOCK_ORIGIN}/`)) return Promise.reject(block(url));
	const to = url.replace("https://griphubrouter.web.id", MOCK_ORIGIN);
	return typeof input === "object" && "method" in input ? real(new Request(to, input), init) : real(to, init);
};
// pi memasang fetch miliknya sendiri saat mulai; yang itu pun harus lewat sini.
Object.defineProperty(globalThis, "fetch", { configurable: true, get: () => redirected, set: (f) => void (real = f) });

// Halaman web tiruan: `https://situs.example.com/a` dijawab router tiruan di `/web/situs.example.com/a`. Alamat yang akan
// dipakai soketnya tetap dicatat, supaya tes bisa memastikan alamat internal tidak pernah dihubungi.
dns.lookup = async (host) => {
	if (/^(?:dalam|jahat)\./.test(host)) return [{ address: "10.0.0.7", family: 4 }];
	if (/(?:^|\.)(?:com|org|dev|id)$/.test(host)) return [{ address: "93.184.216.34", family: 4 }];
	throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
};
https.request = (url, o, cb) => http.request({ host: "127.0.0.1", port, path: `/web/${url.hostname}${url.pathname}${url.search}`, headers: o.headers, signal: o.signal }, cb);
syncBuiltinESMExports();
