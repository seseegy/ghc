/** Masuk pertama kali: bahasa, kunci, cara kerja. Kepercayaan folder ditanyakan terpisah karena bergantung foldernya. */

import { existsSync } from "node:fs";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { cleanKey, RouterClient, RouterFailure, type Settings } from "@griphub-code/core";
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
	const custom = s.isCustom();
	try {
		// Endpoint khusus OpenAI-compatible tidak punya /v1/credits: kunci diuji dengan membaca daftar model.
		await new RouterClient({ key: () => key, baseUrl: () => s.baseUrl() }).get(custom ? "/v1/models" : "/v1/credits");
	} catch (e) {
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
		title: t.title,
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
		app.note(t.customStored(customUrl), "ok");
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
	if (!(await login(app))) {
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
	app.note(t.dailyOffer);
}
