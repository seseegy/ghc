/**
 * Perintah `griphub schedule list | add | pause | resume | remove [--json]`.
 */

import { resolve } from "node:path";
import { JadwalStore, type ScheduleKind, type ScheduleMode } from "@griphub-code/server";
import { type Lang } from "./text.ts";

const HELP_ID = `Pemakaian:
  griphub schedule list [--json]
  griphub schedule add --message "<pesan>" (--at <ISO|jam> | --every daily|weekdays|weekly --time HH:MM [--weekday 1-7]) --max-credits <n> [--name "<nama>"] [--folder <path>] [--mode ask_risky|ask_all|read_only|bypass] [--branch] [--json]
  griphub schedule pause <id>
  griphub schedule resume <id>
  griphub schedule remove <id>`;

const HELP_EN = `Usage:
  griphub schedule list [--json]
  griphub schedule add --message "<message>" (--at <ISO|time> | --every daily|weekdays|weekly --time HH:MM [--weekday 1-7]) --max-credits <n> [--name "<name>"] [--folder <path>] [--mode ask_risky|ask_all|read_only|bypass] [--branch] [--json]
  griphub schedule pause <id>
  griphub schedule resume <id>
  griphub schedule remove <id>`;

function valueOf(argv: string[], flag: string): string | undefined {
	const i = argv.indexOf(flag);
	if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
	const pref = `${flag}=`;
	return argv.find((a) => a.startsWith(pref))?.slice(pref.length);
}

function formatWib(ms: number | null): string {
	if (!ms) return "-";
	return new Intl.DateTimeFormat("id-ID", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "Asia/Jakarta",
	}).format(new Date(ms)) + " WIB";
}

export async function scheduleCommand(argv: string[], lang: Lang): Promise<number> {
	const action = argv[0];
	const json = argv.includes("--json");
	if (!action || action === "--help" || action === "-h") {
		console.log(lang === "id" ? HELP_ID : HELP_EN);
		return 0;
	}
	const store = new JadwalStore();

	if (action === "list") {
		const items = store.list();
		if (json) {
			console.log(JSON.stringify(items));
			return 0;
		}
		if (!items.length) {
			console.log(lang === "id" ? "Belum ada jadwal." : "No scheduled messages.");
			return 0;
		}
		for (const x of items) {
			const state = x.done
				? (lang === "id" ? "selesai" : "done")
				: x.paused
					? (lang === "id" ? `jeda${x.pausedReason === "failures" ? " (gagal 3×)" : ""}` : `paused${x.pausedReason === "failures" ? " (3 fails)" : ""}`)
					: formatWib(x.nextRunAt);
			console.log(`${x.id}  ${x.name}  [${x.kind} · ${x.maxCredits} kr · ${x.mode}]  ${state}`);
		}
		return 0;
	}

	if (action === "add") {
		const message = valueOf(argv, "--message") ?? "";
		const every = valueOf(argv, "--every") as ScheduleKind | undefined;
		const atRaw = valueOf(argv, "--at");
		const timeRaw = valueOf(argv, "--time") ?? "07:00";
		const [hh, mm] = timeRaw.split(":").map((x) => Number.parseInt(x, 10));
		const maxCredits = Number(valueOf(argv, "--max-credits") ?? "0");
		const maxTurns = Number(valueOf(argv, "--max-turns") ?? "0");
		const mode = (valueOf(argv, "--mode") ?? "ask_risky") as ScheduleMode;
		const kind: ScheduleKind = every && ["daily", "weekdays", "weekly"].includes(every) ? every : "once";
		let runAt: number | undefined;
		if (kind === "once") {
			if (!atRaw) {
				console.error(lang === "id" ? "Isi --at <waktu> atau --every daily|weekdays|weekly." : "Provide --at <time> or --every daily|weekdays|weekly.");
				return 2;
			}
			const parsed = Date.parse(atRaw);
			if (!Number.isFinite(parsed)) {
				console.error(lang === "id" ? "Format --at tidak valid (pakai ISO 8601)." : "Invalid --at format (use ISO 8601).");
				return 2;
			}
			runAt = parsed;
		}
		try {
			const item = store.add({
				name: valueOf(argv, "--name") ?? "",
				message,
				chat: valueOf(argv, "--chat") ?? null,
				folder: resolve(valueOf(argv, "--folder") ?? process.cwd()),
				kind,
				...(runAt !== undefined && { runAt }),
				hour: Number.isFinite(hh) ? hh : 7,
				minute: Number.isFinite(mm) ? mm : 0,
				...(valueOf(argv, "--weekday") && { weekday: Number(valueOf(argv, "--weekday")) }),
				maxCredits: Number.isFinite(maxCredits) ? maxCredits : 0,
				...(maxTurns > 0 && { maxTurns }),
				mode,
				...(argv.includes("--branch") && { branch: true }),
			});
			if (json) console.log(JSON.stringify(item));
			else console.log(lang === "id" ? `Jadwal dibuat: ${item.id} (${formatWib(item.nextRunAt)}).` : `Schedule created: ${item.id} (${formatWib(item.nextRunAt)}).`);
			return 0;
		} catch (e) {
			console.error((e as Error).message);
			return 2;
		}
	}

	const id = argv[1];
	if (!id) {
		console.error(lang === "id" ? HELP_ID : HELP_EN);
		return 2;
	}
	if (action === "pause") {
		const r = store.pause(id);
		if (!r) {
			console.error(lang === "id" ? `Jadwal tidak ditemukan: ${id}` : `Schedule not found: ${id}`);
			return 1;
		}
		if (json) console.log(JSON.stringify(r));
		else console.log(lang === "id" ? `Dijeda: ${id}` : `Paused: ${id}`);
		return 0;
	}
	if (action === "resume") {
		let r;
		try {
			r = store.resume(id);
		} catch (e) {
			console.error(lang === "id" ? `Tidak bisa dilanjutkan: ${(e as Error).message}` : `Cannot resume: ${(e as Error).message}`);
			return 1;
		}
		if (!r) {
			console.error(lang === "id" ? `Jadwal tidak ditemukan: ${id}` : `Schedule not found: ${id}`);
			return 1;
		}
		if (json) console.log(JSON.stringify(r));
		else console.log(lang === "id" ? `Dilanjutkan: ${id} (${formatWib(r.nextRunAt)})` : `Resumed: ${id} (${formatWib(r.nextRunAt)})`);
		return 0;
	}
	if (action === "remove") {
		const ok = store.remove(id);
		if (!ok) {
			console.error(lang === "id" ? `Jadwal tidak ditemukan: ${id}` : `Schedule not found: ${id}`);
			return 1;
		}
		if (json) console.log(JSON.stringify({ removed: id }));
		else console.log(lang === "id" ? `Dihapus: ${id}` : `Removed: ${id}`);
		return 0;
	}
	console.error(lang === "id" ? HELP_ID : HELP_EN);
	return 2;
}
