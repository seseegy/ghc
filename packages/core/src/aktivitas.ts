/**
 * Grafik aktivitas harian (WIB, UTC+7) dari riwayat chat lokal (`agent/sessions` dan `server/chat`).
 *
 * Hasil per hari disimpan di `cache/aktivitas.json` per sidik berkas (mtime + size) supaya hanya berkas yang berubah
 * yang diurai ulang. Tingkat warna 0..4 dihitung dari kuartil data pengguna sendiri, tanpa streak.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { atomicWrite, dataDir } from "./storage.ts";

export type ActivityMetric = "turns" | "results" | "credits";

export interface ActivityDay {
	/** Format `YYYY-MM-DD` dalam WIB (UTC+7). */
	date: string;
	turns: number;
	chats: number;
	filesChanged: number;
	commits: number;
	credits: number;
	ms: number;
	topModel: string | null;
	/** Tingkat intensitas 0..4 berdasarkan kuartil setahun. */
	level: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityReport {
	by: ActivityMetric;
	project: string | null;
	today: string;
	total: number;
	thisWeek: number;
	lastWeek: number;
	weekDelta: number;
	busiestDay: { date: string; value: number } | null;
	days: ActivityDay[];
}

interface RawDay {
	turns: number;
	chats: string[];
	filesChanged: number;
	commits: number;
	credits: number;
	ms: number;
	models: Record<string, number>;
}

interface FileSummary {
	mtimeMs: number;
	size: number;
	project: string | null;
	chatId: string;
	days: Record<string, Omit<RawDay, "chats">>;
}

interface ActivityCache {
	version: 2;
	files: Record<string, FileSummary>;
}

const WIB_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/** Tanggal `YYYY-MM-DD` dalam WIB (Asia/Jakarta, UTC+7). */
export function dayWib(ms: number): string {
	return new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

/** Pergeseran hari `YYYY-MM-DD` sebanyak `delta` hari. */
export function shiftDay(date: string, delta: number): string {
	const t = Date.parse(`${date}T00:00:00Z`) + delta * DAY_MS;
	return new Date(t).toISOString().slice(0, 10);
}

/** Senin pada minggu yang berisi `date` (`YYYY-MM-DD`). */
export function mondayOf(date: string): string {
	const d = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
	const back = d === 0 ? 6 : d - 1;
	return shiftDay(date, -back);
}

export function metricValue(day: Pick<ActivityDay, "turns" | "filesChanged" | "commits" | "credits">, by: ActivityMetric): number {
	if (by === "results") return day.filesChanged + day.commits;
	if (by === "credits") return day.credits;
	return day.turns;
}

/**
 * Menghitung tingkat 0..4 dari kuartil hari aktif.
 * Bila semua hari aktif memiliki nilai yang sama persis, tidak semuanya dibuat hijau tua (tingkat 2).
 */
export function quartileLevels(values: number[]): (0 | 1 | 2 | 3 | 4)[] {
	const active = values.filter((v) => v > 0).sort((a, b) => a - b);
	if (!active.length) return values.map(() => 0);
	const min = active[0]!;
	const max = active[active.length - 1]!;
	if (min === max) return values.map((v) => (v > 0 ? 2 : 0));
	const at = (q: number) => active[Math.min(active.length - 1, Math.floor(q * (active.length - 1)))]!;
	const q1 = at(0.25);
	const q2 = at(0.5);
	const q3 = at(0.75);
	return values.map((v) => {
		if (v <= 0) return 0;
		if (v <= q1) return 1;
		if (v <= q2) return 2;
		if (v <= q3) return 3;
		return 4;
	});
}

function collectJsonl(dir: string, out: string[]): void {
	if (!existsSync(dir)) return;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) collectJsonl(full, out);
		else if (entry.isFile() && entry.name.endsWith(".jsonl")) out.push(full);
	}
}

function isCommitCommand(cmd: string): boolean {
	return /\bgit\s+commit\b/.test(cmd) && !/\b--dry-run\b/.test(cmd);
}

function parseSessionFile(file: string): { project: string | null; chatId: string; days: Record<string, Omit<RawDay, "chats">> } {
	const days: Record<string, Omit<RawDay, "chats">> = {};
	const filesByDay = new Map<string, Set<string>>();
	const resultsByAt = new Map<number, any>();
	const toolCalls = new Map<string, { name: string; args: any }>();
	let project: string | null = null;
	let chatId = file;
	const bucket = (date: string) => {
		let d = days[date];
		if (!d) {
			d = { turns: 0, filesChanged: 0, commits: 0, credits: 0, ms: 0, models: {} };
			days[date] = d;
		}
		return d;
	};
	const addFile = (date: string, rawPath: string) => {
		const p = rawPath.trim();
		if (!p) return;
		let set = filesByDay.get(date);
		if (!set) {
			set = new Set<string>();
			filesByDay.set(date, set);
		}
		set.add(p);
	};
	let raw = "";
	try {
		raw = readFileSync(file, "utf8");
	} catch {
		return { project, chatId, days };
	}
	for (const line of raw.split("\n")) {
		if (!line.trim()) continue;
		let e: any;
		try {
			e = JSON.parse(line);
		} catch {
			continue;
		}
		if (e.type === "session") {
			if (typeof e.cwd === "string") project = resolve(e.cwd);
			if (typeof e.id === "string") chatId = e.id;
			continue;
		}
		if (e.type === "custom" && e.customType === "griphub.result" && e.data?.summary) {
			const at = Number(e.data.at || Date.parse(e.timestamp));
			if (!Number.isFinite(at) || at <= 0) continue;
			// Mesin menulis ulang griphub.result dengan `at` yang sama setelah biaya final tiba; simpan hanya yang terakhir.
			resultsByAt.set(at, e.data.summary);
			continue;
		}
		if (e.type === "custom" && e.customType === "griphub.commit") {
			const at = Number(e.data?.at || Date.parse(e.timestamp));
			if (Number.isFinite(at) && at > 0) bucket(dayWib(at)).commits += 1;
			continue;
		}
		if (e.type === "message" && e.message?.role === "assistant") {
			for (const c of Array.isArray(e.message.content) ? e.message.content : []) {
				if (c?.type === "toolCall" && c.id) {
					toolCalls.set(String(c.id), { name: String(c.name ?? ""), args: c.arguments ?? {} });
				}
			}
			continue;
		}
		if (e.type === "message" && e.message?.role === "toolResult") {
			const call = toolCalls.get(String(e.message.toolCallId ?? ""));
			const name = call?.name || String(e.message.toolName ?? "");
			const ok = e.message.isError !== true;
			const at = Number(e.message.timestamp || Date.parse(e.timestamp));
			if (ok && Number.isFinite(at) && at > 0) {
				const date = dayWib(at);
				if (name === "edit" || name === "write") {
					const path = call?.args?.path ?? call?.args?.file_path ?? call?.args?.filePath ?? e.message.details?.path;
					if (typeof path === "string") addFile(date, path);
				} else if (name === "bash") {
					const cmd = String(call?.args?.command ?? "");
					if (isCommitCommand(cmd)) bucket(date).commits += 1;
				}
			}
			continue;
		}
		if (e.type === "message" && e.message?.role === "bashExecution") {
			const cmd = String(e.message.command ?? "");
			if (isCommitCommand(cmd) && !e.message.exitCode && !e.message.cancelled) {
				const at = Number(e.message.timestamp || Date.parse(e.timestamp));
				if (Number.isFinite(at) && at > 0) bucket(dayWib(at)).commits += 1;
			}
		}
	}
	for (const [at, s] of resultsByAt) {
		// Giliran yang gagal sebelum menjawab tidak dihitung.
		if (s.unsent || (!s.requests && s.error)) continue;
		const d = bucket(dayWib(at));
		d.turns += 1;
		d.credits += Math.max(0, Number(s.credits) || 0);
		d.ms += Math.max(0, Number(s.ms) || 0);
		for (const m of Array.isArray(s.models) ? s.models : []) {
			const name = String(m);
			d.models[name] = (d.models[name] ?? 0) + 1;
		}
	}
	for (const [date, set] of filesByDay) {
		bucket(date).filesChanged = set.size;
	}
	return { project, chatId, days };
}

function loadCache(file: string): ActivityCache {
	try {
		const raw = JSON.parse(readFileSync(file, "utf8"));
		if (raw?.version === 2 && raw.files && typeof raw.files === "object") return raw as ActivityCache;
	} catch {}
	return { version: 2, files: {} };
}

export interface ActivityOptions {
	dir?: string;
	by?: ActivityMetric;
	project?: string | null;
	numDays?: number;
	now?: number;
	useCache?: boolean;
}

export function computeActivity(o: ActivityOptions = {}): ActivityReport {
	const dir = resolve(o.dir ?? dataDir());
	const by: ActivityMetric = o.by ?? "turns";
	const projectFilter = o.project ? resolve(o.project) : null;
	const numDays = Math.max(7, Math.min(366, Math.round(o.numDays ?? 365)));
	const today = dayWib(o.now ?? Date.now());
	const cacheFile = join(dir, "cache", "aktivitas.json");
	const cache = o.useCache === false ? { version: 2 as const, files: {} } : loadCache(cacheFile);
	let dirty = false;

	const jsonls: string[] = [];
	collectJsonl(join(dir, "agent", "sessions"), jsonls);
	collectJsonl(join(dir, "server", "chat"), jsonls);
	const seen = new Set(jsonls);
	for (const key of Object.keys(cache.files)) {
		if (!seen.has(key)) {
			delete cache.files[key];
			dirty = true;
		}
	}

	const agg = new Map<string, RawDay>();
	for (const file of jsonls) {
		let st: { mtimeMs: number; size: number };
		try {
			st = statSync(file);
		} catch {
			continue;
		}
		let parsed = cache.files[file];
		if (!parsed || parsed.mtimeMs !== st.mtimeMs || parsed.size !== st.size) {
			const fresh = parseSessionFile(file);
			parsed = { mtimeMs: st.mtimeMs, size: st.size, ...fresh };
			cache.files[file] = parsed;
			dirty = true;
		}
		if (projectFilter && parsed.project !== projectFilter) continue;
		for (const [date, d] of Object.entries(parsed.days)) {
			let cur = agg.get(date);
			if (!cur) {
				cur = { turns: 0, chats: [], filesChanged: 0, commits: 0, credits: 0, ms: 0, models: {} };
				agg.set(date, cur);
			}
			cur.turns += d.turns;
			if (!cur.chats.includes(parsed.chatId) && d.turns > 0) cur.chats.push(parsed.chatId);
			cur.filesChanged += d.filesChanged;
			cur.commits += d.commits;
			cur.credits += d.credits;
			cur.ms += d.ms;
			for (const [m, count] of Object.entries(d.models)) cur.models[m] = (cur.models[m] ?? 0) + count;
		}
	}

	if (dirty && o.useCache !== false) {
		try {
			atomicWrite(cacheFile, `${JSON.stringify(cache)}\n`, 0o600);
		} catch {}
	}

	const dates: string[] = [];
	for (let i = numDays - 1; i >= 0; i--) dates.push(shiftDay(today, -i));
	const base = dates.map((date) => {
		const d = agg.get(date);
		const topModel = d ? (Object.entries(d.models).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) : null;
		return {
			date,
			turns: d?.turns ?? 0,
			chats: d?.chats.length ?? 0,
			filesChanged: d?.filesChanged ?? 0,
			commits: d?.commits ?? 0,
			credits: d ? Math.round(d.credits * 10_000) / 10_000 : 0,
			ms: d?.ms ?? 0,
			topModel,
		};
	});
	const vals = base.map((d) => metricValue(d, by));
	const levels = quartileLevels(vals);
	const days: ActivityDay[] = base.map((d, i) => ({ ...d, level: levels[i]! }));

	const thisMon = mondayOf(today);
	const lastMon = shiftDay(thisMon, -7);
	let total = 0;
	let thisWeek = 0;
	let lastWeek = 0;
	let busiestDay: { date: string; value: number } | null = null;
	for (let i = 0; i < days.length; i++) {
		const d = days[i]!;
		const v = vals[i]!;
		total += v;
		if (d.date >= thisMon && d.date <= today) thisWeek += v;
		else if (d.date >= lastMon && d.date < thisMon) lastWeek += v;
		if (v > 0 && (!busiestDay || v > busiestDay.value)) busiestDay = { date: d.date, value: v };
	}

	return {
		by,
		project: projectFilter,
		today,
		total: Math.round(total * 10_000) / 10_000,
		thisWeek: Math.round(thisWeek * 10_000) / 10_000,
		lastWeek: Math.round(lastWeek * 10_000) / 10_000,
		weekDelta: Math.round((thisWeek - lastWeek) * 10_000) / 10_000,
		busiestDay,
		days,
	};
}

/** Jumlah hari tanpa giliran sampai hari ini (0 = aktif hari ini, 1 = kemarin masih, dst). */
export function idleDays(today = dayWib(Date.now()), dir = dataDir()): number | null {
	const r = computeActivity({ dir, by: "turns", numDays: 30 });
	for (let i = r.days.length - 1; i >= 0; i--) {
		if (r.days[i]!.turns > 0) return r.days.length - 1 - i;
	}
	return null;
}
