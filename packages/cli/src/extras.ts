/** `griphub mcp …` dan `griphub skill …`. */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { describeMcp, editMcpFile, findSecrets, isObject, readMcpFile, trustContent, userMcpFile } from "@griphub-code/core";
import { bytes, date } from "./format.ts";
import { visible } from "./policy-check.ts";
import type { Services } from "./services.ts";
import { fetchSkill, type FoundSkill, install, installed, parseSource, skillDiff, SkillError } from "./skills.ts";
import { TEXT } from "./text.ts";
import { waiting } from "./wait.ts";

const say = (text: string) => console.log(text);
const complain = (text: string) => (console.error(text), 2);

// --- mcp -------------------------------------------------------------------------------------------------------------

export async function mcpCommand(sv: Services, argv: string[]): Promise<number> {
	const t = TEXT[sv.lang].mcp;
	const file = userMcpFile(sv.paths.dir);
	const [what = "list", name, ...rest] = argv;
	const mine = readMcpFile(file, "user");
	if (mine.problem && what !== "list") return complain(t.badFile(file, mine.problem));
	if (what === "list") {
		if (mine.problem) console.error(t.badFile(file, mine.problem));
		const project = trustContent(process.cwd())?.items.filter((i) => i.kind === "mcp") ?? [];
		if (!mine.entries.length && !project.length) say(t.none);
		for (const e of mine.entries) say(`${e.name}${e.raw.enabled === false ? ` (${t.state.off})` : ""}\n  ${visible(describeMcp(e.raw))}`);
		for (const i of project) say(`${visible(i.path)} ${t.projectOnly}\n  ${visible(i.detail ?? "")}`);
		return 0;
	}
	if (what === "remove" && name) {
		if (!mine.entries.some((e) => e.name === name)) return complain(t.unknown(visible(name)));
		editMcpFile(file, name, null);
		say(t.removed(name));
		return 0;
	}
	if (what !== "add" || !name) return complain(t.usage);
	if (mine.entries.some((e) => e.name === name)) return complain(t.exists(visible(name)));
	const entry: Record<string, unknown> = {};
	const env: Record<string, string> = {};
	const headers: Record<string, string> = {};
	let i = 0;
	for (; i < rest.length; i++) {
		const a = rest[i]!;
		const next = () => rest[++i] ?? "";
		if (a === "--") {
			i++;
			break;
		}
		if (a === "--url") entry.url = next();
		else if (a === "--env") {
			const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(next());
			if (!m) return complain(t.usage);
			env[m[1]!] = m[2]!;
		} else if (a === "--header") {
			const m = /^([\w-]+):\s*(.+)$/.exec(next());
			if (!m) return complain(t.usage);
			headers[m[1]!] = m[2]!;
		} else if (a.startsWith("-")) return complain(t.usage);
		else break;
	}
	const [command, ...args] = rest.slice(i);
	if (Boolean(command) === Boolean(entry.url)) return complain(t.usage);
	if (command) Object.assign(entry, { command, ...(args.length && { args }), ...(Object.keys(env).length && { env }) });
	else if (Object.keys(headers).length) entry.headers = headers;
	const { validateMcpServerConfig } = await import("@earendil-works/pi-mcp");
	const v = validateMcpServerConfig(name, entry);
	if (v.kind === "invalid") return complain(t.invalid(v.error));
	editMcpFile(file, name, entry);
	say(t.added(name, visible(describeMcp(entry))));
	const values = [...Object.values(isObject(entry.env) ? entry.env : {}), ...Object.values(headers)].map(String);
	if (values.some((x) => !x.includes("${") && (x.length >= 20 || findSecrets(x).length))) console.error(`! ${t.plainSecret}`);
	return 0;
}

// --- skill -----------------------------------------------------------------------------------------------------------

async function yes(question: string, always: boolean): Promise<boolean> {
	if (always) return true;
	if (!process.stdin.isTTY) return false;
	const rl = createInterface({ input: process.stdin, output: process.stderr });
	try {
		return /^(?:y|ya|yes)$/i.test((await rl.question(`${question} `)).trim());
	} catch {
		return false;
	} finally {
		rl.close();
	}
}

const shown = (text: string, max: number) => {
	const lines = text.split("\n").map((l) => visible(l).slice(0, 400));
	return [...lines.slice(0, max).map((l) => `  │ ${l}`), ...(lines.length > max ? [`  … +${lines.length - max}`] : [])].join("\n");
};

export async function skillCommand(sv: Services, argv: string[]): Promise<number> {
	const t = TEXT[sv.lang].skill;
	const root = join(sv.paths.agent, "skills");
	const always = argv.includes("--yes") || argv.includes("-y");
	const [what = "list", target] = argv.filter((a) => a !== "--yes" && a !== "-y");
	const all = installed(root);
	const explain = (e: unknown): number => {
		if (!(e instanceof SkillError)) throw e;
		console.error(e.code === "many" ? t.many(e.choices) : t.problem[e.code](visible(e.message)));
		return 1;
	};
	if (what === "list") {
		if (!all.length) say(t.none);
		for (const s of all) say(`${s.name}\n  ${s.source ? `${s.source.repo}${s.source.path ? `/${s.source.path}` : ""} @ ${s.commit.slice(0, 7)} · ${date(s.at, sv.lang)}${s.edited ? ` · ${t.edited}` : ""}` : t.own}`);
		return 0;
	}
	if (what === "remove" && target) {
		const s = all.find((x) => x.name === target);
		if (!s) return complain(t.unknown(visible(target)));
		// Yang ditulis sendiri oleh pengguna tidak punya salinan di mana pun.
		if (!s.source) return complain(t.notMine(s.dir));
		if (s.edited && !(await yes(t.removeEdited(s.name), always))) return complain(t.needsYes);
		rmSync(s.dir, { recursive: true, force: true });
		say(t.removed(s.name));
		return 0;
	}
	if (what === "add" && target) {
		const source = parseSource(target);
		if (!source) return complain(t.badSource);
		let s: FoundSkill;
		try {
			s = await waiting(TEXT[sv.lang].loading.skill, sv.lang, () => fetchSkill(source));
		} catch (e) {
			return explain(e);
		}
		if (all.some((x) => x.name === s.name)) return complain(t.exists(s.name));
		const runs = s.files.filter((f) => f.run);
		say([
			`${s.name}: ${visible(s.description) || "-"}`,
			`${s.source.repo}${s.source.path ? `/${s.source.path}` : ""} @ ${s.commit}`,
			"",
			...s.files.map((f) => `  ${visible(f.path)}  ${bytes(f.size)}${f.run ? `  ! ${t.canRun}` : ""}`),
			"",
			shown(s.text, 200),
			"",
			t.warning + (runs.length ? ` ${t.scripts(runs.length)}` : ""),
		].join("\n"));
		if (!(await yes(t.ask, always))) return complain(process.stdin.isTTY ? t.cancelled : t.needsYes);
		install(root, s);
		say(t.added(s.name));
		return 0;
	}
	if (what === "update") {
		const mine = all.filter((x) => x.source && (!target || x.name === target));
		if (!mine.length) return complain(target ? t.unknown(visible(target)) : t.none);
		let code = 0;
		for (const old of mine) {
			let s: FoundSkill;
			try {
				s = await waiting(TEXT[sv.lang].loading.skill, sv.lang, () => fetchSkill(old.source!));
			} catch (e) {
				code = explain(e);
				continue;
			}
			if (s.commit === old.commit && !old.edited) {
				say(t.latest(old.name));
				continue;
			}
			const diff = await skillDiff(old.dir, s);
			if (!diff.trim()) {
				install(root, { ...s, name: old.name });
				say(t.latest(old.name));
				continue;
			}
			say([`${old.name}: ${old.commit.slice(0, 7)} → ${s.commit.slice(0, 7)}`, ...(old.edited ? [`! ${t.losesEdits}`] : []), "", shown(diff, 300), ""].join("\n"));
			if (!(await yes(t.askUpdate(old.name), always))) {
				console.error(process.stdin.isTTY ? t.kept(old.name) : t.needsYes);
				if (!process.stdin.isTTY) code = 2;
				continue;
			}
			install(root, { ...s, name: old.name });
			say(t.updated(old.name));
		}
		return code;
	}
	return complain(t.usage);
}
