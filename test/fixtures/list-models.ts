/** Isi pemilih model pi seperti dilihat pengguna, lewat jalur peluncuran yang sama dengan `griphub -p`. */

import { AccountService, dataPaths, findKey, ModelService, RouterClient } from "../../packages/core/src/index.ts";
import { emptyReport } from "../../packages/cli/src/agent/extension.ts";
import { hideOtherServices, launch } from "../../packages/cli/src/agent/launch.ts";

const paths = dataPaths();
const key = findKey(paths.credentials)!.key;
const hidden = process.argv.includes("--tampak") ? {} : hideOtherServices();
const client = new RouterClient({ key: () => key });
const models = await new ModelService(client, paths.models).refresh();
await launch({
	args: ["--offline", "--no-extensions", "--list-models"],
	paths,
	version: "0.0.0",
	piVersion: "uji",
	options: { key, models, account: new AccountService(client, paths.account), mode: "script", rules: [], project: process.cwd(), dataDir: paths.dir, hidden, report: emptyReport(), explain: () => "" },
});
