/** Memuat pi. Bundelnya terbuka lebih cepat daripada berkas-berkas terpisahnya; versinya dikunci, jadi letaknya pasti. */

import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type Pi = typeof import("@earendil-works/pi-coding-agent");

export function piDir(): string {
	return dirname(dirname(realpathSync(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent")))));
}

export function loadPi(agentDir: string): Promise<Pi> {
	// pi membaca letak datanya dari environment; `~/.pi` tidak pernah disentuh. Awalan PI_ dibuang dari perintah agent.
	process.env.PI_CODING_AGENT_DIR = agentDir;
	process.env.PI_OFFLINE = "1";
	const bundle = join(piDir(), "dist", "bundle", "index.js");
	return import(existsSync(bundle) ? pathToFileURL(bundle).href : "@earendil-works/pi-coding-agent");
}
