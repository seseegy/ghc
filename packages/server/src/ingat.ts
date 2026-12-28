/**
 * Bahan pengingat untuk HP. Di sini hanya faktanya; kapan dan apakah pengingatnya muncul diputuskan di HP, menurut jam
 * tenang dan pilihan pemiliknya. Kunci yang pernah ditempel disebut jenis dan chatnya saja, tidak pernah isinya.
 */

import { readdirSync, readFileSync, statfsSync, statSync } from "node:fs";
import { join } from "node:path";
import { ACTIVITY_ENTRY, type Aktivitas, bandOf, type CatalogEntry, findSecrets, git, isObject, looksRandom, mark, maskSecrets, priceBands, repoState, type SecretKind, wibMidnight } from "@griphub-code/core";
import { userText } from "../../cli/src/agent/entries.ts";
import { lastBackup } from "../../cli/src/backup/snapshot.ts";
import type { Baris } from "./indeks.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Chat yang lebih lama diam dari ini tidak dibaca. */
const RECENT = 8 * DAY;
/** Jeda sepanjang ini mengakhiri satu sesi kerja. */
export const BREAK_MS = 15 * MINUTE;
const MAX_FOLDERS = 10;

/** Chat yang disebut sebuah pengingat. Tanpa judul bila judulnya memuat rahasia. */
export interface Chatnya {
	chat: string;
	folder: string;
	title?: string;
}

export interface Fakta {
	/** Berkas yang diubah agent dan belum di-commit. [since]: sejak perubahan paling lama. */
	work: (Chatnya & { files: number; since: number })[];
	keys: (Chatnya & { id: string; kind: SecretKind; at: number })[];
	/** Chat yang berhenti karena kuota atau batas harian. [until]: kapan pulihnya, bila diketahui. */
	stopped: (Chatnya & { at: number; ready: boolean; until?: number })[];
	/** Giliran terakhir di server ini. */
	last?: Chatnya & { at: number };
	/** Giliran tanpa jeda 15 menit, yang terakhir. */
	session?: { from: number; to: number };
	/** Rata-rata kredit per giliran, dari 20 yang terakhir. */
	average?: number;
	disk?: { free: number; total: number };
	/** Kapan layanan ditemukan mati sendiri, 24 jam terakhir. */
	deaths: number[];
	/** [last] null: belum pernah. [since]: chat yang dibuat sesudahnya. */
	backup?: { last: number | null; first: number; since: number };
	/** Satu model memakan lebih dari separuh kredit tujuh hari terakhir, dan ada yang setara dan jauh lebih murah. */
	cost?: { model: string; share: number; instead: string; times: number };
}

interface Dibaca {
	size: number;
	mtime: number;
	chat: string;
	keys: { id: string; kind: SecretKind; at: number }[];
	/** Awal setiap rahasia di chat ini, untuk memeriksa judulnya. Tidak pernah keluar dari proses ini. */
	starts: string[];
	stop: { at: number; code: string; kind: string; wait?: number } | null;
}

/** Yang diperlukan dari satu berkas chat: kunci yang ditempel pengguna, dan apakah giliran terakhirnya berhenti karena kuota. */
export function readChat(text: string): Omit<Dibaca, "size" | "mtime"> | null {
	const lines = text.split("\n");
	const parse = (l: string): any => {
		try {
			return JSON.parse(l);
		} catch {
			return null;
		}
	};
	const head = parse(lines[0]!);
	if (head?.type !== "session" || typeof head.id !== "string") return null;
	const out: Omit<Dibaca, "size" | "mtime"> = { chat: head.id, keys: [], starts: [], stop: null };
	for (const l of lines) {
		if (l.startsWith('{"type":"message"')) {
			if (l.includes('"role":"assistant"')) out.stop = null;
			if (!l.includes('"role":"user"')) continue;
			const e = parse(l);
			if (e?.message?.role !== "user") continue;
			const said = userText(e.message);
			const kinds = new Set<SecretKind>();
			for (const h of findSecrets(said)) {
				const value = said.slice(h.start, h.end);
				if (!h.strong && !looksRandom(value)) continue;
				kinds.add(h.kind);
				out.starts.push(value.slice(0, 8));
			}
			for (const kind of kinds) out.keys.push({ id: `${e.id}:${kind}`, kind, at: Date.parse(e.timestamp) || 0 });
		} else if (l.includes(`"${ACTIVITY_ENTRY.result}"`)) {
			const e = parse(l);
			const x = e?.customType === ACTIVITY_ENTRY.result && isObject(e.data) ? (e.data as any).summary?.error : undefined;
			out.stop = isObject(x) ? { at: Date.parse(e.timestamp) || 0, code: String(x.code ?? ""), kind: String(x.kind ?? ""), ...(typeof x.waitMs === "number" && { wait: x.waitMs }) } : null;
		}
	}
	return out;
}

/** Layanan yang menyala tanpa catatan bahwa yang sebelumnya berhenti dengan benar. */
export function deaths(log: string, from: number): number[] {
	const out: number[] = [];
	let up = false;
	for (const m of log.matchAll(/^(\S+) (start|stopped) /gm)) {
		const at = Date.parse(m[1]!);
		if (m[2] === "stopped") up = false;
		else {
			if (up && at >= from) out.push(at);
			up = true;
		}
	}
	return out;
}

/** Rentang kerja terakhir: giliran yang jaraknya kurang dari [BREAK_MS]. */
export function lastSession(turns: { from: number; to: number }[]): { from: number; to: number } | null {
	const all = [...turns].sort((a, b) => b.to - a.to);
	if (!all.length) return null;
	let { from, to } = all[0]!;
	for (const t of all) if (t.to >= from - BREAK_MS) from = Math.min(from, t.from);
	return { from, to };
}

/** Pengganti yang setara: sekelas menurut Router Pintar, bisa hal yang sama, dan tarifnya paling banyak separuhnya. */
export function cheaper(model: string, all: CatalogEntry[]): { id: string; times: number } | null {
	const m = all.find((x) => x.id === model);
	if (!m?.credits) return null;
	const bands = priceBands(all);
	const fit = all.filter((x) => x.id !== m.id && x.credits !== undefined && x.credits > 0 && x.credits <= m.credits! / 2 && bandOf(x, bands) === bandOf(m, bands) && !x.down && x.health.state !== "down" && (x.health.successRate ?? 100) >= 90 && x.tools !== false && !x.perImage && x.endpoint === m.endpoint && (x.reasoning ?? false) === (m.reasoning ?? false) && (m.vision !== true || x.vision === true) && (x.contextWindow ?? 0) >= (m.contextWindow ?? 0) * 0.8);
	const best = fit.sort((a, b) => b.credits! - a.credits! || (a.id < b.id ? -1 : 1))[0];
	return best ? { id: best.id, times: Math.round((m.credits / best.credits!) * 10) / 10 } : null;
}

export interface Bahan {
	now: number;
	root: string;
	sessions: string;
	log: string;
	activity: Aktivitas;
	row: (chat: string) => Baris | null;
	/** Kosong di endpoint khusus: kredit tidak berlaku di sana. */
	models: CatalogEntry[] | null;
	/** Batas harian masih menghalangi, atau saldonya masih habis. */
	blocked: { daily: boolean; balance: boolean };
	/** Giliran yang sedang jalan, sejak kapan. */
	running: number[];
}

export class Pengingat {
	private readonly files = new Map<string, Dibaca | null>();

	private look(b: Bahan): Dibaca[] {
		const out: Dibaca[] = [];
		const here = new Set<string>();
		const names = (dir: string) => {
			try {
				return readdirSync(dir);
			} catch {
				return [];
			}
		};
		for (const d of names(b.sessions)) {
			for (const n of names(join(b.sessions, d))) {
				if (!n.endsWith(".jsonl")) continue;
				const path = join(b.sessions, d, n);
				try {
					const st = statSync(path);
					if (st.mtimeMs < b.now - RECENT) continue;
					here.add(path);
					let r = this.files.get(path);
					if (!r || r.size !== st.size || r.mtime !== st.mtimeMs) {
						const x = readChat(readFileSync(path, "utf8"));
						this.files.set(path, (r = x && { ...x, size: st.size, mtime: st.mtimeMs }));
					}
					if (r) out.push(r);
				} catch {
					// Terhapus di antara didaftar dan dibaca.
				}
			}
		}
		for (const f of this.files.keys()) if (!here.has(f)) this.files.delete(f);
		return out;
	}

	async facts(b: Bahan): Promise<Fakta> {
		await b.activity.refresh();
		const chats = this.look(b);
		const starts = new Map(chats.map((c) => [c.chat, c.starts]));
		const name = (chat: string): Chatnya | null => {
			const r = b.row(chat);
			if (!r) return null;
			const shown = maskSecrets(r.title, () => "").count || starts.get(chat)?.some((s) => r.title.includes(s)) ? "" : r.title.slice(0, 200);
			return { chat, folder: r.folder, ...(shown && { title: shown }) };
		};
		const events = b.activity.events(b.now - 14 * DAY);
		const turns = events.filter((k) => k.turn);
		const out: Fakta = { work: await this.work(events, name, b.now), keys: [], stopped: [], deaths: [] };

		// Pesan yang sama ada di setiap chat hasil fork; yang disebut chat asalnya, yaitu yang berkasnya lebih dulu dibuat.
		const told = new Set<string>();
		for (const c of [...chats].sort((x, y) => (x.chat < y.chat ? -1 : 1))) {
			const n = name(c.chat);
			if (!n) continue;
			for (const k of c.keys) {
				if (k.at < b.now - RECENT || told.has(k.id)) continue;
				told.add(k.id);
				out.keys.push({ ...n, ...k });
			}
			const s = c.stop;
			if (!s || s.at < b.now - 3 * DAY) continue;
			if (s.code === "limit_daily") {
				const until = wibMidnight(s.at) + DAY;
				out.stopped.push({ ...n, at: s.at, until, ready: !b.blocked.daily });
			} else if (s.kind === "credits_exhausted" && !s.code.startsWith("limit_") && s.code !== "key_limit") out.stopped.push({ ...n, at: s.at, ready: !b.blocked.balance });
			else if (s.kind === "rate_limit" && (s.wait ?? 0) >= 5 * MINUTE) out.stopped.push({ ...n, at: s.at, until: s.at + s.wait!, ready: b.now >= s.at + s.wait! });
		}
		out.keys = out.keys.sort((x, y) => y.at - x.at).slice(0, 20);
		out.stopped = out.stopped.sort((x, y) => y.at - x.at).slice(0, 20);

		const last = [...turns].reverse().map((k) => ({ k, n: name(k.chat) })).find((x) => x.n);
		if (last) out.last = { ...last.n!, at: last.k.at };
		const session = lastSession([...turns.filter((k) => k.at > b.now - DAY).map((k) => ({ from: k.at - k.ms, to: k.at })), ...b.running.map((from) => ({ from, to: b.now }))]);
		if (session) out.session = session;

		try {
			const f = statfsSync(b.root);
			out.disk = { free: f.bavail * f.bsize, total: f.blocks * f.bsize };
		} catch {}
		out.deaths = deaths([`${b.log}.1`, b.log].map((f) => {
			try {
				return readFileSync(f, "utf8");
			} catch {
				return "";
			}
		}).join(""), b.now - DAY);
		const born = b.activity.born();
		if (born.length) {
			const at = lastBackup(b.root);
			out.backup = { last: at, first: born[0]!, since: born.filter((x) => x > (at ?? 0)).length };
		}
		if (b.models) this.money(out, turns, b.models, b.now);
		return out;
	}

	private money(out: Fakta, turns: ReturnType<Aktivitas["events"]>, models: CatalogEntry[], now: number): void {
		const paid = turns.filter((k) => k.credits > 0);
		const recent = paid.slice(-20);
		if (recent.length >= 3) out.average = recent.reduce((n, k) => n + k.credits, 0) / recent.length;
		const week = paid.filter((k) => k.at > now - 7 * DAY);
		const total = week.reduce((n, k) => n + k.credits, 0);
		if (week.length < 20 || total < 20) return;
		const by = new Map<string, number>();
		// Giliran dengan beberapa model tidak bisa dibagi, jadi hanya masuk jumlahnya.
		for (const k of week) if (k.models.length === 1) by.set(k.models[0]!, (by.get(k.models[0]!) ?? 0) + k.credits);
		const [model, spent] = [...by].sort((x, y) => y[1] - x[1])[0] ?? ["", 0];
		const other = spent > total / 2 ? cheaper(model, models) : null;
		if (other) out.cost = { model, share: Math.round((spent / total) * 100) / 100, instead: other.id, times: other.times };
	}

	/** Hanya berkas yang memang diubah agent; perubahan pengguna sendiri bukan urusan pengingat. */
	private async work(events: ReturnType<Aktivitas["events"]>, name: (chat: string) => Chatnya | null, now: number): Promise<Fakta["work"]> {
		const by = new Map<string, typeof events>();
		for (const k of events) if (k.files.length) by.set(k.folder, [...(by.get(k.folder) ?? []), k]);
		const out: Fakta["work"] = [];
		const seen = new Set<string>();
		for (const [folder, mine] of [...by].sort((a, b) => b[1].at(-1)!.at - a[1].at(-1)!.at).slice(0, MAX_FOLDERS)) {
			const repo = await repoState(folder).catch(() => null);
			if (!repo?.changes.length || seen.has(`${repo.root}/${repo.prefix}`)) continue;
			seen.add(`${repo.root}/${repo.prefix}`);
			const head = repo.hasCommits ? await git(["log", "-1", "--format=%ct"], { cwd: folder, userConfig: true, timeoutMs: 10_000 }) : null;
			const committed = head?.code === 0 ? Number(head.out.toString("utf8").trim()) * 1_000 || 0 : 0;
			let files = 0;
			let since = now;
			let chat = "";
			let last = 0;
			for (const c of repo.changes) {
				const marks = [mark(join(repo.root, c.path)), ...(c.path.startsWith(repo.prefix) ? [mark(join(folder, c.path.slice(repo.prefix.length)))] : [])];
				const touched = mine.filter((k) => k.files.some((f) => marks.includes(f)));
				if (!touched.length) continue;
				files++;
				// Perubahan sebelum commit terakhir kemungkinan sudah ikut di dalamnya.
				since = Math.min(since, (touched.find((k) => k.at > committed) ?? touched.at(-1)!).at);
				if (touched.at(-1)!.at > last) [last, chat] = [touched.at(-1)!.at, touched.at(-1)!.chat];
			}
			const n = files ? name(chat) : null;
			if (n) out.push({ ...n, files, since });
		}
		return out.sort((a, b) => a.since - b.since);
	}
}
