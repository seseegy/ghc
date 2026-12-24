/**
 * Mengukur apakah jawaban router tiba sedikit demi sedikit (SSE) atau ditahan lalu datang sekaligus.
 *
 * Yang dicetak hanya waktu, jumlah, dan nama jenis kejadian: tanpa kunci, isi jawaban, saldo, maupun data akun.
 */

import { classifyError, classifyThrown } from "../../packages/core/src/errors.ts";
import { parseUserUsage } from "../../packages/core/src/account.ts";
import { ROUTER_ORIGIN, RouterClient } from "../../packages/core/src/client.ts";
import { type Endpoint, parseModels } from "../../packages/core/src/models.ts";
import { EMPTY_BOOK, estimate, formatCredits, lookup, type PriceBook, RUPIAH_PER_CREDIT } from "../../packages/core/src/pricing.ts";

export interface Io {
	print: (line: string) => void;
	confirm: (question: string) => Promise<boolean>;
	fetch: typeof fetch;
	now?: () => number;
}

const MODEL = "gpt-5.6-luna";
const MAX_OUTPUT = 1500;
const PROMPT = "Pikirkan dulu langkahnya, lalu jelaskan dalam sekitar 200 kata cara memeriksa pemakaian memori di server Linux.";
const PATH = { messages: "/v1/messages", responses: "/v1/responses", chat: "/v1/chat/completions" } as const;
type Api = keyof typeof PATH;

interface Uji {
	nama: string;
	model: string;
	api: Api;
	/** Tanpa ini Node meminta gzip, dan perantara bisa menahan jawaban untuk dikompresi. */
	polos: boolean;
	ringkasan?: "auto" | "detailed";
}

function isi(u: Uji): object {
	if (u.api === "messages") return { model: u.model, max_tokens: MAX_OUTPUT, stream: true, messages: [{ role: "user", content: PROMPT }] };
	if (u.api === "responses") return { model: u.model, max_output_tokens: MAX_OUTPUT, stream: true, store: false, input: PROMPT, ...(u.ringkasan && { reasoning: { effort: "medium", summary: u.ringkasan } }) };
	return { model: u.model, max_tokens: MAX_OUTPUT, stream: true, messages: [{ role: "user", content: PROMPT }] };
}

/** Potongan jawaban atau pikiran di dalam satu kejadian, untuk ketiga format. */
function potongan(j: any): { teks: number; pikir: number } {
	if (j.type === "response.output_text.delta") return { teks: String(j.delta ?? "").length, pikir: 0 };
	if (/^response\.reasoning.*\.delta$/.test(j.type ?? "")) return { teks: 0, pikir: String(j.delta ?? "").length };
	if (j.type === "content_block_delta") return { teks: String(j.delta?.text ?? "").length, pikir: String(j.delta?.thinking ?? "").length };
	const d = j.choices?.[0]?.delta;
	return { teks: String(d?.content ?? "").length, pikir: String(d?.reasoning_content ?? d?.reasoning ?? "").length };
}

class Waktu {
	pertama = 0;
	terakhir = 0;
	jeda = 0;
	kali = 0;
	huruf = 0;
	catat(ms: number, huruf: number): void {
		if (!huruf) return;
		if (this.kali) this.jeda = Math.max(this.jeda, ms - this.terakhir);
		else this.pertama = ms;
		this.terakhir = ms;
		this.kali++;
		this.huruf += huruf;
	}
	/** Tersebar minimal sedetik dalam lebih dari beberapa potongan berarti mengalir. */
	get mengalir(): boolean {
		return this.kali >= 5 && this.terakhir - this.pertama >= 1000 && this.jeda < (this.terakhir - this.pertama) * 0.8;
	}
}

export async function alir(o: { key: string; model?: string; node: string }, io: Io): Promise<number> {
	const now = io.now ?? (() => performance.now());
	const n = (v: number) => formatCredits(v, "id");
	const d = (ms: number) => `${(ms / 1000).toLocaleString("id", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dtk`;
	const client = new RouterClient({ key: () => o.key, fetch: io.fetch });
	let models: ReturnType<typeof parseModels>;
	let book: PriceBook;
	try {
		const [usage, daftar] = await Promise.all([client.get("/api/user-usage"), client.get("/v1/models")]);
		const { account, rates } = parseUserUsage(usage, Date.now());
		models = parseModels(daftar);
		book = { ...EMPTY_BOOK, rates, discount: account.discount, ratesAt: Date.now() };
	} catch (e) {
		const info = classifyThrown(e);
		io.print(info.kind === "invalid_key" ? "Kunci ditolak router. Periksa kuncinya, lalu jalankan lagi." : `Router tidak bisa dibaca: ${info.message}`);
		return 1;
	}
	const biaya = (id: string) => estimate(book, id, { input: 200, output: MAX_OUTPUT, cacheRead: 0, cacheWrite: 0 })?.credits ?? Number.POSITIVE_INFINITY;
	const utama = models.find((m) => m.id === (o.model ?? MODEL) && m.endpoint !== "images" && lookup(book.rates, m.id));
	if (!utama) {
		io.print(`Model ${o.model ?? MODEL} tidak ada atau belum punya tarif.`);
		return 1;
	}
	const api = utama.endpoint as Api;
	const lain = models.filter((m) => m.endpoint !== api && m.endpoint !== ("images" as Endpoint) && Number.isFinite(biaya(m.id))).sort((a, b) => biaya(a.id) - biaya(b.id))[0];
	const uji: Uji[] = [
		{ nama: "Seperti versi 0.2", model: utama.id, api, polos: false, ...(api === "responses" && { ringkasan: "auto" as const }) },
		{ nama: "Tanpa kompresi", model: utama.id, api, polos: true, ...(api === "responses" && { ringkasan: "auto" as const }) },
		...(api === "responses" ? [{ nama: "Ringkasan pikiran lengkap", model: utama.id, api, polos: true, ringkasan: "detailed" as const }] : []),
		...(lain ? [{ nama: "Format lain", model: lain.id, api: lain.endpoint as Api, polos: true }] : []),
	];
	const total = uji.reduce((a, u) => a + biaya(u.model), 0);
	io.print(`${uji.length} permintaan ke: ${[...new Set(uji.map((u) => u.model))].join(", ")}`);
	io.print(`Biaya paling banyak sekitar ${n(total)} kredit (Rp ${n(Math.ceil(total * RUPIAH_PER_CREDIT))}).`);
	if (!(await io.confirm("Lanjut? Ketik y lalu Enter: "))) {
		io.print("Dibatalkan. Tidak ada kredit yang terpakai.");
		return 0;
	}
	io.print("");
	io.print("=== Hasil cek alir GripHub Code ===");
	let berhasil = 0;
	for (const [i, u] of uji.entries()) {
		io.print(`${i + 1}. ${u.nama} (${u.model}, ${u.api}${u.ringkasan ? `, ringkasan ${u.ringkasan}` : ""})`);
		try {
			await satu(u);
			berhasil++;
		} catch (e) {
			io.print(`   Gagal: ${classifyThrown(e).kind}`);
		}
	}
	io.print(`Node ${o.node}`);
	io.print("===================================");
	return berhasil ? 0 : 1;

	async function satu(u: Uji): Promise<void> {
		const mulai = now();
		const res = await io.fetch(`${ROUTER_ORIGIN}${PATH[u.api]}`, {
			method: "POST",
			redirect: "error",
			headers: { "content-type": "application/json", accept: "text/event-stream", "user-agent": "griphub-code", authorization: `Bearer ${o.key}`, ...(u.polos && { "accept-encoding": "identity" }), ...(u.api === "messages" && { "anthropic-version": "2023-06-01" }) },
			body: JSON.stringify(isi(u)),
			signal: AbortSignal.timeout(180_000),
		});
		const kepala = now() - mulai;
		if (!res.ok || !res.body) {
			const g = classifyError(res.status, (await res.text()).slice(0, 4000), res.headers);
			io.print(`   Ditolak: ${g.kind} ${res.status}`);
			return;
		}
		const h = (k: string) => res.headers.get(k)?.replace(/[^\w ./;=+-]/g, "").slice(0, 40) || "-";
		const teks = new Waktu();
		const pikir = new Waktu();
		const jaringan = new Waktu();
		const jenis = new Map<string, number>();
		const baca = new TextDecoder();
		let sisa = "";
		for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
			const ms = now() - mulai;
			jaringan.catat(ms, c.length);
			sisa += baca.decode(c, { stream: true });
			const baris = sisa.split(/\r?\n/);
			sisa = baris.pop()!;
			for (const b of baris) {
				if (!b.startsWith("data:")) continue;
				let j: any;
				try {
					j = JSON.parse(b.slice(5));
				} catch {
					continue;
				}
				const nama = typeof j.type === "string" ? j.type.replace(/[^\w.]/g, "").slice(0, 60) : "chunk";
				jenis.set(nama, (jenis.get(nama) ?? 0) + 1);
				const p = potongan(j);
				teks.catat(ms, p.teks);
				pikir.catat(ms, p.pikir);
			}
		}
		const selesai = now() - mulai;
		const cerita = (w: Waktu) => (w.kali ? `${w.kali} potongan, ${w.huruf} huruf, dari ${d(w.pertama)} sampai ${d(w.terakhir)}, jeda terlama ${d(w.jeda)}` : "tidak ada");
		io.print(`   Hasil: ${teks.mengalir ? "MENGALIR" : teks.kali ? "DATANG SEKALIGUS" : "TANPA TEKS"}`);
		io.print(`   Kepala ${d(kepala)}, selesai ${d(selesai)}; jenis ${h("content-type")}; kompresi ${h("content-encoding")}; server ${h("server")}; perantara ${h("via")}`);
		io.print(`   Jaringan: ${jaringan.kali} potongan, dari ${d(jaringan.pertama)} sampai ${d(jaringan.terakhir)}`);
		io.print(`   Teks: ${cerita(teks)}`);
		io.print(`   Pikiran: ${cerita(pikir)}`);
		io.print(`   Kejadian: ${[...jenis].map(([k, v]) => `${k.replace(/^response\./, "")} ${v}`).join(", ") || "tidak ada"}`);
	}
}
