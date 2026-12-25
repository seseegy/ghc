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
	".config/github-copilot", ".config/glab-cli", ".config/stripe", ".fly", ".supabase", ".kaggle", ".docker", ".codex",
	".local/share/keyrings", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware",
	"Library/Keychains", "Library/Cookies", "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
	"Library/Application Support/BraveSoftware", "Library/Application Support/Arc",
];
export const SECRET_FILES = [
	".netrc", ".curlrc", ".wgetrc", ".cache/huggingface/token", ".huggingface/token", ".npmrc", ".pypirc", ".git-credentials", ".gitconfig", ".docker/config.json", ".codex/auth.json", ".claude.json",
	".claude/.credentials.json", ".pi/agent/auth.json", ".pi/agent/models.json", ".vault-token", ".terraformrc", ".terraform.d/credentials.tfrc.json",
	".cargo/credentials", ".cargo/credentials.toml", ".gem/credentials", ".m2/settings.xml", ".gradle/gradle.properties", ".s3cfg", ".boto",
	".pgpass", ".my.cnf", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history",
	".local/share/fish/fish_history", ".composer/auth.json", ".config/composer/auth.json", ".wrangler/config/default.toml", ".envrc",
];
const SECRET_SYSTEM = /^(?:\/etc\/(?:shadow|gshadow|sudoers|master\.passwd)-?|\/etc\/(?:sudoers\.d|ssl\/private)\/.*|\/etc\/ssh\/ssh_host_[^/]*_key|\/proc\/[^/]+\/(?:task\/[^/]+\/)?(?:environ|mem|cmdline|maps)|\/dev\/(?:mem|kmem)|\/run\/secrets(?:\/.*)?|\/var\/db\/dslocal(?:\/.*)?|\/library\/keychains(?:\/.*)?)$/;

/** Di macOS `/etc`, `/var`, dan `/tmp` adalah tautan ke `/private`, jadi letak sebenarnya berawalan itu. */
const systemPath = (path: string): string => path.replace(/^\/private(?=\/(?:etc|var|tmp)(?:\/|$))/i, "");

/** `.env.example` dan sejenisnya memang dibuat untuk dibaca. */
const TEMPLATE = /[._-](?:example|sample|template|dist|defaults?|schema)$/i;
const SECRET_NAME =
	/^(?:\.env(?:[._~-].*)?|.+\.env|.*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfstate\.backup|auto\.tfvars)|terraform\.tfvars|id_(?:rsa|dsa|ecdsa|ed25519)(?:_.*)?|credentials(?:\.(?:json|ya?ml|toml|ini|txt|csv))?|(?:client_secret|service[-_]?account).*\.json|secrets?\.(?:json|ya?ml|toml|env|ini|txt)|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.git-credentials|\.htpasswd|\.envrc|auth\.json|\.dev\.vars)$/i;

/** Salinan cadangan (`server.pem.bak`, `.env~`) sama rahasianya dengan aslinya. */
export const isSecretName = (name: string): boolean => {
	const plain = name.replace(/(?:~|\.(?:bak|backup|old|orig|save|swp|copy)\d*)$/i, "") || name;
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
	const file = names.find(isFile);
	if (file !== undefined) return isSecret(file);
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
	if (path.endsWith("/.git/config")) return true;
	if (/\.pub$/i.test(path) || basename(path) === "known_hosts") return false;
	const home = real(places.home);
	if (places.dataDir && isInside(path, real(places.dataDir))) return true;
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
const RUN_DIRS = new Set([".git", ".husky", ".githooks", ".circleci", ".buildkite", ".vscode", ".idea", ".zed", ".devcontainer", ".cargo", ".mvn", ".poetry", ".terraform", ".yarn", ".venv", "venv", ".cursor", ".gemini", ".codex", ".overcommit"]);
const RUN_FILES =
	/^(?:\.envrc|\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.[cm]?js|pnpm-workspace\.yaml|rust-toolchain(?:\.toml)?|\.jvmopts|\.sbtopts|\.bazeliskrc|\.bazelversion|\.pre-commit-config\.yaml|\.?lefthook(?:-local)?\.(?:ya?ml|toml|json)|\.lintstagedrc(?:\..+)?|lint-staged\.config\..+|\.overcommit\.yml|\.python-version|poetry\.toml|global\.json|\.?mise(?:\.\w+)?\.toml|\.tool-versions|\.mcp\.json|opencode\.jsonc?|\.devcontainer\.json|.+\.code-workspace|\.exrc|\.nvimrc|\.nvim\.lua|\.dir-locals\.el|jenkinsfile|\.gitlab-ci\.ya?ml|\.travis\.yml|\.drone\.yml|\.woodpecker\.ya?ml|azure-pipelines\.ya?ml|bitbucket-pipelines\.ya?ml|appveyor\.yml|\.cirrus\.yml)$/;

/** Tempat di dalam proyek yang isinya dijalankan otomatis oleh git, CI, editor, atau ghc sendiri. */
export function runsByItself(path: string, project: string): boolean {
	const rel = relative(project, path).toLowerCase().split(sep);
	const name = rel.at(-1) ?? "";
	if (rel[0] === ".griphub-code" || rel[0] === ".pi" || rel[0] === ".agents") return true;
	if (rel.some((d) => RUN_DIRS.has(d)) || RUN_FILES.test(name)) return true;
	const ci = rel.findIndex((d) => /^\.(?:github|gitea|forgejo)$/.test(d));
	if (ci >= 0 && /^(?:workflows|actions|undefined)$/.test(String(rel[ci + 1]))) return true;
	if (rel.includes(".claude") && /^(?:settings.*\.json|hooks)$/.test(rel[rel.indexOf(".claude") + 1] ?? "")) return true;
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
