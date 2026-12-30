/**
 * Pesan terjadwal: waktunya, simpanannya, dan apa yang terjadi bila satu jadwal gagal. Semua waktu menurut WIB. Yang
 * mengirim pesannya ke chat ada di `layanan.ts`; di sini hanya ditentukan kapan dan dengan syarat apa.
 */

import { randomBytes } from "node:crypto";
import { atomicWrite, CLOCK, isObject, nextOf, parseRule, plainText, readStore, type StoreSpec, type Thinking, type When, wibDay } from "@griphub-code/core";
import type { Refused, TermsPerm } from "../../cli/src/agent/terms.ts";
import type { Lang } from "../../cli/src/text.ts";
import { serverPaths } from "./tempat.ts";
import { Galat, TEKS } from "./teks.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const MAX_SCHEDULES = 50;
/** Yang lebih terlambat dari ini berarti servernya mati atau tidur saat jadwalnya tiba. Pembaruan layanan jauh lebih cepat. */
export const LATE_MS = 5 * MINUTE;
export const MAX_FAILS = 3;
export const DEFAULT_CREDITS = 10;
export const DEFAULT_MINUTES = 30;
export const MAX_HISTORY = 20;
/** Sisa jatah sehari di bawah ini tidak cukup untuk satu permintaan pun. */
const LEAST = 0.01;
/** Jadwal sekali yang sudah selesai disimpan selama ini supaya hasilnya masih terlihat. */
const KEEP_DONE = 7 * DAY;
const FARTHEST = 366 * DAY;

export type Over = "running" | "ok" | "failed" | "limit" | "stopped" | "cut" | "skipped";
/** Bila satu langkah butuh izin: dilewati dan dilaporkan, atau ditunggu jawabannya. */
export type Need = "deny" | "wait";

/** Satu kali jalan. */
export interface Run {
	/** Kapan seharusnya jalan, atau kapan ditekan bila [manual]. */
	at: number;
	ref: string;
	over: Over;
	chat?: string;
	text?: Record<Lang, string>;
	manual?: true;
	credits?: number;
	ms?: number;
	refused?: Refused[];
	/** Kredit yang boleh dipakai kali ini; lebih kecil dari batas jadwalnya bila jatah hari itu hampir habis. */
	max?: number;
}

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
	/** Batas semua jalannya dalam satu hari WIB; null berarti hanya batas sekali jalan. */
	perDay: number | null;
	perm: TermsPerm;
	need: Need;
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
	last?: Run;
	/** Terbaru lebih dulu, paling banyak [MAX_HISTORY]. */
	history: Run[];
	/** Pemakaian di satu hari WIB. `full`: sudah dikabarkan bahwa jatahnya habis. */
	day?: { day: string; credits: number; runs: number; full?: true };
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
	/** Nol: tanpa batas sehari. */
	perDay?: number | undefined;
	perm: TermsPerm;
	need?: Need | undefined;
	allow?: string[] | undefined;
	answer?: number | undefined;
	late?: "run" | "skip" | undefined;
	branch?: boolean | undefined;
	model?: string | undefined;
	thinking?: Thinking | undefined;
};

// --- memeriksa yang diminta pengguna ----------------------------------------------------------------------------------

function readWhen(w: Draft["when"], now: number): When {
	const bad = (): never => {
		throw new Galat("choice", "bad_when");
	};
	if (w.kind === "once") {
		if (typeof w.at !== "number" || !Number.isFinite(w.at)) return bad();
		if (w.at <= now) throw new Galat("choice", "past");
		if (w.at > now + FARTHEST) throw new Galat("choice", "far");
		// Dibulatkan ke atas: ke bawah bisa jatuh ke waktu yang sudah lewat, dan jadwalnya tersimpan tanpa pernah jalan.
		return { kind: "once", at: Math.ceil(w.at / 1_000) * 1_000 };
	}
	if (typeof w.time !== "string" || !CLOCK.test(w.time)) return bad();
	if (w.kind !== "weekly") return { kind: w.kind, time: w.time };
	if (!Number.isInteger(w.day) || w.day! < 0 || w.day! > 6) return bad();
	return { kind: "weekly", time: w.time, day: w.day! };
}

const oneLine = (s: string, max: number) => [...plainText(s).replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();

/** Yang rutin tidak ditunggui siapa pun. Yang sekali biasanya disusul sendiri oleh pengirimnya. */
const usualNeed = (w: When): Need => (w.kind === "once" ? "wait" : "deny");

/** Bagian jadwal yang dipilih pengguna, sudah diperiksa. [old]: jadwal yang sedang diubah. */
export function readDraft(d: Draft, folder: string, now: number, old?: Schedule): Pick<Schedule, "name" | "text" | "chat" | "folder" | "when" | "credits" | "minutes" | "perDay" | "perm" | "need" | "allow" | "answer" | "late" | "branch" | "model" | "thinking"> {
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
	// App lama tidak mengenal dua pilihan ini, jadi yang sudah dipilih tidak boleh hilang karenanya.
	const perDay = when.kind === "once" ? null : d.perDay === undefined ? (old?.perDay ?? null) : d.perDay || null;
	if (perDay !== null && !(perDay > 0 && perDay <= 1_000_000)) throw new Galat("choice", "need_limit");
	return {
		name: oneLine(d.name ?? "", 60) || oneLine(text.split("\n")[0]!, 40) || "jadwal",
		text, chat: d.chat ?? null, folder, when, credits: d.credits, minutes: Math.round(minutes), perDay, perm: d.perm, need: d.need ?? old?.need ?? usualNeed(when), allow, answer,
		late: d.late ?? (when.kind === "once" ? "run" : "skip"), branch: d.branch === true,
		...(d.chat === undefined && d.model && { model: d.model }), ...(d.chat === undefined && d.thinking && { thinking: d.thinking }),
	};
}

// --- simpanan ---------------------------------------------------------------------------------------------------------

const isSchedule = (v: any): v is Schedule =>
	isObject(v) && typeof (v as any).id === "string" && typeof (v as any).text === "string" && typeof (v as any).folder === "string" && isObject((v as any).when) && ((v as any).when.kind === "once" ? Number.isFinite((v as any).when.at) : CLOCK.test((v as any).when.time)) && (v as any).credits > 0 && (v as any).minutes > 0 && ["read", "ask", "bypass"].includes((v as any).perm);

const store = (file: string): StoreSpec<Schedule[]> => ({ file, version: 1, empty: () => [], valid: (v) => Array.isArray(v) });

/** Versi lama hanya menulis `last`, jadi yang belum ada di riwayat ditambahkan. */
const historyOf = (s: Schedule): Run[] => {
	const all = Array.isArray(s.history) ? s.history.filter((r) => isObject(r) && typeof r.ref === "string") : [];
	return (s.last && !all.some((r) => r.ref === s.last!.ref) ? [s.last, ...all] : all.map((r) => (r.ref === s.last?.ref && r.over === "running" ? { ...r, ...s.last } : r))).slice(0, MAX_HISTORY);
};

const loadAll = (file: string): Schedule[] =>
	readStore(store(file)).filter(isSchedule).map((s) => ({ ...s, allow: Array.isArray(s.allow) ? s.allow : [], answer: s.answer ?? null, fails: s.fails ?? 0, next: s.next ?? null, chat: s.chat ?? null, late: s.late ?? (s.when.kind === "once" ? "run" : "skip"), branch: s.branch === true, perDay: s.perDay ?? null, need: s.need ?? usualNeed(s.when), history: historyOf(s), on: s.on !== false && (s.next ?? null) !== null }));

/** Untuk daftar di terminal selagi layanannya mati: hanya dibaca. */
export const savedSchedules = (lang: Lang) => loadAll(serverPaths().schedules).map(({ last, history: _h, ...s }) => ({ ...s, ...(last && { last: { ...last, text: last.text?.[lang] } }) }));

/** Yang sedang ditunggu sebelum jadwal yang sudah tiba bisa dikirim. */
export type Wait = "terminal" | "folder";

export type Tell = "paused" | "failed" | "limit" | "skipped" | "daily";

export interface JadwalHost {
	now: () => number;
	/** Mengirim pesannya. Mengembalikan chatnya, atau apa yang ditunggu. Melempar [Galat] bila tidak bisa. */
	send: (s: Schedule, ref: string, due: number, manual: boolean) => Promise<{ chat: string; base?: string } | { wait: Wait }>;
	/** Pesan dengan `ref` ini sudah pernah tersimpan di chat itu. */
	sent: (ref: string) => string | null;
	/** Jadwal berhenti sendiri, atau satu kali jalannya tidak berhasil. */
	tell: (s: Schedule, what: Tell) => void;
	/** Endpoint sendiri tidak memakai kredit, jadi batas hariannya tidak berlaku. */
	custom: () => boolean;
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
		const { why: _w, model: _m, thinking: _t, ...rest } = old ?? ({ id: `j_${randomBytes(6).toString("hex")}`, made: now, fails: 0, history: [] as Run[] } as unknown as Schedule);
		const next = nextOf(draft.when, now);
		if (next === null && draft.when !== old?.when) throw new Galat("choice", "past");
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
		for (const s of this.all) for (const r of s.history) if (r.over === "running" && !alive(r.ref)) this.edit(this.get(s.id), r.ref, { over: "cut" });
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
				const x = this.begin(s.id, { at: due, ref, over: "skipped" }, this.after(s, now));
				if (x) this.h.tell(x, "skipped");
				return;
			}
		}
		const max = this.room(s, now);
		if (max !== null && max < LEAST) {
			this.forget(s.id);
			const told = s.day?.full === true;
			const x = this.begin(s.id, { at: due, ref, over: "skipped", text: { id: TEKS.id.say.day_full, en: TEKS.en.say.day_full } }, { ...this.after(s, now), day: { ...this.today(s, now), full: true } });
			if (x && !told) this.h.tell(x, "daily");
			return;
		}
		this.sending.add(s.id);
		try {
			const r = await this.h.send(max === null ? s : { ...s, credits: Math.min(s.credits, max) }, ref, due, false);
			if ("wait" in r) return void this.waits.set(s.id, r.wait);
			this.sent(s, due, this.h.now(), ref, r.chat, r.base, max);
		} catch (e) {
			const say = e instanceof Galat ? e.say : (l: Lang) => TEKS[l].say.internal("jadwal");
			if (!(e instanceof Galat)) this.h.fail(e);
			this.forget(s.id);
			if (this.begin(s.id, { at: due, ref, over: "running" }, this.after(s, this.h.now()))) this.result(ref, "failed", { id: say("id"), en: say("en") });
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

	private sent(s: Schedule, due: number, now: number, ref: string, chat: string, base?: string, max: number | null = this.room(s, now)): void {
		this.forget(s.id);
		this.begin(s.id, { at: due, ref, over: "running", chat, ...(max !== null && { max: Math.min(s.credits, Math.max(0, max)) }) }, { ...(base !== undefined && { base }), ...this.after(s, now) });
	}

	// --- riwayat dan jatah sehari ------------------------------------------------------------------------------------------

	private today(s: Schedule, now: number): NonNullable<Schedule["day"]> {
		const day = wibDay(now);
		return s.day?.day === day ? s.day : { day, credits: 0, runs: 0 };
	}

	/** Pemakaian hari ini, untuk daftar. */
	used(s: Schedule): { credits: number; runs: number } {
		const { credits, runs } = this.today(s, this.h.now());
		return { credits, runs };
	}

	/** Kredit yang masih boleh dipakai hari ini. Yang sedang jalan dihitung sebesar jatahnya, bukan yang sudah terpakai. */
	private room(s: Schedule, now: number): number | null {
		if (s.perDay === null || this.h.custom()) return null;
		const held = s.history.reduce((n, r) => n + (r.over === "running" ? Math.max(0, (r.max ?? s.credits) - (r.credits ?? 0)) : 0), 0);
		return s.perDay - this.today(s, now).credits - held;
	}

	private begin(id: string, run: Run, change: Partial<Schedule>): Schedule | null {
		const s = this.all.find((x) => x.id === id);
		if (!s) return null;
		const day = change.day ?? this.today(s, this.h.now());
		return this.set(id, { ...change, last: run, history: [run, ...s.history.filter((r) => r.ref !== run.ref)].slice(0, MAX_HISTORY), day: run.over === "running" ? { ...day, runs: day.runs + 1 } : day });
	}

	private edit(s: Schedule, ref: string, change: Partial<Run>, more: Partial<Schedule> = {}): Schedule {
		const to = (r: Run): Run => (r.ref === ref ? { ...r, ...change } : r);
		return this.set(s.id, { ...(s.last && { last: to(s.last) }), history: s.history.map(to), ...more })!;
	}

	private find(ref: string): { s: Schedule; run: Run } | null {
		for (const s of this.all) for (const run of s.history) if (run.ref === ref) return { s, run };
		return null;
	}

	/** Chat ini sedang mengerjakan jadwal yang memakai cabangnya sendiri. */
	branched(chat: string): boolean {
		return this.all.some((s) => s.branch && s.history.some((r) => r.over === "running" && r.chat === chat));
	}

	/** Menjalankan sekali sekarang, juga selagi dijeda. Waktu berikutnya tidak bergeser. */
	async run(id: string): Promise<Schedule> {
		const s = this.get(id);
		if (this.sending.has(id) || s.history.some((r) => r.over === "running")) throw new Galat("running", "schedule_running");
		const now = this.h.now();
		const max = this.room(s, now);
		if (max !== null && max < LEAST) throw new Galat("choice", "day_full");
		const ref = `${s.id}_m${now.toString(36)}`;
		this.sending.add(id);
		try {
			const r = await this.h.send(max === null ? s : { ...s, credits: Math.min(s.credits, max) }, ref, now, true);
			if ("wait" in r) throw new Galat("running", r.wait === "terminal" ? "in_terminal" : "schedule_busy");
			this.begin(id, { at: now, ref, over: "running", chat: r.chat, manual: true, ...(max !== null && { max: Math.min(s.credits, max) }) }, r.base === undefined ? {} : { base: r.base });
			return this.get(id);
		} finally {
			this.sending.delete(id);
		}
	}

	/** Menambahkan satu perintah yang tadinya ditolak ke yang diizinkan untuk jadwal ini. */
	allow(id: string, rule: string): Schedule {
		const s = this.get(id);
		if (typeof parseRule(rule, s.folder) === "string") throw new Galat("choice", (l) => TEKS[l].say.bad_allow(rule));
		return s.allow.includes(rule) ? s : this.set(id, { allow: [...s.allow, rule] })!;
	}

	/** Kredit satu kali jalan sejauh ini. Selisihnya masuk hari saat kabarnya tiba. */
	cost(ref: string, credits: number): void {
		const x = this.find(ref);
		if (!x) return;
		const day = this.today(x.s, this.h.now());
		this.edit(x.s, ref, { credits }, { day: { ...day, credits: Math.max(0, day.credits + credits - (x.run.credits ?? 0)) } });
	}

	/** Satu kali jalan berakhir. Tiga kegagalan berturut-turut menjeda jadwalnya. */
	result(ref: string, over: Exclude<Over, "running" | "skipped">, text?: Record<Lang, string>, more: Pick<Run, "ms" | "refused"> = {}): void {
		const found = this.find(ref);
		if (!found || found.run.over !== "running") return;
		const { s, run } = found;
		// Berhenti karena jatah hari itu tinggal sedikit bukan kegagalan jadwalnya.
		const short = over === "limit" && run.max !== undefined && run.max < s.credits - 1e-9;
		const bad = over === "failed" || over === "limit";
		const fails = over === "ok" ? 0 : s.fails + (bad && !short ? 1 : 0);
		const stop = bad && !short && fails >= MAX_FAILS && s.on;
		const x = this.edit(s, ref, { over, ...(text && { text }), ...more }, { fails, ...(stop && { on: false, why: "failed" as const }) });
		if (stop) this.h.tell(x, "paused");
		else if (bad) this.h.tell(x, over);
	}
}
