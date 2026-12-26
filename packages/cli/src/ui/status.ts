/** Baris status. Saat menyempit dibuang: petunjuk, cabang, folder, konteks, lalu model. Mode dan saldo paling akhir. */

import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { BalanceLevel, Mode } from "@griphub-code/core";
import { credits } from "../format.ts";
import type { Lang, Text } from "../text.ts";
import type { Style } from "./style.ts";

export interface StatusInfo {
	mode: Mode;
	model: string;
	auto: boolean;
	/** Persen menuju titik ringkas otomatis. */
	context: number | null;
	session: number;
	/** Biaya sesi masih memuat perkiraan. */
	estimated: boolean;
	limit: number;
	balance: number | null;
	level: BalanceLevel;
	/** Saldo dari simpanan lama. */
	stale: boolean;
	folder: string;
	branch: string | null;
	help: boolean;
	/** Host endpoint khusus. Bila ada, saldo dan biaya kredit tidak digambar. */
	host: string | null;
}

export function statusLines(i: StatusInfo, width: number, s: Style, t: Text, lang: Lang): string[] {
	const n = (v: number) => credits(v, lang);
	const paintMode = i.mode === "bypass" ? s.bad : i.mode === "plan" ? s.accent : (x: string) => x;
	const mode = paintMode(i.mode === "bypass" ? `! ${t.mode[i.mode]}` : t.mode[i.mode]);
	const model = s.accent(`${i.auto ? `${s.sym.auto} ` : ""}${i.model}`);
	const paintBalance = i.level === "empty" ? s.bad : i.level === "low" ? s.warn : (x: string) => x;
	const amount = i.balance === null ? "?" : `${i.stale ? "~" : ""}${n(i.balance)}`;
	// Selain warna, saldo yang menipis juga diberi tanda.
	const flag = i.level === "ok" ? "" : "!";
	// Di endpoint khusus, tempat saldo diisi nama host: ke mana chat ini dikirim selalu terlihat.
	const balance = i.host !== null ? s.name(i.host) : i.level === "ok" ? `${s.dim(t.status.balance)} ${amount}` : paintBalance(`${t.status.balance} ${amount}${flag}`);
	const spent = i.host === null && (i.session > 0 || i.limit > 0) ? `${t.status.session} ${i.estimated ? "~" : ""}${n(i.session)}${i.limit > 0 ? `/${n(i.limit)}` : ""}` : "";
	const paintSpent = i.limit > 0 && i.session >= i.limit * 0.9 ? s.warn : (x: string) => x;
	const dot = s.dim(` ${s.sym.dot} `);
	const fits = (parts: string[], room = width) => {
		const line = parts.filter(Boolean).join(dot);
		return visibleWidth(line) + 2 <= room ? `  ${line}` : null;
	};
	const short = i.host !== null ? s.name(i.host) : paintBalance(`${amount}${flag}`);
	if (width < 40) return [truncateToWidth(`${mode}${dot}${short}`, width, "")];
	const context = i.context === null ? "" : s.dim(`${i.context}%`);
	const long = i.context === null ? "" : s.dim(`${t.status.context} ${i.context}%`);
	if (width < 60) return [fits([mode, model]) ?? `  ${truncateToWidth(mode, width - 2, "")}`, fits([long, spent && paintSpent(spent), balance]) ?? fits([context, spent && paintSpent(`${i.estimated ? "~" : ""}${s.sym.minus}${n(i.session)}`), balance]) ?? truncateToWidth(`  ${balance}`, width, "")];
	const help = i.help ? t.status.help.replace("?", s.name("?")).replace(/ .*/, (x) => s.dim(x)) : "";
	const withHelp = (line: string) => (help && visibleWidth(line) + visibleWidth(help) + 4 <= width ? line + " ".repeat(width - visibleWidth(line) - visibleWidth(help) - 2) + help : line);
	const cost = spent ? paintSpent(spent) : "";
	const where = s.name(i.folder);
	const branch = i.branch ? s.dim(`(${i.branch})`) : "";
	const tries: string[][] =
		width >= 120
			? [[mode, model, long, cost, balance, [where, branch].filter(Boolean).join(" ")], [mode, model, long, cost, balance, where], [mode, model, long, cost, balance]]
			: [[mode, model, long, cost, balance]];
	const brief = short;
	tries.push([mode, model, context, spent && paintSpent(`${i.estimated ? "~" : ""}${s.sym.minus}${n(i.session)}`), brief], [mode, model, balance], [mode, balance]);
	for (const parts of tries) {
		const line = fits(parts);
		if (line) return [withHelp(line)];
	}
	return [truncateToWidth(`  ${balance}`, width, "")];
}
