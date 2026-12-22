/** Sandbox di dalam chat: perintah yang terhalang, izin untuk keluar, dan keadaannya di layar. */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { probeSandbox } from "@griphub-code/core";
import { Bench } from "./fixtures/griphub.ts";
import { conversation, scripted } from "./fixtures/scenario.ts";
import { call, withTui } from "./fixtures/tui.ts";

const { kind, why } = await probeSandbox();

describe("sandbox di chat", { skip: kind ? false : `tidak tersedia di sini: ${why}` }, () => {
	// Di luar /tmp, karena folder sementara memang boleh ditulis.
	const outside = mkdtempSync(join(homedir(), ".ghc-uji-"));
	const target = join(outside, "hasil.txt");
	process.on("exit", () => rmSync(outside, { recursive: true, force: true }));
	const script = `require("fs").writeFileSync(${JSON.stringify(target)}, "x"); console.log("TERTULIS")\n`;
	const run = (unsandboxed: boolean) => call("bash", { command: "node tulis.cjs", ...(unsandboxed && { unsandboxed }) });

	test("yang diizinkan tetap terkurung; keluar dari sandbox ditanyakan tersendiri, tanpa pilihan Selalu", () =>
		withTui({ reply: scripted([[/^tulis/, [{ tool: run(false) }, { tool: run(true) }, { text: "Beres." }]], [/^lagi/, [{ tool: run(true) }, { text: "Oke." }]]]) }, {}, async (u) => {
			await u.say("tulis");
			await u.answer(/Jalankan perintah ini\?[\s\S]*Selalu untuk/, "2");
			const card = await u.see(/berjalan di luar sandbox/);
			assert.ok(!existsSync(target));
			assert.doesNotMatch(card, /Selalu untuk/);
			await u.answer(/di luar sandbox/, "1");
			await u.see(/Beres\.[\s\S]*✓ Selesai/);
			assert.ok(existsSync(target));
			const { results } = conversation(u.bench.mock.calls.at(-1)!.body);
			assert.match(results[0]!, /This ran in a sandbox[\s\S]*unsandboxed: true/);
			assert.match(results[1]!, /TERTULIS/);
			// Izin "Selalu" untuk perintahnya tidak berlaku untuk keluar dari sandbox.
			await u.say("lagi");
			await u.see(/lagi[\s\S]*berjalan di luar sandbox/);
			assert.match(await u.all(), /kode 1 · terhalang sandbox/);
			assert.doesNotMatch(await u.all(), /This ran in a sandbox/);
		}, (b) => b.put("tulis.cjs", script)));

	test("mode skrip tidak pernah keluar dari sandbox, dan setelan mati mengembalikan cara lama", async () => {
		rmSync(target, { force: true });
		const b = await Bench.start({ reply: scripted([[/./, [{ tool: run(true) }, { text: "Selesai." }]]]) });
		try {
			b.put("tulis.cjs", script);
			const go = () => b.run(["-p", "tulis", "--allow", "node tulis.cjs"], { GRIPHUB_TEST_PACE: "0.02" });
			await go();
			assert.match(conversation(b.mock.calls.at(-1)!.body).results[0]!, /nobody can approve running this without the sandbox/);
			assert.ok(!existsSync(target));
			const doctor = await b.run(["doctor"], { LANG: "id_ID.UTF-8" });
			assert.match(doctor.stdout, /Sandbox +nyala/);
			b.setting({ sandbox: false });
			await go();
			assert.ok(existsSync(target));
			assert.doesNotMatch(JSON.stringify(b.mock.calls.at(-1)!.body), /unsandboxed":\{/);
		} finally {
			await b.stop();
		}
	});
});
