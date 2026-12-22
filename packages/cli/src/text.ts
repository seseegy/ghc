/** Semua teks yang dibaca pengguna, dalam bahasa Indonesia dan Inggris. Kuncinya sama di kedua bahasa (dijaga tipe). */

import type { Decision, Mode, Reason } from "@griphub-code/core";

export type Lang = "id" | "en";

const id = {
	usage: `GripHub Code (Tahap 0)

  griphub policy check "<perintah>"   periksa apakah perintah diizinkan, ditanyakan, atau ditolak
      --mode <mode>   ask_risky (bawaan), ask_all, plan, script, bypass
      --cwd <folder>  folder proyek (bawaan: folder ini)
      --json          hasil dalam JSON
  griphub -p "<pesan>" --model <id>   sekali jalan (percobaan)
  griphub --version
  griphub --help

  --lang id|en berlaku untuk semua perintah.
  Kunci dibaca dari GRIPHUB_API_KEY, tidak pernah dari argumen.`,
	notYet: "Tampilan chat menyusul di Tahap 1. Untuk sekarang ada `griphub policy check` dan `griphub -p`; lihat `griphub --help`.",
	badOption: (o: string) => `Opsi tidak dikenal: ${o}`,
	needsValue: (o: string) => `Opsi ${o} perlu nilai`,
	badMode: (m: string, all: string) => `Mode "${m}" tidak ada. Pilihannya: ${all}`,
	badFolder: (d: string) => `Folder tidak ditemukan: ${d}`,
	unknownCommand: (c: string) => `Perintah tidak dikenal: ${c}`,
	oneCommand: 'Tulis satu perintah di dalam tanda kutip, misalnya: griphub policy check "git status"',
	keyInArgs: "Kunci tidak boleh ditulis di argumen: argumen terlihat di daftar proses dan riwayat shell. Pakai GRIPHUB_API_KEY.",
	noKey: "Belum ada kunci. Isi GRIPHUB_API_KEY lalu coba lagi.",
	noPrompt: 'Tulis pesannya, misalnya: griphub -p "Halo" --model gpt-5.6-luna',
	noModel: "Sebutkan modelnya dengan --model. Router Pintar menyusul di Tahap 1.",
	unknownModel: (m: string) => `Model "${m}" tidak ada di GripHub.`,
	routerFailed: (m: string) => `Router tidak bisa dibaca: ${m}`,
	blocked: (why: string) => `Ditolak oleh aturan izin GripHub Code: ${why}. Tidak ada orang yang bisa ditanya di mode ini.`,
	denied: (n: number) => `${n} tindakan ditolak.`,
	cost: (credits: string, real: boolean) => (real ? `Biaya ${credits} kredit.` : `Biaya ~${credits} kredit (perkiraan).`),
	costUnknown: "Biaya belum diketahui.",
	decision: { allow: "Diizinkan", ask: "Ditanyakan", deny: "Ditolak" } satisfies Record<Decision, string>,
	mode: { plan: "Rencana", ask_all: "Tanya semua", ask_risky: "Yang berisiko", bypass: "Bypass semua", script: "Skrip" } satisfies Record<Mode, string>,
	always: "Bisa disetujui untuk seterusnya sebagai",
	neverAlways: "Harus ditanyakan setiap kali.",
	checkpoint: "Mengubah proyek, jadi butuh titik simpan lebih dulu (fiturnya menyusul di Tahap 1).",
	redact: "Baris dari berkas rahasia disaring dari hasilnya.",
	forbidden: "Dilarang oleh aturanmu.",
	changesFiles: "mengubah berkas",
	reason: {
		runs_project: "menjalankan kode milik proyek",
		runs_script: "menjalankan skrip",
		runs_inline: "menjalankan kode yang ditulis di perintah",
		runs_stdin: "menjalankan kode dari masukan",
		deletes: "menghapus berkas",
		discards: "membuang perubahan atau riwayat",
		installs: "memasang paket",
		remote_code: "menjalankan kode dari internet",
		publishes: "memublikasikan ke luar",
		infra: "mengubah infrastruktur atau container",
		database: "bisa mengubah database",
		system: "mengubah sistem atau memakai hak istimewa",
		processes: "menghentikan atau mengubah proses lain",
		outside_write: "menulis di luar folder proyek",
		self_running: "mengubah berkas yang nanti berjalan sendiri",
		secret_read: "membaca berkas rahasia",
		secret_write: "mengubah berkas rahasia",
		secret_env: "menampilkan variabel rahasia",
		secret_search: "mencari di berkas rahasia",
		network: "menghubungi jaringan",
		upload: "mengirim data keluar",
		unknown_command: "perintah tidak dikenal",
		unknown_option: "opsi tidak dikenal",
		dynamic_command: "perintahnya baru diketahui saat dijalankan",
		dynamic_path: "berkasnya baru diketahui saat dijalankan",
		env_override: "mengganti variabel yang bisa menjalankan kode",
		git_config: "mengubah setelan git yang bisa menjalankan kode",
		unparseable: "tidak bisa diurai penuh",
		unknown_tool: "alat tidak dikenal",
	} satisfies Record<Reason, string>,
};

type Text = typeof id;

const en: Text = {
	usage: `GripHub Code (stage 0)

  griphub policy check "<command>"    show whether a command is allowed, asked about, or denied
      --mode <mode>   ask_risky (default), ask_all, plan, script, bypass
      --cwd <folder>  project folder (default: this folder)
      --json          print JSON
  griphub -p "<message>" --model <id> run once (experimental)
  griphub --version
  griphub --help

  --lang id|en works with every command.
  The key is read from GRIPHUB_API_KEY, never from arguments.`,
	notYet: "The chat screen arrives in stage 1. For now there are `griphub policy check` and `griphub -p`; see `griphub --help`.",
	badOption: (o) => `Unknown option: ${o}`,
	needsValue: (o) => `Option ${o} needs a value`,
	badMode: (m, all) => `There is no mode "${m}". Choose from: ${all}`,
	badFolder: (d) => `Folder not found: ${d}`,
	unknownCommand: (c) => `Unknown command: ${c}`,
	oneCommand: 'Write one command inside quotes, for example: griphub policy check "git status"',
	keyInArgs: "Do not put the key in arguments: they show up in the process list and shell history. Use GRIPHUB_API_KEY.",
	noKey: "There is no key yet. Set GRIPHUB_API_KEY and try again.",
	noPrompt: 'Write the message, for example: griphub -p "Hello" --model gpt-5.6-luna',
	noModel: "Name the model with --model. The smart router arrives in stage 1.",
	unknownModel: (m) => `GripHub has no model "${m}".`,
	routerFailed: (m) => `Could not read the router: ${m}`,
	blocked: (why) => `Denied by GripHub Code's permission rules: ${why}. Nobody can be asked in this mode.`,
	denied: (n) => `${n} action(s) denied.`,
	cost: (credits, real) => (real ? `Cost ${credits} credits.` : `Cost ~${credits} credits (estimate).`),
	costUnknown: "Cost not known yet.",
	decision: { allow: "Allowed", ask: "Asks first", deny: "Denied" },
	mode: { plan: "Plan", ask_all: "Ask for everything", ask_risky: "Ask when risky", bypass: "Bypass all", script: "Script" },
	always: "Can be approved for good as",
	neverAlways: "Has to be asked every time.",
	checkpoint: "Changes the project, so it needs a checkpoint first (that feature arrives in stage 1).",
	redact: "Lines from secret files are filtered out of the result.",
	forbidden: "Forbidden by your rule.",
	changesFiles: "changes files",
	reason: {
		runs_project: "runs the project's own code",
		runs_script: "runs a script",
		runs_inline: "runs code written in the command",
		runs_stdin: "runs code from its input",
		deletes: "deletes files",
		discards: "discards changes or history",
		installs: "installs packages",
		remote_code: "runs code from the internet",
		publishes: "publishes outside",
		infra: "changes infrastructure or containers",
		database: "may change a database",
		system: "changes the system or uses elevated rights",
		processes: "stops or changes other processes",
		outside_write: "writes outside the project folder",
		self_running: "changes a file that later runs by itself",
		secret_read: "reads a secret file",
		secret_write: "changes a secret file",
		secret_env: "shows secret variables",
		secret_search: "searches inside secret files",
		network: "contacts the network",
		upload: "sends data out",
		unknown_command: "unknown command",
		unknown_option: "unknown option",
		dynamic_command: "the command is only known when it runs",
		dynamic_path: "the file is only known when it runs",
		env_override: "overrides a variable that can run code",
		git_config: "changes a git setting that can run code",
		unparseable: "cannot be fully parsed",
		unknown_tool: "unknown tool",
	},
};

export const TEXT: Record<Lang, Text> = { id, en };
