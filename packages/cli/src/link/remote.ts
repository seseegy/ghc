/** Memilih jalan ke agent di server: profil hasil `griphub pair`, atau soket langsung bila ghc berjalan di server itu. */

import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { dataDir } from "@griphub-code/core";
import { LinkError, type LinkErrorKind, linkPaths, localRemote, readProfile, type Remote, socketWire, sshRemote } from "@griphub-code/link";
import type { Lang } from "../text.ts";
import { LINK_TEXT } from "./text.ts";

/** Soket agent server milik akun ini (ghc dijalankan sebagai akun agent di server, rancangan sinkron G21). */
export function localSocket(home = homedir()): string | null {
	const sock = join(home, ".griphub", "host.sock");
	try {
		return statSync(sock).isSocket() ? sock : null;
	} catch {
		return null;
	}
}

export function openRemote(lang: Lang): { remote: Remote; local: boolean } | { problem: string } {
	const t = LINK_TEXT[lang];
	const p = linkPaths(dataDir());
	const profile = readProfile(p);
	if (profile && existsSync(p.config)) return { remote: sshRemote(p, profile), local: false };
	const sock = localSocket();
	if (sock) return { remote: { ...localRemote(homedir(), () => socketWire(sock)), label: t.attach.local }, local: true };
	return { problem: t.notPaired };
}

/** Kalimat dari kode kita sendiri; penjelasannya sudah ada di teks utamanya. Yang ditambahkan hanya kata-kata dari `ssh`. */
const OWN_WORDS = new Set(["connection lost", "connection closed", "no greeting from the host", "the agent on the server is not running"]);

export function linkProblem(e: unknown, lang: Lang): string {
	const t = LINK_TEXT[lang];
	if (e instanceof LinkError) {
		const base = t.link[e.kind as LinkErrorKind] ?? t.link.other;
		const detail = e.kind === "host_key_changed" || !e.message || OWN_WORDS.has(e.message) ? "" : ` (${e.message.split("\n").find((l) => l.trim())?.trim().slice(0, 200)})`;
		return base + detail;
	}
	return t.attach.error(String((e as Error)?.message ?? e));
}
