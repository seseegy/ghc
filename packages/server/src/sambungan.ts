/** Satu sambungan HP di soket layanan: baris masuk yang dibatasi, tanda hidup, dan antrean keluar yang tidak bisa membengkak. */

import type { Socket } from "node:net";
import { type FromServer, LIMITS, TIMES } from "@griphub-code/link/hp";

/** Memotong baris dari potongan mentah. Baris yang terlalu panjang dilewati sampai akhirnya, tanpa memutus sambungan. */
export class Pemotong {
	private parts: Buffer[] = [];
	private size = 0;
	private skipping = false;
	private readonly max: number;

	constructor(max: number) {
		this.max = max;
	}

	/** Null: satu baris yang terlalu panjang sudah dilewati. */
	push(chunk: Buffer): (string | null)[] {
		const out: (string | null)[] = [];
		let start = 0;
		for (let nl = chunk.indexOf(10); nl >= 0; nl = chunk.indexOf(10, start)) {
			const piece = chunk.subarray(start, nl);
			start = nl + 1;
			if (this.skipping || this.size + piece.length > this.max) out.push(null);
			else {
				const line = (this.parts.length ? Buffer.concat([...this.parts, piece]) : piece).toString("utf8").trim();
				if (line) out.push(line);
			}
			this.parts = [];
			this.size = 0;
			this.skipping = false;
		}
		const rest = chunk.subarray(start);
		if (!this.skipping && rest.length) {
			this.size += rest.length;
			if (this.size > this.max) {
				this.skipping = true;
				this.parts = [];
			} else this.parts.push(Buffer.from(rest));
		}
		return out;
	}
}

export interface Waktu {
	hello: number;
	ping: number;
	silent: number;
}

export interface SambunganHost {
	line: (s: Sambungan, line: string) => void;
	/** Satu baris yang terlalu panjang dibuang. */
	tooLong: (s: Sambungan) => void;
	/** Lebih dari yang boleh dalam satu detik. */
	tooMany: (s: Sambungan, line: string) => void;
	/** Antrean keluarnya sudah kosong lagi. */
	drained: (s: Sambungan) => void;
	closed: (s: Sambungan, why: string) => void;
}

let serial = 0;

export class Sambungan {
	readonly id = `s${++serial}`;
	readonly since = Date.now();
	/** Diisi setelah `hello` diterima. */
	device: string | null = null;
	lang: "id" | "en" = "id";
	/** Versi app-nya, dari `hello`. */
	app = "0.1.0";
	/** Yang disebut jembatan di baris pertamanya. */
	claims: { device?: string; pairing?: string } | null = null;
	/** Sedang pairing: tanda hidupnya dijaga seperti perangkat. */
	pairing = false;
	/** Baris berikutnya milik perintah di server ini, seperti `griphub hp`. Tidak dihitung diam: ia hanya menunggu. */
	local: ((line: string) => void) | null = null;
	lines = 0;
	/** Kabari sekali begitu antrean keluarnya kosong. */
	tellEmpty = false;
	private readonly socket: Socket;
	private readonly h: SambunganHost;
	private readonly times: Waktu;
	private readonly cut: Pemotong;
	private heard = Date.now();
	private sent = Date.now();
	private timer: NodeJS.Timeout;
	private allowance: number = LIMITS.perSecond;
	private refilled = Date.now();
	private ended = false;
	private why = "closed";

	constructor(socket: Socket, h: SambunganHost, times: Waktu = TIMES, maxLine: number = LIMITS.line) {
		this.socket = socket;
		this.h = h;
		this.times = times;
		this.cut = new Pemotong(maxLine);
		socket.on("data", (b: Buffer) => this.data(b));
		socket.on("error", (e) => (this.why = (e as NodeJS.ErrnoException).code ?? "error"));
		socket.on("end", () => this.close("ended"));
		socket.on("close", () => {
			clearInterval(this.timer);
			this.ended = true;
			this.h.closed(this, this.why);
		});
		this.timer = setInterval(() => this.tick(), Math.min(1_000, Math.max(5, Math.min(times.ping, times.silent, times.hello) / 5)));
		this.timer.unref();
	}

	private data(b: Buffer): void {
		this.heard = Date.now();
		for (const line of this.cut.push(b)) {
			if (this.ended) return;
			this.lines++;
			if (this.local) this.local(line ?? "");
			else if (line === null) this.h.tooLong(this);
			// Potongan lampiran dikirim satu per satu dan menunggu jawaban, jadi lajunya sudah diatur jaringannya.
			else if (!line.startsWith('{"t":"blob.put"') && !this.allowed()) this.h.tooMany(this, line);
			else this.h.line(this, line);
		}
	}

	private allowed(): boolean {
		const now = Date.now();
		this.allowance = Math.min(LIMITS.perSecond, this.allowance + ((now - this.refilled) * LIMITS.perSecond) / 1000);
		this.refilled = now;
		if (this.allowance < 1) return false;
		this.allowance--;
		return true;
	}

	/** HP bisa membeku tanpa pamit, jadi yang memutus sambungan mati selalu sisi ini. */
	private tick(): void {
		const now = Date.now();
		if (this.local) return;
		const known = this.device !== null || this.pairing;
		if (!known && now - this.since > this.times.hello) return this.close("no hello");
		if (now - this.heard > this.times.silent) return this.close("silent");
		if (known && now - this.heard > this.times.ping && now - this.sent > this.times.ping / 2) this.send({ t: "ping" });
	}

	get open(): boolean {
		return !this.ended;
	}

	/** Yang belum terkirim. */
	get waiting(): number {
		return this.socket.writableLength;
	}

	send(m: FromServer | Record<string, unknown>): void {
		if (this.ended) return;
		this.sent = Date.now();
		this.socket.write(`${JSON.stringify(m)}\n`, () => {
			if (!this.tellEmpty || this.socket.writableLength) return;
			this.tellEmpty = false;
			this.h.drained(this);
		});
	}

	/** Jawaban panjang dipecah, dan setiap potongan menunggu giliran supaya tulisan yang mengalir bisa lewat di antaranya. */
	reply(re: number, data: unknown): void {
		if (data === undefined) return this.send({ t: "ok", re });
		const whole = JSON.stringify(data);
		if (whole.length <= LIMITS.part) return this.send({ t: "ok", re, data });
		const n = Math.ceil(whole.length / LIMITS.part);
		let i = 0;
		const next = () => {
			if (this.ended) return;
			if (this.waiting > LIMITS.part) return void this.socket.once("drain", next);
			this.send({ t: "part", re, i, n, data: whole.slice(i * LIMITS.part, (i + 1) * LIMITS.part) });
			if (++i < n) setImmediate(next);
		};
		next();
	}

	/** Mengirim yang tersisa, lalu menutup. HP yang tidak membaca tidak ditunggu lama. */
	close(why: string): void {
		if (this.ended) return;
		this.ended = true;
		this.why = why;
		clearInterval(this.timer);
		this.socket.end();
		setTimeout(() => this.socket.destroy(), 1_000).unref();
	}
}
