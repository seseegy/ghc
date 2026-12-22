/** Menyiapkan lingkungan pi lalu menjalankannya di proses ini. */

import { existsSync, mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { atomicWrite, type dataPaths } from "@griphub-code/core";
import type { AgentOptions } from "./extension.ts";

/** Kunci dan akun layanan lain. pi akan menawarkan 200 lebih model lain bila melihatnya, jadi disembunyikan dari pi saja. */
const OTHER_SERVICES = /(?:_API_KEY|_TOKEN|_CREDENTIALS|_ACCESS_KEY|_ACCESS_KEY_ID|_PROFILE)$|^(?:AWS|GOOGLE|GCLOUD|AZURE|ANTHROPIC|OPENAI|CLOUDFLARE|OLLAMA|LLAMA)_/;

export function hideOtherServices(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	const hidden: NodeJS.ProcessEnv = {};
	for (const name of Object.keys(env)) {
		if (!OTHER_SERVICES.test(name)) continue;
		hidden[name] = env[name];
		delete env[name];
	}
	return hidden;
}

export function piDir(): string {
	return dirname(dirname(realpathSync(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent")))));
}

/**
 * Folder "paket" yang dibaca pi untuk nama produk dan folder data. Isinya package.json kita dan tautan ke berkas pi,
 * sehingga kode pi tidak perlu diubah.
 */
function brandDir(cache: string, pi: string, version: string, piVersion: string): string {
	const dir = join(cache, `pi-${piVersion}-${version}`);
	const manifest = join(dir, "package.json");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	// Tanpa CHANGELOG.md: karena nomor versinya milik kita, pi mengira seluruh catatan rilisnya baru dan menampilkannya di
	// setiap pembukaan (0,8 MB teks, pembukaan jadi dua kali lebih lama).
	for (const name of ["dist", "docs", "examples", "README.md"]) {
		const to = join(pi, name);
		if (!existsSync(to) || existsSync(join(dir, name))) continue;
		try {
			symlinkSync(to, join(dir, name), process.platform === "win32" && !name.includes(".") ? "junction" : undefined);
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
		}
	}
	if (!existsSync(manifest)) atomicWrite(manifest, `${JSON.stringify({ name: "griphub-code", version, piConfig: { name: "griphub", configDir: ".griphub-code" } })}\n`);
	return dir;
}

const PI_SETTINGS = { cacheWarming: "off", enableAnalytics: false, defaultProjectTrust: "never", quietStartup: true };

export interface Launch {
	args: string[];
	paths: ReturnType<typeof dataPaths>;
	version: string;
	piVersion: string;
	options: Omit<AgentOptions, "createBashTool">;
}

export async function launch({ args, paths, version, piVersion, options }: Launch): Promise<void> {
	const pi = piDir();
	process.env.PI_PACKAGE_DIR = brandDir(paths.cache, pi, version, piVersion);
	process.env.GRIPHUB_CODING_AGENT_DIR = paths.agent;
	process.env.PI_OFFLINE = "1";
	const settings = join(paths.agent, "settings.json");
	if (!existsSync(settings)) atomicWrite(settings, `${JSON.stringify(PI_SETTINGS, null, 2)}\n`);
	// Bundel pi terbuka lebih cepat daripada berkas-berkas terpisahnya. Versinya dikunci, jadi letaknya pasti.
	const bundle = join(pi, "dist", "bundle", "index.js");
	const [{ main, createBashToolDefinition }, { griphubExtension }] = await Promise.all([
		import(existsSync(bundle) ? pathToFileURL(bundle).href : "@earendil-works/pi-coding-agent") as Promise<typeof import("@earendil-works/pi-coding-agent")>,
		import("./extension.ts"),
	]);
	await main(args, { extensionFactories: [{ name: "griphub", factory: griphubExtension({ ...options, createBashTool: createBashToolDefinition }), hidden: true }] });
}
