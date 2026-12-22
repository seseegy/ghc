/** Blok kode, daftar tugas, dan tabel lebar di jawaban agent. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { highlight } from "../packages/cli/src/ui/highlight.ts";
import { codeLines, makeMarkdown } from "../packages/cli/src/ui/markdown.ts";
import { makeStyle } from "../packages/cli/src/ui/style.ts";

const color = makeStyle({ depth: 24, appearance: "dark", unicode: true, animate: false });
const plain = makeStyle({ depth: 0, appearance: "dark", unicode: false, animate: false, bare: true });
const strip = (x: string) => x.replace(/\x1b\[[\d;]*m/g, "");
const draw = (text: string, width = 60, s = color) => makeMarkdown(text, s).render(width).map((l) => strip(l).trimEnd());

test("blok kode tampil tanpa pagar; nama bahasa hanya bila ada artinya", () => {
	assert.deepEqual(draw("```text\nA\n  B\n```\n\nlalu\n\n```kotlin\nval x = 1\n```"), ["A", "  B", "", "lalu", "", "kotlin", "val x = 1"]);
	assert.deepEqual(draw("```\nA\n```"), ["A"]);
	assert.deepEqual(draw("~~~js title=\"a.js\"\na()\n~~~"), ["js", "a()"]);
	// Di dalam daftar dan kutipan juga.
	assert.doesNotMatch(draw("- satu\n\n  ```js\n  a()\n  ```\n\n> ```sh\n> ls\n> ```").join("\n"), /```/);
	// Tanpa warna, blok dibedakan dengan jarak tepi.
	assert.deepEqual(draw("```js\na()\n```", 60, plain), ["  js", "  a()"]);
});

test("setiap potongan yang mengalir bisa digambar, dan pagar tidak pernah berkedip", () => {
	const text = "Ini:\n\n```ts\nconst a = `x${1}`; /* belum\nselesai */\n```\n\n- [x] satu\n- [ ] dua\n";
	const md = makeMarkdown("", color);
	for (let i = 1; i <= text.length; i++) {
		md.setText(text.slice(0, i));
		const now = md.render(40).map(strip).join("\n");
		// Pagar pembuka yang baru sebagian belum bisa dikenali sebagai blok kode.
		if (i > text.indexOf("ts\n") + 2) assert.doesNotMatch(now, /```/, JSON.stringify(text.slice(0, i)));
	}
});

test("baris kode yang panjang dilanjutkan di bawahnya tanpa kehilangan satu huruf pun", () => {
	const code = `const s = "${"kata  ganda 日本 👩‍💻 ".repeat(12)}"; // akhir`;
	for (const width of [20, 37, 86]) for (const s of [color, plain]) {
		const rows = codeLines(code, "js", width, s).slice(1).map(strip);
		for (const r of rows) assert.ok(visibleWidth(r) <= width, `${width}: ${r}`);
		const indent = s === plain ? 2 : 0;
		assert.equal(rows.map((r) => r.slice(indent)).join("").replace(/\s/g, ""), code.replace(/\s/g, ""));
		if (indent) assert.equal(rows.map((r) => r.slice(indent)).join(""), code);
	}
});

test("daftar tugas memakai kotak, dan tanpa Unicode tetap terbaca", () => {
	const text = "- [x] sudah\n- [ ] belum\n- biasa\n\n1. [ ] bernomor";
	assert.deepEqual(draw(text), ["✓ sudah", "□ belum", "- biasa", "", "1. □ bernomor"]);
	assert.deepEqual(draw(text, 60, plain), ["[x] sudah", "[ ] belum", "- biasa", "", "1. [ ] bernomor"]);
});

test("tabel yang terlalu lebar menjadi catatan per baris; yang muat tetap tabel", () => {
	const table = "| Berkas | Fungsi | Catatan | Ukuran |\n|---|---|---|---|\n| app/src/main.kt | Titik masuk aplikasi | Memuat semua layar | 12 kB |\n| b.kt | - | - | 1 kB |";
	assert.match(draw(table, 100).join("\n"), /│ app\/src\/main\.kt │/);
	const small = draw(table, 42);
	assert.deepEqual(small.slice(0, 5), ["Berkas: app/src/main.kt", "  Fungsi: Titik masuk aplikasi", "  Catatan: Memuat semua layar", "  Ukuran: 12 kB", ""]);
	for (const l of small) assert.ok(visibleWidth(l) <= 42);
});

test("pewarnaan tidak pernah mengubah isi kode, juga yang belum lengkap", () => {
	const samples: Record<string, string> = {
		js: "const a = `x${b}`; // c\nfoo(0x1F, 'it\\'s') /* d",
		python: "def f(x):\n    \"\"\"doc\n    # bukan komentar\n    \"\"\"\n    return x  # ya",
		sh: "for i in $(ls); do echo \"$i\" --flag; done # x",
		sql: "SELECT * FROM t WHERE a = 'b' -- c",
		html: "<div class=\"a\"><!-- b --></div>",
		css: ".a { color: #fff; } /* x */",
		json: "{\"a\": [1, true, null]}",
		diff: "@@ -1 +1 @@\n-a\n+b\n--- x\n",
		asing: "apa saja {}",
	};
	for (const [lang, code] of Object.entries(samples)) for (let i = 0; i <= code.length; i++) assert.equal(highlight(code.slice(0, i), lang).map(([x]) => x).join(""), code.slice(0, i), lang);
	const paint = (code: string, lang: string) => Object.fromEntries(highlight(code, lang).filter(([, p]) => p !== "plain"));
	assert.deepEqual(paint("fun main() { return 1 } // x", "kotlin"), { fun: "keyword", main: "call", return: "keyword", "1": "number", "// x": "comment" });
	assert.equal(paint("def f(): # x", "py")["# x"], "comment");
	assert.equal(paint("select 1", "sql").select, "keyword");
	// Kode besar tetap cepat, karena digambar ulang selagi mengalir.
	const began = performance.now();
	highlight("const x = 'a'; // b\n".repeat(1_900), "ts");
	assert.ok(performance.now() - began < 500);
});
