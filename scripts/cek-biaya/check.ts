/**
 * Mencocokkan perkiraan biaya ghc dengan log router pada permintaan nyata (syarat selesai Tahap 0).
 *
 * Perkiraannya dihitung oleh kode `core` yang sama dengan yang dipakai ghc. Tidak menulis apa pun ke disk, dan hasil
 * akhirnya tidak memuat kunci, saldo, maupun data akun.
 */

import { classifyError, classifyThrown, retryDelay, RouterFailure } from "../../packages/core/src/errors.ts";
import { parseRequests, parseUserUsage, type RequestRow } from "../../packages/core/src/account.ts";
import { Forecast, requestCeiling } from "../../packages/core/src/forecast.ts";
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
	/** Jumlah yang sudah cocok di uji sebelumnya; hanya sisanya yang dikirim. */
	have?: number;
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
/** Kelonggaran di atas perkiraan sebelum skrip berhenti. */
const SLACK = 1.2;
/** Model yang ternyata semahal ini dibanding rencananya diganti yang termurah. */
const SURPRISE = 1.5;
/** Susunan uji sebelumnya, untuk mengenalinya di log. */
const FULL_RUN = 50;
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

/** Perkiraan token yang dikirim: isian ditambah kalimat perintahnya. */
const sentBy = (p: Plan) => p.tokens + 10;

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

/**
 * Sisa uji: hanya model yang terbukti murah. Ukurannya dibuat beragam tetapi tetap di bawah titik impas, jadi biayanya
 * sama dengan permintaan terkecil, ditambah satu di atas titik impas.
 */
function planRest(models: ModelInfo[], book: PriceBook, forecast: Forecast, count: number): Plan[] {
	const sizes = [0, 0.05, 0.15, 0.3, 0.45];
	return Array.from({ length: count }, (_, i): Plan => {
		const model = models[i % models.length]!;
		const even = Math.min(LARGEST, breakEvenTokens(book, model.id) ?? 0);
		const big = i === models.length && even > 0;
		const tokens = big ? Math.ceil(even * 1.25) + 300 : Math.max(SMALL, Math.floor(even * sizes[Math.floor(i / models.length) % sizes.length]!));
		// Bila model ini membawa tambahan token, ukuran sedang bisa melewati titik impas; kembali ke yang terkecil.
		const fits = big || (forecast.extraTokens(model.id) ?? 0) + tokens * 1.5 < even;
		return { model, api: model.endpoint as Api, tokens: fits ? tokens : SMALL, big };
	});
}

/** Permintaan dari uji sebelumnya, dikenali dari urutan modelnya di log. */
function previousRun(rows: RequestRow[], plans: Plan[]): { plan: Plan; row: RequestRow }[] {
	const known = new Set(plans.map((p) => fold(p.model.id)));
	const seen = rows.filter((r) => r.ok && r.credits !== null && known.has(fold(r.model))).sort((a, b) => a.id - b.id);
	for (let start = seen.length - plans.length; start >= 0; start--) {
		const run = seen.slice(start, start + plans.length);
		if (run.every((r, i) => fold(r.model) === fold(plans[i]!.model.id) && (i === 0 || r.at - run[i - 1]!.at < 130_000))) return run.map((row, i) => ({ plan: plans[i]!, row }));
	}
	return [];
}

const rowUsage = (r: RequestRow): Usage => ({ input: r.inputTokens, output: r.outputTokens, cacheRead: 0, cacheWrite: 0 });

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
	let log: RequestRow[];
	try {
		const [u, m, h, l] = await Promise.all([
			client.get("/api/user-usage"),
			client.get("/v1/models"),
			client.get("/api/portal/model-status?window=24h").catch(() => null),
			client.get("/api/user-usage/requests?limit=200"),
		]);
		usage = u;
		models = parseModels(m);
		if (h) {
			const health = parseHealth(h, "24h");
			down = (id) => lookup(health, id)?.state === "down";
		}
		log = parseRequests(l);
	} catch (e) {
		const info = classifyThrown(e);
		io.print(info.kind === "invalid_key" ? "Kunci ditolak router. Periksa kuncinya, lalu jalankan lagi." : `Router tidak bisa dibaca: ${info.message}`);
		return 1;
	}
	const baseline = log.reduce((max, r) => Math.max(max, r.id), 0);
	const { account, rates } = parseUserUsage(usage, now());
	const book: PriceBook = { ...EMPTY_BOOK, rates, discount: account.discount, ratesAt: now() };

	const chosen = o.model
		? models.filter((m) => m.id === o.model && m.endpoint !== "images" && lookup(rates, m.id))
		: (["responses", "messages", "chat"] as const).flatMap((api) => cheapest(models, book, api, down) ?? []);
	if (!chosen.length) {
		io.print(o.model ? `Model ${o.model} tidak ada atau belum punya tarif.` : "Router tidak mengirim tarif model, jadi tidak ada yang bisa dicocokkan.");
		return 1;
	}
	const forecast = new Forecast();
	const guess = (p: Plan) => forecast.credits(book, p.model.id, sentBy(p), 20, now()) ?? Number.POSITIVE_INFINITY;
	const smallest = (model: ModelInfo): Plan => ({ model, api: model.endpoint as Api, tokens: SMALL, big: false });
	const byCost = (a: ModelInfo, b: ModelInfo) => guess(smallest(a)) - guess(smallest(b));
	// Yang termurah menjadi model utama.
	chosen.sort(byCost);
	const have = Math.min(o.have ?? 0, o.count - 1);
	const before = have ? previousRun(log, planFor(chosen, book, FULL_RUN).slice(0, have)) : [];
	for (const { plan, row } of before) forecast.observe(plan.model.id, sentBy(plan), rowUsage(row));
	let pool = chosen;
	let plans: Plan[];
	if (have) {
		chosen.sort(byCost);
		// Tanpa catatan uji sebelumnya, hanya yang tarif dan minimumnya paling murah yang dipakai.
		pool = chosen.filter((m, i) => i === 0 || (forecast.extraTokens(m.id) !== undefined && guess(smallest(m)) <= guess(smallest(chosen[0]!)) * SURPRISE));
		plans = planRest(pool, book, forecast, o.count - have);
	} else plans = planFor(chosen, book, o.count);

	const planned = new Map(plans.map((p) => [p, guess(p)]));
	const likely = [...planned.values()].reduce((a, b) => a + b, 0);
	const budget = likely * SLACK;
	// Sebelum setiap permintaan dipastikan pemakaian nyata masih di bawah [budget], jadi hanya permintaan terakhir yang
	// bisa melewatinya, dan paling jauh sebesar batas konteks modelnya.
	const cap = budget + Math.max(...pool.map((m) => requestCeiling(book, m, now())));

	io.print(`${plans.length} permintaan kecil ke: ${pool.map((m) => m.id).join(", ")}`);
	io.print(`Perkiraan biaya: ${n(likely)} kredit (sekitar Rp ${n(Math.ceil(likely * RUPIAH_PER_CREDIT))}). Skrip berhenti kalau pemakaian nyata mendekati ${n(budget)} kredit.`);
	if (Number.isFinite(cap)) io.print(`Paling buruk ${n(cap)} kredit, hanya kalau router menghitung satu permintaan sepenuh batas konteks model.`);
	else io.print("Router tidak menyebut batas konteks model, jadi biaya satu permintaan tidak bisa dibatasi.");
	if (account.suspended) {
		io.print("Akun sedang ditangguhkan, jadi pemeriksaan tidak bisa dijalankan.");
		return 1;
	}
	if (account.balance < likely) {
		io.print(`Saldomu kurang dari ${n(likely)} kredit. Coba jumlah yang lebih kecil, misalnya: --jumlah ${Math.max(1, Math.floor((plans.length * account.balance) / likely / 2))}`);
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
		const usable = pool.filter((m) => (streak.get(m.id) ?? 0) < 2).sort(byCost);
		if (!usable.length) {
			stop = "semua model gagal";
			break;
		}
		// Rencana mengikuti pemakaian nyata: model yang gagal, atau yang ternyata jauh lebih mahal, diganti yang termurah.
		const cheap = smallest(usable[0]!);
		if (!usable.includes(plan.model) || (guess(plan) > (planned.get(plan) ?? guess(plan)) * SURPRISE && guess(cheap) < guess(plan))) plan = cheap;
		if (spent + guess(plan) > budget + EPSILON) plan = cheap;
		if (spent + guess(plan) > budget + EPSILON) {
			stop = "batas biaya tercapai";
			break;
		}
		io.progress(`  ${done.length + 1}/${plans.length}  ${plan.model.id}  terpakai ~${n(spent)} kredit`);
		// Permintaan besar yang sama dikirim dua kali: yang kedua sebagian datang dari cache.
		const prompt = `${plan.big ? filler(plan.tokens, 7) : filler(plan.tokens, i)}\n\nReply with the single word OK.`;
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
				forecast.observe(plan.model.id, sentBy(plan), u);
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
			else if (failed.kind === "network") stop = "koneksi terputus, tagihan permintaan terakhir belum pasti";
			else queue.push(smallest(usable[0]!));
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
	report(done, { asked: plans.length, have, before, stop, failures, logProblem, node: o.node, discount: book.discount > 0 }, io);
	const ok = done.length > 0 && done.every((d) => d.row && Math.abs(d.row.credits! - d.credits) <= EPSILON);
	return ok ? 0 : 1;
}

function report(done: Done[], r: { asked: number; have: number; before: { plan: Plan; row: RequestRow }[]; stop: string; failures: Map<string, number>; logProblem: string; node: string; discount: boolean }, io: Io): void {
	const n = (v: number) => formatCredits(v, "id");
	const exact = (v: number) => v.toLocaleString("id", { maximumFractionDigits: 6 });
	const found = done.filter((d) => d.row);
	const same = found.filter((d) => Math.abs(d.row!.credits! - d.credits) <= EPSILON);
	const tokens = found.filter((d) => d.row!.inputTokens === inputOf(d.usage) && d.row!.outputTokens === d.usage.output);
	const byModel = [...new Set(done.map((d) => d.plan.model.id))].map((id) => `${id} ${same.filter((d) => d.plan.model.id === id).length}/${done.filter((d) => d.plan.model.id === id).length}`);
	io.print("");
	io.print("=== Hasil cek biaya GripHub Code ===");
	io.print(`Biaya cocok: ${same.length} dari ${done.length} permintaan`);
	if (r.have) io.print(`Bersama uji sebelumnya: ${r.have} + ${same.length} = ${r.have + same.length} cocok`);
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
	const detail = (what: string, items: { plan: Plan; input: number; credits: number }[]) => {
		for (const id of new Set(items.map((x) => x.plan.model.id))) {
			const mine = items.filter((x) => x.plan.model.id === id);
			const extra = mine.map((x) => x.input - sentBy(x.plan)).sort((a, b) => a - b);
			const small = mine.filter((x) => x.plan.tokens === SMALL).map((x) => x.input).sort((a, b) => a - b);
			io.print(`${what} ${id}: ${mine.length} permintaan, ${n(mine.reduce((s, x) => s + x.credits, 0))} kredit; selisih token dihitung dan dikirim ${n(extra[0]!)} sampai ${n(extra.at(-1)!)}${small.length ? `; permintaan ~${SMALL + 10} token dihitung ${n(small[0]!)} sampai ${n(small.at(-1)!)}` : ""}`);
		}
	};
	detail("Token", done.map((d) => ({ plan: d.plan, input: inputOf(d.usage), credits: d.credits })));
	if (r.have && r.before.length) detail("Token uji sebelumnya", r.before.map((b) => ({ plan: b.plan, input: b.row.inputTokens, credits: b.row.credits! })));
	else if (r.have) io.print("Uji sebelumnya tidak ditemukan di log");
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
