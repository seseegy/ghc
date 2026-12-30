/** Otomasi untuk `griphub automation` dan `/automation`; `schedule` nama lamanya. Penyimpan dan penghitung waktunya layanan server. */

import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { type When, wibDay } from "@griphub-code/core";
import type { TermsPerm } from "./agent/terms.ts";
import { credits, duration } from "./format.ts";
import { visible } from "./policy-check.ts";
import type { Lang } from "./text.ts";

export type Need = "deny" | "wait";
export interface RunRow {
	at: number;
	over: string;
	chat?: string;
	text?: string;
	manual?: true;
	credits?: number;
	ms?: number;
	refused?: { what: string; rule?: string }[];
}

export interface Row {
	id: string;
	name: string;
	text: string;
	chat: string | null;
	title?: string;
	folder: string;
	when: When;
	credits: number;
	minutes: number;
	perm: TermsPerm;
	allow: string[];
	answer: number | null;
	late: "run" | "skip";
	branch: boolean;
	on: boolean;
	why?: "failed" | "chat";
	model?: string;
	thinking?: string;
	next: number | null;
	wait?: "terminal" | "folder";
	perDay: number | null;
	need: Need;
	today?: { credits: number; runs: number };
	/** Pertanyaan yang sedang menunggu jawaban. */
	asks?: { chat: string; at: number; line: string };
	last?: RunRow;
}
export interface Listing {
	items: Row[];
	custom: boolean;
	bypass: boolean;
	credits: number;
	minutes: number;
}
export interface Draft {
	name?: string;
	text: string;
	chat?: string;
	folder?: string;
	when: When;
	credits: number;
	minutes: number;
	perm: TermsPerm;
	allow: string[];
	/** Tanpa ini: yang rutin menolak, yang sekali menunggu. */
	need?: Need;
	/** Nol: tanpa batas sehari. */
	perDay?: number;
	answer?: number;
	late?: "run" | "skip";
	branch: boolean;
	/** Untuk chat baru. */
	model?: string;
	thinking?: string;
}

const id = {
	usage: `Otomasi: pesan ke agent yang dikirim nanti atau rutin. Dijalankan layanan server, jadi tetap jalan walau terminal dan HP mati. Semua waktu WIB.

  griphub automation list [--json]
  griphub automation add "<pesan>" <waktu> [pilihan]
  griphub automation run <nomor atau id>        jalankan sekali sekarang
  griphub automation history <nomor atau id>    20 jalan terakhir
  griphub automation pause | resume | remove <nomor atau id>

Waktu, pilih satu
  --in 2h                     sekali, 2 jam lagi (30m, 2h, 1d)
  --at "2026-12-29 07:00"     sekali; "07:00" saja berarti jam 07.00 berikutnya
  --daily 02:00               setiap hari
  --workdays 07:00            Senin sampai Jumat
  --weekly "senin 07:00"      setiap minggu

Pilihan
  --credits <n>               batas kredit sekali jalan; agent berhenti di sana (bawaan 10)
  --per-day <n>               batas kredit semua jalannya dalam sehari, untuk yang rutin
  --minutes <n>               pengganti batas kredit di endpoint khusus (bawaan 30)
  --read                      hanya membaca dan menjalankan tes; yang lain butuh izin
  --deny                      yang butuh izin dilewati dan dilaporkan, sisanya tetap jalan (bawaan yang rutin)
  --wait                      yang butuh izin menunggu jawabanmu, paling lama 12 jam (bawaan yang sekali)
  --allow "<perintah>"        izinkan perintah ini hanya untuk otomasi ini; boleh diulang
  --bypass                    tanpa bertanya sama sekali
  --suggest-after <menit>     pertanyaan agent memakai pilihan yang disarankan setelah selama ini
  --branch                    kerjakan di cabang jadwal/<nama>-<tanggal>
  --late run|skip             bila server mati saat waktunya tiba (sekali: run, rutin: skip)
  --folder <path>             folder untuk chat barunya (bawaan folder ini)
  --chat <id>                 kirim ke chat yang sudah ada
  --model <id>                model untuk chat barunya (bawaan: seperti chat baru lainnya)
  --name <nama>

Di dalam chat: /automation. griphub schedule tetap bisa dipakai.`,
	off: "Layanan server belum jalan, dan otomasi dijalankan olehnya. Nyalakan dulu dengan: griphub server",
	offList: "Layanan server tidak jalan, jadi otomasi di bawah ini belum akan jalan. Nyalakan dengan: griphub server",
	empty: 'Belum ada otomasi. Contoh: griphub automation add "jalankan tes dan perbaiki yang gagal" --daily 02:00 --credits 10',
	added: (name: string, at: string) => `Dijadwalkan: ${name}, ${at}.`,
	paused: (name: string) => `Dijeda: ${name}.`,
	resumed: (name: string, at: string) => `Dilanjutkan: ${name}, berikutnya ${at}.`,
	removed: (name: string) => `Dihapus: ${name}.`,
	bypass: "Mode Bypass: agent mengubah berkas dan menjalankan perintah apa pun tanpa bertanya, dan tidak ada yang menungguinya. Yang membatasinya hanya batas kredit otomasi ini.",
	noOne: (v: string) => `Otomasi "${v}" tidak ada. Lihat: griphub automation list`,
	noText: 'Tulis pesannya, misalnya: griphub automation add "jalankan tes" --daily 02:00',
	noWhen: "Pilih satu waktu: --in, --at, --daily, --workdays, atau --weekly.",
	badWhen: (v: string) => `Waktu "${v}" tidak terbaca. Lihat: griphub automation --help`,
	badNumber: (o: string) => `${o} harus berupa angka lebih dari nol.`,
	badOption: (v: string) => `Pilihan "${v}" tidak dikenal. Lihat: griphub automation --help`,
	badFolder: (v: string) => `Folder "${v}" tidak ada.`,
	twoTargets: "Pilih salah satu: --chat atau --folder.",
	days: ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"],
	short: ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"],
	today: (time: string) => `hari ini ${time}`,
	tomorrow: (time: string) => `besok ${time}`,
	when: { daily: (t: string) => `setiap hari ${t}`, workdays: (t: string) => `hari kerja ${t}`, weekly: (d: string, t: string) => `setiap ${d} ${t}`, once: (t: string) => `sekali, ${t}` },
	next: (t: string) => `berikutnya ${t}`,
	off1: { paused: "dijeda", done: "selesai", failed: "dijeda setelah 3 kali gagal", chat: "dijeda, chatnya sudah dihapus" },
	wait: { terminal: "menunggu chatnya ditutup di terminal", folder: "menunggu chat lain di folder ini selesai" },
	ran: (name: string) => `Dijalankan sekarang: ${name}. Jadwalnya tidak bergeser.`,
	noRuns: (name: string) => `${name} belum pernah jalan.`,
	asks: (t: string) => `menunggu jawabanmu sejak ${t}`,
	refused: (n: number) => `${n} langkah ditolak`,
	manual: "dijalankan sendiri",
	perDay: (n: string) => `${n} sehari`,
	used: (used: string, limit: string) => `${used}/${limit} kredit hari ini`,
	newChat: (f: string) => `chat baru di ${f}`,
	inChat: (t: string) => `ke chat ${t}`,
	credits: (n: string) => `${n} kredit`,
	minutes: (n: number) => `${n} menit`,
	perm: { ask: "tanya", read: "hanya baca dan tes", bypass: "Bypass" } satisfies Record<TermsPerm, string>,
	branch: "cabang sendiri",
	last: "terakhir",
	over: { running: "sedang jalan", ok: "berhasil", failed: "gagal", limit: "batasnya tercapai", stopped: "dihentikan", cut: "terputus", skipped: "dilewati" } as Record<string, string>,
	ui: {
		title: "Otomasi",
		make: "Otomasi baru",
		text: "Pesan untuk dijadwalkan",
		textHint: "jalankan semua tes dan perbaiki yang gagal",
		whenTitle: "Kapan dikirim?",
		hour: "1 jam lagi",
		tonight: "Nanti malam 22.00",
		morning: "Besok pagi 07.00",
		reset: "Setelah batas harian pulih, 00.05",
		pick: "Pilih tanggal dan jam",
		daily: "Setiap hari",
		workdays: "Setiap hari kerja",
		weekly: "Setiap minggu",
		askAt: "Tanggal dan jam (WIB)",
		askTime: "Jam (WIB)",
		day: "Hari apa?",
		save: "Jadwalkan",
		row: { when: "Waktu", target: "Tujuan", limit: "Batas", perm: "Izin", branch: "Cabang sendiri", answer: "Pertanyaan agent", need: "Bila butuh izin", perDay: "Batas sehari" },
		here: "Chat ini",
		hereNote: "dikirim setelah chat ini kamu tutup di terminal",
		fresh: "Chat baru di folder ini",
		permNote: { ask: "seperti biasa", read: "mengubah berkas pun butuh izin", bypass: "tidak pernah bertanya" } satisfies Record<TermsPerm, string>,
		bypassTitle: "Nyalakan Bypass untuk otomasi ini?",
		bypassYes: "Nyalakan",
		bypassNo: "Batal",
		answerWait: "tunggu jawabanku",
		answerAfter: (n: number) => `pakai yang disarankan setelah ${n} menit`,
		yes: "ya",
		no: "tidak",
		limitCredits: "Batas kredit sekali jalan",
		needs: { deny: "lewati langkah itu, lanjutkan, lalu laporkan", wait: "tunggu jawabanku, paling lama 12 jam" } satisfies Record<Need, string>,
		noDay: "tidak ada",
		limitDay: "Batas kredit sehari",
		dayBody: "Semua jalannya dalam sehari. Begitu tercapai, otomasi ini istirahat sampai besok. Tulis 0 untuk tanpa batas sehari.",
		dayBad: "Tulis angka, atau 0.",
		run: "Jalankan sekarang",
		history: "Riwayat",
		limitMinutes: "Batas lama kerja, dalam menit",
		limitBody: "Tidak ada yang menunggui otomasi ini, jadi agent berhenti begitu batasnya tercapai.",
		limitBad: "Tulis angka lebih dari nol.",
		pause: "Jeda",
		resume: "Lanjutkan",
		remove: "Hapus",
		empty: "Belum ada otomasi.",
	},
};
type Kata = typeof id;
const en: Kata = {
	usage: `Automations: messages for the agent, sent later or on a routine. The server service sends them, so they run while your terminal and phone are off. All times are Jakarta time.

  griphub automation list [--json]
  griphub automation add "<message>" <time> [options]
  griphub automation run <number or id>         run once now
  griphub automation history <number or id>     the last 20 runs
  griphub automation pause | resume | remove <number or id>

Time, choose one
  --in 2h                     once, 2 hours from now (30m, 2h, 1d)
  --at "2026-12-29 07:00"     once; just "07:00" means the next 07:00
  --daily 02:00               every day
  --workdays 07:00            Monday to Friday
  --weekly "monday 07:00"     every week

Options
  --credits <n>               credit limit per run; the agent stops there (default 10)
  --per-day <n>               credit limit for all its runs in a day, for repeating ones
  --minutes <n>               used instead of credits on a custom endpoint (default 30)
  --read                      only read and run tests; anything else needs permission
  --deny                      skip and report what needs permission, and do the rest (default when repeating)
  --wait                      wait for your answer, at most 12 hours (default when run once)
  --allow "<command>"         allow this command for this automation only; can be repeated
  --bypass                    never ask at all
  --suggest-after <minutes>   the agent's questions use the recommended option after this long
  --branch                    work on a branch named jadwal/<name>-<date>
  --late run|skip             when the server was off at that time (once: run, repeating: skip)
  --folder <path>             folder for the new chat (default: this folder)
  --chat <id>                 send to an existing chat
  --model <id>                model for the new chat (default: same as any new chat)
  --name <name>

Inside a chat: /automation. griphub schedule still works.`,
	off: "The server service is not running, and it is what runs automations. Start it with: griphub server",
	offList: "The server service is not running, so the automations below will not run yet. Start it with: griphub server",
	empty: 'No automations yet. Example: griphub automation add "run the tests and fix what fails" --daily 02:00 --credits 10',
	added: (name, at) => `Scheduled: ${name}, ${at}.`,
	paused: (name) => `Paused: ${name}.`,
	resumed: (name, at) => `Resumed: ${name}, next ${at}.`,
	removed: (name) => `Removed: ${name}.`,
	bypass: "Bypass mode: the agent changes files and runs any command without asking, and nobody is watching it. Only this automation's credit limit holds it back.",
	noOne: (v) => `There is no automation "${v}". See: griphub automation list`,
	noText: 'Write the message, for example: griphub automation add "run the tests" --daily 02:00',
	noWhen: "Choose one time: --in, --at, --daily, --workdays, or --weekly.",
	badWhen: (v) => `The time "${v}" could not be read. See: griphub automation --help`,
	badNumber: (o) => `${o} must be a number above zero.`,
	badOption: (v) => `Unknown option "${v}". See: griphub automation --help`,
	badFolder: (v) => `Folder "${v}" does not exist.`,
	twoTargets: "Choose either --chat or --folder.",
	days: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
	short: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
	today: (time) => `today ${time}`,
	tomorrow: (time) => `tomorrow ${time}`,
	when: { daily: (t) => `every day ${t}`, workdays: (t) => `workdays ${t}`, weekly: (d, t) => `every ${d} ${t}`, once: (t) => `once, ${t}` },
	next: (t) => `next ${t}`,
	off1: { paused: "paused", done: "done", failed: "paused after 3 failures", chat: "paused, its chat was deleted" },
	wait: { terminal: "waiting for the chat to close in the terminal", folder: "waiting for another chat in this folder" },
	ran: (name) => `Running now: ${name}. Its schedule does not move.`,
	noRuns: (name) => `${name} has never run.`,
	asks: (t) => `waiting for you since ${t}`,
	refused: (n) => (n === 1 ? "1 step refused" : `${n} steps refused`),
	manual: "run by hand",
	perDay: (n) => `${n} a day`,
	used: (used, limit) => `${used}/${limit} credits today`,
	newChat: (f) => `new chat in ${f}`,
	inChat: (t) => `to chat ${t}`,
	credits: (n) => `${n} credits`,
	minutes: (n) => `${n} minutes`,
	perm: { ask: "ask", read: "read and test only", bypass: "Bypass" },
	branch: "own branch",
	last: "last",
	over: { running: "running", ok: "succeeded", failed: "failed", limit: "reached its limit", stopped: "stopped", cut: "interrupted", skipped: "skipped" },
	ui: {
		title: "Automations",
		make: "New automation",
		text: "Message to schedule",
		textHint: "run all tests and fix what fails",
		whenTitle: "When should it be sent?",
		hour: "In 1 hour",
		tonight: "Tonight 22:00",
		morning: "Tomorrow 07:00",
		reset: "After the daily limit resets, 00:05",
		pick: "Pick a date and time",
		daily: "Every day",
		workdays: "Every workday",
		weekly: "Every week",
		askAt: "Date and time (Jakarta time)",
		askTime: "Time (Jakarta time)",
		day: "Which day?",
		save: "Schedule it",
		row: { when: "Time", target: "Sent to", limit: "Limit", perm: "Permissions", branch: "Own branch", answer: "Agent questions", need: "Needs permission", perDay: "Daily limit" },
		here: "This chat",
		hereNote: "sent after you close this chat in the terminal",
		fresh: "New chat in this folder",
		permNote: { ask: "as usual", read: "even changing files needs permission", bypass: "never asks" },
		bypassTitle: "Turn on Bypass for this automation?",
		bypassYes: "Turn on",
		bypassNo: "Cancel",
		answerWait: "wait for me",
		answerAfter: (n) => `use the recommended option after ${n} minutes`,
		yes: "yes",
		no: "no",
		limitCredits: "Credit limit per run",
		needs: { deny: "skip that step, go on, then report it", wait: "wait for me, at most 12 hours" },
		noDay: "none",
		limitDay: "Credit limit per day",
		dayBody: "All its runs in one day. Once reached, this automation rests until tomorrow. Write 0 for no daily limit.",
		dayBad: "Write a number, or 0.",
		run: "Run now",
		history: "History",
		limitMinutes: "Working time limit, in minutes",
		limitBody: "Nobody watches this automation, so the agent stops as soon as it reaches the limit.",
		limitBad: "Write a number above zero.",
		pause: "Pause",
		resume: "Resume",
		remove: "Remove",
		empty: "No automations yet.",
	},
};
export const SCHEDULE: Record<Lang, Kata> = { id, en };

// --- waktu ------------------------------------------------------------------------------------------------------------

const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const TIME = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/;

export function readTime(v: string): string | null {
	const m = TIME.exec(v.trim());
	return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : null;
}

const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+07:00`);

/** `2026-12-29 07:00`, atau `07:00` untuk yang berikutnya. Waktu yang tidak ada di kalender ditolak. */
export function readAt(v: string, now: number): number | null {
	const m = /^(?:(\d{4}-\d{2}-\d{2})[ T]+)?(\S+)$/.exec(v.trim());
	const time = m && readTime(m[2]!);
	if (!time) return null;
	if (!m[1]) {
		const today = at(wibDay(now), time);
		return today > now ? today : today + DAY;
	}
	const n = at(m[1], time);
	return Number.isNaN(n) || wibDay(n) !== m[1] ? null : n;
}

export function readIn(v: string, now: number): number | null {
	const m = /^(\d{1,4})\s*(m|h|d|mnt|menit|jam|hari)$/i.exec(v.trim());
	if (!m || !Number(m[1])) return null;
	return now + Number(m[1]) * (/^(?:h|jam)$/i.test(m[2]!) ? 60 * MINUTE : /^(?:d|hari)$/i.test(m[2]!) ? DAY : MINUTE);
}

export function readWeekly(v: string): { day: number; time: string } | null {
	const m = /^(\p{L}+)\s+(\S+)$/u.exec(v.trim());
	const time = m && readTime(m[2]!);
	if (!time) return null;
	const word = m[1]!.toLowerCase().replace("jum'at", "jumat");
	const day = [id.days, en.days, id.short, en.short].map((l) => l.findIndex((d) => d.toLowerCase() === word)).find((i) => i >= 0);
	return day === undefined ? null : { day, time };
}

const clock = (time: string, lang: Lang) => (lang === "id" ? time.replace(":", ".") : time);

/** `besok 07.00`, `Sel 29 Des 02.00`. */
export function atText(when: number, lang: Lang, now = Date.now()): string {
	const t = SCHEDULE[lang];
	const time = clock(new Date(when + 7 * 60 * MINUTE).toISOString().slice(11, 16), lang);
	if (wibDay(when) === wibDay(now)) return t.today(time);
	if (wibDay(when) === wibDay(now + DAY)) return t.tomorrow(time);
	const d = new Date(`${wibDay(when)}T00:00:00Z`);
	const date = new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...(wibDay(when).slice(0, 4) !== wibDay(now).slice(0, 4) && { year: "numeric" }) }).format(d);
	return `${t.short[d.getUTCDay()]} ${date} ${time}`;
}

export function whenText(w: When, lang: Lang, now = Date.now()): string {
	const t = SCHEDULE[lang];
	if (w.kind === "once") return t.when.once(atText(w.at, lang, now));
	return w.kind === "weekly" ? t.when.weekly(t.days[w.day]!, clock(w.time, lang)) : t.when[w.kind](clock(w.time, lang));
}

export const limitText = (r: Pick<Row, "credits" | "minutes"> & { perDay?: number | null; today?: Row["today"] }, custom: boolean, lang: Lang): string => {
	const t = SCHEDULE[lang];
	if (custom) return t.minutes(r.minutes);
	const day = !r.perDay ? [] : [r.today ? t.used(credits(r.today.credits, lang), credits(r.perDay, lang)) : t.perDay(credits(r.perDay, lang))];
	return [t.credits(credits(r.credits, lang)), ...day].join(", ");
};

/** Hasil satu kali jalan: `berhasil, 1,2 kredit, 3 mnt, 1 langkah ditolak`. */
export function runText(r: RunRow, lang: Lang): string {
	const t = SCHEDULE[lang];
	return [t.over[r.over] ?? r.over, ...(r.credits ? [t.credits(credits(r.credits, lang))] : []), ...(r.ms ? [duration(r.ms, lang)] : []), ...(r.refused?.length ? [t.refused(r.refused.length)] : []), ...(r.manual ? [t.manual] : [])].join(", ");
}

export const historyLines = (all: RunRow[], lang: Lang, now = Date.now()): string[] =>
	all.flatMap((r) => [
		`${atText(r.at, lang, now)}  ${runText(r, lang)}`,
		...(r.refused ?? []).map((x) => `  - ${visible(x.what)}`),
		...(r.text ? [`  ${visible(r.text).replace(/\s+/g, " ").slice(0, 300)}`] : []),
	]);

/** Keadaan jadwalnya dalam beberapa kata. */
export function stateText(r: Row, lang: Lang, now = Date.now()): string {
	const t = SCHEDULE[lang];
	if (r.asks) return t.asks(atText(r.asks.at, lang, now));
	if (r.wait) return t.wait[r.wait];
	if (r.on && r.next !== null) return r.when.kind === "once" ? "" : t.next(atText(r.next, lang, now));
	return r.why ? t.off1[r.why] : r.next === null ? t.off1.done : t.off1.paused;
}

export function scheduleLines(l: Listing, lang: Lang, now = Date.now()): string[] {
	const t = SCHEDULE[lang];
	const wide = String(l.items.length).length;
	return l.items.flatMap((r, i) => [
		`${String(i + 1).padStart(wide)}  ${visible(r.name)}  ${[whenText(r.when, lang, now), stateText(r, lang, now)].filter(Boolean).join(", ")}`,
		`${" ".repeat(wide)}  ${[r.chat ? t.inChat(visible(r.title ?? r.chat)) : `${t.newChat(visible(basename(r.folder) || r.folder))}${r.model && r.model !== "auto" ? ` (${visible(r.model)})` : ""}`, limitText(r, l.custom, lang), t.perm[r.perm], ...(r.branch ? [t.branch] : []), ...(r.last ? [`${t.last} ${t.over[r.last.over] ?? r.last.over}${r.last.refused?.length ? ` (${t.refused(r.last.refused.length)})` : ""} ${atText(r.last.at, lang, now)}`] : [])].join(", ")}`,
		...(r.last?.text && (r.last.over === "failed" || r.last.over === "limit") ? [`${" ".repeat(wide)}  ${visible(r.last.text).replace(/\s+/g, " ").slice(0, 300)}`] : []),
	]);
}

// --- ke layanan -------------------------------------------------------------------------------------------------------

/** Null: layanannya tidak jalan. */
export async function schedules(what: Record<string, unknown>, lang: Lang): Promise<{ ok: boolean; data?: any; text?: string } | null> {
	const { admin } = await import("@griphub-code/server");
	return admin({ do: "schedules", lang, ...what }, 15_000);
}

const VALUES = ["--in", "--at", "--daily", "--workdays", "--weekly", "--credits", "--per-day", "--minutes", "--allow", "--suggest-after", "--late", "--folder", "--chat", "--model", "--name", "--lang"];
const FLAGS = ["--deny", "--wait", "--read", "--bypass", "--branch", "--json", "--help", "-h"];
const VERBS = ["list", "add", "run", "history", "pause", "resume", "remove"];

export const isScheduleCommand = (argv: string[]): boolean => (argv[0] === "automation" || argv[0] === "schedule") && (argv.length === 1 || VERBS.includes(argv[1]!) || argv[1] === "--help" || argv[1] === "-h" || argv[1] === "--json");

type Asked = { values: Map<string, string[]>; flags: Set<string>; words: string[]; bad: string | null };
export function readArgs(args: string[]): Asked {
	const out: Asked = { values: new Map(), flags: new Set(), words: [], bad: null };
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		const eq = a.startsWith("--") ? a.indexOf("=") : -1;
		const name = eq > 0 ? a.slice(0, eq) : a;
		if (VALUES.includes(name)) out.values.set(name, [...(out.values.get(name) ?? []), eq > 0 ? a.slice(eq + 1) : (args[++i] ?? "")]);
		else if (FLAGS.includes(a)) out.flags.add(a);
		else if (a.startsWith("-") && a.length > 1 && !a.includes(" ")) out.bad ??= name;
		else out.words.push(a);
	}
	return out;
}

/** Jadwal dari baris perintah, atau kalimat yang menjelaskan kenapa tidak bisa. */
export function readDraftArgs(a: Asked, lang: Lang, cwd: string, now: number, base: { credits: number; minutes: number }): Draft | string {
	const t = SCHEDULE[lang];
	const one = (k: string) => a.values.get(k)?.at(-1);
	const text = a.words.join(" ").trim();
	if (!text) return t.noText;
	const whens = ["--in", "--at", "--daily", "--workdays", "--weekly"].filter((k) => a.values.has(k));
	if (whens.length !== 1) return t.noWhen;
	const [k, v] = [whens[0]!, one(whens[0]!)!];
	const week = k === "--weekly" ? readWeekly(v) : null;
	const time = k === "--daily" || k === "--workdays" ? readTime(v) : null;
	const once = k === "--in" ? readIn(v, now) : k === "--at" ? readAt(v, now) : null;
	const when: When | null = week ? { kind: "weekly", ...week } : time ? { kind: k === "--daily" ? "daily" : "workdays", time } : once ? { kind: "once", at: once } : null;
	if (!when) return t.badWhen(v);
	const number = (o: string, usual: number): number | null => {
		const raw = one(o);
		if (raw === undefined) return usual;
		const n = Number(raw.replace(",", "."));
		return raw.trim() && n > 0 && Number.isFinite(n) ? n : null;
	};
	const [limit, minutes, answer] = [number("--credits", base.credits), number("--minutes", base.minutes), number("--suggest-after", 0)];
	if (limit === null) return t.badNumber("--credits");
	if (minutes === null) return t.badNumber("--minutes");
	if (answer === null) return t.badNumber("--suggest-after");
	const perDay = one("--per-day") === undefined ? undefined : number("--per-day", 0);
	if (perDay === null) return t.badNumber("--per-day");
	if (a.flags.has("--deny") && a.flags.has("--wait")) return t.badOption("--deny --wait");
	const late = one("--late");
	if (late !== undefined && late !== "run" && late !== "skip") return t.badOption(`--late ${late}`);
	const [chat, where] = [one("--chat"), one("--folder")];
	if (chat !== undefined && where !== undefined) return t.twoTargets;
	const folder = resolve(cwd, (where ?? ".").replace(/^~(?=$|\/)/, homedir()));
	if (chat === undefined && !existsSync(folder)) return t.badFolder(where ?? folder);
	return {
		text, when, credits: limit, minutes, perm: a.flags.has("--bypass") ? "bypass" : a.flags.has("--read") ? "read" : "ask", allow: a.values.get("--allow") ?? [], branch: a.flags.has("--branch"),
		...(chat !== undefined ? { chat } : { folder: realpathSync(folder) }), ...(answer > 0 && { answer }), ...(perDay !== undefined && { perDay }), ...(a.flags.has("--deny") && { need: "deny" as const }), ...(a.flags.has("--wait") && { need: "wait" as const }), ...(late !== undefined && { late }), ...(chat === undefined && one("--model") && { model: one("--model")! }), ...(one("--name") && { name: one("--name")! }),
	};
}

/** Daftar tetap bisa dibaca saat layanannya mati; hanya dibaca, tidak pernah ditulis dari sini. */
async function offline(lang: Lang): Promise<Listing> {
	const { savedSchedules } = await import("@griphub-code/server");
	return { items: savedSchedules(lang) as Row[], custom: false, bypass: false, credits: 10, minutes: 30 };
}

export async function scheduleCommand(argv: string[], usual: Lang): Promise<number> {
	const verb = argv[1] !== undefined && VERBS.includes(argv[1]) ? argv[1] : "list";
	const a = readArgs(argv.slice(argv[1] === verb ? 2 : 1));
	const asked = a.values.get("--lang")?.at(-1);
	const lang: Lang = asked === "id" || asked === "en" ? asked : usual;
	const t = SCHEDULE[lang];
	const misuse = (text: string, code = 2) => {
		console.error(text);
		return code;
	};
	if (a.flags.has("--help") || a.flags.has("-h")) return console.log(t.usage), 0;
	if (a.bad) return misuse(t.badOption(a.bad));
	const json = a.flags.has("--json");
	const now = await schedules({}, lang);
	if (!now && verb !== "list") return misuse(t.off, 1);
	const l: Listing = now?.ok ? now.data : await offline(lang);
	if (verb === "list") {
		if (json) for (const r of l.items) console.log(JSON.stringify(r));
		else {
			if (!now && l.items.length) console.error(t.offList);
			console.log(l.items.length ? scheduleLines(l, lang).join("\n") : t.empty);
		}
		return 0;
	}
	if (verb === "add") {
		const d = readDraftArgs(a, lang, process.cwd(), Date.now(), l);
		if (typeof d === "string") return misuse(d);
		const r = await schedules({ save: d }, lang);
		if (!r?.ok) return misuse(r?.text ?? t.off, 1);
		if (json) console.log(JSON.stringify(r.data));
		else console.log([t.added(visible(r.data.name), whenText(r.data.when, lang)), ...(d.perm === "bypass" ? [t.bypass] : [])].join("\n"));
		return 0;
	}
	const want = a.words[0] ?? "";
	const row = l.items.find((r) => r.id === want) ?? (/^\d+$/.test(want) ? l.items[Number(want) - 1] : undefined);
	if (!row) return misuse(t.noOne(want));
	if (verb === "history") {
		const r = await schedules({ history: row.id }, lang);
		if (!r?.ok) return misuse(r?.text ?? t.off, 1);
		const all: RunRow[] = r.data.items;
		if (json) for (const x of all) console.log(JSON.stringify(x));
		else console.log(all.length ? historyLines(all, lang).join("\n") : t.noRuns(visible(row.name)));
		return 0;
	}
	const r = await schedules({ sched: row.id, act: verb }, lang);
	if (!r?.ok) return misuse(r?.text ?? t.off, 1);
	if (json) console.log(JSON.stringify(r.data.item ?? { id: row.id, removed: true }));
	else console.log(verb === "run" ? t.ran(visible(row.name)) : verb === "remove" ? t.removed(visible(row.name)) : verb === "pause" ? t.paused(visible(row.name)) : t.resumed(visible(row.name), atText(r.data.item.next, lang)));
	return 0;
}
