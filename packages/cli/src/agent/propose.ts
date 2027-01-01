/**
 * Otomasi yang diusulkan agent. Agent hanya menyusun; yang menyalakannya selalu pengguna, lewat kartu, di mode apa pun.
 * Bypass tidak pernah bisa diusulkan, dan setiap perintah yang akan jalan sendiri tampil utuh di kartunya.
 */

import { timesPerDay } from "@griphub-code/core";
import { type CheckOn, type Draft, type Listing, readAt, readDays, readEvery, readTimes, type Row } from "../schedule.ts";

export interface ProposeCall {
	name: string;
	task: string;
	repeat: string;
	at: string;
	days: string;
	every: string;
	command: string;
	on: string;
	agent: string;
	credits: number;
	perDay: number;
	readOnly: boolean;
	allow: string[];
}

/** Yang dibaca pengguna di kartu: persis seperti akan tersimpan, sudah diperiksa layanannya. */
export interface Proposal {
	row: Row;
	custom: boolean;
	/** Kredit terbanyak dalam sehari, atau sekali jalan untuk yang sekali. Null: tanpa kredit. */
	most: number | null;
}

/** `edit`: pengguna ingin diubah dulu, dengan arahannya. */
export type ProposalAnswer = { do: "yes" } | { do: "no" } | { do: "edit"; note: string };

/** Untuk selang tanpa batas yang disebut agent; sama dengan usulan di kartu pengguna. */
const DAY_TIMES = 3;

/** Bentuk yang sama dengan yang diketik pengguna, atau kalimat untuk agent. Yang selebihnya diperiksa layanan. */
export function draftOf(c: ProposeCall, base: Pick<Listing, "credits" | "minutes" | "custom">, now: number): Omit<Draft, "folder"> | string {
	const [task, command] = [c.task.trim(), c.command.trim()];
	if (!task && !command) return "give a task for the agent, or a command to run without one.";
	const when =
		c.repeat === "once" ? ((at) => (at === null ? null : { kind: "once" as const, at }))(readAt(c.at, now))
		: c.repeat === "every" ? readEvery(c.every, undefined, c.days || undefined)
		: c.repeat === "daily" || c.repeat === "workdays" ? readTimes(c.at, c.repeat)
		: c.repeat === "weekly" ? ((days) => days && readTimes(c.at, days))(readDays(c.days))
		: null;
	if (!when) {
		const need = c.repeat === "once" ? 'at as "YYYY-MM-DD HH:MM"' : c.repeat === "every" ? 'every as "30m", "2h" or "30m 08:00-22:00", from 5 minutes to 24 hours' : c.repeat === "weekly" ? 'days as "monday,thursday" and at as "07:00"' : 'repeat as once, daily, workdays, weekly or every, and at as "07:00" or "07:00,18:00"';
		return `the time could not be read. Write ${need}, in WIB.`;
	}
	const usual = task ? "failed" : "always";
	const on = (["failed", "ok", "changed", "always"] as const).find((x) => x === c.on) ?? usual;
	if (command && (task ? on === "always" : on === "ok")) return task ? "with a task, on must be failed, ok or changed; leave command out to always run the task." : "without a task, on must be failed, changed or always.";
	const credits = c.credits > 0 ? c.credits : base.credits;
	const perDay = when.kind === "once" || !task ? 0 : c.perDay > 0 ? c.perDay : when.kind === "every" && !base.custom ? credits * DAY_TIMES : 0;
	return {
		text: task || command, when, credits, minutes: base.minutes, perm: c.readOnly ? "read" : "ask", allow: task ? c.allow : [], branch: false,
		// Usulan agent tidak ditunggui siapa pun, juga yang sekali: yang butuh izin dilewati lalu dilaporkan.
		need: "deny",
		...(c.name.trim() && { name: c.name.trim() }), ...(command && { check: { command, on: on as CheckOn, approved: true as const } }), ...(!task && { only: true as const }), ...(perDay && { perDay }), ...(task && c.agent.trim() && { agent: c.agent.trim().toLowerCase() }),
	};
}

export function proposal(row: Row, custom: boolean): Proposal {
	const all = row.credits * (row.when.kind === "once" ? 1 : timesPerDay(row.when));
	return { row, custom, most: custom || row.only ? null : row.perDay ? Math.min(row.perDay, all) : all };
}
