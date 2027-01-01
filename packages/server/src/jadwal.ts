/**
 * Pesan terjadwal: waktunya, simpanannya, dan apa yang terjadi bila satu jadwal gagal. Semua waktu menurut WIB. Yang
 * mengirim pesannya ke chat ada di `layanan.ts`; di sini hanya ditentukan kapan dan dengan syarat apa.
 */

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { type AgentKind, atomicWrite, CLOCK, isObject, MAX_EVERY, MIN_EVERY, nextOf, parseRule, plainText, readStore, type Rhythm, type StoreSpec, type Thinking, wibDay } from "@griphub-code/core";
import type { Refused, TermsPerm } from "../../cli/src/agent/terms.ts";
import type { Lang } from "../../cli/src/text.ts";
import { CHECK_MS, type Keluaran, type Setuju, type Tolak } from "./pemeriksa.ts";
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

/** `checking`: perintahnya sedang jalan. `quiet`: syaratnya tidak terpenuhi, jadi agent tidak dibangunkan. */
export type Over = "running" | "ok" | "failed" | "limit" | "stopped" | "cut" | "skipped" | "checking" | "quiet";
/** Kapan perintahnya berarti sesuatu. Untuk syarat agent: gagal, berhasil, atau berubah. `always` hanya untuk perintah saja. */
export type On = "failed" | "ok" | "changed" | "always";
export interface Check extends Setuju {
	command: string;
	on: On;
	/** Sidik keluaran terakhir, untuk `changed`. */
	seen?: string;
}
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
	/** Server MCP yang tidak menjawab sampai batas waktunya, jadi langkahnya dilewati. */
	stalled?: string[];
	/** Kredit yang boleh dipakai kali ini; lebih kecil dari batas jadwalnya bila jatah hari itu hampir habis. */
	max?: number;
	/** Kode keluar dan akhir keluaran perintahnya. */
	code?: number;
	out?: string;
	/** Yang sepi dan berurutan disatukan: berapa kali, dan sejak kapan. */
	n?: number;
	since?: number;
	/** Hasil perintah yang dikabarkan; tidak disatukan dengan yang lain. */
	loud?: true;
}

export interface Schedule {
	id: string;
	name: string;
	text: string;
	/** Chat yang dituju, atau null untuk chat baru di [folder] setiap kali. */
	chat: string | null;
	folder: string;
	when: Rhythm;
	/** Perintah yang dijalankan griphub sendiri, tanpa model. */
	check?: Check;
	/** Hanya perintah itu, tanpa agent. */
	only?: true;
	/** Keduanya selalu ada: yang berlaku mengikuti endpoint yang dipakai saat jadwalnya jalan. */
	credits: number;
	minutes: number;
	/** Batas semua jalannya dalam satu hari WIB; null berarti hanya batas sekali jalan. */
	perDay: number | null;
	perm: TermsPerm;
	/** Subagent bernama yang mengerjakannya. Tanpa ini: agent utama. */
	agent?: { id: string; from: AgentKind["from"] };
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
	why?: "failed" | "chat" | "changed";
	next: number | null;
	fails: number;
	last?: Run;
	/** Terbaru lebih dulu, paling banyak [MAX_HISTORY]. */
	history: Run[];
	/** Pemakaian di satu hari WIB. `full`: sudah dikabarkan bahwa jatahnya habis. */
	day?: { day: string; credits: number; runs: number; checks?: number; full?: true };
	/** Hasil perintah terakhir yang perlu dikabarkan, untuk HP yang baru menyambung. */
	alert?: { at: number; over: Over; text: Record<Lang, string> };
	made: number;
	lang: Lang;
}

export type Draft = {
	name?: string | undefined;
	text: string;
	chat?: string | undefined;
	folder?: string | undefined;
	when: { kind: Rhythm["kind"]; at?: number | undefined; time?: string | undefined; day?: number | undefined; every?: number | undefined; from?: string | undefined; to?: string | undefined; days?: number[] | undefined; times?: string[] | undefined };
	/** `approved`: pengguna baru saja menyetujui perintah ini jalan sendiri. */
	check?: { command: string; on: On; approved?: boolean | undefined } | undefined;
	only?: boolean | undefined;
	credits: number;
	minutes?: number | undefined;
	/** Nol: tanpa batas sehari. */
	perDay?: number | undefined;
	perm: TermsPerm;
	/** Nama subagent-nya; kosong berarti agent utama. */
	agent?: string | undefined;
	need?: Need | undefined;
	allow?: string[] | undefined;
	answer?: number | undefined;
	late?: "run" | "skip" | undefined;
	branch?: boolean | undefined;
	model?: string | undefined;
	thinking?: Thinking | undefined;
};

// --- memeriksa yang diminta pengguna ----------------------------------------------------------------------------------

const isTime = (v: unknown): v is string => typeof v === "string" && CLOCK.test(v);
const isDays = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
const sorted = <T>(v: T[]): T[] => [...new Set(v)].sort();

function readWhen(w: Draft["when"], now: number): Rhythm {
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
	if (w.kind === "every") {
		if (!Number.isInteger(w.every) || w.every! < MIN_EVERY || w.every! > MAX_EVERY) throw new Galat("choice", "bad_every");
		if ((w.from === undefined) !== (w.to === undefined) || (w.from !== undefined && (!isTime(w.from) || !isTime(w.to) || w.from === w.to)) || (w.days !== undefined && !isDays(w.days))) return bad();
		return { kind: "every", every: w.every!, ...(w.from !== undefined && { from: w.from, to: w.to! }), ...(w.days && new Set(w.days).size < 7 && { days: sorted(w.days) }) };
	}
	if (w.kind === "days") {
		if (!isDays(w.days) || !Array.isArray(w.times) || !w.times.length || w.times.length > 24 || !w.times.every(isTime)) return bad();
		return { kind: "days", days: sorted(w.days), times: sorted(w.times) };
	}
	if (!isTime(w.time)) return bad();
	if (w.kind !== "weekly") return { kind: w.kind, time: w.time };
	if (!Number.isInteger(w.day) || w.day! < 0 || w.day! > 6) return bad();
	return { kind: "weekly", time: w.time, day: w.day! };
}

const oneLine = (s: string, max: number) => [...plainText(s).replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();

/** Yang rutin tidak ditunggui siapa pun. Yang sekali biasanya disusul sendiri oleh pengirimnya. */
const usualNeed = (w: Rhythm): Need => (w.kind === "once" ? "wait" : "deny");

/** Perintah yang masih sama tidak perlu disetujui lagi: isinya tetap diperiksa setiap kali sebelum dijalankan. */
export const sameCheck = (d: Draft, folder: string, old?: Schedule): boolean => old?.check !== undefined && old.why !== "changed" && old.folder === folder && old.check.command === d.check?.command.trim();

/** Yang berhenti lebih rapat dari satu hari tetap punya batas, juga bila dibuat di endpoint yang tidak memakai kredit. */
const DAY_TIMES = 3;

/** Bagian jadwal yang dipilih pengguna, sudah diperiksa. [old]: jadwal yang sedang diubah. [approval]: untuk perintah yang baru. */
export function readDraft(d: Draft, folder: string, now: number, old?: Schedule, approval?: Setuju, custom = false, agent?: Schedule["agent"]): Pick<Schedule, "agent" | "name" | "text" | "chat" | "folder" | "when" | "credits" | "minutes" | "perDay" | "perm" | "need" | "allow" | "answer" | "late" | "branch" | "model" | "thinking" | "check" | "only"> {
	const only = d.only === true;
	const command = d.check?.command.trim();
	if (only && !command) throw new Galat("choice", "no_command");
	const text = only ? command! : d.text.trim();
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
	const often = when.kind === "every" && !only && perDay === null;
	if (often && !custom) throw new Galat("choice", "need_day");
	let check: Check | undefined;
	if (d.check) {
		if (!command) throw new Galat("choice", "no_command");
		if (only ? d.check.on === "ok" : d.check.on === "always") throw new Galat("choice", "bad_message");
		const kept = sameCheck(d, folder, old) ? old!.check! : undefined;
		const given = approval ?? kept;
		if (!given) throw new Galat("choice", "need_approval");
		check = { command, on: d.check.on, rules: given.rules, seal: given.seal, ...(kept?.seen !== undefined && { seen: kept.seen }) };
	}
	if (only) {
		return {
			name: oneLine(d.name ?? "", 60) || oneLine(text, 40), text, chat: null, folder, when, credits: d.credits, minutes: Math.round(minutes), perDay: null, perm: "ask", need: "deny", allow: [], answer: null,
			late: d.late ?? (when.kind === "once" ? "run" : "skip"), branch: false, check: check!, only: true,
		};
	}
	return {
		name: oneLine(d.name ?? "", 60) || oneLine(text.split("\n")[0]!, 40) || "jadwal",
		text, chat: d.chat ?? null, folder, when, credits: d.credits, minutes: Math.round(minutes), perDay: often ? d.credits * DAY_TIMES : perDay, perm: d.perm, need: d.need ?? old?.need ?? usualNeed(when), allow, answer,
		late: d.late ?? (when.kind === "once" ? "run" : "skip"), branch: d.branch === true,
		...(d.chat === undefined && d.model && { model: d.model }), ...(d.chat === undefined && d.thinking && { thinking: d.thinking }), ...(check && { check }), ...(agent && { agent }),
	};
}

// --- simpanan ---------------------------------------------------------------------------------------------------------

const isRhythm = (w: any): w is Rhythm =>
	isObject(w) && ((w: any) => {
		if (w.kind === "once") return Number.isFinite(w.at);
		if (w.kind === "every") return Number.isInteger(w.every) && w.every >= MIN_EVERY && w.every <= MAX_EVERY && (w.from === undefined ? w.to === undefined : isTime(w.from) && isTime(w.to)) && (w.days === undefined || isDays(w.days));
		return w.kind === "days" ? isDays(w.days) && Array.isArray(w.times) && w.times.length > 0 && w.times.every(isTime) : isTime(w.time);
	})(w);
const isCheck = (c: any): c is Check => isObject(c) && typeof (c as any).command === "string" && ["failed", "ok", "changed", "always"].includes((c as any).on) && Array.isArray((c as any).rules) && typeof (c as any).seal === "string";

const isSchedule = (v: any): v is Schedule =>
	isObject(v) && typeof (v as any).id === "string" && typeof (v as any).text === "string" && typeof (v as any).folder === "string" && isRhythm((v as any).when) && ((v as any).check === undefined ? !(v as any).only : isCheck((v as any).check)) && (v as any).credits > 0 && (v as any).minutes > 0 && ["read", "ask", "bypass"].includes((v as any).perm);

const store = (file: string): StoreSpec<Schedule[]> => ({ file, version: 1, empty: () => [], valid: (v) => Array.isArray(v) });

/** Versi lama hanya menulis `last`, jadi yang belum ada di riwayat ditambahkan. */
const historyOf = (s: Schedule): Run[] => {
	const all = Array.isArray(s.history) ? s.history.filter((r) => isObject(r) && typeof r.ref === "string") : [];
	return (s.last && !all.some((r) => r.ref === s.last!.ref) ? [s.last, ...all] : all.map((r) => (r.ref === s.last?.ref && r.over === "running" ? { ...r, ...s.last } : r))).slice(0, MAX_HISTORY);
};

/**
 * Yang tidak dikenal griphub sebelum 0.14 disimpan di berkas sendiri. Versi lama membuang yang tidak ia kenal lalu menulis
 * ulang berkasnya, dan otomasi bersyarat yang ia kenal waktunya akan ia jalankan tanpa syaratnya.
 */
const isNew = (s: Schedule): boolean => s.check !== undefined || s.agent !== undefined || s.when.kind === "every" || s.when.kind === "days";
const newFile = (file: string): string => join(dirname(file), "otomasi.json");

function readBoth(file: string): Schedule[] {
	const later = readStore(store(newFile(file))).filter(isSchedule);
	return [...later, ...readStore(store(file)).filter((s) => isSchedule(s) && !later.some((x) => x.id === s.id))];
}

const loadAll = (file: string): Schedule[] =>
	readBoth(file).map((s) => ({ ...s, allow: Array.isArray(s.allow) ? s.allow : [], answer: s.answer ?? null, fails: s.fails ?? 0, next: s.next ?? null, chat: s.chat ?? null, late: s.late ?? (s.when.kind === "once" ? "run" : "skip"), branch: s.branch === true, perDay: s.perDay ?? null, need: s.need ?? usualNeed(s.when), history: historyOf(s), on: s.on !== false && (s.next ?? null) !== null }));

/** Untuk daftar di terminal selagi layanannya mati: hanya dibaca. */
export const savedSchedules = (lang: Lang) => loadAll(serverPaths().schedules).map(({ last, history: _h, alert: _a, check, agent, ...s }) => ({ ...s, ...(agent && { agent: agent.id }), ...(check && { check: { command: check.command, on: check.on } }), ...(last && { last: { ...last, text: last.text?.[lang] } }) }));

/** Yang sedang ditunggu sebelum jadwal yang sudah tiba bisa dikirim. */
export type Wait = "terminal" | "folder";

export type Tell = "paused" | "failed" | "limit" | "skipped" | "daily" | "command" | "stalled";

export interface JadwalHost {
	now: () => number;
	/** Mengirim pesannya. Mengembalikan chatnya, atau apa yang ditunggu. Melempar [Galat] bila tidak bisa. */
	send: (s: Schedule, ref: string, due: number, manual: boolean, result?: Keluaran) => Promise<{ chat: string; base?: string } | { wait: Wait }>;
	/** Yang harus ditunggu sebelum perintahnya dijalankan di folder itu. Melempar [Galat] bila tidak akan bisa. */
	free: (s: Schedule) => Wait | null;
	/** Menjalankan perintahnya. Null bila layanannya sedang berhenti. */
	look: (s: Schedule) => Promise<Keluaran | Tolak | null>;
	/** Menghentikan perintah otomasi ini yang sedang jalan atau mengantre. */
	halt?: (id: string) => void;
	/** Pesan dengan `ref` ini sudah pernah tersimpan di chat itu. */
	sent: (ref: string) => string | null;
	/** Jadwal berhenti sendiri, atau satu kali jalannya tidak berhasil. */
	tell: (s: Schedule, what: Tell) => void;
	/** Endpoint sendiri tidak memakai kredit, jadi batas hariannya tidak berlaku. */
	custom: () => boolean;
	fail: (e: unknown) => void;
}

const isLive = (r: Run): boolean => r.over === "running" || r.over === "checking";
const both = (say: (l: Lang) => string): Record<Lang, string> => ({ id: say("id"), en: say("en") });

export class Jadwal {
	private readonly file: string;
	private readonly h: JadwalHost;
	private all: Schedule[] = [];
	private readonly waits = new Map<string, Wait>();
	/** Jadwal yang sudah dinilai terlambat atau tidak, menurut waktu jatuhnya. */
	private readonly seen = new Map<string, number>();
	private readonly sending = new Set<string>();
	/** Syaratnya sudah terpenuhi, tetapi pesannya masih menunggu folder atau chatnya kosong. */
	private readonly met = new Map<string, { ref: string; due: number; manual: boolean; result: Keluaran }>();
	private readonly wrote = new Map<string, string>();
	private apart = new Set<string>();

	constructor(file: string, h: JadwalHost) {
		this.file = file;
		this.h = h;
		this.all = loadAll(file);
		this.apart = new Set(this.all.filter(isNew).map((s) => s.id));
	}

	/** Berkas yang menerima jadwal pindahan ditulis lebih dulu: listrik padam di antaranya tidak boleh menghilangkannya. */
	private save(): void {
		const later = this.all.filter(isNew);
		const parts: [string, Schedule[]][] = [[newFile(this.file), later], [this.file, this.all.filter((s) => !isNew(s))]];
		if (parts[1]![1].some((s) => this.apart.has(s.id))) parts.reverse();
		for (const [file, all] of parts) {
			const text = `${JSON.stringify({ version: 1, data: all }, null, 2)}\n`;
			if (this.wrote.get(file) === text || (file !== this.file && !all.length && !existsSync(file))) continue;
			atomicWrite(file, text);
			this.wrote.set(file, text);
		}
		this.apart = new Set(later.map((s) => s.id));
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

	/** Seperti yang akan tersimpan oleh [put], tanpa menyimpannya. */
	draft(draft: ReturnType<typeof readDraft>, lang: Lang, id?: string): Schedule {
		const now = this.h.now();
		const old = id === undefined ? undefined : this.get(id);
		if (!old && this.all.filter((s) => s.on).length >= MAX_SCHEDULES) throw new Galat("choice", (l) => TEKS[l].say.many_schedules(MAX_SCHEDULES));
		const { why: _w, model: _m, thinking: _t, check: _c, only: _o, agent: _a, ...rest } = old ?? ({ id: `j_${randomBytes(6).toString("hex")}`, made: now, fails: 0, history: [] as Run[] } as unknown as Schedule);
		const next = nextOf(draft.when, now);
		if (next === null && draft.when !== old?.when) throw new Galat("choice", "past");
		return { ...rest, ...draft, lang, fails: 0, next, on: next !== null && (old ? old.on || old.next === null || old.why !== undefined : true) };
	}

	/** Dipasang atau diubah. Tidak pernah tersimpan setengah: kalau disknya gagal, daftarnya kembali seperti semula. */
	put(draft: ReturnType<typeof readDraft>, lang: Lang, id?: string): Schedule {
		const old = id === undefined ? undefined : this.get(id);
		const s = this.draft(draft, lang, id);
		this.change(() => (this.all = old ? this.all.map((x) => (x.id === s.id ? s : x)) : [...this.all, s]));
		this.drop(s.id);
		if (old?.check && old.check.command !== s.check?.command) this.halt(s.id);
		return this.get(s.id);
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

	/** Yang masih menunggu dikirim tidak berlaku lagi setelah jadwalnya diubah atau dijeda. */
	private drop(id: string): void {
		this.forget(id);
		const x = this.met.get(id);
		if (!x) return;
		this.met.delete(id);
		const s = this.all.find((y) => y.id === id);
		if (s) this.edit(s, x.ref, { over: "stopped" });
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

	/** Perintahnya bisa jalan sampai satu jam, jadi yang tidak lagi diinginkan tidak dibiarkan menahan giliran. */
	private halt(id: string): void {
		this.h.halt?.(id);
		for (const r of this.get(id).history) if (r.over === "checking") this.edit(this.get(id), r.ref, { over: "stopped" });
	}

	pause(id: string): Schedule {
		this.get(id);
		this.halt(id);
		this.drop(id);
		return this.set(id, { on: false })!;
	}

	/** Yang terlewat selama dijeda tidak dikejar. */
	resume(id: string): Schedule {
		const s = this.get(id);
		if (s.why === "changed") throw new Galat("choice", "need_approval");
		return this.start(s);
	}

	/** Perintahnya disetujui lagi dengan isinya yang sekarang. */
	approve(id: string, given: Setuju): Schedule {
		const s = this.get(id);
		if (!s.check) throw new Galat("choice", "no_command");
		const x = this.set(id, { check: { ...s.check, rules: given.rules, seal: given.seal } })!;
		return s.why === "changed" ? this.start(x) : x;
	}

	private start(s: Schedule): Schedule {
		const next = nextOf(s.when, this.h.now());
		if (next === null) throw new Galat("choice", "past");
		this.forget(s.id);
		return this.set(s.id, { on: true, next, fails: 0, why: undefined as never })!;
	}

	remove(id: string): void {
		this.halt(id);
		this.forget(id);
		this.met.delete(id);
		this.change(() => (this.all = this.all.filter((x) => x.id !== id)));
	}

	/** Chat yang dituju sudah dihapus. */
	orphan(chat: string): void {
		for (const s of this.all) {
			if (s.chat !== chat || !s.on) continue;
			this.drop(s.id);
			this.h.tell(this.set(s.id, { on: false, why: "chat" })!, "paused");
		}
	}

	/** Sesudah layanan menyala lagi: yang sedang jalan saat itu sudah terputus, dan chatnya sendiri yang menandainya. */
	recover(alive: (ref: string) => boolean): void {
		for (const s of this.all) for (const r of s.history) if (isLive(r) && (r.over === "checking" || !alive(r.ref))) this.edit(this.get(s.id), r.ref, { over: "cut" });
	}

	/** Dipanggil setiap detik. */
	tick(): void {
		const now = this.h.now();
		if (this.all.some((s) => !s.on && s.when.kind === "once" && s.next === null && (s.last?.at ?? s.made) < now - KEEP_DONE)) this.change(() => (this.all = this.all.filter((s) => s.on || s.when.kind !== "once" || s.next !== null || (s.last?.at ?? s.made) >= now - KEEP_DONE)));
		for (const s of this.all) if (s.on && s.next !== null && s.next <= now && !this.sending.has(s.id)) void this.due(s, s.next, now).catch((e) => this.h.fail(e));
		for (const id of [...this.met.keys()]) if (!this.sending.has(id)) void this.wake(id).catch((e) => this.h.fail(e));
	}

	private async due(s: Schedule, due: number, now: number): Promise<void> {
		const ref = `${s.id}_${due.toString(36)}`;
		// Pesannya sudah tersimpan tepat sebelum layanan mati; yang belum sempat hanya catatan di sini.
		const had = this.h.sent(ref);
		if (had !== null) return void this.sent(s, due, now, ref, had);
		const often = s.when.kind === "every";
		// Yang sebelumnya belum selesai: selangnya dilewati, bukan ditumpuk.
		if (often && s.history.some(isLive)) return void this.set(s.id, this.after(s, now));
		// Beberapa jam sehari bisa lebih rapat daripada lama perintahnya.
		if (s.history.some((r) => r.over === "checking") && !this.met.has(s.id)) {
			this.forget(s.id);
			// Yang sedang jalan tetap yang ditampilkan sebagai yang terakhir.
			return void this.set(s.id, { ...this.after(s, now), history: [{ at: due, ref, over: "skipped" as const, text: both((l) => TEKS[l].say.still_checking) }, ...s.history].slice(0, MAX_HISTORY) });
		}
		if (this.seen.get(s.id) !== due) {
			this.seen.set(s.id, due);
			if (now - due > LATE_MS && s.late === "skip") {
				this.forget(s.id);
				const x = this.begin(s.id, { at: due, ref, over: "skipped" }, this.after(s, now));
				// Waktu berikutnya sebentar lagi, jadi tidak perlu dikabarkan.
				if (x && !often) this.h.tell(x, "skipped");
				return;
			}
		}
		const max = s.only ? null : this.room(s, now);
		if (max !== null && max < LEAST) {
			this.forget(s.id);
			// Selang yang sudah dicatat istirahat hari ini tidak memenuhi riwayatnya.
			if (often && s.day?.full && s.day.day === wibDay(now)) return void this.set(s.id, this.after(s, now));
			const told = this.today(s, now).full === true;
			const x = this.begin(s.id, { at: due, ref, over: "skipped", text: { id: TEKS.id.say.day_full, en: TEKS.en.say.day_full } }, { ...this.after(s, now), day: { ...this.today(s, now), full: true } });
			if (x && !told) this.h.tell(x, "daily");
			return;
		}
		this.sending.add(s.id);
		try {
			if (s.check) {
				const wait = this.h.free(s);
				if (wait) return void this.waits.set(s.id, wait);
				this.forget(s.id);
				// Dicatat dan digeser dulu: server yang mati di tengahnya tidak mengulang perintah yang sama.
				if (this.begin(s.id, { at: due, ref, over: "checking" }, this.after(s, now))) void this.look(s.id, ref, due, false).catch((e) => this.h.fail(e));
				return;
			}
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

	/** Menjalankan perintahnya, lalu menilai hasilnya. */
	private async look(id: string, ref: string, due: number, manual: boolean): Promise<void> {
		const { check, only } = this.get(id);
		let r: Keluaran | Tolak | null;
		try {
			r = await this.h.look(this.get(id));
		} catch (e) {
			this.h.fail(e);
			return this.result(ref, "failed", both((l) => TEKS[l].say.internal("pemeriksa")));
		}
		const s = this.all.find((x) => x.id === id);
		// Layanan yang sedang berhenti membiarkannya; saat menyala lagi, catatannya menjadi terputus.
		if (!s || r === null) return;
		// Selagi jalan, perintahnya diganti atau otomasinya dijeda: hasilnya tidak lagi berarti.
		if (s.check?.command !== check!.command || s.only !== only || (!manual && !s.on && s.next !== null)) return void this.edit(s, ref, { over: "stopped" });
		if (typeof r === "string") {
			const text = r === "forbidden" ? both((l) => TEKS[l].say.check_forbidden) : both((l) => TEKS[l].say.check_changed);
			return this.h.tell(this.edit(s, ref, { over: "failed", text }, { on: false, why: "changed" }), "paused");
		}
		const said = { ms: r.ms, ...(r.code !== null && { code: r.code }), ...(r.tail && { out: r.tail }) };
		if (r.ended !== "exit" || r.code === null) return this.result(ref, "failed", both((l) => TEKS[l].say.check_slow(CHECK_MS / 60_000)), said);
		if (r.code === 126 || r.code === 127) return this.result(ref, "failed", both((l) => TEKS[l].say.check_missing), said);
		const seen = s.check.on === "changed" ? { check: { ...s.check, seen: r.hash } } : {};
		const changed = s.check.seen !== undefined && s.check.seen !== r.hash;
		if (s.only) return this.finished(s, ref, r, changed, said, seen);
		if (s.check.on === "failed" ? r.code !== 0 : s.check.on === "ok" ? r.code === 0 : changed) {
			// Yang baru dianggap sudah dilihat setelah pesannya sampai ke agent.
			this.edit(s, ref, said);
			this.met.set(id, { ref, due, manual, result: r });
			return this.wake(id);
		}
		const day = this.today(s, this.h.now());
		this.fold(this.edit(s, ref, { over: "quiet", ...said }, { ...seen, fails: 0, day: { ...day, checks: (day.checks ?? 0) + 1 } }));
	}

	/** Perintah saja: hasilnya langsung menjadi hasil otomasinya. */
	private finished(s: Schedule, ref: string, r: Keluaran, changed: boolean, said: Partial<Run>, more: Partial<Schedule>): void {
		const over = r.code === 0 ? "ok" : "failed";
		const before = s.history.find((x) => x.ref !== ref && (x.over === "ok" || x.over === "failed"));
		// Selang yang terus gagal cukup dikabarkan saat mulai gagal.
		const loud = s.check!.on === "always" || (s.check!.on === "changed" ? changed : over === "failed" && !(s.when.kind === "every" && before?.over === "failed"));
		const last = r.tail.trim().split("\n").at(-1)!.slice(0, 200);
		const text = both((l) => TEKS[l].say.command_over(over === "ok", r.code!, last));
		const day = this.today(s, this.h.now());
		const x = this.edit(s, ref, { over, ...said, ...(loud && { loud: true }) }, { ...more, fails: 0, day: { ...day, runs: day.runs + 1 }, ...(loud && { alert: { at: this.h.now(), over, text } }) });
		if (loud) this.h.tell(x, "command");
		else this.fold(x);
	}

	/** Mengirim pesannya setelah syaratnya terpenuhi. Yang harus ditunggu dicoba lagi tanpa menjalankan perintahnya lagi. */
	private async wake(id: string): Promise<void> {
		const x = this.met.get(id)!;
		const s = this.all.find((y) => y.id === id);
		if (!s) return void this.met.delete(id);
		const now = this.h.now();
		const max = this.room(s, now);
		if (max !== null && max < LEAST) {
			this.met.delete(id);
			const told = this.today(s, now).full === true;
			const y = this.edit(s, x.ref, { over: "skipped", text: both((l) => TEKS[l].say.day_full) }, { day: { ...this.today(s, now), full: true } });
			return void (told || this.h.tell(y, "daily"));
		}
		this.sending.add(id);
		try {
			const r = await this.h.send(max === null ? s : { ...s, credits: Math.min(s.credits, max) }, x.ref, x.due, x.manual, x.result);
			if ("wait" in r) return void this.waits.set(id, r.wait);
			this.met.delete(id);
			this.forget(id);
			const cur = this.all.find((y) => y.id === id);
			if (!cur) return;
			const day = this.today(cur, this.h.now());
			this.edit(cur, x.ref, { over: "running", chat: r.chat, ...(max !== null && { max: Math.min(s.credits, max) }) }, {
				...(r.base !== undefined && { base: r.base }), day: { ...day, runs: day.runs + 1 }, ...(cur.check?.on === "changed" && { check: { ...cur.check, seen: x.result.hash } }),
			});
		} catch (e) {
			this.met.delete(id);
			this.forget(id);
			if (!(e instanceof Galat)) this.h.fail(e);
			this.result(x.ref, "failed", both(e instanceof Galat ? e.say : (l) => TEKS[l].say.internal("jadwal")));
		} finally {
			this.sending.delete(id);
		}
	}

	/** Hasil sepi yang berurutan menjadi satu baris, supaya riwayatnya tidak habis oleh pemeriksaan yang tidak menemukan apa-apa. */
	private fold(s: Schedule): void {
		const [a, b, ...rest] = s.history;
		if (!a || !b || a.over !== b.over || a.manual || b.manual || b.loud || b.chat || b.text) return;
		const one: Run = { ...a, n: (b.n ?? 1) + 1, since: b.since ?? b.at };
		this.set(s.id, { history: [one, ...rest], ...(s.last?.ref === a.ref && { last: one }) });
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
	used(s: Schedule): { credits: number; runs: number; checks?: number } {
		const { credits, runs, checks } = this.today(s, this.h.now());
		return { credits, runs, ...(checks && { checks }) };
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

	/** Perintah milik jadwal lain sedang jalan di folder ini. Yang tinggal menunggu mengirim pesannya tidak dihitung: perintahnya sudah selesai. */
	looking(folder: string, except: string): boolean {
		return this.all.some((s) => s.id !== except && s.folder === folder && !this.met.has(s.id) && s.history.some((r) => r.over === "checking"));
	}

	/** Menjalankan sekali sekarang, juga selagi dijeda. Waktu berikutnya tidak bergeser. */
	async run(id: string): Promise<Schedule> {
		const s = this.get(id);
		if (this.sending.has(id) || s.history.some(isLive)) throw new Galat("running", "schedule_running");
		const now = this.h.now();
		const max = s.only ? null : this.room(s, now);
		if (max !== null && max < LEAST) throw new Galat("choice", "day_full");
		const ref = `${s.id}_m${now.toString(36)}`;
		if (s.check) {
			if (s.why === "changed") throw new Galat("choice", "need_approval");
			const wait = this.h.free(s);
			if (wait) throw new Galat("running", wait === "terminal" ? "in_terminal" : "schedule_busy");
			this.begin(id, { at: now, ref, over: "checking", manual: true }, {});
			void this.look(id, ref, now, true).catch((e) => this.h.fail(e));
			return this.get(id);
		}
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
	result(ref: string, over: Exclude<Over, "running" | "skipped" | "checking" | "quiet">, text?: Record<Lang, string>, more: Pick<Run, "ms" | "refused" | "stalled" | "code" | "out"> = {}): void {
		const found = this.find(ref);
		if (!found || !isLive(found.run)) return;
		const { s, run } = found;
		// Berhenti karena jatah hari itu tinggal sedikit bukan kegagalan jadwalnya.
		const short = over === "limit" && run.max !== undefined && run.max < s.credits - 1e-9;
		const bad = over === "failed" || over === "limit";
		const fails = over === "ok" ? 0 : s.fails + (bad && !short ? 1 : 0);
		const stop = bad && !short && fails >= MAX_FAILS && s.on;
		// Sisanya tetap dikerjakan, jadi ini bukan kegagalan yang ikut menjeda jadwalnya.
		const names = more.stalled?.join(", ");
		const said = text ?? (names ? both((l) => TEKS[l].say.stalled(names)) : undefined);
		const x = this.edit(s, ref, { over, ...(said && { text: said }), ...more }, { fails, ...(stop && { on: false, why: "failed" as const }) });
		if (stop) this.h.tell(x, "paused");
		else if (bad) this.h.tell(x, over);
		if (names) this.h.tell(x, "stalled");
	}
}
