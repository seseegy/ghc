/**
 * `griphub -p`: percobaan sekali jalan di atas pi, untuk membuktikan kunci di memori dan biaya di riwayat (rancangan 3.3).
 * Mode skripnya yang lengkap (bagian 9) menyusul di Tahap 1.
 */

import { realpathSync } from "node:fs";
import { AccountService, dataPaths, findKey, formatCredits, ModelService, redactKeys, RouterClient, RouterFailure } from "@griphub-code/core";
import { emptyReport } from "./agent/extension.ts";
import { hideOtherServices, launch } from "./agent/launch.ts";
import { PROVIDER } from "./agent/models.ts";
import { reasons, savedRules } from "./policy-check.ts";
import { type Lang, TEXT } from "./text.ts";

export interface RunOptions {
	prompt?: string;
	model?: string;
	json?: boolean;
	noSession?: boolean;
	/** Tampilan interaktif pi; hanya dipakai pengukur kecepatan buka. */
	interactive?: boolean;
	lang: Lang;
	version: string;
	piVersion: string;
}

export async function run(o: RunOptions): Promise<number> {
	const t = TEXT[o.lang];
	const paths = dataPaths();
	// Paling awal, sebelum pi dimuat atau proses anak apa pun dimulai.
	const found = findKey(paths.credentials);
	const hidden = hideOtherServices();
	const fail = (code: number, message: string) => {
		console.error(message);
		return code;
	};
	if (!o.interactive && !o.prompt?.trim()) return fail(2, t.noPrompt);
	if (!o.interactive && !o.model) return fail(2, t.noModel);
	if (!found) return fail(4, t.noKey);
	const { key } = found;
	const client = new RouterClient({ key: () => key });
	const account = new AccountService(client, paths.account);
	const models = new ModelService(client, paths.models);
	try {
		// Bersamaan, dan dari simpanan bila masih segar: pembukaan tidak menunggu jaringan dua kali.
		await Promise.all([models.refresh(), account.refresh(5 * 60_000)]);
	} catch (e) {
		if (e instanceof RouterFailure && e.info.kind === "invalid_key") return fail(4, t.routerFailed(redactKeys(e.message)));
		if (!models.snapshot().models.length) return fail(1, t.routerFailed(redactKeys((e as Error).message)));
	}
	const list = models.snapshot().models;
	if (o.model && !list.some((m) => m.id === o.model && m.endpoint !== "images")) return fail(2, t.unknownModel(o.model));

	const project = realpathSync(process.cwd());
	const report = emptyReport();
	const args = ["--offline", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes", "--no-mcp", "--no-approve"];
	if (o.model) args.push("--provider", PROVIDER, "--model", o.model);
	if (o.noSession) args.push("--no-session");
	if (o.json) args.push("--mode", "json");
	// Setelah `--`, tanda hubung di awal pesan bukan opsi. `@` di awal masih berarti berkas bagi pi, jadi diberi spasi.
	if (!o.interactive) args.push("-p", "--", o.prompt!.replace(/^@/, " @"));
	process.exitCode = 0;
	await launch({
		args,
		paths,
		version: o.version,
		piVersion: o.piVersion,
		options: { key, models: list, account, mode: "script", rules: savedRules(project), project, dataDir: paths.dir, hidden, report, explain: (v) => t.blocked(reasons(v.concerns, o.lang)) },
	});
	if (o.interactive) return 0;
	const failed = Number(process.exitCode ?? 0) !== 0;
	const real = report.requests > 0 && report.settled === report.requests;
	if (report.requests) console.error(report.unpriced && !real ? t.costUnknown : t.cost(formatCredits(real ? report.actual : report.estimated, o.lang), real));
	if (report.denied.length) console.error(t.denied(report.denied.length));
	if (failed) return report.invalidKey ? 4 : report.noCredits ? 5 : 1;
	return report.denied.length ? 3 : 0;
}
