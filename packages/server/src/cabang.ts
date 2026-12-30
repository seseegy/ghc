/** Cabang sendiri untuk satu kali jalan sebuah jadwal: `jadwal/<nama>-<tanggal>`. */

import { git, repoState, wibDay } from "@griphub-code/core";
import { Galat, TEKS } from "./teks.ts";

export const slug = (name: string): string => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "kerja";

/**
 * Pindah ke cabang baru sebelum agent bekerja. Hanya dari folder yang bersih: perubahan pengguna yang belum di-commit tidak
 * boleh ikut terbawa. Folder yang masih berada di cabang sebuah jadwal kembali ke awal cabang itu, supaya hasilnya tidak
 * bertumpuk setiap malam dan tidak terbawa ke jadwal lain. Awal itu dicatat git di samping cabangnya, jadi tetap diketahui
 * walau jadwalnya sudah dihapus. [base]: awal dari jadwal ini sebelumnya, untuk cabang yang belum mencatatnya.
 */
export async function scheduleBranch(folder: string, name: string, at: number, base?: string): Promise<{ branch: string; base: string }> {
	const s = await repoState(folder);
	if (!s) throw new Galat("choice", "not_git");
	if (s.busy) throw new Galat("choice", (l) => TEKS[l].say.git_busy(s.busy!));
	const run = (...args: string[]) => git(args, { cwd: s.root, userConfig: true, timeoutMs: 60_000 });
	const dirty = await run("status", "--porcelain", "--untracked-files=normal");
	if (!s.hasCommits || dirty.code !== 0 || dirty.out.length) throw new Galat("choice", "dirty");
	const stem = `jadwal/${slug(name)}`;
	const known = async (ref: string) => (await run("rev-parse", "-q", "--verify", `${ref}^{commit}`)).code === 0;
	const start = (branch: string) => `branch.${branch}.griphub-awal`;
	const noted = s.branch?.startsWith("jadwal/") ? (await run("config", "--local", "--get", start(s.branch))).out.toString("utf8").trim() : "";
	const back = noted || (s.branch?.startsWith(`${stem}-`) ? base : undefined);
	const from = back && (await known(back)) ? back : (s.branch ?? (await run("rev-parse", "HEAD")).out.toString("utf8").trim());
	let branch = `${stem}-${wibDay(at)}`;
	for (let i = 2; await known(`refs/heads/${branch}`); i++) branch = `${stem}-${wibDay(at)}-${i}`;
	const made = await run("switch", "-c", branch, from);
	if (made.code !== 0) throw new Galat("choice", (l) => TEKS[l].say.commit(made.err.trim().slice(0, 300)));
	// Gagal mencatat tidak membatalkan apa pun: jadwal ini sendiri masih mengingat awalnya.
	await run("config", "--local", start(branch), from);
	return { branch, base: from };
}
