/** Otomasi untuk `griphub automation` dan `/automation`; `schedule` nama lamanya. Penyimpan dan penghitung waktunya layanan server. */

import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { type Rhythm, wibDay } from "@griphub-code/core";
import type { TermsPerm } from "./agent/terms.ts";
import { credits, duration } from "./format.ts";
import { visible } from "./policy-check.ts";
import type { Lang } from "./text.ts";

export type Need = "deny" | "wait";
export type CheckOn = "failed" | "ok" | "changed" | "always";
export interface RunRow {
	at: number;
	over: string;
	chat?: string;
	text?: string;
	manual?: true;
	credits?: number;
	ms?: number;
	refused?: { what: string; rule?: string }[];
	code?: number;
	out?: string;
	n?: number;
	since?: number;
}

export interface Row {
	id: string;
	name: string;
	text: string;
	chat: string | null;
	title?: string;
	folder: string;
	when: Rhythm;
	check?: { command: string; on: CheckOn };
	only?: true;
	credits: number;
	minutes: number;
	perm: TermsPerm;
	allow: string[];
	answer: number | null;
	late: "run" | "skip";
	branch: boolean;
	on: boolean;
	why?: "failed" | "chat" | "changed";
	model?: string;
	thinking?: string;
	next: number | null;
	wait?: "terminal" | "folder";
	perDay: number | null;
	need: Need;
	/** Subagent yang mengerjakannya. Nama null: definisinya sudah tidak ada, jadi otomasinya akan gagal. */
	agent?: string;
	agentName?: string | null;
	today?: { credits: number; runs: number; checks?: number };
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
	when: Rhythm;
	/** Perintah yang disetujui dengan mengetiknya di sini. */
	check?: { command: string; on: CheckOn; approved: true };
	only?: true;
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
	/** Id subagent; kosong berarti agent utama. */
	agent?: string;
	/** Untuk chat baru. */
	model?: string;
	thinking?: string;
}

const id = {
	usage: `Otomasi: pesan ke agent yang dikirim nanti atau rutin. Dijalankan layanan server, jadi tetap jalan walau terminal dan HP mati. Semua waktu WIB.

  griphub automation list [--json]
  griphub automation add "<pesan>" <waktu> [pilihan]
  griphub automation add --run "<perintah>" <waktu>   tanpa agent dan tanpa kredit
  griphub automation run <nomor atau id>        jalankan sekali sekarang
  griphub automation history <nomor atau id>    20 jalan terakhir
  griphub automation pause | resume | remove <nomor atau id>

Waktu, pilih satu
  --in 2h                     sekali, 2 jam lagi (30m, 2h, 1d)
  --at "2026-12-29 07:00"     sekali; "07:00" saja berarti jam 07.00 berikutnya
  --daily 02:00               setiap hari
  --workdays 07:00            Senin sampai Jumat
  --weekly "senin 07:00"      setiap minggu
  --every 30m                 tiap 5 menit sampai 24 jam; --per-day wajib bila memakai agent
      --between 08:00-22:00   hanya di antara jam itu
      --days "senin,kamis"    hanya di hari itu
Beberapa hari atau jam: --daily 07:00,18:00 atau --weekly "senin,kamis 07:00,18:00"

Perintah yang dijalankan griphub sendiri, paling lama 1 jam
  --if "<perintah>"           agent hanya dibangunkan sesuai hasil perintah ini, jadi yang sepi tidak memakai kredit
      --when failed|ok|changed    bila gagal (bawaan), berhasil, atau keluarannya berubah
  --run "<perintah>"          hanya menjalankan perintah ini
      --tell failed|always|changed    kapan dikabarkan (bawaan failed)
Mengetiknya di sini berarti menyetujuinya jalan sendiri. Bila skrip yang dijalankannya berubah, otomasinya dijeda.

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
  --agent <id>                dikerjakan subagent ini, dengan batasnya sendiri; lihat /agents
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
	noWhen: "Pilih satu waktu: --in, --at, --daily, --workdays, --weekly, atau --every.",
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
	every: (n: string) => `tiap ${n}`,
	between: (a: string, b: string) => `dari ${a} sampai ${b}`,
	onDays: (d: string) => `hanya ${d}`,
	span: (h: number, m: number) => [...(h ? [`${h} jam`] : []), ...(m ? [`${m} menit`] : [])].join(" "),
	check: { failed: (c: string) => `hanya bila ${c} gagal`, ok: (c: string) => `hanya bila ${c} berhasil`, changed: (c: string) => `hanya bila keluaran ${c} berubah`, always: (c: string) => c } satisfies Record<CheckOn, (c: string) => string>,
	tell: { failed: "dikabari bila gagal", ok: "dikabari bila berhasil", changed: "dikabari bila keluarannya berubah", always: "dikabari setiap selesai" } satisfies Record<CheckOn, string>,
	only: "perintah saja, tanpa agent",
	most: (n: string) => `Paling banyak ${n} kredit sehari.`,
	noDay: "Otomasi dengan --every butuh batas sehari, karena jalannya berkali-kali. Tambahkan misalnya --per-day 30.",
	noCommand: "--when dipakai bersama --if, dan --tell bersama --run.",
	twoTasks: "Pilih salah satu: pesan untuk agent, atau --run untuk perintah saja.",
	onlyEvery: "--between dan --days dipakai bersama --every.",
	approved: (c: string) => `Disetujui lagi untuk jalan sendiri: ${c}`,
	times: (n: number, from: string) => `${n} kali sejak ${from}`,
	next: (t: string) => `berikutnya ${t}`,
	off1: { paused: "dijeda", done: "selesai", failed: "dijeda setelah 3 kali gagal", chat: "dijeda, chatnya sudah dihapus", changed: "dijeda, skrip yang dijalankannya berubah" },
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
	by: (n: string) => `oleh ${n}`,
	noAgent: (n: string) => `subagent ${n} sudah tidak ada`,
	last: "terakhir",
	over: { running: "sedang jalan", ok: "berhasil", failed: "gagal", limit: "batasnya tercapai", stopped: "dihentikan", cut: "terputus", skipped: "dilewati", checking: "perintahnya sedang jalan", quiet: "agent tidak dibangunkan" } as Record<string, string>,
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
		every: "Selang, misalnya tiap 30 menit",
		askEvery: "Setiap berapa lama?",
		everyBody: "Paling rapat 5 menit. Tambahkan jamnya bila perlu, misalnya 30m 08:00-22:00.",
		command: "Perintah saja, tanpa agent",
		askCommand: "Perintah yang dijalankan",
		check: "Hanya bila",
		checks: { none: "selalu jalan", failed: "perintah ini gagal", ok: "perintah ini berhasil", changed: "keluarannya berubah" },
		tellRow: "Kabari aku",
		tells: { failed: "hanya bila gagal", changed: "bila keluarannya berubah", always: "setiap kali selesai" },
		approveTitle: "Izinkan jalan otomatis?",
		approveBody: "Dijalankan griphub sendiri tanpa bertanya, paling lama 1 jam setiap kali. Bila skrip yang dijalankannya berubah, kamu ditanya lagi.",
		approveYes: "Setujui",
		approveAgain: "Setujui lagi",
		askAt: "Tanggal dan jam (WIB)",
		askTime: "Jam (WIB), boleh beberapa dengan koma",
		day: "Hari apa?",
		save: "Jadwalkan",
		row: { when: "Waktu", target: "Tujuan", limit: "Batas", perm: "Izin", branch: "Cabang sendiri", answer: "Pertanyaan agent", need: "Bila butuh izin", agent: "Dikerjakan oleh", perDay: "Batas sehari", check: "Hanya bila" },
		here: "Chat ini",
		hereNote: "dikirim setelah chat ini kamu tutup di terminal",
		fresh: "Chat baru di folder ini",
		main: "agent utama",
		mainNote: "bekerja sendiri, dan boleh memanggil subagent",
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
  griphub automation add --run "<command>" <time>     no agent and no credits
  griphub automation run <number or id>         run once now
  griphub automation history <number or id>     the last 20 runs
  griphub automation pause | resume | remove <number or id>

Time, choose one
  --in 2h                     once, 2 hours from now (30m, 2h, 1d)
  --at "2026-12-29 07:00"     once; just "07:00" means the next 07:00
  --daily 02:00               every day
  --workdays 07:00            Monday to Friday
  --weekly "monday 07:00"     every week
  --every 30m                 from every 5 minutes to 24 hours; needs --per-day when it uses the agent
      --between 08:00-22:00   only between these times
      --days "monday,thursday"    only on these days
Several days or times: --daily 07:00,18:00 or --weekly "monday,thursday 07:00,18:00"

A command griphub runs itself, for at most 1 hour
  --if "<command>"            wake the agent only for the right result, so quiet runs cost no credits
      --when failed|ok|changed    when it fails (default), succeeds, or its output changes
  --run "<command>"           only run this command
      --tell failed|always|changed    when to tell you (default failed)
Typing it here approves it to run on its own. If the script it runs changes, the automation is paused.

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
  --agent <id>                done by this subagent, within its own limits; see /agents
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
	noWhen: "Choose one time: --in, --at, --daily, --workdays, --weekly, or --every.",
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
	every: (n) => `every ${n}`,
	between: (a, b) => `from ${a} to ${b}`,
	onDays: (d) => `only ${d}`,
	span: (h, m) => [...(h ? [h === 1 ? "1 hour" : `${h} hours`] : []), ...(m ? [`${m} minutes`] : [])].join(" "),
	check: { failed: (c) => `only when ${c} fails`, ok: (c) => `only when ${c} succeeds`, changed: (c) => `only when the output of ${c} changes`, always: (c) => c },
	tell: { failed: "tells you when it fails", ok: "tells you when it succeeds", changed: "tells you when its output changes", always: "tells you every time" },
	only: "command only, no agent",
	most: (n) => `At most ${n} credits a day.`,
	noDay: "An automation with --every needs a daily limit, because it runs many times. Add for example --per-day 30.",
	noCommand: "--when goes with --if, and --tell goes with --run.",
	twoTasks: "Choose either a message for the agent, or --run for a command only.",
	onlyEvery: "--between and --days go with --every.",
	approved: (c) => `Approved again to run on its own: ${c}`,
	times: (n, from) => `${n} times since ${from}`,
	next: (t) => `next ${t}`,
	off1: { paused: "paused", done: "done", failed: "paused after 3 failures", chat: "paused, its chat was deleted", changed: "paused, the script it runs has changed" },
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
	by: (n) => `by ${n}`,
	noAgent: (n) => `subagent ${n} no longer exists`,
	last: "last",
	over: { running: "running", ok: "succeeded", failed: "failed", limit: "reached its limit", stopped: "stopped", cut: "interrupted", skipped: "skipped", checking: "command running", quiet: "agent not woken" },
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
		every: "On an interval, such as every 30 minutes",
		askEvery: "How often?",
		everyBody: "At least 5 minutes apart. Add hours if you like, for example 30m 08:00-22:00.",
		command: "Command only, no agent",
		askCommand: "Command to run",
		check: "Only when",
		checks: { none: "always run", failed: "this command fails", ok: "this command succeeds", changed: "its output changes" },
		tellRow: "Tell me",
		tells: { failed: "only when it fails", changed: "when its output changes", always: "every time" },
		approveTitle: "Let this run on its own?",
		approveBody: "griphub runs it without asking, for at most 1 hour each time. If the script it runs changes, you are asked again.",
		approveYes: "Approve",
		approveAgain: "Approve again",
		askAt: "Date and time (Jakarta time)",
		askTime: "Time (Jakarta time), several with commas",
		day: "Which day?",
		save: "Schedule it",
		row: { when: "Time", target: "Sent to", limit: "Limit", perm: "Permissions", branch: "Own branch", answer: "Agent questions", need: "Needs permission", agent: "Done by", perDay: "Daily limit", check: "Only when" },
		here: "This chat",
		hereNote: "sent after you close this chat in the terminal",
		fresh: "New chat in this folder",
		main: "main agent",
		mainNote: "works by itself, and may call subagents",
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

const splits = (v: string) => v.split(/[,\s]+/).filter(Boolean);
const dayOf = (w: string): number | undefined => {
	const word = w.toLowerCase().replace("jum'at", "jumat");
	return [id.days, en.days, id.short, en.short].map((l) => l.findIndex((d) => d.toLowerCase() === word)).find((i) => i >= 0);
};
const uniq = <T>(v: T[]): T[] => [...new Set(v)].sort();

/** `senin,kamis`. */
export function readDays(v: string): number[] | null {
	const all = splits(v).map(dayOf);
	return all.length && all.every((d) => d !== undefined) ? uniq(all as number[]) : null;
}

/** `07:00` atau `07:00,18:00` di hari-hari itu. Yang cukup dengan jenis lama tetap memakainya. */
export function readTimes(v: string, on: "daily" | "workdays" | number[]): Rhythm | null {
	const all = splits(v).map(readTime);
	if (!all.length || all.length > 24 || all.includes(null)) return null;
	const times = uniq(all as string[]);
	if (times.length === 1 && typeof on === "string") return { kind: on, time: times[0]! };
	if (times.length === 1 && on.length === 1) return { kind: "weekly", time: times[0]!, day: (on as number[])[0]! };
	return { kind: "days", days: on === "daily" ? [0, 1, 2, 3, 4, 5, 6] : on === "workdays" ? [1, 2, 3, 4, 5] : on, times };
}

/** `senin 07:00` atau `senin,kamis 07:00,18:00`. */
export function readWeek(v: string): Rhythm | null {
	const m = /^(.*?\p{L})[,\s]+(\d.*)$/u.exec(v.trim());
	const days = m && readDays(m[1]!);
	return days ? readTimes(m![2]!, days) : null;
}

/** `30m`, `2h`, atau `30m 08:00-22:00`. */
export function readEvery(v: string, between?: string, days?: string): Rhythm | null {
	const [long, ...rest] = v.trim().split(/\s+(?=\d{1,2}[:.])/);
	const every = readIn(long!, 0);
	const span = between ?? (rest.length ? rest.join(" ") : undefined);
	const ends = span === undefined ? [] : span.split(/\s*(?:-|–|sampai|to)\s*/).map(readTime);
	const on = days === undefined ? undefined : readDays(days);
	if (every === null || (span !== undefined && (ends.length !== 2 || ends.includes(null) || ends[0] === ends[1])) || on === null) return null;
	const minutes = every / MINUTE;
	if (minutes < 5 || minutes > 1_440) return null;
	return { kind: "every", every: minutes, ...(ends.length && { from: ends[0]!, to: ends[1]! }), ...(on && { days: on }) };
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

export function whenText(w: Rhythm, lang: Lang, now = Date.now()): string {
	const t = SCHEDULE[lang];
	if (w.kind === "once") return t.when.once(atText(w.at, lang, now));
	const names = (all: number[]) => [1, 2, 3, 4, 5, 6, 0].filter((d) => all.includes(d)).map((d) => t.short[d]!).join(", ");
	if (w.kind === "every") return [`${t.every(t.span(Math.floor(w.every / 60), w.every % 60))}${w.from ? ` ${t.between(clock(w.from, lang), clock(w.to!, lang))}` : ""}`, ...(w.days ? [t.onDays(names(w.days))] : [])].join(", ");
	if (w.kind === "days") {
		const times = w.times.map((x) => clock(x, lang)).join(", ");
		return w.days.length === 7 ? t.when.daily(times) : String(w.days) === "1,2,3,4,5" ? t.when.workdays(times) : t.when.weekly(names(w.days), times);
	}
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
	return [t.over[r.over] ?? r.over, ...(r.n ? [t.times(r.n, atText(r.since ?? r.at, lang))] : []), ...(r.credits ? [t.credits(credits(r.credits, lang))] : []), ...(r.ms ? [duration(r.ms, lang)] : []), ...(r.refused?.length ? [t.refused(r.refused.length)] : []), ...(r.manual ? [t.manual] : [])].join(", ");
}

export const historyLines = (all: RunRow[], lang: Lang, now = Date.now()): string[] =>
	all.flatMap((r) => [
		`${atText(r.at, lang, now)}  ${runText(r, lang)}`,
		...(r.refused ?? []).map((x) => `  - ${visible(x.what)}`),
		...(r.text ? [`  ${visible(r.text).replace(/\s+/g, " ").slice(0, 300)}`] : []),
		// Yang sepi tidak perlu diterangkan; keluarannya hanya menarik bila perintahnya gagal atau membangunkan agent.
		...(r.out && r.over !== "quiet" ? visible(r.out).split("\n").slice(-4).map((x) => `  | ${x.slice(0, 200)}`) : []),
	]);

/** Perintah yang menyertainya: syarat untuk agent, atau pekerjaannya sendiri. */
export const checkText = (r: Pick<Row, "check" | "only">, lang: Lang): string => (r.check ? (r.only ? SCHEDULE[lang].tell[r.check.on] : SCHEDULE[lang].check[r.check.on](visible(r.check.command))) : "");

/** Keadaan jadwalnya dalam beberapa kata. */
export function stateText(r: Row, lang: Lang, now = Date.now()): string {
	const t = SCHEDULE[lang];
	if (r.asks) return t.asks(atText(r.asks.at, lang, now));
	if (r.wait) return t.wait[r.wait];
	if (r.on && r.next !== null) return r.when.kind === "once" ? "" : t.next(atText(r.next, lang, now));
	return r.why ? t.off1[r.why] : r.next === null ? t.off1.done : t.off1.paused;
}

/** Siapa yang mengerjakannya, bila bukan agent utama. */
export const agentText = (r: Pick<Row, "agent" | "agentName">, lang: Lang): string => (!r.agent ? "" : r.agentName !== null ? SCHEDULE[lang].by(visible(r.agentName ?? r.agent)) : SCHEDULE[lang].noAgent(visible(r.agent)));

export function scheduleLines(l: Listing, lang: Lang, now = Date.now()): string[] {
	const t = SCHEDULE[lang];
	const wide = String(l.items.length).length;
	return l.items.flatMap((r, i) => [
		`${String(i + 1).padStart(wide)}  ${visible(r.name)}  ${[whenText(r.when, lang, now), stateText(r, lang, now)].filter(Boolean).join(", ")}`,
		...(r.only ? [`${" ".repeat(wide)}  ${[t.only, checkText(r, lang), visible(basename(r.folder) || r.folder), ...(r.last ? [`${t.last} ${t.over[r.last.over] ?? r.last.over} ${atText(r.last.at, lang, now)}`] : [])].join(", ")}`] : [
		...(r.check ? [`${" ".repeat(wide)}  ${checkText(r, lang)}`] : []),
		`${" ".repeat(wide)}  ${[r.chat ? t.inChat(visible(r.title ?? r.chat)) : `${t.newChat(visible(basename(r.folder) || r.folder))}${r.model && r.model !== "auto" ? ` (${visible(r.model)})` : ""}`, ...(r.agent ? [agentText(r, lang)] : []), limitText(r, l.custom, lang), t.perm[r.perm], ...(r.branch ? [t.branch] : []), ...(r.last ? [`${t.last} ${t.over[r.last.over] ?? r.last.over}${r.last.refused?.length ? ` (${t.refused(r.last.refused.length)})` : ""} ${atText(r.last.at, lang, now)}`] : [])].join(", ")}`,
		]),
		...(r.last?.text && (r.last.over === "failed" || r.last.over === "limit") ? [`${" ".repeat(wide)}  ${visible(r.last.text).replace(/\s+/g, " ").slice(0, 300)}`] : []),
	]);
}

// --- ke layanan -------------------------------------------------------------------------------------------------------

/** Null: layanannya tidak jalan. */
export async function schedules(what: Record<string, unknown>, lang: Lang): Promise<{ ok: boolean; data?: any; text?: string } | null> {
	const { admin } = await import("@griphub-code/server");
	return admin({ do: "schedules", lang, ...what }, 15_000);
}

const VALUES = ["--in", "--at", "--daily", "--workdays", "--weekly", "--every", "--between", "--days", "--if", "--when", "--run", "--tell", "--credits", "--per-day", "--minutes", "--allow", "--suggest-after", "--late", "--agent", "--folder", "--chat", "--model", "--name", "--lang"];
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
export function readDraftArgs(a: Asked, lang: Lang, cwd: string, now: number, base: { credits: number; minutes: number; custom?: boolean }): Draft | string {
	const t = SCHEDULE[lang];
	const one = (k: string) => a.values.get(k)?.at(-1);
	const [asks, runs] = [one("--if")?.trim(), one("--run")?.trim()];
	const words = a.words.join(" ").trim();
	if (runs !== undefined && (words || asks !== undefined)) return t.twoTasks;
	if ((one("--when") !== undefined && !asks) || (one("--tell") !== undefined && !runs)) return t.noCommand;
	const text = runs ?? words;
	if (!text) return t.noText;
	const on = one("--when") ?? one("--tell") ?? "failed";
	if (!(runs ? ["failed", "always", "changed"] : ["failed", "ok", "changed"]).includes(on)) return t.badOption(`${runs ? "--tell" : "--when"} ${on}`);
	const whens = ["--in", "--at", "--daily", "--workdays", "--weekly", "--every"].filter((k) => a.values.has(k));
	if (whens.length !== 1) return t.noWhen;
	const [k, v] = [whens[0]!, one(whens[0]!)!];
	if (k !== "--every" && (a.values.has("--between") || a.values.has("--days"))) return t.onlyEvery;
	const once = k === "--in" ? readIn(v, now) : k === "--at" ? readAt(v, now) : null;
	const when: Rhythm | null = once ? { kind: "once", at: once } : k === "--weekly" ? readWeek(v) : k === "--every" ? readEvery(v, one("--between"), one("--days")) : k === "--daily" || k === "--workdays" ? readTimes(v, k === "--daily" ? "daily" : "workdays") : null;
	if (!when) return t.badWhen([v, one("--between"), one("--days")].filter(Boolean).join(" "));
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
	if (when.kind === "every" && !runs && perDay === undefined && !base.custom) return t.noDay;
	if (a.flags.has("--deny") && a.flags.has("--wait")) return t.badOption("--deny --wait");
	const late = one("--late");
	if (late !== undefined && late !== "run" && late !== "skip") return t.badOption(`--late ${late}`);
	const [chat, where] = [one("--chat"), one("--folder")];
	if (chat !== undefined && where !== undefined) return t.twoTargets;
	const folder = resolve(cwd, (where ?? ".").replace(/^~(?=$|\/)/, homedir()));
	if (chat === undefined && !existsSync(folder)) return t.badFolder(where ?? folder);
	if (runs && a.values.has("--agent")) return t.badOption("--run --agent");
	const command = runs || asks;
	return {
		text, when, ...(command && { check: { command, on: on as CheckOn, approved: true as const } }), ...(runs && { only: true as const }), credits: limit, minutes, perm: a.flags.has("--bypass") ? "bypass" : a.flags.has("--read") ? "read" : "ask", allow: a.values.get("--allow") ?? [], branch: a.flags.has("--branch"),
		...(chat !== undefined ? { chat } : { folder: realpathSync(folder) }), ...(answer > 0 && { answer }), ...(perDay !== undefined && { perDay }), ...(a.flags.has("--deny") && { need: "deny" as const }), ...(a.flags.has("--wait") && { need: "wait" as const }), ...(late !== undefined && { late }), ...(one("--agent") && { agent: one("--agent")! }), ...(chat === undefined && one("--model") && { model: one("--model")! }), ...(one("--name") && { name: one("--name")! }),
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
		else console.log([t.added(visible(r.data.name), whenText(r.data.when, lang)), ...(d.check ? [d.only ? `${t.only}, ${checkText(d, lang)}.`.replace(/^./, (x) => x.toUpperCase()) : `${checkText(d, lang).replace(/^./, (x) => x.toUpperCase())}.`] : []), ...(r.data.agent ? [`${agentText(r.data, lang).replace(/^./, (x) => x.toUpperCase())}.`] : []), ...(!d.only && !l.custom && r.data.perDay ? [t.most(credits(r.data.perDay, lang))] : []), ...(d.perm === "bypass" ? [t.bypass] : [])].join("\n"));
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
	// Dilanjutkan dari sini, dengan perintahnya tertulis, sama dengan menyetujuinya lagi.
	const again = verb === "resume" && row.why === "changed";
	const r = await schedules({ sched: row.id, act: again ? "approve" : verb }, lang);
	if (!r?.ok) return misuse(r?.text ?? t.off, 1);
	if (json) console.log(JSON.stringify(r.data.item ?? { id: row.id, removed: true }));
	else console.log(verb === "run" ? t.ran(visible(row.name)) : again ? `${t.approved(visible(row.check!.command))}\n${t.resumed(visible(row.name), atText(r.data.item.next, lang))}` : verb === "remove" ? t.removed(visible(row.name)) : verb === "pause" ? t.paused(visible(row.name)) : t.resumed(visible(row.name), atText(r.data.item.next, lang)));
	return 0;
}
