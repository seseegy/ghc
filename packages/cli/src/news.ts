/** Yang baru di setiap versi, ditampilkan sekali setelah pembaruan. Tulis yang terasa oleh pengguna, bukan daftar commit. */

import type { Lang } from "./text.ts";

export const NEWS: Record<string, Record<Lang, string[]>> = {
	"0.19.2": {
		id: [
			"Saran lanjutan tidak lagi muncul sebagai langkah \"Memakai next\" yang gagal, dan tidak memicu permintaan tambahan. Modelnya boleh menulisnya sebagai panggilan tool, hasilnya tetap jadi saran.",
			"Format tool milik model, seperti DSML dari DeepSeek, tidak lagi ikut tertulis di akhir jawaban. Chat lama yang sudah memuatnya juga tampil bersih.",
		],
		en: [
			"Follow-up suggestions no longer show up as a failed \"next\" step or cause an extra request. The model may write them as a tool call; they still become suggestions.",
			"The model's own tool format, such as DeepSeek's DSML, no longer ends up at the end of an answer. Older chats that contain it also show clean.",
		],
	},
	"0.19.1": {
		id: [
			"Kartu persetujuan folder menampilkan arahan lengkap setiap subagent, sebelum kamu memakainya.",
			"Bypass milik otomasi tidak lagi terbawa ke subagent yang bekerja di chat yang sama.",
			"Otomasi untuk satu subagent hanya memakai subagent itu, juga di chat yang sudah punya subagent lain.",
			"Server MCP yang tidak menjawab selama 1 jam dilewati di otomasi, dan kamu dikabari. Jadwal berikutnya tetap jalan. Di chat biasa tetap tanpa batas.",
			"Laporan subagent latar tetap sampai ke agent utama walaupun GripHub sempat ditutup.",
			"/undo juga mencakup tugas yang kamu berikan langsung ke subagent, sebelum atau sesudah ada pesan.",
		],
		en: [
			"The folder approval card shows the full instructions of every subagent before you use it.",
			"Bypass from an automation no longer carries over to subagents working in the same chat.",
			"An automation for one subagent only uses that subagent, also in a chat that already has others.",
			"In automations, an MCP server that does not answer for 1 hour is skipped and you are told. The next runs go on. Ordinary chats still have no limit.",
			"Reports from background subagents reach the main agent even if GripHub was closed in between.",
			"/undo also covers a task you gave a subagent directly, before or after there are messages.",
		],
	},
	"0.19.0": {
		id: [
			"Minta agent menyiapkan otomasi, misalnya \"cek tesnya tiap setengah jam\". Usulannya tampil di satu kartu, dan baru jalan setelah kamu menyalakannya.",
			"Otomasi bisa dikerjakan satu subagent buatanmu: baris Dikerjakan oleh di /automation, atau --agent <nama>.",
			"Sepuluh subagent bisa bekerja bersamaan di folder yang sama, juga di latar. Berkas yang baru diubah subagent lain dibaca lagi sebelum ditulis ulang.",
			"Batas dinaikkan: 9.999 langkah agent, 1.000 langkah subagent, 60 menit untuk satu perintah, 5 kerja latar, 100 pencarian web. Tool MCP tidak dibatasi waktunya.",
			"Pertanyaan saat giliran boros dan saat pesan sangat besar bisa dimatikan di /settings.",
		],
		en: [
			"Ask the agent to set up an automation, such as \"check the tests every half hour\". It shows on one card and only runs after you turn it on.",
			"An automation can be done by one of your own subagents: the Done by row in /automation, or --agent <name>.",
			"Ten subagents can work at once in the same folder, in the background too. A file another subagent just changed is read again before it is rewritten.",
			"Higher limits: 9,999 agent steps, 1,000 subagent steps, 60 minutes for one command, 5 background jobs, 100 web searches. MCP tools have no time limit.",
			"The questions for a costly turn and for a very large message can be turned off in /settings.",
		],
	},
	"0.18.0": {
		id: [
			"Buat subagent sendiri: /agents, lalu Atur subagent. Beri peran, model, perintah, folder, dan batasnya sekali, lalu agent memakainya saat cocok. Isinya hanya bisa mempersempit izin chat.",
			"Peninjau, subagent bawaan baru, memeriksa perubahan yang belum di-commit bila kamu minta. Ia hanya membaca.",
			"Subagent bisa ikut di repo, di .griphub-code/agents. Dipakai setelah kamu menyetujui isinya, dan ditanyakan lagi bila berubah.",
		],
		en: [
			"Make your own subagents: /agents, then Manage subagents. Set the role, model, commands, folders and limits once, and the agent uses it when it fits. It can only narrow what the chat allows.",
			"The Reviewer, a new built-in subagent, checks the uncommitted changes when you ask. It only reads.",
			"Subagents can live in the repo, in .griphub-code/agents. They are used after you approve them, and you are asked again when they change.",
		],
	},
	"0.17.0": {
		id: [
			"Subagent sekarang tersimpan bersama chatnya dan bisa dilanjutkan. Buka /agents, pilih subagent-nya, lalu tulis tugas susulan; ia masih ingat yang sudah dibacanya.",
			"Subagent yang sedang bekerja bisa kamu beri pesan dari /agents. Dibaca sebelum langkah berikutnya, tanpa mengulang dari awal.",
			"Agent bisa menaruh subagent baca saja di latar sambil melanjutkan yang lain. Yang terputus saat griphub mati ditandai, dan jalan lagi hanya bila kamu atau agent melanjutkannya.",
		],
		en: [
			"Subagents are now saved with their chat and can be continued. Open /agents, pick one, and write a follow-up; it still remembers what it read.",
			"You can message a subagent while it works, from /agents. It reads the message before its next step, without starting over.",
			"The agent can put read-only subagents in the background while it carries on. Ones cut off when griphub stops are marked, and only run again when you or the agent continue them.",
		],
	},
	"0.16.0": {
		id: ["Di app Android 0.18.0: tautan GitHub di jawaban tampil dengan judul dan statusnya. Yang mengambil server ini, lewat gh bila sudah masuk, jadi repo privat juga terbaca."],
		en: ["In Android app 0.18.0: GitHub links in answers show their title and status. This server fetches them, through gh when it is signed in, so private repos work too."],
	},
	"0.15.0": {
		id: ["Di app Android 0.17.0: menu chat punya Media, yaitu semua gambar, berkas, dan tautan dari satu chat. Tekan lama satu butir untuk lompat ke pesannya."],
		en: ["In Android app 0.17.0: the chat menu has Media, with every image, file, and link from one chat. Long-press an item to jump to its message."],
	},
	"0.14.0": {
		id: [
			"Otomasi bisa memakai selang: griphub automation add \"...\" --every 30m --per-day 30, atau beberapa hari dan jam: --weekly \"senin,kamis 08:00,20:00\".",
			"Hemat kredit: --if \"npm test\" menjalankan perintahnya dulu tanpa agent, dan agent hanya dibangunkan bila gagal. --when memilih syarat lain.",
			"--run \"npm audit\" menjalankan perintah saja, tanpa agent dan tanpa kredit. Perintahnya kamu setujui sekali; kalau skripnya berubah, kamu ditanya lagi.",
		],
		en: [
			"Automations can run on an interval: griphub automation add \"...\" --every 30m --per-day 30, or on several days and times: --weekly \"monday,thursday 08:00,20:00\".",
			"Save credits: --if \"npm test\" runs the command first without the agent, and only wakes the agent when it fails. --when picks another condition.",
			"--run \"npm audit\" runs just the command, with no agent and no credits. You approve it once; if its script changes, you are asked again.",
		],
	},
	"0.13.0": {
		id: [
			"Pesan terjadwal sekarang bernama otomasi: /automation di chat, griphub automation di luar. griphub schedule dan jadwal lamamu tetap jalan.",
			"Yang rutin tidak lagi macet saat butuh izin: langkah itu dilewati, sisanya selesai, dan yang dilewati dilaporkan. Mau ditunggu seperti dulu, paling lama 12 jam: pilih \"tunggu jawabanku\" atau --wait.",
			"Batas kredit sehari (--per-day), 20 jalan terakhir (griphub automation history), dan jalankan sekarang (griphub automation run).",
		],
		en: [
			"Scheduled messages are now called automations: /automation in a chat, griphub automation outside. griphub schedule and your existing schedules still work.",
			"Routines no longer get stuck when they need permission: that step is skipped, the rest gets done, and what was skipped is reported. To wait as before, at most 12 hours, choose \"wait for me\" or --wait.",
			"A daily credit limit (--per-day), the last 20 runs (griphub automation history), and run now (griphub automation run).",
		],
	},
	"0.12.1": {
		id: ["Giliran yang kamu hentikan sendiri tidak lagi dikabarkan terminal sebagai \"selesai\"."],
		en: ["A turn you stop yourself is no longer announced by the terminal as \"done\"."],
	},
	"0.12.0": {
		id: [
			"Pencarian web bisa lewat SearXNG milikmu, tanpa permintaan model tambahan: isi alamatnya di /settings atau GRIPHUB_SEARXNG_URL. Format JSON harus menyala di SearXNG.",
			"griphub import opencode menyalin chat dari OpenCode 2, dan chatnya bisa dilanjutkan di sini atau di HP.",
			"Endpoint khusus: kemampuan model dari lebih banyak penyedia terbaca.",
		],
		en: [
			"Web search can go through your own SearXNG, without an extra model request: set its address in /settings or GRIPHUB_SEARXNG_URL. SearXNG needs its JSON format turned on.",
			"griphub import opencode copies chats from OpenCode 2, and you can continue them here or on the phone.",
			"Custom endpoints: model abilities from more providers are recognized.",
		],
	},
	"0.11.1": {
		id: ["Panduan app 0.12.0: ikon app yang ikut suasana. Agent bisa menjawab soal cara menyalakannya."],
		en: ["Guide for app 0.12.0: an app icon that changes with your mood. The agent can tell you how to turn it on."],
	},
	"0.11.0": {
		id: ["Saran lanjutan: setelah agent selesai, kolom tulis yang kosong menawarkan pesan berikutnya. Tab atau → mengisinya, Tab lagi berganti, dan tidak ada yang terkirim sendiri. Ditulis model sesi tanpa permintaan tambahan; bisa diganti atau dimatikan di /settings."],
		en: ["Follow-up suggestions: when the agent finishes, the empty message box offers your next message. Tab or → fills it in, Tab again moves on, and nothing is sent on its own. The session model writes them with no extra request; change that or turn it off in /settings."],
	},
	"0.10.0": {
		id: ["Pengingat di app 0.10.0: izin yang lama menunggu, perubahan yang belum di-commit, kuota pulih, kunci yang perlu diganti, dan lainnya. Dari HP, minta agent mengingatkan, misalnya \"ingatkan aku besok jam 9 cek PR\"."],
		en: ["Reminders in app 0.10.0: permissions left waiting, changes not committed, quota that is back, keys to replace, and more. From the phone, ask the agent to remind you, for example \"remind me tomorrow at 9 to check the PR\"."],
	},
	"0.9.0": {
		id: [
			"Pesan terjadwal: /schedule mengirim pesan nanti, setiap hari, hari kerja, atau setiap minggu (WIB). Layanan server yang menjalankannya, jadi tetap jalan walau terminal dan HP mati. Di luar chat: griphub schedule.",
			"Setiap jadwal punya batas kredit sendiri, dan izinnya tidak ikut dari chat. App 0.9.0: tahan tombol kirim.",
		],
		en: [
			"Scheduled messages: /schedule sends a message later, every day, on workdays, or every week (Jakarta time). The server service runs them, even while your terminal and phone are off. Outside a chat: griphub schedule.",
			"Every schedule has its own credit limit, and its permissions do not come from the chat. App 0.9.0: hold the send button.",
		],
	},
	"0.8.0": {
		id: ["Agent sekarang bertanya dengan pilihan di tengah pekerjaan, lalu langsung melanjutkan dengan jawabanmu. Bisa memilih beberapa, menulis sendiri, atau Esc kalau tidak mau menjawab. App 0.8.0 menampilkannya sebagai kartu."],
		en: ["The agent now asks with options in the middle of its work, then carries on with your answer. Pick several, write your own, or press Esc to not answer. App 0.8.0 shows it as a card."],
	},
	"0.7.1": {
		id: ["Panduan app 0.7.0: sembilan widget layar utama, dari chat yang menunggu sampai kredit. Agent bisa menjawab soal cara memasangnya."],
		en: ["Guide for app 0.7.0: nine home screen widgets, from waiting chats to credits. The agent can tell you how to add them."],
	},
	"0.7.0": {
		id: ["/stats dan griphub stats menampilkan aktivitasmu per hari selama setahun: giliran, hasil, atau kredit, untuk semua proyek atau satu proyek. App 0.6.0 menampilkannya juga di beranda."],
		en: ["/stats and griphub stats show your activity per day for a year: turns, output, or credits, for all projects or just one. App 0.6.0 shows it on the home screen too."],
	},
	"0.6.1": {
		id: ["Agent sekarang bisa menjawab soal app Android dari panduannya sendiri. Di app 0.5.0: Pengaturan > Bantuan > Tanya soal app."],
		en: ["The agent can now answer questions about the Android app from its own guide. In app 0.5.0: Settings > Help > Ask about the app."],
	},
	"0.6.0": {
		id: [
			"griphub backup menyimpan chat, ingatan, dan setelan ke satu berkas, ke repo GitHub privat, atau langsung ke mesin lain lewat SSH. griphub restore menggabungkannya tanpa menimpa yang sudah ada.",
			"griphub update sekarang menyimpan chat dan setelan dulu. Kalau versi baru bermasalah: griphub restore --last.",
		],
		en: [
			"griphub backup saves chats, memory, and settings to one file, to a private GitHub repo, or straight to another machine over SSH. griphub restore merges it without overwriting what is already there.",
			"griphub update now saves your chats and settings first. If a new version misbehaves: griphub restore --last.",
		],
	},
	"0.5.3": {
		id: ["Di bawah jawaban sekarang ada kecepatan model menulis (tok/s), dihitung dari token keluaran selama ia menulis saja. App GripHub Code 0.3.1 menampilkannya juga."],
		en: ["Below each answer you now see how fast the model wrote it (tok/s), counted from output tokens only while it was writing. The GripHub Code 0.3.1 phone app shows it too."],
	},
	"0.5.2": {
		id: ["Di endpoint sendiri, model yang tidak menawarkan tingkat berpikir ditulis apa adanya (tidak berpikir), bukan belum diketahui lagi."],
		en: ["On your own endpoint, models that do not offer thinking levels now say so (no thinking) instead of unknown."],
	},
	"0.5.1": {
		id: [
			"Info model di endpoint sendiri sekarang terbaca: jendela konteks, batas jawaban, kemampuan gambar, dan tingkat berpikir diambil dari /v1/models penyedianya, baik bentuk OpenRouter maupun blok capabilities.",
		],
		en: [
			"Model info on your own endpoint is now read: context window, output limit, image support and thinking levels come from the provider's /v1/models, both OpenRouter-style fields and a capabilities block.",
		],
	},
	"0.5.0": {
		id: [
			"Bisa memakai API OpenAI-compatible sendiri (OpenRouter, LiteLLM, vLLM, Ollama, …): atur di /settings, atau isi GRIPHUB_BASE_URL dan GRIPHUB_CUSTOM_API_KEY.",
			"Di endpoint sendiri, isi chat dikirim ke alamat itu. Saldo, biaya, dan batas kredit tidak ada di sana; tagihannya di penyedia itu.",
			"App GripHub Code 0.3.0 menampilkan kerjaan agent di Hyper Island (Xiaomi, Redmi, dan POCO dengan HyperOS).",
		],
		en: [
			"You can use your own OpenAI-compatible API (OpenRouter, LiteLLM, vLLM, Ollama, …): set it in /settings, or set GRIPHUB_BASE_URL and GRIPHUB_CUSTOM_API_KEY.",
			"On your own endpoint, your chat is sent to that address. There is no balance, cost or credit limit there; that provider bills you.",
			"The GripHub Code 0.3.0 phone app shows the agent's work on Hyper Island (Xiaomi, Redmi and POCO with HyperOS).",
		],
	},
	"0.4.1": {
		id: ["Mode Bypass bisa dipilih dari app HP 0.2.1, per chat, setelah kamu mengizinkannya di server: griphub server atur bypass nyala."],
		en: ["Bypass mode can be chosen in the phone app 0.2.1, per chat, once you allow it on the server: griphub server atur bypass nyala."],
	},
	"0.4.0": {
		id: [
			"App GripHub Code 0.2.0 di HP sekarang bisa mengirim gambar dan berkas, memakai perintah garis miring, undo, menyimpan ke git, dan menjawab izin lewat notifikasi.",
			"`!perintah` dari HP mati dari awal. Nyalakan dengan: griphub server atur perintah nyala. Setiap perintah tetap kamu setujui di HP.",
			"griphub update tidak lagi mengganti versi yang terpasang dengan versi yang lebih lama.",
		],
		en: [
			"The GripHub Code 0.2.0 phone app can now send images and files, run slash commands, undo, save to git, and answer permissions from notifications.",
			"`!command` from the phone is off by default. Turn it on with: griphub server atur perintah nyala. You still approve every command on the phone.",
			"griphub update no longer replaces the installed version with an older one.",
		],
	},
	"0.4.0-uji.9": {
		id: [
			"Nempel berubah bentuk menurut yang dikerjakan agent: awan saat berpikir, kaca pembesar saat mencari, kertas saat membaca, gir saat menjalankan, dan cincin berputar saat menunggu lama.",
			"Nempel tersusun dari pikselnya saat griphub dibuka. Tidak suka gerak? Matikan Animasi di /settings.",
		],
		en: [
			"Nempel changes shape with what the agent is doing: a cloud while thinking, a magnifier while searching, paper while reading, a gear while running, and a spinning ring on long waits.",
			"Nempel assembles from its pixels when griphub opens. Prefer no motion? Turn Animation off in /settings.",
		],
	},
	"0.4.0-uji.8": {
		id: [
			"Isi chat, termasuk kode yang dibaca agent, dikirim ke GripHub Router dan penyedia modelnya. Sekarang layar masuk menyebutnya, dan rinciannya ada di docs/privasi.md di repo.",
			"GripHub Code sekarang berlisensi MIT: boleh dipakai, diubah, dan dibagikan.",
			"Menemukan celah keamanan? Jangan tulis di Issue umum; caranya di SECURITY.md di repo.",
		],
		en: [
			"Your chat, including the code the agent reads, is sent to GripHub Router and its model providers. The login screen now says so, and docs/privasi.md in the repository has the details.",
			"GripHub Code is now under the MIT license: you may use, change and share it.",
			"Found a security hole? Please do not post it in a public issue; SECURITY.md in the repository says how to report it.",
		],
	},
	"0.4.0-uji.7": {
		id: [
			"Agent sekarang wajib menurut untuk berkas, akun, dan perangkatmu sendiri: risikonya disebut sekali, lalu pilihanmu dijalankan. Kartu izin tetap muncul.",
			"/prompt memasang instruksimu sendiri untuk satu chat, seperti peran atau gaya. Dari terminal: griphub --prompt \"teks\". Hapus dengan /prompt hapus.",
			"griphub -p dan subagent tidak bisa bertanya, jadi tetap tidak menampilkan atau menulis kunci dan sandi.",
		],
		en: [
			"For your own files, accounts and machines, the agent now has to follow you: it names the risk once, then does what you chose. Approval cards still appear.",
			"/prompt sets your own instructions for one chat, such as a role or a style. From the terminal: griphub --prompt \"text\". Remove them with /prompt off.",
			"griphub -p and subagents cannot ask, so they still never show or write keys and passwords.",
		],
	},
	"0.4.0-uji.6": {
		id: [
			"Setiap chat sekarang dibatasi 50 kredit, termasuk subagent. Agent bertanya di 90% dan berhenti di batasnya. Kalau kamu sudah memilih tanpa batas, itu tetap berlaku.",
			"/limit berlaku untuk chat itu saja dan ikut saat chatnya dilanjutkan. Chat lama yang sudah lewat 50 kredit bertanya dulu. Bawaannya diubah di /settings.",
			"griphub -p langsung berhenti di batas itu; pakai --max-credits untuk memberi lebih banyak.",
		],
		en: [
			"Every chat now has a limit of 50 credits, subagents included. The agent asks at 90% and stops at the limit. If you had chosen no limit, that stays.",
			"/limit applies to that chat only and stays with it when it is resumed. Older chats already past 50 credits ask first. Change the default in /settings.",
			"griphub -p stops right at that limit; use --max-credits to allow more.",
		],
	},
	"0.4.0-uji.5": {
		id: [
			"Lebih aman: opsi perintah yang belum dikenal sekarang ditanyakan, dan lebih banyak nama berkas rahasia dikenali.",
			"Izin \"Selalu\" gugur bila skrip di package.json, Makefile, justfile, atau Taskfile berubah. Izin lama untuk skrip proyek ditanyakan sekali lagi.",
			"/undo mengembalikan berkas di balik folder symlink, chat yang kepanjangan lebih sering pulih sendiri, dan tempelan sangat besar ditanyakan dulu.",
		],
		en: [
			"Safer: command options that are not known yet are now asked about, and more secret file names are recognized.",
			"\"Always\" lapses when scripts in package.json, a Makefile, justfile or Taskfile change. Older approvals for project scripts are asked once more.",
			"/undo restores files behind a symlinked folder, chats that got too long recover by themselves more often, and very large pastes are confirmed first.",
		],
	},
	"0.4.0-uji.4": {
		id: ["Panduan menjelaskan app Android GripHub Code dan cara menyambungkannya."],
		en: ["The guide covers the GripHub Code Android app and how to connect it."],
	},
	"0.4.0-uji.3": {
		id: ["Isi pikiran bergulir di tiga baris sampai habis, juga saat model mengirimnya sekaligus. Ctrl+O tetap membuka semuanya.", "Hasil perintah memberi tahu model kalau galatnya tersembunyi, dan chat di folder rumah tahu projek git apa saja di dalamnya."],
		en: ["Thinking scrolls through three lines until it is all shown, even when the model sends it at once. Ctrl+O still opens everything.", "Command results tell the model when errors were hidden, and a chat in the home folder knows which git projects are inside it."],
	},
	"0.4.0-uji.2": {
		id: ["Langkah terlihat selagi ditulis model: berkas baris demi baris, dan perintah beserta keluarannya selagi berjalan.", "Potongan jawaban yang salah nomor dari router tidak lagi ditahan sampai akhir."],
		en: ["Steps show while the model is writing them: files line by line, and commands with their output as they run.", "Answer pieces the router numbers wrongly are no longer held back until the end."],
	},
	"0.4.0-uji.1": {
		id: ["Chat bisa tetap jalan di server walau terminal ditutup: griphub server", "HP disambungkan dengan kode QR dan empat kata: griphub hp. App-nya menyusul; sekarang bisa dicoba dari terminal lain dengan griphub server coba"],
		en: ["Chats can keep running on the server after the terminal closes: griphub server", "A phone connects with a QR code and four words: griphub hp. The app comes later; try it now from another terminal with griphub server coba"],
	},
	"0.3.0-uji.9": {
		id: [
			"Nempel, tokoh kecil GripHub, menyapa di layar pembuka dan bergerak di baris kerja selagi agent bekerja",
			"Selagi menunggu model, kata kerjanya bergiliran pelan (Meracik, Ngoprek, Menimbang); perintah dan tes tetap ditulis apa adanya",
			"Nempel diam bila animasi dimatikan, tidak digambar tanpa warna atau Unicode, dan mengecil saat keyboard HP terbuka",
		],
		en: [
			"Nempel, GripHub's little character, greets you on the start screen and moves in the working line while the agent works",
			"While waiting for the model, the working word slowly rotates (Mixing, Poking around, Weighing it up); commands and tests are still named as they are",
			"Nempel holds still when animation is off, is not drawn without colour or Unicode, and shrinks when the phone keyboard is open",
		],
	},
	"0.3.0-uji.8": {
		id: [
			"Langkah yang beruntun tampil rapat, tanpa baris kosong dari pikiran yang disembunyikan",
			"Hasil langkah langsung di belakang namanya (· 218 berkas, · kode 1); perintah panjang dipotong, hasilnya tetap terlihat",
			"Folder proyek tidak ditulis lagi di langkah: Melihat isi folder ini, tail -80 sofar.md. Kartu izin tetap menunjukkan perintah utuh",
			"Sesudah perintah pindah ke folder atau mesin lain (cd /tmp, ssh), path asli tetap ditulis utuh",
		],
		en: [
			"Consecutive steps stay together, without blank lines left by hidden thinking",
			"A step's result follows its name (· 218 files, · code 1); long commands are cut, the result always shows",
			"The project folder is no longer written in steps: List this folder, tail -80 sofar.md. Permission cards still show the whole command",
			"After a command moves to another folder or machine (cd /tmp, ssh), the real path is shown in full",
		],
	},
	"0.3.0-uji.7": {
		id: [
			"Setiap jeda menyebut apa yang ditunggu: pair, attach, pull, send, griphub -p, /diff, /undo, /resume, dan pemasangan",
			"griphub attach: pesanmu tampil sekali, kerja agent terlihat, dan yang diketik saat putus kembali ke baris ketik",
		],
		en: [
			"Every pause says what it is waiting for: pair, attach, pull, send, griphub -p, /diff, /undo, /resume, and installing",
			"griphub attach: your message shows once, the agent's work is visible, and what you type while offline is kept",
		],
	},
	"0.3.0-uji.6": {
		id: ["Pembaruan berikutnya diambil dari cabang utama (main), bukan dari cabang per tahap"],
		en: ["Updates now come from the main branch instead of a branch per stage"],
	},
	"0.3.0-uji.5": {
		id: ["Lama berpikir tidak lagi tertulis 0,1 detik saat jawabannya tiba sekaligus setelah lama menunggu"],
		en: ["Thinking time no longer reads 0.1 s when the whole answer arrives at once after a long wait"],
	},
	"0.3.0-uji.4": {
		id: [
			"Perintah yang diketik cepat lalu Enter selalu dijalankan sesuai ketikannya",
			"Membuka subfolder proyek lewat symlink tidak lagi kehilangan letak subfoldernya saat chat dipindah",
		],
		en: [
			"A command typed quickly and sent with Enter always runs as typed",
			"Opening a project subfolder through a symlink no longer loses its place when a chat is moved",
		],
	},
	"0.3.0-uji.3": {
		id: ["Pesan yang diketik tepat setelah /new, /resume, atau /undo selalu masuk ke chat yang benar"],
		en: ["A message typed right after /new, /resume or /undo always goes to the right chat"],
	},
	"0.3.0-uji.2": {
		id: [
			"Semua perbaikan 0.2.0-uji.4: undo, Router Pintar, /copy, /init, /skills, dan persen konteks yang berarti",
			"griphub attach: pesan tidak lagi tertelan setelah agent di server dinyalakan ulang saat menunggu izin",
		],
		en: [
			"All fixes from 0.2.0-uji.4: undo, Smart Router, /copy, /init, /skills, and a meaningful context percentage",
			"griphub attach: messages are no longer swallowed after the server agent restarts while waiting for permission",
		],
	},
	"0.2.0-uji.7": {
		id: ["Lama berpikir tidak lagi tertulis 0,1 detik saat jawabannya tiba sekaligus setelah lama menunggu"],
		en: ["Thinking time no longer reads 0.1 s when the whole answer arrives at once after a long wait"],
	},
	"0.2.0-uji.6": {
		id: ["Perintah yang diketik cepat lalu Enter selalu dijalankan sesuai ketikannya"],
		en: ["A command typed quickly and sent with Enter always runs as typed"],
	},
	"0.2.0-uji.5": {
		id: ["Pesan yang diketik tepat setelah /new, /resume, atau /undo selalu masuk ke chat yang benar"],
		en: ["A message typed right after /new, /resume or /undo always goes to the right chat"],
	},
	"0.2.0-uji.4": {
		id: [
			"Undo berfungsi juga saat di dalam proyek ada repo git yang belum punya commit",
			"Otomatis (Pintar) tidak lagi menganggap \"oke, refactor ...\" ringan, dan \"lanjut\" memakai kelas sebelumnya",
			"/copy menyalin jawaban atau kodenya, /init menulis AGENTS.md, /skills menampilkan skill",
			"Persen konteks dihitung ke titik ringkas otomatis, jadi angkanya berarti",
			"Tes Maven, .NET, PHP, Ruby, Elixir, Deno, dan Swift dikenali sendiri",
			"Kunci yang dibatasi per model atau per kredit dijelaskan dengan benar",
		],
		en: [
			"Undo also works when the project holds a git repository without commits",
			"Automatic (Smart) no longer treats \"ok, refactor ...\" as light, and \"continue\" keeps the last class",
			"/copy copies the answer or its code, /init writes AGENTS.md, /skills lists skills",
			"The context percentage counts toward automatic compaction, so it means something",
			"Tests for Maven, .NET, PHP, Ruby, Elixir, Deno and Swift are found automatically",
			"Keys limited to some models or credits are explained correctly",
		],
	},
	"0.2.0-uji.3": {
		id: [
			"Setelah selesai, langkah agent dilipat menjadi satu ringkasan; Ctrl+O membukanya",
			"Subagent yang bekerja terlihat di atas kolom tulis, dan Ctrl+T membuka langkahnya",
			"/model menampilkan kemampuan: baca gambar, berpikir, konteks, tarif, dan keadaannya",
			"/cost, /balance, dan perintah lain memperlihatkan yang sedang diambil; Esc membatalkan",
			"Blok kode berwarna tanpa tanda ```, dan daftar tugas memakai kotak",
		],
		en: [
			"When a turn ends, the agent's steps fold into one summary; Ctrl+O opens them",
			"Working subagents show above the input, and Ctrl+T opens their steps",
			"/model shows what a model can do: images, thinking, context, price and state",
			"/cost, /balance and other commands show what they are fetching; Esc cancels",
			"Code blocks are colored without the ``` marks, and task lists use boxes",
		],
	},
	"0.2.0-uji.2": {
		id: ["griphub -p memberi tahu agent sejak awal perintah apa yang boleh, supaya kredit tidak habis untuk percobaan yang ditolak"],
		en: ["griphub -p tells the agent up front which commands are allowed, so no credits go to refused attempts"],
	},
	"0.2.0-uji.1": {
		id: [
			"Tes proyek jalan sendiri setelah agent mengubah kode, dan yang gagal diperbaiki",
			"/diff, /commit, dan /redo untuk meninjau dan menyimpan perubahan",
			"Agent bisa mencari di web, membuka halaman, dan memakai server MCP (griphub mcp)",
			"Perintah panjang jalan di latar, dan chat berlanjut saat selesai",
			"/memory mengingat hal penting antar chat, setelah kamu setuju",
			"Di Linux, pasang bubblewrap supaya perintah agent terkurung (cek /doctor)",
		],
		en: [
			"The project's tests run by themselves after the agent changes code, and failures get fixed",
			"/diff, /commit and /redo to review and save changes",
			"The agent can search the web, open pages and use MCP servers (griphub mcp)",
			"Long commands run in the background, and the chat continues when they end",
			"/memory keeps important facts between chats, once you agree",
			"On Linux, install bubblewrap to sandbox the agent's commands (see /doctor)",
		],
	},
};
