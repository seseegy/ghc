/**
 * Mengenali kunci, token, dan kata sandi di dalam teks. Dipakai sebelum isi berkas dikirim ke model, sebelum commit,
 * saat menyimpan ingatan, saat mengekspor chat, dan untuk alamat web.
 *
 * `strong` berarti bentuknya khas dan hampir pasti rahasia. Sisanya ditebak dari nama di depannya.
 */

export type SecretKind = "private_key" | "github" | "aws" | "google" | "slack" | "npm" | "api_key" | "jwt" | "url_password" | "named";

export interface SecretHit {
	kind: SecretKind;
	start: number;
	end: number;
	strong: boolean;
}

const STRONG: [SecretKind, RegExp][] = [
	["private_key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]{20,}?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g],
	["github", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
	["aws", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
	["google", /\bAIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g],
	["slack", /\bxox[abeoprs]-[A-Za-z0-9-]{20,}/g],
	["npm", /\bnpm_[A-Za-z0-9]{36}\b/g],
	["api_key", /(?<![A-Za-z0-9_-])(?:sk|pk|rk|gsk|xai|hf|glpat|shpat|dop_v1)[-_](?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g],
	["jwt", /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/g],
	["url_password", /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'<>]+:(?!\/\/)[^\s@"'<>/]{4,}@[\w.-]+/gi],
];
/** `API_KEY = "…"`, `password: …`: nilainya harus cukup panjang dan bukan contoh. */
const NAMED = /\b[\w.-]*(?:secret|token|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key|credential|kata[_ ]?sandi)[\w-]*["']?\s*(?:=>|[:=])\s*(["'`]?)([^\s"'`,;)}\]]{12,})\1/gi;
const PLACEHOLDER = /^(?:your|xxx|\*+|<|\$\{|\$\(|\$[A-Z_]+$|process\.|import\.|os\.|env\.|example|contoh|change|ganti|dummy|test|placeholder|undefined|null|true|false|string|function|await|get|new )|\.\.\.|…|\($/i;

/** Campuran huruf dan angka yang tidak tampak seperti kata. */
export function looksRandom(s: string): boolean {
	if (s.length < 16 || /[\s/\\]{1}/.test(s)) return false;
	const kinds = [/[a-z]/, /[A-Z]/, /\d/].filter((r) => r.test(s)).length;
	const count = new Map<string, number>();
	for (const c of s) count.set(c, (count.get(c) ?? 0) + 1);
	const entropy = [...count.values()].reduce((n, v) => n - (v / s.length) * Math.log2(v / s.length), 0);
	return kinds >= 2 && /\d/.test(s) && entropy > 3.4;
}

export function findSecrets(text: string): SecretHit[] {
	const hits: SecretHit[] = [];
	const add = (h: SecretHit) => {
		if (!hits.some((x) => h.start < x.end && x.start < h.end)) hits.push(h);
	};
	for (const [kind, re] of STRONG) for (const m of text.matchAll(re)) add({ kind, start: m.index, end: m.index + m[0].length, strong: true });
	for (const m of text.matchAll(NAMED)) {
		const value = m[2]!;
		if (PLACEHOLDER.test(value) || !/\d/.test(value) || /^[\w.]+\(/.test(value)) continue;
		const start = m.index + m[0].lastIndexOf(value);
		add({ kind: "named", start, end: start + value.length, strong: false });
	}
	return hits.sort((a, b) => a.start - b.start);
}

/** Rahasia diganti penanda; sisanya tetap sama. */
export function maskSecrets(text: string, label: (kind: SecretKind) => string, hits = findSecrets(text)): { text: string; kinds: SecretKind[]; count: number } {
	let out = "";
	let at = 0;
	for (const h of hits) {
		out += `${text.slice(at, h.start)}[${label(h.kind)}]`;
		at = h.end;
	}
	return { text: out + text.slice(at), kinds: [...new Set(hits.map((h) => h.kind))], count: hits.length };
}
