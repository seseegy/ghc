/** HP yang boleh membuka layanan ini. Daftarnya selalu dibaca lagi dari disk: pencabutan harus langsung berlaku. */

import { readFileSync } from "node:fs";
import { isObject, readStore, type StoreSpec, updateStore } from "@griphub-code/core";

export interface Perangkat {
	id: string;
	name: string;
	/** Baris kunci publik OpenSSH, tanpa pilihan dan tanpa catatan. */
	key: string;
	made: number;
	last: number | null;
	/** Dicabut; barisnya disimpan sebentar supaya HP mendapat jawaban yang jelas. */
	gone?: number;
}

export const deviceStore = (file: string): StoreSpec<{ devices: Perangkat[] }> => ({ file, version: 1, empty: () => ({ devices: [] }), valid: (v) => isObject(v) && Array.isArray(v.devices) });

export class DaftarPerangkat {
	readonly file: string;
	constructor(file: string) {
		this.file = file;
	}

	/** Daftar yang rusak berarti tidak ada yang boleh masuk, bukan semuanya boleh. */
	private read(): Perangkat[] {
		try {
			return readStore(deviceStore(this.file)).devices.filter((d) => isObject(d) && typeof d.id === "string" && typeof d.name === "string");
		} catch {
			return [];
		}
	}

	all(): Perangkat[] {
		return this.read().filter((d) => !d.gone);
	}

	get(id: string): Perangkat | null {
		return this.all().find((d) => d.id === id) ?? null;
	}

	async add(d: Perangkat): Promise<void> {
		await updateStore(deviceStore(this.file), (v) => ({ devices: [...v.devices.filter((x) => x.id !== d.id && !(x.gone && Date.now() - x.gone > 30 * 24 * 3_600_000)), d] }));
	}

	/** Benar bila perangkatnya memang ada. */
	async remove(id: string): Promise<boolean> {
		let found = false;
		await updateStore(deviceStore(this.file), (v) => ({
			devices: v.devices.map((d) => {
				if (d.id !== id || d.gone) return d;
				found = true;
				return { ...d, gone: Date.now() };
			}),
		}));
		return found;
	}

	async saw(id: string): Promise<void> {
		await updateStore(deviceStore(this.file), (v) => ({ devices: v.devices.map((d) => (d.id === id ? { ...d, last: Date.now() } : d)) }));
	}

	/** Berubah bila ada perangkat yang ditambah atau dicabut dari proses lain. */
	stamp(): string {
		try {
			return readFileSync(this.file, "utf8");
		} catch {
			return "";
		}
	}
}
