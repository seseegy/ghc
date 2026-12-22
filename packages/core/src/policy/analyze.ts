/**
 * Dari baris perintah menjadi daftar tindakan. Prinsipnya kebalikan dari daftar larangan: hanya bentuk yang dikenali aman
 * yang lolos, sisanya menghasilkan temuan yang harus ditanyakan.
 *
 * Nilai yang tidak bisa dipastikan ditandai karakter khusus di dalam kata, supaya pemeriksaan path bisa membedakan "berkas
 * bernama x" dari "berkas yang namanya baru diketahui saat berjalan".
 */

import { existsSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { COMMANDS, fallback } from "./commands.ts";
import { expandGlob, GLOB, hasGlob, isInside, isSecretPath, plainGlob, type Places, realTarget, runsByItself } from "./paths.ts";
import { type AndOr, type Command, type Part, parseShell, type Pipeline, type Redirect, type Script, scriptsIn, type Simple, Unparseable, type Word } from "./shell.ts";
import type { Analysis, Category, Finding, PolicyContext, Reason, Unit } from "./types.ts";

/** Nilai yang tidak diketahui: dari environment, dari keluaran perintah, atau nama berkas dari `find` yang sudah tersaring. */
export const UNKNOWN = { env: "\ue004", output: "\ue005", found: "\ue006" } as const;
const ANY_UNKNOWN = /[\ue004-\ue006]/;
export const isDynamic = (s: string): boolean => ANY_UNKNOWN.test(s);

interface State {
	/** Nilai yang mungkin untuk variabel yang diisi di perintah ini. */
	vars: Map<string, string[]>;
	/** Folder kerja yang mungkin; null = tidak diketahui. */
	cwds: (string | null)[];
}

const MAX_ALTERNATIVES = 48;
const SAFE_VAR =
	/^(?:HOME|PWD|OLDPWD|USER|LOGNAME|SHELL|PATH|LANG|LC_\w+|TERM|COLORTERM|TZ|TMPDIR|HOSTNAME|NODE_ENV|CI|EDITOR|VIRTUAL_ENV|JAVA_HOME|ANDROID_HOME|GOPATH|CARGO_HOME|NVM_DIR|XDG_\w+|LINES|COLUMNS|RANDOM|SECONDS|LINENO|SHLVL|BASH_VERSION|UID|EUID|PPID|IFS|OSTYPE|HOSTTYPE|[@*#?$!0-9-]|PIPESTATUS|REPLY|OPTARG|OPTIND)$/;
/** Variabel yang mengubah program apa yang dijalankan, atau bagaimana. */
const LOADER_VAR =
	/^(?:PATH|IFS|ENV|BASH_ENV|SHELLOPTS|BASHOPTS|PS[0-4]|PROMPT_COMMAND|CDPATH|GLOBIGNORE|HOME|LD_\w+|DYLD_\w+|NODE_(?:OPTIONS|PATH|EXTRA_CA_CERTS|TLS_REJECT_UNAUTHORIZED)|PYTHON(?:PATH|STARTUP|HOME|INSPECT|BREAKPOINT)|PERL\w*|RUBY(?:OPT|LIB)|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|MAVEN_OPTS|GRADLE_\w+|GIT_\w+|SSH_\w+|\w*EDITOR|VISUAL|\w*PAGER|LESS\w*|RIPGREP_CONFIG_PATH|GREP_OPTIONS|\w*_(?:proxy|PROXY)|npm_config_\w+|NPM_CONFIG_\w+|PIP_\w+|UV_\w+|CARGO_\w+|RUSTC\w*|RUSTFLAGS|GOFLAGS|GOPROXY|CC|CXX|MAKEFLAGS|XDG_\w+|DOCKER_HOST|KUBECONFIG|AWS_\w+|GRIPHUB\w*|PI_\w+)$/;
/** Awalan `NAMA=nilai perintah` yang lazim dan tidak mengubah program yang dijalankan. */
const HARMLESS_PREFIX = /^(?:NODE_ENV|CI|TZ|LANG|LC_\w+|TERM|COLUMNS|LINES|FORCE_COLOR|NO_COLOR|CLICOLOR(?:_FORCE)?|DEBUG|VERBOSE|PORT|HOST|RUST_(?:BACKTRACE|LOG)|PYTHON(?:UNBUFFERED|DONTWRITEBYTECODE|HASHSEED|WARNINGS|UTF8)|HUSKY|VITEST\w*|JEST_\w+|DOTENV_CONFIG_QUIET)$/;

class Analyzer {
	readonly units: Unit[] = [];
	readonly ctx: PolicyContext;
	readonly places: Places;
	redact = false;
	private readonly depth: number;

	constructor(ctx: PolicyContext, depth = 0) {
		this.ctx = ctx;
		this.depth = depth;
		this.places = { home: ctx.home, project: realTarget(ctx.project) ?? ctx.project, ...(ctx.dataDir && { dataDir: ctx.dataDir }) };
	}

	start(): State {
		return { vars: new Map(), cwds: [resolve(this.ctx.cwd ?? this.ctx.project)] };
	}

	// --- alur ---------------------------------------------------------------------------------------------------------

	script(items: Script, from: State): State {
		let s = from;
		for (const item of items) s = this.andOr(item, s);
		return s;
	}

	private andOr(item: AndOr, from: State): State {
		let r = this.pipeline(item.parts[0]!, from);
		item.ops.forEach((op, i) => {
			const next = this.pipeline(item.parts[i + 1]!, op === "&&" ? r.ok : r.fail);
			r = op === "&&" ? { ok: next.ok, fail: merge(r.fail, next.fail) } : { ok: merge(r.ok, next.ok), fail: next.fail };
		});
		return item.background ? from : merge(r.ok, r.fail);
	}

	private pipeline(p: Pipeline, from: State): { ok: State; fail: State } {
		if (p.commands.length === 1) return this.command(p.commands[0]!, from, null, null);
		// Setiap bagian pipa berjalan di subshell: perubahannya tidak terbawa keluar.
		p.commands.forEach((c, i) => this.command(c, from, p.commands.slice(0, i), p.commands.slice(i + 1)));
		return { ok: from, fail: from };
	}

	private command(c: Command, from: State, before: Command[] | null, after: Command[] | null): { ok: State; fail: State } {
		const same = (s: State) => ({ ok: s, fail: s });
		if (c.t === "simple") return this.simple(c, from, before ?? [], after ?? []);
		if (c.redirects.length) this.redirectsOnly(c.redirects, from);
		switch (c.t) {
			case "group": {
				const end = this.script(c.body, from);
				return same(c.subshell ? from : end);
			}
			case "if": {
				let s = from;
				const ends: State[] = [];
				c.conds.forEach((cond, i) => {
					s = this.script(cond, s);
					ends.push(this.script(c.bodies[i]!, s));
				});
				if (c.bodies.length > c.conds.length) ends.push(this.script(c.bodies.at(-1)!, s));
				else ends.push(s);
				return same(ends.reduce(merge));
			}
			case "loop": {
				const loop = forgetAssigned(from, [...c.cond, ...c.body]);
				return same(merge(from, this.script(c.body, this.script(c.cond, loop))));
			}
			case "for": {
				const values = c.words ? c.words.flatMap((w) => this.resolve(w, from).flat()).flatMap((v) => this.spacedMatches(v, from)) : [UNKNOWN.output];
				if (c.words) for (const w of c.words) this.substitutions(w, from);
				const loop = forgetAssigned(from, c.body);
				loop.vars.set(c.name, values.length > MAX_ALTERNATIVES ? [UNKNOWN.output] : values);
				return same(merge(from, this.script(c.body, loop)));
			}
			case "test": {
				for (const w of c.words) {
					this.substitutions(w, from);
					// `[[ x -eq … ]]` dan `(( … ))` menghitung isi variabel sebagai aritmetika, yang bisa memuat `a[$(perintah)]`.
					if (this.resolve(w, from).flat().some((a) => /\$\(|`|\[.*\$/.test(a)) || this.evaluatesText(w, from)) throw new Unparseable("arithmetic");
				}
				return same(from);
			}
		}
	}

	/** Nama berkas berspasi pecah lagi saat dipakai tanpa kutip (`cat $f`), jadi hasil globnya harus disebut satu per satu. */
	private spacedMatches(v: string, s: State): string[] {
		// Nilai yang tidak diketahui bisa pecah menjadi beberapa kata, jadi teks di sekitarnya tidak berarti apa-apa.
		const unknown = ANY_UNKNOWN.exec(v);
		if (unknown) return [unknown[0]];
		if (!hasGlob(v)) return [v];
		const names = s.cwds.flatMap((cwd) => (cwd === null ? [] : [expandGlob(v, cwd)]));
		if (names.some((n) => n === null)) return [UNKNOWN.output];
		return names.flat().some((n) => /\s/.test(n!)) ? (names.flat() as string[]) : [v];
	}

	private evaluatesText(w: Word, s: State): boolean {
		return w.parts.some((p) => p.t === "arith" && this.unsafeArithmetic(p.source, s));
	}

	/** Aritmetika yang memakai variabel berisi teks yang diisi di perintah ini. */
	private unsafeArithmetic(source: string, s: State): boolean {
		return [...source.matchAll(/[A-Za-z_]\w*/g)].some(([name]) => (s.vars.get(name) ?? []).some((v) => !/^-?\d*$/.test(v)));
	}

	// --- kata -----------------------------------------------------------------------------------------------------------

	/** Perintah di dalam `$(…)`, `<(…)`, dan sejenisnya dinilai seperti perintah lain. */
	substitutions(w: Word, s: State): void {
		for (const p of w.parts) {
			if (p.t === "arith" && this.unsafeArithmetic(p.source, s)) throw new Unparseable("arithmetic");
			for (const script of scriptsIn([p])) this.script(script, s);
		}
	}

	private partValues(p: Part, s: State): { values: string[]; split: boolean } {
		if (p.t === "text") return { values: [p.v], split: false };
		if (p.t === "arith") return { values: [UNKNOWN.output], split: false };
		if (p.t === "cmd") return { values: [p.via === "subst" ? UNKNOWN.output : "/dev/fd/63"], split: !p.quoted };
		const known = s.vars.get(p.name);
		if (known) return { values: p.plain ? known : [UNKNOWN.output], split: !p.quoted };
		if (p.plain && p.name === "HOME") return { values: [this.ctx.home], split: !p.quoted };
		if (p.plain && p.name === "PWD" && s.cwds.every((c) => c !== null)) return { values: s.cwds as string[], split: !p.quoted };
		return { values: [/^[@*#?$!0-9-]$/.test(p.name) ? UNKNOWN.output : UNKNOWN.env], split: !p.quoted };
	}

	/** Semua kemungkinan hasil satu kata; setiap kemungkinan adalah nol atau lebih argumen. */
	resolve(w: Word, s: State): string[][] {
		let alts: { args: string[]; cur: string | null }[] = [{ args: [], cur: null }];
		for (const [i, p] of w.parts.entries()) {
			const { values, split } = this.partValues(p, s);
			const next: typeof alts = [];
			for (const a of alts) {
				for (const v of values) {
					const args = [...a.args];
					let cur = a.cur;
					if (p.t === "text") cur = (cur ?? "") + (p.quoted ? p.v : this.unquoted(p.v, i === 0, w.parts.length > 1));
					else if (!split) cur = (cur ?? "") + v;
					else {
						// Ekspansi tanpa kutip dipecah di spasi, dan karakter glob di dalamnya menjadi aktif.
						// Di dalam pola, garis miring terbalik dari nilai variabel ikut berfungsi sebagai escape.
						const active = v.includes("\\") && /[*?[]/.test(v) ? UNKNOWN.output : markGlob(v);
						const bits = active.split(/[ \t\n]+/);
						bits.forEach((bit, k) => {
							if (k > 0 && cur !== null) {
								args.push(cur);
								cur = null;
							}
							if (bit) cur = (cur ?? "") + bit;
						});
					}
					next.push({ args, cur });
				}
			}
			if (next.length > MAX_ALTERNATIVES) return [[UNKNOWN.output]];
			alts = next;
		}
		return alts.map((a) => (a.cur === null ? a.args : [...a.args, a.cur]).map(pairBrackets));
	}

	private unquoted(v: string, first: boolean, more: boolean): string {
		// `~$x` dan `~"x"` tidak diekspansi bash: awalan tilde harus seluruhnya teks biasa.
		if (first && v.startsWith("~") && !(more && !v.includes("/"))) {
			const m = /^~([^/]*)/.exec(v)!;
			// `~nama`, `~+`, dan `~-` menunjuk folder yang tidak kita ketahui.
			return (m[1] === "" ? this.ctx.home : UNKNOWN.env) + markGlob(v.slice(m[0].length));
		}
		// Bash juga mengekspansi tilde di argumen berbentuk `nama=~/path`.
		const named = first ? /^[A-Za-z_]\w*=/.exec(v) : null;
		if (named) return markGlob(v.replace(/([=:])~(?=[/:]|$)/g, (_, sep: string) => sep + this.ctx.home));
		return markGlob(v);
	}

	/** Variabel environment yang dibaca kata ini dan tidak diisi di perintah yang sama. */
	private envRefs(w: Word, s: State): string[] {
		return w.parts.flatMap((p) => (p.t === "var" && !s.vars.has(p.name) ? [p.name] : p.t === "arith" ? [...p.source.matchAll(/[A-Za-z_]\w*/g)].map(([n]) => n).filter((n) => !s.vars.has(n)) : []));
	}

	// --- perintah sederhana ---------------------------------------------------------------------------------------------

	private redirectsOnly(redirects: Redirect[], s: State): void {
		const unit = this.unit("", s);
		for (const r of redirects) this.redirect(r, s, unit);
	}

	private unit(source: string, s: State): Unit {
		const unit: Unit = { source, redirects: [], env: [], findings: [], writes: false, touches: [] };
		const cwd = s.cwds.length === 1 ? s.cwds[0] : null;
		const at = cwd ? realTarget(cwd) : null;
		if (at && isInside(at, this.places.project)) unit.at = at.slice(this.places.project.length).replace(/^\//, "");
		this.units.push(unit);
		return unit;
	}

	private simple(c: Simple, from: State, before: Command[], after: Command[]): { ok: State; fail: State } {
		const unit = this.unit(c.source, from);
		const all = [...c.words, ...c.assigns.map((a) => a.value), ...c.redirects.map((r) => r.target)];
		for (const w of all) {
			this.substitutions(w, from);
			for (const name of this.envRefs(w, from)) if (!SAFE_VAR.test(name)) add(unit, "secret", "secret_env", name, false);
		}
		for (const r of c.redirects) this.redirect(r, from, unit);

		if (!c.words.length) {
			const next = copy(from);
			for (const a of c.assigns) {
				if (LOADER_VAR.test(a.name)) add(unit, "unknown", "env_override", a.name, false);
				const tilde = a.value.parts.some((p) => p.t === "text" && !p.quoted && p.v.includes(":~"));
				const values = tilde ? [UNKNOWN.output] : this.resolve(a.value, from).map((args) => args.join(" "));
				next.vars.set(a.name, a.append || values.length > MAX_ALTERNATIVES ? [UNKNOWN.output] : values.map(plainGlob));
			}
			return { ok: next, fail: next };
		}

		const alternatives = c.words.reduce<string[][]>(
			(acc, w) => {
				const word = this.resolve(w, from);
				return acc.length * word.length > MAX_ALTERNATIVES ? [] : acc.flatMap((a) => word.map((args) => [...a, ...args]));
			},
			[[]],
		);
		const runs = alternatives.length ? alternatives : [[UNKNOWN.output]];
		const reading = runs.every((argv) => argv[0] === "read");
		for (const a of c.assigns) {
			unit.env.push(`${a.name}=${this.resolve(a.value, from).map((x) => x.join(" ")).join("|")}`);
			if (HARMLESS_PREFIX.test(a.name) || (reading && a.name === "IFS")) continue;
			add(unit, "unknown", "env_override", a.name, !LOADER_VAR.test(a.name));
		}
		if (runs.length === 1 && !runs[0]!.some((a) => isDynamic(a)) && !unit.env.some(isDynamic)) unit.argv = runs[0]!.map(plainGlob);

		let next: { ok: State; fail: State } = { ok: from, fail: from };
		for (const argv of runs) {
			// Kata pertama yang kosong setelah ekspansi (`$KOSONG perintah`) menggeser perintahnya.
			if (!argv.length) continue;
			next = this.run(argv, from, unit, { before, after, stdin: c.redirects.some((r) => r.op.startsWith("<") || r.op === "heredoc") || before.length > 0 }) ?? next;
		}
		return next;
	}

	run(argv: string[], s: State, unit: Unit, pipe: Pipe): { ok: State; fail: State } | null {
		this.ctx.trace?.(argv);
		const invocation = new Invocation(this, argv, s, unit, pipe);
		if (isDynamic(argv[0]!) || hasGlob(argv[0]!)) {
			invocation.ask("unknown", "dynamic_command", undefined, false);
			return null;
		}
		const name = invocation.name;
		const spec = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]! : fallback;
		spec(invocation);
		return invocation.next;
	}

	private redirect(r: Redirect, s: State, unit: Unit): void {
		if (r.op === "heredoc" || r.op === "<<<") return;
		for (const args of this.resolve(r.target, s)) {
			const target = args.length === 1 ? args[0]! : UNKNOWN.output;
			unit.redirects.push(`${r.op} ${plainGlob(target)}`);
			// `2>&1`, `>&2`, `<&-`.
			if ((r.op === ">&" || r.op === "<&") && /^(?:\d+-?|-)$/.test(target)) continue;
			const io = new Invocation(this, ["", target], s, unit, { before: [], after: [], stdin: false });
			if (/^\/dev\/(?:tcp|udp)\//.test(target)) io.ask("network", "network", plainGlob(target));
			else if (r.op === "<" || r.op === "<&") io.reads(target);
			else io.writes(target);
		}
	}

	/** Semua perintah sebelum [unit] di baris ini hanya membaca. */
	untouched(unit: Unit): boolean {
		return this.units.every((u) => u === unit || (!u.writes && u.findings.length === 0));
	}

	/** Baris perintah di dalam perintah lain (`bash -c "…"`), dinilai dengan keadaan baru. */
	nested(source: string, s: State): void {
		this.script(parseShell(source, this.depth + 1), { vars: new Map(), cwds: s.cwds });
	}
}

interface Pipe {
	before: Command[];
	after: Command[];
	/** Masukan standar datang dari pipa atau berkas. */
	stdin: boolean;
}

/** Satu pemanggilan perintah dengan argumen yang sudah dihitung; dipakai aturan tiap perintah di commands.ts. */
export class Invocation {
	readonly argv: string[];
	readonly name: string;
	readonly args: string[];
	readonly pipe: Pipe;
	next: { ok: State; fail: State } | null = null;
	private readonly az: Analyzer;
	private readonly s: State;
	private readonly unit: Unit;

	constructor(az: Analyzer, argv: string[], s: State, unit: Unit, pipe: Pipe) {
		this.az = az;
		this.argv = argv;
		this.s = s;
		this.unit = unit;
		this.pipe = pipe;
		const first = argv[0] ?? "";
		// Program sistem yang ditulis lengkap dengan path-nya sama dengan namanya.
		this.name = /^(?:\/usr\/local|\/usr|\/opt\/homebrew|\/data\/data\/com\.termux\/files\/usr)?\/s?bin\/[^/]+$/.test(first) ? basename(first) : first;
		this.args = argv.slice(1);
	}

	get project(): string {
		return this.az.places.project;
	}
	get places(): Places {
		return this.az.places;
	}
	/** Folder kerja bila hanya ada satu kemungkinan. */
	get cwd(): string | null {
		return this.s.cwds.length === 1 ? this.s.cwds[0]! : null;
	}

	ask(category: Category, reason: Reason, detail?: string, always = true): void {
		add(this.unit, category, reason, detail === undefined ? undefined : plainGlob(detail).replace(/[\ue004-\ue006]/g, "…"), always);
	}

	/** Semua letak yang mungkin ditunjuk sebuah argumen; null bila tidak bisa dipastikan. */
	targets(arg: string): string[] | null {
		if (isDynamic(arg)) return null;
		const out = new Set<string>();
		for (const cwd of this.s.cwds) {
			if (cwd === null && !plainGlob(arg).startsWith("/")) return null;
			const base = cwd ?? "/";
			const names = hasGlob(arg) ? expandGlob(arg, base) : [arg];
			if (!names) return null;
			for (const n of names) {
				const t = realTarget(resolve(base, n));
				if (!t) return null;
				out.add(t);
			}
		}
		return [...out];
	}

	/** Isi berkas ini dibaca. */
	reads(...args: string[]): void {
		for (const arg of args) {
			if (arg === "" || arg === "-" || arg === "/dev/fd/63") continue;
			if (arg.includes(UNKNOWN.found) && !/[\ue004\ue005]/.test(arg)) continue;
			const targets = this.targets(arg);
			if (!targets) this.ask("unknown", "dynamic_path", arg, false);
			else for (const t of targets) if (isSecretPath(t, this.places)) this.ask("secret", "secret_read", this.show(t));
		}
	}

	/** Berkas ini ditulis, dibuat, atau dipindah. */
	writes(...args: string[]): void {
		for (const arg of args) {
			if (/^\/dev\/(?:null|stdout|stderr|tty|fd\/\d+)$/.test(arg)) continue;
			const targets = arg === "" ? null : this.targets(arg);
			if (!targets) {
				this.ask("unknown", "dynamic_path", arg, false);
				continue;
			}
			for (const t of targets) {
				const home = realTarget(this.places.home) ?? this.places.home;
				if (!isInside(t, this.project)) this.ask("outside", "outside_write", this.show(t));
				// ghc dijalankan di folder home: setelan shell dan program ada "di dalam proyek".
				else if (runsByItself(t, this.project) || (isInside(home, this.project) && t.slice(home.length).startsWith("/."))) this.ask("outside", "self_running", this.show(t));
				else if (isSecretPath(t, this.places)) this.ask("secret", "secret_write", this.show(t));
				else {
					this.unit.writes = true;
					this.unit.touches.push(this.show(t));
				}
			}
		}
	}

	/** Mengubah berkas proyek tanpa menyebut path-nya (git, format). */
	changesProject(): void {
		this.unit.writes = true;
		this.unit.touches.push("*");
	}

	searchesFiles(): void {
		this.az.redact = true;
	}

	insideProject(arg: string): boolean {
		return this.targets(arg)?.every((t) => isInside(t, this.project)) ?? false;
	}

	exists(arg: string): boolean {
		return this.targets(arg)?.some((t) => existsSync(t)) ?? false;
	}

	/** Menjalankan perintah lain dengan argumen ini (`env`, `timeout`, `xargs`). */
	inner(argv: string[]): void {
		if (argv.length) this.next = this.az.run(argv, this.s, this.unit, this.pipe) ?? this.next;
	}

	/** Perintah yang sama di folder lain (`git -C`, `make -C`). */
	at(dir: string): Invocation | null {
		const targets = this.targets(dir);
		return targets && new Invocation(this.az, this.argv, { ...this.s, cwds: targets }, this.unit, this.pipe);
	}

	shell(source: string): void {
		this.az.nested(source, this.s);
	}

	cd(dir: string): void {
		const targets = this.targets(dir);
		const ok = { ...copy(this.s), cwds: targets ?? [null] };
		// Folder yang sudah ada tidak akan gagal dibuka, kecuali perintah sebelumnya di baris ini mengubah sesuatu.
		const sure = targets?.length === 1 && this.az.untouched(this.unit) && existsSync(targets[0]!) && statSync(targets[0]!).isDirectory();
		this.next = { ok, fail: sure ? ok : this.s };
	}

	/** Variabel yang diisi perintah ini, dengan nilai dari luar atau yang disebut. */
	sets(values: Record<string, string>): void {
		const s = copy(this.s);
		for (const [name, v] of Object.entries(values)) {
			if (LOADER_VAR.test(name)) this.ask("unknown", "env_override", name, false);
			s.vars.set(name, [v]);
		}
		this.next = { ok: s, fail: s };
	}

	show(target: string): string {
		if (isInside(target, this.project)) return target.slice(this.project.length + 1) || ".";
		const home = realTarget(this.places.home) ?? this.places.home;
		return isInside(target, home) ? `~${target.slice(home.length)}` : target;
	}
}

function add(unit: Unit, category: Category, reason: Reason, detail: string | undefined, always: boolean): void {
	const f: Finding = { category, reason, ...(detail !== undefined && { detail }), always };
	if (!unit.findings.some((x) => x.category === f.category && x.reason === f.reason && x.detail === f.detail && x.always === f.always)) unit.findings.push(f);
}

function markGlob(v: string): string {
	return v.replace(/[*?[\]]/g, (c) => (c === "*" ? GLOB.star : c === "?" ? GLOB.one : c === "[" ? GLOB.open : GLOB.close));
}

/** `[` tanpa pasangan `]` adalah teks biasa, termasuk perintah `[` sendiri. */
function pairBrackets(v: string): string {
	const open = v.indexOf(GLOB.open);
	const close = v.lastIndexOf(GLOB.close);
	if (open < 0 && close < 0) return v;
	return [...v].map((c, i) => (c === GLOB.open && !(i < close) ? "[" : c === GLOB.close && !(open >= 0 && open < i) ? "]" : c)).join("");
}

const copy = (s: State): State => ({ vars: new Map(s.vars), cwds: s.cwds });

function merge(a: State, b: State): State {
	if (a === b) return a;
	const vars = new Map<string, string[]>();
	for (const name of new Set([...a.vars.keys(), ...b.vars.keys()])) {
		// Diisi di satu cabang saja: di cabang lain nilainya dari environment, atau kosong.
		const values = [...new Set([...(a.vars.get(name) ?? [UNKNOWN.env, ""]), ...(b.vars.get(name) ?? [UNKNOWN.env, ""])])];
		vars.set(name, values.length > MAX_ALTERNATIVES ? [UNKNOWN.env] : values);
	}
	return { vars, cwds: [...new Set([...a.cwds, ...b.cwds])] };
}

/** Sebelum badan perulangan dinilai: yang diubah di dalamnya bisa sudah berubah sejak putaran sebelumnya. */
function forgetAssigned(s: State, body: Script): State {
	const next = copy(s);
	let moves = false;
	const visit = (items: Script): void => {
		for (const c of items.flatMap((i) => i.parts).flatMap((p) => p.commands)) {
			if (c.t === "simple") {
				for (const a of c.assigns) next.vars.set(a.name, [UNKNOWN.output]);
				const first = c.words[0]?.parts.map((p) => (p.t === "text" ? p.v : "\0")).join("") ?? "";
				// `cd` bisa tersembunyi di balik kata yang dihitung (`$x`, `command cd`, `eval`).
				if (/^(?:cd|pushd|popd|command|builtin|eval|read|export|declare|local|typeset|mapfile|readarray|unset)$/.test(first) || first.includes("\0")) {
					if (first !== "read") moves = true;
					for (const w of c.words.slice(1)) for (const p of w.parts) if (p.t === "text") next.vars.set(p.v.split("=")[0]!, [UNKNOWN.output]);
				}
			} else if (c.t === "group") visit(c.body);
			else if (c.t === "if") [...c.conds, ...c.bodies].forEach(visit);
			else if (c.t === "loop") [c.cond, c.body].forEach(visit);
			else if (c.t === "for") {
				next.vars.set(c.name, [UNKNOWN.output]);
				visit(c.body);
			}
		}
	};
	visit(body);
	if (moves) next.cwds = [null];
	return next;
}

export function analyze(command: string, ctx: PolicyContext): Analysis {
	const az = new Analyzer(ctx);
	try {
		az.script(parseShell(command), az.start());
	} catch (e) {
		if (!(e instanceof Unparseable) && !(e instanceof RangeError)) throw e;
		const what = e instanceof Unparseable ? e.what : "nesting";
		return { units: [{ source: command.trim(), redirects: [], env: [], writes: true, touches: ["*"], findings: [{ category: "unknown", reason: "unparseable", detail: what, always: false }] }], unparseable: what, redact: false };
	}
	return { units: az.units, redact: az.redact };
}
