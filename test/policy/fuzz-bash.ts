/**
 * Membandingkan pengurai dengan bash asli: skrip acak dijalankan bash di folder kosong tanpa PATH, dan setiap perintah
 * yang benar-benar dijalankan harus ada di perkiraan pengurai. Pengurai boleh menyerah (hasilnya: ditanyakan), tetapi
 * tidak boleh keliru.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze } from "../../packages/core/src/policy/analyze.ts";
import { expandGlob, hasGlob, plainGlob } from "../../packages/core/src/policy/paths.ts";

/** Setiap perintah yang tidak ditemukan dicatat dengan argumennya; tanpa PATH, itu berarti semuanya. */
const SPY = String.raw`command_not_found_handle(){ local a r=$'\1'; for a in "$@"; do r+="$a"$'\2'; done; printf '%s' "$r" >&9; return $(( RANDOM % 2 )); }`;

function random(seed: number) {
	let s = seed >>> 0;
	return (n: number) => {
		s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
		let t = Math.imul(s ^ (s >>> 13), 0x297a2d39);
		t ^= t >>> 16;
		return (t >>> 0) % n;
	};
}

const SOUP = ["a", "b", "x", " ", " ", " ", "'", '"', "\\", "$", "{", "}", ",", ".", "*", "?", "[", "]", "~", "(", ")", ";", "&", "|", "\n", "#", "=", "!", "`", "$X", "${X}", "$(", "$((", "))", "1", "..", "-", "<", ">", "^", ":", "@", "%", "+", "X=", "\t"];
const WORDS = ["a", "b", "x", "'a b'", '"a $X"', "$X", "${X}", '"$X"', "{a,b}", "{a,b}x", "x{1..3}", "\\ a", "a\\\nb", "$'a\\tb'", "$'\\x61'", "*", "?", "[ab]", '"*"', ".*", "$(a)", '"$(a b)"', "`b`", "`a \\`b\\``", "$((1+2))", "${X:-b}", "${Y:-a b}", '"${Y:-$(x)}"', "${#X}", "a'b'\"x\"", "''", '""', "a#b", "=", "a=b", "{a,'b c'}", "{a,{b,x}}", "{a}", "a{,b}", "$Y", "<(a)", "\\$X", "'$X'", '"\\$X"', '"a\\b"', '"\\\\"', "a\\*", "-a", "--", "!", "${X%a}", "\\\\", '$"a"', "{x,$X}"];
const LINKS = [" ", " ", " ", " ", "; ", " && ", " || ", " | ", "\n", " & ", " > a ", " 2>&1 ", " # a\n", " 2>/dev/null ", ";\n"];
const WHOLE: ((w: () => string) => string)[] = [
	(w) => `X=${w()}; a $X "$X"`,
	(w) => `X=${w()} a ${w()}`,
	(w) => `for f in ${w()} ${w()}; do b $f "$f"; done`,
	(w) => `if a ${w()}; then b ${w()}; else x ${w()}; fi`,
	(w) => `(a ${w()}; b) | x ${w()}`,
	(w) => `{ a ${w()}; b ${w()}; } && x`,
	(w) => `a <<EOF ${w()}\n${w()} $(b)\nEOF\nx ${w()}`,
	(w) => `a <<'EOF'\n${w()} $(b)\nEOF\nx`,
	(w) => `a <<-EOF | b ${w()}\n\t$X\n\tEOF\nx`,
	(w) => `a "$(b <<EOF\n${w()}\nEOF\n)" x`,
	(w) => `X=${w()}; [[ $X == ${w()} ]] && a || b`,
	(w) => `a ${w()} && X=b; x $X`,
	(w) => `! a ${w()} || b; time x ${w()}`,
	(w) => `for f in a b; do X=$X$f; x "$X"; done`,
	(w) => `a \\\n ${w()}\\\n${w()} b`,
	(w) => `case ${w()} in a) b;; esac`,
	(w) => `f() { a; }; f ${w()}`,
	(w) => `a "${"$"}(a "b \\"x\\"" 'x' )" ${w()}`,
	(w) => `$(a) ${w()}; X='a b'; $X ${w()}`,
	(w) => `X='*'; a $X "$X"; X="'"; a $X`,
];

export interface FuzzResult {
	scripts: number;
	/** Bash menerima skripnya dan menjalankan sesuatu. */
	ran: number;
	commands: number;
	/** Pengurai menyerah pada skrip yang dijalankan bash. */
	gaveUp: number;
	wrong: { script: string; ran: string[]; predicted: string[][] }[];
}

/**
 * Cocok bila setiap argumen sama; nilai yang tidak diketahui boleh menjadi apa saja, termasuk beberapa argumen. Glob boleh
 * menjadi seluruh hasilnya atau salah satunya, karena di badan `for` artinya "salah satu dari berkas ini".
 */
function matches(predicted: string[], ran: string[], cwd: string): boolean {
	const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const unknown = /[\ue004-\ue00a]/;
	const words = predicted.map((w) => {
		if (unknown.test(w)) return w.split(/\ue002[^\ue003]*\ue003|[\ue000-\ue00a]/).map(escape).join("[\\s\\S]*");
		if (!hasGlob(w)) return escape(w);
		if (w.startsWith("/dev/fd/")) return "[\\s\\S]*";
		const one = `(?:${[...(expandGlob(w, cwd) ?? []), plainGlob(w)].map(escape).join("|")})`;
		return `${one}(?:\0${one})*`;
	});
	// Nilai kosong yang tidak dikutip menghilang, jadi pemisahnya boleh tidak ada di sebelahnya.
	const re = new RegExp(`^${words.map((w, i) => (i === 0 ? w : `${unknown.test(predicted[i]!) || unknown.test(predicted[i - 1]!) ? "(?:\0)?" : "\0"}${w}`)).join("")}$`);
	return re.test(ran.join("\0").replace(/\/dev\/fd\/\d\d/g, "/dev/fd/63"));
}

export function fuzz(count: number, seed: number): FuzzResult {
	const cwd = mkdtempSync(join(tmpdir(), "ghc-fuzz-"));
	const rnd = random(seed);
	const pick = <T>(list: readonly T[]): T => list[rnd(list.length)]!;
	const word = () => pick(WORDS) + (rnd(4) === 0 ? pick(WORDS) : "");
	const result: FuzzResult = { scripts: 0, ran: 0, commands: 0, gaveUp: 0, wrong: [] };
	const files = ["a", "ab", ".b", "x y"];
	try {
		for (let i = 0; i < count; i++) {
			for (const f of readdirSync(cwd)) if (!files.includes(f)) rmSync(join(cwd, f), { recursive: true, force: true });
			for (const f of files) writeFileSync(join(cwd, f), "");
			const kind = rnd(3);
			const script =
				kind === 0
					? Array.from({ length: 2 + rnd(9) }, () => pick(SOUP)).join("")
					: kind === 1
						? `a ${Array.from({ length: 1 + rnd(4) }, () => word() + pick(LINKS)).join("")}${word()}`
						: pick(WHOLE)(word);
			result.scripts++;
			const predicted: string[][] = [];
			const a = analyze(script, { project: cwd, home: "/rumah", trace: (argv) => predicted.push(argv) });
			const p = spawnSync("/bin/bash", ["--norc", "--noprofile", "-c", `${SPY}\nPATH=/kosong\n${script}`], { cwd, env: { HOME: "/rumah" }, stdio: ["ignore", "ignore", "ignore", "ignore", "ignore", "ignore", "ignore", "ignore", "ignore", "pipe"], timeout: 5_000 });
			const ran = String(p.output[9] ?? "").split("\x01").slice(1).map((r) => r.split("\x02").slice(0, -1));
			if (!ran.length) continue;
			result.ran++;
			result.commands += ran.length;
			if (a.unparseable !== undefined) {
				result.gaveUp++;
				continue;
			}
			// Isi folder bisa berubah selama skrip berjalan (`> b`), jadi glob dibandingkan dengan isi akhirnya.
			const miss = ran.find((r) => !predicted.some((q) => matches(q, r, cwd)));
			if (miss) result.wrong.push({ script, ran: miss, predicted });
		}
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
	return result;
}

if (process.argv[1] === import.meta.filename) {
	const r = fuzz(Number(process.argv[2] ?? 5000), Number(process.argv[3] ?? 1));
	for (const w of r.wrong.slice(0, 12)) console.log(JSON.stringify(w));
	console.log(JSON.stringify({ ...r, wrong: r.wrong.length }));
}
