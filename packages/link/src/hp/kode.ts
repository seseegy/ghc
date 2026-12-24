/** Kode galat untuk app. Kalimatnya selalu ikut dikirim, jadi app lama tetap bisa menampilkan kode baru. */

/** Benar bila mengirim ulang pesan yang sama bisa berhasil. */
export const CODES = {
	bad_message: false,
	version: false,
	too_large: false,
	rate: true,
	revoked: false,
	no_chat: false,
	in_terminal: true,
	running: true,
	closed: false,
	changed: true,
	choice: false,
	not_allowed: false,
	folder_busy: true,
	no_folder: false,
	not_git: false,
	plan_old: true,
	commit_failed: false,
	login: true,
	router: true,
	crashed: true,
	disk: true,
	/** Pemilik server mematikan layanannya. */
	stopped: true,
	/** Fitur yang belum ada di layanan ini. */
	unsupported: false,
	/** Pairing: kode basi, sudah dipakai, atau buktinya tidak cocok. */
	pair: false,
	internal: true,
} as const;

export type Code = keyof typeof CODES;

export const isCode = (v: unknown): v is Code => typeof v === "string" && Object.hasOwn(CODES, v);

/** Galat yang boleh sampai ke app. [text] sudah dalam bahasa perangkatnya. */
export class HpError extends Error {
	readonly code: Code;
	readonly extra: Record<string, unknown>;
	constructor(code: Code, text: string, extra: Record<string, unknown> = {}) {
		super(text);
		this.name = "HpError";
		this.code = code;
		this.extra = extra;
	}
}
