/** Yang dipakai semua perintah: kunci, akun, model, setelan, dan log. Tidak memuat pi. */

import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import {
	AccountService,
	BASE_URL_ENV,
	cleanKey,
	CUSTOM_KEY_ENV,
	dataPaths,
	deleteKeyFile,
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
	RouterClient,
	saveKeyFile,
	type Settings,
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
	/** Galat `GRIPHUB_BASE_URL` yang tidak valid, untuk ditampilkan doctor. */
	baseError?: string;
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

	// Alamat dan kunci dibaca paling awal, sebelum pi dimuat atau proses anak apa pun dimulai.
	const envBaseRaw = takeBaseUrlFromEnv();
	let envBase: string | undefined;
	let baseError: string | undefined;
	if (envBaseRaw) {
		try {
			envBase = normalizeBaseUrl(envBaseRaw);
		} catch (e) {
			baseError = (e as Error).message;
		}
	}
	let baseUrl: string | undefined = envBase ?? (settings.baseUrl ? normalizeBaseUrl(settings.baseUrl) : undefined);
	let custom = !!baseUrl;

	// Kedua kunci selalu dicabut dari environment supaya tidak diwarisi perintah pengguna.
	const ghEnvKey = takeKeyFromEnv(process.env, KEY_ENV);
	const customEnvKey = takeKeyFromEnv(process.env, CUSTOM_KEY_ENV);
	const ownEnv: NodeJS.ProcessEnv = {
		...(ghEnvKey && { [KEY_ENV]: ghEnvKey }),
		...(customEnvKey && { [CUSTOM_KEY_ENV]: customEnvKey }),
		...(envBaseRaw && { [BASE_URL_ENV]: envBaseRaw }),
	};
	const loadCurrentKey = (): Key | "locked" | null => {
		if (custom) {
			if (customEnvKey) return { key: customEnvKey, source: "env" };
			const f = readKeyFile(paths.customCredentials);
			return f ? { key: f.key, source: "file" } : null;
		}
		if (ghEnvKey) return { key: ghEnvKey, source: "env" };
		return loadKey(paths.credentials, {}, systemKeychain());
	};
	let key = loadCurrentKey();
	const hidden = hideOtherServices();
	const current = () => (key && key !== "locked" ? key.key : undefined);
	const client = new RouterClient({ key: current, baseUrl: () => baseUrl });
	const services: Services = {
		paths,
		settings,
		lang: asked ?? (settings.language === "auto" ? systemLang() : settings.language),
		client,
		account: new AccountService(client, paths.account, onProblem),
		models: new ModelService(client, paths.models, onProblem),
		notices: new Notices(client, paths.notices),
		hidden,
		ownEnv,
		key: current,
		keyInfo: () => key,
		setKey: (k) => {
			key = k;
			// Simpanan akun milik kunci lama tidak boleh tampil untuk kunci baru.
			services.account = new AccountService(client, paths.account, onProblem);
		},
		baseUrl: () => baseUrl,
		isCustom: () => custom,
		...(baseError && { baseError }),
		saveKey: (raw) => {
			const clean = cleanKey(raw);
			if (!clean) throw new Error("not a key");
			if (custom) {
				// Kunci endpoint khusus tidak pernah memakai keychain atau berkas kunci GripHub.
				saveKeyFile(paths.customCredentials, clean);
				const k: Key = { key: clean, source: "file" };
				services.setKey(k);
				return "file";
			}
			const source = storeKey(paths.credentials, clean);
			services.setKey({ key: clean, source });
			return source;
		},
		forgetKey: () => {
			if (custom) {
				const had = readKeyFile(paths.customCredentials) !== null;
				deleteKeyFile(paths.customCredentials);
				services.setKey(null);
				return had;
			}
			return forgetGripHubKey(paths.credentials);
		},
		reload: () => {
			let changed = false;
			const next = readSettings(paths.settings, onProblem);
			const nextBase = envBase ?? (next.baseUrl ? normalizeBaseUrl(next.baseUrl) : undefined);
			if ((nextBase ?? null) !== (baseUrl ?? null)) {
				baseUrl = nextBase;
				custom = !!baseUrl;
				key = loadCurrentKey();
				// Simpanan akun dan model milik alamat lama tidak boleh dicampur.
				services.account = new AccountService(client, paths.account, onProblem);
				services.models = new ModelService(client, paths.models, onProblem);
				changed = true;
			}
			// Kunci dari environment dipilih pengguna untuk proses ini, jadi tidak diganti isi berkas.
			if (!(key && key !== "locked" && key.source === "env")) {
				const fresh = loadCurrentKey();
				const id = (k: Key | "locked" | null) => (k && k !== "locked" ? k.key : k);
				if (id(fresh) !== id(key)) {
					services.setKey(fresh === "locked" ? null : fresh);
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
