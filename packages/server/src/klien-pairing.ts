/** Sisi HP dari pairing. App mengikuti urutan yang sama; ini dipakai klien uji di terminal dan tes. */

import { randomBytes } from "node:crypto";
import type { Duplex } from "node:stream";
import { commitment, type FromServer, fourWords, HP_VERSION, readServer, type Server } from "@griphub-code/link/hp";
import { GalatKlien, Terputus } from "./klien.ts";

export interface PairingPhone {
	/** Jenis dan sidik kunci server yang benar-benar dilihat saat menyambung, sudah dicocokkan dengan tautannya. */
	host: string;
	/** Kunci publik sekali pakai, dihitung dari benih di tautan. */
	once: string;
	key: string;
	name: string;
	lang?: "id" | "en";
	app?: string;
	/** Menampilkan empat kata; true bila pengguna menekan Sama. */
	compare: (words: string[], server: string) => Promise<boolean>;
}

/** Selesai setelah server menyatakan perangkatnya tersimpan. */
export async function pairPhone(stream: Duplex, o: PairingPhone): Promise<Server<"pair.done">> {
	const inbox: FromServer[] = [];
	let wake = () => {};
	let over = false;
	let buffer = "";
	stream.on("data", (b: Buffer) => {
		buffer += b.toString("latin1");
		for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
			const line = Buffer.from(buffer.slice(0, nl), "latin1").toString("utf8");
			buffer = buffer.slice(nl + 1);
			if (!line.startsWith("{")) continue;
			const m = readServer(line);
			if (m.t === "ping") write({ t: "pong" });
			else inbox.push(m);
		}
		wake();
	});
	const gone = () => {
		over = true;
		wake();
	};
	for (const e of ["end", "close", "error"]) stream.on(e, gone);
	const write = (m: Record<string, unknown>) => void stream.write(`${JSON.stringify(m)}\n`);
	const next = async <T extends FromServer["t"]>(t: T): Promise<Server<T>> => {
		for (;;) {
			const m = inbox.shift();
			if (m?.t === "error") throw new GalatKlien(m);
			if (m?.t === "bye") throw new Terputus();
			if (m?.t === t) return m as Server<T>;
			if (m) continue;
			if (over) throw new Terputus();
			await new Promise<void>((r) => (wake = r));
		}
	};
	const nonce = randomBytes(32).toString("hex");
	write({ t: "pair.hello", id: 1, v: HP_VERSION, app: o.app ?? "0.1.0", lang: o.lang ?? "id", name: o.name, commit: commitment(nonce, o.key) });
	const server = await next("pair.nonce");
	write({ t: "pair.reveal", id: 2, nonce, key: o.key });
	await next("ok");
	const words = fourWords({ host: o.host, once: o.once, phone: o.key, noncePhone: nonce, nonceServer: server.nonce });
	// Penolakan dari server harus terlihat walau pengguna belum menjawab.
	let answered = false;
	const choice = o.compare(words, server.nama).then((ok) => {
		answered = true;
		write({ t: "pair.same", id: 3, ok });
	});
	const done = await next("pair.done");
	await choice;
	if (!answered) throw new Terputus();
	stream.end();
	return done;
}
