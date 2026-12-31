/**
 * Penerima di sisi app: menyapa, menyusul, dan menyimpan pesan di kotak keluar sampai layanan menyatakannya tersimpan.
 * App di HP mengikuti aturan yang sama. Dipakai klien uji di terminal dan tes.
 */

import type { Duplex } from "node:stream";
import { type ChatRow, Cermin, type FromServer, HP_VERSION, readServer, type Server } from "@griphub-code/link/hp";

export interface Pesanan {
	ref: string;
	text: string;
	how?: "steer" | "queue";
	images?: { sha: string; mime: string }[];
	files?: { sha: string; name: string; size: number }[];
	shared?: boolean;
	/** Chat baru di folder ini, bukan pesan di chat yang ada. */
	folder?: string;
	mode?: string;
	model?: string;
}

/** Jawaban `error` dari layanan. */
export class GalatKlien extends Error {
	readonly code: string;
	readonly data: any;
	constructor(m: Server<"error">) {
		super(m.text);
		this.code = m.code;
		this.data = m.data;
	}
}

export class Terputus extends Error {
	constructor() {
		super("connection lost");
	}
}

export class Klien {
	readonly app: string;
	lang: "id" | "en";
	readonly chats = new Map<string, Cermin>();
	readonly rows = new Map<string, ChatRow>();
	/** Yang belum dinyatakan tersimpan; dikirim lagi setiap kali tersambung. */
	readonly outbox = new Map<string, { chat: string | null; m: Pesanan; done: (chat: string) => void; fail: (e: Error) => void }>();
	welcome: Server<"welcome"> | null = null;
	account: Server<"account"> | null = null;
	bye: Server<"bye">["why"] | null = null;
	/** Semua pesan, untuk yang ingin mengamati. */
	onMessage: (m: FromServer) => void = () => {};
	private stream: Duplex | null = null;
	private buffer = "";
	private n = 0;
	private waiting = new Map<number, { done: (data: any) => void; fail: (e: Error) => void }>();
	private parts = new Map<number, string[]>();
	private started = false;

	constructor(o: { app?: string; lang?: "id" | "en" } = {}) {
		this.app = o.app ?? "0.1.0";
		this.lang = o.lang ?? "id";
	}

	/** Kabar untuk seluruh server, bukan untuk satu chat. */
	readonly notices: { code: string; text: string }[] = [];

	get connected(): boolean {
		return this.stream !== null && this.started;
	}

	/** Memakai [stream] sebagai sambungan baru, lalu menyusul: chat yang terbuka dilanjutkan dan kotak keluar dikirim lagi. */
	async attach(stream: Duplex): Promise<Server<"welcome">> {
		this.drop();
		this.stream = stream;
		this.buffer = "";
		this.started = false;
		this.bye = null;
		stream.on("data", (b: Buffer) => this.stream === stream && this.data(b));
		const gone = () => {
			if (this.stream === stream) this.drop();
		};
		stream.on("close", gone);
		stream.on("end", gone);
		stream.on("error", gone);
		const w = (await this.request({ t: "hello", v: HP_VERSION, app: this.app, lang: this.lang })) as Server<"welcome">;
		for (const [id, c] of this.chats) void this.open(id, c.tip ?? undefined).catch(() => {});
		for (const x of this.outbox.values()) this.post(x);
		return w;
	}

	private drop(): void {
		const s = this.stream;
		this.stream = null;
		this.started = false;
		this.parts.clear();
		for (const w of this.waiting.values()) w.fail(new Terputus());
		this.waiting.clear();
		s?.destroy();
	}

	close(): void {
		this.drop();
	}

	/** Menulis sepotong baris, seperti sambungan yang putus di tengah kiriman. */
	half(text: string): void {
		this.stream?.write(text);
	}

	/** Berhenti membaca, seperti app yang dibekukan HP. */
	pause(on: boolean): void {
		if (on) this.stream?.pause();
		else this.stream?.resume();
	}

	private data(b: Buffer): void {
		this.buffer += b.toString("latin1");
		for (let nl = this.buffer.indexOf("\n"); nl >= 0; nl = this.buffer.indexOf("\n")) {
			const line = Buffer.from(this.buffer.slice(0, nl), "latin1").toString("utf8");
			this.buffer = this.buffer.slice(nl + 1);
			// `.bashrc` di sebagian server mencetak tulisan sebelum programnya jalan.
			if (!this.started && !/"t":"(?:welcome|error|bye)"/.test(line)) continue;
			this.receive(readServer(line));
		}
	}

	private receive(m: FromServer): void {
		switch (m.t) {
			case "welcome":
				this.started = true;
				this.welcome = m;
				this.answer(m.re, m);
				break;
			case "ping":
				this.write({ t: "pong" });
				break;
			case "ok":
				this.answer(m.re, m.data);
				break;
			case "part": {
				const all = this.parts.get(m.re) ?? [];
				all[m.i] = m.data;
				this.parts.set(m.re, all);
				if (m.i === m.n - 1) {
					this.parts.delete(m.re);
					this.answer(m.re, JSON.parse(all.join("")));
				}
				break;
			}
			case "error":
				if (m.re !== undefined) {
					this.waiting.get(m.re)?.fail(new GalatKlien(m));
					this.waiting.delete(m.re);
				}
				break;
			case "prompt.ack":
				if (m.re !== undefined) this.answer(m.re, m);
				break;
			case "chats":
				for (const r of m.rows) this.rows.set(r.chat, r);
				break;
			case "chat.meta":
				this.rows.set(m.row.chat, m.row);
				break;
			case "chat.gone":
				this.rows.delete(m.chat);
				break;
			case "notice":
				if (m.chat === undefined) this.notices.push({ code: m.code, text: m.text });
				break;
			case "account":
				this.account = m;
				break;
			case "bye":
				this.bye = m.why;
				break;
			default:
				break;
		}
		if ("chat" in m && m.chat !== undefined) this.chats.get(m.chat)?.apply(m);
		this.onMessage(m);
	}

	private answer(re: number, data: unknown): void {
		this.waiting.get(re)?.done(data);
		this.waiting.delete(re);
	}

	write(m: Record<string, unknown>): void {
		this.stream?.write(`${JSON.stringify(m)}\n`);
	}

	request(m: Record<string, unknown> & { t: string }): Promise<any> {
		if (!this.stream) return Promise.reject(new Terputus());
		const id = ++this.n;
		return new Promise((done, fail) => {
			this.waiting.set(id, { done, fail });
			const { t, ...rest } = m;
			this.write({ t, id, ...rest });
		});
	}

	/** Membuka chat dan menontonnya. [after]: entri terakhir yang sudah dimiliki. */
	async open(chat: string, after?: string, limit?: number): Promise<Cermin> {
		let c = this.chats.get(chat);
		if (!c) this.chats.set(chat, (c = new Cermin(chat)));
		await this.request({ t: "chat.open", chat, ...(after && { after }), ...(limit && { limit }) });
		return c;
	}

	async leave(chat: string): Promise<void> {
		this.chats.delete(chat);
		await this.request({ t: "chat.close", chat });
	}

	/** Selesai begitu pesannya tersimpan di server, walau sambungannya putus berkali-kali di antaranya. */
	send(chat: string | null, m: Pesanan): Promise<string> {
		return new Promise((done, fail) => {
			const x = { chat, m, done, fail };
			this.outbox.set(m.ref, x);
			if (this.connected) this.post(x);
		});
	}

	private post(x: { chat: string | null; m: Pesanan; done: (chat: string) => void; fail: (e: Error) => void }): void {
		const { ref, text, how = "steer", images, files, shared, folder, mode, model } = x.m;
		const extra = { ...(images && { images }), ...(files && { files }), ...(shared && { shared }) };
		const p = x.chat === null ? this.request({ t: "chat.new", folder, ref, text, ...extra, ...(mode && { mode }), ...(model && { model }) }) : this.request({ t: "prompt", chat: x.chat, ref, text, how, ...extra });
		p.then(
			(ack) => {
				this.outbox.delete(ref);
				x.done(ack.chat);
			},
			(e) => {
				// Putus: tetap di kotak keluar. Ditolak: pengguna yang memutuskan.
				if (e instanceof Terputus) return;
				this.outbox.delete(ref);
				x.fail(e);
			},
		);
	}
}
