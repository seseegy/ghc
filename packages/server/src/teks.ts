/** Kalimat yang hanya ada di layanan. Yang juga tampil di terminal tetap diambil dari `cli/src/text.ts`. */

import type { BudgetCheck, RouterError } from "@griphub-code/core";
import { credits } from "../../cli/src/format.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";

const id = {
	/** Galat router tanpa menyebut perintah terminal: di HP tidak ada `/model`. */
	error: {
		credits: "Saldo kredit habis. Isi saldo, lalu kirim lagi.",
		keyLimit: "Kunci ini sudah mencapai batas kreditnya sendiri. Batasnya diatur di portal GripHub.",
		key: "Akun GripHub perlu masuk lagi. Jalankan `griphub login` di server, lalu kirim pesanmu lagi.",
		noKey: "Server ini belum masuk ke GripHub. Jalankan `griphub login` di server, lalu kirim pesanmu lagi.",
		forbidden: (m: string) => (m ? `Kunci ini tidak boleh memakai ${m}. Pilih model lain.` : "Kunci ini tidak boleh dipakai untuk permintaan ini."),
		network: "Server tidak bisa menghubungi GripHub. Periksa internet di server.",
		timeout: "GripHub terlalu lama menjawab. Coba lagi.",
		rate: "Router sedang terlalu ramai. Tunggu sebentar, lalu coba lagi.",
		capacity: (m: string) => `${m} sedang penuh. Coba lagi, atau pilih model lain.`,
		context: (m: string) => `Isi chat ini terlalu panjang untuk ${m}. Ringkas chatnya, atau pilih model yang lebih besar.`,
		policy: (m: string) => `${m} menolak isi pesan ini. Ubah pesannya, atau pilih model lain.`,
		notFound: (m: string) => `${m} tidak ditemukan di GripHub. Pilih model lain.`,
		server: (m: string) => `${m} sedang gangguan. Coba lagi sebentar lagi.`,
		request: "GripHub menolak permintaan ini.",
	},
	stopped: "Dihentikan",
	limit: {
		over: (scope: string, used: string, limit: string, next: string) => `Permintaan berikutnya (~${next} kredit) akan melewati batas ${scope}: terpakai ~${used} dari ${limit} kredit.`,
		reached: (scope: string, used: string, limit: string) => `Batas ${scope} tercapai: terpakai ~${used} dari ${limit} kredit.`,
		short: { limit_session: "Batas kredit chat ini tercapai.", limit_daily: "Batas kredit harian tercapai.", limit_agent: "Batas kredit subagent tercapai." } as Record<string, string>,
	},
	card: {
		stop: "Hentikan",
		at: (folder: string) => `di ${folder}`,
		undo: "Undo",
		noUndo: "tidak bisa mengembalikan yang ini",
		more: (n: number) => `${n} baris lagi tidak ditampilkan`,
		direction: "Apa yang sebaiknya dilakukan?",
	},
	model: { auto: "Otomatis (Pintar)" },
	moved: (from: string, to: string) => `Chat dipindah dari ${from} ke ${to}.`,
	shell: "Perintahmu",
	notice: {
		switched: (from: string, to: string, why: string) => `${from} ${why}. Pindah ke ${to}.`,
		no_checkpoint: "Titik simpan tidak bisa dibuat, jadi perubahan di giliran ini mungkin tidak bisa diurungkan.",
		compaction_stopped: "Chat ini tidak bisa diringkas lagi. Mulai chat baru kalau isinya sudah penuh.",
		auto_turns: "Kerja latar selesai, dan menunggu pesanmu untuk dilanjutkan.",
		sandbox_tests: "Tesnya tampaknya terhalang sandbox di server.",
		overcounted: (m: string) => `${m} ditagih jauh di atas yang dikirim.`,
		update_failed: "Versi baru griphub tidak lolos pemeriksaan, jadi versi sekarang tetap dipakai.",
		vision_no: (m: string) => `${m} tidak bisa melihat gambar, jadi pesannya belum dikirim.`,
		attach: (list: string) => `Tidak dilampirkan: ${list}`,
	},
};

const en: typeof id = {
	error: {
		credits: "Out of credits. Top up, then send again.",
		keyLimit: "This key has reached its own credit limit. The limit is set in the GripHub portal.",
		key: "The GripHub account must sign in again. Run `griphub login` on the server, then send your message again.",
		noKey: "This server is not signed in to GripHub. Run `griphub login` on the server, then send your message again.",
		forbidden: (m) => (m ? `This key may not use ${m}. Choose another model.` : "This key may not be used for this request."),
		network: "The server cannot reach GripHub. Check the internet on the server.",
		timeout: "GripHub took too long to answer. Try again.",
		rate: "The router is too busy. Wait a moment, then try again.",
		capacity: (m) => `${m} is full right now. Try again, or choose another model.`,
		context: (m) => `This chat is too long for ${m}. Summarize the chat, or choose a larger model.`,
		policy: (m) => `${m} refused this content. Change the message, or choose another model.`,
		notFound: (m) => `${m} was not found on GripHub. Choose another model.`,
		server: (m) => `${m} is having trouble. Try again in a moment.`,
		request: "GripHub refused this request.",
	},
	stopped: "Stopped",
	limit: {
		over: (scope, used, limit, next) => `The next request (~${next} credits) would pass the ${scope} limit: ~${used} of ${limit} credits used.`,
		reached: (scope, used, limit) => `The ${scope} limit is reached: ~${used} of ${limit} credits used.`,
		short: { limit_session: "This chat's credit limit is reached.", limit_daily: "The daily credit limit is reached.", limit_agent: "The subagent credit limit is reached." },
	},
	card: {
		stop: "Stop",
		at: (folder) => `in ${folder}`,
		undo: "Undo",
		noUndo: "cannot bring this back",
		more: (n) => `${n} more lines are not shown`,
		direction: "What should it do instead?",
	},
	model: { auto: "Automatic (Smart)" },
	moved: (from, to) => `Chat moved from ${from} to ${to}.`,
	shell: "Your command",
	notice: {
		switched: (from, to, why) => `${from} ${why}. Switched to ${to}.`,
		no_checkpoint: "A checkpoint could not be made, so changes in this turn may not be undoable.",
		compaction_stopped: "This chat cannot be summarized further. Start a new chat when it is full.",
		auto_turns: "Background work finished, and waits for your message to continue.",
		sandbox_tests: "The tests seem to be blocked by the sandbox on the server.",
		overcounted: (m) => `${m} was billed far above what was sent.`,
		update_failed: "The new griphub version did not pass its check, so the current one stays in use.",
		vision_no: (m) => `${m} cannot see images, so the message was not sent.`,
		attach: (list) => `Not attached: ${list}`,
	},
};

export const TEKS: Record<Lang, typeof id> = { id, en };
export type Teks = typeof id;

export function hpLimitText(c: Exclude<BudgetCheck, { state: "ok" }>, lang: Lang): string {
	const t = TEKS[lang].limit;
	const scope = TEXT[lang].limit.scope[c.scope];
	const n = (v: number) => credits(v, lang);
	return c.state === "over" ? t.over(scope, n(c.used), n(c.limit), n(c.next)) : t.reached(scope, n(c.used), n(c.limit));
}

/** Seperti `errorText` di terminal, tetapi tanpa menyebut perintah yang hanya ada di sana. */
export function hpErrorText(e: RouterError, model: string, lang: Lang): string {
	const t = TEKS[lang].error;
	if (e.code?.startsWith("limit_")) return TEKS[lang].limit.short[e.code] ?? e.message;
	switch (e.kind) {
		case "credits_exhausted":
			return e.code === "key_limit" ? t.keyLimit : t.credits;
		case "invalid_key":
			return t.key;
		case "forbidden":
			return t.forbidden(e.recovery === "switch_model" ? model : "");
		case "network":
			return e.code === "timeout" ? t.timeout : t.network;
		case "rate_limit":
			return t.rate;
		case "model_capacity":
			return t.capacity(model);
		case "context_too_long":
			return t.context(model);
		case "content_policy":
			return t.policy(model);
		case "not_found":
			return t.notFound(model);
		case "server":
			return t.server(model);
		case "aborted":
			return TEKS[lang].stopped;
		default:
			return e.message ? `${t.request} (${e.message})` : t.request;
	}
}
