/** `/diff`, `/commit`, dan `/redo`: meninjau, menyimpan, dan mengembalikan perubahan agent. */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type Change, type CommitResult, commitDiff, findSecrets, isSecretPath, plainText, type RepoState, repoState, type ReviewItem, saveTestApproval, type SecretKind, testApproval } from "@griphub-code/core";
import { homedir } from "node:os";
import { visible } from "../policy-check.ts";
import type { App } from "./app.ts";
import type { Option } from "./card.ts";
import type { Style } from "./style.ts";

const wrap = (text: string, width: number) => text.split("\n").flatMap((l) => wrapTextWithAnsi(l, width));

export const counts = (plus: number, minus: number, s: Style) => `${s.ok(`+${plus}`)} ${s.bad(`${s.sym.minus}${minus}`)}`;

/** Diff dengan nomor baris. Baris panjang dibungkus, bukan dipotong: yang ditinjau harus terlihat semua. */
export function patchLines(patch: string[], width: number, s: Style): string[] {
	const out: string[] = [];
	let [a, b] = [0, 0];
	const digits = Math.max(3, String(Math.max(0, ...patch.flatMap((l) => (l.startsWith("@@") ? [...l.matchAll(/\d+/g)].slice(0, 4).map((m) => Number(m[0])) : [])))).length);
	for (const raw of patch) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
		if (hunk) {
			[a, b] = [Number(hunk[1]), Number(hunk[2])];
			if (out.length) out.push(s.dim(s.sym.more));
			continue;
		}
		if (raw.startsWith("\\")) {
			out.push(s.dim(`${" ".repeat(digits)}   ${raw.slice(2)}`));
			continue;
		}
		const sign = raw[0] ?? " ";
		const n = sign === "-" ? a++ : sign === "+" ? b++ : (a++, b++);
		const paint = sign === "+" ? s.ok : sign === "-" ? s.bad : s.dim;
		const body = visible(plainText(raw.slice(1)).replaceAll("\t", "  "));
		const rows = wrapTextWithAnsi(body, Math.max(8, width - digits - 3));
		for (const [i, row] of (rows.length ? rows : [""]).entries()) out.push(paint(`${(i ? "" : String(n)).padStart(digits)} ${sign === "-" ? s.sym.minus : sign} ${row}`));
	}
	return out;
}

export async function diff(app: App): Promise<void> {
	const t = app.t.diff;
	let at = 0;
	for (;;) {
		const items = await app.during(app.t.loading.changes, () => app.engine.review());
		if (!items.length) return app.say(t.none, 6_000);
		const done = app.engine.reviewed();
		const total = items.reduce((n, i) => ({ plus: n.plus + i.plus, minus: n.minus + i.minus }), { plus: 0, minus: 0 });
		const left = items.filter((i) => !done.has(i.id)).length;
		const pick = await app.card<number>({
			title: t.title(items.length),
			search: true,
			start: Math.min(at, items.length - 1),
			hint: t.hint,
			body: (_w, s) => [`${counts(total.plus, total.minus, s)}  ${s.dim(left ? t.left(left) : t.allReviewed)}`],
			options: items.map((i, n) => ({ label: visible(i.path), detail: `${i.binary ? t.binary : `+${i.plus} ${app.style.sym.minus}${i.minus}`}${i.action === "changed" ? "" : ` · ${t.action[i.action]}`}${i.touchedSince ? ` · ${t.touched}` : ""}`, value: n, current: done.has(i.id) })),
		});
		if (pick === null) return;
		at = pick;
		// Setelah satu berkas ditandai, yang berikutnya langsung dibuka.
		for (let n: number | null = pick; n !== null; ) {
			const item: ReviewItem = items[n]!;
			const go = await view(app, item, `${n + 1}/${items.length}`);
			if (go === "mark") app.engine.markReviewed([item.id], true);
			at = n;
			n = go === "back" ? null : n + 1 < items.length ? n + 1 : null;
		}
	}
}

async function view(app: App, item: ReviewItem, place: string): Promise<"mark" | "next" | "back"> {
	const t = app.t.diff;
	const patch = item.binary ? [] : await app.during(app.t.loading.changes, () => app.engine.patch(item));
	const a = await app.card<"mark" | "next" | "back">({
		title: `${visible(item.path)} · ${place}`,
		body: (width, s) => (item.binary ? [s.dim(t.binaryNote)] : patch.length ? patchLines(patch, width, s) : [s.dim(t.modeOnly)]),
		options: [
			{ label: t.mark, value: "mark" },
			{ label: t.next, value: "next" },
			{ label: t.back, value: "back" },
		],
	});
	return a ?? "back";
}

// --- redo ------------------------------------------------------------------------------------------------------------

export async function redo(app: App): Promise<void> {
	const t = app.t.redo;
	const last = app.engine.lastUndo();
	if (!last) return app.say(t.nothing, 6_000);
	const plan = await app.during(app.t.loading.plan, () => app.engine.redoPlan(last));
	const yes = await app.card<boolean>({
		title: t.title(last.label),
		careful: true,
		body: (width, s) => [
			...wrap(t.what[last.what], width),
			...(plan?.items ?? []).flatMap((i) => wrap(`${visible(i.path)}  ${s.dim(t.action[i.action])}${i.touchedSince ? s.warn(` ! ${app.t.undo.touched}`) : ""}`, width)),
			...(plan?.items.some((i) => i.touchedSince) ? wrap(s.warn(`! ${t.touchedNote}`), width) : []),
		],
		options: [
			{ label: t.yes, value: true },
			{ label: t.no, value: false },
		],
	});
	if (!yes) return;
	await app.during(app.t.loading.restoring, () => app.engine.redo(last, plan));
	app.note(plan?.items.length ? t.done(plan.items.length) : t.doneChat, "ok");
}

// --- commit ----------------------------------------------------------------------------------------------------------

export async function commit(app: App): Promise<void> {
	const t = app.t.commit;
	const repo = await app.during(app.t.loading.changes, () => repoState(app.project));
	if (!repo) return app.note(t.noRepo, "warn");
	if (repo.busy) return app.note(t.busy(repo.busy), "warn");
	if (repo.changes.some((c) => c.kind === "conflict")) return app.note(t.conflict, "warn");
	if (!repo.changes.length) return app.say(t.none, 6_000);
	const paths = await chooseFiles(app, repo);
	if (!paths) return;
	const risky = await app.during(app.t.loading.secrets, () => secretsIn(repo, paths));
	let message: string | null = null;
	let problem = "";
	for (;;) {
		if (message === null) {
			message = "";
			try {
				message = await app.task(t.writing, (signal) => app.engine.commitMessage(repo, paths, signal));
				problem = "";
			} catch (e) {
				if (app.taskStopped) return app.say(t.cancelled);
				problem = t.failedMessage(plainText((e as Error).message));
			}
		}
		const now: string = message;
		const pick = await app.card<"commit" | "edit" | "editor" | "again" | "cancel">({
			title: t.title(paths.length, repo.branch ?? t.detached),
			careful: true,
			armMs: 300,
			tone: risky.length ? "warn" : "accent",
			body: (width, s) => [
				...(now ? wrap(now, width).map((l, i) => (i ? l : s.bold(l))) : [s.dim(t.empty)]),
				...(problem ? ["", ...wrap(s.warn(`! ${problem}`), width)] : []),
				...(risky.length ? ["", ...wrap(s.warn(`! ${t.secrets(risky.map((r) => `${visible(r.path)} (${r.kinds.map((k) => app.t.secret[k]).join(", ")})`).join(", "))}`), width)] : []),
			],
			options: [
				...(now ? [{ label: t.commit, value: "commit" as const }] : []),
				{ label: now ? t.edit : t.write, value: "edit" },
				{ label: t.editor, value: "editor" },
				{ label: t.again, value: "again" },
				{ label: t.cancel, value: "cancel" },
			],
		});
		if (pick === null || pick === "cancel") return app.say(t.cancelled);
		if (pick === "again") message = null;
		else if (pick === "edit") {
			const [subject = "", ...rest] = now.split("\n");
			const v = await app.ask({ title: t.subject, initial: subject, check: (x) => (x ? null : t.needsSubject) });
			if (v) message = [v, ...rest].join("\n").trim();
		} else if (pick === "editor") message = app.editText(now) ?? now;
		else {
			// Isi kerja bisa berubah saat kartu terbuka; yang di-commit harus daftar yang sama.
			const fresh = await repoState(app.project);
			if (!fresh || paths.some((p) => !fresh.changes.some((c) => c.path === p))) return app.note(t.moved, "warn");
			let r: CommitResult;
			try {
				r = await app.task(t.committing, (signal) => app.engine.commit(fresh, paths, now, signal));
			} catch (e) {
				r = { ok: false, output: (e as Error).message };
			}
			if (r.ok) return app.note(t.done(r.id ?? "", now.split("\n")[0]!), "ok");
			if (r.ended === "aborted") return app.say(t.cancelled);
			problem = r.ended === "timeout" ? t.timeout : /user\.email|tell me who you are/i.test(r.output) ? t.identity : t.failed(plainText(r.output).slice(-1_200) || "?");
		}
	}
}

/** Pilihan awal: yang di-stage pengguna, atau yang diubah agent di chat ini, atau semuanya. Berkas rahasia tidak pernah. */
async function chooseFiles(app: App, repo: RepoState): Promise<string[] | null> {
	const t = app.t.commit;
	const secret = (c: Change) => isSecretPath(join(repo.root, c.path), { project: app.project, home: homedir(), dataDir: app.s.paths.dir });
	const usual = repo.changes.filter((c) => !secret(c));
	const mine = new Set((await app.during(app.t.loading.changes, () => app.engine.review()).catch(() => [])).map((i) => repo.prefix + i.path));
	const staged = usual.filter((c) => c.staged);
	const byAgent = usual.filter((c) => mine.has(c.path));
	const chosen = new Set((staged.length ? staged : byAgent.length ? byAgent : usual).map((c) => c.path));
	let at = 0;
	for (;;) {
		const label = (c: Change) => visible(repo.prefix && c.path.startsWith(repo.prefix) ? c.path.slice(repo.prefix.length) : c.path);
		const options: Option<string>[] = [
			{ label: chosen.size ? t.go(chosen.size) : t.goNone, value: "go:" },
			{ label: chosen.size === repo.changes.length ? t.noneOf : t.all, value: "all:" },
			...repo.changes.map((c) => ({ label: label(c), detail: [t.kind[c.kind], c.partial && t.partial, secret(c) && `! ${t.secretFile}`].filter(Boolean).join(" · "), value: `f:${c.path}`, current: chosen.has(c.path) })),
		];
		const pick = await app.card<string>({ title: t.choose(chosen.size, repo.changes.length), search: true, start: at, hint: t.chooseHint, options });
		if (pick === null) return null;
		at = options.findIndex((o) => o.value === pick);
		if (pick === "go:") {
			if (chosen.size) return repo.changes.filter((c) => chosen.has(c.path)).map((c) => c.path);
			app.say(t.goNone);
		} else if (pick === "all:") {
			if (chosen.size === repo.changes.length) chosen.clear();
			else for (const c of repo.changes) if (!secret(c)) chosen.add(c.path);
		} else {
			const path = pick.slice(2);
			if (!chosen.delete(path)) chosen.add(path);
		}
	}
}

async function secretsIn(repo: RepoState, paths: string[]): Promise<{ path: string; kinds: SecretKind[] }[]> {
	const out: { path: string; kinds: SecretKind[] }[] = [];
	for (const path of paths.slice(0, 200)) {
		const added = (await commitDiff(repo, [path], 400_000).catch(() => "")).split("\n").filter((l) => l.startsWith("+")).join("\n");
		const kinds = [...new Set(findSecrets(added).map((h) => h.kind))];
		if (kinds.length) out.push({ path, kinds });
	}
	return out;
}

// --- tes -------------------------------------------------------------------------------------------------------------

/** `/test` menjalankan tes sekarang; `/test <berkas>` meminta agent menulisnya. */
export async function test(app: App, args: string): Promise<void> {
	const t = app.t.tests;
	if (args) {
		const file = args.replace(/^@/, "");
		if (!existsSync(join(app.project, file))) return app.say(t.noFile(visible(file)), 6_000);
		return app.submit(t.writePrompt(file), "steer");
	}
	const cmd = await app.during(app.t.loading.tests, () => app.engine.verifier.detect());
	if (!cmd) return app.note(t.none, "info");
	const store = app.engine.testStore;
	if (testApproval(store, app.project, cmd) === "refused") {
		const yes = await app.card<boolean>({ title: t.off, options: [{ label: t.offYes, value: true }, { label: t.offNo, value: false }] });
		if (!yes) return;
		await saveTestApproval(store, app.project, cmd, true);
	}
	const o = await app.task(t.running, (signal) => app.engine.test(signal));
	if (o.status !== "failed") return;
	const fix = await app.card<boolean>({ title: t.fixTitle, options: [{ label: t.fix, value: true }, { label: t.close, value: false }] });
	if (fix) await app.submit(t.fixPrompt, "steer");
}
