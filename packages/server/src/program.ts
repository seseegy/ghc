/** Cara menjalankan griphub ini lagi dari luar: oleh sshd, systemd, dan cron, yang tidak membaca `.bashrc`. */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** Pembungkus buatan `pasang.sh`: menyebut Node dan tautan `aktif` dengan path lengkap, jadi tetap benar setelah diperbarui. */
export function launcher(home = homedir()): string | null {
	const at = join(home, ".local", "bin", "griphub");
	try {
		return readFileSync(at, "utf8").includes("dibuat oleh pasang.sh GripHub Code") ? at : null;
	} catch {
		return null;
	}
}

/** Kata-kata perintahnya. Folder data yang dipindah ikut disebut, karena environment ini tidak ikut ke sana. */
export function program(): string[] {
	const own = launcher();
	const base = own ? [own] : [process.execPath, ...process.execArgv, realpathSync(process.argv[1]!)];
	return process.env.GRIPHUB_CODE_HOME ? ["env", `GRIPHUB_CODE_HOME=${resolve(process.env.GRIPHUB_CODE_HOME)}`, ...base] : base;
}

/** Folder tempat semua versi dipasang, bila program ini dipasang `pasang.sh`. */
export function installRoot(): { root: string; active: string; mine: string } | null {
	const mine = dirname(dirname(realpathSync(process.argv[1]!)));
	const root = dirname(mine);
	const active = join(root, "aktif");
	return existsSync(active) && existsSync(join(mine, "package.json")) ? { root, active, mine } : null;
}
