/** Yang dipakai semua perintah: kunci, akun, model, setelan, dan log. Tidak memuat pi. */

import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import {
	AccountService,
	BASE_URL_ENV,
	type BaseUrlProblem,
	baseUrlProblem,
	cleanKey,
	CUSTOM_KEY_ENV,
	dataPaths,
	deleteKeyFile,
	endpointTag,
	forgetKey as forgetGripHubKey,
	KEY_ENV,
	type Key,
	loadKey,
	ModelService,
	normalizeBaseUrl,
	Notices,
	readKeyFile,
	redactKeys,
	readSettings,
	readStore,
	RouterClient,
	saveKeyFile,
	SEARXNG_URL_ENV,
	type Settings,
	settingsStore,
	type StoreProblem,
	storeKey,
	systemKeychain,
	takeBaseUrlFromEnv,
	takeKeyFromEnv,
	type TrustContent,
	userMcpFile,
} from "@griphub-code/core";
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

export type KeyPlace = "env" | "file" | "keychain";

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
	/** Variabel environment milik kita yang harus diwariskan ke proses anak (kunci khusus / alamat khusus). */
	ownEnv: NodeJS.ProcessEnv;
	key: () => string | undefined;
	keyInfo: () => Key | "locked" | null;
	setKey: (k: Key | null) => void;
	/** Alamat API khusus yang sudah dinormalisasi; undefined berarti GripHub Router. */
	baseUrl: () => string | undefined;
	/** true = endpoint khusus (OpenAI-compatible), bukan GripHub Router. */
	isCustom: () => boolean;
	/** Alamat SearXNG dari GRIPHUB_SEARXNG_URL, dibaca saat proses dibuka; mengalahkan setelan pengguna. */
	searxngEnv: string | undefined;
	/** Alamat khusus yang tidak bisa dipakai. Selama ada, tidak ada kunci yang dimuat dan tidak ada yang dikirim. */
	readonly baseError: { fromEnv: boolean; problem: BaseUrlProblem } | undefined;
	/** Alamatnya dari `GRIPHUB_BASE_URL`, jadi setelan `baseUrl` tidak berpengaruh. */
	endpointFromEnv: boolean;
	/** Menyimpan kunci ke tempat yang benar untuk mode sekarang. */
	saveKey: (raw: string) => KeyPlace;
	/** Menghapus kunci mode sekarang. */
	forgetKey: () => boolean;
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
	const searxngEnv = process.env[SEARXNG_URL_ENV]?.trim() || undefined;

	// Alamat dan kunci dibaca paling awal, sebelum pi dimuat atau proses anak apa pun dimulai.
	const envBaseRaw = takeBaseUrlFromEnv();
	const readBase = (): { url?: string; problem?: BaseUrlProblem } => {
		// Dibaca mentah: `readSettings` membuang nilai yang salah, dan diam-diam kembali ke GripHub tidak boleh terjadi.
		const raw: unknown = envBaseRaw ?? (readStore(settingsStore(paths.settings)) as { baseUrl?: unknown }).baseUrl;
		if (raw === undefined || raw === "") return {};
		const problem = typeof raw === "string" ? baseUrlProblem(raw) : "invalid";
		return problem ? { problem } : { url: normalizeBaseUrl(raw as string)! };
	};
	let endpoint = readBase();
	const custom = () => endpoint.url !== undefined || endpoint.problem !== undefined;

	// Kedua kunci selalu dicabut dari environment supaya tidak diwarisi perintah pengguna.
	const ghEnvKey = takeKeyFromEnv(process.env, KEY_ENV);
	const customEnvKey = takeKeyFromEnv(process.env, CUSTOM_KEY_ENV);
	const ownEnv: NodeJS.ProcessEnv = {
		...(ghEnvKey && { [KEY_ENV]: ghEnvKey }),
		...(customEnvKey && { [CUSTOM_KEY_ENV]: customEnvKey }),
		...(envBaseRaw && { [BASE_URL_ENV]: envBaseRaw }),
	};
	// Kunci endpoint khusus dari environment hanya untuk alamat pertama yang dipakai proses ini.
	let envKeyUrl = endpoint.url;
	const keyFile = () => join(paths.dir, `credentials-custom-${endpointTag(endpoint.url!)}.json`);
	const storedKey = (): Key | "locked" | null => {
		if (!custom()) return loadKey(paths.credentials, {}, systemKeychain());
		const f = endpoint.url ? readKeyFile(keyFile()) : null;
		return f ? { key: f.key, source: "file" } : null;
	};
	const currentKey = (): Key | "locked" | null => {
		if (endpoint.problem) return null;
		if (custom()) {
			envKeyUrl ??= endpoint.url;
			return customEnvKey && envKeyUrl === endpoint.url ? { key: customEnvKey, source: "env" } : storedKey();
		}
		return ghEnvKey ? { key: ghEnvKey, source: "env" } : storedKey();
	};
	let key = currentKey();
	const hidden = hideOtherServices();
	const current = () => (key && key !== "locked" ? key.key : undefined);
	// Alamat yang salah diarahkan ke nama yang pasti tidak ada, tidak pernah ke GripHub Router.
	const client = new RouterClient({ key: current, baseUrl: () => (endpoint.problem ? "https://invalid.invalid/v1" : endpoint.url) });
	// Saldo dan daftar model disimpan terpisah per endpoint.
	const cacheFile = (file: string) => (custom() ? file.replace(/\.json$/, `-${endpointTag(endpoint.url ?? "")}.json`) : file);
	const services: Services = {
		paths,
		settings,
		lang: asked ?? (settings.language === "auto" ? systemLang() : settings.language),
		client,
		account: new AccountService(client, cacheFile(paths.account), onProblem),
		models: new ModelService(client, cacheFile(paths.models), onProblem),
		notices: new Notices(client, paths.notices),
		hidden,
		ownEnv,
		key: current,
		keyInfo: () => key,
		setKey: (k) => {
			key = k;
			// Simpanan akun milik kunci lama tidak boleh tampil untuk kunci baru.
			services.account = new AccountService(client, cacheFile(paths.account), onProblem);
		},
		baseUrl: () => endpoint.url,
		isCustom: custom,
		searxngEnv,
		get baseError() {
			return endpoint.problem ? { fromEnv: envBaseRaw !== null, problem: endpoint.problem } : undefined;
		},
		endpointFromEnv: envBaseRaw !== null,
		saveKey: (raw) => {
			const clean = cleanKey(raw);
			if (!clean) throw new Error("not a key");
			if (custom()) {
				if (!endpoint.url) throw new Error("the endpoint address is not valid");
				// Kunci endpoint khusus tidak pernah memakai keychain atau berkas kunci GripHub.
				saveKeyFile(keyFile(), clean);
				services.setKey({ key: clean, source: "file" });
				return "file";
			}
			const source = storeKey(paths.credentials, clean);
			services.setKey({ key: clean, source });
			return source;
		},
		forgetKey: () => {
			let had = false;
			if (custom()) {
				had = endpoint.url !== undefined && readKeyFile(keyFile()) !== null;
				if (endpoint.url) deleteKeyFile(keyFile());
				// Berkas versi pertama fitur ini tidak terikat alamat, jadi tidak dipakai lagi.
				deleteKeyFile(paths.customCredentials);
			} else had = forgetGripHubKey(paths.credentials);
			services.setKey(null);
			return had;
		},
		reload: () => {
			let changed = false;
			const next = readSettings(paths.settings, onProblem);
			const nextBase = readBase();
			if (nextBase.url !== endpoint.url || nextBase.problem !== endpoint.problem) {
				endpoint = nextBase;
				key = currentKey();
				services.account = new AccountService(client, cacheFile(paths.account), onProblem);
				services.models = new ModelService(client, cacheFile(paths.models), onProblem);
				changed = true;
			} else if (!(key && key !== "locked" && key.source === "env")) {
				// Kunci dari environment dipilih pengguna untuk proses ini, jadi tidak diganti isi berkas.
				const fresh = storedKey();
				const id = (k: Key | "locked" | null) => (k && k !== "locked" ? k.key : k);
				if (id(fresh) !== id(key)) {
					services.setKey(fresh === "locked" ? null : fresh);
					key = fresh;
					changed = true;
				}
			}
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
