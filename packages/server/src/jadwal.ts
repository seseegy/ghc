/**
 * Pesan terjadwal: waktunya, simpanannya, dan apa yang terjadi bila satu jadwal gagal. Semua waktu menurut WIB. Yang
 * mengirim pesannya ke chat ada di `layanan.ts`; di sini hanya ditentukan kapan dan dengan syarat apa.
 */

import { randomBytes } from "node:crypto";
import { isObject, parseRule, plainText, readStore, type StoreSpec, type Thinking, wibDay } from "@griphub-code/core";
import { atomicWrite } from "@griphub-code/core";
import type { TermsPerm } from "../../cli/src/agent/terms.ts";
import type { Lang } from "../../cli/src/text.ts";
import { serverPaths } from "./tempat.ts";
import { Galat, TEKS } from "./teks.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const WIB = 7 * 60 * MINUTE;

export const MAX_SCHEDULES = 50;
/** Yang lebih terlambat dari ini berarti servernya mati atau tidur saat jadwalnya tiba. Pembaruan layanan jauh lebih cepat. */
export const LATE_MS = 5 * MINUTE;
export const MAX_FAILS = 3;
export const DEFAULT_CREDITS = 10;
export const DEFAULT_MINUTES = 30;
/** Jadwal sekali yang sudah selesai disimpan selama ini supaya hasilnya masih terlihat. */
const KEEP_DONE = 7 * DAY;
const FARTHEST = 366 * DAY;

export type When = { kind: "once"; at: number } | { kind: "daily" | "workdays"; time: string } | { kind: "weekly"; time: string; day: number };
export type Over = "running" | "ok" | "failed" | "limit" | "stopped" | "cut" | "skipped";

export interface Schedule {
	id: string;
	name: string;
	text: string;
	/** Chat yang dituju, atau null untuk chat baru di [folder] setiap kali. */
	chat: string | null;
	folder: string;
	when: When;
	/** Keduanya selalu ada: yang berlaku mengikuti endpoint yang dipakai saat jadwalnya jalan. */
	credits: number;
	minutes: number;
	perm: TermsPerm;
	/** Perintah yang diizinkan hanya untuk jadwal ini. */
	allow: string[];
	/** Menit sebelum pertanyaan agent memakai yang disarankan; null berarti menunggu. */
	answer: number | null;
	late: "run" | "skip";
	branch: boolean;
	/** Untuk chat baru; tanpa ini memakai bawaan server. */
	model?: string;
	thinking?: Thinking;
	/** Cabang sebelum cabang jadwal dibuat, supaya cabang berikutnya tidak bertumpuk. */
	base?: string;
	on: boolean;
	/** Kenapa berhenti sendiri. */
	why?: "failed" | "chat";
	next: number | null;
	fails: number;
	last?: { at: number; ref: string; over: Over; chat?: string; text?: Record<Lang, string> };
	made: number;
	lang: Lang;
}

export type Draft = {
	name?: string | undefined;
	text: string;
	chat?: string | undefined;
	folder?: string | undefined;
	when: { kind: When["kind"]; at?: number | undefined; time?: string | undefined; day?: number | undefined };
	credits: number;
	minutes?: number | undefined;
	perm: TermsPerm;
	allow?: string[] | undefined;
	answer?: number | undefined;
	late?: "run" | "skip" | undefined;
	branch?: boolean | undefined;
	model?: string | undefined;
	thinking?: Thinking | undefined;
};

// --- waktu ------------------------------------------------------------------------------------------------------------

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Hari dalam minggu menurut WIB; 0 = Minggu. */
export const wibWeekday = (at: number): number => new Date(at + WIB).getUTCDay();

/** Jadwal berikutnya yang tepat sesudah [after], atau null bila tidak ada lagi. */
export function nextOf(when: When, after: number): number | null {
	if (when.kind === "once") return when.at > after ? when.at : null;
	const [, h, m] = TIME.exec(when.time)!;
	const start = Date.parse(`${wibDay(after)}T00:00:00Z`) - WIB;
	for (let i = 0; i <= 7; i++) {
		const at = start + i * DAY + Number(h) * 60 * MINUTE + Number(m) * MINUTE;
		if (at <= after) continue;
		const day = wibWeekday(at);
		if (when.kind === "daily" || (when.kind === "workdays" && day >= 1 && day <= 5) || (when.kind === "weekly" && day === when.day)) return at;
	}
	return null;
}

// --- memeriksa yang diminta pengguna ----------------------------------------------------------------------------------

function readWhen(w: Draft["when"], now: number): When {
	const bad = (): never => {
		throw new Galat("choice", "bad_when");
	};
	if (w.kind === "once") {
		if (typeof w.at !== "number" || !Number.isFinite(w.at)) return bad();
		if (w.at <= now) throw new Galat("choice", "past");
		if (w.at > now + FARTHEST) throw new Galat("choice", "far");
		return { kind: "once", at: Math.floor(w.at / 1_000) * 1_000 };
	}
	if (typeof w.time !== "string" || !TIME.test(w.time)) return bad();
	if (w.kind !== "weekly") return { kind: w.kind, time: w.time };
	if (!Number.isInteger(w.day) || w.day! < 0 || w.day! > 6) return bad();
	return { kind: "weekly", time: w.time, day: w.day! };
}

const oneLine = (s: string, max: number) => [...plainText(s).replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();

/** Bagian jadwal yang dipilih pengguna, sudah diperiksa. [old]: jadwal yang sedang diubah. */
export function readDraft(d: Draft, folder: string, now: number, old?: Schedule): Pick<Schedule, "name" | "text" | "chat" | "folder" | "when" | "credits" | "minutes" | "perm" | "allow" | "answer" | "late" | "branch" | "model" | "thinking"> {
	const text = d.text.trim();
	if (!text) throw new Galat("choice", "no_text");
	const same = old && JSON.stringify({ at: d.when.at, kind: d.when.kind }) === JSON.stringify({ at: old.when.kind === "once" ? old.when.at : undefined, kind: old.when.kind }) && old.when.kind === "once";
	// Waktu yang tidak diubah boleh sudah lewat: yang sedang disunting hanya bagian lain.
	const when = same ? old!.when : readWhen(d.when, now);
	if (!(d.credits > 0) || d.credits > 1_000_000) throw new Galat("choice", "need_limit");
	const minutes = d.minutes ?? DEFAULT_MINUTES;
	if (!(minutes >= 1 && minutes <= 1_440)) throw new Galat("choice", "need_limit");
	const allow = [...new Set((d.allow ?? []).map((a) => oneLine(a, 200)).filter(Boolean))];
	for (const a of allow) {
		const r = parseRule(a, folder);
		if (typeof r === "string") throw new Galat("choice", (l) => TEKS[l].say.bad_allow(a));
	}
	const answer = d.answer ?? null;
	if (answer !== null && !(answer >= 1 && answer <= 1_440)) throw new Galat("choice", "bad_when");
	return {
		name: oneLine(d.name ?? "", 60) || oneLine(text.split("\n")[0]!, 40) || "jadwal",
		text, chat: d.chat ?? null, folder, when, credits: d.credits, minutes: Math.round(minutes), perm: d.perm, allow, answer,
		late: d.late ?? (when.kind === "once" ? "run" : "skip"), branch: d.branch === true,
		...(d.chat === undefined && d.model && { model: d.model }), ...(d.chat === undefined && d.thinking && { thinking: d.thinking }),
	};
}

// --- simpanan ---------------------------------------------------------------------------------------------------------

const isSchedule = (v: any): v is Schedule =>
	isObject(v) && typeof (v as any).id === "string" && typeof (v as any).text === "string" && typeof (v as any).folder === "string" && isObject((v as any).when) && ((v as any).when.kind === "once" ? Number.isFinite((v as any).when.at) : TIME.test((v as any).when.time)) && (v as any).credits > 0 && (v as any).minutes > 0 && ["read", "ask", "bypass"].includes((v as any).perm);

const store = (file: string): StoreSpec<Schedule[]> => ({ file, version: 1, empty: () => [], valid: (v) => Array.isArray(v) });

const loadAll = (file: string): Schedule[] =>
	readStore(store(file)).filter(isSchedule).map((s) => ({ ...s, allow: Array.isArray(s.allow) ? s.allow : [], answer: s.answer ?? null, fails: s.fails ?? 0, next: s.next ?? null, chat: s.chat ?? null, late: s.late ?? (s.when.kind === "once" ? "run" : "skip"), branch: s.branch === true, on: s.on !== false && (s.next ?? null) !== null }));

/** Untuk daftar di terminal selagi layanannya mati: hanya dibaca. */
export const savedSchedules = (lang: Lang) => loadAll(serverPaths().schedules).map(({ last, ...s }) => ({ ...s, ...(last && { last: { ...last, text: last.text?.[lang] } }) }));

/** Yang sedang ditunggu sebelum jadwal yang sudah tiba bisa dikirim. */
export type Wait = "terminal" | "folder";

export interface JadwalHost {
	now: () => number;
	/** Mengirim pesannya. Mengembalikan chatnya, atau apa yang ditunggu. Melempar [Galat] bila tidak bisa. */
	send: (s: Schedule, ref: string, due: number) => Promise<{ chat: string; base?: string } | { wait: Wait }>;
	/** Pesan dengan `ref` ini sudah pernah tersimpan di chat itu. */
	sent: (ref: string) => string | null;
	/** Jadwal berhenti sendiri, atau satu kali jalannya tidak berhasil. */
	tell: (s: Schedule, what: "paused" | "failed" | "limit" | "skipped") => void;
	fail: (e: unknown) => void;
}

export class Jadwal {
	private readonly file: string;
	private readonly h: JadwalHost;
	private all: Schedule[] = [];
	private readonly waits = new Map<string, Wait>();
	/** Jadwal yang sudah dinilai terlambat atau tidak, menurut waktu jatuhnya. */
	private readonly seen = new Map<string, number>();
	private readonly sending = new Set<string>();

	constructor(file: string, h: JadwalHost) {
		this.file = file;
		this.h = h;
		this.all = loadAll(file);
	}

	private save(): void {
		atomicWrite(this.file, `${JSON.stringify({ version: 1, data: this.all }, null, 2)}\n`);
	}

	list(chat?: string): (Schedule & { wait?: Wait })[] {
		return this.all
			.filter((s) => chat === undefined || s.chat === chat)
			.map((s) => ({ ...s, ...(this.waits.has(s.id) && { wait: this.waits.get(s.id)! }) }))
			.sort((a, b) => Number(b.on) - Number(a.on) || (a.next ?? Number.POSITIVE_INFINITY) - (b.next ?? Number.POSITIVE_INFINITY) || b.made - a.made);
	}

	get(id: string): Schedule {
		const s = this.all.find((x) => x.id === id);
		if (!s) throw new Galat("no_chat", "no_schedule");
		return s;
	}

	/** Dipasang atau diubah. Tidak pernah tersimpan setengah: kalau disknya gagal, daftarnya kembali seperti semula. */
	put(draft: ReturnType<typeof readDraft>, lang: Lang, id?: string): Schedule {
		const now = this.h.now();
		const old = id === undefined ? undefined : this.get(id);
		if (!old && this.all.filter((s) => s.on).length >= MAX_SCHEDULES) throw new Galat("choice", (l) => TEKS[l].say.many_schedules(MAX_SCHEDULES));
		const { why: _w, model: _m, thinking: _t, ...rest } = old ?? ({ id: `j_${randomBytes(6).toString("hex")}`, made: now, fails: 0 } as Schedule);
		const next = nextOf(draft.when, now);
		const s: Schedule = { ...rest, ...draft, lang, fails: 0, next, on: next !== null && (old ? old.on || old.next === null || old.why !== undefined : true) };
		this.change(() => (this.all = old ? this.all.map((x) => (x.id === s.id ? s : x)) : [...this.all, s]));
		this.forget(s.id);
		return s;
	}

	private change(f: () => void): void {
		const before = this.all;
		f();
		try {
			this.save();
		} catch (e) {
			this.all = before;
			throw e;
		}
	}

	private forget(id: string): void {
		this.waits.delete(id);
		this.seen.delete(id);
	}

	private set(id: string, change: Partial<Schedule>): Schedule | null {
		const old = this.all.find((x) => x.id === id);
		if (!old) return null;
		const s = { ...old, ...change };
		if ("why" in change && change.why === undefined) delete s.why;
		this.change(() => (this.all = this.all.map((x) => (x.id === id ? s : x))));
		return s;
	}

	pause(id: string): Schedule {
		this.get(id);
		this.forget(id);
		return this.set(id, { on: false })!;
	}

	/** Yang terlewat selama dijeda tidak dikejar. */
	resume(id: string): Schedule {
		const s = this.get(id);
		const next = nextOf(s.when, this.h.now());
		if (next === null) throw new Galat("choice", "past");
		this.forget(id);
		return this.set(id, { on: true, next, fails: 0, why: undefined as never })!;
	}

	remove(id: string): void {
		this.get(id);
		this.forget(id);
		this.change(() => (this.all = this.all.filter((x) => x.id !== id)));
	}

	/** Chat yang dituju sudah dihapus. */
	orphan(chat: string): void {
		for (const s of this.all) if (s.chat === chat && s.on) this.h.tell(this.set(s.id, { on: false, why: "chat" })!, "paused");
	}

	/** Sesudah layanan menyala lagi: yang sedang jalan saat itu sudah terputus, dan chatnya sendiri yang menandainya. */
	recover(alive: (ref: string) => boolean): void {
		for (const s of this.all) if (s.last?.over === "running" && !alive(s.last.ref)) this.set(s.id, { last: { ...s.last, over: "cut" } });
	}

	/** Dipanggil setiap detik. */
	tick(): void {
		const now = this.h.now();
		if (this.all.some((s) => !s.on && s.when.kind === "once" && s.next === null && (s.last?.at ?? s.made) < now - KEEP_DONE)) this.change(() => (this.all = this.all.filter((s) => s.on || s.when.kind !== "once" || s.next !== null || (s.last?.at ?? s.made) >= now - KEEP_DONE)));
		for (const s of this.all) if (s.on && s.next !== null && s.next <= now && !this.sending.has(s.id)) void this.due(s, s.next, now).catch((e) => this.h.fail(e));
	}

	private async due(s: Schedule, due: number, now: number): Promise<void> {
		const ref = `${s.id}_${due.toString(36)}`;
		// Pesannya sudah tersimpan tepat sebelum layanan mati; yang belum sempat hanya catatan di sini.
		const had = this.h.sent(ref);
		if (had !== null) return void this.sent(s, due, now, ref, had);
		if (this.seen.get(s.id) !== due) {
			this.seen.set(s.id, due);
			if (now - due > LATE_MS && s.late === "skip") {
				this.forget(s.id);
				const x = this.set(s.id, { last: { at: due, ref, over: "skipped" }, ...this.after(s, now) });
				if (x) this.h.tell(x, "skipped");
				return;
			}
		}
		this.sending.add(s.id);
		try {
			const r = await this.h.send(s, ref, due);
			if ("wait" in r) return void this.waits.set(s.id, r.wait);
			this.sent(s, due, this.h.now(), ref, r.chat, r.base);
		} catch (e) {
			const say = e instanceof Galat ? e.say : (l: Lang) => TEKS[l].say.internal("jadwal");
			if (!(e instanceof Galat)) this.h.fail(e);
			this.forget(s.id);
			if (this.set(s.id, { last: { at: due, ref, over: "running" }, ...this.after(s, this.h.now()) })) this.result(ref, "failed", { id: say("id"), en: say("en") });
		} finally {
			this.sending.delete(s.id);
		}
	}

	private after(s: Schedule, now: number): Pick<Schedule, "next" | "on"> {
		// Selagi pesannya dikirim, jadwalnya bisa saja diubah atau dijeda.
		const cur = this.all.find((x) => x.id === s.id) ?? s;
		const next = nextOf(cur.when, Math.max(now, s.next ?? now));
		return { next, on: cur.on && next !== null };
	}

	private sent(s: Schedule, due: number, now: number, ref: string, chat: string, base?: string): void {
		this.forget(s.id);
		this.set(s.id, { last: { at: due, ref, over: "running", chat }, ...(base !== undefined && { base }), ...this.after(s, now) });
	}

	/** Satu kali jalan berakhir. Tiga kegagalan berturut-turut menjeda jadwalnya. */
	result(ref: string, over: Exclude<Over, "running" | "skipped">, text?: Record<Lang, string>): void {
		const s = this.all.find((x) => x.last?.ref === ref);
		if (!s || s.last!.over !== "running") return;
		const bad = over === "failed" || over === "limit";
		const fails = over === "ok" ? 0 : s.fails + (bad ? 1 : 0);
		const { text: _t, ...last } = s.last!;
		const stop = bad && fails >= MAX_FAILS && s.on;
		const x = this.set(s.id, { last: { ...last, over, ...(text && { text }) }, fails, ...(stop && { on: false, why: "failed" as const }) })!;
		if (stop) this.h.tell(x, "paused");
		else if (bad) this.h.tell(x, over);
	}
}
