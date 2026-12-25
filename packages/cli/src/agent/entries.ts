/** Isi berkas chat yang ditulis ghc, tanpa memuat mesinnya. */

/** Jenis catatan ghc di riwayat chat. pi mengabaikannya saat menyusun konteks. */
export const ENTRY = { cost: "griphub.cost", turn: "griphub.turn", turnEnd: "griphub.turn.end", undo: "griphub.undo", undone: "griphub.undone", redo: "griphub.redo", reviewed: "griphub.reviewed", steps: "griphub.steps", tests: "griphub.tests", thought: "griphub.thought", prompt: "griphub.prompt", result: "griphub.result", limit: "griphub.limit" } as const;

const ATTACHED = /\n*<attached-file [^>]*>[\s\S]*?<\/attached-file>/g;

/** `/skill:nama` yang sudah diganti pi dengan isi skill-nya. */
const SKILL = /^<skill name="([^"]+)"[^>]*>[\s\S]*?<\/skill>\s*/;

/** Pesan pengguna seperti diketik, tanpa isi berkas yang dilampirkan ghc. */
export function userText(m: { content: unknown }): string {
	const c = m.content;
	const text = typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n") : "";
	return text.replace(SKILL, "/skill:$1 ").replace(ATTACHED, "").trim();
}
