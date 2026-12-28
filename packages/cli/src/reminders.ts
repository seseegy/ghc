/**
 * Pengingat yang dibuat sendiri: "ingatkan aku besok jam 9 cek PR". Hanya kalimat dan waktunya; tidak ada giliran agent
 * dan tidak memakai kredit. Disimpan di server, dan HP yang membunyikannya, juga selagi tidak tersambung.
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { CLOCK, isObject, nextOf, plainText, readStore, type StoreSpec, updateStore, type When, wibDay, WIB_MS } from "@griphub-code/core";

export const MAX_REMINDERS = 50;
/** Yang sekali jalan disimpan selama ini sesudah waktunya, supaya HP yang lama tidak tersambung tetap mengabarkannya. */
export const KEEP_MS = 7 * 86_400_000;
const FARTHEST = 366 * 86_400_000;
export const MAX_REMINDER_TEXT = 200;

export interface Reminder {
	id: string;
	text: string;
	/** Chat yang dibuka bila ditekan. */
	chat: string | null;
	when: When;
	by: "you" | "agent";
	made: number;
}

export type ReminderProblem = "no_text" | "bad_when" | "past" | "far" | "many" | "gone";
export class ReminderError extends Error {
	readonly why: ReminderProblem;
	constructor(why: ReminderProblem) {
		super(why);
		this.why = why;
	}
}

const isReminder = (v: unknown): v is Reminder => {
	const r = v as Reminder;
	return isObject(v) && typeof r.id === "string" && typeof r.text === "string" && isObject(r.when) && (r.when.kind === "once" ? Number.isFinite(r.when.at) : ["daily", "workdays", "weekly"].includes((r.when as When).kind) && CLOCK.test((r.when as { time: string }).time));
};
const store = (root: string): StoreSpec<Reminder[]> => ({ file: join(root, "server", "pengingat.json"), version: 1, empty: () => [], valid: (v) => Array.isArray(v) });
const current = (all: Reminder[], now: number) => all.filter((r) => isReminder(r) && (r.when.kind !== "once" || r.when.at > now - KEEP_MS));

export const listReminders = (root: string, now = Date.now()): Reminder[] => current(readStore(store(root)), now);

export interface ReminderDraft {
	text: string;
	chat?: string | undefined;
	when: { kind: When["kind"]; at?: number | undefined; time?: string | undefined; day?: number | undefined };
}

/** Melempar [ReminderError] bila tidak bisa dibunyikan nanti. */
export function readReminder(d: ReminderDraft, now: number): Pick<Reminder, "text" | "chat" | "when"> {
	const text = [...plainText(d.text).replace(/\s+/g, " ").trim()].slice(0, MAX_REMINDER_TEXT).join("").trim();
	if (!text) throw new ReminderError("no_text");
	const { kind, at, time, day } = d.when;
	let when: When;
	if (kind === "once") {
		if (typeof at !== "number" || !Number.isFinite(at)) throw new ReminderError("bad_when");
		if (at <= now) throw new ReminderError("past");
		if (at > now + FARTHEST) throw new ReminderError("far");
		when = { kind, at: Math.floor(at / 1_000) * 1_000 };
	} else {
		if (typeof time !== "string" || !CLOCK.test(time)) throw new ReminderError("bad_when");
		if (kind === "weekly" && !(Number.isInteger(day) && day! >= 0 && day! <= 6)) throw new ReminderError("bad_when");
		when = kind === "weekly" ? { kind, time, day: day! } : { kind, time };
	}
	return { text, chat: d.chat ?? null, when };
}

export async function saveReminder(root: string, d: ReminderDraft, by: Reminder["by"], id?: string, now = Date.now()): Promise<Reminder> {
	const read = readReminder(d, now);
	let made!: Reminder;
	await updateStore(store(root), (all) => {
		const have = current(all, now);
		const old = have.find((r) => r.id === id);
		if (id !== undefined && !old) throw new ReminderError("gone");
		if (!old && have.filter((r) => nextOf(r.when, now) !== null).length >= MAX_REMINDERS) throw new ReminderError("many");
		made = { id: old?.id ?? `r_${randomBytes(6).toString("hex")}`, ...read, by: old?.by ?? by, made: old?.made ?? now };
		return old ? have.map((r) => (r === old ? made : r)) : [...have, made];
	});
	return made;
}

export async function removeReminder(root: string, id: string): Promise<void> {
	await updateStore(store(root), (all) => all.filter((r) => r.id !== id));
}

/** `2026-12-29 09:00` menurut WIB, seperti yang ditulis agent. */
export function wibTime(text: string): number | null {
	const m = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
	if (!m) return null;
	const at = Date.parse(`${m[1]}T${m[2]}:${m[3]}:00Z`) - WIB_MS;
	// 31 Februari bukan 3 Maret.
	return Number.isFinite(at) && wibDay(at) === m[1] ? at : null;
}
export const showWib = (at: number): string => new Date(at + WIB_MS).toISOString().slice(0, 16).replace("T", " ");
