/** Perintah `/` di dalam chat (rancangan 6.2). Tombol pintas memakai daftar yang sama. */

import { type Mode, floorOf, forgetKey } from "@griphub-code/core";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { balanceLines, costLines, doctor, doctorLines, sessionRows } from "../info.ts";
import type { App } from "./app.ts";
import * as cards from "./cards.ts";
import * as changes from "./changes.ts";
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
	run: (app: App, args: string) => Promise<unknown> | unknown;
}

const account = (app: App) => app.s.account.snapshot();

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
		aliases: ["saldo"],
		needs: "nothing",
		panel: true,
		run: async (app) => {
			let problem = "";
			await app.s.account.refresh(0).then(() => app.s.account.refreshToday(0), (e) => (problem = app.failure(e)));
			app.showPanel("balance", (width, s) => [...(problem ? wrapTextWithAnsi(s.warn(`! ${problem}`), width) : []), ...balanceLines(account(app), s, app.lang), s.dim(app.t.topup.how)]);
		},
	},
	{ name: "topup", aliases: ["isi", "isisaldo"], needs: "nothing", panel: true, run: (app) => cards.topup(app) },
	{
		name: "cost",
		aliases: ["biaya"],
		needs: "ready",
		panel: true,
		run: async (app) => {
			await Promise.allSettled([app.s.account.refreshToday(0), app.s.account.refreshRequests()]);
			const a = account(app);
			const session = sessionRows(app.engine.session.sessionManager.getEntries() as any[], (m) => floorOf(a.book, m), 1 - a.book.discount);
			app.showPanel("cost", (width, s) => costLines({ session, cache: a, width, s, lang: app.lang }));
		},
	},
	{ name: "limit", aliases: ["batas"], needs: "ready", run: (app, args) => cards.limit(app, args) },
	{ name: "undo", aliases: ["urungkan"], needs: "idle", run: (app) => cards.undo(app) },
	{ name: "redo", aliases: [], needs: "idle", run: (app) => changes.redo(app) },
	{ name: "diff", aliases: ["perubahan"], needs: "idle", run: (app) => changes.diff(app) },
	{ name: "commit", aliases: [], needs: "idle", run: (app) => changes.commit(app) },
	{ name: "test", aliases: ["tes"], needs: "idle", run: (app, args) => changes.test(app, args) },
	{ name: "agents", aliases: ["agen"], needs: "ready", run: (app) => cards.agents(app) },
	{ name: "mcp", aliases: [], needs: "ready", run: (app) => cards.mcp(app) },
	{ name: "compact", aliases: ["ringkas"], needs: "idle", run: (app) => app.engine.compact().catch((e) => app.s.log("compact", e)) },
	{ name: "new", aliases: ["baru", "clear"], needs: "idle", run: (app) => app.openChat({ kind: "new" }) },
	{ name: "resume", aliases: ["lanjut"], needs: "idle", run: (app) => cards.resume(app) },
	{ name: "fork", aliases: ["cabang"], needs: "idle", run: (app) => cards.fork(app) },
	{ name: "history", aliases: ["riwayat"], needs: "nothing", run: (app) => cards.history(app) },
	{ name: "settings", aliases: ["setelan"], needs: "idle", run: (app) => cards.settings(app) },
	{
		name: "doctor",
		aliases: ["periksa"],
		needs: "nothing",
		panel: true,
		run: async (app) => {
			app.say(app.t.doctor.running, 30_000);
			const checks = await doctor(app.s, app.version);
			app.say("", 0);
			app.showPanel("doctor", (width, s) => doctorLines(checks, width, s));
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
			forgetKey(app.s.paths.credentials);
			app.s.setKey(null);
			app.note(k && k !== "locked" && k.source === "env" ? app.t.logoutEnv : app.t.loggedOut, "ok");
		},
	},
	{ name: "quit", aliases: ["keluar", "exit"], needs: "nothing", run: (app) => app.quit() },
];

/** Direncanakan untuk tahap berikutnya. Dijawab jelas, bukan dikirim ke model. */
export const LATER = new Set(["context", "konteks", "memory", "ingatan"]);

export const findCommand = (name: string): Command | undefined => COMMANDS.find((c) => c.name === name || c.aliases.includes(name));

function help(app: App, width: number, s: App["style"]): string[] {
	const t = app.t;
	const row = (name: string, text: string, pad: number) => {
		if (width < 50) return [name, ...wrapTextWithAnsi(s.dim(text), width - 2).map((l) => `  ${l}`)];
		return [`${name.padEnd(pad)}${s.dim(truncateToWidth(text, width - pad, s.sym.more))}`];
	};
	return [
		s.bold(t.help.commands),
		...COMMANDS.filter((c) => !c.hidden).flatMap((c) => row(`/${c.name}${c.aliases[0] ? ` /${c.aliases[0]}` : ""}`, t.commands[c.name as keyof typeof t.commands], 24)),
		"",
		s.bold(t.help.keys),
		...t.help.keyList.flatMap(([k, text]) => row(k!, text!, 24)),
		"",
		s.bold(t.help.writing),
		...t.help.writingList.flatMap(([k, text]) => row(k!, text!, 24)),
	];
}
