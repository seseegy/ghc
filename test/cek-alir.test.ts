import assert from "node:assert/strict";
import { test } from "node:test";
import { alir } from "../scripts/cek-alir/alir.ts";
import { MOCK_KEY, MockRouter } from "./fixtures/mock-router.ts";

/** Router tiruan yang mengirim perlahan; [tahan] meniru perantara yang mengumpulkan seluruh jawaban dulu. */
async function go(tahan: boolean, ya = true, lebih: object = {}) {
	const mock = await new MockRouter({ reply: () => ({ text: "kata ".repeat(300), thinking: "langkah ".repeat(20), paceMs: 25, ...lebih }) } as any).start();
	const lines: string[] = [];
	const f = (async (...a: Parameters<typeof fetch>) => {
		const res = await mock.fetch(...a);
		if (!tahan || a[1]?.method !== "POST") return res;
		return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
	}) as typeof fetch;
	try {
		const code = await alir({ key: MOCK_KEY, node: "uji" }, { print: (l) => lines.push(l), confirm: async () => ya, fetch: f });
		return { code, text: lines.join("\n"), mock };
	} finally {
		await mock.stop();
	}
}

test("aliran yang utuh dan yang ditahan perantara dibedakan, tanpa membocorkan kunci atau isi", async () => {
	const [a, b] = await Promise.all([go(false), go(true)]);
	assert.equal(a.code, 0);
	assert.equal((a.text.match(/Hasil: MENGALIR/g) ?? []).length, 4, a.text);
	assert.equal((b.text.match(/Hasil: DATANG SEKALIGUS/g) ?? []).length, 4, b.text);
	for (const x of [a, b]) {
		assert.ok(!x.text.includes(MOCK_KEY));
		assert.ok(!x.text.includes("kata kata"));
	}
	assert.match(a.text, /Letak: \d+ cocok, 0 salah, 0 hilang/);
	const kirim = a.mock.calls.filter((c) => c.path.startsWith("/v1/") && c.body);
	assert.equal(kirim.length, 4);
});

test("tanpa persetujuan tidak ada permintaan yang memakai kredit", async () => {
	const x = await go(false, false);
	assert.equal(x.code, 0);
	assert.match(x.text, /Biaya paling banyak/);
	assert.equal(x.mock.calls.filter((c) => c.body).length, 0);
});

test("potongan yang nomor letaknya salah atau hilang dihitung", async () => {
	const [salah, hilang] = await Promise.all([go(false, true, { indeks: "nol" }), go(false, true, { indeks: "hilang" })]);
	assert.match(salah.text, /Letak: 1 cocok, 125 salah, 0 hilang/);
	assert.match(hilang.text, /Letak: 0 cocok, 0 salah, 126 hilang/);
});
