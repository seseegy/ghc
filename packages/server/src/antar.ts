/**
 * Yang lewat di antara layanan induk dan proses satu chat. Keduanya program yang sama, jadi bentuknya tidak diperiksa
 * lagi; pesan dari HP sudah diperiksa di induk sebelum diteruskan.
 */

import type { AgentKind, Mode } from "@griphub-code/core";
import type { Code, Phone, PhoneKind, QuestionKind, THINKING } from "@griphub-code/link/hp";
import type { Refused, TermsPerm } from "../../cli/src/agent/terms.ts";
import type { Lang } from "../../cli/src/text.ts";
import type { Isi } from "./siaran.ts";
import type { By } from "./tanya.ts";

/** Satu pesan pengguna yang sudah tersimpan di kotak masuk. */
export interface Masuk {
	ref: string;
	text: string;
	how: "steer" | "queue";
	images?: { sha: string; mime: string }[];
	files?: { sha: string; name: string; size: number }[];
	device?: string;
	lang?: Lang;
	/** Tombol Lanjutkan: tidak membawa tulisan. */
	resume?: true;
	/** Dikirim jadwal: selalu menjadi giliran sendiri, dengan syaratnya sendiri. */
	job?: Tugas;
}

/** Syarat satu pesan terjadwal. Kredit atau menit: yang berlaku mengikuti endpoint yang dipakai chatnya. */
export interface Tugas {
	name: string;
	/** Kapan seharusnya dikirim. */
	at: number;
	credits: number;
	minutes: number;
	perm: TermsPerm;
	/** Subagent bernama yang mengerjakannya. */
	agent?: { id: string; from: AgentKind["from"] };
	allow: string[];
	answer: number | null;
	/** Yang butuh izin: ditolak lalu lanjut, atau ditunggu. */
	need: "deny" | "wait";
	/** Keluaran perintah yang membangunkan agent, sudah dibingkai sebagai data. */
	data?: string;
}

/** Pilihan milik chat, tetap ada setelah prosesnya ditutup. */
export interface Pilihan {
	model?: string;
	thinking?: (typeof THINKING)[number];
	mode?: Exclude<Mode, "script">;
	/** Batas kredit chat ini, bila pernah diubah. */
	limit?: number;
}

export type Cut = { at: number; why: "restart" | "crash" };

/** Pesan HP yang dijawab proses chat, bukan induk. */
export const CHAT_KINDS = [
	"chat.older", "queue.change", "answer", "stop", "set", "output", "diff", "diff.mark", "undo.plan", "undo", "redo",
	"commit.plan", "commit.title", "commit", "chat.name", "chat.fork", "chat.compact",
	"image", "media", "link", "file.read", "chat.info", "chat.prompt", "chat.export", "agents", "agent.send", "agent.start", "job.log", "undo.file", "test", "memory", "skills", "mcp", "shell",
] as const satisfies readonly PhoneKind[];
export type ChatKind = (typeof CHAT_KINDS)[number];

export type KeChat =
	| {
			t: "start";
			chat: string;
			folder: string;
			/** Null: chat baru yang belum punya berkas. */
			file: string | null;
			pick: Pilihan;
			/** Pesan yang tersimpan tetapi belum dibaca agent sebelum prosesnya berhenti. */
			left: Masuk[];
			cut: Cut | null;
			/** Awalan nomor pertanyaan, berbeda di setiap proses. */
			mark: string;
			lang: Lang;
			/** Folder gambar yang diunggah. */
			images: string;
			daily: number | null;
	  }
	/** Pemilik server mematikan mode Bypass untuk HP. */
	| { t: "no_bypass" }
	| { t: "open"; v: string; lang: Lang; after?: string; limit?: number; n: number }
	| { t: "watching"; on: boolean }
	/** `allowed`: pemilik server mengizinkan `!perintah` atau mode Bypass yang diminta pesan ini. */
	| { t: "ask"; n: number; by: By; lang: Lang; m: Phone<ChatKind>; allowed?: boolean }
	| { t: "limit"; n: number; credits: number }
	| { t: "prompt"; item: Masuk }
	/** Boleh mulai bekerja. */
	| { t: "go" }
	| { t: "place"; n: number }
	/** Pemakaian proses lain, dan batas harian bersama. */
	| { t: "outside"; credits: number; at: number }
	| { t: "daily"; limit: number }
	/** Kunci atau setelan berubah di disk. */
	| { t: "reload" }
	| { t: "notice"; code: string; text: Record<Lang, string> }
	| { t: "quit" };

/** Keadaan singkat untuk daftar chat dan `hidup.json`. */
export interface Hidup {
	/** Ada giliran yang sedang jalan. */
	running: boolean;
	state: "idle" | "waiting" | "running" | "queued" | "cut" | "terminal";
	question: QuestionKind | null;
	line: Record<Lang, string>;
	pick: Pilihan;
	cut: Cut | null;
	/** Pertanyaan yang terbuka sejak kapan. */
	asked?: number;
	/** Giliran jadwal yang sedang menunggu jawaban, jadi tidak mengerjakan apa pun di foldernya. */
	aside?: true;
	/** Kerja latar yang masih jalan. */
	jobs: number;
	/** Cara giliran terakhir berakhir. */
	over?: "ok" | "failed" | "stopped";
}

export type DariChat =
	| { t: "ready" }
	| { t: "beat"; mb: number }
	| { t: "out"; lang: Lang | null; m: Isi }
	/** Mulai sekarang [v] ikut menerima siaran. */
	| { t: "join"; v: string }
	| { t: "to"; v: string; m: Isi }
	| { t: "ok"; n: number; data?: unknown }
	| { t: "fail"; n: number; code: Code; text: string; extra?: Record<string, unknown> }
	| { t: "stage"; ref: string; stage: "read" | "returned"; e?: string; text?: string }
	/** Layanan sedang berhenti: pesan ini belum terjawab, jadi tetap menunggu. */
	| { t: "keep"; item: Masuk }
	/** Meminta giliran, memakainya tanpa bertanya (kerja latar selesai), dan melepasnya. */
	| { t: "want" }
	| { t: "taken" }
	| { t: "free" }
	| { t: "live"; live: Hidup }
	| { t: "file"; path: string }
	/** Giliran milik pesan terjadwal [ref] berakhir. */
	| { t: "job"; ref: string; over: "ok" | "failed" | "limit" | "stopped" | "cut"; text?: Record<Lang, string>; ms?: number; refused?: Refused[]; /** Server MCP yang tidak menjawab. */ stalled?: string[] }
	/** Kredit yang terpakai pesan terjadwal [ref] sejauh ini, termasuk kerja latar yang ia mulai. */
	| { t: "job.cost"; ref: string; credits: number }
	| { t: "spent"; credits: number }
	| { t: "daily"; limit: number }
	/** Isi berkas chat berubah: judul, waktu, dan ujungnya perlu dibaca lagi. */
	| { t: "changed" }
	/** Chat baru dari cabang chat ini. */
	| { t: "made"; path: string };

export type Kirim = (m: DariChat) => void;
