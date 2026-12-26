/** `griphub server` dan perintah pengurusnya: status, log, atur, berhenti. */

import { readFileSync } from "node:fs";
import { atomicWrite, isObject } from "@griphub-code/core";
import { ago } from "../../cli/src/format.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import { admin } from "./hubungi.ts";
import { KATA } from "./kata.ts";
import { type Batas, LIMIT_RANGE, privateDir, readBypass, readLimits, readShell, serverPaths } from "./tempat.ts";
import { install, keeper, uninstall } from "./unit.ts";

const LOG_LINES = 60;

async function on(lang: Lang): Promise<number> {
	const t = KATA[lang].server;
	const r = await install();
	if (!r.up) {
		console.error(t.failed);
		return 1;
	}
	const now = (await admin({ do: "status" }))?.data;
	console.log([t.on(now?.versi ?? ""), t.keeper[r.keeper], ...(r.linger ? [t.linger(r.linger)] : []), "", t.phone].join("\n"));
	return 0;
}

async function status(lang: Lang): Promise<number> {
	const t = KATA[lang].server.status;
	const now = (await admin({ do: "status" }))?.data;
	if (!now) {
		console.log(KATA[lang].down);
		return 1;
	}
	const total = now.mb + now.chats.reduce((n: number, c: { mb: number }) => n + c.mb, 0);
	const guard = keeper();
	const lines: [string, string][] = [
		[t.version, now.versi], [t.since, `${ago(now.sejak, lang)} (pid ${now.pid})`], [t.memory, t.mb(total)], [t.keeper, t.names[guard.keeper]], [t.turns, t.turnsOf(now.turns, now.limits.turns, now.queue)],
		[t.phones, now.devices.map((d: { name: string }) => visible(d.name)).join(", ") || t.none], [t.error, now.error ? `${visible(now.error.code)}, ${ago(now.error.at, lang)}` : t.none], [t.chats, now.chats.length ? "" : t.none],
	];
	const wide = Math.max(...lines.map(([k]) => k.length));
	console.log([
		...lines.map(([k, v]) => `${k.padEnd(wide)}  ${v}`.trimEnd()), ...now.chats.map((c: { chat: string; mb: number; state: string }) => `  ${c.chat}  ${t.mb(c.mb)}  ${t.state[c.state] ?? c.state}`),
		...(now.update ? [t.update(visible(now.update))] : []), ...(now.updateFailed ? [t.updateFailed(visible(now.updateFailed))] : []), ...(guard.linger ? [KATA[lang].server.linger(guard.linger)] : []),
	].join("\n"));
	return 0;
}

function log(lang: Lang): number {
	let text = "";
	for (const f of [`${serverPaths().log}.1`, serverPaths().log]) {
		try {
			text += readFileSync(f, "utf8");
		} catch {}
	}
	console.log(text ? text.trimEnd().split("\n").slice(-LOG_LINES).map(visible).join("\n") : KATA[lang].server.noLog);
	return 0;
}

const NAMES: Record<string, keyof Batas> = { giliran: "turns", turns: "turns", chat: "chats", chats: "chats", diam: "idle", idle: "idle" };
const SWITCH: Record<string, boolean> = { nyala: true, on: true, mati: false, off: false };

function save(p: ReturnType<typeof serverPaths>, change: Record<string, unknown>): void {
	let old: unknown = {};
	try {
		old = JSON.parse(readFileSync(p.config, "utf8"));
	} catch {}
	privateDir(p.dir);
	atomicWrite(p.config, `${JSON.stringify({ ...(isObject(old) ? old : {}), ...change })}\n`);
}

async function limits(args: string[], lang: Lang): Promise<number> {
	const t = KATA[lang].server.limits;
	const p = serverPaths();
	const now = readLimits(p);
	if (!args.length) {
		console.log([t.title, ...(["turns", "chats", "idle"] as const).map((k) => `  ${t[k].padEnd(8)} ${String(now[k]).padStart(4)}  ${t.about[k]}`), `  ${t.shell.padEnd(8)} ${t.state[readShell(p) ? "on" : "off"].padStart(5)}  ${t.aboutShell}`, `  ${t.bypass.padEnd(8)} ${t.state[readBypass(p) ? "on" : "off"].padStart(5)}  ${t.aboutBypass}`].join("\n"));
		return 0;
	}
	if (/^(?:perintah|commands?)$/.test(args[0]!)) {
		const on = args.length === 2 && Object.hasOwn(SWITCH, args[1]!) ? SWITCH[args[1]!]! : null;
		if (on === null) {
			console.error(t.badShell);
			return 2;
		}
		// Dibaca ulang di setiap perintah, jadi layanan yang sedang jalan langsung mengikutinya.
		save(p, { shell: on });
		console.log(on ? t.shellOn : t.shellOff);
		return 0;
	}
	if (args[0] === "bypass") {
		const on = args.length === 2 && Object.hasOwn(SWITCH, args[1]!) ? SWITCH[args[1]!]! : null;
		if (on === null) {
			console.error(t.badBypass);
			return 2;
		}
		save(p, { bypass: on });
		// Chat yang sedang memakai Bypass dikembalikan sekarang juga, tidak menunggu putaran berikutnya.
		await admin({ do: "limits" });
		console.log(on ? `${t.bypassOn}\n${TEXT[lang].modes.bypassBody}` : t.bypassOff);
		return 0;
	}
	const k = Object.hasOwn(NAMES, args[0]!) ? NAMES[args[0]!]! : null;
	if (!k) {
		console.error(t.unknown);
		return 2;
	}
	const [min, max] = LIMIT_RANGE[k];
	const n = /^\d{1,6}$/.test(args[1] ?? "") ? Number(args[1]) : Number.NaN;
	if (args.length !== 2 || !(n >= min && n <= max)) {
		console.error(t.bad(t[k], min, max));
		return 2;
	}
	save(p, { [k]: n });
	await admin({ do: "limits" });
	console.log(t.set(t[k], n));
	return 0;
}

export async function manageCommand([sub, ...rest]: string[], lang: Lang): Promise<number> {
	if (sub === undefined) return on(lang);
	if (sub === "status" && !rest.length) return status(lang);
	if (sub === "log" && !rest.length) return log(lang);
	if (sub === "atur") return limits(rest, lang);
	if (sub === "coba") return (await import("./coba.ts")).tryCommand(rest, lang);
	if (sub === "cek" && !rest.length) return (await import("./cek.ts")).checkCommand(lang);
	if (sub === "kembali" && !rest.length) return (await import("./kembali.ts")).backCommand(lang);
	if (sub === "berhenti" && !rest.length) {
		const ok = await uninstall();
		(ok ? console.log : console.error)(ok ? KATA[lang].server.off : KATA[lang].server.offFailed);
		return ok ? 0 : 1;
	}
	console.error(KATA[lang].usage);
	return 2;
}
