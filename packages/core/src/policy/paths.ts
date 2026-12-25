/**
 * Ke mana sebuah path benar-benar menuju, dan apakah isinya rahasia.
 *
 * [realTarget] diadaptasi dari `canonicalTarget` di `agent/src/guard.ts` (griphub, MIT). Daftar rahasianya ditulis ulang
 * untuk laptop: inventaris 4.4 menunjukkan versi app hanya mengenal letak rahasia di HP dan server.
 */

import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Letak sebenarnya setelah semua symlink diikuti, termasuk yang sasarannya belum ada. Null bila tidak bisa dipastikan. */
export function realTarget(path: string): string | null {
	let head = path;
	const tail: string[] = [];
	for (let steps = 0; steps < 256; steps++) {
		try {
			return join(realpathSync(head), ...tail);
		} catch (e) {
			const code = (e as NodeJS.ErrnoException).code;
			if (code !== "ENOENT" && code !== "ENOTDIR") return null;
		}
		try {
			if (lstatSync(head).isSymbolicLink()) {
				head = resolve(realpathSync(dirname(head)), readlinkSync(head));
				continue;
			}
		} catch (e) {
			const code = (e as NodeJS.ErrnoException).code;
			if (code !== "ENOENT" && code !== "ENOTDIR") return null;
		}
		const parent = dirname(head);
		if (parent === head) return null;
		tail.unshift(basename(head));
		head = parent;
	}
	return null;
}

export function isInside(path: string, root: string): boolean {
	const rel = relative(root, path);
	return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Folder di home yang isinya rahasia. */
export const SECRET_DIRS = [
	".ssh", ".gnupg", ".aws", ".azure", ".kube", ".griphub", ".griphub-code", ".password-store", ".vault-token.d",
	".config/gcloud", ".config/gh", ".config/op", ".config/rclone", ".config/hub", ".config/sops",
	".config/github-copilot", ".config/glab-cli", ".config/stripe", ".fly", ".config/fly", ".railway", ".config/railway", ".config/ngrok", ".ngrok2", ".bitcoin", ".ethereum/keystore", ".electrum/wallets", ".config/solana", ".snowsql", ".snowflake", ".thunderbird", ".supabase", ".kaggle", ".docker", ".codex",
	".local/share/keyrings", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware",
	"Library/Keychains", "Library/Cookies", "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
	"Library/Application Support/BraveSoftware", "Library/Application Support/Arc",
];
export const SECRET_FILES = [
	".netrc", ".curlrc", ".wgetrc", ".cache/huggingface/token", ".huggingface/token", ".npmrc", ".pypirc", ".git-credentials", ".gitconfig", ".docker/config.json", ".codex/auth.json", ".claude.json",
	".claude/.credentials.json", ".pi/agent/auth.json", ".pi/agent/models.json", ".vault-token", ".terraformrc", ".terraform.d/credentials.tfrc.json",
	".cargo/credentials", ".cargo/credentials.toml", ".gem/credentials", ".m2/settings.xml", ".gradle/gradle.properties", ".s3cfg", ".boto",
	".pgpass", ".my.cnf", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history",
	".local/share/fish/fish_history", ".composer/auth.json", ".config/composer/auth.json", ".wrangler/config/default.toml", ".config/.wrangler/config/default.toml", ".config/configstore/firebase-tools.json", ".envrc",
	".bashrc", ".bash_profile", ".profile", ".zshrc", ".zshenv", ".zprofile", ".config/fish/config.fish", ".claude/settings.json", ".claude/history.jsonl", ".gemini/settings.json", ".continue/config.json", ".databrickscfg", ".dbt/profiles.yml", ".sentryclirc", ".expo/state.json", ".msmtprc",
	".gemini/oauth_creds.json", ".config/doctl/config.yaml", ".config/hcloud/cli.toml", ".config/netlify/config.json", ".yarnrc.yml", ".config/pip/pip.conf", ".pip/pip.conf", ".config/git/config", ".sbt/1.0/credentials.sbt", ".oci/config", ".nuget/NuGet/NuGet.Config", ".cursor/mcp.json", ".histfile", ".irb_history",
];
const SECRET_SYSTEM = /^(?:\/etc\/(?:shadow|gshadow|sudoers|master\.passwd)-?|\/etc\/(?:sudoers\.d|ssl\/private)\/.*|\/etc\/ssh\/ssh_host_[^/]*_key|\/proc\/[^/]+\/(?:task\/[^/]+\/)?(?:environ|mem|cmdline|maps)|\/dev\/(?:mem|kmem)|\/etc\/(?:krb5\.keytab|wireguard\/.*|networkmanager\/system-connections\/.*)|\/run\/secrets(?:\/.*)?|\/var\/db\/dslocal(?:\/.*)?|\/library\/keychains(?:\/.*)?)$/;

/** Di macOS `/etc`, `/var`, dan `/tmp` adalah tautan ke `/private`, jadi letak sebenarnya berawalan itu. */
const systemPath = (path: string): string => path.replace(/^\/private(?=\/(?:etc|var|tmp)(?:\/|$))/i, "");

/** `.env.example` dan sejenisnya memang dibuat untuk dibaca. */
const TEMPLATE = /[._-](?:example|sample|template|dist|defaults?|schema)$/i;
const SECRET_NAME =
	/^(?:\.env(?:[._~-].*)?|.+\.env|.*\.(?:pem|key|ovpn|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfstate\.backup|auto\.tfvars)|.+\.tfvars(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:_.*)?|credentials(?:\.(?:json|ya?ml|toml|ini|txt|csv))?|(?:client_secret|service[-_]?account).*\.json|secrets?\.(?:json|ya?ml|toml|env|ini|txt)|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.git-credentials|\.htpasswd|\.envrc|auth\.json|\.dev\.vars|key\.properties|kubeconfig(?:\.ya?ml)?|.+[-_.]credentials\.json|.*firebase-adminsdk.*\.json|\.secrets|\.vault[-_]pass(?:word)?(?:\.txt)?|local\.settings\.json|\.tokens?|tokens?\.txt|passwords?\.txt|(?:.*[-_.])?(?:firebase|gcp|service)[-_]key\.json|private\.asc|claude_desktop_config\.json)$/i;

/** Salinan cadangan (`server.pem.bak`, `.env~`) sama rahasianya dengan aslinya. */
export const isSecretName = (name: string): boolean => {
	const plain = name.replace(/(?:~|[. ](?:bak|backup|old|orig|save|swp|copy|\d+)\d*)+$/i, "") || name;
	return (SECRET_NAME.test(name) || SECRET_NAME.test(plain)) && !TEMPLATE.test(plain) && !/\.pub$/i.test(plain);
};

/**
 * Apakah baris hasil pencarian ini berasal dari berkas rahasia: `.env:3:…`, `app-web/.env-3-…`, `Binary file .env matches`.
 * Tanda pemisahnya bisa juga ada di nama berkas, jadi awalan yang benar-benar berkas menang; bila tidak ada, misalnya
 * karena pencariannya berjalan di folder lain, setiap kemungkinan nama diperiksa.
 */
export function isSecretLine(line: string, isFile: (path: string) => boolean, isSecret: (path: string) => boolean): boolean {
	const text = line.replace(/^Binary file /, "").replace(/^\.\//, "");
	/** Semua awalan yang bisa menjadi nama berkas, sampai titik dua pertama. */
	const prefixes = (part: string): string[] => {
		const names: string[] = [];
		for (const m of part.slice(0, 4_096).matchAll(/[:=-]| matches$/g)) {
			if (m.index) names.push(part.slice(0, m.index));
			if (m[0] === ":" || names.length > 60) break;
		}
		return names;
	};
	const names = prefixes(text);
	// `app` dan `app-web/.env` bisa ada bersamaan, jadi satu saja yang rahasia sudah cukup.
	const files = names.filter(isFile);
	if (files.length) return files.some(isSecret);
	// `git grep pola HEAD` menulis `HEAD:.env:…`.
	const colon = text.indexOf(":");
	const rest = colon < 0 ? [] : prefixes(text.slice(colon + 1)).filter((n) => !/\s/.test(n));
	return [...names.filter((n) => !/\s/.test(n) || n.includes("/")), ...rest].some(isSecret);
}

export interface Places {
	home: string;
	project: string;
	/** Folder data ghc, bila bukan di letak bawaan. */
	dataDir?: string;
}

const real = (p: string) => realTarget(p) ?? p;

/** Apakah isi berkas ini rahasia. [path] sudah hasil [realTarget]. */
export function isSecretPath(target: string, places: Places): boolean {
	// macOS menganggap `~/.SSH` dan `~/.ssh` folder yang sama.
	const path = target.toLowerCase();
	const real = (p: string) => (realTarget(p) ?? p).toLowerCase();
	if (SECRET_SYSTEM.test(systemPath(path)) || isSecretName(basename(path))) return true;
	// Alamat remote di sini bisa memuat token.
	if (/\/(?:\.git\/config(?:\.worktree)?|\.docker\/config\.json|\.kube\/config)$/.test(path)) return true;
	if (/\.pub$/i.test(path) || basename(path) === "known_hosts") return false;
	const home = real(places.home);
	if (places.dataDir && isInside(path, real(places.dataDir))) return true;
	// Riwayat shell dan klien database, di mana pun letaknya di home.
	if (isInside(path, home) && !isInside(path, real(places.project)) && /^(?:\.?(?:zsh|bash|fish|sqlite|psql|mysql|python|rediscli|node_repl|irb)?_?z?history|\.zhistory)$/.test(basename(path))) return true;
	return SECRET_DIRS.some((d) => isInside(path, real(join(home, d)))) || SECRET_FILES.some((f) => path === real(join(home, f)));
}

/** Apakah menelusuri folder ini akan melewati letak rahasia di luar proyek (`grep -r … ~`). */
export function holdsSecretPlaces(dir: string, places: Places): boolean {
	const home = real(places.home);
	return (
		dir === "/" ||
		isInside(home, dir) ||
		/^\/(?:etc(?:\/(?:ssh|ssl|sudoers\.d)(?:\/.*)?)?|proc(?:\/.*)?|run(?:\/secrets(?:\/.*)?)?|root|private|var\/db|library)$/i.test(systemPath(dir)) ||
		/^\/private\/var$/i.test(dir) ||
		SECRET_DIRS.some((d) => isInside(real(join(home, d)), dir) || isInside(dir, real(join(home, d)))) ||
		SECRET_FILES.some((f) => isInside(real(join(home, f)), dir) && existsSync(join(home, f)))
	);
}

/** Git menganggap folder ini repo, walau namanya bukan `.git`. */
export const isGitDir = (dir: string): boolean => {
	const holds = (n: string) => existsSync(join(dir, n));
	return holds("HEAD") && (holds("commondir") || (holds("objects") && holds("refs")));
};

/** Berkas yang isinya menentukan apa yang dijalankan `npm test`, `make x`, dan sejenisnya. */
export const DEFINES_SCRIPTS = /(?:^|\/)(?:(?:package|composer|project|deno|turbo|nx)\.jsonc?|(?:gnu)?makefile|\.?justfile|taskfile(?:\.\w+)*\.ya?ml|[^/]+\.(?:mk|mak|just))$/i;

/** Folder repo git yang memuat [dir], yang bisa berada di atas folder proyek. */
export function repoRoot(dir: string): string | null {
	for (let d = dir; ; d = dirname(d)) {
		if (existsSync(join(d, ".git"))) return d;
		if (d === dirname(d)) return null;
	}
}
/** Berkas `.git` di worktree menunjuk foldernya yang sebenarnya. */
function gitFolder(root: string): string {
	const git = join(root, ".git");
	try {
		const m = /^gitdir: (.+)$/m.exec(readFileSync(git, "utf8"));
		return m ? resolve(root, m[1]!.trim()) : git;
	} catch {
		return git;
	}
}

/** Pola satu baris `.gitignore` sebagai regex atas path relatif terhadap foldernya, atau null bila tidak dikenali. */
function ignorePattern(line: string): { re: RegExp; folder: boolean; not: boolean } | null {
	let body = line.replace(/\r$/, "").replace(/(?<!\\) +$/, "");
	if (!body || body.startsWith("#")) return null;
	const not = body.startsWith("!");
	if (not) body = body.slice(1);
	const folder = body.endsWith("/");
	if (folder) body = body.slice(0, -1);
	// `[\w]` berarti lain bagi git: dianggap tidak mengabaikan apa pun, dan pengecualiannya berlaku untuk semua.
	if (/\[[^\]]*\\/.test(body)) return not ? { re: /^/, folder: false, not } : null;
	const anywhere = !body.includes("/");
	const source = body.replace(/^\//, "").replace(/\*\*\/|\/\*\*$|\*+|\?|\[[!^]|\\.|[.+^${}()|]/g, (m) => (m === "**/" ? "(?:.*/)?" : m === "/**" ? "/.*" : m[0] === "*" ? "[^/]*" : m === "?" ? "[^/]" : m[0] === "[" ? "[^" : m[0] === "\\" ? m : `\\${m}`));
	try {
		return { re: new RegExp(`^${anywhere ? "(?:.*/)?" : ""}${source}$`), folder, not };
	} catch {
		return null;
	}
}

/**
 * Apakah `git add .` akan memasukkan berkas ini: belum dilacak dan tidak diabaikan. Yang sudah dilacak tidak berubah
 * keadaannya. [force]: `-f`, sehingga `.gitignore` tidak berlaku. Bila ragu, jawabannya ya.
 */
export function gitWouldAdd(path: string, root: string, home: string, force: boolean): boolean {
	const rel = relative(root, path);
	const read = (file: string) => {
		try {
			return readFileSync(file);
		} catch {
			return Buffer.alloc(0);
		}
	};
	const git = gitFolder(root);
	const name = Buffer.from(rel);
	// Di indeks, setiap nama didahului panjangnya dan diakhiri nol.
	if (name.length < 255 && read(join(git, "index")).includes(Buffer.concat([Buffer.from([name.length]), name, Buffer.from([0])]))) return false;
	return force || !gitIgnores(path, root, home);
}

/** Apakah `.gitignore` membuat git melewati berkas ini. */
export function gitIgnores(path: string, root: string, home: string): boolean {
	const read = (file: string) => {
		try {
			return readFileSync(file, "utf8");
		} catch {
			return "";
		}
	};
	const git = gitFolder(root);
	const parts = relative(root, path).split(sep);
	const sources = [
		{ base: "", file: join(home, ".config", "git", "ignore") },
		{ base: "", file: join(git, "info", "exclude") },
		...parts.map((_, i) => ({ base: parts.slice(0, i).map((p) => `${p}/`).join(""), file: join(root, ...parts.slice(0, i), ".gitignore") })),
	].map((s) => ({ base: s.base, rules: read(s.file).split("\n").map(ignorePattern) }));
	for (let k = 1; k <= parts.length; k++) {
		const target = parts.slice(0, k).join("/");
		let ignored = false;
		for (const { base, rules } of sources) for (const r of rules) if (r && target.startsWith(base) && (!r.folder || k < parts.length) && r.re.test(target.slice(base.length))) ignored = !r.not;
		if (ignored) return true;
	}
	return false;
}

/** Alamat di setelan git yang berlaku di sini memuat token atau kata sandi, termasuk `insteadOf` di setelan pengguna. */
export const remoteHoldsSecret = (cwd: string | null, home: string): boolean => {
	if (cwd === null) return true;
	const read = (file: string) => {
		try {
			return readFileSync(file, "utf8");
		} catch {
			return "";
		}
	};
	const git = gitFolder(repoRoot(cwd) ?? cwd);
	// Setelan worktree ada di repo utamanya.
	const shared = resolve(git, read(join(git, "commondir")).trim() || ".");
	const files = [join(shared, "config"), join(git, "config.worktree"), join(home, ".gitconfig"), join(home, ".config", "git", "config")];
	return files.some((f) => /:\/\/(?:[^/\s:@]*:[^/\s@]+|[\w-]{20,})@/.test(read(f)));
};

/** Folder hook yang disebut `core.hooksPath`, dan sasaran tautan di `.git/hooks`. */
function hookPlaces(project: string): string[] {
	const git = join(project, ".git");
	const out: string[] = [];
	try {
		for (const [, path] of readFileSync(join(git, "config"), "utf8").matchAll(/^\s*hookspath\s*=\s*"?([^"\n]+?)"?\s*$/gim)) out.push(resolve(project, path!));
	} catch {}
	try {
		for (const e of readdirSync(join(git, "hooks"), { withFileTypes: true })) if (e.isSymbolicLink()) out.push(realTarget(join(git, "hooks", e.name)) ?? join(git, "hooks", e.name));
	} catch {}
	return out.filter((p) => p !== project && isInside(p, project));
}

/** Setelan editor, agent, dan CI yang memuat perintah untuk dijalankan. */
const RUN_DIRS = new Set([".git", ".husky", ".githooks", ".circleci", ".buildkite", ".vscode", ".idea", ".zed", ".devcontainer", ".cargo", ".mvn", ".poetry", ".terraform", ".yarn", ".venv", "venv", ".cursor", ".gemini", ".codex", ".overcommit", ".windsurf", ".kiro", ".roo", ".fleet", ".run", ".opencode", ".qwen", ".semaphore", ".teamcity", ".tekton", ".bundle"]);
const RUN_FILES =
	/^(?:\.envrc|\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.[cm]?js|pnpm-workspace\.yaml|rust-toolchain(?:\.toml)?|\.jvmopts|\.sbtopts|\.bazeliskrc|\.bazelversion|\.pre-commit-config\.yaml|\.?lefthook(?:-local)?\.(?:ya?ml|toml|json)|\.lintstagedrc(?:\..+)?|lint-staged\.config\..+|\.commitlintrc(?:\..+)?|commitlint\.config\..+|\.?simple-git-hooks\.(?:json|[cm]?js)|\.aider\.conf\.ya?ml|\.overcommit\.yml|\.python-version|poetry\.toml|global\.json|\.?mise(?:\.\w+)?\.toml|\.tool-versions|\.mcp\.json|opencode\.jsonc?|\.devcontainer\.json|.+\.code-workspace|\.exrc|\.nvimrc|\.nvim\.lua|\.dir-locals\.el|jenkinsfile|\.gitlab-ci\.ya?ml|\.travis\.yml|\.drone\.yml|\.woodpecker\.ya?ml|azure-pipelines\.ya?ml|bitbucket-pipelines\.ya?ml|appveyor\.yml|\.cirrus\.yml|\.gitpod\.ya?ml|cloudbuild\.ya?ml|codemagic\.ya?ml|\.replit|\.lvimrc|gradle-wrapper\.(?:properties|jar))$/;

/** Tempat di dalam proyek yang isinya dijalankan otomatis oleh git, CI, editor, atau ghc sendiri. */
export function runsByItself(path: string, project: string): boolean {
	const rel = relative(project, path).toLowerCase().split(sep);
	const name = rel.at(-1) ?? "";
	if (rel[0] === ".griphub-code" || rel[0] === ".pi" || rel[0] === ".agents") return true;
	if (rel.some((d) => RUN_DIRS.has(d)) || RUN_FILES.test(name)) return true;
	if (rel[0] === ".gitlab" && /\.ya?ml$/.test(name)) return true;
	const ci = rel.findIndex((d) => /^\.(?:github|gitea|forgejo)$/.test(d));
	if (ci >= 0 && /^(?:workflows|actions|undefined)$/.test(String(rel[ci + 1]))) return true;
	if (rel.includes(".claude") && /^(?:settings.*\.json|hooks|commands|agents|skills)$/.test(rel[rel.indexOf(".claude") + 1] ?? "")) return true;
	if ((rel.at(-2) === "tools" && name === "bazel") || (rel.includes(".config") && rel[rel.indexOf(".config") + 1] === "mise")) return true;
	// Git memperlakukan folder berisi berkas bernama persis HEAD sebagai repo, lengkap dengan setelannya.
	if (basename(path) === "HEAD" || (process.platform === "darwin" && name === "head")) return true;
	return hookPlaces(project).some((p) => isInside(path, p));
}

// --- glob -----------------------------------------------------------------------------------------------------------

/** Penanda karakter glob yang aktif, dibedakan dari karakter yang sama di dalam tanda kutip. */
export const GLOB = { star: "\ue000", one: "\ue001", open: "\ue002", close: "\ue003" } as const;
const GLOB_ANY = /[\ue000-\ue003]/;
export const hasGlob = (s: string): boolean => GLOB_ANY.test(s);
/** Teks dengan penanda dikembalikan ke karakter aslinya. */
export const plainGlob = (s: string): string => s.replace(/[\ue000-\ue003]/g, (c) => "*?[]"[c.charCodeAt(0) - 0xe000]!);

function segmentRegex(segment: string): RegExp | null {
	let out = "^";
	for (let i = 0; i < segment.length; i++) {
		const c = segment[i]!;
		if (c === GLOB.star) out += ".*";
		else if (c === GLOB.one) out += ".";
		else if (c === GLOB.open) {
			const end = segment.indexOf(GLOB.close, i + 2);
			if (end < 0) out += "\\[";
			else {
				// Kelas sederhana diterjemahkan; sisanya (`[[:alpha:]]`, `[\\]]`) dianggap cocok dengan karakter apa pun.
				const m = /^([!^]?)([\w .,-]+)$/.exec(segment.slice(i + 1, end));
				out += m && !/[^\w]-|-[^\w]/.test(m[2]!) ? `[${m[1] ? "^" : ""}${m[2]!.replace(/^-|-$/g, "\\-")}]` : ".";
				i = end;
			}
		} else out += (c === GLOB.close ? "]" : c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`${out}$`, "s");
}

const MAX_MATCHES = 2_000;

/**
 * Berkas yang cocok dengan pola, relatif ke [cwd]. Null bila terlalu banyak untuk diperiksa. Pola tanpa hasil
 * dikembalikan apa adanya, seperti bash.
 */
export function expandGlob(pattern: string, cwd: string): string[] | null {
	const absolute = pattern.startsWith("/");
	let found = [absolute ? "/" : ""];
	for (const segment of pattern.split("/").filter(Boolean)) {
		const next: string[] = [];
		if (!hasGlob(segment)) next.push(...found.map((f) => (f && f !== "/" ? `${f}/${segment}` : `${f}${segment}`)));
		else {
			const re = segmentRegex(segment)!;
			for (const base of found) {
				let names: string[];
				try {
					names = readdirSync(resolve(cwd, base || "."));
				} catch {
					continue;
				}
				if (names.length > MAX_MATCHES * 5) return null;
				// Nama berawalan titik hanya cocok bila polanya juga berawalan titik; `dotglob` tidak aktif di perintah agent.
				for (const n of names) if ((!n.startsWith(".") || segment.startsWith(".")) && re.test(n)) next.push(base && base !== "/" ? `${base}/${n}` : `${base}${n}`);
				if (next.length > MAX_MATCHES) return null;
			}
		}
		found = next;
	}
	return found.length ? found : [plainGlob(pattern)];
}
