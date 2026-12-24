/**
 * Membuat `cermin.json`: urutan pesan dari layanan dan keadaan chat sesudahnya menurut `Cermin`. App membaca berkas yang
 * sama dan harus sampai ke keadaan yang sama. Jalankan ulang setelah aturannya berubah: `node test/fixtures/hp/cermin.ts`.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { Cermin, readServer } from "@griphub-code/link/hp";

const CHAT = "c1";
const at = 1_798_033_450_000;

/** Angka acak yang selalu sama untuk benih yang sama. */
const random = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

/** Contoh `server.jsonl` untuk satu chat, disusun acak: terpotong, terulang, dan tidak urut. */
function shuffled(seed: number): any[] {
	const r = random(seed);
	const all = readFileSync(new URL("server.jsonl", import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((m) => "chat" in m).map((m) => ({ ...m, chat: CHAT }));
	return Array.from({ length: 60 }, () => all[Math.floor(r() * all.length)]!);
}

const entry = (e: string, up: string | null, ...v: object[]) => ({ t: "entry", chat: CHAT, e, up, at, v });
const live = (more: object = {}) => ({ phase: "idle", open: [], text: "", question: null, queue: [], jobs: [], agents: [], ...more });
const set = { model: "auto", thinking: "medium", mode: "ask_risky", context: 0.1 };
const turn = (credits: number, settled: boolean) => ({ k: "turn", at: 5, ms: 1_200, models: ["glm-5"], auto: true, requests: 2, tokens: 900, credits, agents: 0, settled, aborted: false, changed: true });

/** Satu giliran utuh, dari pesan sampai biayanya menjadi angka akhir. */
const whole = [
	{ t: "snapshot", chat: CHAT, tip: null, live: live(), set, older: false },
	{ t: "prompt.ack", chat: CHAT, ref: "r1", stage: "saved", re: 1 },
	{ t: "state", chat: CHAT, phase: "starting", since: at },
	entry("a1", null, { k: "user", text: "Tambah ekspor", ref: "r1", device: "d_1" }),
	{ t: "prompt.ack", chat: CHAT, ref: "r1", stage: "read", e: "a1" },
	{ t: "prompt.ack", chat: CHAT, ref: "r1", stage: "saved" },
	{ t: "delta", chat: CHAT, k: "thought", add: "Cari dulu" },
	{ t: "delta", chat: CHAT, k: "text", add: "Saya baca " },
	{ t: "delta", chat: CHAT, k: "text", add: "berkasnya." },
	entry("a2", "a1", { k: "text", md: "Saya baca berkasnya." }, { k: "call", call: "c1", title: "Membaca a.ts", tool: "read" }),
	{ t: "step", chat: CHAT, call: "c1", do: "start", title: "Membaca a.ts", tool: "read", at },
	{ t: "delta", chat: CHAT, k: "output", call: "c1", set: "isi" },
	{ t: "step", chat: CHAT, call: "c1", do: "end", ok: true, ms: 4 },
	entry("a3", "a2", { k: "result", call: "c1", ok: true, ms: 4 }),
	{ t: "tests", chat: CHAT, state: "running", command: "npm test" },
	{ t: "delta", chat: CHAT, k: "tests", set: "ok 1" },
	{ t: "tests", chat: CHAT, state: "done", status: "passed", clean: true, line: "Tes lulus" },
	entry("a4", "a3", { k: "text", md: "Selesai." }),
	entry("a5", "a4", turn(0.1, false)),
	{ t: "state", chat: CHAT, phase: "idle", credits: 0.1 },
	entry("a6", "a5", turn(0.12, true)),
];

const cases: Record<string, any[]> = {
	"satu giliran": whole,
	"diurungkan, lalu gantinya datang": [...whole, { t: "reset", chat: CHAT, tip: "a1" }, entry("b2", "a1", { k: "undo", what: "both", files: 1 })],
	"dimuat ulang dari kosong": [...whole, { t: "reset", chat: CHAT, tip: null }, entry("z1", null, { k: "user", text: "Lain" }), { t: "snapshot", chat: CHAT, tip: "z1", live: live({ phase: "thinking", thought: "x" }), set, older: true }],
	"entri diulang setelah menyambung lagi": [...whole.slice(0, 11), ...whole.slice(3, 10), { t: "snapshot", chat: CHAT, tip: "a2", live: live({ phase: "tools", text: "sisa" }), set }],
	"pesan chat lain diabaikan": [{ ...whole[3], chat: "lain" }, { t: "ping" }, { t: "account", balance: 1, today: 0, daily: 0 }],
	...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`acak ${n}`, shuffled(n)])),
};

export function build() {
	return Object.entries(cases).map(([name, messages]) => {
		const c = new Cermin(CHAT);
		for (const m of messages) c.apply(readServer(JSON.stringify(m)));
		return {
			name, messages,
			after: {
				entries: c.entries.map(({ e, up, at, v }) => ({ e, up, at, v })), view: c.view().map((x) => [x.e, x.v]), state: c.state, set: c.set,
				open: [...c.open].map(([call, o]) => ({ call, ...o })), text: c.text, thought: c.thought, question: c.question, closed: c.closed?.q ?? null, queue: c.queue,
				jobs: [...c.jobs.values()], agents: [...c.agents.values()], tests: c.tests, stages: Object.fromEntries([...c.stages].map(([k, v]) => [k, [v.stage, v.e ?? null]])),
				notices: c.notices, terminal: c.terminal, older: c.older, ready: c.ready, gaps: c.gaps, tip: c.tip,
			},
		};
	});
}

/** Satu contoh per baris, supaya perubahannya terbaca. */
export const text = () => `[\n${build().map((x) => JSON.stringify(x)).join(",\n")}\n]\n`;

if (import.meta.main) writeFileSync(new URL("cermin.json", import.meta.url), text());
