/** Nama dan sematan chat, dipakai bersama oleh terminal dan layanan. */

import { join } from "node:path";
import { isObject, readStore, type StoreSpec } from "@griphub-code/core";

export interface ChatMarks {
	pinned: string[];
	names: Record<string, string>;
}

/** Kunci setiap chat adalah nama berkasnya, yang unik di semua proyek. */
export const marksStore = (dir: string): StoreSpec<ChatMarks> => ({
	file: join(dir, "chats.json"),
	version: 1,
	empty: () => ({ pinned: [], names: {} }),
	valid: (v) => isObject(v) && Array.isArray(v.pinned) && v.pinned.every((x) => typeof x === "string") && isObject(v.names) && Object.values(v.names).every((x) => typeof x === "string"),
});

export const readMarks = (dir: string): ChatMarks => {
	try {
		return readStore(marksStore(dir));
	} catch {
		return { pinned: [], names: {} };
	}
};
