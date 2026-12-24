/**
 * Pairing satu HP. Kunci sekali pakai dari kode QR hanya membuka percakapan ini, dan perangkat baru ditambahkan setelah
 * dua sisi menyetujui empat kata yang sama: Sama di HP, dan Y di terminal server (atau di app yang sudah tersambung).
 *
 * Yang mendapat tautannya saja tidak bisa masuk: persetujuan di sisi server tidak pernah bisa datang dari sambungan
 * pairing itu sendiri. Hanya satu sambungan yang boleh memakai satu kode, dan kodenya langsung dihapus begitu dipakai.
 */

import { generateKeyPairSync, randomBytes, timingSafeEqual } from "node:crypto";
import { commitment, fourWords, HP_VERSION, LIMITS, MIN_APP, olderThan, type Phone } from "@griphub-code/link/hp";
import { isPhoneKey } from "./kunci.ts";
import type { Perangkat } from "./perangkat.ts";
import type { Sambungan } from "./sambungan.ts";
import { Galat } from "./teks.ts";

export const PAIRING_MS = 10 * 60_000;
/** Lama empat kata menunggu dijawab di kedua sisi. */
const CONFIRM_MS = 3 * 60_000;
/** Kode yang boleh berlaku bersamaan. */
const AT_ONCE = 3;

export type Usai = "ok" | "refused" | "differs" | "lost" | "expired" | "cancelled" | "failed" | "proof";
/** Kabar untuk yang memulai pairing. */
export type Kabar =
	| { stage: "phone"; name: string }
	| { stage: "ask"; name: string; words: string[] }
	/** Sudah disetujui di HP, tinggal sisi ini. */
	| { stage: "same" }
	| { stage: "over"; why: Usai; name?: string; device?: string };

/** Yang memulai, dan satu-satunya yang boleh menyetujui: terminal di server, atau HP yang sudah tersambung. */
export type Pemulai = { terminal: Sambungan } | { device: string };

export interface PairingHost {
	devices: () => Perangkat[];
	/** Baris sementara di authorized_keys. */
	open: (id: string, key: string, until: Date) => Promise<void>;
	shut: (id: string) => Promise<void>;
	/** Menambahkan perangkatnya, setelah kedua sisi setuju. */
	join: (d: { name: string; key: string }) => Promise<Perangkat>;
	tell: (to: Pemulai, id: string, k: Kabar) => void;
	log: (what: string, data: Record<string, string | number>) => void;
	fail: (where: string, e: unknown) => void;
	name: () => string;
	version: string;
}

interface Sesi {
	id: string;
	by: Pemulai;
	/** `ssh-ed25519 <sidik>` kunci server, seperti di tautannya. */
	host: string;
	once: string;
	until: number;
	timer: NodeJS.Timeout;
	phone: Sambungan | null;
	name: string;
	commit: string;
	nonceServer: string;
	noncePhone: string;
	key: string;
	words: string[];
	same: boolean;
	yes: boolean;
	over: boolean;
}

const short = () => randomBytes(8).readBigUInt64BE().toString(36).padStart(13, "0").slice(-10);
export const newId = (kind: "d" | "p"): string => `${kind}_${short()}`;

/** Nama dari HP tampil di terminal dan daftar, jadi hanya huruf yang terlihat, dan pendek. */
export function deviceName(raw: string, taken: string[] = []): string {
	const base = [...raw.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replace(/\s+/g, " ").trim()].slice(0, 40).join("").trim() || "HP";
	const used = new Set(taken.map((n) => n.toLowerCase()));
	let name = base;
	for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
	return name;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const starter = (a: Pemulai, b: Pemulai) => ("terminal" in a ? "terminal" in b && a.terminal === b.terminal : "device" in b && a.device === b.device);

export class Pairing {
	private readonly all = new Map<string, Sesi>();
	private readonly h: PairingHost;
	private readonly times: { code: number; confirm: number };

	constructor(h: PairingHost, times = { code: PAIRING_MS, confirm: CONFIRM_MS }) {
		this.h = h;
		this.times = times;
	}

	get open(): number {
		return this.all.size;
	}

	/** Membuat kode baru. Kunci rahasianya hanya dikembalikan ke pemulainya, tidak disimpan di mana pun. */
	async start(by: Pemulai, host: string): Promise<{ pairing: string; seed: string; until: number }> {
		if (this.h.devices().length >= LIMITS.devices) throw new Galat("pair", "pair_full");
		// Menekan "tambah HP" dua kali mengganti kode yang belum dipakai, bukan menumpuknya.
		for (const x of [...this.all.values()]) if (starter(x.by, by) && !x.phone) await this.end(x, "cancelled", true);
		if (this.all.size >= AT_ONCE) throw new Galat("pair", "pair_busy");
		const { privateKey } = generateKeyPairSync("ed25519");
		const jwk = privateKey.export({ format: "jwk" });
		const pub = Buffer.from(jwk.x!, "base64url");
		const part = (b: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b]);
		const once = `ssh-ed25519 ${Buffer.concat([part(Buffer.from("ssh-ed25519")), part(pub)]).toString("base64")}`;
		const id = newId("p");
		const until = Date.now() + this.times.code;
		const x: Sesi = {
			id, by, host, once, until, timer: setTimeout(() => void this.end(x, "expired"), this.times.code), phone: null, name: "HP", commit: "", nonceServer: "", noncePhone: "", key: "", words: [], same: false, yes: false, over: false,
		};
		this.all.set(id, x);
		try {
			await this.h.open(id, once, new Date(until));
		} catch (e) {
			this.forget(x);
			throw e;
		}
		// Pemulainya bisa pergi selagi barisnya ditulis.
		if (x.over) await this.h.shut(id);
		this.h.log("pair", { do: "start", pairing: id });
		return { pairing: id, seed: jwk.d!, until };
	}

	private mine(s: Sambungan): Sesi {
		const x = this.all.get(s.claims?.pairing ?? "");
		if (!x || x.over || x.phone !== s) throw new Galat("pair", "pair_old");
		return x;
	}

	/** Pesan pairing dari HP. Sambungan perangkat biasa tidak pernah sampai ke sini. */
	phone(s: Sambungan, m: Phone<"pair.hello" | "pair.reveal" | "pair.same">): void {
		if (m.t === "pair.hello") return this.hello(s, m);
		const x = this.mine(s);
		if (m.t === "pair.reveal") {
			if (x.words.length) throw new Galat("bad_message", "bad_message");
			if (!isPhoneKey(m.key) || !same(commitment(m.nonce, m.key), x.commit)) return void this.end(x, "proof");
			[x.noncePhone, x.key] = [m.nonce, m.key];
			x.words = fourWords({ host: x.host, once: x.once, phone: x.key, noncePhone: x.noncePhone, nonceServer: x.nonceServer });
			clearTimeout(x.timer);
			x.timer = setTimeout(() => void this.end(x, "expired"), this.times.confirm);
			s.reply(m.id, undefined);
			this.h.log("pair", { do: "ask", pairing: x.id });
			return this.h.tell(x.by, x.id, { stage: "ask", name: x.name, words: x.words });
		}
		if (!x.words.length) throw new Galat("bad_message", "bad_message");
		s.reply(m.id, undefined);
		if (!m.ok) return void this.end(x, "differs");
		if (x.same) return;
		x.same = true;
		this.h.tell(x.by, x.id, { stage: "same" });
		void this.both(x);
	}

	private hello(s: Sambungan, m: Phone<"pair.hello">): void {
		s.lang = m.lang;
		const x = this.all.get(s.claims?.pairing ?? "");
		// Yang pertama menyapa memakai kodenya; yang kedua, siapa pun itu, ditolak.
		if (!x || x.over || x.phone) throw new Galat("pair", x?.phone ? "pair_used" : "pair_old");
		if (m.v !== HP_VERSION || olderThan(m.app, MIN_APP)) throw new Galat("version", "version", { v: HP_VERSION, minApp: MIN_APP });
		x.phone = s;
		s.pairing = true;
		x.name = deviceName(m.name, this.h.devices().map((d) => d.name));
		x.commit = m.commit;
		x.nonceServer = randomBytes(32).toString("hex");
		// Kodenya sudah terpakai: sejak sekarang sshd pun menolaknya. Sambungan yang ini tetap hidup.
		void this.h.shut(x.id).catch((e) => this.h.fail("pairing", e));
		s.send({ t: "pair.nonce", re: m.id, nonce: x.nonceServer, nama: this.h.name(), versi: this.h.version });
		this.h.log("pair", { do: "phone", pairing: x.id });
		this.h.tell(x.by, x.id, { stage: "phone", name: x.name });
	}

	/** Persetujuan di sisi server, hanya dari yang memulainya. */
	approve(by: Pemulai, id: string, ok: boolean): void {
		const x = this.all.get(id);
		if (!x || x.over || !starter(x.by, by)) throw new Galat("pair", "pair_old");
		// Belum ada kata yang bisa dicocokkan, jadi belum ada yang bisa disetujui.
		if (!x.words.length && ok) throw new Galat("pair", "pair_early");
		if (!ok) return void this.end(x, x.words.length ? "refused" : "cancelled");
		x.yes = true;
		void this.both(x);
	}

	private async both(x: Sesi): Promise<void> {
		if (x.over || !x.same || !x.yes) return;
		x.over = true;
		this.forget(x);
		try {
			if (this.h.devices().length >= LIMITS.devices) throw new Galat("pair", "pair_full");
			const d = await this.h.join({ name: x.name, key: x.key });
			x.phone?.send({ t: "pair.done", device: d.id, name: d.name });
			x.phone?.close("paired");
			this.h.log("pair", { do: "done", pairing: x.id, device: d.id });
			this.h.tell(x.by, x.id, { stage: "over", why: "ok", name: d.name, device: d.id });
		} catch (e) {
			this.h.fail("pairing", e);
			this.refuse(x, "failed");
			this.h.tell(x.by, x.id, { stage: "over", why: "failed" });
		}
	}

	private refuse(x: Sesi, why: Usai): void {
		if (!x.phone) return;
		const say = why === "expired" ? "pair_old" : why === "refused" ? "pair_refused" : why === "differs" ? "pair_differs" : why === "cancelled" ? "pair_cancelled" : why === "proof" ? "pair_proof" : "pair_failed";
		x.phone.send({ t: "error", code: "pair", text: new Galat("pair", say).say(x.phone.lang), retry: false, kind: why });
		x.phone.close(`pair ${why}`);
	}

	private forget(x: Sesi): void {
		clearTimeout(x.timer);
		this.all.delete(x.id);
	}

	private async end(x: Sesi, why: Usai, quiet = false): Promise<void> {
		if (x.over) return;
		x.over = true;
		this.forget(x);
		this.refuse(x, why);
		this.h.log("pair", { do: "over", why, pairing: x.id });
		if (!quiet) this.h.tell(x.by, x.id, { stage: "over", why });
		await this.h.shut(x.id).catch((e) => this.h.fail("pairing", e));
	}

	/** Satu sambungan tertutup: HP yang sedang pairing, atau terminal yang memulainya. */
	closed(s: Sambungan): void {
		for (const x of [...this.all.values()]) {
			if (x.phone === s) void this.end(x, "lost");
			else if ("terminal" in x.by && x.by.terminal === s) void this.end(x, "cancelled", true);
		}
	}

	/** HP yang memulainya dicabut. */
	revoked(device: string): void {
		for (const x of [...this.all.values()]) if ("device" in x.by && x.by.device === device) void this.end(x, "cancelled", true);
	}

	/** Pertanyaan yang masih menunggu, untuk HP pemulai yang baru tersambung lagi. */
	waiting(device: string): { pairing: string; name: string; words: string[] }[] {
		return [...this.all.values()].flatMap((x) => ("device" in x.by && x.by.device === device && x.words.length && !x.yes ? [{ pairing: x.id, name: x.name, words: x.words }] : []));
	}

	async stop(): Promise<void> {
		await Promise.all([...this.all.values()].map((x) => this.end(x, "cancelled")));
	}
}

