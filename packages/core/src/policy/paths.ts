/**
 * Ke mana sebuah path benar-benar menuju, dan apakah isinya rahasia.
 *
 * [realTarget] diadaptasi dari `canonicalTarget` di `agent/src/guard.ts` (griphub, MIT). Daftar rahasianya ditulis ulang
 * untuk laptop: inventaris 4.4 menunjukkan versi app hanya mengenal letak rahasia di HP dan server.
 */

import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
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
	".local/share/keyrings", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware",
	"Library/Keychains", "Library/Cookies", "Library/Application Support/Google/Chrome", "Library/Application Support/Firefox",
	"Library/Application Support/BraveSoftware", "Library/Application Support/Arc",
];
export const SECRET_FILES = [
	".netrc", ".npmrc", ".pypirc", ".git-credentials", ".gitconfig", ".docker/config.json", ".codex/auth.json", ".claude.json",
	".claude/.credentials.json", ".pi/agent/auth.json", ".pi/agent/models.json", ".vault-token", ".terraformrc", ".terraform.d/credentials.tfrc.json",
	".cargo/credentials", ".cargo/credentials.toml", ".gem/credentials", ".m2/settings.xml", ".gradle/gradle.properties", ".s3cfg", ".boto",
	".pgpass", ".my.cnf", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".psql_history", ".mysql_history",
	".local/share/fish/fish_history", ".composer/auth.json", ".config/composer/auth.json", ".wrangler/config/default.toml", ".envrc",
];
const SECRET_SYSTEM = /^(?:\/etc\/(?:shadow|gshadow|sudoers|master\.passwd)-?|\/etc\/(?:sudoers\.d|ssl\/private)\/.*|\/etc\/ssh\/ssh_host_[^/]*_key|\/proc\/[^/]+\/(?:task\/[^/]+\/)?(?:environ|mem|cmdline|maps)|\/dev\/(?:mem|kmem)|\/run\/secrets(?:\/.*)?|\/var\/db\/dslocal(?:\/.*)?|\/library\/keychains(?:\/.*)?)$/;

/** Di macOS `/etc`, `/var`, dan `/tmp` adalah tautan ke `/private`, jadi letak sebenarnya berawalan itu. */
const systemPath = (path: string): string => path.replace(/^\/private(?=\/(?:etc|var|tmp)(?:\/|$))/i, "");

/** `.env.example` dan sejenisnya memang dibuat untuk dibaca. */
const TEMPLATE = /\.(?:example|sample|template|dist|defaults?|schema)$/i;
const SECRET_NAME =
	/^(?:\.env(?:\..*)?|.+\.env|.*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfstate\.backup)|id_(?:rsa|dsa|ecdsa|ed25519)(?:_.*)?|credentials(?:\.(?:json|ya?ml|toml|ini|txt|csv))?|(?:client_secret|service[-_]?account).*\.json|secrets?\.(?:json|ya?ml|toml|env|ini|txt)|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.git-credentials|\.htpasswd|\.envrc|auth\.json|\.dev\.vars)$/i;

export const isSecretName = (name: string): boolean => SECRET_NAME.test(name) && !TEMPLATE.test(name) && !/\.pub$/i.test(name);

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
	if (/\.pub$/i.test(path) || basename(path) === "known_hosts") return false;
	const home = real(places.home);
	if (places.dataDir && isInside(path, real(places.dataDir))) return true;
	return SECRET_DIRS.some((d) => isInside(path, real(join(home, d)))) || SECRET_FILES.some((f) => path === real(join(home, f)));
}

/** Apakah menelusuri folder ini akan melewati letak rahasia di luar proyek (`grep -r … ~`). */
export function holdsSecretPlaces(dir: string, places: Places): boolean {
	const home = real(places.home);
	return dir === "/" || isInside(home, dir) || /^\/(?:etc|proc|run|root|private|var\/db|library)$/i.test(systemPath(dir)) || /^\/private\/var$/i.test(dir) || SECRET_DIRS.some((d) => isInside(real(join(home, d)), dir));
}

/** Tempat di dalam proyek yang isinya dijalankan otomatis oleh git, CI, editor, atau ghc sendiri. */
export function runsByItself(path: string, project: string): boolean {
	const rel = relative(project, path).toLowerCase().split(sep);
	const name = rel.at(-1) ?? "";
	if (rel.includes(".git") || rel[0] === ".griphub-code" || rel[0] === ".pi" || rel[0] === ".agents") return true;
	if (rel[0] === ".husky" || rel[0] === ".githooks") return true;
	if (rel[0] === ".github" && (rel[1] === "workflows" || rel[1] === "actions" || rel[1] === undefined)) return true;
	if (rel[0] === ".gitlab-ci.yml" || rel[0] === ".circleci") return true;
	if (rel[0] === ".vscode" || rel[0] === ".idea" || rel[0] === ".devcontainer") return true;
	return name === ".envrc" || name === ".npmrc" || name === ".yarnrc.yml" || name === ".pnpmfile.cjs";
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
