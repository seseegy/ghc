/** Isi saldo, biaya, model, pemeriksaan, dan laporan. Dipakai perintah terminal dan kartu di chat. */

import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync, statfsSync } from "node:fs";
import { release } from "node:os";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type AccountCache, balanceLevel, bandOf, needsProof, priceBands, type CatalogEntry, catalog, redactKeys, type RequestRow, ROUTER_ORIGIN, probeSandbox, RouterFailure, thinkingLevels, wibDay, wibDayStart } from "@griphub-code/core";
import { ago, bytes, credits, date, plain, rupiah, seconds, tokens } from "./format.ts";
import { errorText } from "./messages.ts";
import type { Services } from "./services.ts";
import { type Lang, TEXT } from "./text.ts";
import { colorDepth, type Style, unicodeTerminal } from "./ui/style.ts";

export const TOPUP_URL = ROUTER_ORIGIN;
export const REPO_URL = "https://github.com/seseegy/ghc";

const padEnd = (s: string, n: number) => s + " ".repeat(Math.max(0, n - visibleWidth(s)));
const padStart = (s: string, n: number) => " ".repeat(Math.max(0, n - visibleWidth(s))) + s;

/** Tabel bila muat, daftar bila tidak. Kolom pertama rata kiri, sisanya rata kanan. */
export function table(rows: string[][], width: number, s: Style): string[] {
	const [head, ...body] = rows as [string[], ...string[][]];
	const sizes = head.map((_, i) => Math.max(...rows.map((r) => visibleWidth(r[i] ?? ""))));
	if (sizes.reduce((a, b) => a + b, 0) + 2 * (sizes.length - 1) <= width) {
		const line = (r: string[]) => r.map((c, i) => (i ? padStart(c, sizes[i]!) : padEnd(c, sizes[i]!))).join("  ").trimEnd();
		return [s.dim(line(head)), ...body.map(line)];
	}
	return body.flatMap((r) => [truncateToWidth(r[0]!, width, s.sym.more), ...r.slice(1).map((c, i) => (c ? truncateToWidth(`  ${s.dim(`${head[i + 1]!}:`)} ${c}`, width, s.sym.more) : "")).filter(Boolean)]);
}

export function balanceLines(c: AccountCache, s: Style, lang: Lang, now = Date.now()): string[] {
	const t = TEXT[lang].balance;
	const a = c.account;
	if (!a) return [s.dim(t.unknown)];
	const n = (v: number) => credits(v, lang);
	const { level, why, days, expiring } = balanceLevel(a, c.daily, wibDay(now), now);
	const paint = level === "empty" ? s.bad : level === "low" ? s.warn : (x: string) => x;
	const out = [`${s.dim(t.left)} ${paint(s.bold(t.credits(n(a.balance))))} ${s.dim(`(${rupiah(a.balance)})`)}`];
	if (a.granted > 0) out.push(`${s.dim(t.used)} ${t.of(n(a.used), n(a.granted))}`);
	const today = c.today?.day === wibDay(now) ? c.today : null;
	if (today) out.push(`${s.dim(t.today)} ${t.todayUse(n(today.credits), today.requests)}`);
	if (a.tier) out.push(`${s.dim(t.tier)} ${a.tier}${a.discount ? ` · ${t.discount(plain(a.discount * 100, lang))}` : ""}`);
	for (const b of a.batches.filter((x) => x.remaining > 0 && x.expiresAt).slice(0, 5)) {
		const soon = Date.parse(b.expiresAt!) - now < 7 * 86_400_000;
		out.push((soon ? s.warn : s.dim)(`${soon ? "! " : ""}${t.expires(n(b.remaining), date(b.expiresAt!, lang))}`));
	}
	if (why === "suspended") out.push(s.bad(`${s.sym.fail} ${t.suspended}`));
	else if (level === "empty") out.push(s.bad(`${s.sym.fail} ${t.empty}`));
	else if (why === "pace") out.push(s.warn(`! ${t.pace(plain(Math.max(0.1, days!), lang))}`));
	else if (why === "share") out.push(s.warn(`! ${t.low}`));
	else if (why === "expiring" && expiring) out.push(s.warn(`! ${t.expiring}`));
	if (now - a.fetchedAt > 5 * 60_000) out.push(s.dim(t.stale(ago(a.fetchedAt, lang, now))));
	return out;
}

interface Row {
	model: string;
	requests: number;
	floored: number;
	tokens: number;
	credits: number;
}

function sum(rows: { model: string; tokens: number; credits: number; floored: boolean }[]): Row[] {
	const by = new Map<string, Row>();
	for (const r of rows) {
		const x = by.get(r.model) ?? { model: r.model, requests: 0, floored: 0, tokens: 0, credits: 0 };
		by.set(r.model, { model: r.model, requests: x.requests + 1, floored: x.floored + Number(r.floored), tokens: x.tokens + r.tokens, credits: x.credits + r.credits });
	}
	return [...by.values()].sort((a, b) => b.credits - a.credits);
}

/** Permintaan chat ini dari riwayatnya: angka log bila sudah ada, selain itu perkiraan. */
export function sessionRows(branch: any[], floorOf: (model: string) => number | undefined, keep: number) {
	const real = new Map<number, any>();
	const loose: any[] = [];
	const refs = new Map<string, any>();
	for (const e of branch) {
		if (e.type !== "custom" || e.customType !== "griphub.cost") continue;
		if (e.data.message !== undefined) real.set(e.data.message, e.data);
		else if (e.data.ref) refs.set(e.data.ref, { ...refs.get(e.data.ref), ...e.data });
		else loose.push(e.data);
	}
	loose.push(...refs.values());
	let estimated = [...refs.values()].some((d) => d.request === null);
	const rows = branch.flatMap((e) => {
		const m = e.message;
		if (e.type !== "message" || m.role !== "assistant" || !m.usage || m.usage.totalTokens === 0) return [];
		const r = real.get(m.timestamp);
		if (!r) estimated = true;
		const c = r?.credits ?? m.usage.cost?.total ?? 0;
		const floor = floorOf(m.model);
		return [{ model: m.model, tokens: m.usage.input + m.usage.output + m.usage.cacheRead + m.usage.cacheWrite, credits: c, floored: floor !== undefined && Math.abs(c - floor * keep) < 1e-6 }];
	});
	rows.push(...loose.map((d) => ({ model: d.model, tokens: d.tokens ?? 0, credits: d.credits, floored: false })));
	const purposes = new Map<string, number>();
	for (const d of loose) if (d.purpose) purposes.set(d.purpose, (purposes.get(d.purpose) ?? 0) + d.credits);
	return { rows: sum(rows), estimated, purposes };
}

/** `/cost` di endpoint khusus: hanya yang benar-benar diketahui, yaitu permintaan dan token chat ini. */
export function tokenLines(session: ReturnType<typeof sessionRows>, width: number, s: Style, lang: Lang): string[] {
	const t = TEXT[lang].costs;
	const rows = session.rows.map((r) => [r.model, String(r.requests), r.tokens ? tokens(r.tokens, lang) : ""]);
	return [s.bold(t.session), ...(rows.length ? table([[t.model, t.requests, t.tokens], ...rows], width, s) : [s.dim(t.none)]), "", ...wrapTextWithAnsi(s.dim(t.noPrice), width)];
}

export function costLines(o: { session: ReturnType<typeof sessionRows>; cache: AccountCache; width: number; s: Style; lang: Lang; now?: number }): string[] {
	const { s, lang, cache, width } = o;
	const now = o.now ?? Date.now();
	const t = TEXT[lang].costs;
	const n = (v: number) => credits(v, lang);
	const list = (rows: Row[]) => table([[t.model, t.requests, t.floored, t.tokens, t.credits], ...rows.map((r) => [r.model, String(r.requests), r.floored ? String(r.floored) : "", r.tokens ? tokens(r.tokens, lang) : "", n(r.credits)])], width, s);
	const total = (rows: Row[]) => rows.reduce((a, r) => a + r.credits, 0);
	const out: string[] = [];
	const mine = o.session.rows;
	out.push(`${s.bold(t.session)} ${s.dim(s.sym.dot)} ${o.session.estimated ? "~" : ""}${t.sum(n(total(mine)), rupiah(total(mine)))}`);
	out.push(...(mine.length ? list(mine) : [s.dim(t.none)]));
	const aside = [...o.session.purposes].filter(([, c]) => c > 0).map(([p, c]) => `${t.purpose[p as keyof typeof t.purpose] ?? p} ${n(c)}`);
	if (aside.length) out.push(...wrapTextWithAnsi(s.dim(`${t.included} ${aside.join(` ${s.sym.dot} `)}`), width));
	out.push("");
	const start = Date.parse(wibDayStart(now));
	const today = sum(cache.requests.filter((r: RequestRow) => r.at >= start && r.ok && r.credits !== null).map((r) => ({ model: r.model, tokens: r.inputTokens + r.outputTokens, credits: r.credits!, floored: r.floor !== null })));
	const known = cache.today?.day === wibDay(now) ? cache.today : null;
	out.push(`${s.bold(t.today)} ${s.dim(s.sym.dot)} ${known ? `${t.sum(n(known.credits), rupiah(known.credits))} ${s.dim(s.sym.dot)} ${t.count(known.requests)}` : t.sum(n(total(today)), rupiah(total(today)))}`);
	if (today.length) out.push(...list(today));
	// Log hanya dibaca 200 baris terakhir, jadi rinciannya bisa lebih sedikit daripada totalnya.
	if (known && known.requests > today.reduce((a, r) => a + r.requests, 0)) out.push(s.dim(t.partial));
	return out;
}

export function allModels(sv: Services): CatalogEntry[] {
	const { models, health } = sv.models.snapshot();
	const a = sv.account.snapshot();
	return catalog(models, a.book, a.modelUp, health).filter((m) => m.endpoint !== "images");
}

export function healthWord(m: CatalogEntry, lang: Lang): string {
	const t = TEXT[lang].health;
	return m.down ? t.down : t[m.health.state];
}

/** Kemampuan model dalam kata-kata. Yang tidak disebut router ditulis apa adanya: belum diketahui. */
export function modelFacts(m: CatalogEntry, lang: Lang) {
	const t = TEXT[lang].models.fact;
	const can = (v: boolean | undefined) => (v === undefined ? t.unknown : v ? t.yes : t.no);
	const levels = thinkingLevels(m).filter((l) => l !== "off");
	const names = TEXT[lang].thinking.level;
	const n = (v: number | undefined) => (v === undefined ? t.unknown : tokens(v, lang));
	return {
		vision: can(m.vision),
		thinking: m.reasoningUnknown ? t.unknown : !m.reasoning ? t.no : `${t.levels(names[levels[0]!], names[levels.at(-1)!])}${m.canDisableThinking === false ? `, ${t.always}` : ""}`,
		tools: can(m.tools),
		pdf: can(m.pdf),
		search: can(m.search),
		context: n(m.contextWindow),
		output: n(m.maxOutput),
		/** Hanya yang benar-benar diukur router. */
		measured: [
			m.health.successRate !== undefined && t.success(plain(Math.round(m.health.successRate * 10) / 10, lang)),
			m.health.ttftMs !== undefined && t.first(seconds(m.health.ttftMs, lang)),
			m.health.tokensPerSecond !== undefined && t.speed(plain(Math.round(m.health.tokensPerSecond), lang)),
		].filter((x): x is string => typeof x === "string"),
	};
}

export const price = (m: CatalogEntry, lang: Lang): string => (m.credits === undefined ? TEXT[lang].models.noPrice : TEXT[lang].models.price(plain(m.credits, lang), m.floor === undefined ? "?" : plain(m.floor, lang)));

/** Menunggu ditambah menulis 500 token, dalam milidetik. Tanpa pengukuran: tak hingga. */
export const waitOf = (m: CatalogEntry): number => (m.health.ttftMs === undefined || !m.health.tokensPerSecond ? Number.POSITIVE_INFINITY : m.health.ttftMs + 500_000 / m.health.tokensPerSecond);

export type SortBy = "recommended" | "cheapest" | "fastest" | "popular";

/**
 * Urutan di pemilih model. Yang mati selalu di bawah.
 * - `recommended`: sekelas yang dipakai Router Pintar untuk coding, diurutkan menurut biaya per giliran dibagi keberhasilan tesnya.
 * - `fastest`: waktu menunggu ditambah waktu menulis 500 token, dari pengukuran router.
 */
export function sortModels(all: CatalogEntry[], by: SortBy, o: { perTurn: (m: string) => number | null; success: (m: string) => number; known: (m: string) => boolean; rank: Record<string, number> }): CatalogEntry[] {
	const bands = priceBands(all);
	const cost = (m: CatalogEntry) => o.perTurn(m.id) ?? (m.credits === undefined ? Number.POSITIVE_INFINITY : Math.max(m.floor ?? 0, m.credits * 0.02));
	const place = (m: CatalogEntry) => (m.tools === false ? 4 : m.health.state === "degraded" || (needsProof(m) && !o.known(m.id)) ? 3 : [2, 0, 1][bandOf(m, bands)]!);
	const less = (a: number, b: number) => (a === b ? 0 : a - b);
	const order: Record<SortBy, (a: CatalogEntry, b: CatalogEntry) => number> = {
		recommended: (a, b) => less(place(a), place(b)) || less(cost(a) / o.success(a.id), cost(b) / o.success(b.id)),
		cheapest: (a, b) => less(cost(a), cost(b)),
		fastest: (a, b) => less(waitOf(a), waitOf(b)),
		popular: (a, b) => less(o.rank[b.id] ?? 0, o.rank[a.id] ?? 0),
	};
	return [...all].sort((a, b) => Number(a.down) - Number(b.down) || order[by](a, b) || less(a.credits ?? 1e9, b.credits ?? 1e9) || a.id.localeCompare(b.id));
}

/** Hidup lebih dulu, lalu termurah; yang mati di bawah. */
export const orderModels = (list: CatalogEntry[]): CatalogEntry[] =>
	[...list].sort((a, b) => Number(a.down) - Number(b.down) || (a.credits ?? 1e9) - (b.credits ?? 1e9) || (a.floor ?? 1e9) - (b.floor ?? 1e9) || a.id.localeCompare(b.id));

// --- pemeriksaan -----------------------------------------------------------------------------------------------------

export interface Check {
	/** `off`: tidak ada, dan tidak perlu diperbaiki. */
	state: "ok" | "warn" | "bad" | "off";
	name: string;
	text: string;
}

const has = (cmd: string, args: string[] = ["--version"]): string | null => {
	const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });
	return r.error || r.status !== 0 ? null : (r.stdout.split("\n")[0] ?? "").trim();
};

export async function doctor(sv: Services, version: string): Promise<Check[]> {
	const t = TEXT[sv.lang].doctor;
	const out: Check[] = [];
	const add = (state: Check["state"], name: string, text: string) => void out.push({ state, name, text });
	const [major, minor] = process.versions.node.split(".").map(Number) as [number, number];
	add(major > 22 || (major === 22 && minor >= 19) ? "ok" : "bad", "Node", process.versions.node);
	add("ok", "griphub", `${version} · ${process.platform} ${process.arch} · ${release()}`);
	const k = sv.keyInfo();
	if (!k) add("bad", t.key, t.noKey);
	else if (k === "locked") add("bad", t.key, t.locked);
	else add(k.source === "env" ? "warn" : "ok", t.key, t.keyFrom[k.source]);
	if (sv.baseError) add("bad", t.endpoint, TEXT[sv.lang].badEndpoint(sv.baseError.fromEnv ? "GRIPHUB_BASE_URL" : sv.paths.settings, TEXT[sv.lang].settings.baseUrlBad[sv.baseError.problem]));
	const started = Date.now();
	if (sv.baseError) {
		// Tidak ada alamat untuk dihubungi.
	} else if (sv.isCustom()) {
		add("ok", t.endpoint, sv.baseUrl()!);
		try {
			const models = await sv.models.refresh(0);
			add("ok", t.server, t.reached(Date.now() - started));
			add(models.length ? "ok" : "warn", t.models, t.modelsOk(models.length));
		} catch (e) {
			const info = e instanceof RouterFailure ? e.info : null;
			add(k ? "bad" : "warn", t.server, info?.kind === "invalid_key" ? TEXT[sv.lang].login.customRejected(sv.baseUrl()!) : info ? errorText(info, "", sv.lang) : redactKeys(String((e as Error).message)));
		}
	} else {
		try {
			const a = await sv.account.refresh(0);
			add("ok", t.network, t.reached(Date.now() - started));
			add(a.balance > 0 && !a.suspended ? "ok" : "bad", t.balance, TEXT[sv.lang].balance.credits(credits(a.balance, sv.lang)));
		} catch (e) {
			const info = e instanceof RouterFailure ? e.info : null;
			if (info?.kind === "invalid_key") add(k ? "bad" : "warn", t.network, k ? errorText(info, "", sv.lang) : t.noKey);
			else add("bad", t.network, info ? errorText(info, "", sv.lang) : redactKeys(String((e as Error).message)));
		}
	}
	const git = has("git");
	add(git ? "ok" : "warn", "git", git ? git.replace(/^git version /, "") : t.noGit);
	const box = await probeSandbox();
	if (!sv.settings.sandbox) add("warn", TEXT[sv.lang].sandbox.name, TEXT[sv.lang].sandbox.off.setting);
	else add(box.kind ? "ok" : "warn", TEXT[sv.lang].sandbox.name, box.kind ? TEXT[sv.lang].sandbox.on[box.kind] : TEXT[sv.lang].sandbox.off[box.why ?? "platform"]);
	const depth = colorDepth();
	add("ok", t.color, `${t.depth[depth]} · TERM=${process.env.TERM ?? ""}${process.stdout.isTTY ? ` · ${process.stdout.columns}×${process.stdout.rows}` : ""}`);
	add("ok", t.symbols, unicodeTerminal() ? "Unicode" : "ASCII");
	if (process.env.TMUX) {
		const v = has("tmux", ["-V"]);
		add("ok", "tmux", `${v ?? ""} · ${t.tmux}`);
	}
	const clip = process.platform === "darwin" || has("wl-copy") || has("xclip", ["-version"]) || has("xsel");
	if (process.env.SSH_CONNECTION) add("off", t.clipboard, t.clipSsh);
	else add(clip ? "ok" : "off", t.clipboard, clip ? t.clipOk : t.clipNone);
	try {
		const f = statfsSync(existsSync(sv.paths.dir) ? sv.paths.dir : process.cwd());
		const free = f.bavail * f.bsize;
		add(free > 500 * 1024 * 1024 ? "ok" : "warn", t.disk, t.free(bytes(free)));
	} catch {}
	try {
		if (existsSync(sv.paths.dir)) accessSync(sv.paths.dir, constants.W_OK);
		add("ok", t.data, sv.paths.dir);
	} catch {
		add("bad", t.data, t.readOnly(sv.paths.dir));
	}
	for (const p of sv.problems) add("warn", t.file, t.problem[p.kind](p.file));
	const m = sv.models.snapshot();
	add(m.models.length ? "ok" : "warn", t.models, m.fetchedAt ? t.modelCount(m.models.length, ago(m.fetchedAt, sv.lang)) : t.noModels);
	return out;
}

export function doctorLines(checks: Check[], width: number, s: Style): string[] {
	const names = Math.min(16, Math.max(...checks.map((c) => visibleWidth(c.name))));
	return checks.flatMap((c) => {
		const lead = `${c.state === "ok" ? s.ok(s.sym.ok) : c.state === "off" ? s.dim(s.sym.wait) : c.state === "warn" ? s.warn("!") : s.bad(s.sym.fail)} ${padEnd(c.name, names)}  `;
		const indent = visibleWidth(lead);
		// Yang bermasalah dibaca utuh; yang baik-baik saja cukup satu baris.
		if (c.state === "ok" || c.state === "off") return [truncateToWidth(lead + s.dim(c.text), width, s.sym.more)];
		return wrapTextWithAnsi(c.text, Math.max(10, width - indent)).map((l, i) => (i ? " ".repeat(indent) : lead) + l);
	});
}

/** Laporan masalah: keadaan perangkat dan galat terakhir, tanpa isi chat, path home, atau kunci. */
export async function report(sv: Services, version: string, extra: string[] = []): Promise<string> {
	const checks = await doctor(sv, version);
	let log = "";
	try {
		log = readFileSync(sv.paths.log, "utf8").trim().split("\n").slice(-40).join("\n");
	} catch {}
	const key = sv.key();
	const clean = (x: string) => {
		let y = redactKeys(key ? x.replaceAll(key, "***") : x);
		const home = process.env.HOME;
		if (home) y = y.replaceAll(home, "~");
		return y.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "***@***");
	};
	// Saldo bukan urusan pembaca laporan.
	const lines = checks.filter((c) => c.name !== TEXT[sv.lang].doctor.balance).map((c) => `- ${c.state === "ok" ? "[ok]" : c.state === "off" ? "[-]" : c.state === "warn" ? "[!]" : "[x]"} ${c.name}: ${c.text}`);
	return clean(["# GripHub Code", "", ...lines, ...(extra.length ? ["", ...extra] : []), "", "## Log", "", "```", log || "-", "```", ""].join("\n"));
}

// --- membuka alamat --------------------------------------------------------------------------------------------------

/** Lewat SSH atau tanpa layar, browser terbuka di komputer yang salah atau tidak sama sekali. */
export function canOpenBrowser(env: NodeJS.ProcessEnv = process.env): boolean {
	if (env.SSH_CONNECTION || env.SSH_TTY) return false;
	return process.platform === "darwin" || process.platform === "win32" || !!(env.DISPLAY || env.WAYLAND_DISPLAY || env.TERMUX_VERSION);
}

export function openBrowser(url: string): boolean {
	const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : process.env.TERMUX_VERSION ? "termux-open-url" : "xdg-open";
	const r = spawnSync(cmd, [url], { stdio: "ignore", timeout: 5_000 });
	return !r.error && r.status === 0;
}
