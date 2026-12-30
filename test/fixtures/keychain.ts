/**
 * Pengganti `security` dan `secret-tool` di PATH. Tanpa ini tes yang menyimpan kunci akan menimpa kunci GripHub
 * sungguhan di keychain orang yang menjalankannya, di mesin yang punya keychain.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "ghc-keychain-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

/** Isi keychain tiruan, hanya ada setelah [openKeychain]. */
export const KEPT = join(dir, "isi", "kunci");
const at = `at='${KEPT}'; [ -d "\${at%/*}" ] || exit 1`;
writeFileSync(join(dir, "security"), `#!/bin/sh\n${at}\ncase "$1" in\n-i) sed -n 's/.* -w "\\(.*\\)"$/\\1/p' > "$at";;\nfind-generic-password) cat "$at";;\n*) rm "$at";;\nesac\n`, { mode: 0o755 });
writeFileSync(join(dir, "secret-tool"), `#!/bin/sh\n${at}\ncase "$1" in\nstore) cat > "$at";;\nlookup) cat "$at";;\n*) rm "$at";;\nesac\n`, { mode: 0o755 });
process.env.PATH = `${dir}:${process.env.PATH}`;

/** Menyalakan keychain tiruan. Bawaannya menolak semuanya, seperti mesin tanpa keychain. */
export function openKeychain(): () => void {
	mkdirSync(join(dir, "isi"));
	const before = { ...process.env };
	Object.assign(process.env, { DBUS_SESSION_BUS_ADDRESS: "uji", DISPLAY: ":99" });
	return () => {
		rmSync(join(dir, "isi"), { recursive: true });
		for (const k of ["DBUS_SESSION_BUS_ADDRESS", "DISPLAY"]) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
	};
}
