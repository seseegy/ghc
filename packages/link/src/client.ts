/**
 * Klien protokol agent GripHub di server (`griphub-attach`), dari sisi ghc.
 *
 * Perilaku yang diikuti, sesuai host v1.0.165 (`agent/src/transport.ts`) dan app (`lib/agent/agent_client.dart`):
 *   - host mengirim `hello_server` lalu `ready`, dan tidak mengirim apa pun lagi sampai klien mengirim `resume`;
 *   - `resume {since, epoch}` memutar ulang record yang terlewat lalu langsung pindah ke siaran langsung; jawabannya
 *     `{replayed, gap, seq, epoch}`. `gap` berarti keadaan harus dimuat ulang (`state`, `messages`, `approvals_pending`);
 *   - record yang bisa diputar ulang membawa `seq`; yang sudah terlihat dibuang, supaya tidak ada yang ganda;
 *   - host mengirim `ping` tiap 15 detik dan memutus klien yang diam 45 detik. Klien menjawab `ping {background}`;
 *   - `kicked`: perangkat lain mengambil sambungan. Klien berhenti dan tidak menyambung sendiri;
 *   - perintah yang sedang di jalan saat sambungan putus mungkin sudah dijalankan host. Host versi sekarang tidak
 *     mengenal `clientMsgId`, jadi perintah itu tidak pernah dikirim ulang otomatis.
 */

import { EventEmitter } from "node:events";
import { encode, LineBuffer, LineTooLong, parseRecord } from "./frame.ts";

export const PROTOCOL = 1;

/** Satu sambungan yang sudah terbuka ke host. */
export interface Wire {
	write(line: string): void;
	close(): void;
	onData(cb: (chunk: string) => void): void;
	/** Sekali saja. `reason` berisi penjelasan dari sisi lain bila ada (stderr `ssh`/`griphub-attach`). */
	onClose(cb: (info: { code?: number | null; reason?: string }) => void): void;
}

export type LinkErrorKind =
	| "host_down" // griphub-attach keluar 3: daemon tidak berjalan
	| "unreachable" // jaringan, waktu habis
	| "host_key_changed" // identitas server berubah: berhenti, tanpa pilihan "terima saja"
	| "auth" // kunci ditolak
	| "not_setup" // tidak ada griphub-attach
	| "protocol" // host bicara protokol yang tidak dikenal
	| "no_ssh" // ssh tidak terpasang
	| "other";

const FATAL: ReadonlySet<LinkErrorKind> = new Set(["host_key_changed", "auth", "not_setup", "protocol", "no_ssh"]);

export class LinkError extends Error {
	readonly kind: LinkErrorKind;
	constructor(kind: LinkErrorKind, message: string) {
		super(message);
		this.kind = kind;
	}
	get fatal(): boolean {
		return FATAL.has(this.kind);
	}
}

/** Perintah yang jawabannya tidak pernah datang. */
export type CommandErrorCode = "maybe_delivered" | "not_connected" | "timeout" | "host" | "kicked";

export class CommandError extends Error {
	readonly code: CommandErrorCode;
	readonly hostCode?: string;
	constructor(code: CommandErrorCode, message: string, hostCode?: string) {
		super(message);
		this.code = code;
		this.hostCode = hostCode;
	}
}

export type Dial = () => Promise<Wire>;

export type Status =
	| { state: "connecting"; attempt: number }
	| { state: "live"; first: boolean; gap: boolean; replayed: number }
	| { state: "waiting"; attempt: number; retryInMs: number; error: LinkError }
	| { state: "kicked" }
	| { state: "failed"; error: LinkError }
	| { state: "closed" };

export interface HelloServer {
	protocol: number;
	mode?: string;
	epoch: string;
	seq: number;
	firstSeq: number;
	hostVersion?: string;
	bundleStamp?: string;
	features?: string[];
}

export interface ClientOptions {
	dial: Dial;
	/** Jeda sambung ulang, sama dengan app: 1, 2, 4, 8, 16, 30 detik. */
	backoffMs?: number[];
	/** Tanpa ketikan selama ini, klien melapor `background:true` (rancangan sinkron 8.4). */
	backgroundAfterMs?: number;
	/** Tidak ada apa pun dari host selama ini berarti sambungan mati (host mengirim ping tiap 15 detik). */
	silenceMs?: number;
	helloTimeoutMs?: number;
	now?: () => number;
}

interface Pending {
	resolve: (v: any) => void;
	reject: (e: Error) => void;
	type: string;
	timer?: NodeJS.Timeout;
}

/**
 * Peristiwa: `status` (Status), `record` (record host selain jawaban, sudah tanpa yang ganda), `resync` (keadaan harus
 * dimuat ulang), `ready` (record `ready`).
 */
export class HubClient extends EventEmitter {
	private wire: Wire | null = null;
	private live = false;
	private stopped = false;
	private kicked = false;
	private loop: Promise<void> | null = null;
	private nextId = 1;
	private pending = new Map<number, Pending>();
	private epoch: string | null = null;
	private lastSeq = 0;
	private lastHeard = 0;
	private lastTouch: number;
	private watchdog?: NodeJS.Timeout;
	private wake?: () => void;
	hello: HelloServer | null = null;
	readonly backoff: number[];

	private readonly o: ClientOptions;

	constructor(o: ClientOptions) {
		super();
		this.o = o;
		this.backoff = o.backoffMs ?? [1000, 2000, 4000, 8000, 16000, 30000];
		this.lastTouch = this.now();
	}

	private now(): number {
		return this.o.now?.() ?? Date.now();
	}

	get connected(): boolean {
		return this.live;
	}

	/** Nomor record terakhir yang sudah diterima, untuk uji. */
	get position(): { epoch: string | null; seq: number } {
		return { epoch: this.epoch, seq: this.lastSeq };
	}

	/** Pengguna baru saja mengetik atau menekan tombol. */
	touch() {
		this.lastTouch = this.now();
	}

	get background(): boolean {
		return this.now() - this.lastTouch > (this.o.backgroundAfterMs ?? 5 * 60_000);
	}

	start(): Promise<void> {
		this.loop ??= this.run();
		return this.loop;
	}

	/** Menutup sambungan; agent di server tetap bekerja. */
	stop() {
		this.stopped = true;
		this.wake?.();
		this.wire?.close();
	}

	/** Coba sambung lagi sekarang, tanpa menunggu jeda. */
	retryNow() {
		this.wake?.();
	}

	private status(s: Status) {
		this.emit("status", s);
	}

	private async run(): Promise<void> {
		let attempt = 0;
		while (!this.stopped && !this.kicked) {
			this.status({ state: "connecting", attempt });
			let error: LinkError | null = null;
			let wasLive = false;
			try {
				wasLive = await this.session(attempt === 0 && this.epoch === null);
			} catch (e) {
				error = e instanceof LinkError ? e : new LinkError("other", String((e as Error)?.message ?? e));
			}
			if (this.stopped || this.kicked) break;
			if (error?.fatal) {
				this.status({ state: "failed", error });
				this.stopped = true;
				break;
			}
			if (wasLive) attempt = 0;
			const wait = this.backoff[Math.min(attempt, this.backoff.length - 1)]!;
			attempt++;
			this.status({ state: "waiting", attempt, retryInMs: wait, error: error ?? new LinkError("unreachable", "connection lost") });
			await new Promise<void>((resolve) => {
				const t = setTimeout(resolve, wait);
				this.wake = () => {
					clearTimeout(t);
					resolve();
				};
			});
			this.wake = undefined;
		}
		this.status(this.kicked ? { state: "kicked" } : { state: "closed" });
	}

	/** Satu sambungan dari buka sampai putus. Mengembalikan apakah sempat siaran langsung. */
	private async session(first: boolean): Promise<boolean> {
		const wire = await this.o.dial();
		this.wire = wire;
		const lines = new LineBuffer();
		let reachedLive = false;
		let closeReason: string | undefined;
		let closeCode: number | null | undefined;
		const closed = new Promise<void>((resolve) =>
			wire.onClose((info) => {
				closeReason = info.reason;
				closeCode = info.code;
				resolve();
			}),
		);
		let helloResolve!: (h: HelloServer) => void;
		const helloSeen = new Promise<HelloServer>((r) => (helloResolve = r));
		wire.onData((chunk) => {
			this.lastHeard = this.now();
			let got: string[];
			try {
				got = lines.push(chunk);
			} catch (e) {
				if (e instanceof LineTooLong) wire.close();
				return;
			}
			for (const line of got) {
				const rec = parseRecord(line);
				if (!rec) continue;
				if (rec.type === "hello_server") helloResolve(rec as HelloServer);
				else this.receive(rec);
			}
		});
		this.lastHeard = this.now();
		this.watchdog = setInterval(() => {
			if (this.now() - this.lastHeard > (this.o.silenceMs ?? 50_000)) wire.close();
		}, 1000);
		this.watchdog.unref();
		try {
			const hello = await Promise.race([
				helloSeen,
				closed.then(() => {
					throw explainClose(closeCode, closeReason);
				}),
				sleep(this.o.helloTimeoutMs ?? 20_000).then(() => {
					throw new LinkError("unreachable", "no greeting from the host");
				}),
			]);
			if (hello.protocol !== PROTOCOL) throw new LinkError("protocol", `the host speaks protocol ${hello.protocol}`);
			this.hello = hello;
			this.live = true;
			const resumeFrom = this.epoch === null ? null : this.lastSeq;
			const answer = (await this.request("resume", { since: resumeFrom, ...(this.epoch ? { epoch: this.epoch } : {}) }, { timeoutMs: 30_000 })) as {
				replayed?: number;
				gap?: boolean;
				seq?: number;
				epoch?: string;
			};
			const gap = answer?.gap === true;
			const seq = typeof answer?.seq === "number" ? answer.seq : this.lastSeq;
			if (gap || this.epoch !== (answer?.epoch ?? hello.epoch)) this.lastSeq = seq;
			else this.lastSeq = Math.max(seq, this.lastSeq);
			this.epoch = answer?.epoch ?? hello.epoch;
			reachedLive = true;
			this.status({ state: "live", first, gap: gap && resumeFrom !== null, replayed: answer?.replayed ?? 0 });
			if (gap && resumeFrom !== null) this.emit("resync", "gap");
			await closed;
			return true;
		} catch (e) {
			if (e instanceof CommandError && e.code === "kicked") return reachedLive;
			if (e instanceof CommandError) {
				await Promise.race([closed, sleep(10)]);
				throw explainClose(closeCode, closeReason);
			}
			throw e;
		} finally {
			clearInterval(this.watchdog);
			this.live = false;
			this.wire = null;
			wire.close();
			this.failPending(this.kicked ? "kicked" : "maybe_delivered");
		}
	}

	private receive(rec: Record<string, any>) {
		switch (rec.type) {
			case "response": {
				const p = this.pending.get(rec.id);
				if (!p) return;
				this.pending.delete(rec.id);
				clearTimeout(p.timer);
				if (rec.ok) p.resolve(rec.data);
				else p.reject(new CommandError("host", String(rec.error ?? "error"), rec.code));
				return;
			}
			case "ping":
				this.send({ type: "ping", background: this.background });
				return;
			case "pong":
				return;
			case "kicked":
				this.kicked = true;
				this.status({ state: "kicked" });
				this.wire?.close();
				return;
			case "ready":
				this.emit("ready", rec);
				return;
		}
		if (typeof rec.seq === "number") {
			if (rec.seq <= this.lastSeq && this.epoch !== null && this.hello?.epoch === this.epoch) return;
			this.lastSeq = rec.seq;
		}
		this.emit("record", rec);
	}

	private send(rec: object): boolean {
		if (!this.wire) return false;
		try {
			this.wire.write(encode(rec));
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Mengirim satu perintah dan menunggu jawabannya. Bila sambungan putus sebelum jawaban datang, galatnya
	 * `maybe_delivered`: host mungkin sudah menjalankannya.
	 */
	request(type: string, fields: object = {}, opts: { timeoutMs?: number } = {}): Promise<any> {
		if (!this.live || !this.wire) return Promise.reject(new CommandError("not_connected", "not connected"));
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			const p: Pending = { resolve, reject, type };
			if (opts.timeoutMs) {
				p.timer = setTimeout(() => {
					this.pending.delete(id);
					reject(new CommandError("timeout", `${type}: no answer`));
				}, opts.timeoutMs);
				p.timer.unref();
			}
			this.pending.set(id, p);
			if (!this.send({ ...fields, id, type })) {
				this.pending.delete(id);
				clearTimeout(p.timer);
				reject(new CommandError("not_connected", "not connected"));
			}
		});
	}

	private failPending(code: "maybe_delivered" | "kicked") {
		for (const [id, p] of this.pending) {
			clearTimeout(p.timer);
			p.reject(new CommandError(code, `${p.type}: the connection dropped before the host answered`));
			this.pending.delete(id);
		}
	}
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

/** Menerjemahkan cara sambungan berakhir menjadi galat yang bisa dijelaskan ke pengguna. */
export function explainClose(code: number | null | undefined, reason = ""): LinkError {
	const r = reason.toLowerCase();
	if (/remote host identification has changed|host key verification failed|host key for .* has changed/.test(r)) {
		return new LinkError("host_key_changed", reason.trim());
	}
	if (/permission denied|too many authentication failures/.test(r)) return new LinkError("auth", reason.trim());
	if (code === 3 || /the host is not running/.test(r)) return new LinkError("host_down", reason.trim() || "the agent on the server is not running");
	if (code === 127 || /griphub-attach: (no such file|not found)|command not found/.test(r)) return new LinkError("not_setup", reason.trim());
	if (/could not resolve|connection refused|timed out|no route to host|network is unreachable|connection closed by|connection reset/.test(r)) {
		return new LinkError("unreachable", reason.trim());
	}
	return new LinkError("unreachable", reason.trim() || "connection closed");
}
