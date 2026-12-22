/** Proses anak untuk tes layar: `griphub` sungguhan di terminal tiruan (xterm tanpa tampilan), dikendalikan lewat IPC. */

import xterm from "@xterm/headless";
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { openServices } from "../../packages/cli/src/services.ts";
import { App, type AppOptions } from "../../packages/cli/src/ui/app.ts";

const { columns, rows, options } = JSON.parse(process.argv[2]!) as { columns: number; rows: number; options: Partial<AppOptions> & { lang?: "id" | "en" } };
const screen = new xterm.Terminal({ cols: columns, rows, scrollback: 5_000, allowProposedApi: true });
let input: (data: string) => void = () => {};
let resized: () => void = () => {};
/** Semua yang ditulis ke terminal, untuk memeriksa kode kontrol dan kunci. */
let written = "";

const terminal: Terminal = {
	start(onInput, onResize) {
		input = onInput;
		resized = onResize;
	},
	stop() {},
	async drainInput() {},
	write(data) {
		written += data;
		screen.write(data);
	},
	get columns() {
		return screen.cols;
	},
	get rows() {
		return screen.rows;
	},
	kittyProtocolActive: false,
	moveBy(n) {
		if (n) this.write(n > 0 ? `\x1b[${n}B` : `\x1b[${-n}A`);
	},
	hideCursor() {
		this.write("\x1b[?25l");
	},
	showCursor() {
		this.write("\x1b[?25h");
	},
	clearLine() {
		this.write("\x1b[K");
	},
	clearFromCursor() {
		this.write("\x1b[J");
	},
	clearScreen() {
		this.write("\x1b[2J\x1b[H");
	},
	setTitle() {},
	setProgress() {},
	setProgramStatus() {},
};
screen.onData((d) => input(d));

/** Isi layar; dengan [all], seluruh isi chat beserta yang sudah tergulir. */
function text(all: boolean): string {
	const b = screen.buffer.active;
	if (all && b.type === "alternate") return app.tui.render(screen.cols).map((l) => stripTerminalSequences(l).trimEnd()).join("\n").trimEnd();
	const from = all ? 0 : b.baseY;
	const out: string[] = [];
	for (let y = from; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? "");
	return out.join("\n").trimEnd();
}

process.on("message", (m: any) => {
	if (m.key !== undefined) input(m.key);
	if (m.resize) {
		screen.resize(m.resize[0], m.resize[1]);
		resized();
	}
	if (m.signal) process.kill(process.pid, m.signal);
	// `write` kosong menunggu sampai xterm selesai mengurai semua yang sebelumnya.
	if (m.ask) screen.write("", () => process.send!({ id: m.ask, text: text(m.all === true), written: m.raw ? written : undefined }));
});

const services = openServices(options.lang);
const app = new App({ open: "new", ...options, services, version: options.version ?? "0.0.0-uji", terminal });
const code = await app.run();
await new Promise<void>((done) => screen.write("", done));
process.send!({ exit: code, text: text(true), written }, undefined, undefined, () => process.exit(code));
