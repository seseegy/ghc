/**
 * Router tiruan untuk mencoba `griphub` dengan tangan:
 *   node test/fixtures/demo.ts 4010
 *   MOCK_ORIGIN=http://127.0.0.1:4010 node --import ./test/fixtures/redirect-router.mjs packages/cli/bin/griphub.js
 * Kuncinya: mock-key-0000-bukan-kunci-asli
 */

import { ERR, MockRouter } from "./mock-router.ts";
import { type Script, scripted } from "./scenario.ts";

const t = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
let busy = 0;
export const DEMO: Script[] = [
	[
		/validasi/i,
		[
			{ text: "Saya cek dulu form dan aturan validasi yang sudah ada.", tools: [t("todo", { steps: [{ text: "Baca form", state: "active" }, { text: "Tambah validasi", state: "todo" }, { text: "Jalankan tes", state: "todo" }] }), t("read", { path: "src/form.js" }), t("read", { path: "src/util.js" }), t("grep", { pattern: "validate" })], paceMs: 60 },
			{ tools: [t("todo", { steps: [{ text: "Baca form", state: "done" }, { text: "Tambah validasi", state: "active" }, { text: "Jalankan tes", state: "todo" }] }), t("edit", { path: "src/form.js", edits: [{ oldText: "return email.length > 0;", newText: "return isEmail(email);" }] }), t("write", { path: "src/email.js", content: "export const isEmail = (s) => /^\\S+@\\S+$/.test(s);\n" })] },
			{ text: "Sekarang tesnya.", tools: [t("todo", { steps: [{ text: "Baca form", state: "done" }, { text: "Tambah validasi", state: "done" }, { text: "Jalankan tes", state: "active" }] }), t("bash", { command: "sleep 2; node --test" })] },
			{ text: "Untuk memvalidasi input form, saya butuh paket zod.", tool: t("bash", { command: "npm install zod" }) },
			{ text: "Validasi email sudah ditambahkan di `src/form.js`:\n\n- **isEmail** ada di `src/email.js`\n- Pesan error muncul di bawah kolom\n\n```js\nif (!isEmail(email)) throw new Error(\"Email tidak sah\");\n```", paceMs: 40 },
		],
	],
	[/rencana|plan/i, [{ text: "Saya baca dulu.", tool: t("read", { path: "src/form.js" }) }, { tool: t("present_plan", { plan: "1. Tambah `isEmail` di `src/email.js`\n2. Pakai di `src/form.js`\n3. Jalankan tes" }) }, { text: "Baik, rencananya selesai dijalankan." }]],
	[/lambat/i, [{ text: "Jawaban yang lama datangnya.", delayMs: 14_000 }]],
	[/penuh/i, [{ error: ERR.outOfQuota }]],
	[/ramai/i, [() => (busy++ < 2 ? { error: ERR.rateLimit } : { text: "Akhirnya masuk." })]],
	[/habis/i, [{ error: ERR.noCredits }]],
	[/putar/i, [{ tool: t("bash", { command: "cat src/form.js" }) }]],
	[/panjang/i, [{ text: Array.from({ length: 60 }, (_, i) => `Baris ke-${i + 1} dari jawaban yang panjang.`).join("\n\n"), paceMs: 5 }]],
	[/hapus/i, [{ text: "Folder lama tidak dipakai lagi.", tool: t("bash", { command: "rm -rf src/lama && echo selesai" }) }, { text: "Sudah." }]],
];

if (process.argv[1] === import.meta.filename) {
	const port = Number(process.argv[2] ?? 4010);
	const mock = new MockRouter({ balance: Number(process.env.BALANCE ?? 1250), reply: scripted(DEMO), messages: process.env.MESSAGES ? JSON.parse(process.env.MESSAGES) : [] });
	await mock.start(port);
	console.log(mock.origin);
}
