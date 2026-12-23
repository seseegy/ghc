/** Lewat repo `griphub-sync` untuk app mode HP: menyusul di S6. */
import type { HandoffOptions } from "./handoff.ts";

export async function pullPhone(_o: HandoffOptions): Promise<number> {
	console.error("griphub pull --hp: belum tersedia di versi uji ini.");
	return 2;
}
export async function sendPhone(_o: HandoffOptions): Promise<number> {
	console.error("griphub send hp: belum tersedia di versi uji ini.");
	return 2;
}
