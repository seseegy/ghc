/** `/automation`: menjadwalkan pesan dari dalam chat, dan mengurus otomasi yang ada. */

import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type Rhythm, wibDay } from "@griphub-code/core";
import type { TermsPerm } from "../agent/terms.ts";
import { plain } from "../format.ts";
import { visible } from "../policy-check.ts";
import { agentText, atText, type CheckOn, checkText, type Draft, historyLines, limitText, type Listing, readAt, readEvery, readTimes, type Row, type RunRow, runText, SCHEDULE, schedules, stateText, whenText } from "../schedule.ts";
import type { App } from "./app.ts";

const HOUR = 3_600_000;
const ANSWERS = [null, 5, 15, 30, 60] as const;

async function askWhen(app: App): Promise<Rhythm | null> {
	const t = SCHEDULE[app.lang].ui;
	const now = Date.now();
	const today = (time: string, add = 0) => Date.parse(`${wibDay(now + add * 24 * HOUR)}T${time}:00+07:00`);
	const once = (at: number): Rhythm => ({ kind: "once", at });
	const limit = app.engine.budget.limit("daily");
	const pick = await app.card<Rhythm | "pick" | "daily" | "workdays" | "weekly" | "every">({
		title: t.whenTitle,
		options: [
			{ label: t.hour, value: once(now + HOUR) },
			...(today("22:00") > now ? [{ label: t.tonight, value: once(today("22:00")) }] : []),
			{ label: t.morning, value: once(today("07:00", 1)) },
			// Satu-satunya pemulihan yang diketahui pasti: batas harian mulai lagi di tengah malam WIB.
			...(limit > 0 && !app.s.isCustom() ? [{ label: t.reset, value: once(today("00:05", 1)) }] : []),
			{ label: t.pick, value: "pick" }, { label: t.daily, value: "daily" }, { label: t.workdays, value: "workdays" }, { label: t.weekly, value: "weekly" }, { label: t.every, value: "every" },
		],
	});
	if (!pick) return null;
	if (typeof pick === "object") return pick;
	const bad = (v: string) => SCHEDULE[app.lang].badWhen(visible(v));
	if (pick === "pick") {
		const v = await app.ask({ title: t.askAt, placeholder: `${wibDay(now + 24 * HOUR)} 07:00`, check: (x) => ((readAt(x, Date.now()) ?? 0) > Date.now() ? null : bad(x)) });
		return v ? once(readAt(v, Date.now())!) : null;
	}
	if (pick === "every") {
		const v = await app.ask({ title: t.askEvery, body: (w) => wrapTextWithAnsi(t.everyBody, w), placeholder: "30m", check: (x) => (readEvery(x) ? null : bad(x)) });
		return v ? readEvery(v) : null;
	}
	const days = SCHEDULE[app.lang].days;
	const day = pick === "weekly" ? await app.card<number>({ title: t.day, options: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ label: days[d]!, value: d })) }) : 0;
	if (day === null) return null;
	const v = await app.ask({ title: t.askTime, placeholder: "02:00", check: (x) => (readTimes(x, "daily") ? null : bad(x)) });
	return v ? readTimes(v, pick === "weekly" ? [day] : pick) : null;
}

/** Perintahnya selalu ditampilkan sekali lagi sebelum boleh jalan tanpa ditanya. */
async function approved(app: App, command: string, again = false): Promise<boolean> {
	const t = SCHEDULE[app.lang].ui;
	return (await app.card<boolean>({
		title: t.approveTitle, careful: true, armMs: 300, body: (w, s) => [...wrapTextWithAnsi(visible(command), w), "", ...wrapTextWithAnsi(s.dim(t.approveBody), w)],
		options: [{ label: again ? t.approveAgain : t.approveYes, value: true }, { label: t.bypassNo, value: false }],
	})) === true;
}

async function askCommand(app: App, initial = ""): Promise<string | null> {
	const command = (await app.ask({ title: SCHEDULE[app.lang].ui.askCommand, placeholder: "npm test", ...(initial && { initial }) }))?.trim();
	return command && (await approved(app, command)) ? command : null;
}

/** Perintah saja: tanpa agent, jadi tanpa batas kredit dan izin. */
async function makeCommand(app: App, l: Listing): Promise<void> {
	const t = SCHEDULE[app.lang];
	const command = await askCommand(app);
	if (!command) return;
	const when = await askWhen(app);
	if (!when) return;
	const on = await app.card<CheckOn>({ title: t.ui.tellRow, options: (["failed", "changed", "always"] as const).map((x) => ({ label: t.ui.tells[x], value: x })) });
	if (!on) return;
	const r = await schedules({ save: { text: command, when, check: { command, on, approved: true }, only: true, folder: app.project, credits: l.credits, minutes: l.minutes, perm: "ask", allow: [], branch: false } satisfies Draft }, app.lang);
	if (!r?.ok) return app.note(r?.text ?? t.off, "warn");
	app.note(t.added(visible(r.data.name), whenText(r.data.when, app.lang)), "ok");
}

async function askPerm(app: App, l: Listing): Promise<TermsPerm | null> {
	const t = SCHEDULE[app.lang];
	const p = await app.card<TermsPerm>({ title: t.ui.row.perm, below: true, options: (["ask", "read", ...(l.bypass ? ["bypass" as const] : [])] as const).map((x) => ({ label: t.perm[x], detail: t.ui.permNote[x], value: x })) });
	if (p !== "bypass") return p;
	const sure = await app.card<boolean>({ title: t.ui.bypassTitle, tone: "bad", careful: true, armMs: 300, body: (w) => wrapTextWithAnsi(t.bypass, w), options: [{ label: t.ui.bypassNo, value: false }, { label: t.ui.bypassYes, value: true }] });
	return sure ? "bypass" : null;
}

async function make(app: App, l: Listing, given: string): Promise<void> {
	const t = SCHEDULE[app.lang];
	const text = given || (await app.ask({ title: t.ui.text, placeholder: t.ui.textHint }));
	if (!text) return;
	const key = app.s.key();
	if (key && text.includes(key)) return app.say(app.t.ui.keyInMessage, 8_000);
	const when = await askWhen(app);
	if (!when) return;
	const session = app.engine.prompts().length ? app.engine.session.sessionManager.getSessionId() : null;
	// Rutin ke chat baru, supaya konteksnya tidak menumpuk setiap hari.
	const d: Draft & { here: boolean; wait: (typeof ANSWERS)[number] } = { text, when, credits: l.credits, minutes: l.minutes, perm: "ask", need: when.kind === "once" ? "wait" : "deny", allow: [], branch: false, here: session !== null && when.kind === "once", wait: null };
	// Selang wajib punya batas sehari; tiga kali jalan cukup sebagai usulan pertama.
	const often = () => {
		if (d.when.kind === "every" && !d.perDay) d.perDay = d.credits * 3;
	};
	often();
	let at = 0;
	for (;;) {
		type Key = "save" | "check" | "when" | "target" | "limit" | "day" | "perm" | "need" | "agent" | "branch" | "answer";
		const rows: { label: string; detail?: string; value: Key }[] = [
			{ label: t.ui.save, value: "save" },
			{ label: t.ui.row.when, detail: whenText(d.when, app.lang), value: "when" },
			{ label: t.ui.row.target, detail: d.here ? `${t.ui.here}: ${t.ui.hereNote}` : t.ui.fresh, value: "target" },
			{ label: t.ui.row.agent, detail: d.agent ? (app.engine.kinds().find((k) => k.id === d.agent)?.name ?? d.agent) : t.ui.main, value: "agent" },
			{ label: t.ui.row.limit, detail: limitText({ credits: d.credits, minutes: d.minutes }, l.custom, app.lang), value: "limit" },
			...(d.when.kind === "once" || l.custom ? [] : [{ label: t.ui.row.perDay, detail: d.perDay ? t.credits(plain(d.perDay, app.lang)) : t.ui.noDay, value: "day" as const }]),
			{ label: t.ui.row.check, detail: d.check ? `${t.ui.checks[d.check.on as "ok"]}: ${visible(d.check.command)}` : t.ui.checks.none, value: "check" },
			{ label: t.ui.row.perm, detail: `${t.perm[d.perm]}: ${t.ui.permNote[d.perm]}`, value: "perm" },
			...(d.perm === "bypass" ? [] : [{ label: t.ui.row.need, detail: t.ui.needs[d.need!], value: "need" as const }]),
			{ label: t.ui.row.branch, detail: d.branch ? t.ui.yes : t.ui.no, value: "branch" },
			{ label: t.ui.row.answer, detail: d.wait === null ? t.ui.answerWait : t.ui.answerAfter(d.wait), value: "answer" },
		];
		const k = await app.card<Key>({ title: t.ui.title, start: at, values: true, body: (w, s) => wrapTextWithAnsi(s.dim(visible(text.replace(/\s+/g, " ")).slice(0, 300)), w), options: rows });
		if (!k) return;
		at = rows.findIndex((r) => r.value === k);
		if (k === "when") {
			const old = d.when.kind === "once";
			d.when = (await askWhen(app)) ?? d.when;
			if (old !== (d.when.kind === "once")) d.need = old ? "deny" : "wait";
			often();
		} else if (k === "need") d.need = d.need === "deny" ? "wait" : "deny";
		else if (k === "day") {
			const read = (x: string) => Number(x.replace(",", "."));
			const v = await app.ask({ title: t.ui.limitDay, body: (w) => wrapTextWithAnsi(t.ui.dayBody, w), initial: d.perDay ? plain(d.perDay, app.lang) : "", check: (x) => (x.trim() && read(x) >= 0 && read(x) <= 1_000_000 ? null : t.ui.dayBad) });
			if (v) d.perDay = read(v);
		}
		else if (k === "check") {
			const on = await app.card<CheckOn | "none">({ title: t.ui.check, options: (["none", "failed", "ok", "changed"] as const).map((x) => ({ label: t.ui.checks[x], value: x })) });
			if (on === "none") delete d.check;
			else if (on) {
				const command = await askCommand(app, d.check?.command);
				if (command) d.check = { command, on, approved: true };
			}
		}
		else if (k === "target") d.here = !d.here && session !== null;
		else if (k === "perm") d.perm = (await askPerm(app, l)) ?? d.perm;
		else if (k === "agent") {
			const v = await app.card<string>({ title: t.ui.row.agent, below: true, options: [{ label: t.ui.main, detail: t.ui.mainNote, value: "" }, ...app.engine.kinds().map((x) => ({ label: visible(x.name), detail: visible(x.about), value: x.id }))] });
			if (v) d.agent = v;
			else if (v === "") delete d.agent;
		}
		else if (k === "branch") d.branch = !d.branch;
		else if (k === "answer") d.wait = ANSWERS[(ANSWERS.indexOf(d.wait) + 1) % ANSWERS.length]!;
		else if (k === "limit") {
			const read = (x: string) => Number(x.replace(",", "."));
			const v = await app.ask({ title: l.custom ? t.ui.limitMinutes : t.ui.limitCredits, body: (w) => wrapTextWithAnsi(t.ui.limitBody, w), initial: l.custom ? String(d.minutes) : plain(d.credits, app.lang), check: (x) => (read(x) > 0 && read(x) <= (l.custom ? 1_440 : 1_000_000) ? null : t.ui.limitBad) });
			if (v) d[l.custom ? "minutes" : "credits"] = read(v);
		} else {
			const { here, wait, perDay, ...rest } = d;
			const r = await schedules({ save: { ...rest, ...(here ? { chat: session! } : { folder: app.project, model: app.engine.isAuto ? "auto" : app.engine.currentModel(), thinking: app.engine.session.thinkingLevel }), ...(wait !== null && { answer: wait }), ...(perDay !== undefined && d.when.kind !== "once" && { perDay }) } }, app.lang);
			if (!r?.ok) {
				app.note(r?.text ?? t.off, "warn");
				if (!r) return;
				continue;
			}
			app.note(t.added(visible(r.data.name), whenText(r.data.when, app.lang)), "ok");
			return;
		}
	}
}

export async function schedule(app: App, args: string): Promise<void> {
	const t = SCHEDULE[app.lang];
	const now = await schedules({}, app.lang);
	if (!now?.ok) return app.note(now?.text ?? t.off, "warn");
	let l: Listing = now.data;
	if (args) return make(app, l, args);
	for (;;) {
		const row = await app.card<Row | "new" | "command">({
			title: t.ui.title, below: true,
			options: [{ label: t.ui.make, value: "new" }, ...l.items.map((r) => ({ label: visible(r.name), detail: [whenText(r.when, app.lang), stateText(r, app.lang), ...(r.agent ? [agentText(r, app.lang)] : []), ...(r.only ? [] : [limitText(r, l.custom, app.lang)]), checkText(r, app.lang)].filter(Boolean).join(", "), value: r })), { label: t.ui.command, value: "command" }],
		});
		if (!row) return;
		if (row === "new") return make(app, l, "");
		if (row === "command") return makeCommand(app, l);
		const act = await app.card<"run" | "history" | "pause" | "resume" | "remove" | "approve">({
			title: visible(row.name),
			body: (w, s) => [...wrapTextWithAnsi(visible(row.text.replace(/\s+/g, " ")).slice(0, 600), w), ...(row.last ? ["", ...wrapTextWithAnsi(s.dim(`${t.last} ${atText(row.last.at, app.lang)}: ${runText(row.last, app.lang)}${row.last.text ? `. ${visible(row.last.text)}` : ""}`), w)] : [])],
			options: [{ label: t.ui.run, value: "run" }, { label: t.ui.history, value: "history" }, ...(row.why === "changed" ? [{ label: t.ui.approveAgain, value: "approve" as const }] : row.on ? [{ label: t.ui.pause, value: "pause" as const }] : row.next !== null || row.when.kind !== "once" ? [{ label: t.ui.resume, value: "resume" as const }] : []), { label: t.ui.remove, value: "remove" }],
		});
		if (act === "history") {
			const r = await schedules({ history: row.id }, app.lang);
			if (!r?.ok) return app.note(r?.text ?? t.off, "warn");
			const all: RunRow[] = r.data.items;
			app.note(all.length ? `${visible(row.name)}\n${historyLines(all, app.lang).join("\n")}` : t.noRuns(visible(row.name)), "ok");
			return;
		}
		if (act === "approve" && !(await approved(app, row.check!.command, true))) continue;
		if (act) {
			const r = await schedules({ sched: row.id, act }, app.lang);
			if (!r?.ok) return app.note(r?.text ?? t.off, "warn");
			app.say(act === "run" ? t.ran(visible(row.name)) : act === "remove" ? t.removed(visible(row.name)) : act === "pause" ? t.paused(visible(row.name)) : t.resumed(visible(row.name), atText(r.data.item.next, app.lang)), 5_000);
			const again = await schedules({}, app.lang);
			if (!again?.ok) return;
			l = again.data;
		}
	}
}
