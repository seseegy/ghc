/**
 * Mencocokkan perkiraan biaya ghc dengan log router pada permintaan nyata (syarat selesai Tahap 0).
 *
 * Perkiraannya dihitung oleh kode `core` yang sama dengan yang dipakai ghc. Tidak menulis apa pun ke disk, dan hasil
 * akhirnya tidak memuat kunci, saldo, maupun data akun.
 */

import { classifyError, classifyThrown, retryDelay, RouterFailure } from "../../packages/core/src/errors.ts";
import { parseRequests, parseUserUsage, type RequestRow } from "../../packages/core/src/account.ts";
import { ROUTER_ORIGIN, RouterClient } from "../../packages/core/src/client.ts";
import { type Endpoint, type ModelInfo, parseHealth, parseModels } from "../../packages/core/src/models.ts";
import { breakEvenTokens, EMPTY_BOOK, estimate, formatCredits, lookup, type PriceBook, RUPIAH_PER_CREDIT, totalTokens, type Usage, usageOf } from "../../packages/core/src/pricing.ts";

export interface Io {
	print: (line: string) => void;
	/** Menimpa baris kemajuan. */
	progress: (line: string) => void;
	confirm: (question: string) => Promise<boolean>;
	fetch: typeof fetch;
	sleep: (ms: number) => Promise<void>;
	/** true setelah pengguna menekan Ctrl+C. */
	stopped: () => boolean;
	now?: () => number;
}

export interface CheckOptions {
	key: string;
	count: number;
	/** Hanya memakai model ini. */
	model?: string | undefined;
	node: string;
}

type Api = Exclude<Endpoint, "images">;
interface Plan {
	model: ModelInfo;
	api: Api;
	/** Perkiraan token masuk yang dituju. */
	tokens: number;
	big: boolean;
}
interface Done {
	plan: Plan;
	usage: Usage;
	at: number;
	credits: number;
	floored: boolean;
	row?: RequestRow;
}

const MAX_OUTPUT = 48;
const SMALL = 30;
const LARGEST = 60_000;
/** Cadangan saat menghitung batas atas: teks isian bisa terhitung lebih banyak daripada jumlah katanya. */
const MARGIN = 1.6;
const EPSILON = 2e-6;
const PATH = { messages: "/v1/messages", responses: "/v1/responses", chat: "/v1/chat/completions" } as const;
const WORDS = "the cat sat on a mat and then it ran to the old red barn by the lake while we had tea".split(" ");

/** Kata pendek yang umum: hampir selalu satu token per kata di semua model. */
function filler(tokens: number, salt: number): string {
	const out: string[] = [];
	for (let i = 0, x = salt + 1; i < tokens; i++) {
		x = (x * 1_103_515_245 + 12_345) % 2_147_483_648;
		out.push(WORDS[x % WORDS.length]!);
	}
	return out.join(" ");
}

function bodyFor(p: Plan, prompt: string): object {
	const model = p.model.id;
	if (p.api === "messages") return { model, max_tokens: MAX_OUTPUT, stream: false, messages: [{ role: "user", content: [{ type: "text", text: prompt, ...(p.big && { cache_control: { type: "ephemeral" } }) }] }] };
	if (p.api === "responses") return { model, max_output_tokens: MAX_OUTPUT, stream: false, store: false, input: prompt, ...(p.model.reasoning && { reasoning: { effort: p.model.canDisableThinking === false ? "low" : "none" } }) };
	return { model, max_tokens: MAX_OUTPUT, stream: false, messages: [{ role: "user", content: prompt }] };
}

const worst = (book: PriceBook, p: Plan) => estimate(book, p.model.id, { input: Math.ceil(p.tokens * MARGIN) + 200, output: MAX_OUTPUT * 4, cacheRead: 0, cacheWrite: 0 })?.credits ?? Number.POSITIVE_INFINITY;

/** Model termurah untuk satu format, dilihat dari biaya permintaan kecil lalu tarifnya. */
function cheapest(models: ModelInfo[], book: PriceBook, api: Api, down: (id: string) => boolean): ModelInfo | undefined {
	const cost = (m: ModelInfo) => estimate(book, m.id, { input: SMALL, output: MAX_OUTPUT, cacheRead: 0, cacheWrite: 0 });
	return models
		.filter((m) => m.endpoint === api && cost(m)?.floorKnown && !down(m.id))
		.sort((a, b) => cost(a)!.credits - cost(b)!.credits || lookup(book.rates, a.id)!.credits - lookup(book.rates, b.id)!.credits || a.id.localeCompare(b.id))[0];
}

/**
 * Susunan permintaan: kebanyakan kecil (kena minimum), sebagian di atas titik impas (dihitung dari token). Yang beragam
 * didahulukan, supaya hasilnya tetap berguna bila dihentikan di tengah.
 */
function planFor(models: ModelInfo[], book: PriceBook, count: number): Plan[] {
	const small = (model: ModelInfo): Plan => ({ model, api: model.endpoint as Api, tokens: SMALL, big: false });
	const big = (model: ModelInfo): Plan => {
		const even = breakEvenTokens(book, model.id);
		const room = (model.contextWindow ?? 128_000) * 0.6;
		return even !== null && even * 1.25 <= Math.min(LARGEST, room) ? { ...small(model), tokens: Math.ceil(even * 1.25) + 300, big: true } : small(model);
	};
	const [main, ...others] = models;
	const plans = [...models.map(small), ...models.map(big), ...models.map(big)];
	for (let i = 0; plans.length < count; i++) plans.push(small(i % 3 === 2 && others.length ? others[Math.floor(i / 3) % others.length]! : main!));
	return plans.slice(0, count);
}

const fold = (s: string) => s.toLowerCase().replace(/[.\-_]/g, "");
const inputOf = (u: Usage) => totalTokens(u) - u.output;

/** Memasangkan hasil dengan baris log: yang tokennya persis sama lebih dulu, sisanya menurut waktu terdekat. */
export function pair(done: Done[], rows: RequestRow[]): void {
	const free = new Set(rows.filter((r) => r.ok && r.credits !== null));
	for (const d of done) if (d.row) for (const r of free) if (r.id === d.row.id) free.delete(r);
	const pick = (d: Done, exact: boolean) => {
		const hits = [...free].filter((r) => fold(r.model) === fold(d.plan.model.id) && Math.abs(r.at - d.at) < 120_000 && (!exact || (r.outputTokens === d.usage.output && r.inputTokens === inputOf(d.usage))));
		hits.sort((a, b) => Math.abs(a.at - d.at) - Math.abs(b.at - d.at));
		if (!hits[0]) return;
		d.row = hits[0];
		free.delete(hits[0]);
	};
	for (const exact of [true, false]) for (const d of done) if (!d.row) pick(d, exact);
}

export async function check(o: CheckOptions, io: Io): Promise<number> {
	const now = io.now ?? Date.now;
	const n = (v: number) => formatCredits(v, "id");
	const client = new RouterClient({ key: () => o.key, fetch: io.fetch, now });
	let usage: any;
	let models: ModelInfo[];
	let down: (id: string) => boolean = () => false;
	let baseline: number;
	try {
		const [u, m, h, log] = await Promise.all([
			client.get("/api/user-usage"),
			client.get("/v1/models"),
			client.get("/api/portal/model-status?window=24h").catch(() => null),
			client.get("/api/user-usage/requests?limit=1"),
		]);
		usage = u;
		models = parseModels(m);
		if (h) {
			const health = parseHealth(h, "24h");
			down = (id) => lookup(health, id)?.state === "down";
		}
		baseline = parseRequests(log)[0]?.id ?? 0;
	} catch (e) {
		const info = classifyThrown(e);
		io.print(info.kind === "invalid_key" ? "Kunci ditolak router. Periksa kuncinya, lalu jalankan lagi." : `Router tidak bisa dibaca: ${info.message}`);
		return 1;
	}
	const { account, rates } = parseUserUsage(usage, now());
	const book: PriceBook = { ...EMPTY_BOOK, rates, discount: account.discount, ratesAt: now() };

	const chosen = o.model
		? models.filter((m) => m.id === o.model && m.endpoint !== "images" && lookup(rates, m.id))
		: (["responses", "messages", "chat"] as const).flatMap((api) => cheapest(models, book, api, down) ?? []);
	if (!chosen.length) {
		io.print(o.model ? `Model ${o.model} tidak ada atau belum punya tarif.` : "Router tidak mengirim tarif model, jadi tidak ada yang bisa dicocokkan.");
		return 1;
	}
	// Yang termurah menjadi model utama.
	chosen.sort((a, b) => worst(book, { model: a, api: a.endpoint as Api, tokens: SMALL, big: false }) - worst(book, { model: b, api: b.endpoint as Api, tokens: SMALL, big: false }));
	const plans = planFor(chosen, book, o.count);
	const cap = plans.reduce((s, p) => s + worst(book, p), 0);
	const likely = plans.reduce((s, p) => s + estimate(book, p.model.id, { input: p.tokens, output: 20, cacheRead: 0, cacheWrite: 0 })!.credits, 0);

	io.print(`${plans.length} permintaan kecil ke: ${chosen.map((m) => m.id).join(", ")}`);
	io.print(`Perkiraan biaya: ${n(likely)} kredit (sekitar Rp ${n(Math.ceil(likely * RUPIAH_PER_CREDIT))}). Paling banyak ${n(cap)} kredit; skrip berhenti sebelum melewatinya.`);
	if (account.suspended) {
		io.print("Akun sedang ditangguhkan, jadi pemeriksaan tidak bisa dijalankan.");
		return 1;
	}
	if (account.balance < likely) {
		io.print(`Saldomu kurang dari ${n(likely)} kredit. Coba jumlah yang lebih kecil, misalnya: --jumlah ${Math.max(1, Math.floor((o.count * account.balance) / likely / 2))}`);
		return 1;
	}
	io.print("Tekan Ctrl+C kapan saja untuk berhenti; hasil yang sudah ada tetap ditampilkan.");
	if (!(await io.confirm("Lanjut? Ketik y lalu Enter: "))) {
		io.print("Dibatalkan. Tidak ada kredit yang terpakai.");
		return 0;
	}

	const done: Done[] = [];
	const failures = new Map<string, number>();
	const streak = new Map<string, number>();
	let spent = 0;
	let stop = "";
	const queue = [...plans];
	const settle = async () => {
		const rows = parseRequests(await client.get(`/api/user-usage/requests?limit=200&afterId=${baseline}`));
		pair(done, rows);
	};
	for (let i = 0; queue.length && !stop; i++) {
		if (io.stopped()) {
			stop = "dihentikan olehmu";
			break;
		}
		let plan = queue.shift()!;
		if ((streak.get(plan.model.id) ?? 0) >= 2) {
			const other = chosen.find((m) => (streak.get(m.id) ?? 0) < 2);
			if (!other) {
				stop = "semua model gagal";
				break;
			}
			plan = { model: other, api: other.endpoint as Api, tokens: SMALL, big: false };
		}
		if (spent + worst(book, plan) > cap + EPSILON) {
			stop = "batas biaya tercapai";
			break;
		}
		io.progress(`  ${done.length + 1}/${plans.length}  ${plan.model.id}  terpakai ~${n(spent)} kredit`);
		// Permintaan besar yang sama dikirim dua kali: yang kedua sebagian datang dari cache.
		const prompt = `${plan.big ? filler(plan.tokens, 7) : filler(8, i)}\n\nReply with the single word OK.`;
		let failed: ReturnType<typeof classifyThrown> | null = null;
		for (let attempt = 1; ; attempt++) {
			failed = null;
			try {
				const res = await io.fetch(`${ROUTER_ORIGIN}${PATH[plan.api]}`, {
					method: "POST",
					redirect: "error",
					headers: { "content-type": "application/json", accept: "application/json", "user-agent": "griphub-code", authorization: `Bearer ${o.key}`, ...(plan.api === "messages" && { "anthropic-version": "2023-06-01" }) },
					body: JSON.stringify(bodyFor(plan, prompt)),
					signal: AbortSignal.timeout(120_000),
				});
				const text = await res.text();
				if (!res.ok) throw new RouterFailure(classifyError(res.status, text, res.headers, now()));
				const u = usageOf(plan.api, JSON.parse(text).usage);
				if (totalTokens(u) === 0) throw new Error("jawaban tanpa jumlah token");
				const e = estimate(book, plan.model.id, u, { now: now() })!;
				done.push({ plan, usage: u, at: now(), credits: e.credits, floored: e.floored });
				spent += e.credits;
				streak.set(plan.model.id, 0);
				break;
			} catch (e) {
				failed = classifyThrown(e);
			}
			// Jaringan putus bisa berarti permintaannya tetap ditagih, jadi hanya gangguan yang pasti gratis yang diulang.
			const wait = failed.kind === "network" ? null : retryDelay(failed, attempt);
			if (wait === null || io.stopped()) break;
			await io.sleep(wait);
		}
		if (failed) {
			const label = `${plan.model.id}: ${failed.kind}${failed.status ? ` ${failed.status}` : ""}`;
			failures.set(label, (failures.get(label) ?? 0) + 1);
			streak.set(plan.model.id, (streak.get(plan.model.id) ?? 0) + 1);
			if (failed.kind === "credits_exhausted") stop = "saldo habis";
			else if (failed.kind === "invalid_key") stop = "kunci ditolak";
			else queue.push({ model: chosen[0]!, api: chosen[0]!.endpoint as Api, tokens: SMALL, big: false });
			if ([...failures.values()].reduce((a, b) => a + b, 0) >= 10) stop ||= "terlalu banyak yang gagal";
		}
	}
	let logProblem = "";
	if (done.length) {
		io.progress("  Menunggu log router...");
		for (const wait of [1_000, 3_000, 6_000, 10_000, 20_000]) {
			await io.sleep(wait);
			try {
				await settle();
				logProblem = "";
			} catch (e) {
				logProblem = classifyThrown(e).message;
			}
			if (done.every((d) => d.row)) break;
		}
	}
	io.progress("");
	report(done, { asked: plans.length, stop, failures, logProblem, node: o.node, discount: book.discount > 0 }, io);
	const ok = done.length > 0 && done.every((d) => d.row && Math.abs(d.row.credits! - d.credits) <= EPSILON);
	return ok ? 0 : 1;
}

function report(done: Done[], r: { asked: number; stop: string; failures: Map<string, number>; logProblem: string; node: string; discount: boolean }, io: Io): void {
	const n = (v: number) => formatCredits(v, "id");
	const exact = (v: number) => v.toLocaleString("id", { maximumFractionDigits: 6 });
	const found = done.filter((d) => d.row);
	const same = found.filter((d) => Math.abs(d.row!.credits! - d.credits) <= EPSILON);
	const tokens = found.filter((d) => d.row!.inputTokens === inputOf(d.usage) && d.row!.outputTokens === d.usage.output);
	const byModel = [...new Set(done.map((d) => d.plan.model.id))].map((id) => `${id} ${same.filter((d) => d.plan.model.id === id).length}/${done.filter((d) => d.plan.model.id === id).length}`);
	io.print("");
	io.print("=== Hasil cek biaya GripHub Code ===");
	io.print(`Biaya cocok: ${same.length} dari ${done.length} permintaan`);
	if (done.length < r.asked || r.stop) io.print(`Selesai ${done.length} dari ${r.asked}${r.stop ? ` (${r.stop})` : ""}`);
	if (!done.length) {
		for (const [what, count] of r.failures) io.print(`Gagal: ${what} (${count}x)`);
		io.print("====================================");
		return;
	}
	io.print(`Token cocok: ${tokens.length} dari ${done.length}`);
	io.print(`Per model: ${byModel.join(", ")}`);
	io.print(`Kena minimum ${done.filter((d) => d.floored).length}, dihitung dari token ${done.filter((d) => !d.floored).length}, memakai cache ${done.filter((d) => d.usage.cacheRead > 0).length}${r.discount ? ", dengan diskon tier" : ""}`);
	io.print(`Kredit: perkiraan ${n(done.reduce((s, d) => s + d.credits, 0))}, menurut log ${n(found.reduce((s, d) => s + d.row!.credits!, 0))}`);
	if (found.length < done.length) io.print(`Belum ada di log: ${done.length - found.length}${r.logProblem ? ` (${r.logProblem})` : ""}`);
	const wrong = found.filter((d) => !same.includes(d) || !tokens.includes(d));
	for (const d of wrong.slice(0, 8)) {
		const row = d.row!;
		io.print(`Beda: ${d.plan.model.id} kredit ${exact(d.credits)} / log ${exact(row.credits!)}; token ${inputOf(d.usage)}+${d.usage.output} / log ${row.inputTokens}+${row.outputTokens}, cache ${d.usage.cacheRead}+${d.usage.cacheWrite} / log ${row.cacheTokens}; minimum log ${row.floor === null ? "-" : exact(row.floor)}`);
	}
	if (wrong.length > 8) io.print(`...dan ${wrong.length - 8} lagi yang beda`);
	for (const [what, count] of r.failures) io.print(`Gagal: ${what} (${count}x)`);
	io.print(`Node ${r.node}`);
	io.print("====================================");
}
