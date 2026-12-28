/** Cabang sendiri untuk satu kali jalan sebuah jadwal: `jadwal/<nama>-<tanggal>`. */

import { git, repoState, wibDay } from "@griphub-code/core";
import { Galat, TEKS } from "./teks.ts";

export const slug = (name: string): string => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "kerja";

/**
 * Pindah ke cabang baru sebelum agent bekerja. Hanya dari folder yang bersih: perubahan pengguna yang belum di-commit tidak
 * boleh ikut terbawa. [base]: cabang awal dari jadwal ini sebelumnya, supaya cabangnya tidak bertumpuk setiap malam.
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
	const mine = s.branch !== null && s.branch.startsWith(`${stem}-`) && base !== undefined && (await known(base));
	const from = mine ? base : (s.branch ?? (await run("rev-parse", "HEAD")).out.toString("utf8").trim());
	let branch = `${stem}-${wibDay(at)}`;
	for (let i = 2; await known(`refs/heads/${branch}`); i++) branch = `${stem}-${wibDay(at)}-${i}`;
	const made = await run("switch", "-c", branch, from);
	if (made.code !== 0) throw new Galat("choice", (l) => TEKS[l].say.commit(made.err.trim().slice(0, 300)));
	return { branch, base: from };
}
