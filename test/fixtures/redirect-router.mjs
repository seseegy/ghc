// Dimuat lebih dulu di proses griphub yang diuji (node --import): membelokkan alamat router ke server tiruan di
// MOCK_ORIGIN dan menolak alamat lain. Kode produk sendiri tidak punya cara mengganti alamat router.
import { appendFileSync } from "node:fs";

const { MOCK_ORIGIN, MOCK_BLOCKED } = process.env;
delete process.env.MOCK_ORIGIN;
delete process.env.MOCK_BLOCKED;
const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	if (url.startsWith("https://griphubrouter.web.id/")) {
		const to = url.replace("https://griphubrouter.web.id", MOCK_ORIGIN);
		return typeof input === "object" && "method" in input ? real(new Request(to, input), init) : real(to, init);
	}
	if (MOCK_BLOCKED) appendFileSync(MOCK_BLOCKED, `${url}\n`);
	return Promise.reject(new Error(`blocked in tests: ${url}`));
};
