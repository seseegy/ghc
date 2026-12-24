/** Berkas mana yang ikut disimpan ke git, dan rahasia di dalamnya. Dipakai kartu di terminal dan layar di HP. */

import { homedir } from "node:os";
import { join } from "node:path";
import { type Change, commitDiff, findSecrets, isSecretPath, type RepoState, type SecretKind } from "@griphub-code/core";

export const isSecretChange = (repo: RepoState, c: Change, project: string, dataDir: string): boolean => isSecretPath(join(repo.root, c.path), { project, home: homedir(), dataDir });

/** Pilihan awal: yang di-stage pengguna, atau yang diubah agent di chat ini, atau semuanya. Berkas rahasia tidak pernah. */
export function firstChoice(repo: RepoState, reviewed: { path: string }[], secret: (c: Change) => boolean): Set<string> {
	const usual = repo.changes.filter((c) => !secret(c));
	const mine = new Set(reviewed.map((i) => repo.prefix + i.path));
	const staged = usual.filter((c) => c.staged);
	const byAgent = usual.filter((c) => mine.has(c.path));
	return new Set((staged.length ? staged : byAgent.length ? byAgent : usual).map((c) => c.path));
}

export async function secretsIn(repo: RepoState, paths: string[]): Promise<{ path: string; kinds: SecretKind[] }[]> {
	const out: { path: string; kinds: SecretKind[] }[] = [];
	for (const path of paths.slice(0, 200)) {
		const added = (await commitDiff(repo, [path], 400_000).catch(() => "")).split("\n").filter((l) => l.startsWith("+")).join("\n");
		const kinds = [...new Set(findSecrets(added).map((h) => h.kind))];
		if (kinds.length) out.push({ path, kinds });
	}
	return out;
}
