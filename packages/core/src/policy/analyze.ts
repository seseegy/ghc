/**
 * Dari baris perintah menjadi daftar tindakan. Prinsipnya kebalikan dari daftar larangan: hanya bentuk yang dikenali aman
 * yang lolos, sisanya menghasilkan temuan yang harus ditanyakan.
 *
 * Nilai yang tidak bisa dipastikan ditandai karakter khusus di dalam kata, supaya pemeriksaan path bisa membedakan "berkas
 * bernama x" dari "berkas yang namanya baru diketahui saat berjalan".
 */

import { existsSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { COMMANDS, fallback, listsNames, printsNumber } from "./commands.ts";
import { expandGlob, GLOB, hasGlob, isInside, isSecretPath, plainGlob, type Places, realTarget, runsByItself } from "./paths.ts";
import { type AndOr, type Command, type Part, parseShell, type Pipeline, type Redirect, type Script, scriptsIn, type Simple, Unparseable, type Word } from "./shell.ts";
import type { Analysis, Category, Finding, PolicyContext, Reason, Unit } from "./types.ts";

/**
 * Nilai yang tidak diketahui: dari environment, dari keluaran perintah, nama berkas dari `find` yang sudah tersaring, satu
 * angka atau sidik (tidak bisa menjadi opsi), baris dari `read`, dan daftar nama berkas.
 */
export const UNKNOWN = { env: "\ue004", output: "\ue005", found: "\ue006", number: "\ue007", line: "\ue008", names: "\ue009" } as const;
/** Ditambahkan di belakang nilai tak dikenal yang tidak dikutip: bash memecahnya, jadi isinya bisa menjadi beberapa argumen. */
export const SPLIT = "\ue00a";
const ANY_UNKNOWN = /[\ue004-\ue00a]/;
/** Untuk ditampilkan: nilai tak dikenal menjadi "…". */
export const shown = (s: string): string => plainGlob(s).replace(/[\ue004-\ue00a]+/g, "…");
/** `$!`, `$?`, `$$`, dan `$#` selalu angka. */
const NUMERIC_VAR = /^[!?$#]$/;
export const isDynamic = (s: string): boolean => ANY_UNKNOWN.test(s);

interface State {
	/** Nilai yang mungkin untuk variabel yang diisi di perintah ini. */
	vars: Map<string, string[]>;
	/** Folder kerja yang mungkin; null = tidak diketahui. */
	cwds: (string | null)[];
	/** Masukan standar berisi daftar nama berkas (`git ls-files | while read f`). */
	names?: boolean;
}

const MAX_ALTERNATIVES = 48;
const SAFE_VAR =
	/^(?:HOME|PWD|OLDPWD|USER|LOGNAME|SHELL|PATH|LANG|LC_\w+|TERM|COLORTERM|TZ|TMPDIR|HOSTNAME|NODE_ENV|CI|EDITOR|VIRTUAL_ENV|JAVA_HOME|ANDROID_HOME|GOPATH|CARGO_HOME|NVM_DIR|XDG_\w+|LINES|COLUMNS|RANDOM|SECONDS|LINENO|SHLVL|BASH_VERSION|UID|EUID|PPID|IFS|OSTYPE|HOSTTYPE|[@*#?$!0-9-]|PIPESTATUS|REPLY|OPTARG|OPTIND)$/;
/** Variabel yang mengubah program apa yang dijalankan, atau bagaimana. */
const LOADER_VAR =
	/^(?:PATH|IFS|OPTIND|RANDOM|SRANDOM|HISTCMD|SECONDS|LINENO|BASHPID|BASH_\w+|EPOCH\w+|TEXTDOMAIN\w*|ENV|BASH_ENV|SHELLOPTS|BASHOPTS|PS[0-4]|PROMPT_COMMAND|CDPATH|GLOBIGNORE|HOME|LD_\w+|DYLD_\w+|NODE_(?:OPTIONS|PATH|EXTRA_CA_CERTS|TLS_REJECT_UNAUTHORIZED)|PYTHON(?:PATH|STARTUP|HOME|INSPECT|BREAKPOINT)|PERL\w*|RUBY(?:OPT|LIB)|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|MAVEN_OPTS|GRADLE_\w+|GIT_\w+|SSH_\w+|\w*EDITOR|VISUAL|\w*PAGER|LESS\w*|RIPGREP_CONFIG_PATH|GREP_OPTIONS|\w*_(?:proxy|PROXY)|npm_config_\w+|NPM_CONFIG_\w+|PIP_\w+|UV_\w+|CARGO_\w+|RUSTC\w*|RUSTFLAGS|GOFLAGS|GOPROXY|CC|CXX|MAKEFLAGS|XDG_\w+|DOCKER_HOST|KUBECONFIG|AWS_\w+|GRIPHUB\w*|PI_\w+)$/;
/** Awalan `NAMA=nilai perintah` yang lazim dan tidak mengubah program yang dijalankan. */
const HARMLESS_PREFIX = /^(?:NODE_ENV|CI|TZ|LANG|LC_\w+|TERM|COLUMNS|LINES|FORCE_COLOR|NO_COLOR|CLICOLOR(?:_FORCE)?|DEBUG|VERBOSE|PORT|HOST|RUST_(?:BACKTRACE|LOG)|PYTHON(?:UNBUFFERED|DONTWRITEBYTECODE|HASHSEED|UTF8)|HUSKY|DOCKER_BUILDKIT|BUILDKIT_PROGRESS|VITEST\w*|JEST_\w+|DOTENV_CONFIG_QUIET)$/;

/** Keluarga alat yang membaca environment untuk menentukan program, berkas, atau alamat yang dipakainya. */
const TOOL_VAR =
	/^(?:NODE_|NPM|PYTHON|PYENV|PIP|UV_|VIRTUAL_ENV|CONDA|POETRY|RUST|CARGO|GO[A-Z]|PHP|RUBY|GEM_|BUNDLE_|RBENV|PERL|LUA|JAVA_|JDK_|MAVEN|GRADLE|DOTNET|COMPOSER|YARN|PNPM|BUN_|DENO_|COREPACK|NVM_|GIT|GH_|GLAB|SSH|DOCKER|BUILDX|BUILDKIT|COMPOSE_|PODMAN|CONTAINER|KUBE|HELM|TF_|TERRAFORM|ANSIBLE|AWS_|HOMEBREW|APT_|DPKG|SYSTEMD|DBUS|LD_|DYLD_|GCONV|LOCPATH|NLSPATH|TEXTDOMAIN|TERM|TAR_|GZIP|BZIP|XZ_|ZSTD_|UNZIP|ZIPINFO|MAN|LESS|BAT_|RIPGREP|FD_|JQ_|CURL|WGET|OPENSSL|SSL|FLUTTER|PUB_|ANDROID|NODENV|NUGET|PLAYWRIGHT|PUPPETEER|CYPRESS|ELECTRON|TURBO_|NX_|VAULT_|CLOUDSDK|MISE|ASDF|DIRENV|GRIPHUB|PI_|XDG_)/i;
/** Nama yang lazim dipakai program sendiri untuk data, bukan setelan alat yang dikenal. */
const DATA_VAR = /^(?:FOO|BAR|BAZ|VERSION|TAG|NAME|BRANCH|STAGE|ENVIRONMENT|USERNAME|EMAIL|DOMAIN|(?:\w+_)?(?:URL|URI|HOST|PORT|KEY|SECRET|TOKEN|ID|USER|NAME|PASSWORD|EMAIL|ENV|MODE|LEVEL|VERSION|TAG|BRANCH|DATE|COUNT|ENABLED|DISABLED|DEBUG|TIMEOUT|DIR|FILE|REGION|BUCKET|DB|SCHEMA)|(?:VITE|REACT_APP|NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|MY|APP|API|SKIP|ENABLE|DISABLE|USE|BUILD|TEST|FEATURE)_\w+|PG(?:HOST|PORT|USER|DATABASE)|MSG|[A-Z])$/;
/**
 * Boleh diekspor tanpa ditanya. Daftarnya daftar izin: variabel yang tidak dikenal bisa saja dibaca program berikutnya,
 * misalnya `GREP` oleh zgrep. Nama berhuruf kecil jarang dipakai program, kecuali keluarga di atas dan proxy.
 */
const mayExport = (name: string): boolean => HARMLESS_PREFIX.test(name) || (!TOOL_VAR.test(name) && !LOADER_VAR.test(name) && !/proxy$/i.test(name) && (/[a-z]/.test(name) || DATA_VAR.test(name)));

class Analyzer {
	readonly units: Unit[] = [];
	readonly ctx: PolicyContext;
	readonly places: Places;
	redact = false;
	/** Tautan yang dibuat di baris ini: letak di baliknya belum bisa diperiksa. */
	readonly links = new Set<string>();
	/** Variabel `readonly`: pengisian berikutnya gagal, jadi nilai lamanya masih mungkin. */
	readonly fixed = new Set<string>();
	/** Perintah yang menerima keluaran dari kelompok di luar perintah ini, dan apakah keluarannya ditampung di tempat lain. */
	private outer: Command[] = [];
	private captured = false;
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

	private repeating(first: number): void {
		for (const u of this.units.slice(first)) u.repeats = true;
	}

	private andOr(item: AndOr, from: State): State {
		const first = this.units.length;
		let r = this.pipeline(item.parts[0]!, from);
		item.ops.forEach((op, i) => {
			const next = this.pipeline(item.parts[i + 1]!, op === "&&" ? r.ok : r.fail);
			r = op === "&&" ? { ok: next.ok, fail: merge(r.fail, next.fail) } : { ok: merge(r.ok, next.ok), fail: next.fail };
		});
		if (item.background) this.repeating(first);
		return item.background ? from : merge(r.ok, r.fail);
	}

	private pipeline(p: Pipeline, from: State): { ok: State; fail: State } {
		if (p.commands.length === 1) {
			const r = this.command(p.commands[0]!, from, null, null);
			return p.negated ? { ok: r.fail, fail: r.ok } : r;
		}
		// Setiap bagian pipa berjalan di subshell: perubahannya tidak terbawa keluar.
		p.commands.forEach((c, i) => this.command(c, from, p.commands.slice(0, i), p.commands.slice(i + 1)));
		return { ok: from, fail: from };
	}

	private command(c: Command, from: State, before: Command[] | null, after: Command[] | null): { ok: State; fail: State } {
		if (c.t === "simple") return this.simple(c, from, before ?? [], after ?? []);
		if (c.redirects.length) this.redirectsOnly(c.redirects, from);
		return this.inside([...(after ?? []), ...this.outer], this.captured || storesOutput(c.redirects), () => this.compound(c, before?.length ? { ...from, names: listsNames(before) } : c.redirects.some((r) => r.op.startsWith("<") || r.op === "heredoc") ? { ...from, names: this.readsNames(c.redirects) } : from, from));
	}

	/** Menilai [work] dengan mengetahui ke mana keluarannya pergi. */
	private inside<T>(outer: Command[], captured: boolean, work: () => T): T {
		const [o, c] = [this.outer, this.captured];
		this.outer = outer;
		this.captured = captured;
		try {
			return work();
		} finally {
			this.outer = o;
			this.captured = c;
		}
	}

	/** `done < <(git ls-files)`. */
	private readsNames(redirects: Redirect[]): boolean {
		return redirects.every((r) => r.op !== "<" || (r.target.parts.length === 1 && r.target.parts[0]!.t === "cmd" && printsNames(r.target.parts[0]!.script))) && !redirects.some((r) => r.op === "heredoc" || r.op === "<<<");
	}

	private compound(c: Exclude<Command, Simple>, from: State, outside: State): { ok: State; fail: State } {
		const first = this.units.length;
		const same = (s: State) => ({ ok: { ...s, names: outside.names }, fail: { ...s, names: outside.names } });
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
				const end = this.script(c.body, this.script(c.cond, loop));
				this.repeating(first);
				return same(merge(from, end));
			}
			case "for": {
				const values = c.words ? c.words.flatMap((w) => this.resolve(w, from).flat()).flatMap((v) => this.spacedMatches(v, from)) : [UNKNOWN.output];
				if (c.words) for (const w of c.words) this.substitutions(w, from);
				if (LOADER_VAR.test(c.name) || !this.mayAssign(c.name)) add(this.unit(`for ${c.name} in`, from), "unknown", "env_override", c.name, false);
				const loop = forgetAssigned(from, c.body);
				loop.vars.set(c.name, values.length > MAX_ALTERNATIVES ? [UNKNOWN.output] : values);
				const end = this.script(c.body, loop);
				this.repeating(first);
				return same(merge(from, end));
			}
			case "test": {
				// `x='a[$(perintah)]'; [[ x -eq 1 ]]`: kedua sisi dihitung sebagai aritmetika, termasuk isi variabel yang disebut namanya.
				const words = c.words.map((w) => this.resolve(w, from).flat().join(" "));
				words.forEach((op, i) => {
					// `[[ -v a[$(perintah)] ]]` menjalankan isinya.
					if (/^-[vR]$/.test(op) && !/^\w+$/.test(words[i + 1] ?? "")) throw new Unparseable("arithmetic");
					if (/^-(?:eq|ne|lt|le|gt|ge)$/.test(op) && [words[i - 1], words[i + 1]].some((x) => x === undefined || !this.countsSafely(x, from))) throw new Unparseable("arithmetic");
				});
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

	/** Aritmetika yang memakai variabel berisi teks yang diisi di perintah ini, atau keluaran perintah yang belum tentu angka. */
	private unsafeArithmetic(source: string, s: State): boolean {
		return [...source.matchAll(/[A-Za-z_]\w*/g)].some(([name]) => (s.vars.get(name) ?? []).some((v) => !/^[-\d\ue007\ue00a]*$/.test(v)));
	}

	/** Teks ini aman dihitung: angka, atau nama variabel yang isinya angka atau datang dari luar. */
	private countsSafely(text: string, s: State): boolean {
		return /^[-+*\s\w\ue004\ue007\ue00a]*$/.test(text) && !this.unsafeArithmetic(text.replace(/[\ue004-\ue00a]/g, " "), s);
	}

	/** Mengisi variabel ini tidak mengganti program: variabelnya tidak ada di environment, atau bukan milik alat yang dikenal. */
	private mayAssign(name: string): boolean {
		return (this.ctx.env ?? process.env)[name] === undefined || mayExport(name);
	}

	/** Temuan untuk mengisi atau mengekspor variabel [name]. */
	assigns(unit: Unit, name: string, exported: boolean): void {
		if (LOADER_VAR.test(name)) add(unit, "unknown", "env_override", name, false);
		else if (exported ? !mayExport(name) : !this.mayAssign(name)) add(unit, "unknown", "env_override", name, true);
	}

	/** Isi variabel sesudah diisi [values]. */
	bound(name: string, values: string[], s: State): string[] {
		return this.fixed.has(name) ? [...new Set([...(s.vars.get(name) ?? [UNKNOWN.env]), ...values])] : values;
	}

	// --- kata -----------------------------------------------------------------------------------------------------------

	/** Perintah di dalam `$(…)`, `<(…)`, dan sejenisnya dinilai seperti perintah lain. */
	substitutions(w: Word, s: State): void {
		for (const p of w.parts) {
			// Isi `$(…)` di dalam aritmetika dihitung lagi, jadi harus pasti angka.
			if (p.t === "arith" && (this.unsafeArithmetic(p.source.replace(/\$\([^)]*\)/g, " "), s) || !p.subs.every(printsCount))) throw new Unparseable("arithmetic");
			for (const script of scriptsIn([p])) this.inside([], true, () => this.script(script, s));
		}
	}

	private partValues(p: Part, s: State): { values: string[]; split: boolean } {
		if (p.t === "text") return { values: [p.v], split: false };
		if (p.t === "arith") return { values: [UNKNOWN.number], split: false };
		if (p.t === "cmd") return { values: [p.via !== "subst" ? "/dev/fd/63" : printsCount(p.script) ? UNKNOWN.number : printsNames(p.script) ? UNKNOWN.names : UNKNOWN.output], split: !p.quoted };
		const known = s.vars.get(p.name);
		if (known) return { values: p.plain ? known : [UNKNOWN.output], split: !p.quoted };
		if (p.plain && p.name === "HOME") return { values: [this.ctx.home], split: !p.quoted };
		if (p.plain && p.name === "PWD" && s.cwds.every((c) => c !== null)) return { values: s.cwds as string[], split: !p.quoted };
		if (NUMERIC_VAR.test(p.name) && p.plain) return { values: [UNKNOWN.number], split: !p.quoted };
		// `${HOME:+-v}` berisi teks yang ditulis di perintah ini, bukan isi environment.
		return { values: [/^[@*#?$!0-9-]$/.test(p.name) || !p.plain ? UNKNOWN.output : UNKNOWN.env], split: !p.quoted };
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
						const bits = active.split(/[ \t\n]+/).map((bit) => (/[\ue005\ue008\ue009]/.test(bit) ? bit + SPLIT : bit));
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
				// Variabel yang sudah ada di environment ikut berubah bagi program berikutnya, walau tidak diekspor lagi.
				this.assigns(unit, a.name, false);
				const tilde = a.value.parts.some((p) => p.t === "text" && !p.quoted && p.v.includes(":~"));
				// Nilai penugasan tidak dipecah di spasi.
				const values = tilde ? [UNKNOWN.output] : this.resolve(a.value, from).map((args) => args.join(" ").replaceAll(SPLIT, ""));
				// `pids+=" $!"`: awalnya kosong, atau berisi nilai dari luar.
				const numbers = a.append && [...values, ...(from.vars.get(a.name) ?? [])].every((v) => NUMBERS.test(v));
				next.vars.set(a.name, numbers ? [from.vars.has(a.name) ? UNKNOWN.number : UNKNOWN.env] : a.append || values.length > MAX_ALTERNATIVES ? [UNKNOWN.output] : this.bound(a.name, values.map(plainGlob), from));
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
			const simple = this.resolve(a.value, from).every((x) => /^(?:ignore|default|error|always|once|module)?$/.test(x.join(" ")));
			if (HARMLESS_PREFIX.test(a.name) || (reading && a.name === "IFS") || (a.name === "PYTHONWARNINGS" && simple)) continue;
			add(unit, "unknown", "env_override", a.name, !LOADER_VAR.test(a.name));
		}
		if (runs.length === 1 && !runs[0]!.some((a) => isDynamic(a)) && !unit.env.some(isDynamic)) unit.argv = runs[0]!.map(plainGlob);

		let next: { ok: State; fail: State } = { ok: from, fail: from };
		const heredoc = c.redirects.findLast((r) => r.op === "heredoc" || r.op === "<<<");
		const texts = heredoc ? this.resolve({ parts: heredoc.target.parts.map((p) => (p.t === "text" ? { ...p, quoted: true } : p)) }, from) : [];
		const pipe: Pipe = {
			before,
			after: [...after, ...this.outer],
			stdin: c.redirects.some((r) => r.op.startsWith("<") || r.op === "heredoc") || before.length > 0,
			redirected: c.redirects.some((r) => r.op.startsWith("<") || r.op === "heredoc"),
			captured: this.captured || storesOutput(c.redirects),
			...(texts.length === 1 && { input: texts[0]!.join(" ") }),
		};
		for (const argv of runs) {
			// Kata pertama yang kosong setelah ekspansi (`$KOSONG perintah`) menggeser perintahnya.
			if (!argv.length) continue;
			next = this.run(argv, from, unit, pipe) ?? next;
		}
		// `cd src < tidak-ada`: pengalihan yang gagal membuat perintahnya tidak jalan sama sekali.
		if (next.fail !== from && c.redirects.some(opensFile)) next = { ok: next.ok, fail: merge(from, next.fail) };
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
			const io = new Invocation(this, ["", target], s, unit, { before: [], after: [], stdin: false, redirected: false, captured: false });
			if (/^\/dev\/(?:tcp|udp)\//.test(target)) io.ask("network", "network", plainGlob(target));
			else if (r.op === "<" || r.op === "<&") io.reads(target);
			else io.writes(target);
		}
	}

	/** Semua perintah sebelum [unit] di baris ini hanya membaca. */
	untouched(unit: Unit): boolean {
		return this.units.every((u) => u === unit || (!u.writes && u.findings.length === 0));
	}

	/** Baris perintah di dalam perintah lain (`bash -c "…"`), dinilai dengan keadaan baru; `eval` memakai keadaan shell ini. */
	nested(source: string, s: State, pipe: Pipe, same: boolean): State {
		return this.inside(pipe.after, pipe.captured, () => this.script(parseShell(source, this.depth + 1), same ? s : { vars: new Map(), cwds: s.cwds }));
	}
}

interface Pipe {
	before: Command[];
	after: Command[];
	/** Masukan standar datang dari pipa atau berkas. */
	stdin: boolean;
	/** Masukannya diganti dengan `<` atau heredoc, jadi pipa di depannya tidak dibaca. */
	redirected: boolean;
	/** Keluarannya masuk ke variabel, argumen, atau berkas, bukan langsung ke hasil tool. */
	captured: boolean;
	/** Isi heredoc atau `<<<`; bisa memuat penanda nilai tak dikenal. */
	input?: string;
}

const opensFile = (r: Redirect): boolean => /^(?:<|>|>>|>\||&>|&>>|<>)$/.test(r.op) && r.target.parts.map((p) => (p.t === "text" ? p.v : "\0")).join("") !== "/dev/null";
/** Ada pengalihan keluaran ke berkas sungguhan. */
const storesOutput = (redirects: Redirect[]): boolean => redirects.some((r) => r.op !== "<" && opensFile(r));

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
		add(this.unit, category, reason, detail === undefined ? undefined : shown(detail), always);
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
				const t = follow(base, n, this.az.links);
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
			// Hanya nama utuhnya yang tersaring; `{}/../.env` menunjuk berkas lain.
			if (arg.replace(SPLIT, "") === UNKNOWN.found) continue;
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
			// Berkas bernama `-x` terbaca sebagai opsi begitu ada perintah yang memakai `*`.
			// Yang berspasi lalu `-` terpecah menjadi opsi saat dipakai lewat xargs atau `$(…)`.
			if (targets.some((t) => /^-|\s-/.test(basename(t)))) this.ask("unknown", "unknown_option", plainGlob(arg));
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

	/** Hanya mengubah catatan git (`git add`), bukan berkas di folder kerja. */
	changesIndex(): void {
		this.unit.writes = true;
	}

	/** Berkas ini ikut tertulis oleh perintah yang hanya menyebut foldernya. */
	alsoWrites(target: string): void {
		this.unit.touches.push(this.show(target));
	}

	/** Berkas proyek yang diubah perintah-perintah sebelum ini di baris yang sama. */
	touched(): string[] {
		return this.az.units.filter((u) => u !== this.unit).flatMap((u) => u.touches);
	}

	/** Perintah sebelumnya di baris ini membuat repo git baru. */
	startsRepo(): boolean {
		return this.az.units.some((u) => u !== this.unit && u.argv?.[0] === "git" && u.argv.includes("init"));
	}

	/** Folder kerja ini baru saja disalin atau dipindah ke sini oleh perintah sebelumnya. */
	copiedHere(): boolean {
		const here = this.cwd === null ? "" : this.show(this.cwd);
		return this.az.units.some((u) => /^(?:cp|mv)$/.test(u.argv?.[0] ?? "") && u.touches.some((t) => t === "." || here === t || here.startsWith(`${t}/`)));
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

	/**
	 * Menjalankan perintah lain dengan argumen ini (`env`, `timeout`, `xargs`). [here]: di shell yang sama, sehingga `cd` dan
	 * variabelnya terbawa; pembungkus lain adalah proses sendiri.
	 */
	inner(argv: string[], here = false, pipe: Partial<Pipe> = {}): void {
		if (!argv.length) return;
		const next = this.az.run(argv, this.s, this.unit, { ...this.pipe, ...pipe });
		if (here && next) this.next = next;
	}

	/** Tautan baru di baris ini. */
	linked(arg: string): void {
		for (const cwd of this.s.cwds) if (cwd !== null && !isDynamic(arg)) this.az.links.add(resolve(cwd, plainGlob(arg)));
	}

	/** Isi standar perintah ini berupa daftar nama berkas. */
	get readsNames(): boolean {
		return this.s.names === true && !this.pipe.redirected;
	}

	/** Perintah yang sama di folder lain (`git -C`, `make -C`). */
	at(dir: string): Invocation | null {
		const targets = this.targets(dir);
		return targets && new Invocation(this.az, this.argv, { ...this.s, cwds: targets }, this.unit, this.pipe);
	}

	shell(source: string, here = false): void {
		const end = this.az.nested(source, this.s, this.pipe, here);
		if (here) this.next = { ok: end, fail: end };
	}

	cd(dir: string): void {
		// `cd a/..` dihitung sebagai teks, sedangkan perintah lain mengikuti tautannya dulu.
		const physical = this.targets(dir);
		const logical = physical && !hasGlob(dir) ? this.s.cwds.flatMap((c) => (c === null ? [] : [realTarget(resolve(c, plainGlob(dir)))])) : [];
		const targets = physical && !logical.includes(null) ? [...new Set([...physical, ...(logical as string[])])] : null;
		const ok = { ...copy(this.s), cwds: targets ?? [null] };
		// Folder yang sudah ada tidak akan gagal dibuka, kecuali perintah sebelumnya di baris ini mengubah sesuatu.
		const sure = targets?.length === 1 && this.az.untouched(this.unit) && existsSync(targets[0]!) && statSync(targets[0]!).isDirectory();
		this.next = { ok, fail: sure ? ok : this.s };
	}

	/** Variabel yang diisi perintah ini, dengan nilai dari luar atau yang disebut. */
	sets(values: Record<string, string>): void {
		const s = copy(this.s);
		for (const [name, v] of Object.entries(values)) {
			this.az.assigns(this.unit, name, false);
			s.vars.set(name, this.az.bound(name, [v], this.s));
		}
		this.next = { ok: s, fail: s };
	}

	/** Variabel ini tidak bisa diisi lagi. */
	fixes(name: string): void {
		this.az.fixed.add(name);
	}

	exports(name: string): void {
		this.az.assigns(this.unit, name, true);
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

const copy = (s: State): State => ({ ...s, vars: new Map(s.vars) });

/**
 * Letak sebenarnya dari [path], sepotong demi sepotong seperti kernel: `tautan/..` adalah folder di atas sasarannya, bukan
 * folder yang memuat tautannya. Null bila melewati tautan yang baru dibuat di baris ini.
 */
function follow(base: string, path: string, links: ReadonlySet<string>): string | null {
	let cur = path.startsWith("/") ? "/" : base;
	const steps = path.split("/").filter((x) => x && x !== ".");
	for (const [i, step] of steps.entries()) {
		if (step === "..") {
			const real = realTarget(cur);
			if (!real) return null;
			cur = dirname(real);
		} else cur = resolve(cur, step);
		if (links.has(cur) && i < steps.length - 1) return null;
	}
	return realTarget(cur);
}

function merge(a: State, b: State): State {
	if (a === b) return a;
	const vars = new Map<string, string[]>();
	for (const name of new Set([...a.vars.keys(), ...b.vars.keys()])) {
		// Diisi di satu cabang saja: di cabang lain nilainya dari environment, atau kosong.
		const values = [...new Set([...(a.vars.get(name) ?? [UNKNOWN.env, ""]), ...(b.vars.get(name) ?? [UNKNOWN.env, ""])])];
		vars.set(name, values.length > MAX_ALTERNATIVES ? [UNKNOWN.env] : values);
	}
	return { ...a, vars, cwds: [...new Set([...a.cwds, ...b.cwds])] };
}

/** Teks yang hanya berisi angka, spasi, dan nilai yang pasti angka. */
const NUMBERS = /^[\d\s\ue007]*$/;

const single = (script: Script): Command[] | null => (script.length === 1 && script[0]!.parts.length === 1 && !script[0]!.background ? script[0]!.parts[0]!.commands : null);
const printsCount = (script: Script): boolean => printsNumber(single(script) ?? []);

const printsNames = (script: Script): boolean => listsNames(single(script) ?? []);

/** Sebelum badan perulangan dinilai: yang diubah di dalamnya bisa sudah berubah sejak putaran sebelumnya. */
function forgetAssigned(s: State, body: Script): State {
	const next = copy(s);
	let moves = false;
	// `pids="$pids $!"`: tetap daftar angka di setiap putaran.
	const assign = (name: string, value: Word) => {
		const before = next.vars.get(name);
		const counts = before?.every((v) => NUMBERS.test(v)) && value.parts.every((p) => (p.t === "text" ? /^[\d\s]*$/.test(p.v) : p.t === "arith" || (p.t === "var" && p.plain && (p.name === name || NUMERIC_VAR.test(p.name)))));
		next.vars.set(name, [counts ? UNKNOWN.number : UNKNOWN.output]);
	};
	const visit = (items: Script): void => {
		for (const c of items.flatMap((i) => i.parts).flatMap((p) => p.commands)) {
			if (c.t === "simple") {
				for (const a of c.assigns) assign(a.name, a.value);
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
		// Kesalahan apa pun di pemeriksa ini berarti bertanya, bukan berhenti.
		const what = e instanceof Unparseable ? e.what : e instanceof RangeError ? "nesting" : "internal";
		return { units: [{ source: command.trim(), redirects: [], env: [], writes: true, touches: ["*"], findings: [{ category: "unknown", reason: "unparseable", detail: what, always: false }] }], unparseable: what, redact: false };
	}
	return { units: az.units, redact: az.redact };
}
