/**
 * Pewarnaan kode yang murah: satu ekspresi per keluarga bahasa, sekali jalan dari kiri ke kanan. Tidak perlu kode yang
 * lengkap, jadi hasilnya sama selagi jawaban masih mengalir. Bahasa yang tidak dikenal ditampilkan apa adanya.
 */

import type { Style } from "./style.ts";

export type Paint = "keyword" | "string" | "comment" | "number" | "call" | "add" | "remove" | "plain";
/** Potongan kode dengan warnanya; bila digabung, isinya sama persis dengan kodenya. */
export type Span = [text: string, paint: Paint];

const words = (x: string) => new Set(x.split(" "));
const JS = words("abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface is keyof let namespace new null of package private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while with yield");
const JVM = words("abstract actual annotation as break by case catch class companion const constructor continue crossinline data default do else enum expect extends external false final finally for fun if implements import in infix init inline inner instanceof interface internal is lateinit native new null object open operator out override package private protected public record return sealed static super suspend switch synchronized this throw throws true try typealias val var vararg void when where while");
const C = words("alignas as async auto await base bool break byte case catch char class const constexpr continue decimal default delegate delete do double else enum event explicit extern false final finally float for foreach friend get goto if implicit in include inline int interface internal is long mutable namespace new noexcept null nullptr object operator out override params private protected public readonly ref return sealed set short signed sizeof static string struct super switch template this throw true try typedef typename union unsigned using var virtual void volatile while yield");
const RUST_GO = words("as async await break case chan const continue crate default defer dyn else enum extern fallthrough false fn for func go goto if impl import in interface let loop map match mod move mut nil package pub range ref return select self Self static struct super switch trait true type union unsafe use var where while");
const SWIFT_DART = words("abstract as associatedtype async await break case catch class const continue covariant default defer deinit do dynamic else enum export extends extension external factory fallthrough false fileprivate final finally for func get guard if implements import in init inout interface internal is late lazy let library mixin mutating nil null on open operator override part private protocol public rethrow rethrows required return self set show static struct subscript super switch sync this throw throws true try typealias typedef var void weak where while with yield");
const PY = words("False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield");
const RUBY = words("BEGIN END alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo require rescue retry return self super then true undef unless until when while yield");
const PHP = words("abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enum extends false final finally fn for foreach function global if implements include instanceof interface isset list match namespace new null or print private protected public readonly require require_once return static switch throw trait true try unset use var while yield");
const SH = words("alias case cd do done echo elif else esac exit export fi for function if in local readonly return select set shift source sudo then trap unset until while");
const SQL = words("add all alter and as asc begin between by case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then transaction union unique update using values view when where with");
const DATA = words("true false null yes no on off");

const STRING = `"(?:[^"\\\\\\n]|\\\\.)*"?|'(?:[^'\\\\\\n]|\\\\.)*'?`;
const NUMBER = "\\b(?:0[xob][\\da-f_]+|\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?)\\w*";
const WORD = "[\\p{L}_$][\\p{L}\\p{N}_$]*";
const SLASH = "//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)";
const HASH = "(?<![^\\s;(])#[^\\n]*";
/** Urutan kelompok: komentar, teks, angka, kata. */
const scan = (comment: string, string: string, word = WORD) => new RegExp(`(${comment})|(${string})|(${NUMBER})|(${word})`, "giu");

interface Grammar {
	re: RegExp;
	keywords: Set<string>;
	/** Kata kunci tidak membedakan huruf besar. */
	fold?: boolean;
}
const g = (comment: string, string: string, keywords: Set<string>, more: Partial<Grammar> & { word?: string } = {}): Grammar => ({ re: scan(comment, string, more.word), keywords, ...(more.fold && { fold: true }) });
const TICK = "`(?:[^`\\\\]|\\\\[\\s\\S])*`?";
const TRIPLE = `"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)`;

const FAMILIES: [string, () => Grammar][] = [
	["js javascript jsx mjs cjs ts typescript tsx mts cts vue svelte", () => g(SLASH, `${TICK}|${STRING}`, JS)],
	["json jsonc json5", () => g(SLASH, STRING, DATA)],
	["java kotlin kt kts groovy gradle scala", () => g(SLASH, `${TRIPLE}|${STRING}`, JVM)],
	["c h cpp c++ cc hpp cs csharp objc", () => g(SLASH, STRING, C)],
	["go golang rust rs", () => g(SLASH, `${TICK}|"(?:[^"\\\\]|\\\\[\\s\\S])*"?|'(?:[^'\\\\\\n]|\\\\.)+'`, RUST_GO)],
	["swift dart", () => g(SLASH, `${TRIPLE}|${STRING}`, SWIFT_DART)],
	["py python", () => g(HASH, `${TRIPLE}|${STRING}`, PY)],
	["rb ruby", () => g(HASH, STRING, RUBY)],
	["php", () => g(`${SLASH}|${HASH}`, STRING, PHP)],
	["sh bash zsh shell console fish dockerfile docker makefile make", () => g(HASH, `"(?:[^"\\\\]|\\\\[\\s\\S])*"?|'[^']*'?`, SH, { word: `--?[\\w-]+|\\$\\{?\\w+\\}?|${WORD}` })],
	["yaml yml toml ini env properties conf", () => g("(?<![^\\s])[#;][^\\n]*", STRING, DATA)],
	["sql postgres postgresql mysql sqlite", () => g("--[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)", STRING, SQL, { fold: true })],
	["html xml svg xhtml", () => g("<!--[\\s\\S]*?(?:-->|$)", STRING, new Set(), { word: "</?[\\w:-]+|/?>" })],
	["css scss sass less", () => g("/\\*[\\s\\S]*?(?:\\*/|$)", STRING, new Set(), { word: "[@.#]?-?[\\w-]+(?=\\s*[:{(])" })],
];
const MARKUP = /^(?:html|xml|svg|xhtml|css|scss|sass|less)$/;
/** Kode yang sangat panjang ditampilkan tanpa warna: ia digambar ulang setiap kali jawabannya bertambah. */
const MAX = 40_000;
const built = new Map<string, Grammar | null>();

function grammarOf(lang: string): Grammar | null {
	let hit = built.get(lang);
	if (hit === undefined) built.set(lang, (hit = FAMILIES.find(([names]) => names.split(" ").includes(lang))?.[1]() ?? null));
	return hit;
}

export function highlight(code: string, language: string): Span[] {
	const lang = language.toLowerCase();
	if (lang === "diff" || lang === "patch") return code.split(/(?<=\n)/).map((l): Span => [l, /^\+(?!\+\+)/.test(l) ? "add" : /^-(?!--)/.test(l) ? "remove" : /^@@/.test(l) ? "number" : "plain"]);
	const grammar = code.length > MAX ? null : grammarOf(lang);
	if (!grammar) return [[code, "plain"]];
	const out: Span[] = [];
	let at = 0;
	const { re, keywords, fold } = grammar;
	re.lastIndex = 0;
	for (let m = re.exec(code); m; m = re.exec(code)) {
		if (!m[0]) {
			re.lastIndex++;
			continue;
		}
		const [text, comment, string, number, word] = m;
		let paint: Paint = comment ? "comment" : string ? "string" : number ? "number" : "plain";
		if (word) {
			if (MARKUP.test(lang) || keywords.has(fold ? word.toLowerCase() : word)) paint = "keyword";
			else if (/^[-$]/.test(word) && lang !== "js") paint = "call";
			else if (code[re.lastIndex] === "(") paint = "call";
		}
		if (paint === "plain") continue;
		if (m.index > at) out.push([code.slice(at, m.index), "plain"]);
		out.push([text, paint]);
		at = re.lastIndex;
	}
	if (at < code.length) out.push([code.slice(at), "plain"]);
	return out;
}

export const paintOf = (s: Style): Record<Paint, (x: string) => string> => ({ keyword: s.accent, string: s.ok, comment: s.dim, number: s.accent2, call: s.name, add: s.ok, remove: s.bad, plain: (x) => x });
