/**
 * Simpanan dan penghitung waktu pesan terjadwal ke agent (`~/.griphub-code/server/jadwal.json`).
 *
 * Mendukung "kirim nanti" (sekali jalan) dan "rutin" (harian, hari kerja, mingguan) dalam WIB (UTC+7).
 * - Batas kredit wajib per jadwal (`maxCredits` atau `maxTurns` untuk endpoint khusus).
 * - Tidak pernah mewarisi Bypass dari setelan chat.
 * - Server mati saat jadwal tiba: kirim nanti dijalankan sekali saat hidup; rutin dilewati ke jadwal berikutnya.
 * - Tiga kegagalan berturut-turut menjeda jadwal sendiri.
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite, dataDir } from "@griphub-code/core";

export type ScheduleKind = "once" | "daily" | "weekdays" | "weekly";
export type ScheduleMode = "ask_risky" | "ask_all" | "read_only" | "bypass";

export interface ScheduleItem {
	id: string;
	name: string;
	message: string;
	/** Id chat tujuan; null berarti buat chat baru di `folder`. */
	chat: string | null;
	folder: string;
	kind: ScheduleKind;
	/** Untuk `once`: timestamp epoch ms. */
	runAt?: number;
	/** Untuk rutin: jam & menit WIB (`0..23`, `0..59`). */
	hour?: number;
	minute?: number;
	/** Untuk `weekly`: hari dalam minggu (1=Senin .. 7=Minggu). */
	weekday?: number;
	/** Batas kredit wajib (atau 0 hanya bila `maxTurns` terisi di endpoint khusus). */
	maxCredits: number;
	maxTurns?: number;
	mode: ScheduleMode;
	branch?: boolean;
	paused: boolean;
	pausedReason?: "user" | "failures";
	/** Khusus jadwal `once`: benar bila sudah selesai berjalan berhasil dan tidak boleh di-resume lagi. */
	done?: boolean;
	/** Waktu mulai menunggu hasil eksekusi dari proses chat; mencegah jalan dobel (juga setelah restart). */
	runningSince?: number;
	failures: number;
	lastRunAt?: number;
	lastError?: string;
	nextRunAt: number | null;
	createdAt: number;
}

const WIB_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
export const MAX_FAILURES = 3;

export function jadwalFile(dir = dataDir()): string {
	return join(dir, "server", "jadwal.json");
}

/** Menghitung waktu jalan berikutnya dalam epoch ms berdasarkan WIB (UTC+7). */
export function computeNextRun(
	s: Pick<ScheduleItem, "kind" | "runAt" | "hour" | "minute" | "weekday" | "paused" | "done">,
	now = Date.now(),
): number | null {
	if (s.paused || s.done) return null;
	if (s.kind === "once") {
		if (!s.runAt || !Number.isFinite(s.runAt)) return null;
		return s.runAt;
	}
	const hour = Math.max(0, Math.min(23, Math.floor(s.hour ?? 7)));
	const minute = Math.max(0, Math.min(59, Math.floor(s.minute ?? 0)));
	const targetDay = Math.max(1, Math.min(7, Math.floor(s.weekday ?? 1))); // 1=Mon..7=Sun

	// Hitung tanggal WIB saat ini.
	const wibNow = new Date(now + WIB_MS);
	const baseUtcMidnightWib = Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate()) - WIB_MS;

	for (let offset = 0; offset <= 14; offset++) {
		const cand = baseUtcMidnightWib + offset * DAY_MS + hour * 3_600_000 + minute * 60_000;
		if (cand <= now) continue;
		const wibDay = new Date(cand + WIB_MS).getUTCDay(); // 0=Sun..6=Sat
		const iso = wibDay === 0 ? 7 : wibDay;
		if (s.kind === "daily") return cand;
		if (s.kind === "weekdays" && iso >= 1 && iso <= 5) return cand;
		if (s.kind === "weekly" && iso === targetDay) return cand;
	}
	return null;
}

export class JadwalStore {
	readonly file: string;
	private items: ScheduleItem[] = [];

	constructor(file = jadwalFile()) {
		this.file = file;
		this.load();
	}

	private load(): void {
		if (!existsSync(this.file)) {
			this.items = [];
			return;
		}
		try {
			const raw = JSON.parse(readFileSync(this.file, "utf8"));
			if (raw?.version === 1 && Array.isArray(raw.items)) this.items = raw.items as ScheduleItem[];
			else this.items = [];
		} catch {
			this.items = [];
		}
	}

	private save(): void {
		atomicWrite(this.file, `${JSON.stringify({ version: 1, items: this.items }, null, 2)}\n`, 0o600);
	}

	list(chat?: string | null): ScheduleItem[] {
		return chat === undefined ? [...this.items] : this.items.filter((x) => x.chat === chat);
	}

	get(id: string): ScheduleItem | undefined {
		return this.items.find((x) => x.id === id);
	}

	add(input: Omit<ScheduleItem, "id" | "paused" | "pausedReason" | "done" | "runningSince" | "failures" | "nextRunAt" | "createdAt">, now = Date.now()): ScheduleItem {
		if (!input.message.trim()) throw new Error("message is required");
		if (input.maxCredits <= 0 && !(input.maxTurns && input.maxTurns > 0)) {
			throw new Error("maxCredits (or maxTurns) is required for scheduled messages");
		}
		const mode: ScheduleMode = input.mode === "bypass" || input.mode === "ask_all" || input.mode === "read_only" ? input.mode : "ask_risky";
		const item: ScheduleItem = {
			...input,
			id: `sch_${randomBytes(4).toString("hex")}`,
			name: input.name.trim().slice(0, 80) || input.message.trim().slice(0, 40),
			message: input.message.trim(),
			mode,
			paused: false,
			failures: 0,
			createdAt: now,
			nextRunAt: null,
		};
		item.nextRunAt = computeNextRun(item, now);
		this.items.push(item);
		this.save();
		return item;
	}

	pause(id: string, reason: "user" | "failures" = "user"): ScheduleItem | null {
		const item = this.get(id);
		if (!item) return null;
		item.paused = true;
		item.pausedReason = reason;
		item.nextRunAt = null;
		this.save();
		return item;
	}

	resume(id: string, now = Date.now()): ScheduleItem | null {
		const item = this.get(id);
		if (!item) return null;
		if (item.kind === "once" && item.done) {
			throw new Error("already_done: completed one-time schedule cannot be resumed");
		}
		item.paused = false;
		delete item.pausedReason;
		delete item.runningSince;
		item.failures = 0;
		item.nextRunAt = computeNextRun(item, now);
		this.save();
		return item;
	}

	remove(id: string): boolean {
		const before = this.items.length;
		this.items = this.items.filter((x) => x.id !== id);
		if (this.items.length !== before) {
			this.save();
			return true;
		}
		return false;
	}

	/** Menandai jadwal sedang menunggu hasil eksekusi agar tidak dijalankan dobel. */
	markPending(id: string, now = Date.now()): ScheduleItem | null {
		const item = this.get(id);
		if (!item) return null;
		item.runningSince = now;
		this.save();
		return item;
	}

	/**
	 * Mengambil jadwal yang sudah waktunya berjalan.
	 * - Yang masih menunggu hasil (`runningSince`) dilewati agar tidak dobel.
	 * - `once`: dijalankan tepat sekali walau terlambat (server sempat mati).
	 * - rutin yang terlambat > 5 menit: dilewati ke jadwal berikutnya tanpa dijalankan berulang.
	 */
	due(now = Date.now()): { run: ScheduleItem[]; skipped: ScheduleItem[] } {
		const run: ScheduleItem[] = [];
		const skipped: ScheduleItem[] = [];
		let dirty = false;
		for (const item of this.items) {
			if (item.paused || item.done || item.runningSince !== undefined || item.nextRunAt === null || item.nextRunAt > now) continue;
			if (item.kind === "once") {
				run.push(item);
			} else if (now - item.nextRunAt > 5 * 60_000) {
				item.nextRunAt = computeNextRun(item, now);
				skipped.push(item);
				dirty = true;
			} else {
				run.push(item);
			}
		}
		if (dirty) this.save();
		return { run, skipped };
	}

	/** Mencatat hasil satu eksekusi; 3 kegagalan berturut-turut menjeda jadwal sendiri. */
	markRun(id: string, ok: boolean, error?: string, now = Date.now()): ScheduleItem | null {
		const item = this.get(id);
		if (!item) return null;
		delete item.runningSince;
		item.lastRunAt = now;
		if (ok) {
			item.failures = 0;
			delete item.lastError;
		} else {
			item.failures += 1;
			item.lastError = error?.slice(0, 500) ?? "failed";
			if (item.failures >= MAX_FAILURES) {
				item.paused = true;
				item.pausedReason = "failures";
				item.nextRunAt = null;
				this.save();
				return item;
			}
		}
		if (item.kind === "once") {
			if (ok) {
				item.done = true;
				item.paused = false;
				delete item.pausedReason;
			} else {
				item.paused = true;
				item.pausedReason = "failures";
			}
			item.nextRunAt = null;
		} else {
			item.nextRunAt = computeNextRun(item, now);
		}
		this.save();
		return item;
	}
}
