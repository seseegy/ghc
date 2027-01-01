/** Percaya folder dan setelannya, sebelum mesin dibuka. Dipakai tampilan terminal dan layanan; bedanya hanya siapa yang ditanya. */

import { readProjectSettings, setTrust, type Settings, trustContent, type TrustContent, trustState, withProject } from "@griphub-code/core";
import { kindSource } from "./kinds.ts";
import { mcpFiles, type Services } from "./services.ts";

export interface Folder {
	trusted: boolean;
	content: TrustContent | null;
	settings: Settings;
	skillDirs: string[];
	mcpFiles: ReturnType<typeof mcpFiles>;
	kinds: ReturnType<typeof kindSource>;
}

/** [ask] mengembalikan null bila pertanyaannya ditutup tanpa jawaban: tidak dipakai sekarang, dan ditanyakan lagi lain kali. */
export async function openFolder(s: Services, project: string, settings: Settings, o: { trust?: boolean; ask: (content: TrustContent, changed: boolean) => Promise<boolean | null> }): Promise<Folder> {
	const content = trustContent(project);
	let trusted = o.trust === true;
	if (content && !trusted) {
		const state = trustState(s.paths.trust, project, content);
		trusted = state === "trusted";
		if (!trusted && state !== "declined") {
			const said = await o.ask(content, state === "changed");
			if (said !== null) await setTrust(s.paths.trust, project, content, said);
			trusted = said === true;
		}
	}
	const own = trusted ? readProjectSettings(project) : null;
	return { trusted, content, settings: own ? withProject(settings, own.settings) : settings, skillDirs: trusted ? (content?.skillDirs ?? []) : [], mcpFiles: mcpFiles(s, trusted ? content : null), kinds: kindSource(s, project, trusted, content?.agents) };
}
