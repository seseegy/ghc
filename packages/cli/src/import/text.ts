/** Teks `griphub import opencode`, Indonesia dan Inggris. */

import type { Lang } from "../text.ts";

const id = {
	usage: `Impor chat dari OpenCode ke GripHub Code

  griphub import opencode                    pilih sesi dari daftar OpenCode
  griphub import opencode <id>               impor sesi dengan id OpenCode
  griphub import opencode --file <berkas>    impor dari hasil \`opencode session export\` (JSON)
  griphub import opencode --file -           baca JSON dari masukan standar

Pilihan
  --cwd <folder>               folder proyek tujuan (bawaan: folder sesi OpenCode)
  --last <n>                   hanya ambil N pesan percakapan terakhir
  --no-reasoning               buang blok berpikir
  --max-tool-output <kb>       pangkas satu hasil tool menjadi paling banyak <kb> KB
  --dry-run                    tampilkan ringkasan tanpa menulis chat
  --json                       ringkasan satu baris JSON, untuk skrip
  --lang id|en                 bahasa

Jalankan ini di terminal untuk memilih sesi, atau sebutkan id/--file untuk skrip.
Jangan memakai \`--sanitize\` saat export: isinya sudah diredaksi sehingga tidak berguna.
Chat yang sudah diimpor tidak ditimpa; hapus dulu chat lama lewat /resume bila ingin mengimpor ulang.`,
	listTitle: "Sesi OpenCode:",
	listEmpty: "Tidak ada sesi OpenCode.",
	listPick: "Pilih nomor sesi (kosong = batal): ",
	untitled: "(tanpa judul)",
	listBad: (value: string) => `Nomor sesi tidak valid: ${value}`,
	cancelled: "Dibatalkan.",
	missing: "Perintah `opencode` tidak ditemukan. Pasang OpenCode, atau jalankan `opencode session export <id> > sesi.json` lalu: griphub import opencode --file sesi.json",
	listFailed: (detail: string) => `Gagal membaca daftar sesi OpenCode: ${detail}`,
	exportFailed: (detail: string) => `Gagal mengekspor sesi OpenCode: ${detail}`,
	invalidJson: (detail: string) => `Berkas bukan JSON yang valid: ${detail}`,
	fileMissing: (path: string) => `Berkas tidak ditemukan: ${path}`,
	fileRead: (path: string, detail: string) => `Berkas tidak bisa dibaca: ${path} (${detail})`,
	invalid: "Ini bukan hasil `opencode session export` yang dikenali.",
	sanitized: "Export ini memakai --sanitize, jadi isinya sudah diredaksi. Export ulang tanpa --sanitize.",
	empty: "Sesi OpenCode ini tidak punya percakapan untuk diimpor.",
	old: "Ini hasil export OpenCode 1, yang bentuknya lain. Buka sesinya di OpenCode 2, lalu export lagi dengan `opencode session export <id>`.",
	exists: (path: string) => `Sesi ini sudah pernah diimpor dan tidak ditimpa: ${path}`,
	needsSource: "Sebutkan id sesi atau --file, atau jalankan di terminal untuk memilih dari daftar.",
	badOption: (option: string) => `Pilihan "${option}" tidak dikenal. Lihat: griphub import opencode --help`,
	needsValue: (option: string) => `Pilihan ${option} perlu nilai.`,
	badLast: "--last harus berupa angka bulat lebih dari nol.",
	badMax: "--max-tool-output harus berupa angka lebih dari nol (dalam KB).",
	badCwd: (path: string) => `Folder "${path}" tidak ada atau bukan folder.`,
	sourceConflict: "Pilih salah satu: id sesi atau --file, bukan keduanya.",
	imported: (title: string | null) => (title ? `Chat OpenCode diimpor: ${title}` : "Chat OpenCode diimpor"),
	statsLine: (s: { userMessages: number; assistantMessages: number; toolCalls: number; entries: number }) => `${s.userMessages} pesan pengguna, ${s.assistantMessages} jawaban, ${s.toolCalls} panggilan tool, ${s.entries} entri`,
	adjustments: (parts: string[]) => (parts.length ? `Penyesuaian: ${parts.join(", ")}` : ""),
	part: {
		reasoning: (n: number) => `${n} blok berpikir dibuang`,
		truncated: (n: number) => `${n} hasil tool dipangkas`,
		synthesized: (n: number) => `${n} hasil tool dilengkapi`,
		compactionSummary: (n: number) => `${n} ringkasan compaction dijadikan catatan`,
		skipped: (n: number) => `${n} bagian dilewati`,
	},
	savedAt: (path: string) => `Disimpan di: ${path}`,
	dryRun: "Hanya pemeriksaan (--dry-run). Tidak ada yang ditulis.",
	wouldSave: (path: string) => `Akan disimpan di: ${path}`,
	existsWarning: (path: string) => `Sudah ada dan tidak akan ditimpa: ${path}`,
	cwdFallback: (from: string, to: string) => `Folder asal ${from} tidak ada di mesin ini; dipakai ${to}.`,
	secretWarning: (n: number, kinds: string) => `Peringatan: ada ${n} rahasia di chat ini (${kinds}). Isinya tetap lokal sampai chat dilanjutkan.`,
	openHint: "Buka dengan: griphub -r",
};

type Kata = typeof id;

const en: Kata = {
	usage: `Import chats from OpenCode into GripHub Code

  griphub import opencode                    choose a session from OpenCode's list
  griphub import opencode <id>               import a session by OpenCode id
  griphub import opencode --file <file>      import an \`opencode session export\` JSON file
  griphub import opencode --file -           read the JSON from standard input

Options
  --cwd <folder>               target project folder (default: the OpenCode session's folder)
  --last <n>                   keep only the last N conversation messages
  --no-reasoning               drop reasoning blocks
  --max-tool-output <kb>       cap one tool result at <kb> KB
  --dry-run                    show a summary without writing a chat
  --json                       one-line JSON summary, for scripts
  --lang id|en                 language

Run it in a terminal to choose a session, or pass an id/--file for scripts.
Do not use \`--sanitize\` when exporting: the content is redacted and cannot be imported faithfully.
An existing imported chat is never overwritten; delete the old chat in /resume before importing again.`,
	listTitle: "OpenCode sessions:",
	listEmpty: "There are no OpenCode sessions.",
	listPick: "Pick a session number (empty = cancel): ",
	untitled: "(untitled)",
	listBad: (value: string) => `Invalid session number: ${value}`,
	cancelled: "Cancelled.",
	missing: "The `opencode` command was not found. Install OpenCode, or run `opencode session export <id> > session.json` and then: griphub import opencode --file session.json",
	listFailed: (detail: string) => `Could not read the OpenCode session list: ${detail}`,
	exportFailed: (detail: string) => `Could not export the OpenCode session: ${detail}`,
	invalidJson: (detail: string) => `The file is not valid JSON: ${detail}`,
	fileMissing: (path: string) => `File not found: ${path}`,
	fileRead: (path: string, detail: string) => `Could not read the file: ${path} (${detail})`,
	invalid: "This is not a recognised `opencode session export` file.",
	sanitized: "This export used --sanitize, so its content is redacted. Export again without --sanitize.",
	empty: "This OpenCode session has no conversation to import.",
	old: "This export comes from OpenCode 1, which has a different shape. Open the session in OpenCode 2, then export it again with `opencode session export <id>`.",
	exists: (path: string) => `This session was already imported and was not overwritten: ${path}`,
	needsSource: "Pass a session id or --file, or run it in a terminal to choose from the list.",
	badOption: (option: string) => `Unknown option "${option}". See: griphub import opencode --help`,
	needsValue: (option: string) => `Option ${option} needs a value.`,
	badLast: "--last must be a whole number above zero.",
	badMax: "--max-tool-output must be a number above zero (in KB).",
	badCwd: (path: string) => `Folder "${path}" does not exist or is not a directory.`,
	sourceConflict: "Choose either a session id or --file, not both.",
	imported: (title: string | null) => (title ? `Imported OpenCode chat: ${title}` : "Imported OpenCode chat"),
	statsLine: (s: { userMessages: number; assistantMessages: number; toolCalls: number; entries: number }) => `${s.userMessages} user messages, ${s.assistantMessages} replies, ${s.toolCalls} tool calls, ${s.entries} entries`,
	adjustments: (parts: string[]) => (parts.length ? `Adjusted: ${parts.join(", ")}` : ""),
	part: {
		reasoning: (n: number) => `${n} reasoning blocks dropped`,
		truncated: (n: number) => `${n} tool results truncated`,
		synthesized: (n: number) => `${n} tool results filled in`,
		compactionSummary: (n: number) => `${n} compaction summaries kept as notes`,
		skipped: (n: number) => `${n} parts skipped`,
	},
	savedAt: (path: string) => `Saved at: ${path}`,
	dryRun: "Check only (--dry-run). Nothing was written.",
	wouldSave: (path: string) => `Would save at: ${path}`,
	existsWarning: (path: string) => `Already exists and will not be overwritten: ${path}`,
	cwdFallback: (from: string, to: string) => `The source folder ${from} does not exist on this machine; using ${to}.`,
	secretWarning: (n: number, kinds: string) => `Warning: this chat contains ${n} secrets (${kinds}). It stays local until the chat continues.`,
	openHint: "Open with: griphub -r",
};

export const IMPORT_TEXT: Record<Lang, Kata> = { id, en };
