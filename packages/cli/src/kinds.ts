/** Subagent buatan sendiri: membaca, menyimpan, dan menghapusnya. Dipakai terminal dan layanan server. */

import {
	type AgentKind, type BadKind, BUILTIN_KINDS, checkKind, eraseKind, folderKindsDir, type FoundKinds, KindError, type KindDraft, type TrustContent, type TrustItem, makeFolderKinds, myKindsDir, readKinds, saveKind, setTrust, trustContent, trustState,
} from "@griphub-code/core";
import type { Engine } from "./agent/engine.ts";
import { plain } from "./format.ts";
import { visible } from "./policy-check.ts";
import type { Services } from "./services.ts";
import { type Lang, TEXT } from "./text.ts";

type Builtin = (typeof BUILTIN_KINDS)[number];

/** Yang dibaca pengguna. Arahannya untuk model ada di [REVIEWER]. */
const NAMES: Record<Lang, Record<Builtin, [name: string, about: string]>> = {
	id: {
		reader: ["Pembaca", "Mencari dan membaca banyak berkas, lalu melaporkan yang ditemukan"],
		worker: ["Pekerja", "Mengerjakan satu tugas sendiri, termasuk mengubah berkas"],
		reviewer: ["Peninjau", "Memeriksa perubahan sebelum dianggap selesai, bila diminta"],
	},
	en: {
		reader: ["Reader", "Searches and reads many files, then reports what it found"],
		worker: ["Worker", "Does one task on its own, including changing files"],
		reviewer: ["Reviewer", "Checks changes before they are called done, when asked"],
	},
};

const REVIEWER = `You check changes before they are called done.
- Find out what changed first: git status, git diff, git diff --cached, and any commits or files the task names. If the folder is not a git repository, read the files the task names.
- Read enough around each change to judge it: the callers, the types, the tests that cover it.
- Report only real problems: wrong results, missed cases, broken callers, security, lost data, tests that no longer check anything. Give each as path:line, what goes wrong and when, worst first. Leave out matters of taste.
- Say how sure you are when you could not confirm something by reading.
- If you find nothing wrong, say that plainly in one sentence and name what you checked. Do not invent findings.`;

export function builtinKinds(lang: Lang): AgentKind[] {
	const make = (id: Builtin, profile: AgentKind["profile"], model: string, text = ""): AgentKind => ({ id, from: "builtin", name: NAMES[lang][id][0], about: NAMES[lang][id][1], profile, model, commands: [], paths: [], credits: null, minutes: null, text });
	return [make("reader", "read", "hemat"), make("worker", "full", "chat"), make("reviewer", "read", "chat", REVIEWER)];
}

/** Yang bisa dipanggil agent utama menurut nama. Milik pengguna menang atas milik folder dengan nama yang sama. */
export function usable(lang: Lang, mine: AgentKind[], folder: AgentKind[]): AgentKind[] {
	const taken = new Set(mine.map((k) => k.id));
	return [...builtinKinds(lang), ...mine, ...folder.filter((k) => !taken.has(k.id))];
}

/**
 * Dibaca lagi di awal setiap giliran, jadi yang baru disimpan langsung bisa dipakai. Milik folder hanya diganti selama
 * foldernya masih dipercaya dengan isi yang sekarang; selain itu yang dipakai tetap yang sudah disetujui saat chat dibuka.
 */
export function kindSource(s: Services, project: string, trusted: boolean, first: FoundKinds | undefined): () => AgentKind[] {
	let folder = trusted ? (first?.kinds ?? []) : [];
	let seen = "";
	const look = () => JSON.stringify(readKinds(folderKindsDir(project), "folder"));
	if (trusted) seen = look();
	return () => {
		const now = look();
		if (now !== seen) {
			seen = now;
			const content = trustContent(project);
			const state = trustState(s.paths.trust, project, content);
			if (state === "trusted") folder = content!.agents.kinds;
			else if (state === "none") folder = [];
		}
		return usable(s.lang, readKinds(myKindsDir(s.paths.dir), "mine").kinds, folder);
	};
}

export interface KindList {
	kinds: (AgentKind & { hidden?: true })[];
	bad: FoundKinds["bad"];
	/** Keadaan folder proyek: `ask` dan `declined` berarti subagent-nya ada tetapi belum dipakai. */
	folder: "none" | "trusted" | "ask" | "declined";
}

/** Semua subagent untuk satu folder, untuk ditampilkan. Isi folder yang belum dipercaya tidak ikut. */
export function listKinds(s: Services, project: string | null, lang: Lang = s.lang): KindList {
	const mine = readKinds(myKindsDir(s.paths.dir), "mine");
	const content = project === null ? null : trustContent(project);
	const state = project === null ? "none" : trustState(s.paths.trust, project, content);
	const own = content && (content.agents.kinds.length || content.agents.bad.length) ? content.agents : { kinds: [], bad: [] };
	const open = state === "trusted";
	const taken = new Set(mine.kinds.map((k) => k.id));
	return {
		kinds: [...builtinKinds(lang), ...mine.kinds, ...(open ? own.kinds.map((k) => (taken.has(k.id) ? { ...k, hidden: true as const } : k)) : [])],
		bad: [...mine.bad, ...(open ? own.bad : [])],
		folder: open ? "trusted" : !own.kinds.length && !own.bad.length ? "none" : state === "declined" ? "declined" : "ask",
	};
}

/** Foldernya berisi sesuatu yang belum disetujui: menyimpan di sana akan ikut menyetujuinya. */
export class UntrustedFolder extends Error {}

/**
 * Mengubah berkas di folder proyek atas permintaan pengguna. Persetujuannya diperbarui hanya bila seluruh isi folder tadi
 * memang sudah dipercaya, atau foldernya belum berisi apa pun yang perlu dipercaya.
 */
async function inFolder<T>(s: Services, project: string, change: (dir: string) => T): Promise<T> {
	const before = trustContent(project);
	if (before && trustState(s.paths.trust, project, before) !== "trusted") throw new UntrustedFolder();
	if (!makeFolderKinds(project)) throw new KindError("unreadable", folderKindsDir(project));
	const r = change(folderKindsDir(project));
	const after = trustContent(project);
	if (after) await setTrust(s.paths.trust, project, after, true);
	return r;
}

export async function keepKind(s: Services, to: { from: "mine" } | { from: "folder"; project: string }, draft: KindDraft, old?: string): Promise<AgentKind> {
	const d = checkKind(draft);
	const id = to.from === "mine" ? saveKind(myKindsDir(s.paths.dir), d, old) : await inFolder(s, to.project, (dir) => saveKind(dir, d, old, 0o644));
	return { ...d, id, from: to.from };
}

export async function dropKind(s: Services, to: { from: "mine" } | { from: "folder"; project: string }, id: string): Promise<boolean> {
	return to.from === "mine" ? eraseKind(myKindsDir(s.paths.dir), id) : inFolder(s, to.project, (dir) => eraseKind(dir, id));
}

/** Izin, model, dan batasnya, sependek mungkin: yang mempersempit selalu disebut. */
export function kindFacts(k: AgentKind, lang: Lang): string[] {
	const t = TEXT[lang];
	return [
		t.kinds.profile[k.profile], t.kinds.model[k.model] ?? visible(k.model),
		...(k.commands.length ? [t.kinds.commands(k.commands.length)] : []),
		...(k.paths.length ? [t.kinds.only(k.paths.map(visible).join(", "))] : []),
		...(k.credits !== null ? [t.kinds.credits(plain(k.credits, lang))] : []),
		...(k.minutes !== null ? [t.agents.minutes(k.minutes)] : []),
	];
}

export const problemText = (b: Pick<BadKind, "problem" | "detail">, lang: Lang): string => TEXT[lang].kinds.problem[b.problem](visible(b.detail));

/** Tugas peninjau bila pengguna tidak menulis apa pun. Berkasnya disebut, karena subagent tidak melihat chat ini. */
export async function reviewTask(engine: Engine, lang: Lang): Promise<string> {
	const t = TEXT[lang].kinds;
	const files = (await engine.review().catch(() => [])).map((i) => i.path);
	return [t.review, files.length && t.reviewFiles(`${files.slice(0, 40).join(", ")}${files.length > 40 ? ", …" : ""}`)].filter(Boolean).join("\n\n");
}

/** Jumlah subagent bila hanya itu yang dibawa folder ini; nol bila ada yang lain. */
export const onlyAgents = (content: TrustContent): number => (content.items.every((i) => i.kind === "agent" || i.kind === "unused") ? content.agents.kinds.length : 0);

/** Isi satu subagent di kartu kepercayaan: kegunaannya, batasnya, perintahnya satu per satu, dan arahannya utuh. */
export function agentLines(i: TrustItem, lang: Lang): { text: string; dim?: true }[] {
	if (i.problem) return [{ text: TEXT[lang].kinds.problem[i.problem]("") }];
	if (!i.agent) return [];
	const said = i.agent.text.trim();
	return [{ text: `${visible(i.agent.name)}: ${visible(i.agent.about)}` }, { text: kindFacts(i.agent, lang).join(" · "), dim: true }, ...i.agent.commands.map((c) => ({ text: `$ ${visible(c)}` })), { text: TEXT[lang].kinds[said ? "says" : "saysNothing"], dim: true }, ...(said ? said.split("\n").map((l) => ({ text: visible(l) })) : [])];
}
