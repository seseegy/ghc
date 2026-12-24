/** Yang dipakai semua perintah: kunci, akun, model, setelan, dan log. Tidak memuat pi. */

import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { AccountService, dataPaths, type Key, loadKey, ModelService, Notices, type TrustContent, userMcpFile, readSettings, redactKeys, RouterClient, type Settings, type StoreProblem, systemKeychain } from "@griphub-code/core";
import { type Lang, systemLang } from "./text.ts";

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

export interface Services {
	paths: ReturnType<typeof dataPaths> & { usage: string; notices: string; trust: string; log: string };
	settings: Settings;
	lang: Lang;
	account: AccountService;
	models: ModelService;
	notices: Notices;
	client: RouterClient;
	/** Environment yang disembunyikan dari pi dan dikembalikan untuk perintah pengguna. */
	hidden: NodeJS.ProcessEnv;
	key: () => string | undefined;
	keyInfo: () => Key | "locked" | null;
	setKey: (k: Key | null) => void;
	/** Membaca lagi kunci dan setelan yang mungkin diubah proses lain. */
	reload: () => { key: boolean; settings: boolean };
	problems: StoreProblem[];
	log: (where: string, what: unknown) => void;
}

export function openServices(asked?: Lang): Services {
	const base = dataPaths();
	const paths = { ...base, usage: join(base.cache, "usage.json"), notices: join(base.cache, "notices.json"), trust: join(base.dir, "trust.json"), log: join(base.logs, "griphub.log") };
	const problems: StoreProblem[] = [];
	const onProblem = (p: StoreProblem) => void problems.push(p);
	const settings = readSettings(paths.settings, onProblem);
	// Paling awal, sebelum pi dimuat atau proses anak apa pun dimulai.
	let key = loadKey(paths.credentials);
	const hidden = hideOtherServices();
	const current = () => (key && key !== "locked" ? key.key : undefined);
	const client = new RouterClient({ key: current });
	const services: Services = {
		paths,
		settings,
		lang: asked ?? (settings.language === "auto" ? systemLang() : settings.language),
		client,
		account: new AccountService(client, paths.account, onProblem),
		models: new ModelService(client, paths.models, onProblem),
		notices: new Notices(client, paths.notices),
		hidden,
		key: current,
		keyInfo: () => key,
		setKey: (k) => {
			key = k;
			// Simpanan akun milik kunci lama tidak boleh tampil untuk kunci baru.
			services.account = new AccountService(client, paths.account, onProblem);
		},
		reload: () => {
			let changed = false;
			// Kunci dari environment dipilih pengguna untuk proses ini, jadi tidak diganti isi berkas.
			if (!(key && key !== "locked" && key.source === "env")) {
				const fresh = loadKey(paths.credentials, {}, systemKeychain());
				const id = (k: Key | "locked" | null) => (k && k !== "locked" ? k.key : k);
				if (id(fresh) !== id(key)) {
					services.setKey(fresh === "locked" ? null : fresh);
					key = fresh;
					changed = true;
				}
			}
			const next = readSettings(paths.settings, onProblem);
			const settings = JSON.stringify(next) !== JSON.stringify(services.settings);
			services.settings = next;
			return { key: changed, settings };
		},
		problems,
		log: (where, what) => {
			const known = current();
			let text = what instanceof Error ? (what.stack ?? what.message) : typeof what === "string" ? what : (JSON.stringify(what) ?? "");
			if (known) text = text.replaceAll(known, "***");
			try {
				mkdirSync(paths.logs, { recursive: true, mode: 0o700 });
				try {
					if (statSync(paths.log).size > 1024 * 1024) renameSync(paths.log, `${paths.log}.1`);
				} catch {}
				appendFileSync(paths.log, `${new Date().toISOString()} ${where} ${redactKeys(text).slice(0, 4_000)}\n`, { mode: 0o600 });
			} catch {}
		},
	};
	return services;
}

/** Konfigurasi MCP yang boleh dibaca: milik pengguna, dan milik proyek yang sudah dipercaya. */
export const mcpFiles = (s: Services, trusted: TrustContent | null): { file: string; origin: "user" | "project" }[] => [
	{ file: userMcpFile(s.paths.dir), origin: "user" },
	...(trusted?.mcpFiles ?? []).map((file) => ({ file, origin: "project" as const })),
];
