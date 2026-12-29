/** Perintah `griphub import opencode`. Punya opsi sendiri, jadi tidak lewat pengurai utama. */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { dataPaths } from "@griphub-code/core";
import { secretsIn } from "@griphub-code/link";
import { type Lang, TEXT } from "../text.ts";
import { convertOpenCodeSession, existingOpenCodeSession, openCodeSessionPath, OpenCodeImportError, saveOpenCodeSession, sourceDirectory, type ConvertedOpenCodeSession } from "./opencode.ts";
import { IMPORT_TEXT } from "./text.ts";

/** `griphub import data.csv` adalah pesan biasa untuk agent; `griphub import opencode ...` perintah. */
export const isImportCommand = (argv: string[]): boolean => {
	if (argv[0] !== "import" && argv[0] !== "impor") return false;
	if (argv.length === 1) return true;
	const second = argv[1]!;
	return second === "opencode" || second.startsWith("-");
};

interface Parsed {
	help: boolean;
	dry: boolean;
	json: boolean;
	reasoning: boolean;
	file?: string;
	cwd?: string;
	last?: string;
	maxToolOutput?: string;
	lang?: string;
	positionals: string[];
	problem?: { kind: "badOption" | "needsValue"; name: string };
}

function parseArgs(args: string[]): Parsed {
	const out: Parsed = { help: false, dry: false, json: false, reasoning: true, positionals: [] };
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a === "--help" || a === "-h") {
			out.help = true;
			continue;
		}
		if (a === "--dry-run") {
			out.dry = true;
			continue;
		}
		if (a === "--json") {
			out.json = true;
			continue;
		}
		if (a === "--no-reasoning") {
			out.reasoning = false;
			continue;
		}
		const eq = a.startsWith("--") ? a.indexOf("=") : -1;
		const name = eq > 0 ? a.slice(0, eq) : a;
		const inline = eq > 0 ? a.slice(eq + 1) : undefined;
		const take = (): string | undefined => {
			if (inline !== undefined) return inline;
			const v = args[++i];
			return v !== undefined && !v.startsWith("--") ? v : undefined;
		};
		if (name === "--file" || name === "--berkas") {
			const v = take();
			if (!v) return { ...out, problem: { kind: "needsValue", name } };
			out.file = v;
		} else if (name === "--cwd" || name === "--folder") {
			const v = take();
			if (!v) return { ...out, problem: { kind: "needsValue", name } };
			out.cwd = v;
		} else if (name === "--last" || name === "--terakhir") {
			const v = take();
			if (!v) return { ...out, problem: { kind: "needsValue", name } };
			out.last = v;
		} else if (name === "--max-tool-output") {
			const v = take();
			if (!v) return { ...out, problem: { kind: "needsValue", name } };
			out.maxToolOutput = v;
		} else if (name === "--lang") {
			const v = take();
			if (!v) return { ...out, problem: { kind: "needsValue", name } };
			out.lang = v;
		} else if (a.startsWith("-")) {
			return { ...out, problem: { kind: "badOption", name: a } };
		} else {
			out.positionals.push(a);
		}
	}
	return out;
}

interface OpenCodeSessionRow {
	id: string;
	title?: string | undefined;
	updated?: number | undefined;
	directory?: string | undefined;
}

type OpenCodeRun = { ok: true; stdout: string } | { ok: false; why: "missing" | "failed"; detail: string };

function callOpenCode(args: string[]): OpenCodeRun {
	const bin = process.env.GRIPHUB_OPENCODE_BIN || "opencode";
	const r = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1" } });
	if (r.error) {
		const code = (r.error as NodeJS.ErrnoException).code;
		return { ok: false, why: code === "ENOENT" ? "missing" : "failed", detail: r.error.message };
	}
	if (r.status !== 0) return { ok: false, why: "failed", detail: (r.stderr || r.stdout || "").trim().slice(0, 500) };
	return { ok: true, stdout: r.stdout ?? "" };
}

const isRecord = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function listOpenCode(): { ok: true; sessions: OpenCodeSessionRow[] } | { ok: false; why: "missing" | "failed"; detail: string } {
	const r = callOpenCode(["session", "list", "-n", "30", "--format", "json"]);
	if (!r.ok) return r;
	try {
		const parsed = JSON.parse(r.stdout);
		if (!Array.isArray(parsed)) throw new Error("the session list is not an array");
		const sessions: OpenCodeSessionRow[] = [];
		for (const row of parsed) {
			if (!isRecord(row) || typeof row.id !== "string" || !row.id) continue;
			sessions.push({
				id: row.id,
				...(typeof row.title === "string" && row.title.trim() && { title: row.title.trim() }),
				...(typeof row.updated === "number" && { updated: row.updated }),
				...(typeof row.directory === "string" && row.directory && { directory: row.directory }),
			});
		}
		sessions.sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
		return { ok: true, sessions };
	} catch (e) {
		return { ok: false, why: "failed", detail: (e as Error).message };
	}
}

function exportOpenCode(id: string): { ok: true; data: unknown } | { ok: false; why: "missing" | "failed"; detail: string } {
	const r = callOpenCode(["session", "export", id]);
	if (!r.ok) return r;
	try {
		return { ok: true, data: JSON.parse(r.stdout.replace(/^\uFEFF/, "")) };
	} catch (e) {
		return { ok: false, why: "failed", detail: (e as Error).message };
	}
}

function normalizeFolder(value: string): string | null {
	const path = resolve(value.replace(/^~(?=$|\/)/, homedir()));
	try {
		return existsSync(path) && statSync(path).isDirectory() ? realpathSync(path) : null;
	} catch {
		return null;
	}
}

function shownPath(path: string): string {
	const home = homedir();
	return path === home ? "~" : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

function explainImportError(e: unknown, t: (typeof IMPORT_TEXT)[Lang]): string {
	if (e instanceof OpenCodeImportError) {
		if (e.code === "sanitized") return t.sanitized;
		if (e.code === "empty") return t.empty;
		if (e.code === "old") return t.old;
		if (e.code === "exists") return t.exists(e.message);
		return t.invalid;
	}
	return (e as Error)?.message ?? String(e);
}

export async function importCommand(argv: string[], usual: Lang): Promise<number> {
	const args = argv.slice(1);
	if (args[0] !== undefined && !args[0].startsWith("-")) {
		if (args[0] !== "opencode") {
			console.error(IMPORT_TEXT[usual].usage);
			return 2;
		}
		args.shift();
	}
	const p = parseArgs(args);
	const lang: Lang = p.lang === "id" || p.lang === "en" ? p.lang : usual;
	const t = IMPORT_TEXT[lang];
	const misuse = (message: string) => {
		console.error(message);
		return 2;
	};
	if (p.help) {
		console.log(t.usage);
		return 0;
	}
	if (p.problem) return misuse(p.problem.kind === "badOption" ? t.badOption(p.problem.name) : t.needsValue(p.problem.name));
	if (p.positionals.length > 1) return misuse(t.usage);
	const requestedId = p.positionals[0];
	if (p.file !== undefined && requestedId !== undefined) return misuse(t.sourceConflict);

	let last: number | undefined;
	if (p.last !== undefined) {
		const n = Number(p.last);
		if (!Number.isInteger(n) || n < 1) return misuse(t.badLast);
		last = n;
	}
	let maxToolOutput: number | undefined;
	if (p.maxToolOutput !== undefined) {
		const kb = Number(p.maxToolOutput);
		if (!Number.isFinite(kb) || kb <= 0) return misuse(t.badMax);
		// Nol berarti tanpa batas, jadi angka yang sangat kecil tidak boleh dibulatkan ke sana.
		maxToolOutput = Math.max(1, Math.floor(kb * 1024));
	}

	let raw: unknown;
	let fileLabel: string | undefined;
	if (p.file !== undefined) {
		fileLabel = p.file;
		let text: string;
		if (p.file === "-") {
			try {
				text = readFileSync(0, "utf8");
			} catch (e) {
				console.error(t.fileRead("stdin", (e as Error).message));
				return 1;
			}
		} else {
			const path = resolve(p.file.replace(/^~(?=$|\/)/, homedir()));
			if (!existsSync(path) || !statSync(path).isFile()) {
				console.error(t.fileMissing(p.file));
				return 2;
			}
			try {
				text = readFileSync(path, "utf8");
			} catch (e) {
				console.error(t.fileRead(p.file, (e as Error).message));
				return 1;
			}
		}
		try {
			raw = JSON.parse(text.replace(/^\uFEFF/, ""));
		} catch (e) {
			console.error(t.invalidJson((e as Error).message));
			return 1;
		}
	} else if (requestedId !== undefined) {
		const got = exportOpenCode(requestedId);
		if (!got.ok) {
			console.error(got.why === "missing" ? t.missing : t.exportFailed(got.detail || requestedId));
			return got.why === "missing" ? 2 : 1;
		}
		raw = got.data;
	} else {
		if (!process.stdin.isTTY) return misuse(t.needsSource);
		const listed = listOpenCode();
		if (!listed.ok) {
			console.error(listed.why === "missing" ? t.missing : t.listFailed(listed.detail));
			return listed.why === "missing" ? 2 : 1;
		}
		if (!listed.sessions.length) {
			console.error(t.listEmpty);
			return 1;
		}
		console.error(t.listTitle);
		listed.sessions.forEach((s, i) => {
			const title = s.title || t.untitled;
			const when = s.updated !== undefined ? ` · ${new Date(s.updated).toLocaleString(lang === "id" ? "id-ID" : "en-GB")}` : "";
			const dir = s.directory ? ` · ${s.directory}` : "";
			console.error(`  ${i + 1}. ${title}${dir}${when}`);
		});
		const rl = createInterface({ input: process.stdin, output: process.stderr });
		let answer: string;
		try {
			answer = (await rl.question(t.listPick)).trim();
		} catch {
			console.error(t.cancelled);
			return 1;
		} finally {
			rl.close();
		}
		if (!answer) {
			console.error(t.cancelled);
			return 1;
		}
		const n = Number(answer);
		if (!Number.isInteger(n) || n < 1 || n > listed.sessions.length) return misuse(t.listBad(answer));
		const chosen = listed.sessions[n - 1]!;
		const got = exportOpenCode(chosen.id);
		if (!got.ok) {
			console.error(got.why === "missing" ? t.missing : t.exportFailed(got.detail || chosen.id));
			return got.why === "missing" ? 2 : 1;
		}
		raw = got.data;
	}

	const warnings: string[] = [];
	let cwd: string;
	if (p.cwd !== undefined) {
		const resolved = normalizeFolder(p.cwd);
		if (!resolved) return misuse(t.badCwd(p.cwd));
		cwd = resolved;
	} else {
		const sourceDir = sourceDirectory(raw);
		if (sourceDir) {
			const resolved = normalizeFolder(sourceDir);
			if (resolved) cwd = resolved;
			else {
				try {
					cwd = realpathSync(process.cwd());
				} catch {
					cwd = process.cwd();
				}
				warnings.push(t.cwdFallback(sourceDir, cwd));
			}
		} else {
			try {
				cwd = realpathSync(process.cwd());
			} catch {
				cwd = process.cwd();
			}
		}
	}

	let converted: ConvertedOpenCodeSession;
	try {
		converted = convertOpenCodeSession(raw, { cwd, ...(last !== undefined && { last }), reasoning: p.reasoning, ...(maxToolOutput !== undefined && { maxToolOutput }) });
	} catch (e) {
		console.error(explainImportError(e, t));
		return 1;
	}

	const agentDir = dataPaths().agent;
	const targetPath = openCodeSessionPath(agentDir, converted);
	const existing = existingOpenCodeSession(agentDir, converted);
	if (existing && !p.dry) {
		console.error(t.exists(shownPath(existing)));
		return 1;
	}
	if (existing && p.dry) warnings.push(t.existsWarning(shownPath(existing)));

	const secrets = secretsIn(converted.session);
	if (secrets.count) {
		const kinds = secrets.kinds.map((k) => TEXT[lang].secret[k] ?? k).join(", ");
		warnings.push(t.secretWarning(secrets.count, kinds));
	}
	let savedPath = targetPath;
	let bytes = 0;
	if (!p.dry) {
		try {
			const saved = saveOpenCodeSession(agentDir, converted);
			savedPath = saved.path;
			bytes = saved.bytes;
		} catch (e) {
			if (e instanceof OpenCodeImportError && e.code === "exists") {
				console.error(t.exists(shownPath(e.message)));
				return 1;
			}
			console.error((e as Error)?.message ?? String(e));
			return 1;
		}
	}

	const parts: string[] = [];
	if (converted.stats.droppedReasoning) parts.push(t.part.reasoning(converted.stats.droppedReasoning));
	if (converted.stats.truncatedToolOutputs) parts.push(t.part.truncated(converted.stats.truncatedToolOutputs));
	if (converted.stats.synthesizedToolResults) parts.push(t.part.synthesized(converted.stats.synthesizedToolResults));
	if (converted.stats.compactionSummaries) parts.push(t.part.compactionSummary(converted.stats.compactionSummaries));
	const skipped =
		converted.stats.skippedEmpty +
		converted.stats.skippedCompaction +
		Object.values(converted.stats.skippedMessages).reduce((a, b) => a + b, 0) +
		Object.values(converted.stats.skippedBlocks).reduce((a, b) => a + b, 0);
	if (skipped) parts.push(t.part.skipped(skipped));

	if (p.json) {
		console.log(
			JSON.stringify({
				v: 1,
				ok: true,
				dryRun: p.dry,
				source: {
					type: "opencode",
					id: converted.source.id,
					title: converted.source.title,
					directory: converted.source.directory,
					...(fileLabel && fileLabel !== "-" ? { file: fileLabel } : {}),
				},
				target: { cwd, path: savedPath, exists: existing !== null },
				stats: converted.stats,
				secrets: { count: secrets.count, kinds: secrets.kinds },
				warnings,
				...(!p.dry && { bytes }),
			}),
		);
		return 0;
	}
	console.log(t.imported(converted.source.title));
	console.log(t.statsLine(converted.stats));
	if (parts.length) console.log(t.adjustments(parts));
	if (p.dry) {
		console.log(t.dryRun);
		console.log(t.wouldSave(shownPath(savedPath)));
	} else {
		console.log(t.savedAt(shownPath(savedPath)));
		console.log(t.openHint);
	}
	for (const warning of warnings) console.error(warning);
	return 0;
}
