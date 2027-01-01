/**
 * Setelan pengguna dan proyek. Nilai yang tidak dikenal kembali ke bawaan satu per satu, jadi satu baris yang salah tidak
 * menghapus setelan lain.
 *
 * Setelan proyek datang dari repo, jadi hanya kunci di [PROJECT_KEYS] yang dibaca, dan pemanggil hanya boleh memakainya
 * setelah folder dipercaya. Alamat API/pencarian, kunci, penyedia, dan mode izin tidak punya jalan masuk sama sekali.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject, readStore, type StoreProblem, type StoreSpec, updateStore } from "./storage.ts";
import type { Thinking } from "./models.ts";
import { normalizeBaseUrl } from "./client.ts";
import { normalizeSearxngUrl } from "./searxng.ts";

export const AUTO_MODEL = "auto";

export interface Settings {
	/** Endpoint OpenAI-compatible kustom; kosong berarti GripHub Router bawaan. */
	baseUrl: string;
	/** Alamat SearXNG untuk `web_search`; kosong berarti memakai pencarian bawaan model. */
	searxngUrl: string;
	language: "auto" | "id" | "en";
	replyLanguage: "auto" | "id" | "en";
	/** `auto` = Router Pintar. */
	model: string;
	thinking: Thinking;
	/** Kelas tertinggi Router Pintar: 0 ringan, 1 sedang, 2 berat. */
	smartMax: 0 | 1 | 2;
	/** Model yang tidak boleh dipilih Router Pintar. */
	blockedModels: string[];
	/** Rencana dan Bypass sengaja tidak bisa dijadikan bawaan. */
	mode: "ask_all" | "ask_risky";
	/** Kredit per hari WIB untuk seluruh akun; 0 = tanpa batas. */
	dailyLimit: number;
	/** Kredit per chat; 0 = tanpa batas. Bawaannya tidak ditulis ke berkas, jadi 0 di sana selalu pilihan pengguna. */
	sessionLimit: number;
	compaction: "saver" | "balanced" | "detail" | "off";
	theme: "auto" | "light" | "dark" | "terminal";
	animation: boolean;
	/** Simbol Unicode; `auto` mengikuti terminal. */
	symbols: "auto" | "unicode" | "ascii";
	notify: "unfocused" | "always" | "off";
	/** Jalankan tes proyek setelah agent mengubah kode. */
	verify: boolean;
	/** Putaran perbaikan saat tesnya gagal; 0 = hanya melaporkan. */
	verifyRounds: number;
	/** Perintah tes. Dipakai dari setelan proyek; kosong = dicari sendiri. */
	testCommand: string;
	/** Batas satu subagent; 0 = tanpa batas. */
	agentMinutes: number;
	agentCredits: number;
	/** Berhenti dan bertanya bila satu giliran jauh lebih mahal daripada rata-ratanya. */
	askCostly: boolean;
	/** Bertanya sebelum mengirim pesan yang sangat besar. */
	askBig: boolean;
	/** Ingatan ikut di chat baru, dan agent boleh mengusulkan yang baru. */
	memory: boolean;
	/** Kurung perintah agent bila perangkatnya mendukung. */
	sandbox: boolean;
	/**
	 * Siapa yang menulis saran pesan berikutnya: `session` = model yang baru menjawab, tanpa permintaan tambahan; `cheapest` =
	 * satu permintaan ke model termurah yang sanggup; `off` = hanya saran dari keadaan; selain itu id model.
	 */
	suggest: string;
}

export const DEFAULTS: Settings = {
	baseUrl: "",
	searxngUrl: "",
	language: "auto",
	replyLanguage: "auto",
	model: AUTO_MODEL,
	thinking: "medium",
	smartMax: 2,
	blockedModels: [],
	mode: "ask_risky",
	dailyLimit: 0,
	sessionLimit: 50,
	compaction: "balanced",
	theme: "auto",
	animation: true,
	symbols: "auto",
	notify: "unfocused",
	verify: true,
	verifyRounds: 3,
	testCommand: "",
	agentMinutes: 30,
	agentCredits: 10,
	askCostly: true,
	askBig: true,
	memory: true,
	sandbox: true,
	suggest: "session",
};

const oneOf =
	<T>(...all: T[]) =>
	(v: unknown): v is T =>
		all.includes(v as T);
const amount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000;
const modelId = (v: unknown): v is string => typeof v === "string" && /^[\w.:/@-]{1,120}$/.test(v);

/** Nilai yang boleh untuk setiap setelan; dipakai saat membaca dan oleh menu setelan. */
export const VALID: { [K in keyof Settings]: (v: unknown) => boolean } = {
	baseUrl: (v) => typeof v === "string" && v.length <= 2_000 && !/[\x00-\x20\x7f]/.test(v) && (!v || (() => { try { return normalizeBaseUrl(v) !== undefined; } catch { return false; } })()),
	searxngUrl: (v) => typeof v === "string" && v.length <= 2_000 && !/[\x00-\x20\x7f]/.test(v) && (!v || normalizeSearxngUrl(v) !== undefined),
	language: oneOf("auto", "id", "en"),
	replyLanguage: oneOf("auto", "id", "en"),
	model: modelId,
	thinking: oneOf("off", "low", "medium", "high", "max"),
	smartMax: oneOf(0, 1, 2),
	blockedModels: (v) => Array.isArray(v) && v.length <= 200 && v.every(modelId),
	mode: oneOf("ask_all", "ask_risky"),
	dailyLimit: amount,
	sessionLimit: amount,
	compaction: oneOf("saver", "balanced", "detail", "off"),
	theme: oneOf("auto", "light", "dark", "terminal"),
	animation: (v) => typeof v === "boolean",
	symbols: oneOf("auto", "unicode", "ascii"),
	notify: oneOf("unfocused", "always", "off"),
	verify: (v) => typeof v === "boolean",
	verifyRounds: (v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 20,
	agentMinutes: (v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 1_440,
	agentCredits: amount,
	askCostly: (v) => typeof v === "boolean",
	askBig: (v) => typeof v === "boolean",
	memory: (v) => typeof v === "boolean",
	sandbox: (v) => typeof v === "boolean",
	suggest: modelId,
	testCommand: (v) => typeof v === "string" && v.length <= 500 && !/[\x00-\x1f\x7f]/.test(v),
};

const PROJECT_KEYS = ["model", "thinking", "compaction", "replyLanguage", "sessionLimit", "testCommand"] as const;
export type ProjectSettings = Partial<Pick<Settings, (typeof PROJECT_KEYS)[number]>>;

function pick(raw: unknown, keys: readonly (keyof Settings)[]): Partial<Settings> {
	const out: Record<string, unknown> = {};
	if (isObject(raw)) for (const k of keys) if (Object.hasOwn(raw, k) && VALID[k](raw[k])) out[k] = raw[k];
	return out as Partial<Settings>;
}

const ALL = Object.keys(DEFAULTS) as (keyof Settings)[];

export function settingsStore(file: string, onProblem?: (p: StoreProblem) => void): StoreSpec<Partial<Settings>> {
	return { file, version: 1, empty: () => ({}), valid: isObject, ...(onProblem && { onProblem }) };
}

export const readSettings = (file: string, onProblem?: (p: StoreProblem) => void): Settings => ({ ...DEFAULTS, ...pick(readStore(settingsStore(file, onProblem)), ALL) });

/** Hanya kunci di [change] yang ditulis; setelan dari ghc yang lebih baru di berkas yang sama tetap ada. */
export async function saveSettings(file: string, change: Partial<Settings>): Promise<Settings> {
	for (const [k, v] of Object.entries(change)) if (!VALID[k as keyof Settings]?.(v)) throw new Error(`invalid setting: ${k}`);
	return { ...DEFAULTS, ...pick(await updateStore(settingsStore(file), (now) => ({ ...now, ...change })), ALL) };
}

export const projectSettingsFile = (project: string) => join(project, ".griphub-code", "settings.json");

export interface ProjectFile {
	settings: ProjectSettings;
	/** Kunci yang ada di berkas tetapi tidak boleh, atau nilainya salah. */
	ignored: string[];
}

export function readProjectSettings(project: string): ProjectFile | null {
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(projectSettingsFile(project), "utf8"));
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : { settings: {}, ignored: ["settings.json"] };
	}
	const settings = pick(raw, PROJECT_KEYS) as ProjectSettings;
	return { settings, ignored: isObject(raw) ? Object.keys(raw).filter((k) => !Object.hasOwn(settings, k)) : ["settings.json"] };
}

/** Setelan proyek di atas setelan pengguna. Batas kredit dari proyek hanya bisa memperketat. */
export function withProject(user: Settings, project: ProjectSettings | undefined): Settings {
	const out = { ...user, ...project };
	if (project?.sessionLimit !== undefined) {
		const limits = [user.sessionLimit, project.sessionLimit].filter((n) => n > 0);
		out.sessionLimit = limits.length ? Math.min(...limits) : 0;
	}
	return out;
}
