/** Grafik aktivitas harian untuk `griphub stats` dan `/stats`. Angkanya dari `aktivitas.ts` di core. */

import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { Aktivitas, firstDay, type Hari, levels, type Measure, shiftDay, summarize, valueOf, wibDay, WEEKS, weekday } from "@griphub-code/core";
import { credits, duration } from "./format.ts";
import type { Services } from "./services.ts";
import type { Lang } from "./text.ts";
import { appearanceFromEnv, colorDepth, makeStyle, type Style, unicodeTerminal } from "./ui/style.ts";
import { waiting } from "./wait.ts";

/** Yang boleh diketik untuk memilih ukuran, dalam kedua bahasa. */
const NAMES: Record<string, Measure> = { giliran: "turns", turns: "turns", hasil: "output", output: "output", kredit: "credits", credits: "credits" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const id = {
	usage: `Grafik aktivitas setahun: satu kotak satu hari (WIB), makin banyak makin hijau.

  griphub stats                      semua proyek
  griphub stats --project .          hanya chat di folder ini
  griphub stats --by hasil           menurut berkas diubah dan commit (giliran, hasil, kredit)
  griphub stats --day 2026-12-26     rincian satu hari
  griphub stats --json               satu baris JSON per hari, untuk skrip

Di dalam chat: /stats, /stats hasil, /stats . (folder ini saja)`,
	reading: "Menghitung aktivitas",
	title: "Aktivitas",
	all: "semua proyek",
	total: { turns: (n: string) => `${n} giliran dalam setahun`, output: (n: string) => `${n} hasil dalam setahun`, credits: (n: string) => `${n} kredit dalam setahun` } satisfies Record<Measure, (n: string) => string>,
	less: "sedikit",
	much: "banyak",
	week: "minggu ini",
	busiest: "paling sibuk",
	empty: "Kotak terisi setiap hari kamu bekerja dengan agent.",
	quiet: "Tidak ada aktivitas di hari itu.",
	turns: (n: number) => `${n} giliran`,
	chats: (n: number) => `${n} chat`,
	files: (n: number) => `${n} berkas diubah`,
	commits: (n: number) => `${n} commit`,
	credits: (n: string) => `${n} kredit`,
	worked: "agent bekerja",
	model: "Paling sering",
	badBy: (v: string) => `Ukuran "${v}" tidak dikenal. Pilihannya: giliran, hasil, kredit.`,
	noCredits: "Kredit tidak dihitung di endpoint khusus. Pakai giliran atau hasil.",
	badDay: (v: string) => `Tanggal "${v}" tidak terbaca. Contoh: 2026-12-26.`,
	badProject: (v: string) => `Folder "${v}" tidak ada.`,
	badOption: (v: string) => `Pilihan "${v}" tidak dikenal. Lihat: griphub stats --help`,
	days: ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"],
};
type Kata = typeof id;
const s1 = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const en: Kata = {
	usage: `A year of activity: one square per day (Jakarta time), greener means more.

  griphub stats                      all projects
  griphub stats --project .          only chats in this folder
  griphub stats --by output          by files changed and commits (turns, output, credits)
  griphub stats --day 2026-12-26     details for one day
  griphub stats --json               one JSON line per day, for scripts

Inside a chat: /stats, /stats output, /stats . (this folder only)`,
	reading: "Counting activity",
	title: "Activity",
	all: "all projects",
	total: { turns: (n) => `${n} turns in a year`, output: (n) => `${n} results in a year`, credits: (n) => `${n} credits in a year` },
	less: "less",
	much: "more",
	week: "this week",
	busiest: "busiest",
	empty: "A square fills in every day you work with the agent.",
	quiet: "No activity on that day.",
	turns: (n) => s1(n, "turn"),
	chats: (n) => s1(n, "chat"),
	files: (n) => `${s1(n, "file")} changed`,
	commits: (n) => s1(n, "commit"),
	credits: (n) => `${n} credits`,
	worked: "of agent work",
	model: "Most used",
	badBy: (v) => `Unknown measure "${v}". Choose turns, output, or credits.`,
	noCredits: "Credits are not counted on a custom endpoint. Use turns or output.",
	badDay: (v) => `Cannot read the date "${v}". Example: 2026-12-26.`,
	badProject: (v) => `Folder "${v}" does not exist.`,
	badOption: (v) => `Unknown option "${v}". See: griphub stats --help`,
	days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};
export const STATS: Record<Lang, Kata> = { id, en };

const monthDay = (day: string, lang: Lang, o: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const shortDay = (day: string, lang: Lang) => `${STATS[lang].days[weekday(day)]} ${monthDay(day, lang, { day: "numeric", month: "short" })}`;
const amount = (n: number, by: Measure, lang: Lang) => (by === "credits" ? credits(n, lang) : new Intl.NumberFormat(lang).format(n));

export interface Tampilan {
	days: Hari[];
	today: string;
	by: Measure;
	/** Nama yang tampil di judul: folder, atau kosong untuk semua proyek. */
	project?: string | undefined;
	width: number;
	s: Style;
	lang: Lang;
}

const LEVEL_MARKS = { unicode: ["·", "░", "▒", "▓", "█"], ascii: [".", "-", "+", "*", "#"] };

/** Label hari selebar lima kolom, lalu satu kotak dua kolom untuk setiap minggu. */
const GUTTER = 5;

export function statsLines({ days, today, by, project, width, s, lang }: Tampilan): string[] {
	const t = STATS[lang];
	const weeks = Math.max(1, Math.min(WEEKS, Math.floor((width - GUTTER - 1) / 2)));
	const from = firstDay(today, weeks);
	const level = new Map<string, number>();
	const rank = levels(days.map((h) => valueOf(h, by)));
	days.forEach((h, i) => level.set(h.day, rank[i]!));
	const marks = s.unicode ? LEVEL_MARKS.unicode : LEVEL_MARKS.ascii;
	// Dengan warna penuh tingkatnya dari warna; tanpa itu dari karakternya.
	const shaded = (s.depth === 24 || s.depth === 256) && s.unicode;
	const cell = (n: number, now = false): string => {
		if (shaded) {
			const mark = now ? "▣" : n ? "■" : marks[0]!;
			return `${n ? s.heat[n - 1]!(mark) : s.dim(mark)} `;
		}
		return `${n ? s.ok(marks[n]!) : s.dim(marks[0]!)}${now ? s.bold("<") : " "}`;
	};
	const grid = GUTTER + weeks * 2;
	const sides = (left: string, right: string) => {
		const gap = grid - visibleWidth(left) - visibleWidth(right);
		return gap >= 2 ? [`${left}${" ".repeat(gap)}${right}`] : [truncateToWidth(left, width, s.sym.more), truncateToWidth(right, width, s.sym.more)];
	};

	const sum = summarize(days, by, today);
	const out = sides(`${s.bold(t.title)} ${s.dim(`${s.unicode ? "·" : "-"} ${project ?? t.all}`)}`, s.dim(t.total[by](amount(sum.total, by, lang))));

	// Nama bulan di atas minggu pertama yang dimulai di bulan itu, bila tidak menabrak yang sebelumnya.
	let months = "";
	for (let w = 0; w < weeks; w++) {
		const monday = shiftDay(from, w * 7);
		const fresh = w === 0 ? shiftDay(monday, 14).slice(0, 7) === monday.slice(0, 7) : shiftDay(monday, -7).slice(0, 7) !== monday.slice(0, 7);
		const name = monthDay(monday, lang, { month: "short" }).slice(0, 3);
		if (fresh && months.length <= w * 2 && w * 2 + name.length <= weeks * 2) months = `${months.padEnd(w * 2)}${name} `;
	}
	out.push(`${" ".repeat(GUTTER)}${s.dim(months.trimEnd())}`);

	for (let d = 0; d < 7; d++) {
		let row = s.dim((d === 0 || d === 2 || d === 4 ? t.days[d]! : "").padEnd(GUTTER));
		for (let w = 0; w < weeks; w++) {
			const day = shiftDay(from, w * 7 + d);
			if (day <= today) row += cell(level.get(day) ?? 0, day === today);
		}
		out.push(row.trimEnd());
	}
	const legend = `${s.dim(t.less)} ${[0, 1, 2, 3, 4].map((n) => cell(n)).join("")}${s.dim(t.much)}`;
	out.push(`${" ".repeat(Math.max(0, grid - 1 - visibleWidth(legend)))}${legend}`);

	if (!sum.top) return [...out, ...wrapTextWithAnsi(s.dim(t.empty), width)];
	const more = sum.week - sum.before;
	const trend = more > 0 ? ` ${s.ok(`${s.sym.up}${amount(more, by, lang)}`)}` : more < 0 ? s.dim(` ${s.sym.down}${amount(-more, by, lang)}`) : "";
	out.push(...wrapTextWithAnsi(`${s.dim(`${t.week} ${amount(sum.week, by, lang)}`)}${trend}${s.dim(` ${s.unicode ? "·" : "-"} ${t.busiest} ${shortDay(sum.top.day, lang)} (${amount(sum.top.value, by, lang)})`)}`, width));
	return out;
}

/** Rincian satu hari, isinya sama dengan panel di APK. */
export function dayLines(day: string, h: Hari | undefined, o: { s: Style; lang: Lang; width: number; custom: boolean }): string[] {
	const { s, lang, width } = o;
	const t = STATS[lang];
	const dot = s.dim(` ${s.unicode ? "·" : "-"} `);
	const out = [s.bold(monthDay(day, lang, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))];
	if (!h) return [...out, s.dim(t.quiet)];
	out.push([t.turns(h.turns), t.chats(h.chats.length), t.files(h.files), t.commits(h.commits)].join(dot));
	out.push([...(o.custom ? [] : [t.credits(credits(h.credits, lang))]), `${s.accent2(duration(h.ms, lang))} ${t.worked}`].join(dot));
	if (h.model) out.push(`${s.dim(`${t.model}:`)} ${s.accent(h.model)}`);
	return out.flatMap((l) => wrapTextWithAnsi(l, width));
}

/** Kata setelah `/stats`: ukuran, dan `.` untuk folder ini. null bila ada yang tidak dikenal. */
export function readStatsArgs(args: string, folder: string): { by: Measure; folder?: string } | string {
	let by: Measure = "turns";
	let here = false;
	for (const w of args.toLowerCase().split(/\s+/).filter(Boolean)) {
		if (w === ".") here = true;
		else if (NAMES[w]) by = NAMES[w];
		else return w;
	}
	return { by, ...(here && { folder }) };
}

export const openActivity = (sv: Services): Aktivitas => {
	const a = new Aktivitas({ sessions: `${sv.paths.agent}/sessions`, store: sv.paths.activity });
	a.onError = (e) => sv.log("activity", e);
	return a;
};

/** `griphub stats apa pun` tanpa tanda pilihan adalah pesan biasa untuk agent. */
export const isStatsCommand = (argv: string[]): boolean => argv[0] === "stats" && argv.slice(1).every((a, i, all) => a.startsWith("-") || /^--(?:by|day|project|lang)$/.test(all[i - 1] ?? ""));

export async function statsCommand(argv: string[], open: (lang: Lang) => Services, usual: Lang, now = Date.now()): Promise<number> {
	const given = new Map<string, string>();
	let json = false;
	let help = false;
	let bad: string | null = null;
	for (let i = 1; i < argv.length; i++) {
		const a = argv[i]!;
		const [name, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
		if (a === "--json") json = true;
		else if (a === "--help" || a === "-h") help = true;
		else if (["--by", "--day", "--project", "--lang"].includes(name)) given.set(name, inline ?? argv[++i] ?? "");
		else bad ??= name;
	}
	const asked = given.get("--lang");
	const lang: Lang = asked === "id" || asked === "en" ? asked : usual;
	const t = STATS[lang];
	const misuse = (text: string) => {
		console.error(text);
		return 2;
	};
	if (help) return console.log(t.usage), 0;
	if (bad !== null) return misuse(t.badOption(bad));
	const by = NAMES[(given.get("--by") ?? "turns").toLowerCase()];
	if (!by) return misuse(t.badBy(given.get("--by")!));
	const day = given.get("--day");
	if (day !== undefined && (!DATE.test(day) || Number.isNaN(Date.parse(day)) || new Date(Date.parse(day)).toISOString().slice(0, 10) !== day)) return misuse(t.badDay(day));
	const where = given.get("--project");
	const typed = where === undefined ? undefined : resolve(where.replace(/^~(?=$|\/)/, homedir()));
	// Chat mencatat alamat aslinya, bukan tautannya.
	const folder = typed !== undefined && existsSync(typed) ? realpathSync(typed) : typed;
	const sv = open(lang);
	if (sv.isCustom() && by === "credits") return misuse(t.noCredits);

	const a = openActivity(sv);
	await waiting(t.reading, lang, () => a.refresh());
	// Folder yang sudah dihapus tetap boleh dilihat selama masih punya riwayat.
	if (folder !== undefined && !existsSync(folder) && !a.folders().includes(folder)) return misuse(t.badProject(where!));
	const today = wibDay(now);
	const days = a.days({ folder, from: day && day < firstDay(today) ? day : firstDay(today), to: today });
	if (json) {
		const plain = (d: string) => {
			const h = days.find((x) => x.day === d);
			return JSON.stringify({ day: d, turns: h?.turns ?? 0, chats: h?.chats.length ?? 0, files: h?.files ?? 0, commits: h?.commits ?? 0, ...(!sv.isCustom() && { credits: Math.round((h?.credits ?? 0) * 1e4) / 1e4 }), ms: h?.ms ?? 0, model: h?.model ?? null });
		};
		if (day) console.log(plain(day));
		else for (let d = firstDay(today); d <= today; d = shiftDay(d, 1)) console.log(plain(d));
		return 0;
	}
	const s = makeStyle({ depth: process.stdout.isTTY ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: false, bare: !process.stdout.isTTY });
	const width = process.stdout.columns || Number(process.env.COLUMNS) || 100;
	console.log((day ? dayLines(day, days.find((h) => h.day === day), { s, lang, width, custom: sv.isCustom() }) : statsLines({ days, today, by, project: folder && shortFolder(folder), width, s, lang })).join("\n"));
	return 0;
}

export const shortFolder = (folder: string): string => {
	const home = homedir();
	return folder === home ? "~" : folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder;
};
