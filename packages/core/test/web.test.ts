import assert from "node:assert/strict";
import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { checkUrl, fetchPage, htmlToText, isPrivateAddress, pageText, sitesIn, type WebError, type WebNet } from "../src/index.ts";

const why = (raw: string, known?: string[]) => {
	try {
		checkUrl(raw, known);
		return "ok";
	} catch (e) {
		return (e as WebError).problem;
	}
};

test("alamat internal ditolak dalam semua ejaan", () => {
	for (const h of ["127.0.0.1", "127.1", "0x7f.1", "2130706433", "0177.0.0.1", "10.0.0.5", "172.16.3.4", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "[::1]", "[::]", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "[fe80::1]", "[fc00::1]", "[fd12:3456::1]", "[64:ff9b::a00:1]", "[2002:7f00:1::]", "[2001:db8::1]", "[ff02::1]", "localhost", "localhost.", "router", "nas.local", "db.internal", "a.localhost", "x.home.arpa"]) assert.equal(why(`https://${h}/`), "private", h);
	for (const h of ["example.com", "8.8.8.8", "172.32.0.1", "[2606:4700::1111]", "localhost.example.com", "internal.example.com"]) assert.equal(why(`https://${h}/`), "ok", h);
	assert.equal(isPrivateAddress("bukan ip"), true);
	assert.equal(isPrivateAddress("fe80::1%eth0"), true);
});

test("skema, kredensial, port, panjang, dan rahasia di alamat", () => {
	const key = `sk-${"a1B2c3D4".repeat(5)}`;
	const gh = `ghp_${"a1B2".repeat(9)}`;
	assert.deepEqual(
		["http://example.com", "file:///etc/passwd", "ftp://example.com", "https://u:p@example.com", "https://example.com:8443/", "bukan alamat", `https://example.com/?q=${"a".repeat(2_000)}`, `https://example.com/?k=${gh}`, `https://example.com/${encodeURIComponent(encodeURIComponent(gh))}`, `https://${key.toLowerCase().slice(0, 30)}.example.com/`, "https://example.com/?api_key=k3yRahasia12345"].map((u) => why(u)),
		["scheme", "scheme", "scheme", "credentials", "port", "invalid", "long", "secret", "secret", "secret", "secret"],
	);
	assert.equal(why("https://example.com/?x=kunciku-sendiri", ["kunciku-sendiri"]), "secret");
	assert.equal(why("https://example.com/docs/token-auth?page=2&sort=api_key"), "ok");
	assert.deepEqual(sitesIn("lihat https://www.Example.com/a, (http://b.example.org/x). dan example.net"), ["example.com", "b.example.org"]);
});

let server: Server;
let net: WebNet;
const asked: string[] = [];
const hosts: Record<string, string[]> = { "a.example.com": ["93.184.216.34"], "www.a.example.com": ["93.184.216.34"], "jahat.example.com": ["93.184.216.34", "10.0.0.1"], "b.example.com": ["93.184.216.35"] };
const pages: Record<string, [status: number, headers: Record<string, string>, body: string | Buffer]> = {
	"/": [200, { "content-type": "text/html; charset=utf-8" }, "<title>Judul</title><p>Halo é</p>"],
	"/gzip": [200, { "content-type": "text/plain", "content-encoding": "gzip" }, gzipSync("mampat")],
	"/br": [200, { "content-type": "text/plain", "content-encoding": "br" }, brotliCompressSync("mampat")],
	"/bom": [200, { "content-type": "text/plain", "content-encoding": "gzip" }, gzipSync(Buffer.alloc(8 * 1024 * 1024, 65))],
	"/pdf": [200, { "content-type": "application/pdf" }, "%PDF"],
	"/nul": [200, { "content-type": "text/plain" }, Buffer.from([65, 0, 66])],
	"/latin": [200, { "content-type": "text/html; charset=iso-8859-1" }, Buffer.from("<p>caf\xe9</p>", "latin1")],
	"/404": [404, {}, "x"],
	"/ke-www": [302, { location: "https://www.a.example.com/" }, ""],
	"/ke-lain": [302, { location: "https://b.example.com/x" }, ""],
	"/ke-dalam": [302, { location: "https://169.254.169.254/latest" }, ""],
	"/ke-http": [302, { location: "http://a.example.com/" }, ""],
	"/ke-file": [302, { location: "file:///etc/passwd" }, ""],
	"/putar": [302, { location: "/putar" }, ""],
	"/json": [200, { "content-type": "application/vnd.api+json" }, '{"a":1}'],
};
before(async () => {
	server = createServer((req, res) => {
		asked.push(`${req.headers.host}${req.url}`);
		if (req.url === "/diam") return;
		const [status, headers, body] = pages[req.url!] ?? [404, {}, ""];
		res.writeHead(status, headers).end(body);
	});
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const port = (server.address() as AddressInfo).port;
	net = {
		resolve: async (h) => {
			if (!hosts[h]) throw new Error("ENOTFOUND");
			return hosts[h]!.map((address) => ({ address, family: 4 }));
		},
		// Soketnya dibelokkan ke server uji, tetapi alamat yang akan dipakai tetap diperiksa di sini.
		request: ((url: URL, o: any, cb: any) => {
			o.lookup(url.hostname, {}, (_e: unknown, address: string) => assert.equal(isPrivateAddress(address), false));
			return httpRequest({ host: "127.0.0.1", port, path: url.pathname + url.search, headers: { ...o.headers, host: url.host }, signal: o.signal }, cb);
		}) as any,
	};
});
after(() => {
	server.closeAllConnections();
	server.close();
});

test("mengambil halaman: kemasan, huruf, jenis, ukuran, dan status", async () => {
	const get = async (path: string, host = "a.example.com") => {
		const p = await fetchPage(`https://${host}${path}`, { net, timeoutMs: 500 });
		return p.kind === "page" ? pageText(p).text : `→ ${p.to}`;
	};
	const bad = (path: string, host?: string) => get(path, host).then((x) => `ok: ${x}`, (e: WebError) => e.problem);
	assert.equal(await get("/"), "Halo é");
	assert.equal(await get("/gzip"), "mampat");
	assert.equal(await get("/br"), "mampat");
	assert.equal(await get("/latin"), "café");
	assert.equal(await get("/json"), '{"a":1}');
	assert.deepEqual(await Promise.all(["/bom", "/pdf", "/nul", "/404", "/putar", "/diam"].map((p) => bad(p))), ["size", "type", "type", "status", "redirects", "timeout"]);
	assert.equal(await bad("/", "tidak-ada.example.com"), "dns");
});

test("jaringan internal ditolak di nama dan di setiap pengalihan", async () => {
	const problem = (u: string) => fetchPage(u, { net }).then((p) => (p.kind === "moved" ? `pindah ${p.to}` : "ok"), (e: WebError) => e.problem);
	asked.length = 0;
	assert.equal(await problem("https://jahat.example.com/"), "private");
	assert.equal(asked.length, 0);
	assert.deepEqual([await problem("https://a.example.com/ke-dalam"), await problem("https://a.example.com/ke-http"), await problem("https://a.example.com/ke-file")], ["private", "scheme", "scheme"]);
	assert.equal(await problem("https://a.example.com/ke-www"), "ok");
	assert.equal(await problem("https://a.example.com/ke-lain"), "pindah https://b.example.com/x");
	assert.ok(!asked.some((a) => a.startsWith("b.example.com")));
	const stop = new AbortController();
	const run = fetchPage("https://a.example.com/diam", { net, signal: stop.signal }).catch((e: WebError) => e.problem);
	setTimeout(() => stop.abort(), 30);
	assert.equal(await run, "aborted");
});

test("HTML menjadi teks: judul, tautan, daftar, kode, dan isi yang dibuang", () => {
	const r = htmlToText(
		`<!doctype html><html><head><title>A &amp; B</title><style>p{}</style></head><body><nav><a href="/x">menu</a></nav><!-- rahasia --><h1>Mulai</h1><p>Satu   dua<br>tiga &lt;b&gt; &#39;x&#x27;</p><ul><li>a</li><li><a href="/doc?a=1&amp;b=2">Dok <b>umen</b></a></li></ul><pre>  let x = 1;\n  if (a < b) {}</pre><script>alert("</p>")</script><a href="javascript:alert(1)">klik</a><a title="a > b" href='https://lain.example/'>lain</a><img alt="diagram"></body>`,
		"https://a.example.com/dir/",
	);
	assert.equal(r.title, "A & B");
	for (const s of ["# Mulai", "Satu dua\ntiga <b> 'x'", "- a\n- [Dok umen](https://a.example.com/doc?a=1&b=2)", "  let x = 1;\n  if (a < b) {}", "klik", "[lain](https://lain.example/)", "[gambar: diagram]"]) assert.ok(r.text.includes(s), `${s}\n---\n${r.text}`);
	for (const s of ["menu", "rahasia", "alert", "p{}", "javascript"]) assert.ok(!r.text.includes(s), s);
	// Masukan yang sengaja rusak tetap selesai cepat.
	const began = performance.now();
	for (const s of ["<".repeat(300_000), "<a ".repeat(100_000), "<!--".repeat(100_000), "<script>".repeat(60_000), "&".repeat(300_000), "<nav>".repeat(60_000), `<a href="${"x".repeat(300_000)}`]) htmlToText(s, "https://a.example.com/");
	assert.ok(performance.now() - began < 5_000, String(performance.now() - began));
});
