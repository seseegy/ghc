import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { convertOpenCodeSession, existingOpenCodeSession, OpenCodeImportError, openCodeSessionPath, saveOpenCodeSession } from "../src/import/opencode.ts";

const BIN = fileURLToPath(new URL("../bin/griphub.js", import.meta.url));
const MODEL = { id: "deepseek-v4.1-flash-1214", providerID: "coderra", variant: "max" };
const T0 = Date.UTC(2026, 0, 2, 3, 4, 5);

function exportFixture() {
	return {
		info: {
			id: "ses_uji_123",
			title: "Perbaiki login",
			time: { created: T0, updated: T0 + 10_000 },
			location: { directory: "/proyek/lama" },
		},
		messages: [
			{ id: "msg_model", type: "model-switched", time: { created: T0 + 100 }, model: MODEL },
			{
				id: "msg_u1",
				type: "user",
				time: { created: T0 + 200 },
				text: "Halo",
				files: [{ data: "aGVsbG8=", mime: "image/png", source: { type: "inline" } }],
			},
			{
				id: "msg_a1",
				type: "assistant",
				time: { created: T0 + 300, completed: T0 + 1_300 },
				model: MODEL,
				finish: "tool-calls",
				rawFinish: "tool_calls",
				tokens: { input: 100, output: 20, reasoning: 7, cache: { read: 50, write: 0 } },
				cost: 1.5,
				content: [
					{ type: "reasoning", text: "Pikir dulu" },
					{ type: "text", text: "Saya cek." },
					{
						type: "tool",
						id: "tool_1",
						name: "shell",
						time: { created: T0 + 400, ran: T0 + 500, completed: T0 + 900 },
						state: { status: "completed", input: { command: "echo hi" }, content: [{ type: "text", text: "hi\n" }], metadata: { exit: 0 } },
					},
					{
						type: "tool",
						id: "tool_2",
						name: "read",
						time: { created: T0 + 900, completed: T0 + 1_000 },
						state: { status: "error", input: { path: "x" }, error: { type: "not-found", message: "tidak ada" } },
					},
				],
			},
			{
				id: "msg_syn",
				type: "synthetic",
				time: { created: T0 + 1_400 },
				text: '<background-result kind="shell">ok</background-result>',
				metadata: { source: "shell" },
			},
			{ id: "msg_idle", type: "idle", time: { created: T0 + 1_450 }, outcome: "stop" },
			{ id: "msg_u2", type: "user", time: { created: T0 + 2_000 }, text: "Lanjut", files: [] },
			{
				id: "msg_a2",
				type: "assistant",
				time: { created: T0 + 2_100, completed: T0 + 2_600 },
				model: MODEL,
				finish: "stop",
				tokens: { input: 140, output: 10, cache: { read: 100, write: 0 } },
				content: [
					{ type: "reasoning", text: "Selesai" },
					{ type: "text", text: "Beres" },
				],
			},
		],
	};
}

function compactionFixture() {
	const raw = exportFixture();
	raw.messages.push({
		id: "msg_cmp",
		type: "compaction",
		time: { created: T0 + 3_000 },
		status: "completed",
		summary: "Ringkasan awal",
		metadata: { keepID: "msg_u2" },
	} as any);
	return raw;
}

let dir: string;
let agentDir: string;
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), "ghc-impor-")));
after(() => rmSync(ROOT, { recursive: true, force: true }));
beforeEach(() => {
	dir = mkdtempSync(join(ROOT, "tes-"));
	agentDir = join(dir, "agent");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("impor OpenCode: memetakan pesan, tool, gambar, synthetic, dan judul", () => {
	const raw = exportFixture();
	const converted = convertOpenCodeSession(raw, { cwd: "/proyek/baru", now: new Date(T0 + 99_000) });
	const { session, stats } = converted;
	assert.equal(session.header.type, "session");
	assert.equal(session.header.version, 3);
	assert.equal(session.header.id, "ses_uji_123");
	assert.equal(session.header.cwd, "/proyek/baru");
	assert.equal(session.header.timestamp, new Date(T0).toISOString());
	assert.equal(converted.source.title, "Perbaiki login");
	assert.equal(converted.source.directory, "/proyek/lama");
	assert.deepEqual(
		session.entries.map((e) => e.type === "message" ? `message:${(e as any).message.role}` : e.type === "custom_message" ? `custom_message:${(e as any).customType}` : e.type),
		["model_change", "thinking_level_change", "message:user", "message:assistant", "message:toolResult", "message:toolResult", "custom_message:opencode.synthetic", "message:user", "message:assistant", "session_info"],
	);
	assert.equal(new Set(session.entries.map((e) => e.id)).size, session.entries.length);
	session.entries.forEach((e, i) => assert.equal(e.parentId, i ? session.entries[i - 1]!.id : null));
	assert.equal(stats.userMessages, 2);
	assert.equal(stats.assistantMessages, 2);
	assert.equal(stats.toolCalls, 2);
	assert.equal(stats.toolResults, 2);
	assert.equal(stats.images, 1);
	assert.equal(stats.syntheticMessages, 1);
	assert.equal(stats.entries, 10);

	const model = session.entries.find((e) => e.type === "model_change") as any;
	assert.equal(model.provider, "coderra");
	assert.equal(model.modelId, "deepseek-v4.1-flash-1214");
	const thinkLevel = session.entries.find((e) => e.type === "thinking_level_change") as any;
	assert.equal(thinkLevel.thinkingLevel, "max");

	const firstUser = session.entries.find((e) => e.type === "message" && (e as any).message.role === "user") as any;
	assert.deepEqual(firstUser.message.content, [
		{ type: "text", text: "Halo" },
		{ type: "image", data: "aGVsbG8=", mimeType: "image/png" },
	]);
	const assistant = session.entries.find((e) => e.type === "message" && (e as any).message.role === "assistant") as any;
	assert.equal(assistant.message.provider, "coderra");
	assert.equal(assistant.message.model, "deepseek-v4.1-flash-1214");
	assert.equal(assistant.message.stopReason, "toolUse");
	assert.equal(assistant.message.thinkingLevel, "max");
	assert.equal(assistant.message.responseId, "msg_a1");
	assert.equal(assistant.message.rawStopReason, "tool_calls");
	assert.equal(assistant.message.durationMs, 1_000);
	assert.deepEqual(assistant.message.usage, {
		input: 100,
		output: 20,
		cacheRead: 50,
		cacheWrite: 0,
		reasoning: 7,
		totalTokens: 170,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	});
	assert.deepEqual(assistant.message.content, [
		{ type: "thinking", thinking: "Pikir dulu" },
		{ type: "text", text: "Saya cek." },
		{ type: "toolCall", id: "tool_1", name: "bash", arguments: { command: "echo hi" } },
		{ type: "toolCall", id: "tool_2", name: "read", arguments: { path: "x" } },
	]);
	const results = session.entries.filter((e) => e.type === "message" && (e as any).message.role === "toolResult") as any[];
	assert.equal(results.length, 2);
	assert.equal(results[0].message.toolCallId, "tool_1");
	assert.equal(results[0].message.toolName, "bash");
	assert.equal(results[0].message.isError, false);
	assert.equal(results[0].message.content[0].text, "hi\n");
	assert.equal(results[0].message.details.code, 0);
	assert.equal(results[0].message.details.ms, 400);
	assert.equal(results[1].message.toolCallId, "tool_2");
	assert.equal(results[1].message.isError, true);
	assert.equal(results[1].message.content[0].text, "tidak ada");

	const synthetic = session.entries.find((e) => e.type === "custom_message") as any;
	assert.equal(synthetic.customType, "opencode.synthetic");
	assert.equal(synthetic.display, false);
	assert.equal(synthetic.content, '<background-result kind="shell">ok</background-result>');
	assert.equal(synthetic.details.source, "shell");
	const info = session.entries.at(-1) as any;
	assert.equal(info.type, "session_info");
	assert.equal(info.name, "Perbaiki login");
});

test("impor OpenCode: berkas bisa dibaca SessionManager pi dan tidak menimpa impor lama", async () => {
	const converted = convertOpenCodeSession(exportFixture(), { cwd: "/proyek/baru" });
	const saved = saveOpenCodeSession(agentDir, converted);
	assert.equal(saved.path, openCodeSessionPath(agentDir, converted));
	assert.equal(saved.bytes, Buffer.byteLength(readFileSync(saved.path)));
	assert.ok(saved.path.startsWith(join(agentDir, "sessions", "--proyek-baru--")));
	const sm = SessionManager.open(saved.path);
	assert.equal(sm.getSessionId(), "ses_uji_123");
	assert.equal(sm.getCwd(), "/proyek/baru");
	assert.equal(sm.getSessionName(), "Perbaiki login");
	const context = sm.buildSessionContext().messages as any[];
	assert.deepEqual(
		context.map((m) => m.role),
		["user", "assistant", "toolResult", "toolResult", "custom", "user", "assistant"],
	);
	assert.equal(context[4].customType, "opencode.synthetic");
	assert.equal(context[4].display, false);
	const listed = await SessionManager.list("/proyek/baru", dirname(saved.path));
	assert.equal(listed.length, 1);
	assert.equal(listed[0]!.name, "Perbaiki login");
	assert.equal(listed[0]!.messageCount, 6);
	assert.equal(existingOpenCodeSession(agentDir, converted), saved.path);
	assert.throws(
		() => saveOpenCodeSession(agentDir, converted),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "exists" && e.message === saved.path,
	);
	const otherCwd = convertOpenCodeSession(exportFixture(), { cwd: "/proyek/lain" });
	assert.equal(existingOpenCodeSession(agentDir, otherCwd), saved.path);
	assert.throws(
		() => saveOpenCodeSession(agentDir, otherCwd),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "exists" && e.message === saved.path,
	);
});

test("impor OpenCode: opsi --last, --no-reasoning, --max-tool-output", () => {
	const noReasoning = convertOpenCodeSession(exportFixture(), { cwd: "/p", reasoning: false });
	assert.equal(noReasoning.stats.droppedReasoning, 2);
	for (const e of noReasoning.session.entries) {
		if (e.type !== "message" || (e as any).message.role !== "assistant") continue;
		assert.equal((e as any).message.content.some((c: any) => c.type === "thinking"), false);
	}

	const raw = exportFixture();
	const assistant = raw.messages[2] as any;
	assistant.content[2].state.content[0].text = "x".repeat(500);
	const cut = convertOpenCodeSession(raw, { cwd: "/p", maxToolOutput: 64 });
	const cutResult = cut.session.entries.find((e) => e.type === "message" && (e as any).message.role === "toolResult") as any;
	assert.equal(cut.stats.truncatedToolOutputs, 1);
	assert.match(cutResult.message.content[0].text, /output cut/);
	assert.ok(Buffer.byteLength(cutResult.message.content[0].text) <= 64);

	const limited = convertOpenCodeSession(exportFixture(), { cwd: "/p", last: 2 });
	assert.equal(limited.stats.userMessages, 1);
	assert.equal(limited.stats.assistantMessages, 1);
	assert.equal(limited.stats.syntheticMessages, 0);
	const limitedUsers = limited.session.entries.filter((e) => e.type === "message" && (e as any).message.role === "user") as any[];
	assert.equal(limitedUsers.length, 1);
	assert.equal(limitedUsers[0].message.content[0].text, "Lanjut");
});

test("impor OpenCode: compaction menjadi entri compaction pi, dan ringkasan dipakai bila keepID terpotong", async () => {
	const full = convertOpenCodeSession(compactionFixture(), { cwd: "/proyek/baru" });
	assert.equal(full.stats.compactions, 1);
	assert.equal(full.stats.compactionSummaries, 0);
	const keptUser = full.session.entries.find((e) => e.type === "message" && (e as any).message.role === "user" && (e as any).message.content[0].text === "Lanjut")!;
	const compaction = full.session.entries.find((e) => e.type === "compaction") as any;
	assert.equal(compaction.firstKeptEntryId, keptUser.id);
	assert.equal(compaction.summary, "Ringkasan awal");
	assert.ok(compaction.tokensBefore > 0);
	const saved = saveOpenCodeSession(agentDir, full);
	const context = SessionManager.open(saved.path).buildSessionContext().messages as any[];
	assert.deepEqual(
		context.map((m) => m.role),
		["compactionSummary", "user", "assistant"],
	);
	assert.equal(context[1].content[0].text, "Lanjut");

	const cut = convertOpenCodeSession(compactionFixture(), { cwd: "/proyek/baru", last: 2 });
	assert.equal(cut.stats.compactionSummaries, 1);
	const summary = cut.session.entries.find((e) => e.type === "custom_message" && (e as any).customType === "opencode.compaction") as any;
	assert.ok(summary);
	assert.equal(summary.display, false);
	assert.match(summary.content, /Ringkasan awal/);
	assert.equal(cut.session.entries.some((e) => e.type === "compaction"), false);
});

test("impor OpenCode: tool tanpa hasil dilengkapi, export rusak/tersamarkan ditolak", () => {
	const raw = exportFixture();
	const assistant = raw.messages[2] as any;
	assistant.content = [
		{
			type: "tool",
			id: "tool_running",
			name: "shell",
			state: { status: "running", input: { command: "sleep 10" } },
		},
	];
	const converted = convertOpenCodeSession(raw, { cwd: "/p" });
	assert.equal(converted.stats.synthesizedToolResults, 1);
	const result = converted.session.entries.find((e) => e.type === "message" && (e as any).message.role === "toolResult") as any;
	assert.equal(result.message.isError, true);
	assert.match(result.message.content[0].text, /interrupted/);

	assert.throws(
		() => convertOpenCodeSession({ info: { id: "ses_x", title: "[redacted:session-title:ses_x]" }, messages: [] }, { cwd: "/p" }),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "sanitized",
	);
	assert.throws(
		() => convertOpenCodeSession({ info: {}, messages: [] }, { cwd: "/p" }),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "invalid",
	);
	assert.throws(
		() => convertOpenCodeSession({ info: { id: "ses_x" }, messages: [{ id: "m", type: "idle" }] }, { cwd: "/p" }),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "empty",
	);
	assert.throws(
		() => convertOpenCodeSession(exportFixture(), { cwd: "/p", last: 0 }),
		(e: unknown) => e instanceof OpenCodeImportError && e.code === "invalid",
	);
	const badId = convertOpenCodeSession({ info: { id: "bad id!" }, messages: [{ id: "u", type: "user", text: "hai" }] }, { cwd: "/p" });
	assert.match(badId.session.header.id, /^oc-[0-9a-f]{16}$/);
});

const home = realpathSync(mkdtempSync(join(tmpdir(), "ghc-impor-cli-")));
after(() => rmSync(home, { recursive: true, force: true }));
const project = join(home, "proyek");
mkdirSync(project, { recursive: true });
const dataHome = join(home, "data");
const fixture = join(home, "export.json");
writeFileSync(fixture, JSON.stringify(exportFixture()));
const runCli = (args: string[], env: NodeJS.ProcessEnv = {}) => {
	const r = spawnSync(process.execPath, [BIN, ...args], {
		cwd: home,
		encoding: "utf8",
		env: { PATH: process.env.PATH, HOME: home, LANG: "id_ID.UTF-8", GRIPHUB_CODE_HOME: dataHome, ...env },
	});
	return { code: r.status, out: r.stdout, err: r.stderr };
};

test("CLI impor: --file, --json, dry-run, bantuan, dan tolak timpa", () => {
	const help = runCli(["import", "opencode", "--help"]);
	assert.equal(help.code, 0);
	assert.match(help.out, /griphub import opencode/);
	assert.equal(runCli(["import", "--help"]).code, 0);
	assert.equal(runCli(["import", "opencode", "--bukan-opsi"]).code, 2);
	assert.equal(runCli(["import", "opencode", "--file", fixture, "--last", "0"]).code, 2);
	assert.equal(runCli(["import", "opencode", "--file", fixture, "--cwd", join(home, "tidak-ada")]).code, 2);
	assert.equal(runCli(["import", "opencode", "--file", join(home, "tidak-ada.json")]).code, 2);
	assert.equal(runCli(["import", "opencode"]).code, 2);

	const dry = runCli(["import", "opencode", "--file", fixture, "--cwd", project, "--dry-run", "--json"]);
	assert.equal(dry.code, 0, dry.err);
	const dryReport = JSON.parse(dry.out);
	assert.equal(dryReport.dryRun, true);
	assert.equal(dryReport.source.id, "ses_uji_123");
	assert.equal(dryReport.stats.userMessages, 2);
	assert.equal(existsSync(join(dataHome, "agent")), false);

	const first = runCli(["import", "opencode", "--file", fixture, "--cwd", project, "--json"]);
	assert.equal(first.code, 0, first.err);
	const report = JSON.parse(first.out);
	assert.equal(report.dryRun, false);
	assert.equal(report.target.cwd, project);
	assert.ok(existsSync(report.target.path));
	assert.equal(report.stats.toolCalls, 2);
	const content = readFileSync(report.target.path, "utf8");
	assert.equal(SessionManager.open(report.target.path).getSessionName(), "Perbaiki login");
	assert.ok(readdirSync(join(dataHome, "agent", "sessions")).length === 1);

	const again = runCli(["import", "opencode", "--file", fixture, "--cwd", project]);
	assert.equal(again.code, 1);
	assert.match(again.err, /sudah pernah diimpor/);
	assert.equal(readFileSync(report.target.path, "utf8"), content);

	const english = runCli(["import", "opencode", "--help", "--lang", "en"]);
	assert.equal(english.code, 0);
	assert.match(english.out, /Import chats from OpenCode/);

	const sanitized = join(home, "sanitized.json");
	writeFileSync(sanitized, JSON.stringify({ info: { id: "ses_s", title: "x" }, messages: [{ id: "m", type: "user", text: "[redacted:text:m]" }] }));
	const bad = runCli(["import", "opencode", "--file", sanitized, "--cwd", project]);
	assert.equal(bad.code, 1);
	assert.match(bad.err, /sanitize/);
});

test("CLI impor: stdin, folder asal tidak ada, dan peringatan folder pengganti", () => {
	const dataFallback = join(home, "data-fallback");
	const raw = exportFixture();
	raw.info.id = "ses_uji_stdin";
	const r = spawnSync(process.execPath, [BIN, "import", "opencode", "--file", "-", "--json"], {
		cwd: home,
		encoding: "utf8",
		input: JSON.stringify(raw),
		env: { PATH: process.env.PATH, HOME: home, LANG: "id_ID.UTF-8", GRIPHUB_CODE_HOME: dataFallback },
	});
	assert.equal(r.status, 0, r.stderr);
	const report = JSON.parse(r.stdout);
	assert.equal(report.source.id, "ses_uji_stdin");
	assert.equal(report.target.cwd, home);
	assert.ok(report.warnings.some((w: string) => w.includes("/proyek/lama")));
	assert.ok(existsSync(report.target.path));
	assert.ok(report.target.path.startsWith(join(dataFallback, "agent", "sessions")));
	assert.match(report.target.path, /ses_uji_stdin\.jsonl$/);
});

test("CLI impor: memakai opencode session list/export bila id diberikan", () => {
	const binDir = join(home, "bin");
	mkdirSync(binDir, { recursive: true });
	const listFile = join(home, "daftar.json");
	const exportFile = join(home, "ekspor.json");
	writeFileSync(listFile, JSON.stringify([{ id: "ses_uji_123", title: "Perbaiki login", directory: "/proyek/lama", updated: T0 + 10_000 }]));
	const fixture2 = exportFixture();
	fixture2.info.id = "ses_uji_456";
	writeFileSync(exportFile, JSON.stringify(fixture2));
	const script = `#!/bin/sh\nif [ "$1" = "session" ] && [ "$2" = "export" ]; then cat "$FAKE_EXPORT"; exit 0; fi\nif [ "$1" = "session" ] && [ "$2" = "list" ]; then cat "$FAKE_LIST"; exit 0; fi\nexit 2\n`;
	const fake = join(binDir, "opencode");
	writeFileSync(fake, script, { mode: 0o755 });
	chmodSync(fake, 0o755);
	const viaId = runCli(["import", "opencode", "ses_uji_123", "--cwd", project, "--json"], {
		PATH: `${binDir}:${process.env.PATH}`,
		FAKE_LIST: listFile,
		FAKE_EXPORT: exportFile,
	});
	assert.equal(viaId.code, 0, viaId.err);
	const report = JSON.parse(viaId.out);
	assert.equal(report.source.id, "ses_uji_456");
	assert.ok(existsSync(report.target.path));
	const emptyBin = join(home, "kosong");
	mkdirSync(emptyBin, { recursive: true });
	// Batas yang lebih kecil dari satu byte tetap memangkas, tidak berubah menjadi tanpa batas.
	const kecil = runCli(["import", "opencode", "--file", exportFile, "--cwd", project, "--dry-run", "--json", "--max-tool-output", "0.0001"]);
	assert.ok(JSON.parse(kecil.out).stats.truncatedToolOutputs > 0, kecil.err);
	const missing = runCli(["import", "opencode", "ses_uji_123"], { PATH: emptyBin });
	assert.equal(missing.code, 2);
	assert.match(missing.err, /tidak ditemukan/);
});
