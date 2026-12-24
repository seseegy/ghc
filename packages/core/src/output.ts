/** Memotong hasil tool yang panjang: awal dan akhirnya dipertahankan, karena galat biasanya ada di salah satunya. */

import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite } from "./storage.ts";

export const MAX_LINES = 2_000;
export const MAX_BYTES = 50 * 1024;

export interface Cut {
	text: string;
	/** Baris dan byte yang dibuang; null bila utuh. */
	cut: { lines: number; bytes: number } | null;
}

const size = (s: string) => Buffer.byteLength(s, "utf8");

/** Awalan atau akhiran [s] sepanjang paling banyak [bytes] byte, tanpa memotong karakter di tengah. */
function clip(s: string, bytes: number, from: "start" | "end"): string {
	const b = Buffer.from(s, "utf8");
	if (b.length <= bytes) return s;
	if (from === "start") {
		let end = bytes;
		while (end > 0 && (b[end]! & 0xc0) === 0x80) end--;
		return b.subarray(0, end).toString("utf8");
	}
	let at = b.length - bytes;
	while (at < b.length && (b[at]! & 0xc0) === 0x80) at++;
	return b.subarray(at).toString("utf8");
}

export function headTail(text: string, marker: (lines: number, bytes: number) => string, maxLines = MAX_LINES, maxBytes = MAX_BYTES): Cut {
	const total = size(text);
	const lines = text.split("\n");
	if (lines.length <= maxLines && total <= maxBytes) return { text, cut: null };
	const half = Math.floor(maxBytes / 2);
	let head = lines.slice(0, Math.ceil(maxLines / 2)).join("\n");
	let tail = lines.length > maxLines ? lines.slice(-Math.floor(maxLines / 2)).join("\n") : text;
	if (size(head) > half) {
		head = clip(head, half, "start");
		// Mundur ke akhir baris, kecuali satu barisnya saja sudah melebihi batas.
		const nl = head.lastIndexOf("\n");
		if (nl > half / 2) head = head.slice(0, nl);
	}
	if (size(tail) > half) {
		tail = clip(tail, half, "end");
		const nl = tail.indexOf("\n");
		if (nl >= 0 && nl < tail.length / 2) tail = tail.slice(nl + 1);
	}
	const bytes = Math.max(0, total - size(head) - size(tail));
	const dropped = Math.max(0, lines.length - head.split("\n").length - tail.split("\n").length);
	return { text: `${head}\n\n${marker(dropped, bytes)}\n\n${tail}`, cut: { lines: dropped, bytes } };
}

/** Menyimpan hasil penuh, hanya bisa dibaca pengguna ini. */
export function saveOutput(dir: string, text: string): string {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = join(dir, `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}.txt`);
	atomicWrite(file, text);
	return file;
}

export function pruneOutputs(dir: string, maxAgeMs = 7 * 24 * 3_600_000, now = Date.now()): void {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return;
	}
	for (const n of names) {
		const file = join(dir, n);
		try {
			if (now - statSync(file).mtimeMs > maxAgeMs) rmSync(file, { force: true });
		} catch {}
	}
}

// --- kalimat untuk model ----------------------------------------------------------------------------------------------

const HIDDEN_ERRORS = "[The command hides its errors (/dev/null), so the reason is not shown. For find it is often only folders that cannot be read; for grep, code 1 also means no match.]";
const UNREADABLE = "[Only the folders above could not be read; the rest of this result is complete.]";

/** Kenapa perintahnya gagal, kalau itu tidak terbaca dari keluarannya. Tanpa ini model sering mengulang perintah yang sama. */
export function failureNote(command: string, output: string): string {
	if (/^\s*find\s[^;&|\n]*$/.test(command.replace(/\\;/g, ""))) {
		const errors = output.split("\n").filter((l) => /^find: /.test(l));
		if (errors.length && errors.every((l) => /: Permission denied$/.test(l))) return UNREADABLE;
	}
	const hidden = /(?:2|&)>>?\s*\/dev\/null|>\s*\/dev\/null\s+2>&1/.test(command);
	return hidden && !/error|gagal|fail|denied|not found|no such/i.test(output) ? HIDDEN_ERRORS : "";
}

/** Keluaran perintah tanpa kalimat yang ditambahkan untuk model; keadaannya sudah tampil di samping judulnya. */
export function withoutNotes(output: string): string {
	let s = output.replace(/\n*\[This ran in a sandbox: [^\]]*\]$/, "").replace(/\n*Command (?:exited with code \d+|timed out after \d+ seconds and was stopped|stopped by the user)\.$/, "");
	for (const note of [HIDDEN_ERRORS, UNREADABLE]) if (s.endsWith(note)) s = s.slice(0, -note.length).trimEnd();
	return s;
}
