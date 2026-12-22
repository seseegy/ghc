/** Perintah terminal di luar chat: login, logout, balance, models, doctor, update. */

import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { AccountService, atomicWrite, forgetKey, type Key, Ledger, newKeyIn, ROUTER_ORIGIN, RouterFailure, storeKey } from "@griphub-code/core";
import { credits, tokens } from "./format.ts";
import { allModels, balanceLines, doctor, doctorLines, healthWord, orderModels, price, table } from "./info.ts";
import { errorText } from "./messages.ts";
import type { Services } from "./services.ts";
import { TEXT } from "./text.ts";
import { appearanceFromEnv, colorDepth, makeStyle, type Style, unicodeTerminal } from "./ui/style.ts";

const screen = (): { s: Style; width: number } => ({
	s: makeStyle({ depth: process.stdout.isTTY ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: false, bare: !process.stdout.isTTY }),
	width: process.stdout.columns || 100,
});
const print = (lines: string[]) => console.log(lines.join("\n"));
const NO_KEY = 4;

/** Teks galat dan kode keluar yang sama dengan mode skrip. */
function failed(sv: Services, e: unknown): number {
	const info = e instanceof RouterFailure ? e.info : null;
	sv.log("command", e);
	console.error(info ? errorText(info, "", sv.lang) : TEXT[sv.lang].error.network);
	return info?.kind === "invalid_key" ? NO_KEY : 1;
}

function needKey(sv: Services): boolean {
	const k = sv.keyInfo();
	if (k && k !== "locked") return true;
	console.error(k === "locked" ? TEXT[sv.lang].keyLocked : TEXT[sv.lang].noKey);
	return false;
}

/** Membaca satu baris tanpa menampilkannya. Tanpa terminal, dibaca dari masukan. null bila dibatalkan. */
export function readSecret(prompt: string): Promise<string | null> {
	const input = process.stdin;
	return new Promise((done) => {
		let text = "";
		if (!input.isTTY) {
			input.setEncoding("utf8").on("data", (d) => (text += d)).on("end", () => done(text.trim())).on("error", () => done(null));
			return;
		}
		process.stderr.write(prompt);
		input.setRawMode(true);
		input.resume();
		input.setEncoding("utf8");
		const end = (v: string | null) => {
			input.setRawMode(false);
			input.pause();
			input.off("data", onData);
			process.stderr.write("\n");
			done(v);
		};
		const onData = (d: string) => {
			for (const c of d.replace(/\x1b\[20[01]~/g, "")) {
				if (c === "\r" || c === "\n") {
					// Baris kosong di awal tempelan tidak dianggap Enter.
					if (text.trim()) return end(text.trim());
				} else if (c === "\x03" || c === "\x04") return end(null);
				else if (c === "\x7f" || c === "\b") text = text.slice(0, -1);
				else if (c === "\x15") text = "";
				else if (c >= " ") text += c;
			}
		};
		input.on("data", onData);
	});
}

export async function loginCommand(sv: Services): Promise<number> {
	const t = TEXT[sv.lang].login;
	const { tryKey } = await import("./ui/onboarding.ts");
	for (let left = 3; left > 0; left--) {
		const raw = await readSecret(t.prompt);
		if (raw === null) return 130;
		const problem = await tryKey(sv, raw, sv.lang);
		if (problem === null) break;
		console.error(problem);
		// Kode 4 hanya untuk kunci yang memang ditolak; router yang tidak terjangkau bukan salah kuncinya.
		if (left === 1 || !process.stdin.isTTY) return problem === t.rejected || problem === t.notAKey ? NO_KEY : 1;
	}
	const a = await sv.account.refresh(0).catch(() => null);
	console.log(a ? t.welcome(credits(a.balance, sv.lang)) : t.stored);
	const k = sv.keyInfo();
	if (k && k !== "locked") console.log(k.source === "keychain" ? t.inKeychain : t.inFile);
	return 0;
}

export function logoutCommand(sv: Services): number {
	const t = TEXT[sv.lang];
	const had = forgetKey(sv.paths.credentials);
	const k = sv.keyInfo();
	if (had) console.log(t.loggedOut);
	if (k && k !== "locked" && k.source === "env") console.log(t.logoutEnv);
	else if (!had) console.log(t.wasLoggedOut);
	return 0;
}

export async function balanceCommand(sv: Services, json: boolean): Promise<number> {
	if (!needKey(sv)) return NO_KEY;
	const account: AccountService = sv.account;
	try {
		await account.refresh(0);
	} catch (e) {
		return failed(sv, e);
	}
	const today = await account.refreshToday(0).catch(() => null);
	const c = account.snapshot();
	const a = c.account!;
	if (json) {
		console.log(JSON.stringify({ v: 1, balance: a.balance, granted: a.granted, used: a.used, suspended: a.suspended, tier: a.tier, discount: a.discount, batches: a.batches.filter((b) => b.remaining > 0).map((b) => ({ remaining: b.remaining, expires_at: b.expiresAt })), today: today && { credits: today.credits, requests: today.requests } }));
		return 0;
	}
	const { s } = screen();
	print(balanceLines(c, s, sv.lang));
	return 0;
}

export async function modelsCommand(sv: Services, json: boolean): Promise<number> {
	if (!needKey(sv)) return NO_KEY;
	try {
		await sv.models.refresh();
		await Promise.allSettled([sv.account.refresh(5 * 60_000), sv.models.refreshHealth()]);
	} catch (e) {
		if (!sv.models.snapshot().models.length) return failed(sv, e);
	}
	const list = orderModels(allModels(sv));
	const ledger = new Ledger(sv.paths.usage);
	const { book } = sv.account.snapshot();
	if (json) {
		console.log(JSON.stringify({ v: 1, models: list.map((m) => ({ id: m.id, credits_per_million: m.credits ?? null, minimum: m.floor ?? null, context: m.contextWindow ?? null, vision: m.vision, reasoning: m.reasoning, turn_credits: ledger.perTurn(book, m.id), health: m.down ? "down" : m.health.state })) }));
		return 0;
	}
	const { s, width } = screen();
	const h = TEXT[sv.lang].models.header;
	print(table([[h.model, h.price, h.context, h.health], ...list.map((m) => [m.id, price(m, sv.lang).replace(/\/1(?:jt|M)/, ""), m.contextWindow ? tokens(m.contextWindow, sv.lang) : "?", healthWord(m, sv.lang)])], width, s));
	return 0;
}

/** Mengganti kunci akun. Tidak bisa dibatalkan dan berlaku di semua perangkat, jadi dikonfirmasi dengan mengetik. */
export async function keyCommand(sv: Services, what: string | undefined): Promise<number> {
	const t = TEXT[sv.lang].key;
	if (what !== "rotate") {
		console.log(t.usage(ROUTER_ORIGIN));
		return what === undefined ? 0 : 2;
	}
	if (!needKey(sv)) return NO_KEY;
	const k = sv.keyInfo() as Key;
	// Kunci di environment tidak bisa diperbarui dari sini, jadi yang baru akan hilang begitu saja.
	if (k.source === "env") return console.error(t.fromEnv), 2;
	if (!process.stdin.isTTY) return console.error(t.needsTerminal), 2;
	// Dipastikan masih berlaku dulu, supaya kegagalan sesudahnya jelas artinya.
	try {
		await sv.account.refresh(0);
	} catch (e) {
		return failed(sv, e);
	}
	console.log(t.warning);
	const rl = createInterface({ input: process.stdin, output: process.stderr });
	const typed = await rl.question(`${t.confirm} `).catch(() => "");
	rl.close();
	if (typed.trim().toUpperCase() !== t.word) {
		console.log(t.cancelled);
		return 130;
	}
	const works = async () => {
		try {
			await sv.client.get("/v1/credits");
			return true;
		} catch (e) {
			return e instanceof RouterFailure && e.info.kind === "invalid_key" ? false : null;
		}
	};
	let r: Awaited<ReturnType<typeof sv.client.post>> | null = null;
	try {
		r = await sv.client.post("/api/user-usage/rotate");
	} catch (e) {
		sv.log("rotate", e);
	}
	const fresh = r?.ok ? newKeyIn(r.body, k.key) : null;
	if (fresh) {
		// Disimpan sebelum diperiksa: sejak titik ini kunci lama sudah mati.
		const source = storeKey(sv.paths.credentials, fresh);
		sv.setKey({ key: fresh, source });
		if ((await works()) !== false) {
			console.log(t.done(source === "keychain" ? TEXT[sv.lang].login.inKeychain : TEXT[sv.lang].login.inFile));
			return 0;
		}
		console.error(t.notAccepted(ROUTER_ORIGIN));
		return 1;
	}
	const still = await works();
	if (still) {
		console.error(t.unchanged(r ? `HTTP ${r.status}` : TEXT[sv.lang].error.network));
		return 1;
	}
	if (r?.ok) {
		const file = join(sv.paths.dir, `kunci-baru-${Date.now()}.txt`);
		atomicWrite(file, r.body, 0o600);
		console.error(t.unreadable(file));
	} else console.error(t.unclear(ROUTER_ORIGIN));
	return 1;
}

export async function doctorCommand(sv: Services, version: string): Promise<number> {
	const checks = await doctor(sv, version);
	const { s, width } = screen();
	print(doctorLines(checks, width, s));
	return checks.some((c) => c.state === "bad") ? 1 : 0;
}
