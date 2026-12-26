/** Masuk pertama kali: bahasa, kunci, cara kerja. Kepercayaan folder ditanyakan terpisah karena bergantung foldernya. */

import { existsSync } from "node:fs";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { AUTO_MODEL, baseUrlProblem, cleanKey, parseModels, RouterClient, RouterFailure, type Settings, VALID } from "@griphub-code/core";
import { credits } from "../format.ts";
import { TOPUP_URL } from "../info.ts";
import { errorText } from "../messages.ts";
import type { Services } from "../services.ts";
import { type Lang, TEXT } from "../text.ts";
import type { App } from "./app.ts";

/** Menguji kunci ke router, lalu menyimpannya hanya bila diterima. Mengembalikan teks galat, atau null bila berhasil. */
export async function tryKey(s: Services, raw: string, lang: Lang): Promise<string | null> {
	const t = TEXT[lang];
	const key = cleanKey(raw);
	if (!key) return t.login.notAKey;
	const url = s.isCustom() ? s.baseUrl() : undefined;
	try {
		// Endpoint khusus OpenAI-compatible tidak punya /v1/credits: kunci diuji dengan membaca daftar model.
		const body = await new RouterClient({ key: () => key, baseUrl: () => url }).get(url ? "/v1/models" : "/v1/credits");
		if (url && !parseModels(body).length) return t.login.customFailed(url, t.login.noModels);
	} catch (e) {
		if (url) {
			if (e instanceof RouterFailure && e.info.kind === "invalid_key") return t.login.customRejected(url);
			return t.login.customFailed(url, e instanceof RouterFailure ? (e.info.status ? `HTTP ${e.info.status}` : e.info.message) : (e as Error).message);
		}
		if (e instanceof RouterFailure) return e.info.kind === "invalid_key" ? t.login.rejected : errorText(e.info, "", lang);
		return t.error.network;
	}
	s.saveKey(key);
	return null;
}

const wrap = (text: string, width: number) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, width));

export async function login(app: App): Promise<boolean> {
	const t = app.t.login;
	const k = app.s.keyInfo();
	const customUrl = app.s.isCustom() ? app.s.baseUrl() : undefined;
	const value = await app.ask({
		title: customUrl ? t.customTitle : t.title,
		secret: true,
		body: (width, s) =>
			customUrl
				? wrap(t.customBody(customUrl), width)
				: [...wrap(k === "locked" ? app.t.keyLocked : t.body, width), s.underline(TOPUP_URL), "", ...wrap(t.dataNote, width)],
		placeholder: t.placeholder,
		hint: t.hint,
		working: t.testing,
		check: (v) => (v ? null : t.empty),
		submit: (v) => tryKey(app.s, v, app.lang),
	});
	if (value === null) return false;
	if (customUrl) {
		// Daftar model baru harus terdaftar di mesin yang sudah jalan.
		const r = await app.fetching(app.t.loading.models, () => app.keyChanged());
		if (!r.stopped) app.note(t.customStored(customUrl), "ok");
		if (app.settings.model === AUTO_MODEL && app.s.models.snapshot().models.length > 1) app.note(t.pickModel, "warn");
		return true;
	}
	const r = await app.fetching(t.reading, async () => {
		await app.keyChanged();
		return app.s.account.refresh(5_000).catch(() => null);
	});
	const a = r.stopped ? null : r.value;
	const place = app.s.keyInfo();
	app.note([a ? t.welcome(credits(a.balance, app.lang)) : t.stored, place && place !== "locked" && place.source === "file" ? t.inFile : ""].filter(Boolean).join(" "), "ok");
	return true;
}

/** Kartu alamat endpoint. null bila dibatalkan; teks kosong berarti GripHub Router. */
export async function askEndpoint(app: App, required = false): Promise<string | null> {
	const t = app.t.settings;
	const v = await app.ask({
		title: t.names.baseUrl,
		body: (w) => wrap(t.baseUrlBody, w),
		placeholder: "https://api.example.com/v1",
		initial: app.s.settings.baseUrl,
		check: (x) => {
			const url = x.trim();
			if (!url) return required ? t.baseUrlBad.invalid : null;
			const problem = baseUrlProblem(url);
			return problem ? t.baseUrlBad[problem] : VALID.baseUrl(url) ? null : t.baseUrlBad.invalid;
		},
	});
	return v === null ? null : v.trim();
}

/** Menyimpan alamat baru dan menyesuaikan yang sedang jalan. Kunci terikat ke alamat, jadi alamat baru meminta kuncinya. */
export async function useEndpoint(app: App, url: string): Promise<void> {
	const before = app.s.baseUrl();
	await app.saveSetting({ baseUrl: url });
	app.s.reload();
	if (app.s.baseUrl() === before) return;
	if (app.s.key()) await app.fetching(app.t.loading.models, () => app.keyChanged());
	if (!app.s.isCustom()) return app.note(app.s.key() ? app.t.login.backToRouter : `${app.t.login.backToRouter} ${app.t.login.later}`, "ok");
	app.note(app.t.customBalance(app.s.baseUrl()!), "ok");
	if (!app.s.key() && !(await login(app))) app.note(app.t.login.later);
}

export async function onboard(app: App): Promise<void> {
	if (!existsSync(app.s.paths.settings)) {
		const both = `${TEXT.id.login.language} / ${TEXT.en.login.language}`;
		const lang = await app.card<Lang>({
			title: both,
			start: app.lang === "en" ? 1 : 0,
			options: [{ label: "Bahasa Indonesia", value: "id" }, { label: "English", value: "en" }],
		});
		if (lang) {
			await app.saveSetting({ language: lang } satisfies Partial<Settings>);
			app.setLanguage();
		}
	}
	if (!app.s.isCustom()) {
		const where = await app.card<"router" | "own">({
			title: app.t.login.whereTitle,
			options: [
				{ label: app.t.login.router, detail: app.t.login.routerDetail, value: "router" },
				{ label: app.t.login.own, detail: app.t.login.ownDetail, value: "own" },
			],
		});
		const url = where === "own" ? await askEndpoint(app, true) : "";
		// Batal di salah satu kartu: jangan meminta kunci untuk layanan yang belum dipilih.
		if (!where || url === null) {
			app.note(app.t.login.later);
			return;
		}
		if (url) {
			await app.saveSetting({ baseUrl: url });
			app.s.reload();
		}
	}
	// Kunci untuk alamat ini bisa sudah tersimpan.
	if (!app.s.key() && !(await login(app))) {
		app.note(app.t.login.later);
		return;
	}
	const t = app.t.login;
	const mode = await app.card<"ask_risky" | "ask_all">({
		title: t.modeTitle,
		options: [
			{ label: `${app.t.mode.ask_risky} ${t.suggested}`, detail: t.risky, value: "ask_risky" },
			{ label: app.t.mode.ask_all, detail: t.all, value: "ask_all" },
		],
	});
	if (mode) await app.saveSetting({ mode });
	if (!app.s.isCustom()) app.note(t.dailyOffer);
}
