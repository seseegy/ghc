/**
 * Pengurai perintah bash untuk pemeriksa izin. Tujuannya bukan menjalankan bash, melainkan tahu dengan pasti perintah apa
 * saja yang akan dijalankan. Bentuk yang tidak dikenali melempar [Unparseable]: pemanggil lalu bertanya ke pengguna.
 *
 * Yang sengaja tidak diurai (jadi selalu ditanyakan): definisi fungsi, `case`, `select`, `coproc`, `for ((…))`, dan
 * parameter yang bisa menjalankan isinya (`${x@P}`, `${!x}`).
 */

export class Unparseable extends Error {
	readonly what: string;
	constructor(what: string) {
		super(what);
		this.name = "Unparseable";
		this.what = what;
	}
}

export type Part =
	/** Teks apa adanya. [quoted] mematikan glob, tilde, dan pemisahan kata. */
	| { t: "text"; v: string; quoted: boolean }
	/** `$x` atau `${x…}`. [plain] false bila ada operator, sehingga nilainya tidak dihitung. [subs]: perintah di dalam operatornya. */
	| { t: "var"; name: string; quoted: boolean; plain: boolean; subs: Script[]; /** Ditulis `$x`, tanpa kurung kurawal. */ bare?: true }
	/** `$(…)`, backtick, `<(…)`, `>(…)`. */
	| { t: "cmd"; script: Script; quoted: boolean; via: "subst" | "in" | "out" }
	/** `$((…))`: hanya angka, tetapi bisa memuat perintah di dalamnya. */
	| { t: "arith"; source: string; subs: Script[]; quoted: boolean };

export interface Word {
	parts: Part[];
}

export interface Redirect {
	/** `>`, `>>`, `>|`, `<>`, `&>`, `&>>`, `<`, `<<<`, `heredoc`, `>&`, `<&`. */
	op: string;
	target: Word;
}

export interface Simple {
	t: "simple";
	assigns: { name: string; append: boolean; value: Word }[];
	words: Word[];
	redirects: Redirect[];
	/** Teks aslinya, untuk ditampilkan. */
	source: string;
}
export type Command =
	| Simple
	| { t: "group"; subshell: boolean; body: Script; redirects: Redirect[] }
	| { t: "if"; conds: Script[]; bodies: Script[]; redirects: Redirect[] }
	| { t: "loop"; cond: Script; body: Script; redirects: Redirect[] }
	| { t: "for"; name: string; words: Word[] | null; body: Script; redirects: Redirect[] }
	/** `[[ … ]]` dan `(( … ))`: [words] untuk memeriksa teks dan perintah di dalamnya. */
	| { t: "test"; words: Word[]; redirects: Redirect[]; source: string };

export interface Pipeline {
	commands: Command[];
	/** `! perintah`: berhasil dan gagalnya tertukar. */
	negated?: boolean;
}
/** `a && b || c`: [ops][i] menghubungkan bagian i dan i+1. */
export interface AndOr {
	parts: Pipeline[];
	ops: ("&&" | "||")[];
	background: boolean;
}
export type Script = AndOr[];

const MAX_LENGTH = 32_768;
const MAX_DEPTH = 12;
const RESERVED = new Set(["then", "else", "elif", "fi", "do", "done", "esac", "}", "in"]);
const NOT_SUPPORTED = new Set(["case", "select", "coproc", "function"]);
/** Karakter yang memisahkan kata di luar tanda kutip. */
const META = new Set([" ", "\t", "\n", ";", "&", "|", "(", ")", "<", ">"]);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;

/** Karakter yang membuat perintah tampil beda dari yang dijalankan: kontrol, pembalik arah, dan lebar nol. */
export const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/u;
/** Dipakai pemeriksa sebagai penanda internal (glob yang aktif dan nilai yang tidak diketahui). */
const PRIVATE = /[\ue000-\ue00f]/;

/** Satu karakter tanpa kutip, atau satu bagian utuh. Bentuk ini memudahkan ekspansi kurung kurawal. */
type Atom = { c: string } | { part: Part };

class Parser {
	private readonly s: string;
	private readonly depth: number;
	private i = 0;
	private heredocs: { delimiter: string; strip: boolean; quoted: boolean; redirect: Redirect }[] = [];

	constructor(source: string, depth: number) {
		if (depth > MAX_DEPTH) throw new Unparseable("nesting");
		this.s = source;
		this.depth = depth;
	}

	parseAll(): Script {
		const out = this.script(() => this.i >= this.s.length);
		if (this.i < this.s.length) throw new Unparseable("syntax");
		if (this.heredocs.length) throw new Unparseable("heredoc");
		return out;
	}

	private peek(n = 0): string {
		return this.s[this.i + n] ?? "";
	}
	private at(text: string): boolean {
		return this.s.startsWith(text, this.i);
	}

	private blanks(): void {
		for (;;) {
			const c = this.peek();
			if (c === " " || c === "\t") this.i++;
			else if (c === "\\" && this.peek(1) === "\n") this.i += 2;
			else if (c === "#") while (this.i < this.s.length && this.peek() !== "\n") this.i++;
			else return;
		}
	}

	private newline(): void {
		this.i++;
		for (const h of this.heredocs.splice(0)) this.heredocBody(h);
	}

	private separators(): void {
		for (;;) {
			this.blanks();
			if (this.peek() === "\n") this.newline();
			else return;
		}
	}

	/** Kata pada posisi sekarang bila hanya huruf biasa, untuk mengenali kata kunci. */
	private bare(): string {
		const m = /^[^\s;&|()<>"'\\$`]+/.exec(this.s.slice(this.i, this.i + 64));
		const w = m?.[0] ?? "";
		const next = this.s[this.i + w.length] ?? "";
		return next === "" || META.has(next) ? w : "";
	}

	private expect(word: string): void {
		this.separators();
		if (this.bare() !== word) throw new Unparseable("syntax");
		this.i += word.length;
	}

	private script(end: () => boolean): Script {
		const out: Script = [];
		for (;;) {
			this.separators();
			if (end()) return out;
			const item = this.andOr();
			out.push(item);
			this.blanks();
			if (end()) return out;
			const c = this.peek();
			if (c === "\n") this.newline();
			else if (c === ";" && this.peek(1) !== ";") this.i++;
			else if (c === "&" && this.peek(1) !== "&") {
				item.background = true;
				this.i++;
			} else throw new Unparseable("syntax");
		}
	}

	private until(...words: string[]): Script {
		const body = this.script(() => words.includes(this.bare()));
		if (!body.length) throw new Unparseable("syntax");
		return body;
	}

	private andOr(): AndOr {
		const parts = [this.pipeline()];
		const ops: AndOr["ops"] = [];
		for (;;) {
			this.blanks();
			if (!this.at("&&") && !this.at("||")) return { parts, ops, background: false };
			ops.push(this.at("&&") ? "&&" : "||");
			this.i += 2;
			this.separators();
			parts.push(this.pipeline());
		}
	}

	private pipeline(): Pipeline {
		this.blanks();
		let negated = false;
		for (;;) {
			const w = this.bare();
			if (w === "!") {
				negated = !negated;
				this.i++;
			} else if (w === "time") {
				this.i += 4;
				this.blanks();
				if (this.bare() === "-p") this.i += 2;
			} else break;
			this.blanks();
		}
		const commands = [this.command()];
		for (;;) {
			this.blanks();
			if (this.peek() !== "|" || this.peek(1) === "|") return negated ? { commands, negated } : { commands };
			this.i += this.peek(1) === "&" ? 2 : 1;
			this.separators();
			commands.push(this.command());
		}
	}

	private redirects(): Redirect[] {
		const out: Redirect[] = [];
		for (;;) {
			this.blanks();
			const r = this.redirect();
			if (!r) return out;
			out.push(r);
		}
	}

	private command(): Command {
		this.blanks();
		if (this.at("((")) return this.arithmeticCommand();
		if (this.peek() === "(") {
			this.i++;
			const body = this.script(() => this.peek() === ")");
			if (!body.length) throw new Unparseable("syntax");
			this.i++;
			return { t: "group", subshell: true, body, redirects: this.redirects() };
		}
		const w = this.bare();
		if (NOT_SUPPORTED.has(w)) throw new Unparseable(w);
		if (w === "{") {
			this.i++;
			const body = this.until("}");
			this.i++;
			return { t: "group", subshell: false, body, redirects: this.redirects() };
		}
		if (w === "if") return this.ifCommand();
		if (w === "while" || w === "until") {
			this.i += 5;
			const cond = this.until("do");
			this.expect("do");
			const body = this.until("done");
			this.expect("done");
			return { t: "loop", cond, body, redirects: this.redirects() };
		}
		if (w === "for") return this.forCommand();
		if (w === "[[") return this.testCommand();
		if (RESERVED.has(w)) throw new Unparseable("syntax");
		return this.simple();
	}

	private ifCommand(): Command {
		const conds: Script[] = [];
		const bodies: Script[] = [];
		this.i += 2;
		for (;;) {
			conds.push(this.until("then"));
			this.expect("then");
			bodies.push(this.until("elif", "else", "fi"));
			const w = this.bare();
			this.i += w.length;
			if (w === "elif") continue;
			if (w === "else") {
				bodies.push(this.until("fi"));
				this.expect("fi");
			}
			return { t: "if", conds, bodies, redirects: this.redirects() };
		}
	}

	private forCommand(): Command {
		this.i += 3;
		this.blanks();
		const name = NAME.exec(this.s.slice(this.i))?.[0];
		if (!name) throw new Unparseable("for");
		this.i += name.length;
		this.separators();
		let words: Word[] | null = null;
		if (this.bare() === "in") {
			this.i += 2;
			words = [];
			for (;;) {
				this.blanks();
				if (this.peek() === ";" || this.peek() === "\n") break;
				const w = this.word();
				if (!w) throw new Unparseable("syntax");
				words.push(...w);
			}
		}
		this.blanks();
		if (this.peek() === ";") this.i++;
		this.expect("do");
		const body = this.until("done");
		this.expect("done");
		return { t: "for", name, words, body, redirects: this.redirects() };
	}

	/** Isi `[[ … ]]` dibaca sebagai deretan kata; operatornya sendiri tidak menjalankan apa pun. */
	private testCommand(): Command {
		const start = this.i;
		this.i += 2;
		const words: Word[] = [];
		for (;;) {
			this.blanks();
			if (this.peek() === "\n") {
				this.newline();
				continue;
			}
			if (this.bare() === "]]") {
				this.i += 2;
				return { t: "test", words, source: this.s.slice(start, this.i), redirects: this.redirects() };
			}
			if (this.i >= this.s.length) throw new Unparseable("syntax");
			const c = this.peek();
			if ((c === "<" || c === ">") && this.peek(1) === "(") throw new Unparseable("syntax");
			if (META.has(c)) {
				this.i++;
				continue;
			}
			const w = this.word();
			if (!w) throw new Unparseable("syntax");
			words.push(...w);
		}
	}

	private arithmeticCommand(): Command {
		const start = this.i;
		const inner = this.balancedArithmetic(2);
		return { t: "test", words: [{ parts: [arithmetic(inner, false, this.depth)] }], source: this.s.slice(start, this.i), redirects: this.redirects() };
	}

	/** Dari `((` sampai `))` pasangannya; [skip] adalah panjang pembukanya. */
	private balancedArithmetic(skip: number): string {
		this.i += skip;
		const start = this.i;
		let open = 0;
		for (; this.i < this.s.length; this.i++) {
			const c = this.peek();
			if (c === "'" || c === '"' || c === "\\" || c === "\n") throw new Unparseable("arithmetic");
			if (c === "(") open++;
			else if (c === ")") {
				if (open > 0) open--;
				else if (this.peek(1) === ")") {
					const inner = this.s.slice(start, this.i);
					this.i += 2;
					return inner;
				} else throw new Unparseable("arithmetic");
			}
		}
		throw new Unparseable("arithmetic");
	}

	private simple(): Simple {
		const start = this.i;
		const cmd: Simple = { t: "simple", assigns: [], words: [], redirects: [], source: "" };
		for (;;) {
			this.blanks();
			const r = this.redirect();
			if (r) {
				cmd.redirects.push(r);
				continue;
			}
			if (!cmd.words.length) {
				const m = /^([A-Za-z_][A-Za-z0-9_]*)(\+?)=/.exec(this.s.slice(this.i, this.i + 256));
				if (m) {
					this.i += m[0].length;
					if (this.peek() === "(") throw new Unparseable("array");
					cmd.assigns.push({ name: m[1]!, append: m[2] === "+", value: this.rawWord() ?? { parts: [] } });
					continue;
				}
				if (/^[A-Za-z_][A-Za-z0-9_]*\[/.test(this.s.slice(this.i, this.i + 256))) throw new Unparseable("array");
			}
			const w = this.word();
			if (!w) break;
			// Penugasan yang namanya terpotong sambungan baris.
			const first = w[0]?.parts[0];
			if (!cmd.words.length && first?.t === "text" && !first.quoted && /^[A-Za-z_]\w*\+?=/.test(first.v)) throw new Unparseable("syntax");
			cmd.words.push(...w);
			if (this.peek() === "(") throw new Unparseable("function");
		}
		if (!cmd.words.length && !cmd.assigns.length && !cmd.redirects.length) throw new Unparseable("syntax");
		cmd.source = this.s.slice(start, this.i).trim();
		return cmd;
	}

	private redirect(): Redirect | null {
		const m = /^(?:(\d+|\{[A-Za-z_]\w*\})?(<<<|<<-|<<|<>|<&|>>|>\||>&|<|>)|(&>>|&>))/.exec(this.s.slice(this.i, this.i + 80));
		if (!m) return null;
		const op = m[2] ?? m[3]!;
		if ((op === "<" || op === ">") && this.s[this.i + m[0].length] === "(") {
			if (m[1]) throw new Unparseable("syntax");
			return null; // Substitusi proses: bagian dari kata.
		}
		if (m[1]?.startsWith("{")) throw new Unparseable("syntax");
		this.i += m[0].length;
		this.blanks();
		if (op === "<<" || op === "<<-") {
			const start = this.i;
			const w = this.rawWord();
			if (!w) throw new Unparseable("heredoc");
			const text = this.s.slice(start, this.i);
			const delimiter = w.parts.map((p) => (p.t === "text" ? p.v : "\0")).join("");
			if (delimiter.includes("\0")) throw new Unparseable("heredoc");
			const redirect: Redirect = { op: "heredoc", target: { parts: [] } };
			this.heredocs.push({ delimiter, strip: op === "<<-", quoted: /['"\\]/.test(text), redirect });
			return redirect;
		}
		const words = this.word();
		if (words?.length !== 1) throw new Unparseable("redirect");
		return { op, target: words[0]! };
	}

	private heredocBody(h: (typeof this.heredocs)[number]): void {
		const lines: string[] = [];
		for (;;) {
			if (this.i >= this.s.length) throw new Unparseable("heredoc");
			let end = this.s.indexOf("\n", this.i);
			if (end < 0) end = this.s.length;
			let line = this.s.slice(this.i, end);
			this.i = Math.min(this.s.length, end + 1);
			if (h.strip) line = line.replace(/^\t+/, "");
			if (line === h.delimiter) break;
			lines.push(line);
		}
		const text = lines.length ? `${lines.join("\n")}\n` : "";
		h.redirect.target = h.quoted ? { parts: [{ t: "text", v: text, quoted: true }] } : { parts: new Parser(text, this.depth + 1).quotedAll(true) };
	}

	/** Seluruh teks dibaca seperti di dalam tanda kutip ganda (isi heredoc, operator `${…}`, aritmetika). */
	quotedAll(heredoc = false): Part[] {
		const out: Part[] = [];
		while (this.i < this.s.length) this.quotedPiece(out, heredoc);
		return out;
	}

	private quotedPiece(out: Part[], literalQuote = false): void {
		const c = this.peek();
		if (c === "\\") {
			const n = this.peek(1);
			if (n === "\n") this.i += 2;
			else if (n === "$" || n === "`" || n === "\\" || (n === '"' && !literalQuote)) {
				pushText(out, n, true);
				this.i += 2;
			} else {
				pushText(out, "\\", true);
				this.i++;
			}
		} else if (c === "$" || c === "`") {
			const p = this.expansion(true);
			if (p) out.push(p);
			else {
				pushText(out, c, true);
				this.i++;
			}
		} else {
			pushText(out, c, true);
			this.i++;
		}
	}

	/** Satu kata, sudah melewati ekspansi kurung kurawal sehingga bisa menjadi beberapa kata. */
	private word(): Word[] | null {
		const atoms = this.atoms();
		if (!atoms) return null;
		const words = expandBraces(atoms).map(toWord);
		// `{a,}` menghasilkan kata kosong tanpa kutip, yang dibuang bash.
		return words.filter((w) => w.parts.length > 0);
	}

	/** Kata tanpa ekspansi kurung kurawal: nilai penugasan dan pembatas heredoc. */
	private rawWord(): Word | null {
		const atoms = this.atoms();
		return atoms && toWord(atoms);
	}

	private atoms(): Atom[] | null {
		const out: Atom[] = [];
		const start = this.i;
		for (;;) {
			const c = this.peek();
			if (c === "") break;
			if ((c === "<" || c === ">") && this.peek(1) === "(") {
				this.i += 2;
				out.push({ part: { t: "cmd", script: this.nested(), quoted: true, via: c === "<" ? "in" : "out" } });
				continue;
			}
			if (META.has(c)) break;
			if (c === "\\") {
				const n = this.peek(1);
				if (n === "") throw new Unparseable("syntax");
				if (n !== "\n") out.push({ part: { t: "text", v: n, quoted: true } });
				this.i += 2;
			} else if (c === "'") {
				const end = this.s.indexOf("'", this.i + 1);
				if (end < 0) throw new Unparseable("quote");
				out.push({ part: { t: "text", v: this.s.slice(this.i + 1, end), quoted: true } });
				this.i = end + 1;
			} else if (c === '"') {
				out.push(...this.doubleQuoted());
			} else if (c === "$" && this.peek(1) === "'") {
				out.push({ part: { t: "text", v: this.ansiC(), quoted: true } });
			} else if (c === "$" && this.peek(1) === '"') {
				this.i++;
				out.push(...this.doubleQuoted());
			} else if (c === "$" || c === "`") {
				const p = this.expansion(false);
				if (p) out.push({ part: p });
				else {
					out.push({ c });
					this.i++;
				}
			} else {
				out.push({ c });
				this.i++;
			}
		}
		return this.i === start ? null : out;
	}

	private doubleQuoted(): Atom[] {
		this.i++;
		// Teks kosong di depan menandai kata yang dikutip walau isinya kosong.
		const parts: Part[] = [{ t: "text", v: "", quoted: true }];
		while (this.peek() !== '"') {
			if (this.i >= this.s.length) throw new Unparseable("quote");
			this.quotedPiece(parts);
		}
		this.i++;
		return parts.map((part) => ({ part }));
	}

	private ansiC(): string {
		this.i += 2;
		let out = "";
		const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v", "\\": "\\", "'": "'", '"': '"', "?": "?" };
		for (;;) {
			const c = this.peek();
			if (c === "") throw new Unparseable("quote");
			if (c === "'") {
				this.i++;
				return out;
			}
			if (c !== "\\") {
				out += c;
				this.i++;
				continue;
			}
			const rest = this.s.slice(this.i + 1, this.i + 10);
			const code = /^(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,8})|([0-7]{1,3}))/.exec(rest);
			if (code) {
				const n = code[4] !== undefined ? Number.parseInt(code[4], 8) & 0xff : Number.parseInt((code[1] ?? code[2] ?? code[3])!, 16);
				// Byte di atas ASCII digabung bash menjadi UTF-8; NUL memotong teks. Keduanya tidak ditiru.
				if (n === 0 || n > 0x10ffff || ((code[1] !== undefined || code[4] !== undefined) && n > 0x7f)) throw new Unparseable("escape");
				out += String.fromCodePoint(n);
				this.i += 1 + code[0].length;
			} else if (rest[0] !== undefined && Object.hasOwn(simple, rest[0])) {
				out += simple[rest[0]];
				this.i += 2;
			} else throw new Unparseable("escape");
		}
	}

	/** Isi `$(…)` atau `<(…)` sampai kurung penutupnya; posisi sudah lewat kurung pembuka. */
	private nested(): Script {
		const inner = new Parser(this.s, this.depth + 1);
		inner.i = this.i;
		const script = inner.script(() => inner.peek() === ")");
		if (inner.peek() !== ")" || inner.heredocs.length) throw new Unparseable("syntax");
		this.i = inner.i + 1;
		return script;
	}

	/** `$…` atau backtick. Null bila `$` hanya berarti dirinya sendiri. */
	private expansion(quoted: boolean): Part | null {
		if (this.peek() === "`") {
			let body = "";
			this.i++;
			for (;;) {
				const c = this.peek();
				if (c === "") throw new Unparseable("quote");
				if (c === "`") break;
				const n = this.peek(1);
				if (c === "\\" && (n === "`" || n === "$" || n === "\\" || (quoted && n === '"'))) {
					body += n;
					this.i += 2;
				} else {
					body += c;
					this.i++;
				}
			}
			this.i++;
			return { t: "cmd", script: new Parser(body, this.depth + 1).parseAll(), quoted, via: "subst" };
		}
		if (this.at("$((")) {
			const from = this.i;
			try {
				return arithmetic(this.balancedArithmetic(3), quoted, this.depth);
			} catch (e) {
				// `$( (a); b )` juga diawali `$((`.
				if (!(e instanceof Unparseable) || e.what !== "arithmetic") throw e;
				this.i = from;
			}
		}
		if (this.at("$(")) {
			this.i += 2;
			return { t: "cmd", script: this.nested(), quoted, via: "subst" };
		}
		if (this.at("$[")) throw new Unparseable("arithmetic");
		if (this.at("${")) return this.braced(quoted);
		const special = /^\$([@*#?$!0-9-])/.exec(this.s.slice(this.i, this.i + 2));
		const name = special?.[1] ?? NAME.exec(this.s.slice(this.i + 1))?.[0];
		// Baris yang disambung di tengah nama (`$HO\⏎ME`) digabung bash sebelum namanya dibaca.
		if (this.s.startsWith("\\\n", this.i + 1 + (name?.length ?? 0))) throw new Unparseable("parameter");
		if (!name) return null;
		this.i += 1 + name.length;
		return { t: "var", name, quoted, plain: true, subs: [], bare: true };
	}

	private braced(quoted: boolean): Part {
		this.i += 2;
		const start = this.i;
		let open = 1;
		for (; this.i < this.s.length; this.i++) {
			const c = this.peek();
			if (c === "'" || c === '"' || c === "\\" || c === "\n" || c === "`") throw new Unparseable("parameter");
			if (c === "{") open++;
			else if (c === "}" && --open === 0) break;
		}
		if (open) throw new Unparseable("parameter");
		const inner = this.s.slice(start, this.i);
		this.i++;
		const m = /^(#?)([A-Za-z_][A-Za-z0-9_]*|[@*#?$!0-9-]|\d+)([\s\S]*)$/.exec(inner);
		// `${!x}` membaca variabel yang namanya ada di variabel lain; `${x@P}` menjalankan perintah di dalam nilainya.
		// `${x:=y}` mengisi variabelnya, sehingga nilai yang kita catat menjadi salah.
		if (!m || inner.startsWith("!") || /^(?:@|:?=)/.test(m[3]!)) throw new Unparseable("parameter");
		const [, length, name, op] = m;
		if (length) {
			if (op) throw new Unparseable("parameter");
			// Panjang teks: hanya angka.
			return { t: "arith", source: "", subs: [], quoted };
		}
		if (!op) return { t: "var", name: name!, quoted, plain: true, subs: [] };
		// Indeks array dan `${x:awal:panjang}` dihitung sebagai aritmetika.
		if (op.startsWith("[") || (op.startsWith(":") && !/^:[-=+?]/.test(op))) {
			if (!/^:\s?-?\d+(?::-?\d+)?$/.test(op)) throw new Unparseable("parameter");
			return { t: "var", name: name!, quoted, plain: false, subs: [] };
		}
		return { t: "var", name: name!, quoted, plain: false, subs: scriptsIn(new Parser(op, this.depth + 1).quotedAll()) };
	}
}

function pushText(out: Part[], v: string, quoted: boolean): void {
	const last = out.at(-1);
	if (last?.t === "text" && last.quoted === quoted) last.v += v;
	else out.push({ t: "text", v, quoted });
}

function arithmetic(source: string, quoted: boolean, depth: number): Part {
	return { t: "arith", source, subs: scriptsIn(new Parser(source, depth + 1).quotedAll()), quoted };
}

/** Semua perintah di dalam bagian-bagian ini, sedalam apa pun. */
export function scriptsIn(parts: Part[]): Script[] {
	return parts.flatMap((p) => (p.t === "cmd" ? [p.script] : p.t === "text" ? [] : p.subs));
}

function joinsName(a: Atom, next: Atom | undefined): boolean {
	if (!next) return false;
	if ("c" in a) return a.c === "$" && (!("c" in next) || /[\w@*#?$!({-]/.test(next.c));
	return a.part.t === "var" && a.part.bare === true && !a.part.quoted && /^[A-Za-z_]/.test(a.part.name) && "c" in next && /\w/.test(next.c);
}

function toWord(atoms: Atom[]): Word {
	const parts: Part[] = [];
	for (const [i, a] of atoms.entries()) {
		// Bash mengekspansi kurung kurawal sebagai teks, sebelum nama variabel dibaca: `{x,$HO}ME` memuat `$HOME`.
		if (joinsName(a, atoms[i + 1])) throw new Unparseable("braces");
		if ("c" in a) pushText(parts, a.c, false);
		else if (a.part.t === "text" && a.part.quoted) pushText(parts, a.part.v, true);
		else parts.push(a.part);
	}
	return { parts };
}

const MAX_WORDS = 256;

/** `{a,b}` dan `{1..3}`, urut seperti bash. Hanya karakter tanpa kutip yang dianggap kurung, koma, atau titik. */
function expandBraces(atoms: Atom[]): Atom[][] {
	const ch = (i: number) => (atoms[i] && "c" in atoms[i]! ? (atoms[i] as { c: string }).c : "");
	for (let open = 0; open < atoms.length; open++) {
		if (ch(open) !== "{") continue;
		let depth = 0;
		let close = -1;
		const commas: number[] = [];
		for (let j = open; j < atoms.length; j++) {
			const c = ch(j);
			if (c === "{") depth++;
			else if (c === "}" && --depth === 0) {
				close = j;
				break;
			} else if (c === "," && depth === 1) commas.push(j);
		}
		if (close < 0) continue;
		let middles: Atom[][] | null = null;
		if (commas.length) {
			const cuts = [open, ...commas, close];
			middles = cuts.slice(1).flatMap((end, k) => expandBraces(atoms.slice(cuts[k]! + 1, end)));
		} else {
			const inner = atoms.slice(open + 1, close);
			const seq = inner.every((a) => "c" in a) ? sequence(inner.map((a) => (a as { c: string }).c).join("")) : null;
			if (seq) middles = seq.map((s) => [...s].map((c) => ({ c })));
		}
		if (!middles) continue;
		const before = atoms.slice(0, open);
		const tails = expandBraces(atoms.slice(close + 1));
		if (middles.length * tails.length > MAX_WORDS) throw new Unparseable("braces");
		return middles.flatMap((m) => tails.map((t) => [...before, ...m, ...t]));
	}
	return [atoms];
}

function sequence(s: string): string[] | null {
	const m = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(s);
	if (!m) {
		if (/^[A-Za-z]\.\.[A-Za-z](\.\.-?\d+)?$/.test(s)) throw new Unparseable("braces");
		return null;
	}
	const [from, to] = [Number(m[1]), Number(m[2])];
	if (/^-?0\d/.test(m[1]!) || /^-?0\d/.test(m[2]!)) throw new Unparseable("braces");
	const step = Math.max(1, Math.abs(Number(m[3] ?? 1)));
	const n = Math.floor(Math.abs(to - from) / step) + 1;
	if (n > MAX_WORDS) throw new Unparseable("braces");
	return Array.from({ length: n }, (_, k) => String(from + (to >= from ? k : -k) * step));
}

export function parseShell(source: string, depth = 0): Script {
	if (source.length > MAX_LENGTH) throw new Unparseable("length");
	if (HIDDEN.test(source)) throw new Unparseable("hidden");
	if (PRIVATE.test(source)) throw new Unparseable("hidden");
	return new Parser(source, depth).parseAll();
}
