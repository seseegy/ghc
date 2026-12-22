// Dimuat lebih dulu di proses griphub yang diuji (node --import): membelokkan alamat router ke server tiruan di
// MOCK_ORIGIN dan menolak alamat lain. Kode produk sendiri tidak punya cara mengganti alamat router.
// MOCK_BLOCKED mencatat setiap alamat lain yang dicoba, lewat fetch maupun soket langsung.
import { appendFileSync } from "node:fs";
import { Socket } from "node:net";

const { MOCK_ORIGIN, MOCK_BLOCKED } = process.env;
delete process.env.MOCK_ORIGIN;
delete process.env.MOCK_BLOCKED;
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
	if (!url.startsWith("https://griphubrouter.web.id/")) return Promise.reject(block(url));
	const to = url.replace("https://griphubrouter.web.id", MOCK_ORIGIN);
	return typeof input === "object" && "method" in input ? real(new Request(to, input), init) : real(to, init);
};
// pi memasang fetch miliknya sendiri saat mulai; yang itu pun harus lewat sini.
Object.defineProperty(globalThis, "fetch", { configurable: true, get: () => redirected, set: (f) => void (real = f) });
