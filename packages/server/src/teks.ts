/** Kalimat yang hanya ada di layanan. Yang juga tampil di terminal tetap diambil dari `cli/src/text.ts`. */

import type { BudgetCheck, RouterError } from "@griphub-code/core";
import { type Code, HpError } from "@griphub-code/link/hp";
import type { TermsLimit } from "../../cli/src/agent/terms.ts";
import { bytes, credits } from "../../cli/src/format.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";

const id = {
	/** Galat router tanpa menyebut perintah terminal: di HP tidak ada `/model`. */
	error: {
		credits: "Saldo kredit habis. Isi saldo, lalu kirim lagi.",
		keyLimit: "Kunci ini sudah mencapai batas kreditnya sendiri. Batasnya diatur di portal GripHub.",
		key: "Akun GripHub perlu masuk lagi. Jalankan `griphub login` di server, lalu kirim pesanmu lagi.",
		noKey: "Server ini belum masuk ke GripHub. Jalankan `griphub login` di server, lalu kirim pesanmu lagi.",
		forbidden: (m: string) => (m ? `Kunci ini tidak boleh memakai ${m}. Pilih model lain.` : "Kunci ini tidak boleh dipakai untuk permintaan ini."),
		network: "Server tidak bisa menghubungi GripHub. Periksa internet di server.",
		timeout: "GripHub terlalu lama menjawab. Coba lagi.",
		rate: "Router sedang terlalu ramai. Tunggu sebentar, lalu coba lagi.",
		capacity: (m: string) => `${m} sedang penuh. Coba lagi, atau pilih model lain.`,
		context: (m: string) => `Isi chat ini terlalu panjang untuk ${m}. Ringkas chatnya, atau pilih model yang lebih besar.`,
		policy: (m: string) => `${m} menolak isi pesan ini. Ubah pesannya, atau pilih model lain.`,
		notFound: (m: string) => `${m} tidak ditemukan di GripHub. Pilih model lain.`,
		server: (m: string) => `${m} sedang gangguan. Coba lagi sebentar lagi.`,
		request: "GripHub menolak permintaan ini.",
	},
	stopped: "Dihentikan",
	prompt: { set: (text: string) => `Prompt untuk chat ini: ${text}`, removed: "Prompt untuk chat ini dihapus." },
	limit: {
		over: (scope: string, used: string, limit: string, next: string) => `Permintaan berikutnya (~${next} kredit) akan melewati batas ${scope}: terpakai ~${used} dari ${limit} kredit.`,
		start: (limit: string) => `Batas chat ini ${limit} kredit. Agent bertanya di 90% dan berhenti di batasnya.`,
		startAll: (limit: string, balance: string) => `Batas chat ini ${limit} kredit dan saldomu ${balance}, jadi satu chat bisa memakai seluruh saldomu.`,
		reached: (scope: string, used: string, limit: string) => `Batas ${scope} tercapai: terpakai ~${used} dari ${limit} kredit.`,
		short: { limit_session: "Batas kredit chat ini tercapai.", limit_daily: "Batas kredit harian tercapai.", limit_agent: "Batas kredit subagent tercapai.", limit_schedule: "Batas otomasi ini tercapai, jadi kerjanya berhenti di sini." } as Record<string, string>,
		schedule: (l: TermsLimit) => (l.of === "credits" ? `Batas otomasi ini tercapai: terpakai ~${credits(l.used, "id")} dari ${credits(l.limit, "id")} kredit.` : `Batas otomasi ini tercapai: sudah bekerja ${Math.round(l.limit / 60_000)} menit.`),
	},
	card: {
		stop: "Hentikan",
		at: (folder: string) => `di ${folder}`,
		undo: "Undo",
		noUndo: "tidak bisa mengembalikan yang ini",
		more: (n: number) => `${n} baris lagi tidak ditampilkan`,
		direction: "Apa yang sebaiknya dilakukan?",
		answerAll: "Kirim jawaban",
		skip: "Jangan jawab",
		badAnswer: "Jawabannya tidak cocok dengan pertanyaannya.",
	},
	model: { auto: "Otomatis (Pintar)" },
	untitled: "Chat baru",
	moved: (from: string, to: string) => `Chat dipindah dari ${from} ke ${to}.`,
	shell: "Perintahmu",
	/** Kartu untuk `!perintah` yang diketik di HP. */
	run: {
		title: "Jalankan perintah ini di server?",
		body: "Ini perintahmu sendiri, bukan dari agent: dijalankan tanpa sandbox dan tanpa pemeriksa izin. Perubahannya tidak bisa diurungkan dengan undo.",
		seen: "Hasilnya akan dibaca agent di pesan berikutnya.",
		silent: "Hasilnya tidak dibaca agent.",
		yes: "Jalankan",
		no: "Batal",
	},
	notice: {
		switched: (from: string, to: string, why: string) => `${from} ${why}. Pindah ke ${to}.`,
		no_checkpoint: "Titik simpan tidak bisa dibuat, jadi perubahan di giliran ini mungkin tidak bisa diurungkan.",
		compaction_stopped: "Chat ini tidak bisa diringkas lagi. Mulai chat baru kalau isinya sudah penuh.",
		auto_turns: "Kerja latar selesai, dan menunggu pesanmu untuk dilanjutkan.",
		sandbox_tests: "Tesnya tampaknya terhalang sandbox di server.",
		bypass_off: "Mode Bypass dimatikan di server. Agent kembali bertanya.",
		overcounted: (m: string) => `${m} ditagih jauh di atas yang dikirim.`,
		update_failed: "Versi baru griphub tidak lolos pemeriksaan, jadi versi sekarang tetap dipakai.",
		vision_no: (m: string) => `${m} tidak bisa melihat gambar, jadi pesannya belum dikirim.`,
	},
	/** Pesan yang dikirim tombol Lanjutkan setelah giliran terputus. */
	resume: "Lanjutkan dari yang terputus.",
	say: {
		closed: "Pertanyaan ini sudah ditutup.",
		changed: "Isinya sudah berubah. Baca lagi sebelum menjawab.",
		choice: "Pilihan itu tidak ada.",
		running: "Agent masih bekerja di chat ini. Hentikan dulu, lalu coba lagi.",
		in_terminal: "Chat ini sedang dibuka di terminal. Tutup di sana untuk melanjutkan dari HP.",
		no_chat: "Chat ini sudah tidak ada.",
		no_folder: "Folder proyeknya tidak ditemukan di server.",
		not_git: "Folder ini bukan repositori git.",
		plan_old: "Berkasnya berubah sejak daftar ini dibuat. Periksa daftar yang baru.",
		no_entry: "Pesan itu tidak ada lagi di chat ini.",
		no_output: "Keluarannya sudah tidak tersimpan.",
		agent_gone: "Subagent ini tidak bisa dilanjutkan: ia dari versi lama, atau definisinya sudah dihapus.",
		kind_gone: "Subagent ini sudah tidak ada.",
		kind_bad: (why: string) => `Subagent belum disimpan: ${why}.`,
		agent_planned: "Mode rencana hanya membaca, jadi subagent yang mengubah berkas belum bisa dipakai.",
		kind_untrusted: "Folder ini berisi hal yang belum kamu percaya. Buka chat di folder ini dan setujui dulu isinya.",
		agent_closing: "Subagent ini sedang menulis laporannya. Kirim lagi setelah selesai.",
		agent_busy: "Subagent ini boleh mengubah berkas, jadi baru bisa bekerja setelah agent utama selesai.",
		nothing_to_redo: "Tidak ada undo yang bisa dibatalkan.",
		bypass: "Mode Bypass belum diizinkan untuk HP di server ini. Izinkan di terminal server: griphub server atur bypass nyala",
		shell: "Perintah dengan ! tidak bisa dikirim sebagai pesan.",
		key: "Pesan ini memuat API key, jadi tidak dikirim.",
		model: (m: string) => `Model ${m} tidak ada.`,
		git_busy: (what: string) => `Repositori ini sedang di tengah ${what}. Selesaikan dulu di server.`,
		git_conflict: "Masih ada konflik di repositori ini. Selesaikan dulu di server.",
		moved: "Daftar berkasnya berubah. Pilih lagi.",
		identity: "Git di server belum tahu nama dan emailmu. Atur dengan git config, lalu coba lagi.",
		commit: (out: string) => `Git menolak commit ini: ${out}`,
		commit_slow: "Commit terlalu lama, jadi dihentikan.",
		image: "Gambarnya belum sampai di server. Kirim lagi.",
		file: "Berkasnya belum sampai di server. Kirim lagi.",
		link_tap: "Judul situs ini baru diambil setelah kamu mengetuknya.",
		link_none: "Judul tautan itu tidak bisa diambil.",
		no_picture: "Gambar itu sudah tidak ada di chat ini.",
		no_file: "Berkas itu tidak ditemukan di proyek ini.",
		many_files: "Ada beberapa berkas dengan nama itu. Pilih salah satunya.",
		file_outside: "Berkas itu di luar folder proyek, jadi tidak bisa dibuka dari HP.",
		file_secret: "Berkas ini bisa memuat rahasia, jadi tidak dibuka di HP.",
		empty_chat: "Chat ini masih kosong.",
		same_file: "Berkas ini sudah sama seperti sebelum chat ini.",
		shell_off: "Perintah ! dari HP belum dinyalakan di server ini. Nyalakan di terminal server: griphub server atur perintah nyala",
		no_server: "Server MCP itu tidak ada.",
		fact: { empty: "Tulis dulu yang perlu diingat.", long: "Terlalu panjang untuk diingat. Ringkas dulu.", secret: "Ini tampak seperti rahasia, jadi tidak disimpan." },
		no_fact: "Ingatan itu sudah tidak ada.",
		folder_busy: "Chat lain sedang mengubah folder ini.",
		crashed: "Chat ini berhenti tiba-tiba di server. Berkas yang sudah diubah tetap ada.",
		crashing: "Chat ini berhenti tiga kali berturut-turut, jadi tidak dibuka lagi sendiri. Coba lagi sebentar lagi.",
		bad_message: "Pesan dari app tidak dikenali. Mungkin app perlu diperbarui.",
		version: "App ini perlu diperbarui supaya bisa tersambung ke server.",
		too_large: "Terlalu besar untuk dikirim.",
		rate: "Terlalu banyak permintaan sekaligus. Tunggu sebentar.",
		revoked: "Perangkat ini sudah dicabut dari server.",
		no_device: "Perangkat itu sudah tidak ada.",
		device_added: (n: string) => `${n} baru saja disambungkan ke server ini. Kalau itu bukan kamu, cabut di daftar perangkat.`,
		update_failed: (v: string) => `Versi ${v} gagal diperiksa di server, jadi server tetap memakai versi lama. Tidak ada chat yang terganggu.`,
		pair_old: "Kode ini sudah tidak berlaku. Jalankan griphub hp lagi di server.",
		pair_used: "Kode ini sudah dipakai HP lain. Kalau itu bukan kamu, tekan T di server, lalu buat kode baru.",
		pair_early: "Belum ada empat kata yang bisa dicocokkan.",
		pair_full: "Sudah ada 10 HP yang tersambung. Cabut satu dulu dengan: griphub perangkat cabut <nama>",
		pair_busy: "Masih ada tiga kode yang menunggu dipakai. Tutup salah satunya dulu.",
		pair_refused: "Ditolak di server. HP ini belum tersambung.",
		pair_differs: "Empat katanya beda, jadi HP ini tidak disambungkan. Buat kode baru di server.",
		pair_cancelled: "Penyambungan dibatalkan di server.",
		pair_proof: "Bukti dari app tidak cocok, jadi HP ini tidak disambungkan. Buat kode baru di server.",
		pair_failed: "Server gagal menyimpan HP ini. Lihat griphub server log, lalu coba lagi.",
		no_room: (size: number) => `Lampiran ${bytes(size)} tidak muat di disk server. Kosongkan ruang di server, lalu kirim lagi.`,
		disk: "Disk di server penuh, jadi pesannya belum disimpan.",
		no_schedule: "Otomasi itu sudah tidak ada.",
		no_reminder: "Pengingat itu sudah tidak ada.",
		many_reminders: "Paling banyak 50 pengingat. Hapus yang tidak dipakai lagi dulu.",
		no_reminder_text: "Tulis dulu apa yang perlu diingatkan.",
		bad_when: "Waktunya tidak terbaca. Pilih lagi.",
		bad_every: "Selang paling rapat 5 menit dan paling jauh 24 jam.",
		need_day: "Otomasi dengan selang harus punya batas kredit sehari, karena jalannya berkali-kali.",
		no_command: "Tulis perintah yang dijalankan.",
		need_approval: "Perintah ini perlu kamu setujui dulu sebelum jalan sendiri.",
		check_forbidden: "Perintahnya dilarang oleh aturan izinmu untuk proyek ini.",
		check_always: "Perintah seperti ini harus ditanyakan setiap kali, jadi tidak bisa jalan sendiri. Pakai yang hanya memeriksa, atau taruh di skrip proyek.",
		check_secret: "Perintah ini membaca berkas rahasia, jadi tidak bisa jalan sendiri.",
		check_changed: "Skrip yang dijalankan perintahnya berubah sejak kamu setujui.",
		check_slow: (n: number) => `Perintahnya belum selesai dalam ${n} menit, jadi dihentikan.`,
		check_missing: "Programnya tidak ditemukan atau tidak bisa dijalankan di server.",
		command_over: (ok: boolean, code: number, last: string) => `${ok ? "Berhasil" : `Gagal, kode ${code}`}${last ? `: ${last}` : "."}`,
		schedule_command: (name: string, what: string) => `Otomasi ${name}. ${what}`,
		schedule_changed: (name: string) => `Otomasi ${name} dijeda karena skrip yang dijalankannya berubah. Buka, lalu setujui lagi.`,
		past: "Waktu itu sudah lewat. Pilih waktu yang akan datang.",
		far: "Paling jauh satu tahun dari sekarang.",
		no_text: "Tulis pesannya dulu.",
		need_limit: "Setiap otomasi harus punya batas, karena tidak ada yang menungguinya.",
		early_steps: (n: number) => `${n} langkah sebelumnya tidak ditampilkan.`,
		many_schedules: (n: number) => `Sudah ada ${n} otomasi yang aktif. Hapus atau jeda salah satunya dulu.`,
		bad_allow: (a: string) => `Izin ini terlalu luas atau tidak terbaca: ${a}. Tulis perintahnya lengkap, misalnya npm run lint.`,
		one_target: "Pilih satu chat, atau satu folder untuk chat baru.",
		dirty: "Folder ini punya perubahan yang belum di-commit, jadi cabang untuk otomasinya tidak dibuat dan agent belum bekerja.",
		schedule_paused: (name: string) => `Otomasi ${name} dijeda setelah gagal tiga kali berturut-turut. Periksa sebabnya, lalu nyalakan lagi.`,
		schedule_chat: (name: string) => `Otomasi ${name} dijeda karena chatnya sudah dihapus.`,
		schedule_failed: (name: string, why: string) => `Otomasi ${name} gagal. ${why}`.trim(),
		schedule_limit: (name: string) => `Otomasi ${name} berhenti karena batasnya tercapai.`,
		schedule_skipped: (name: string) => `Otomasi ${name} dilewati karena server mati saat waktunya tiba.`,
		schedule_daily: (name: string) => `Otomasi ${name} istirahat sampai besok karena batas kredit sehari tercapai.`,
		schedule_running: "Otomasi ini masih jalan. Tunggu selesai, atau hentikan di chatnya.",
		schedule_busy: "Chat lain sedang bekerja di folder ini. Coba lagi setelah selesai.",
		no_agent: (id: string) => `Subagent ${id} tidak ada, atau yang di folder itu belum kamu setujui. Periksa di Atur subagent.`,
		still_checking: "Perintah dari jadwal sebelumnya masih jalan, jadi yang ini dilewati.",
		day_full: "Batas kredit sehari untuk otomasi ini sudah tercapai. Naikkan batasnya, atau tunggu besok.",
		unsupported: "Belum tersedia di server ini.",
		internal: (n: string) => `Ada yang salah di server. Nomor ${n} ada di lognya.`,
	},
};

const en: typeof id = {
	error: {
		credits: "Out of credits. Top up, then send again.",
		keyLimit: "This key has reached its own credit limit. The limit is set in the GripHub portal.",
		key: "The GripHub account must sign in again. Run `griphub login` on the server, then send your message again.",
		noKey: "This server is not signed in to GripHub. Run `griphub login` on the server, then send your message again.",
		forbidden: (m) => (m ? `This key may not use ${m}. Choose another model.` : "This key may not be used for this request."),
		network: "The server cannot reach GripHub. Check the internet on the server.",
		timeout: "GripHub took too long to answer. Try again.",
		rate: "The router is too busy. Wait a moment, then try again.",
		capacity: (m) => `${m} is full right now. Try again, or choose another model.`,
		context: (m) => `This chat is too long for ${m}. Summarize the chat, or choose a larger model.`,
		policy: (m) => `${m} refused this content. Change the message, or choose another model.`,
		notFound: (m) => `${m} was not found on GripHub. Choose another model.`,
		server: (m) => `${m} is having trouble. Try again in a moment.`,
		request: "GripHub refused this request.",
	},
	stopped: "Stopped",
	prompt: { set: (text) => `Prompt for this chat: ${text}`, removed: "The prompt for this chat was removed." },
	limit: {
		over: (scope, used, limit, next) => `The next request (~${next} credits) would pass the ${scope} limit: ~${used} of ${limit} credits used.`,
		start: (limit) => `This chat's limit is ${limit} credits. The agent asks at 90% and stops at the limit.`,
		startAll: (limit, balance) => `This chat's limit is ${limit} credits and your balance is ${balance}, so one chat can use your whole balance.`,
		reached: (scope, used, limit) => `The ${scope} limit is reached: ~${used} of ${limit} credits used.`,
		short: { limit_session: "This chat's credit limit is reached.", limit_daily: "The daily credit limit is reached.", limit_agent: "The subagent credit limit is reached.", limit_schedule: "This automation reached its limit, so the work stopped here." },
		schedule: (l) => (l.of === "credits" ? `This automation reached its limit: ~${credits(l.used, "en")} of ${credits(l.limit, "en")} credits used.` : `This automation reached its limit: it has worked for ${Math.round(l.limit / 60_000)} minutes.`),
	},
	card: {
		stop: "Stop",
		at: (folder) => `in ${folder}`,
		undo: "Undo",
		noUndo: "cannot bring this back",
		more: (n) => `${n} more lines are not shown`,
		direction: "What should it do instead?",
		answerAll: "Send the answers",
		skip: "Do not answer",
		badAnswer: "The answers do not match the questions.",
	},
	model: { auto: "Automatic (Smart)" },
	untitled: "New chat",
	moved: (from, to) => `Chat moved from ${from} to ${to}.`,
	shell: "Your command",
	run: {
		title: "Run this command on the server?",
		body: "This is your own command, not the agent's: it runs without the sandbox and without the permission check. Undo cannot bring its changes back.",
		seen: "The agent will read the result with your next message.",
		silent: "The agent does not read the result.",
		yes: "Run",
		no: "Cancel",
	},
	notice: {
		switched: (from, to, why) => `${from} ${why}. Switched to ${to}.`,
		no_checkpoint: "A checkpoint could not be made, so changes in this turn may not be undoable.",
		compaction_stopped: "This chat cannot be summarized further. Start a new chat when it is full.",
		auto_turns: "Background work finished, and waits for your message to continue.",
		sandbox_tests: "The tests seem to be blocked by the sandbox on the server.",
		bypass_off: "Bypass mode was turned off on the server. The agent asks again.",
		overcounted: (m) => `${m} was billed far above what was sent.`,
		update_failed: "The new griphub version did not pass its check, so the current one stays in use.",
		vision_no: (m) => `${m} cannot see images, so the message was not sent.`,
	},
	resume: "Continue from where it was cut off.",
	say: {
		closed: "This question is already closed.",
		changed: "The content has changed. Read it again before you answer.",
		choice: "That choice does not exist.",
		running: "The agent is still working in this chat. Stop it first, then try again.",
		in_terminal: "This chat is open in a terminal. Close it there to continue from the phone.",
		no_chat: "This chat no longer exists.",
		no_folder: "The project folder was not found on the server.",
		not_git: "This folder is not a git repository.",
		plan_old: "The files changed since this list was made. Check the new list.",
		no_entry: "That message is no longer in this chat.",
		no_output: "The output is no longer stored.",
		agent_gone: "This subagent cannot be continued: it is from an older version, or its definition was deleted.",
		kind_gone: "This subagent no longer exists.",
		kind_bad: (why) => `The subagent is not saved yet: ${why}.`,
		agent_planned: "Plan mode only reads, so a subagent that changes files cannot be used yet.",
		kind_untrusted: "This folder has things you have not trusted yet. Open a chat in this folder and approve them first.",
		agent_closing: "This subagent is writing its report. Send it again when it is done.",
		agent_busy: "This subagent may change files, so it can only start after the main agent is done.",
		nothing_to_redo: "There is no undo to take back.",
		bypass: "Bypass mode is not allowed for phones on this server. Allow it in the server's terminal: griphub server atur bypass nyala",
		shell: "Commands with ! cannot be sent as a message.",
		key: "This message contains the API key, so it was not sent.",
		model: (m) => `Model ${m} does not exist.`,
		git_busy: (what) => `This repository is in the middle of a ${what}. Finish it on the server first.`,
		git_conflict: "This repository still has conflicts. Resolve them on the server first.",
		moved: "The list of files changed. Choose again.",
		identity: "Git on the server does not know your name and email yet. Set them with git config, then try again.",
		commit: (out) => `Git refused this commit: ${out}`,
		commit_slow: "The commit took too long, so it was stopped.",
		image: "The image has not reached the server. Send it again.",
		file: "The file has not reached the server. Send it again.",
		link_tap: "The title of this site is only fetched after you tap it.",
		link_none: "The title of that link could not be fetched.",
		no_picture: "That image is no longer in this chat.",
		no_file: "That file was not found in this project.",
		many_files: "Several files have that name. Choose one of them.",
		file_outside: "That file is outside the project folder, so it cannot be opened from the phone.",
		file_secret: "This file may contain secrets, so it is not opened on the phone.",
		empty_chat: "This chat is still empty.",
		same_file: "This file is already the same as before this chat.",
		shell_off: "Commands with ! are not turned on for phones on this server. Turn them on in the server's terminal: griphub server atur perintah nyala",
		no_server: "That MCP server does not exist.",
		fact: { empty: "Write what should be remembered first.", long: "Too long to remember. Shorten it first.", secret: "This looks like a secret, so it was not saved." },
		no_fact: "That memory is no longer there.",
		folder_busy: "Another chat is changing this folder.",
		crashed: "This chat stopped unexpectedly on the server. Files that were changed are still there.",
		crashing: "This chat stopped three times in a row, so it is not reopened by itself. Try again in a moment.",
		bad_message: "The message from the app was not recognized. The app may need an update.",
		version: "This app needs an update before it can connect to the server.",
		too_large: "Too large to send.",
		rate: "Too many requests at once. Wait a moment.",
		revoked: "This device was removed from the server.",
		no_device: "That device is no longer there.",
		device_added: (n) => `${n} was just connected to this server. If that was not you, remove it in the device list.`,
		update_failed: (v) => `Version ${v} failed its check on the server, so the server stays on the old version. No chat was affected.`,
		pair_old: "This code is no longer valid. Run griphub hp again on the server.",
		pair_used: "Another phone already used this code. If that was not you, press N on the server and make a new code.",
		pair_early: "There are no four words to compare yet.",
		pair_full: "Ten phones are already connected. Remove one first with: griphub perangkat cabut <name>",
		pair_busy: "Three codes are still waiting to be used. Close one of them first.",
		pair_refused: "Refused on the server. This phone is not connected.",
		pair_differs: "The four words differ, so this phone was not connected. Make a new code on the server.",
		pair_cancelled: "Connecting was cancelled on the server.",
		pair_proof: "The proof from the app does not match, so this phone was not connected. Make a new code on the server.",
		pair_failed: "The server could not save this phone. See griphub server log, then try again.",
		no_room: (size) => `The ${bytes(size)} attachment does not fit on the server's disk. Free some space there, then send it again.`,
		disk: "The disk on the server is full, so the message was not saved.",
		no_schedule: "That automation no longer exists.",
		no_reminder: "That reminder no longer exists.",
		many_reminders: "At most 50 reminders. Remove the ones you no longer need first.",
		no_reminder_text: "Write what to be reminded of first.",
		bad_when: "That time could not be read. Choose again.",
		bad_every: "An interval is at least 5 minutes and at most 24 hours.",
		need_day: "An automation on an interval needs a daily credit limit, because it runs many times.",
		no_command: "Write the command to run.",
		need_approval: "Approve this command first, before it can run on its own.",
		check_forbidden: "Your permission rules for this project forbid this command.",
		check_always: "A command like this has to be asked about every time, so it cannot run on its own. Use one that only checks, or put it in a project script.",
		check_secret: "This command reads a secret file, so it cannot run on its own.",
		check_changed: "The script this command runs has changed since you approved it.",
		check_slow: (n) => `The command did not finish within ${n} minutes, so it was stopped.`,
		check_missing: "The program was not found or cannot run on the server.",
		command_over: (ok, code, last) => `${ok ? "Succeeded" : `Failed, code ${code}`}${last ? `: ${last}` : "."}`,
		schedule_command: (name, what) => `Automation ${name}. ${what}`,
		schedule_changed: (name) => `The automation ${name} was paused because the script it runs has changed. Open it and approve it again.`,
		past: "That time has already passed. Choose a time in the future.",
		far: "At most one year from now.",
		no_text: "Write the message first.",
		need_limit: "Every automation needs a limit, because nobody is watching it.",
		early_steps: (n) => `${n} earlier steps are not shown.`,
		many_schedules: (n) => `There are already ${n} active automations. Remove or pause one first.`,
		bad_allow: (a) => `This permission is too broad or cannot be read: ${a}. Write the whole command, for example npm run lint.`,
		one_target: "Choose one chat, or one folder for a new chat.",
		dirty: "This folder has uncommitted changes, so the branch for this automation was not made and the agent did not start.",
		schedule_paused: (name) => `The automation ${name} was paused after failing three times in a row. Check why, then resume it.`,
		schedule_chat: (name) => `The automation ${name} was paused because its chat was deleted.`,
		schedule_failed: (name, why) => `The automation ${name} failed. ${why}`.trim(),
		schedule_limit: (name) => `The automation ${name} stopped because it reached its limit.`,
		schedule_skipped: (name) => `The automation ${name} was skipped because the server was off at that time.`,
		schedule_daily: (name) => `The automation ${name} rests until tomorrow because it reached its daily credit limit.`,
		schedule_running: "This automation is still running. Wait for it, or stop it in its chat.",
		schedule_busy: "Another chat is working in this folder. Try again when it is done.",
		no_agent: (id) => `There is no subagent ${id}, or the one in that folder is not approved yet. Check Manage subagents.`,
		still_checking: "The command from the previous time was still running, so this one was skipped.",
		day_full: "This automation has reached its daily credit limit. Raise the limit, or wait until tomorrow.",
		unsupported: "Not available on this server yet.",
		internal: (n) => `Something went wrong on the server. Number ${n} is in its log.`,
	},
};

export const TEKS: Record<Lang, typeof id> = { id, en };
export type Teks = typeof id;
type Kalimat = { [K in keyof Teks["say"]]: Teks["say"][K] extends string ? K : never }[keyof Teks["say"]];

/** Galat untuk HP dalam dua bahasa; perangkat yang bertanya menentukan yang mana. */
export class Galat extends HpError {
	readonly say: (lang: Lang) => string;
	constructor(code: Code, say: Kalimat | ((lang: Lang) => string), extra: Record<string, unknown> = {}) {
		const f = typeof say === "string" ? (l: Lang) => TEKS[l].say[say] : say;
		super(code, f("id"), extra);
		this.say = f;
	}
}

export function hpLimitText(c: Exclude<BudgetCheck, { state: "ok" }>, lang: Lang): string {
	const t = TEKS[lang].limit;
	const scope = TEXT[lang].limit.scope[c.scope];
	const n = (v: number) => credits(v, lang);
	return c.state === "over" ? t.over(scope, n(c.used), n(c.limit), n(c.next)) : t.reached(scope, n(c.used), n(c.limit));
}

/** Seperti `errorText` di terminal, tetapi tanpa menyebut perintah yang hanya ada di sana. */
export function hpErrorText(e: RouterError, model: string, lang: Lang): string {
	const t = TEKS[lang].error;
	if (e.code?.startsWith("limit_")) return TEKS[lang].limit.short[e.code] ?? e.message;
	switch (e.kind) {
		case "credits_exhausted":
			return e.code === "key_limit" ? t.keyLimit : t.credits;
		case "invalid_key":
			return t.key;
		case "forbidden":
			return t.forbidden(e.recovery === "switch_model" ? model : "");
		case "network":
			return e.code === "timeout" ? t.timeout : t.network;
		case "rate_limit":
			return t.rate;
		case "model_capacity":
			return t.capacity(model);
		case "context_too_long":
			return t.context(model);
		case "content_policy":
			return t.policy(model);
		case "not_found":
			return t.notFound(model);
		case "server":
			return t.server(model);
		case "aborted":
			return TEKS[lang].stopped;
		default:
			return e.message ? `${t.request} (${e.message})` : t.request;
	}
}
