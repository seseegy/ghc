/** Teks `griphub backup` dan `griphub restore`, Indonesia dan Inggris. */

const id = {
	usage: `Cadangkan dan pulihkan chat, ingatan, dan setelan

  griphub backup [berkas]              simpan ke satu berkas (bawaan: folder home)
  griphub backup --github              simpan ke repo GitHub privat, selalu terenkripsi
  griphub backup --github --daily      sama, lalu ulangi setiap hari lewat griphub server
  griphub backup --github --daily=off  hentikan cadangan harian
  griphub backup --to <akun>@<server>  pindahkan ke mesin lain lewat SSH
  griphub restore <berkas>             gabungkan isi cadangan ke mesin ini
  griphub restore --last               pakai simpanan otomatis sebelum griphub update
  griphub restore --github             ambil dari repo GitHub

Saat mencadangkan
  --encrypt            enkripsi dengan passphrase
  --with-keys          kunci API dan token MCP ikut; berkasnya selalu terenkripsi
  --with-checkpoints   titik simpan undo ikut; berkasnya selalu terenkripsi
  --mask               samarkan rahasia di chat tanpa bertanya
  --repo <pemilik>/<nama>   repo GitHub (bawaan: griphub-backup)

Saat memulihkan
  --dry-run            tampilkan yang akan berubah tanpa menulis apa pun
  --map <lama>=<baru>  folder proyek yang letaknya berbeda di mesin ini, bisa diulang

  --ya                 tanpa pertanyaan: yang sudah ada di mesin ini dipertahankan

Chat, ingatan, dan setelan yang sudah ada tidak pernah ditimpa tanpa ditanya. Kunci SSH, daftar HP, skill, log, dan cache
tidak ikut. Untuk skrip, passphrase dibaca dari GRIPHUB_BACKUP_PASSPHRASE.`,
	collecting: "Mengumpulkan chat, ingatan, dan setelan…",
	empty: "Belum ada chat, ingatan, atau setelan untuk dicadangkan.",
	secrets: (n: number, kinds: string) => `Ada ${n} rahasia di dalam chat atau ingatan (${kinds}).`,
	secretsAsk: "[s] samarkan  [e] enkripsi berkasnya  [b] batal: ",
	secretsChoose: "Pilih salah satu: --mask untuk menyamarkannya, atau --encrypt untuk mengenkripsi berkasnya.",
	cancelled: "Dibatalkan. Tidak ada yang ditulis.",
	newPassphrase: "Passphrase baru (paling sedikit 12 huruf): ",
	again: "Ketik sekali lagi: ",
	passphrase: "Passphrase cadangan: ",
	short: "Passphrase itu terlalu pendek. Pakai paling sedikit 12 huruf, misalnya empat kata acak.",
	differs: "Keduanya tidak sama.",
	needPassphrase: "Cadangan ini perlu passphrase. Jalankan di terminal, atau isi GRIPHUB_BACKUP_PASSPHRASE.",
	forgotten: "Passphrase yang hilang tidak bisa diganti, dan cadangannya tidak bisa dibuka tanpa itu. Simpan di pengelola kata sandi.",
	writing: "Menulis cadangan…",
	made: (file: string, size: string) => `Cadangan dibuat: ${file} (${size})`,
	holds: (chats: number, facts: number, checkpoints: boolean) => `${chats} chat, ${facts} fakta di ingatan, dan setelan${checkpoints ? ", dengan titik simpan undo" : ""}.`,
	keysOut: "Kunci API dan token MCP tidak ikut.",
	keysIn: "Kunci API dan token MCP ikut, terenkripsi.",
	masked: (n: number) => `${n} rahasia diganti penanda.`,
	how: (file: string) => `Pulihkan dengan: griphub restore ${file}`,
	exists: (file: string) => `Berkas itu sudah ada, dan tidak ditimpa: ${file}`,
	failed: (why: string) => `Cadangan gagal: ${why}`,
	problem: {
		damaged: "Berkas itu rusak, terpotong, atau bukan cadangan GripHub Code. Tidak ada yang ditulis.",
		newer: (v: string) => `Cadangan ini dibuat griphub yang lebih baru${v ? ` (${v})` : ""}. Jalankan griphub update dulu. Tidak ada yang ditulis.`,
		passphrase: "Passphrase salah. Tidak ada yang ditulis.",
		changing: "Datanya terus berubah selagi dibaca. Tutup chat yang sedang bekerja, lalu ulangi.",
		too_large: "Ada satu berkas lebih dari 1 GB, jadi tidak bisa dicadangkan.",
		missing: (file: string) => `Berkas tidak ditemukan: ${file}`,
	},
	restore: {
		checking: "Memeriksa cadangan…",
		noLast: "Belum ada simpanan otomatis. Simpanan dibuat setiap kali griphub update memasang versi baru.",
		from: (date: string, version: string) => `Cadangan dari ${date}, griphub ${version}`,
		chats: (n: number) => `${n} chat ditambahkan`,
		same: (n: number) => `${n} chat sudah ada di sini, dilewati`,
		broken: (n: number) => `${n} chat di sini tidak bisa dibaca, diganti dari cadangan`,
		facts: (n: number) => `${n} fakta ditambahkan ke ingatan`,
		kinds: (n: number) => `${n} subagent buatan sendiri ditambahkan`,
		checkpoints: (n: number) => `${n} berkas titik simpan ditambahkan`,
		keys: (names: string) => `kunci ditambahkan: ${names}`,
		endpoint: (url: string) => `isi chat akan dikirim ke endpoint dari cadangan: ${url}`,
		servers: "Server MCP yang ditambahkan (bisa menjalankan program di mesin ini):",
		store: (name: string, n: number, repair: boolean) => `${STORE_ID[name] ?? name}: ${repair ? "yang di sini tidak bisa dibaca, diganti dari cadangan" : `${n} ditambahkan`}`,
		moved: (from: string, to: string) => `${from} → ${to}`,
		folders: "Folder proyek yang dipetakan:",
		folderAsk: (folder: string) => `Folder ${folder} tidak ada di mesin ini. Letaknya sekarang (Enter = biarkan): `,
		folderBad: (folder: string) => `Folder itu tidak ditemukan: ${folder}`,
		folderLeft: (n: number) => `${n} folder proyek tidak ada di mesin ini. Chat-nya tetap dipulihkan dengan letak lama; pakai --map <lama>=<baru> untuk memindahkannya.`,
		conflicts: (n: number) => `${n} hal berbeda antara mesin ini dan cadangan.`,
		conflictAsk: "[d] pertahankan yang di sini  [c] pakai cadangan  [s] pilih satu per satu: ",
		oneAsk: "  [d] yang di sini  [c] cadangan: ",
		conflict: (kind: string, label: string, local: string, backup: string) =>
			kind === "chat" ? `chat "${label}": cadangan punya ${backup} pesan lebih banyak`
			: kind === "key" ? `${label}: kuncinya berbeda`
			: kind === "newer" ? `${STORE_ID[label] ?? label}: yang di sini ditulis griphub yang lebih baru`
			: `${kind === "mcp" ? "server MCP" : "setelan"} ${label}: di sini ${local}, di cadangan ${backup}`,
		kept: (n: number) => `${n} hal yang berbeda dibiarkan seperti yang ada di mesin ini.`,
		nothing: "Semuanya sudah ada di sini. Tidak ada yang perlu ditulis.",
		dry: "Hanya pemeriksaan (--dry-run). Tidak ada yang ditulis.",
		confirm: "Pulihkan sekarang? [y/N] ",
		needYes: "Tambahkan --ya untuk memulihkan tanpa terminal, atau --dry-run untuk melihat isinya saja.",
		writing: "Memulihkan…",
		done: "Cadangan dipulihkan.",
		aside: (dir: string) => `Isi lama yang diganti disimpan di ${dir}`,
		login: "Belum ada kunci API di mesin ini. Jalankan griphub login.",
		variables: (names: string) => `Token MCP tidak ikut di cadangan. Isi variabel ini sebelum memakai servernya: ${names}`,
		noteFrom: (date: string) => `mesin lain (cadangan ${date})`,
		noteTo: "GripHub Code di mesin ini",
	},
	snapshot: {
		made: (size: string) => `Chat dan setelan disimpan dulu (${size}). Bila versi baru bermasalah: griphub restore --last`,
		failed: (why: string) => `Simpanan sebelum pembaruan gagal dibuat (${why}). Pembaruan tetap dilanjutkan; chat dan setelan tidak disentuh.`,
	},
	github: {
		noRepo: "Repo cadangan belum diketahui. Masuk dengan gh auth login, atau sebutkan: --repo <pemilik>/griphub-backup",
		public: (repo: string) => `Repo ${repo} bersifat publik. Cadangan hanya dikirim ke repo privat.`,
		createAsk: (repo: string) => `Repo ${repo} belum ada. Buat sebagai repo privat di akun GitHub kamu? [y/N] `,
		createFirst: (repo: string) => `Repo ${repo} belum ada atau tidak bisa dibuka. Buat dulu sebagai repo privat, atau jalankan perintah ini di terminal.`,
		created: (repo: string) => `Repo privat ${repo} dibuat.`,
		unsureAsk: "Tidak bisa memastikan repo itu privat (perlu gh). Isinya tetap terenkripsi. Lanjut? [y/N] ",
		unsure: "Tidak bisa memastikan repo itu privat. Pasang gh dan jalankan gh auth login, atau jalankan perintah ini di terminal.",
		notOurs: (repo: string) => `Repo ${repo} berisi hal lain. Pakai repo kosong khusus untuk cadangan, supaya tidak ada yang hilang.`,
		fetching: (repo: string) => `Membuka ${repo}…`,
		pushing: "Mengirim ke GitHub…",
		pushed: (repo: string, size: string) => `Cadangan terenkripsi dikirim ke ${repo} (${size}).`,
		keeps: "Tujuh cadangan terakhir dari setiap mesin disimpan.",
		busy: "Mesin lain terus mengirim ke repo yang sama. Coba lagi sebentar lagi.",
		none: "Belum ada cadangan di repo itu.",
		pick: "Nomor cadangan (Enter = terbaru): ",
		daily: "Cadangan harian menyala. Passphrase-nya disimpan di mesin ini, hanya bisa dibaca akunmu.",
		dailyOff: "Cadangan harian dimatikan, dan passphrase-nya dihapus dari mesin ini.",
		dailyWasOff: "Cadangan harian memang belum menyala.",
		noService: "griphub server sedang tidak jalan di mesin ini. Jadwalnya mulai setelah layanan itu menyala: griphub server",
		same: "Tidak ada yang berubah sejak cadangan terakhir.",
	},
	to: {
		bad: "Tulis tujuannya seperti ini: --to akun@alamat atau --to akun@alamat:port",
		reaching: (label: string) => `Menghubungi ${label}…`,
		unreachable: (label: string) => `${label} tidak bisa dihubungi lewat SSH.`,
		installAsk: (label: string) => `GripHub Code belum ada di ${label}. Pasang versi terbaru di sana? [y/N] `,
		installFirst: (label: string, line: string) => `GripHub Code belum ada di ${label}. Pasang dulu di sana: ${line}`,
		installFailed: (label: string) => `Pemasangan di ${label} gagal. Tidak ada yang dikirim.`,
		old: (label: string, v: string) => `${label} memakai griphub ${v}, yang belum bisa memulihkan cadangan. Jalankan griphub update di sana dulu.`,
		confirm: (label: string, chats: number, facts: number, keys: boolean) => `Kirim ${chats} chat, ${facts} fakta, dan setelan${keys ? ", dengan kunci API dan token MCP," : ""} ke ${label}, lalu pulihkan di sana? [y/N] `,
		sending: (label: string) => `Mengirim ke ${label}…`,
		done: (label: string) => `Selesai. Data mesin ini sudah ada di ${label}; yang di sini tidak berubah.`,
		failed: (label: string) => `Pemulihan di ${label} gagal. Data di mesin ini tidak berubah.`,
	},
};

const STORE_ID: Record<string, string> = { "settings.json": "setelan", "permissions.json": "izin tersimpan", "trust.json": "kepercayaan folder", "mcp.json": "server MCP", "mcp-allowed.json": "izin tool MCP", "tests.json": "izin perintah tes", "chats.json": "nama dan sematan chat" };
const STORE_EN: Record<string, string> = { "settings.json": "settings", "permissions.json": "saved permissions", "trust.json": "folder trust", "mcp.json": "MCP servers", "mcp-allowed.json": "MCP tool permissions", "tests.json": "test command permissions", "chats.json": "chat names and pins" };

type Loose<T> = T extends (...a: infer A) => string ? (...a: A) => string : T extends string ? string : { [K in keyof T]: Loose<T[K]> };
export type BackupText = Loose<typeof id>;

const en: BackupText = {
	usage: `Back up and restore chats, memory, and settings

  griphub backup [file]                save to one file (default: home folder)
  griphub backup --github              save to a private GitHub repo, always encrypted
  griphub backup --github --daily      same, then repeat every day through griphub server
  griphub backup --github --daily=off  stop the daily backup
  griphub backup --to <user>@<server>  move to another machine over SSH
  griphub restore <file>               merge a backup into this machine
  griphub restore --last               use the automatic copy made before griphub update
  griphub restore --github             fetch it from the GitHub repo

When backing up
  --encrypt            encrypt with a passphrase
  --with-keys          include API keys and MCP tokens; the file is always encrypted
  --with-checkpoints   include undo checkpoints; the file is always encrypted
  --mask               mask secrets in chats without asking
  --repo <owner>/<name>     GitHub repo (default: griphub-backup)

When restoring
  --dry-run            show what would change without writing anything
  --map <old>=<new>    project folder that lives elsewhere on this machine, repeatable

  --yes                no questions: what this machine already has is kept

Existing chats, memory, and settings are never overwritten without asking. SSH keys, paired phones, skills, logs, and
caches are not included. For scripts, the passphrase is read from GRIPHUB_BACKUP_PASSPHRASE.`,
	collecting: "Collecting chats, memory, and settings…",
	empty: "There are no chats, memory, or settings to back up yet.",
	secrets: (n, kinds) => `Found ${n} secret(s) in chats or memory (${kinds}).`,
	secretsAsk: "[m] mask them  [e] encrypt the file  [c] cancel: ",
	secretsChoose: "Choose one: --mask to mask them, or --encrypt to encrypt the file.",
	cancelled: "Cancelled. Nothing was written.",
	newPassphrase: "New passphrase (at least 12 characters): ",
	again: "Type it once more: ",
	passphrase: "Backup passphrase: ",
	short: "That passphrase is too short. Use at least 12 characters, for example four random words.",
	differs: "They do not match.",
	needPassphrase: "This backup needs a passphrase. Run it in a terminal, or set GRIPHUB_BACKUP_PASSPHRASE.",
	forgotten: "A lost passphrase cannot be replaced, and the backup cannot be opened without it. Keep it in a password manager.",
	writing: "Writing the backup…",
	made: (file, size) => `Backup created: ${file} (${size})`,
	holds: (chats, facts, checkpoints) => `${chats} chat(s), ${facts} memory fact(s), and settings${checkpoints ? ", with undo checkpoints" : ""}.`,
	keysOut: "API keys and MCP tokens are not included.",
	keysIn: "API keys and MCP tokens are included, encrypted.",
	masked: (n) => `${n} secret(s) replaced with a marker.`,
	how: (file) => `Restore with: griphub restore ${file}`,
	exists: (file) => `That file already exists and is not overwritten: ${file}`,
	failed: (why) => `Backup failed: ${why}`,
	problem: {
		damaged: "That file is damaged, cut short, or not a GripHub Code backup. Nothing was written.",
		newer: (v) => `This backup was made by a newer griphub${v ? ` (${v})` : ""}. Run griphub update first. Nothing was written.`,
		passphrase: "Wrong passphrase. Nothing was written.",
		changing: "The data keeps changing while it is being read. Close the chat that is working, then try again.",
		too_large: "One file is larger than 1 GB, so it cannot be backed up.",
		missing: (file) => `File not found: ${file}`,
	},
	restore: {
		checking: "Checking the backup…",
		noLast: "There is no automatic copy yet. One is made every time griphub update installs a new version.",
		from: (date, version) => `Backup from ${date}, griphub ${version}`,
		chats: (n) => `${n} chat(s) added`,
		same: (n) => `${n} chat(s) already here, skipped`,
		broken: (n) => `${n} chat(s) here cannot be read, replaced from the backup`,
		facts: (n) => `${n} fact(s) added to memory`,
		kinds: (n) => `${n} subagent(s) of your own added`,
		checkpoints: (n) => `${n} checkpoint file(s) added`,
		keys: (names) => `keys added: ${names}`,
		endpoint: (url) => `chats will be sent to the endpoint from the backup: ${url}`,
		servers: "MCP servers being added (they can run programs on this machine):",
		store: (name, n, repair) => `${STORE_EN[name] ?? name}: ${repair ? "the one here cannot be read, replaced from the backup" : `${n} added`}`,
		moved: (from, to) => `${from} → ${to}`,
		folders: "Project folders being mapped:",
		folderAsk: (folder) => `Folder ${folder} does not exist on this machine. Where is it now (Enter = leave it): `,
		folderBad: (folder) => `Folder not found: ${folder}`,
		folderLeft: (n) => `${n} project folder(s) do not exist on this machine. Their chats are still restored with the old location; use --map <old>=<new> to move them.`,
		conflicts: (n) => `${n} thing(s) differ between this machine and the backup.`,
		conflictAsk: "[h] keep what is here  [b] use the backup  [o] choose one by one: ",
		oneAsk: "  [h] what is here  [b] backup: ",
		conflict: (kind, label, local, backup) =>
			kind === "chat" ? `chat "${label}": the backup has ${backup} more message(s)`
			: kind === "key" ? `${label}: the key is different`
			: kind === "newer" ? `${STORE_EN[label] ?? label}: the one here was written by a newer griphub`
			: `${kind === "mcp" ? "MCP server" : "setting"} ${label}: here ${local}, in the backup ${backup}`,
		kept: (n) => `${n} difference(s) left as they are on this machine.`,
		nothing: "Everything is already here. Nothing needs to be written.",
		dry: "Check only (--dry-run). Nothing was written.",
		confirm: "Restore now? [y/N] ",
		needYes: "Add --yes to restore without a terminal, or --dry-run to only see what is inside.",
		writing: "Restoring…",
		done: "Backup restored.",
		aside: (dir) => `The replaced content was kept in ${dir}`,
		login: "This machine has no API key yet. Run griphub login.",
		variables: (names) => `MCP tokens are not in the backup. Set these variables before using the servers: ${names}`,
		noteFrom: (date) => `another machine (backup from ${date})`,
		noteTo: "GripHub Code on this machine",
	},
	snapshot: {
		made: (size) => `Chats and settings were saved first (${size}). If the new version misbehaves: griphub restore --last`,
		failed: (why) => `The copy before updating could not be made (${why}). The update continues; chats and settings are not touched.`,
	},
	github: {
		noRepo: "The backup repo is not known yet. Sign in with gh auth login, or name it: --repo <owner>/griphub-backup",
		public: (repo) => `Repo ${repo} is public. Backups only go to a private repo.`,
		createAsk: (repo) => `Repo ${repo} does not exist. Create it as a private repo in your GitHub account? [y/N] `,
		createFirst: (repo) => `Repo ${repo} does not exist or cannot be opened. Create it as a private repo first, or run this in a terminal.`,
		created: (repo) => `Private repo ${repo} created.`,
		unsureAsk: "Cannot confirm that the repo is private (needs gh). The content is encrypted either way. Continue? [y/N] ",
		unsure: "Cannot confirm that the repo is private. Install gh and run gh auth login, or run this in a terminal.",
		notOurs: (repo) => `Repo ${repo} holds something else. Use an empty repo just for backups, so nothing gets lost.`,
		fetching: (repo) => `Opening ${repo}…`,
		pushing: "Sending to GitHub…",
		pushed: (repo, size) => `Encrypted backup sent to ${repo} (${size}).`,
		keeps: "The last seven backups from each machine are kept.",
		busy: "Another machine keeps sending to the same repo. Try again in a moment.",
		none: "There is no backup in that repo yet.",
		pick: "Backup number (Enter = latest): ",
		daily: "Daily backup is on. The passphrase is kept on this machine, readable only by your account.",
		dailyOff: "Daily backup is off, and its passphrase was removed from this machine.",
		dailyWasOff: "Daily backup was not on.",
		noService: "griphub server is not running on this machine. The schedule starts once it does: griphub server",
		same: "Nothing changed since the last backup.",
	},
	to: {
		bad: "Write the destination like this: --to user@address or --to user@address:port",
		reaching: (label) => `Reaching ${label}…`,
		unreachable: (label) => `${label} cannot be reached over SSH.`,
		installAsk: (label) => `GripHub Code is not on ${label} yet. Install the latest version there? [y/N] `,
		installFirst: (label, line) => `GripHub Code is not on ${label} yet. Install it there first: ${line}`,
		installFailed: (label) => `Installing on ${label} failed. Nothing was sent.`,
		old: (label, v) => `${label} runs griphub ${v}, which cannot restore backups yet. Run griphub update there first.`,
		confirm: (label, chats, facts, keys) => `Send ${chats} chat(s), ${facts} fact(s), and settings${keys ? ", with API keys and MCP tokens," : ""} to ${label}, then restore there? [y/N] `,
		sending: (label) => `Sending to ${label}…`,
		done: (label) => `Done. This machine's data is now on ${label}; nothing here changed.`,
		failed: (label) => `Restoring on ${label} failed. The data on this machine did not change.`,
	},
};

export const BACKUP_TEXT: { id: BackupText; en: BackupText } = { id, en };
