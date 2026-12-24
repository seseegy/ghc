/** Membuat `pasangan.json`: hitungan pairing dan tautan yang harus sama di app. `node test/fixtures/hp/pasangan.ts` */

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { cardSeen, commitment, fourWords, KATA_PAIRING, makeLink, readLink } from "@griphub-code/link/hp";
import { oneTimeKey } from "../../../packages/server/src/klien-ssh.ts";

const hex = (s: string) => createHash("sha256").update(s).digest("hex");
const print = (s: string) => createHash("sha256").update(s).digest("base64").replace(/=+$/, "");

export function build() {
	const pairs = [1, 2, 3, 4, 5, 6].map((n) => {
		const seed = createHash("sha256").update(`benih ${n}`).digest();
		const once = oneTimeKey(seed).pub;
		const phone = `ecdsa-sha2-nistp256 ${Buffer.from(`kunci ${n}`).toString("base64")}`;
		const host = `ssh-ed25519 ${print(`host ${n}`)}`;
		const [noncePhone, nonceServer] = [hex(`hp ${n}`), hex(`server ${n}`)];
		return { seed: seed.toString("hex"), once, phone, host, noncePhone, nonceServer, commit: commitment(noncePhone, phone), words: fourWords({ host, once, phone, noncePhone, nonceServer }) };
	});
	const base = { port: 22, user: "kamu", hostType: "ssh-ed25519", hostPrint: print("a+/b"), name: "vps utama & co", until: 1_798_034_050, seed: Buffer.alloc(32, 251) };
	const good = ["203.0.113.7", "vps.contoh.id", "2001:db8::7"].map((address, i) => makeLink({ ...base, address, port: 22 + i }));
	const l = good[0]!;
	const all = [
		...good, `  ${l.slice(0, 40)}\n${l.slice(40, 90)}\r\n  ${l.slice(90)} `, l.slice(0, -30), l.replace("v=1", "v=2"), l.replace("p=22", "p=0"), l.replace("p=22", "p=65536"), l.replace("a=203.0.113.7", "a=-x"),
		l.replace("u=kamu", "u=-l"), l.replace("&u=", "&u=lain&u="), l.replace("ssh-ed25519", "ssh-dss"), l.replace(/k=[^&]+/, "k=pendek"), l.replace("griphub-code:", "https:"), "", "griphub hp",
	];
	return {
		words: hex(KATA_PAIRING.join(" ")), pairs,
		links: all.map((text) => {
			const t = readLink(text);
			return { text, read: t && { ...t, seed: t.seed.toString("hex") } };
		}),
		seen: cardSeen({ title: "x", body: [], options: [] }),
	};
}

export const text = () => `${JSON.stringify(build(), null, "\t")}\n`;

if (import.meta.main) writeFileSync(new URL("pasangan.json", import.meta.url), text());
