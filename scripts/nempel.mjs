/**
 * Membuat data Nempel untuk app (Dart) dan CLI (TypeScript) dari nempel/bentuk.json. Semua gambar gerak untuk terminal
 * dihitung di sini, jadi griphub tinggal memilih gambar berikutnya. `--periksa` hanya membandingkan.
 */

import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const at = (p) => new URL(`../${p}`, import.meta.url);
const { bentuk } = JSON.parse(readFileSync(at("nempel/bentuk.json"), "utf8"));

/** Badan diwarnai dari biru di kiri atas ke ungu di kanan bawah. */
export function warnai(rows) {
	const xs = [], ys = [];
	rows.forEach((r, y) => [...r].forEach((c, x) => c === "B" && (xs.push(x), ys.push(y))));
	const [x0, y0, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(1, Math.max(...xs) - Math.min(...xs)), Math.max(1, Math.max(...ys) - Math.min(...ys))];
	return rows.map((r, y) => [...r].map((c, x) => (c === "B" ? "12345678"[Math.round((((x - x0) / w) * 0.72 + ((y - y0) / h) * 0.28) * 7)] : c)).join(""));
}

/** Sudut kiri atas kedua mata: kotak 2 x 2 putih dan hitam, atau hitam saja; mata terpejam hanya satu baris. */
export function mata(rows) {
	const out = [];
	const kotak = (x, y) => rows[y].slice(x, x + 2) + (rows[y + 1]?.slice(x, x + 2) ?? "..");
	for (let y = 0; y < rows.length; y++) for (let x = 0; x < 13; x++) if (["WPWW", "PWWW"].includes(kotak(x, y))) out.push([x, y]);
	if (!out.length) for (let y = 0; y < rows.length; y++) for (const x of [3, 9]) if (rows[y].slice(x, x + 2) === "PP" && !out.some(([a]) => a === x)) out.push([x, y]);
	return out.sort((a, b) => a[0] - b[0]);
}

const besar = Object.fromEntries(Object.entries(bentuk).map(([k, v]) => [k, warnai(v.piksel)]));

// --- terminal: baris kerja, 8 x 4 ------------------------------------------------------------------------------------

const KOSONG = "........";
const GENANGAN = warnai([KOSONG, KOSONG, "..WPPW..", "BBBBBBBB"]);
/** Separuh jalan ke genangan: puncaknya turun satu baris, matanya tetap utuh, dan badannya melebar di lantai. */
const lumer = (m) => warnai([KOSONG, m[0], m.find((r) => r.includes("W")) ?? m[1], "BBBBBBBB"]);
const mini = Object.fromEntries(Object.entries(bentuk).filter(([, v]) => v.mini).map(([k, v]) => [k, { diam: warnai(v.mini), lumer: k === "nempel" ? warnai([KOSONG, v.mini[0], v.mini[2], "BBBBBBBB"]) : lumer(v.mini) }]));

/** Cincin: warna berjalan di 20 kotak tepi, dengan mata di tengah. */
const TEPI = [];
for (let x = 0; x < 8; x++) TEPI.push([x, 0]);
for (let y = 1; y < 3; y++) TEPI.push([7, y]);
for (let x = 7; x >= 0; x--) TEPI.push([x, 3]);
for (let y = 2; y > 0; y--) TEPI.push([0, y]);
const PITA = "12345678GGTT........";
const pusar = TEPI.map((_, f) => {
	const g = [KOSONG, "..WPPW..", KOSONG, KOSONG].map((r) => [...r]);
	TEPI.forEach(([x, y], i) => (g[y][x] = PITA[(((f - i) % 20) + 20) % 20 === 0 ? 0 : (20 - ((((f - i) % 20) + 20) % 20)) % 20] ?? "."));
	return g.map((r) => r.join(""));
});

// --- terminal: layar pembuka, 14 x 12: piksel beterbangan lalu menempel ----------------------------------------------

const LAHIR = 8;
function lahir(rows) {
	const cells = [];
	rows.forEach((r, y) => [...r].forEach((c, x) => c !== "." && cells.push([x, y, c])));
	const mata = (x, y, c) => "WP".includes(c) && y >= 7 && y <= 8 && (x < 5 || x > 8);
	return Array.from({ length: LAHIR }, (_, f) => {
		const g = rows.map((r) => [...".".repeat(r.length)]);
		const t = (f + 1) / LAHIR;
		const put = ([x, y, c], i) => {
			// Acak tetapi tetap: hasil build harus selalu sama.
			const a = i * 2.39996;
			const jauh = mata(x, y, c) ? 0 : 7 * (1 - Math.min(1, Math.max(0, (t - ((i * 37) % 100) / 350) / 0.72))) ** 2;
			const [px, py] = [Math.round(x + Math.cos(a) * jauh), Math.round(y + Math.sin(a) * jauh)];
			if (g[py]?.[px] !== undefined) g[py][px] = c;
		};
		cells.filter(([x, y, c]) => !mata(x, y, c)).forEach(put);
		cells.filter(([x, y, c]) => mata(x, y, c)).forEach(put);
		return g.map((r) => r.join(""));
	});
}

const baris = (r) => `[${r.map((x) => JSON.stringify(x)).join(", ")}]`;
const kepala = "Dibuat oleh scripts/nempel.mjs dari nempel/bentuk.json. Jangan diubah di sini.";
const ts = `// ${kepala}

/** Baris kerja: bentuk diam, dan separuh jalannya ke genangan. */
export const MINI = {
${Object.entries(mini).map(([k, v]) => `\t${k}: { still: ${baris(v.diam)}, half: ${baris(v.lumer)} },`).join("\n")}
} as const;
export const PUDDLE: readonly string[] = ${baris(GENANGAN)};
/** Menunggu yang lamanya tidak diketahui. */
export const RING: readonly (readonly string[])[] = [
${pusar.map((f) => `\t${baris(f)},`).join("\n")}
];
/** Nempel besar muncul: pikselnya beterbangan lalu menempel. */
export const ARRIVE: readonly (readonly string[])[] = [
${lahir(besar.nempel).map((f) => `\t${baris(f)},`).join("\n")}
];
`;
const dart = `/// ${kepala}
library;

/// 14 x 12 piksel, satu huruf satu piksel, titik kosong. Warnanya di \`nempel_gerak.dart\`.
const bentukNempel = <String, List<String>>{
${Object.entries(besar).map(([k, v]) => `  // ${bentuk[k].untuk}\n  '${k}': [${v.map((x) => `'${x}'`).join(", ")}],`).join("\n")}
};

/// Sudut kiri atas mata kiri dan mata kanan: x, y, x, y.
const mataNempel = <String, List<int>>{
${Object.entries(besar).map(([k, v]) => `  '${k}': [${mata(v).flat().join(", ")}],`).join("\n")}
};
`;

// --- Android: frame Nempel untuk Hyper Island ------------------------------------------------------------------------

// RemoteViews tidak bisa melukis, jadi setiap frame menjadi vector drawable. Warna dan frame "data masuk" diambil dari
// berkas yang dipakai app, supaya island tidak pernah berbeda dari layar di dalamnya.
const baca = (p) => readFileSync(at(p), "utf8");
const gerak = baca("app/lib/rupa/nempel_gerak.dart");
const palet = (nama) => Object.fromEntries([...gerak.match(new RegExp(`const ${nama} = \\{([\\s\\S]*?)\\};`))[1].matchAll(/'(.)': 0xFF([0-9A-F]{6})/g)].map((m) => [m[1], `#${m[2]}`]));
const data = baca("app/lib/rupa/nempel_data.dart");
const gambar = [...data.slice(data.indexOf("const gambarNempel")).matchAll(/^  \[(.*)\],$/gm)].map((m) => m[1].match(/'[^']*'/g).map((x) => x.slice(1, -1)));
const app = baca("app/lib/rupa/nempel.dart");
const TANGKAP = app.match(/const _tangkap = \[([\d, ]+)\]/)[1].split(",").map(Number);
const TANYA = app.match(/const _tanya = \[(.*)\];/)[1].match(/'[^']*'/g).map((x) => x.slice(1, -1));
const rupa = baca("app/lib/rupa/rupa.dart");
const warnaTanya = (nama) => `#${rupa.match(new RegExp(`static const ${nama} = Warna\\(([\\s\\S]*?)\\);`))[1].match(/ tanya: Color\(0xFF([0-9A-F]{6})\)/)[1]}`;

/** Satu frame, 14 x 13 satuan: satu baris lebih tinggi dari gambarnya supaya bisa naik setengah piksel. */
function vektor(rows, warna, naik) {
	const jalur = new Map();
	rows.forEach((r, y) => {
		for (let x = 0; x < r.length; ) {
			let n = 1;
			while (r[x + n] === r[x]) n++;
			if (r[x] !== ".") jalur.set(warna[r[x]], `${jalur.get(warna[r[x]]) ?? ""}M${x},${y + 1 - naik}h${n}v1h-${n}z`);
			x += n;
		}
	});
	return `<?xml version="1.0" encoding="utf-8"?>
<!-- ${kepala} -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="56dp" android:height="52dp" android:viewportWidth="14" android:viewportHeight="13">
${[...jalur].map(([c, d]) => `    <path android:fillColor="${c}" android:pathData="${d}"/>`).join("\n")}
</vector>
`;
}

const RES = "app/android/app/src/main/res/drawable";
const drawable = {};
for (const [tema, nama, w] of [["malam", "_malam", "malam"], ["siang", "_siang", "siang"]]) {
	const warna = palet(`_${tema}`);
	const tanya = { ...warna, T: warnaTanya(w) };
	const set = Object.fromEntries(["awan", "pembesar", "kertas", "pensil", "gir", "jam", "centang", "colokan"].map((k) => [k, [[besar[k], 0], [besar[k], 0.5]]]));
	set.kerja = TANGKAP.map((i) => [gambar[i], 0]);
	set.tanya = [[TANYA, 0], [TANYA, 1]];
	for (const [k, frame] of Object.entries(set)) {
		frame.forEach(([rows, naik], i) => (drawable[`${RES}/pulau_${k}_${i}${nama}.xml`] = vektor(rows, k === "tanya" ? tanya : warna, naik)));
	}
}

// Rel dengan komet yang mengalir: tanda bahwa kerjaannya masih jalan.
const warnaRupa = (tema, nama) => `#${rupa.match(new RegExp(`static const ${tema} = Warna\\(([\\s\\S]*?)\\);`))[1].match(new RegExp(` ${nama}: Color\\(0xFF([0-9A-F]{6})\\)`))[1]}`;
const REL = 12;
for (const tema of ["malam", "siang"]) {
	const [garis, aksi] = [warnaRupa(tema, "garis"), warnaRupa(tema, "aksi")];
	for (let i = 0; i < REL; i++) {
		const x = Math.round((i * 132) / REL) - 12;
		const kotak = (dx, w, a) => {
			const [dari, ke] = [Math.max(0, x + dx), Math.min(120, x + dx + w)];
			return ke > dari ? `\n    <path android:fillColor="${aksi}" android:fillAlpha="${a}" android:pathData="M${dari},0h${ke - dari}v3h-${ke - dari}z"/>` : "";
		};
		drawable[`${RES}/pulau_rel_${i}_${tema}.xml`] = `<?xml version="1.0" encoding="utf-8"?>
<!-- ${kepala} -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="120dp" android:height="3dp" android:viewportWidth="120" android:viewportHeight="3">
    <path android:fillColor="${garis}" android:pathData="M0,1h120v1h-120z"/>${kotak(0, 3, 0.25)}${kotak(4, 3, 0.6)}${kotak(8, 4, 1)}
</vector>
`;
	}
}

const bentukPulau = [...new Set(Object.keys(drawable).map((p) => p.match(/pulau_([a-z]+)_/)[1]))].filter((k) => k !== "rel");
const frameKotlin = (k, tema) => `intArrayOf(${Object.keys(drawable).filter((p) => p.match(new RegExp(`/pulau_${k}_\\d+_${tema}\\.xml$`))).map((p) => `R.drawable.${p.split("/").pop().slice(0, -4)}`).join(", ")})`;
const kotlin = `// ${kepala}
package id.griphub.code

/** Frame animasi Hyper Island, per bentuk: tema terang lalu gelap. */
object PulauGambar {
    val nempel = mapOf(
${bentukPulau.map((k) => `        "${k}" to (${frameKotlin(k, "siang")} to ${frameKotlin(k, "malam")}),`).join("\n")}
    )
    val rel = ${frameKotlin("rel", "siang")} to ${frameKotlin("rel", "malam")}
}
`;

const files = { "app/android/app/src/main/kotlin/id/griphub/code/PulauGambar.kt": kotlin, "packages/cli/src/ui/nempel-bentuk.ts": ts, "app/lib/rupa/nempel_bentuk.dart": dart, ...drawable };
const beda = Object.entries(files).filter(([p, isi]) => {
	try {
		return readFileSync(at(p), "utf8") !== isi;
	} catch {
		return true;
	}
});
if (process.argv.includes("--periksa")) {
	if (beda.length) console.error(`Belum sama dengan nempel/bentuk.json: ${beda.map(([p]) => p).join(", ")}. Jalankan: npm run nempel`);
	process.exitCode = beda.length ? 1 : 0;
} else {
	// Frame yang tidak dibuat lagi ikut dibuang.
	for (const f of readdirSync(at(RES))) if (/^pulau_[a-z]+_\d+_(malam|siang)\.xml$/.test(f) && !(`${RES}/${f}` in files)) rmSync(at(`${RES}/${f}`));
	for (const [p, isi] of beda) writeFileSync(at(p), isi);
}
