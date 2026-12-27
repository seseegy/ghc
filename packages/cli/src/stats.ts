/**
 * Grafik aktivitas harian di terminal (`griphub stats` dan `/stats`).
 *
 * Truecolor: campuran warna garis ke `#3DD68C` (gelap) / `#18794E` (terang).
 * 16 warna / tanpa warna: `· ░ ▒ ▓ █`. ASCII: `. - + * #`.
 */

import { resolve } from "node:path";
import { type ActivityDay, type ActivityMetric, type ActivityReport, computeActivity, dataPaths, mondayOf, shiftDay } from "@griphub-code/core";
import { credits, duration } from "./format.ts";
import { type Lang } from "./text.ts";
import { appearanceFromEnv, colorDepth, makeStyle, type Style, unicodeTerminal } from "./ui/style.ts";

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const DAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const UNICODE_RAMPS = ["·", "░", "▒", "▓", "█"];
const ASCII_RAMPS = [".", "-", "+", "*", "#"];

function parseRgb(hex: string): [number, number, number] {
	const n = Number.parseInt(hex.replace("#", ""), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHex(a: string, b: string, t: number): string {
	const [r1, g1, b1] = parseRgb(a);
	const [r2, g2, b2] = parseRgb(b);
	const r = Math.round(r1 + (r2 - r1) * t);
	const g = Math.round(g1 + (g2 - g1) * t);
	const bl = Math.round(b1 + (b2 - b1) * t);
	return `\x1b[38;2;${r};${g};${bl}m`;
}

function colorCell(level: 0 | 1 | 2 | 3 | 4, isToday: boolean, depth: number, appearance: "dark" | "light", unicode: boolean, s: Style): string {
	if (isToday) return unicode ? s.accent2("▣") : s.accent2("#");
	if (depth >= 24 && unicode) {
		if (level === 0) return s.dim("·");
		const base = appearance === "dark" ? "#333935" : "#dce3de";
		const target = appearance === "dark" ? "#3DD68C" : "#18794E";
		const frac = [0, 0.3, 0.55, 0.8, 1][level]!;
		return `${lerpHex(base, target, frac)}■\x1b[0m`;
	}
	if (depth >= 8 && unicode) {
		const c256 = [240, 22, 28, 34, 46][level]!;
		return level === 0 ? s.dim("·") : `\x1b[38;5;${c256}m■\x1b[0m`;
	}
	const ramp = unicode ? UNICODE_RAMPS : ASCII_RAMPS;
	return level === 0 ? s.dim(ramp[0]!) : ramp[level]!;
}

export function normalizeMetric(raw: string | undefined, custom: boolean): ActivityMetric {
	const v = (raw ?? "turns").toLowerCase();
	if (v === "results" || v === "hasil") return "results";
	if (!custom && (v === "credits" || v === "kredit")) return "credits";
	return "turns";
}

const unitOf = (by: ActivityMetric, lang: Lang): string =>
	by === "results" ? (lang === "id" ? "hasil" : "results") : by === "credits" ? (lang === "id" ? "kredit" : "credits") : lang === "id" ? "giliran" : "turns";

const fmtVal = (v: number, by: ActivityMetric, lang: Lang): string => (by === "credits" ? credits(v, lang) : String(Math.round(v)));

function formatDayDetail(d: ActivityDay, lang: Lang, s: Style, custom: boolean): string[] {
	const dt = new Date(`${d.date}T00:00:00Z`);
	const dow = (dt.getUTCDay() + 6) % 7;
	const month = (lang === "id" ? MONTHS_ID : MONTHS_EN)[dt.getUTCMonth()]!;
	const heading = `${(lang === "id" ? DAYS_ID : DAYS_EN)[dow]}, ${dt.getUTCDate()} ${month} ${dt.getUTCFullYear()}`;
	const line1 =
		lang === "id"
			? `${d.turns} giliran · ${d.chats} chat · ${d.filesChanged} berkas diubah · ${d.commits} commit`
			: `${d.turns} turns · ${d.chats} chats · ${d.filesChanged} files changed · ${d.commits} commits`;
	const work = d.ms > 0 ? s.accent2(duration(d.ms, lang)) : s.dim(lang === "id" ? "0 dtk" : "0s");
	const line2 = custom
		? `${work} ${lang === "id" ? "agent bekerja" : "agent work"}`
		: `${credits(d.credits, lang)} ${lang === "id" ? "kredit" : "credits"} · ${work} ${lang === "id" ? "agent bekerja" : "agent work"}`;
	const lines = [s.bold(heading), line1, line2];
	if (d.topModel) lines.push(`${lang === "id" ? "Paling sering" : "Most used"}: ${s.accent(d.topModel)}`);
	return lines;
}

export function renderActivity(
	report: ActivityReport,
	o: { width: number; s: Style; lang: Lang; depth?: number; appearance?: "dark" | "light"; unicode?: boolean; custom?: boolean; day?: string },
): string[] {
	const { s, lang, custom = false } = o;
	if (o.day) {
		const hit = report.days.find((d) => d.date === o.day);
		if (!hit) return [s.dim(lang === "id" ? `Tidak ada data untuk ${o.day}.` : `No data for ${o.day}.`)];
		return formatDayDetail(hit, lang, s, custom);
	}
	const depth = o.depth ?? 0;
	const appearance = o.appearance ?? "dark";
	const unicode = o.unicode ?? true;
	const weeks = Math.max(4, Math.min(53, Math.floor((o.width - 6) / 2)));
	const thisMon = mondayOf(report.today);
	const startMon = shiftDay(thisMon, -(weeks - 1) * 7);
	const byDate = new Map(report.days.map((d) => [d.date, d]));
	const months = lang === "id" ? MONTHS_ID : MONTHS_EN;
	const days = lang === "id" ? DAYS_ID : DAYS_EN;

	const title = `${lang === "id" ? "Aktivitas" : "Activity"} · ${report.project ? report.project.split(/[\\/]/).at(-1) : lang === "id" ? "semua proyek" : "all projects"}`;
	const totalText = `${fmtVal(report.total, report.by, lang)} ${unitOf(report.by, lang)} ${lang === "id" ? "dalam setahun" : "this year"}`;
	const headerPad = Math.max(2, o.width - title.length - totalText.length);
	const lines: string[] = [`${s.bold(title)}${" ".repeat(headerPad)}${s.dim(totalText)}`];

	// Label bulan di atas kolom tempat bulan berganti.
	const monthRow: string[] = [];
	let lastMonth = -1;
	for (let w = 0; w < weeks; w++) {
		const d = shiftDay(startMon, w * 7);
		const m = Number(d.slice(5, 7)) - 1;
		if (m !== lastMonth) {
			monthRow.push(months[m]!.slice(0, 3));
			lastMonth = m;
		} else {
			monthRow.push("");
		}
	}
	let mLine = "     ";
	for (let w = 0; w < weeks; w++) {
		const label = monthRow[w]!;
		if (label && mLine.length <= 5 + w * 2) {
			mLine += " ".repeat(Math.max(0, 5 + w * 2 - mLine.length)) + label;
		}
	}
	lines.push(s.dim(mLine));

	// Tujuh baris (Sen..Min), label hanya Sen, Rab, Jum supaya tidak padat.
	for (let dow = 0; dow < 7; dow++) {
		const label = dow === 0 || dow === 2 || dow === 4 ? `${days[dow]}  ` : "     ";
		const cells: string[] = [];
		for (let w = 0; w < weeks; w++) {
			const date = shiftDay(startMon, w * 7 + dow);
			if (date > report.today) {
				cells.push(" ");
				continue;
			}
			const info = byDate.get(date);
			const lvl = info?.level ?? 0;
			cells.push(colorCell(lvl, date === report.today, depth, appearance, unicode, s));
		}
		lines.push(`${s.dim(label)}${cells.join(" ")}`);
	}

	const legendCells = ([0, 1, 2, 3, 4] as const).map((lvl) => colorCell(lvl, false, depth, appearance, unicode, s)).join(" ");
	const legendText = `${lang === "id" ? "sedikit" : "less"} ${legendCells} ${lang === "id" ? "banyak" : "more"}`;
	lines.push(`${" ".repeat(Math.max(0, Math.min(o.width - 22, 5 + weeks * 2 - 22)))}${s.dim(legendText)}`);

	const deltaSign = report.weekDelta > 0 ? s.ok(`↑${fmtVal(report.weekDelta, report.by, lang)}`) : report.weekDelta < 0 ? s.dim(`↓${fmtVal(-report.weekDelta, report.by, lang)}`) : "";
	const weekPart = `${lang === "id" ? "minggu ini" : "this week"} ${fmtVal(report.thisWeek, report.by, lang)}${deltaSign ? ` ${deltaSign}` : ""}`;
	let busyPart = "";
	if (report.busiestDay) {
		const dt = new Date(`${report.busiestDay.date}T00:00:00Z`);
		const dow = (dt.getUTCDay() + 6) % 7;
		busyPart = ` · ${lang === "id" ? "paling sibuk" : "busiest"} ${days[dow]} ${dt.getUTCDate()} ${months[dt.getUTCMonth()]} (${fmtVal(report.busiestDay.value, report.by, lang)})`;
	}
	lines.push(s.dim(weekPart + busyPart));
	return lines;
}

function valueOf(argv: string[], flag: string): string | undefined {
	const i = argv.indexOf(flag);
	if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
	const pref = `${flag}=`;
	return argv.find((a) => a.startsWith(pref))?.slice(pref.length);
}

export async function statsCommand(argv: string[], lang: Lang, custom = false): Promise<number> {
	const json = argv.includes("--json");
	const by = normalizeMetric(valueOf(argv, "--by"), custom);
	const projectArg = valueOf(argv, "--project");
	const day = valueOf(argv, "--day");
	const report = computeActivity({
		dir: dataPaths().dir,
		by,
		project: projectArg ? resolve(projectArg) : null,
	});
	if (json) {
		console.log(JSON.stringify(day ? { ...report, days: report.days.filter((d) => d.date === day) } : report));
		return 0;
	}
	const depth = process.stdout.isTTY ? colorDepth() : 0;
	const appearance = appearanceFromEnv() ?? "dark";
	const unicode = unicodeTerminal();
	const s = makeStyle({ depth, appearance, unicode, animate: false, bare: !process.stdout.isTTY });
	const width = process.stdout.columns || 80;
	console.log(renderActivity(report, { width, s, lang, depth, appearance, unicode, custom, ...(day && { day }) }).join("\n"));
	return 0;
}
