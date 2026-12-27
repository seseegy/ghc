/** Perintah `/` di dalam chat (rancangan 6.2). Tombol pintas memakai daftar yang sama. */

import { type Mode, floorOf } from "@griphub-code/core";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { balanceLines, costLines, doctor, doctorLines, sessionRows, tokenLines } from "../info.ts";
import type { App } from "./app.ts";
import * as cards from "./cards.ts";
import * as changes from "./changes.ts";
import * as more from "./more.ts";
import { login } from "./onboarding.ts";

export interface Command {
	name: string;
	aliases: string[];
	/** `idle`: hanya saat agent diam. `nothing`: boleh sebelum mesin agent siap. */
	needs: "nothing" | "ready" | "idle";
	/** Hasilnya panel info: dipanggil lagi berarti menutupnya. */
	panel?: true;
	/** Tidak ditawarkan di pelengkapan. */
	hidden?: boolean;
	/** Soal saldo dan kredit GripHub; tidak ditawarkan di endpoint khusus. */
	credits?: true;
	/** Mengganti atau memundurkan chat yang terbuka. Yang diketik sesudahnya menunggu sampai selesai. */
	switches?: boolean;
	run: (app: App, args: string) => Promise<unknown> | unknown;
}

const account = (app: App) => app.s.account.snapshot();

/** Mengambil data akun. Mengembalikan kalimat galatnya, "" bila berhasil, atau null bila pengguna membatalkannya. */
async function readAccount(app: App, label: string, run: () => Promise<unknown>): Promise<string | null> {
	try {
		return (await app.fetching(label, run)).stopped ? null : "";
	} catch (e) {
		return app.failure(e);
	}
}
const warning = (problem: string, width: number, s: App["style"]) => (problem ? [...wrapTextWithAnsi(s.warn(`! ${problem}`), width), ""] : []);

export const COMMANDS: Command[] = [
	{ name: "help", aliases: ["bantuan"], needs: "nothing", panel: true, run: (app) => app.showPanel("help", (width, s) => help(app, width, s)) },
	{ name: "model", aliases: [], needs: "idle", run: (app, args) => cards.model(app, args) },
	{ name: "thinking", aliases: ["berpikir"], needs: "idle", run: (app, args) => cards.thinking(app, args) },
	{ name: "mode", aliases: [], needs: "ready", run: (app, args) => cards.mode(app, args) },
	{
		name: "plan",
		aliases: ["rencana"],
		needs: "ready",
		run: async (app, args) => {
			app.setMode("plan" satisfies Mode);
			if (args) await app.submit(args, "steer");
		},
	},
	{
		name: "balance",
		credits: true,
		aliases: ["saldo"],
		needs: "nothing",
		panel: true,
		run: async (app) => {
			if (app.s.isCustom()) return app.note(app.t.customBalance(app.s.baseUrl()!), "ok");
			const problem = await readAccount(app, app.t.loading.balance, () => app.s.account.refresh(0).then(() => app.s.account.refreshToday(0)));
			if (problem === null) return;
			app.showPanel("balance", (width, s) => [...warning(problem, width, s), ...balanceLines(account(app), s, app.lang), s.dim(app.t.topup.how)]);
		},
	},
	{
		name: "topup",
		credits: true,
		aliases: ["isi", "isisaldo"],
		needs: "nothing",
		panel: true,
		run: (app) => (app.s.isCustom() ? app.note(app.t.customBalance(app.s.baseUrl()!), "ok") : cards.topup(app)),
	},
	{
		name: "cost",
		aliases: ["biaya"],
		needs: "ready",
		panel: true,
		run: async (app) => {
			if (app.s.isCustom()) {
				const rows = sessionRows(app.engine.session.sessionManager.getEntries() as any[], () => undefined, 1);
				return app.showPanel("cost", (width, s) => tokenLines(rows, width, s, app.lang));
			}
			const problem = await readAccount(app, app.t.loading.cost, () => Promise.all([app.s.account.refreshToday(0), app.s.account.refreshRequests()]));
			if (problem === null) return;
			const a = account(app);
			const session = sessionRows(app.engine.session.sessionManager.getEntries() as any[], (m) => floorOf(a.book, m), 1 - a.book.discount);
			app.showPanel("cost", (width, s) => [...warning(problem, width, s), ...costLines({ session, cache: a, width, s, lang: app.lang })]);
		},
	},
	{ name: "limit", credits: true, aliases: ["batas"], needs: "ready", run: (app, args) => (app.s.isCustom() ? app.note(app.t.customBalance(app.s.baseUrl()!), "ok") : cards.limit(app, args)) },
	{ name: "prompt", aliases: ["instruksi"], needs: "ready", run: (app, args) => more.prompt(app, args) },
	{ name: "undo", aliases: ["urungkan"], needs: "idle", switches: true, run: (app) => cards.undo(app) },
	{ name: "redo", aliases: [], needs: "idle", run: (app) => changes.redo(app) },
	{ name: "diff", aliases: ["perubahan"], needs: "idle", run: (app) => changes.diff(app) },
	{ name: "commit", aliases: [], needs: "idle", run: (app) => changes.commit(app) },
	{ name: "test", aliases: ["tes"], needs: "idle", run: (app, args) => changes.test(app, args) },
	{ name: "agents", aliases: ["agen"], needs: "ready", run: (app, args) => cards.agents(app, args) },
	{ name: "mcp", aliases: [], needs: "ready", run: (app) => cards.mcp(app) },
	{ name: "queue", aliases: ["antrean"], needs: "ready", run: (app) => more.queue(app) },
	{ name: "context", aliases: ["konteks"], needs: "ready", panel: true, run: (app) => more.context(app) },
	{ name: "memory", aliases: ["ingatan"], needs: "ready", run: (app, args) => more.memory(app, args) },
	{ name: "review", aliases: ["tinjau"], needs: "ready", run: (app, args) => more.template(app, "review", args) },
	{ name: "explain", aliases: ["jelaskan"], needs: "ready", run: (app, args) => more.template(app, "explain", args) },
	{ name: "fix", aliases: ["perbaiki"], needs: "ready", run: (app, args) => more.template(app, "fix", args) },
	{ name: "init", aliases: ["mulai"], needs: "ready", run: (app, args) => more.template(app, "init", args) },
	{ name: "skills", aliases: ["skill"], needs: "ready", panel: true, run: (app) => more.skills(app) },
	{ name: "copy", aliases: ["salin"], needs: "ready", run: (app, args) => more.copy(app, args) },
	{ name: "compact", aliases: ["ringkas"], needs: "idle", run: (app) => app.engine.compact().catch((e) => app.s.log("compact", e)) },
	{ name: "new", aliases: ["baru", "clear"], needs: "idle", switches: true, run: (app) => app.openChat({ kind: "new" }) },
	{ name: "resume", aliases: ["lanjut"], needs: "idle", switches: true, run: (app) => cards.resume(app) },
	{ name: "delete", aliases: ["hapus"], needs: "idle", switches: true, run: (app) => cards.removeCurrent(app) },
	{ name: "fork", aliases: ["cabang"], needs: "idle", switches: true, run: (app) => cards.fork(app) },
	{ name: "rename", aliases: ["namai"], needs: "ready", run: (app, args) => more.rename(app, args) },
	{ name: "pin", aliases: ["sematkan"], needs: "ready", run: (app) => more.pin(app) },
	{ name: "export", aliases: ["ekspor"], needs: "ready", run: (app, args) => more.exportChat(app, args) },
	{ name: "history", aliases: ["riwayat"], needs: "nothing", run: (app) => cards.history(app) },
	{
		name: "stats",
		aliases: ["aktivitas"],
		needs: "nothing",
		panel: true,
		run: async (app, args) => {
			const { computeActivity, dataPaths } = await import("@griphub-code/core");
			const { normalizeMetric, renderActivity } = await import("../stats.ts");
			const { colorDepth, appearanceFromEnv, unicodeTerminal } = await import("./style.ts");
			const parts = args.trim().split(/\s+/).filter(Boolean);
			const byIdx = parts.indexOf("--by");
			const by = normalizeMetric(byIdx >= 0 ? parts[byIdx + 1] : parts[0], app.s.isCustom());
			const proj = parts.includes("--project") ? app.project : null;
			const dayIdx = parts.indexOf("--day");
			const day = dayIdx >= 0 ? parts[dayIdx + 1] : undefined;
			const report = computeActivity({ dir: dataPaths().dir, by, project: proj });
			const depth = colorDepth();
			const appearance = appearanceFromEnv() ?? "dark";
			const unicode = unicodeTerminal();
			app.showPanel("stats", (width, s) => renderActivity(report, { width, s, lang: app.lang, depth, appearance, unicode, custom: app.s.isCustom(), ...(day && { day }) }));
		},
	},
	{
		name: "schedule",
		aliases: ["jadwal"],
		needs: "ready",
		run: async (app, args) => {
			const { scheduleCommand } = await import("../schedule.ts");
			const trimmed = args.trim();
			if (!trimmed || trimmed === "list") {
				const { JadwalStore } = await import("@griphub-code/server");
				const items = new JadwalStore().list();
				if (!items.length) return app.note(app.lang === "id" ? "Belum ada jadwal. Contoh: /schedule add --message \"cek tes\" --every daily --time 07:00 --max-credits 5" : "No scheduled messages. Example: /schedule add --message \"run tests\" --every daily --time 07:00 --max-credits 5", "ok");
				const lines = items.map((x) => {
					const st = x.done
						? (app.lang === "id" ? "selesai" : "done")
						: x.paused
							? (app.lang === "id" ? "jeda" : "paused")
							: x.nextRunAt
								? new Date(x.nextRunAt).toLocaleString(app.lang === "id" ? "id-ID" : "en-US", { timeZone: "Asia/Jakarta", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) + " WIB"
								: "-";
					return `${x.id} · ${x.name} [${x.kind} · ${x.maxCredits} kr] · ${st}`;
				});
				return app.showPanel("schedule", (_w, s) => [s.bold(app.t.panel.title.schedule), ...lines]);
			}
			const tokens = trimmed.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((t) => t.replace(/^"|"$/g, "")) ?? [];
			const lines: string[] = [];
			const origLog = console.log;
			const origErr = console.error;
			console.log = (...a: unknown[]) => lines.push(a.map(String).join(" "));
			console.error = (...a: unknown[]) => lines.push(a.map(String).join(" "));
			let code = 0;
			try {
				code = await scheduleCommand(tokens, app.lang);
			} finally {
				console.log = origLog;
				console.error = origErr;
			}
			app.note(lines.join("\n") || (code === 0 ? "OK" : "Error"), code === 0 ? "ok" : "bad");
		},
	},
	{ name: "settings", aliases: ["setelan"], needs: "idle", run: (app) => cards.settings(app) },
	{
		name: "doctor",
		aliases: ["periksa"],
		needs: "nothing",
		panel: true,
		run: async (app) => {
			const r = await app.fetching(app.t.doctor.running, () => doctor(app.s, app.version));
			if (!r.stopped) app.showPanel("doctor", (width, s) => doctorLines(r.value, width, s));
		},
	},
	{ name: "report", aliases: ["lapor", "bug"], needs: "ready", run: (app) => cards.report(app) },
	{
		name: "dismiss",
		aliases: ["tutup"],
		needs: "nothing",
		run: async (app) => {
			const open = app.s.notices.open();
			await app.s.notices.dismiss(open.map((n) => n.id));
			app.say(open.length ? app.t.ui.dismissed : app.t.ui.nothingToDismiss);
			app.restyle();
		},
	},
	{ name: "login", aliases: ["masuk"], needs: "nothing", run: (app) => login(app) },
	{
		name: "logout",
		aliases: [],
		needs: "idle",
		run: (app) => {
			const k = app.s.keyInfo();
			const custom = app.s.isCustom();
			app.s.forgetKey();
			app.note(k && k !== "locked" && k.source === "env" ? (custom ? app.t.logoutEnvCustom : app.t.logoutEnv) : app.t.loggedOut, "ok");
		},
	},
	{ name: "quit", aliases: ["keluar", "exit"], needs: "nothing", run: (app) => app.leave() },
];

export const findCommand = (name: string): Command | undefined => COMMANDS.find((c) => c.name === name || c.aliases.includes(name));

function help(app: App, width: number, s: App["style"]): string[] {
	const t = app.t;
	const row = (name: string, text: string, pad: number) => {
		if (width < 50) return [s.name(name), ...wrapTextWithAnsi(s.dim(text), width - 2).map((l) => `  ${l}`)];
		return [`${s.name(name)}${" ".repeat(Math.max(1, pad - visibleWidth(name)))}${s.dim(truncateToWidth(text, width - pad, s.sym.more))}`];
	};
	return [
		s.bold(t.help.commands),
		...COMMANDS.filter((c) => !c.hidden && !(c.credits && app.s.isCustom())).flatMap((c) => row(`/${c.name}${c.aliases[0] ? ` /${c.aliases[0]}` : ""}`, t.commands[c.name as keyof typeof t.commands], 24)),
		"",
		s.bold(t.help.keys),
		...t.help.keyList.flatMap(([k, text]) => row(k!, text!, 24)),
		"",
		s.bold(t.help.writing),
		...t.help.writingList.flatMap(([k, text]) => row(k!, text!, 24)),
	];
}
