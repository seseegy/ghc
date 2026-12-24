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

type Cara = "polos" | "agent" | "menulis";
interface Uji {
	nama: string;
	model: string;
	api: Api;
	cara: Cara;
}

/** Petunjuk dan alat yang bentuk dan ukurannya seperti milik griphub, supaya router memperlakukannya sama. */
const PETUNJUK = `Kamu agent coding di server Linux. Jawab dalam bahasa Indonesia.\n${Array.from({ length: 120 }, (_, i) => `- Aturan ${i + 1}: kerjakan yang diminta saja, baca berkasnya sebelum mengubahnya, dan laporkan hasilnya apa adanya.`).join("\n")}`;
const teks = (description: string) => ({ type: "string", description });
const ALAT = [
	{ name: "bash", description: "Menjalankan perintah shell dan mengembalikan keluarannya.", parameters: { type: "object", properties: { command: teks("Perintah"), timeout: { type: "number" } }, required: ["command"] } },
	{ name: "read", description: "Membaca berkas.", parameters: { type: "object", properties: { path: teks("Letak berkas"), offset: { type: "number" }, limit: { type: "number" } }, required: ["path"] } },
	{ name: "write", description: "Menulis berkas baru dengan isi lengkap.", parameters: { type: "object", properties: { path: teks("Letak berkas"), content: teks("Isi lengkap") }, required: ["path", "content"] } },
	{ name: "edit", description: "Mengganti satu bagian berkas.", parameters: { type: "object", properties: { path: teks("Letak berkas"), old: teks("Teks lama"), new: teks("Teks baru") }, required: ["path", "old", "new"] } },
	{ name: "grep", description: "Mencari teks di berkas.", parameters: { type: "object", properties: { pattern: teks("Pola"), path: teks("Folder") }, required: ["pattern"] } },
];
const KELUARAN = "               total        used        free      shared  buff/cache   available\nMem:           3.8Gi       1.2Gi       420Mi        12Mi       2.2Gi       2.3Gi\nSwap:          2.0Gi          0B       2.0Gi";
const TULIS = "Pakai alat write untuk membuat /tmp/contoh.py: skrip Python sekitar 60 baris yang menampilkan pemakaian memori tiap proses. Langsung tulis, jangan bertanya.";
const RANGKUM = "Periksa memori server ini, lalu jelaskan hasilnya dalam sekitar 200 kata.";

function isi(u: Uji): object {
	const agent = u.cara !== "polos";
	const minta = u.cara === "menulis" ? TULIS : agent ? RANGKUM : PROMPT;
	const riwayat = u.cara === "agent";
	if (u.api === "messages")
		return {
			model: u.model,
			max_tokens: MAX_OUTPUT,
			stream: true,
			...(agent && { system: PETUNJUK, tools: ALAT.map(({ parameters, ...t }) => ({ ...t, input_schema: parameters })) }),
			messages: [
				{ role: "user", content: minta },
				...(riwayat ? [{ role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "bash", input: { command: "free -h" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: KELUARAN }] }] : []),
			],
		};
	if (u.api === "responses")
		return {
			model: u.model,
			max_output_tokens: MAX_OUTPUT,
			stream: true,
			store: false,
			reasoning: { effort: "medium", summary: "auto" },
			include: ["reasoning.encrypted_content"],
			...(agent && { prompt_cache_key: "cek-alir", tools: ALAT.map((t) => ({ type: "function", ...t, strict: false })) }),
			input: [
				...(agent ? [{ role: "developer", content: PETUNJUK }] : []),
				{ role: "user", content: [{ type: "input_text", text: minta }] },
				...(riwayat ? [{ type: "function_call", id: "fc_1", call_id: "call_1", name: "bash", arguments: '{"command":"free -h"}' }, { type: "function_call_output", call_id: "call_1", output: KELUARAN }] : []),
			],
		};
	return {
		model: u.model,
		max_tokens: MAX_OUTPUT,
		stream: true,
		stream_options: { include_usage: true },
		reasoning_effort: "medium",
		...(agent && { tools: ALAT.map((t) => ({ type: "function", function: t })) }),
		messages: [
			...(agent ? [{ role: "system", content: PETUNJUK }] : []),
			{ role: "user", content: minta },
			...(riwayat ? [{ role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "bash", arguments: '{"command":"free -h"}' } }] }, { role: "tool", tool_call_id: "call_1", content: KELUARAN }] : []),
		],
	};
}

/** Potongan jawaban, pikiran, atau isi panggilan alat di dalam satu kejadian, untuk ketiga format. */
function potongan(j: any): { teks: number; pikir: number; alat: number } {
	const n = (x: unknown) => (typeof x === "string" ? x.length : 0);
	if (j.type === "response.output_text.delta") return { teks: n(j.delta), pikir: 0, alat: 0 };
	if (/^response\.reasoning.*\.delta$/.test(j.type ?? "")) return { teks: 0, pikir: n(j.delta), alat: 0 };
	if (j.type === "response.function_call_arguments.delta") return { teks: 0, pikir: 0, alat: n(j.delta) };
	if (j.type === "content_block_delta") return { teks: n(j.delta?.text), pikir: n(j.delta?.thinking), alat: n(j.delta?.partial_json) };
	const d = j.choices?.[0]?.delta;
	return { teks: n(d?.content), pikir: n(d?.reasoning_content ?? d?.reasoning), alat: n(d?.tool_calls?.[0]?.function?.arguments) };
}

/** Pembaca di griphub mencocokkan setiap potongan dengan bagiannya lewat nomor letak. Yang tidak cocok tidak tampil sampai bagiannya selesai. */
class Letak {
	private readonly buka = new Map<unknown, string>();
	cocok = 0;
	salah = 0;
	hilang = 0;
	catat(j: any): void {
		if (j.type === "response.output_item.added") this.buka.set(j.output_index, String(j.item?.type));
		else if (j.type === "response.output_item.done") this.buka.delete(j.output_index);
		const jenis = j.type === "response.output_text.delta" ? "message" : j.type === "response.function_call_arguments.delta" ? "function_call" : /^response\.reasoning.*\.delta$/.test(j.type ?? "") ? "reasoning" : null;
		if (!jenis) return;
		if (this.buka.get(j.output_index) === jenis) this.cocok++;
		else if (j.output_index === undefined) this.hilang++;
		else this.salah++;
	}
}

class Waktu {
	pertama = 0;
	terakhir = 0;
	jeda = 0;
	kali = 0;
	/** Berapa kali ada yang tiba di waktu yang berbeda. */
	saat = 0;
	huruf = 0;
	catat(ms: number, huruf: number): void {
		if (!huruf) return;
		if (this.kali) this.jeda = Math.max(this.jeda, ms - this.terakhir);
		else this.pertama = ms;
		if (!this.kali || ms - this.terakhir > 5) this.saat++;
		this.terakhir = ms;
		this.kali++;
		this.huruf += huruf;
	}
	/** Tersebar dalam banyak saat yang berbeda berarti mengalir, walaupun modelnya cepat. */
	get mengalir(): boolean {
		return this.saat >= 5 && this.terakhir - this.pertama >= 300 && this.jeda < (this.terakhir - this.pertama) * 0.8;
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
	const biaya = (id: string) => estimate(book, id, { input: 4000, output: MAX_OUTPUT, cacheRead: 0, cacheWrite: 0 })?.credits ?? Number.POSITIVE_INFINITY;
	const utama = models.find((m) => m.id === (o.model ?? MODEL) && m.endpoint !== "images" && lookup(book.rates, m.id));
	if (!utama) {
		io.print(`Model ${o.model ?? MODEL} tidak ada atau belum punya tarif.`);
		return 1;
	}
	const api = utama.endpoint as Api;
	const pemikir = models.filter((m) => m.endpoint === "chat" && m.reasoning && m.id !== utama.id && Number.isFinite(biaya(m.id))).sort((a, b) => biaya(a.id) - biaya(b.id))[0];
	const uji: Uji[] = [
		{ nama: "Pertanyaan biasa", model: utama.id, api, cara: "polos" },
		{ nama: "Seperti griphub, menjawab setelah memakai alat", model: utama.id, api, cara: "agent" },
		{ nama: "Seperti griphub, menulis berkas", model: utama.id, api, cara: "menulis" },
		...(pemikir ? [{ nama: "Model lain yang berpikir", model: pemikir.id, api: "chat" as const, cara: "agent" as const }] : []),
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
		io.print(`${i + 1}. ${u.nama} (${u.model}, ${u.api})`);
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
			headers: { "content-type": "application/json", accept: "text/event-stream", "user-agent": "griphub-code", authorization: `Bearer ${o.key}`, "accept-encoding": "identity", ...(u.api === "messages" && { "anthropic-version": "2023-06-01" }) },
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
		const alat = new Waktu();
		const letak = new Letak();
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
				alat.catat(ms, p.alat);
				letak.catat(j);
			}
		}
		const selesai = now() - mulai;
		const cerita = (w: Waktu) => (w.kali ? `${w.kali} potongan, ${w.huruf} huruf, dari ${d(w.pertama)} sampai ${d(w.terakhir)}, jeda terlama ${d(w.jeda)}` : "tidak ada");
		io.print(`   Hasil: ${[teks, alat].some((w) => w.mengalir) ? "MENGALIR" : teks.kali || alat.kali ? "DATANG SEKALIGUS" : "TANPA ISI"}`);
		io.print(`   Kepala ${d(kepala)}, selesai ${d(selesai)}; jenis ${h("content-type")}; kompresi ${h("content-encoding")}; server ${h("server")}; perantara ${h("via")}`);
		io.print(`   Jaringan: ${jaringan.kali} potongan, dari ${d(jaringan.pertama)} sampai ${d(jaringan.terakhir)}`);
		io.print(`   Teks: ${cerita(teks)}`);
		io.print(`   Pikiran: ${cerita(pikir)}`);
		io.print(`   Isi alat: ${cerita(alat)}`);
		if (u.api === "responses") io.print(`   Letak: ${letak.cocok} cocok, ${letak.salah} salah, ${letak.hilang} hilang`);
		io.print(`   Kejadian: ${[...jenis].map(([k, v]) => `${k.replace(/^response\./, "")} ${v}`).join(", ") || "tidak ada"}`);
	}
}
