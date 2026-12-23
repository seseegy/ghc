/**
 * Keadaan memuat untuk perintah terminal: `⠋ Mengambil saldo · 2 dtk` di stderr, dan hilang setelah selesai. Tidak
 * pernah ditulis bila stderr bukan terminal, jadi keluaran untuk skrip dan log tetap bersih.
 */

import { dataPaths, readSettings } from "@griphub-code/core";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { duration } from "./format.ts";
import type { Lang } from "./text.ts";
import { ASCII, UNICODE, unicodeTerminal } from "./ui/style.ts";

/** Benar bila penanda memuat bisa digambar. Pemanggil yang perlu tetap mengatakan sesuatu tanpa itu bisa memeriksanya. */
export const canSpin = (): boolean => process.stderr.isTTY === true && process.env.TERM !== "dumb";

/** Setelan "Animasi" milik pengguna. Mati berarti tandanya diam dan hanya waktunya yang bertambah. */
export function wantsMotion(): boolean {
	try {
		return readSettings(dataPaths().settings).animation;
	} catch {
		return true;
	}
}

export interface Spinner {
	label(text: string): void;
	/** Menulis sesuatu ke terminal tanpa bercampur dengan baris memuat. */
	above(write: () => void): void;
	stop(): void;
}

export function spinner(label: string, lang: Lang): Spinner {
	if (!canSpin()) return { label() {}, above: (write) => write(), stop() {} };
	const out = process.stderr;
	const sym = unicodeTerminal() ? UNICODE : ASCII;
	const moving = wantsMotion();
	const start = Date.now();
	let text = label;
	let last = "";
	const draw = () => {
		const ms = Date.now() - start;
		const mark = moving ? sym.spinner[Math.floor(ms / 100) % sym.spinner.length]! : sym.run;
		const time = ms >= 1_000 ? ` · ${duration(ms, lang)}` : "";
		const line = `${mark} ${truncateToWidth(text.replace(/…$/, ""), Math.max(8, (out.columns || 80) - 4 - time.length), "")}${time}`;
		if (line !== last) out.write(`\r\x1b[K${line}`);
		last = line;
	};
	const clear = () => {
		if (last) out.write("\r\x1b[K");
		last = "";
	};
	const timer = setInterval(draw, 100);
	timer.unref();
	return {
		label: (t) => void (text = t),
		above: (write) => {
			clear();
			write();
		},
		stop: () => {
			clearInterval(timer);
			clear();
		},
	};
}

export async function waiting<T>(label: string, lang: Lang, run: () => Promise<T>): Promise<T> {
	const s = spinner(label, lang);
	try {
		return await run();
	} finally {
		s.stop();
	}
}
