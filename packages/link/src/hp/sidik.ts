/**
 * Sidik kartu pertanyaan. App menghitungnya dari kartu yang benar-benar digambarnya dan mengirimnya bersama jawaban, jadi
 * yang disetujui selalu yang terlihat. Dihitung dari isinya, bukan dari teks JSON, supaya sama di bahasa mana pun:
 * bagian dipisah U+001E, kolom di dalam satu bagian dipisah U+001F, lalu 16 huruf pertama SHA-256-nya.
 */

import { createHash } from "node:crypto";
import type { Card } from "./pesan.ts";

const LINE = ["text", "dim", "code", "md", "path", "add", "del", "warn"] as const;

export function cardText(c: Card): string {
	const flag = (on: boolean | undefined, ch: string) => (on ? ch : "");
	return [
		["title", c.title, c.tone ?? ""],
		...c.body.flatMap((l) => LINE.flatMap((k) => (l[k] === undefined ? [] : [[k, l[k]!]]))),
		...(c.facts ?? []).map((f) => ["fact", f[0], f[1], f[2] ?? ""]),
		...c.options.map((o) => ["option", o.id, o.label, o.detail ?? "", flag(o.main, "m") + flag(o.hold, "h") + flag(o.unlock, "u") + flag(o.stop, "s"), o.note?.title ?? "", o.note?.text ?? ""]),
	]
		.map((x) => x.join("\x1f"))
		.join("\x1e");
}

export const cardSeen = (c: Card): string => createHash("sha256").update(cardText(c), "utf8").digest("hex").slice(0, 16);
