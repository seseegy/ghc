/**
 * Syarat giliran yang tidak ditunggui: pesan terjadwal. Berlaku sampai pengguna memulai giliran lain, jadi kerja latar yang
 * dimulai pesan itu pun tidak bisa memakai lebih dari jatahnya, atau diam-diam memakai mode chatnya.
 */

import type { PolicyRule } from "@griphub-code/core";

export type TermsPerm = "read" | "ask" | "bypass";

export interface TurnTerms {
	/** Nama jadwalnya, untuk riwayat dan kaki giliran. */
	name: string;
	/**
	 * `read`: hanya membaca dan menjalankan tes. `ask`: seperti mode chatnya, tetapi tidak pernah Bypass. `bypass`: dinyalakan
	 * sendiri di jadwal itu. Yang tidak diizinkan mengikuti [denyAfter], dan setiap penolakannya masuk hasil jadwalnya.
	 */
	perm: TermsPerm;
	/** Subagent bernama yang mengerjakannya. Agent utama hanya membaca, menyerahkan tugasnya, dan menyampaikan laporannya. */
	agent?: string;
	/** Perintah yang diizinkan hanya untuk jadwal ini. */
	rules: PolicyRule[];
	/** Tepat salah satu terisi: kredit, atau lama kerja di endpoint yang tidak mengenal kredit. */
	credits: number | null;
	ms: number | null;
	/** Pertanyaan agent yang tidak dijawab selama ini memakai yang disarankan. Null: menunggu. */
	answerAfter: number | null;
	/** Izin yang tidak dijawab selama ini dianggap ditolak, lalu kerjanya lanjut tanpa langkah itu. Nol: ditolak tanpa bertanya. */
	denyAfter: number;
}

/** Paling lama satu giliran jadwal menunggu pengguna, untuk pertanyaan apa pun. */
export const LONGEST_WAIT_MS = 12 * 60 * 60_000;

/** Satu langkah yang dilewati karena tidak ada yang mengizinkannya. */
export interface Refused {
	/** Perintah, berkas, situs, atau tool-nya. */
	what: string;
	/** Aturan yang akan meloloskannya bila ditambahkan ke jadwalnya. Tidak ada: hanya bisa diizinkan saat ditanya. */
	rule?: string;
}

export const MAX_REFUSED = 20;

/** Batas jadwal yang tercapai: berapa yang terpakai dari berapa. */
export type TermsLimit = { of: "credits" | "time"; used: number; limit: number };

export class TermsMeter {
	readonly terms: TurnTerms;
	private credits = 0;
	private worked = 0;
	private since: number | null = null;
	private waiting: number | null = null;
	/** Batasnya pernah tercapai. */
	over: TermsLimit | null = null;

	constructor(terms: TurnTerms) {
		this.terms = terms;
	}

	spend(credits: number): void {
		this.credits = Math.max(0, this.credits + credits);
	}

	get spent(): number {
		return this.credits;
	}

	/** Jam kerja: berhenti di antara dua giliran, dan selama menunggu jawaban pengguna. */
	start(now = Date.now()): void {
		this.since ??= now;
	}

	stop(now = Date.now()): void {
		this.worked = this.time(now);
		this.since = null;
		this.waiting = null;
	}

	pause(now = Date.now()): void {
		this.waiting ??= now;
	}

	resume(now = Date.now()): void {
		if (this.waiting !== null && this.since !== null) this.since += now - this.waiting;
		this.waiting = null;
	}

	time(now = Date.now()): number {
		return this.worked + (this.since === null ? 0 : (this.waiting ?? now) - this.since);
	}

	/** Boleh meminta sekali lagi, dengan perkiraan biaya [next]? */
	check(next: number, now = Date.now()): TermsLimit | null {
		const { credits, ms } = this.terms;
		if (credits !== null && (this.credits >= credits - 1e-9 || this.credits + next > credits)) this.over = { of: "credits", used: this.credits, limit: credits };
		else if (ms !== null && this.time(now) >= ms) this.over = { of: "time", used: this.time(now), limit: ms };
		else return null;
		return this.over;
	}
}
