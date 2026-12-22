/**
 * Panel info: bantuan, saldo, biaya, periksa, isi saldo. Tampil di atas kolom tulis, tidak pernah masuk ke riwayat chat,
 * dan kolom tulis tetap bisa dipakai. Tingginya selalu muat di layar; sisanya digulir.
 */

import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Text } from "../text.ts";
import { sides } from "./blocks.ts";
import { frame } from "./card.ts";
import type { Style } from "./style.ts";

/** [room] adalah jumlah baris yang tampil tanpa digulir. */
export type PanelLines = (width: number, s: Style, room: number) => string[];

export class Panel {
	readonly name: string;
	private readonly make: PanelLines;
	private top = 0;
	private room = 0;
	private total = 0;

	constructor(name: string, make: PanelLines) {
		this.name = name;
		this.make = make;
	}

	get scrollable(): boolean {
		return this.total > this.room;
	}

	scroll(by: number): void {
		this.top = Math.max(0, Math.min(this.total - this.room, this.top + by));
	}

	page(direction: -1 | 1): void {
		this.scroll(direction * Math.max(1, this.room - 1));
	}

	render(width: number, height: number, s: Style, t: Text): string[] {
		const boxed = width >= 40;
		const inner = boxed ? width - 4 : width;
		// Garis atas dan bawah, atau judul dan petunjuk.
		this.room = Math.max(1, height - 2);
		const lines = this.make(inner, s, this.room).flatMap((l) => (visibleWidth(l) > inner ? wrapTextWithAnsi(l, inner) : [l]));
		this.total = lines.length;
		this.scroll(0);
		const shown = lines.slice(this.top, this.top + this.room);
		const title = s.accent(s.bold(t.panel.title[this.name as keyof typeof t.panel.title]));
		const at = this.scrollable ? s.dim(`${this.top + 1}-${this.top + shown.length}/${this.total}`) : "";
		const hint = `${this.scrollable ? `${s.sym.up}${s.sym.down} ${t.panel.scroll} ${s.sym.dot} ` : ""}${this.name === "help" ? t.panel.closeHelp : t.panel.close}`;
		if (boxed) return frame(shown, { width, s, title, right: at, hint });
		return [sides(title, at, width, s.sym.more), ...shown.map((l) => truncateToWidth(l, width, "")), s.dim(truncateToWidth(hint, width, ""))];
	}
}
