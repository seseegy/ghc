/** Isi berkas chat yang ditulis ghc, tanpa memuat mesinnya. */

import { plainText } from "@griphub-code/core";

/** Jenis catatan ghc di riwayat chat. pi mengabaikannya saat menyusun konteks. */
export const ENTRY = { cost: "griphub.cost", turn: "griphub.turn", turnEnd: "griphub.turn.end", undo: "griphub.undo", undone: "griphub.undone", redo: "griphub.redo", reviewed: "griphub.reviewed", steps: "griphub.steps", tests: "griphub.tests", thought: "griphub.thought", prompt: "griphub.prompt", result: "griphub.result", limit: "griphub.limit", instructions: "griphub.instructions", ask: "griphub.ask", commit: "griphub.commit" } as const;

/** Prompt buatan pengguna untuk satu chat dibawa di setiap permintaan, jadi panjangnya dibatasi (sekitar 2.100 token). */
export const MAX_INSTRUCTIONS = 8_000;

/** Penutup bagiannya sendiri dibuang, supaya isinya tidak bisa menyambung sebagai aturan bawaan. */
export const cleanInstructions = (raw: string): string => plainText(raw).replace(/<\s*\/?\s*session_instructions[^>]*>/gi, "").trim();

/** Prompt buatan pengguna yang berlaku di satu chat. Isi berkasnya bisa datang dari mesin lain, jadi diperiksa lagi. */
export function chosenInstructions(entries: any[]): string | null {
	const text = entries.findLast((e) => e.type === "custom" && e.customType === ENTRY.instructions)?.data?.text;
	const clean = typeof text === "string" ? cleanInstructions(text) : "";
	return clean && clean.length <= MAX_INSTRUCTIONS ? clean : null;
}

const ATTACHED = /\n*<attached-file [^>]*>[\s\S]*?<\/attached-file>/g;

/** `/skill:nama` yang sudah diganti pi dengan isi skill-nya. */
const SKILL = /^<skill name="([^"]+)"[^>]*>[\s\S]*?<\/skill>\s*/;

/** Pesan pengguna seperti diketik, tanpa isi berkas yang dilampirkan ghc. */
export function userText(m: { content: unknown }): string {
	const c = m.content;
	const text = typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n") : "";
	return text.replace(SKILL, "/skill:$1 ").replace(ATTACHED, "").trim();
}
