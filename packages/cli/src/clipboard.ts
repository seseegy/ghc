/** Gambar dari clipboard. Lewat SSH, clipboard-nya ada di perangkat lain, jadi tidak ada yang bisa dibaca. */

import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export async function clipboardImage(dir: string): Promise<string | null> {
	if (process.env.SSH_CONNECTION) return null;
	const read = (cmd: string, args: string[]) => {
		const r = spawnSync(cmd, args, { timeout: 5_000, maxBuffer: 30 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
		return !r.error && r.status === 0 && r.stdout.length > 100 ? r.stdout : null;
	};
	const file = join(dir, `tempelan-${Date.now()}.png`);
	if (process.platform === "darwin") {
		const script = `set f to open for access POSIX file "${file}" with write permission\nwrite (the clipboard as «class PNGf») to f\nclose access f`;
		const r = spawnSync("osascript", ["-e", script], { timeout: 5_000, stdio: "ignore" });
		return !r.error && r.status === 0 ? file : null;
	}
	const png = read("wl-paste", ["--type", "image/png"]) ?? read("xclip", ["-selection", "clipboard", "-t", "image/png", "-o"]);
	if (!png) return null;
	writeFileSync(file, png, { mode: 0o600 });
	return file;
}
