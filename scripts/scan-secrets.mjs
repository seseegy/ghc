// Mencari kunci, token, dan data pribadi di semua berkas yang akan masuk repo publik ini, dan di riwayat commit-nya.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const PATTERNS = {
	"kunci API": /\b(?:sk|gh|pk|rk|gsk|xai|key)[-_](?:live[-_]|proj[-_]|ant[-_])?[A-Za-z0-9_-]{24,}\b/g,
	"token GitHub": /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g,
	"token npm": /\bnpm_[A-Za-z0-9]{36}\b/g,
	"kunci AWS": /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
	"kunci Google": /\bAIza[A-Za-z0-9_-]{35}\b/g,
	"kunci privat": /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{20}/g,
	JWT: /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./g,
	"Bearer berisi token": /Bearer [A-Za-z0-9_-]{24,}/g,
	email: /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org)\b|(?:users\.)?noreply\.)[A-Za-z0-9-]+\.(?:com|id|net|org|io|dev|co)\b/g,
};
// Alamat yang memang umum, token karangan berisi abjad berurutan yang dipakai di tes, dan contoh alamat remote git
// berkredensial di tes Tahap 3 (bagian sebelum @ adalah nama pengguna URL, bukan email).
const FINE = /^(?:ghp_abcdefghijklmnopqrstuvwxyz0123456789|git@github\.com|noreply@anthropic\.com|user@host\.com|uji@contoh\.id|(?:git|tok|ghp_abc)@git(?:hub|lab)\.com)$/i;

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 29 });
const found = [];
const scan = (where, text) => {
	for (const [what, re] of Object.entries(PATTERNS)) for (const m of text.matchAll(re)) if (!FINE.test(m[0])) found.push(`${where}: ${what}: ${m[0].slice(0, 6)}... (${m[0].length} karakter)`);
};
for (const file of git("ls-files", "-co", "--exclude-standard", "-z").split("\0").filter(Boolean)) {
	if (file === "package-lock.json") continue;
	const data = readFileSync(file);
	if (!data.includes(0)) scan(file, data.toString("utf8"));
}
// Baris yang pernah ada lalu dihapus tetap terbaca di riwayat.
const history = git("log", "-p", "--no-color", "--format=commit %h", "HEAD", "--", ".", ":!package-lock.json");
scan("riwayat commit", history.split("\n").filter((l) => /^[+-]/.test(l)).join("\n"));
for (const f of new Set(found)) console.log(f);
console.log(found.length ? "Ada yang perlu diperiksa sebelum dikirim." : "Tidak ada kunci, token, atau alamat email di repo.");
process.exitCode = found.length ? 1 : 0;
