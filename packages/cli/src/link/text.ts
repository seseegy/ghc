/** Teks perintah Tahap 3 (pair, attach, send, pull), Indonesia dan Inggris. */

const id = {
	usage: `Menyambung dengan HP dan agent GripHub di server

  griphub pair [--alamat <host[:port]>]   daftarkan mesin ini ke server agent
  griphub pair --lupakan                  hapus sambungan server dari mesin ini
  griphub attach [--takeover] [--check]   lanjutkan chat yang terbuka di server
  griphub pull                            ambil chat dari server untuk dilanjutkan di sini
  griphub pull --hp                       ambil chat dari HP lewat repo griphub-sync
  griphub send server                     kirim chat ini dan perubahan kode ke server
  griphub send hp                         kirim chat ini ke HP lewat repo griphub-sync`,
	needSsh: "Perintah ssh tidak ditemukan. Pasang OpenSSH dulu (Ubuntu/Debian: sudo apt install openssh-client).",
	notPaired: "Mesin ini belum tersambung ke server. Jalankan dulu: griphub pair",
	pair: {
		intro: (name: string) => `Kunci khusus untuk mesin ini sudah siap (griphub-code@${name}).`,
		step1: "1. Di app GripHub, buka terminal server (akun agent), lalu tempel baris ini:",
		step2: "2. Baris itu mencetak kode yang diawali griphubcode1:. Tempel kode itu di sini.",
		alsoBootstrap: "   Kode griphub1: dari skrip pemasangan server juga diterima.",
		askCode: "Kode: ",
		badCode: "Kode itu tidak lengkap atau rusak. Salin satu baris utuh yang diawali griphubcode1: atau griphub1:.",
		askAddress: "Alamat server (mis. 203.0.113.5 atau vps.contohku.id:2222): ",
		badAddress: "Alamat itu tidak bisa dipakai. Tulis nama host atau IP, boleh dengan :port.",
		checking: "Memeriksa sambungan…",
		done: (label: string) => `Tersambung ke ${label}. Identitas server disimpan; bila berubah, sambungan akan berhenti.`,
		hostKind: (shared: boolean): string =>
			shared
				? "Agent di server bisa melayani HP dan mesin ini bersamaan."
				: "Agent di server melayani satu perangkat pada satu waktu: saat kamu attach, HP terputus sampai kamu keluar.",
		next: "Berikutnya: griphub attach",
		notSetup: "Tersambung, tetapi agent GripHub belum dipasang di akun itu (tidak ada griphub-attach). Pasang server agent dari app dulu.",
		forgot: "Sambungan server dihapus dari mesin ini. Kunci di server tetap terdaftar; hapus barisnya di ~/.ssh/authorized_keys server bila mesin ini tidak dipakai lagi.",
		nothing: "Belum ada sambungan server.",
		existing: (label: string) => `Mesin ini sudah tersambung ke ${label}. Mendaftar lagi akan menggantinya.`,
		cancelled: "Dibatalkan.",
	},
	link: {
		host_down: "Agent GripHub di server sedang tidak berjalan.",
		unreachable: "Server tidak terjangkau.",
		host_key_changed:
			"Identitas server berubah sejak dipasangkan. Sambungan dihentikan: bisa jadi server dipasang ulang, bisa juga ada yang menyamar. Bila kamu yakin server dipasang ulang, jalankan griphub pair lagi.",
		auth: "Server menolak kunci mesin ini. Jalankan griphub pair lagi, atau periksa ~/.ssh/authorized_keys di server.",
		not_setup: "Agent GripHub belum dipasang di akun server itu.",
		protocol: "Agent di server memakai versi protokol yang lebih baru. Perbarui ghc: griphub update",
		no_ssh: "Perintah ssh tidak ditemukan.",
		other: "Sambungan gagal.",
	},
	attach: {
		takeoverAsk: "HP akan terputus dari agent selama kamu di sini. Agent tetap bekerja. Lanjut? [y/N] ",
		connecting: (label: string) => `Menyambung ke ${label}…`,
		connected: (label: string, project: string, chat: string) => `Tersambung ke ${label} · ${project} · "${chat}"`,
		untitled: "chat tanpa nama",
		busy: "Agent sedang bekerja; jawabannya muncul di sini.",
		hidden: (n: number) => `(${n} pesan sebelumnya tidak ditampilkan)`,
		help: "Ketik pesan lalu Enter. /chats daftar chat · /stop hentikan giliran · /keluar keluar (agent tetap bekerja)",
		you: "kamu",
		dropped: (secs: number) => `Sambungan putus. Mencoba lagi dalam ${secs} dtk (Enter untuk sekarang).`,
		back: "Tersambung lagi.",
		caughtUp: "Tersambung lagi. Agent sempat dinyalakan ulang, jadi chat dimuat ulang:",
		kicked: "Perangkat lain mengambil sambungan. Agent tetap bekerja di server. Jalankan griphub attach untuk kembali.",
		failed: "Sambungan berhenti.",
		maybe: "Sambungan putus saat pesan dikirim. Pesan itu mungkin sudah sampai, jadi tidak dikirim ulang. Lihat di atas setelah tersambung lagi.",
		offline: "Belum tersambung; pesan tidak dikirim.",
		queued: "Antre: dikirim setelah giliran ini selesai.",
		hostError: (m: string) => `Server menolak: ${m}`,
		approval: (tool: string) => `Izin diminta · ${tool}`,
		reason: (r: string) => `Alasan: ${r}`,
		approvalKeys: "[y] izinkan  [n] tolak",
		approvalAsk: "Izinkan? [y/n] ",
		allowed: "Diizinkan.",
		denied: "Ditolak.",
		answeredElsewhere: "Kartu izin ini sudah dijawab atau dibatalkan.",
		chatChanged: (name: string) => `Chat yang terbuka di server berganti ke "${name}".`,
		chats: "Chat di server (hanya dilihat; yang terbuka ditandai ●):",
		noChats: "Belum ada chat.",
		switchHint: "Untuk pindah: /buka <nomor>. HP akan memuat ulang saat kamu keluar.",
		switchAsk: (name: string) => `Pindah chat di server ke "${name}"? Saat keluar, ghc mengembalikan chat semula. [y/N] `,
		switchBusy: "Agent sedang bekerja; chat tidak bisa dipindah sekarang.",
		badNumber: "Nomor itu tidak ada di daftar.",
		stopped: "Giliran dihentikan.",
		nothingToStop: "Tidak ada giliran yang berjalan.",
		ctrlC: "Ctrl+C sekali lagi atau /keluar untuk keluar. Agent di server tetap bekerja.",
		restoring: "Mengembalikan chat semula di server…",
		restartAsked: "Agent di server diminta memulai ulang saat senggang, supaya HP memuat chat yang benar.",
		stillWorking: "Agent masih bekerja di server; jawabannya tetap tersimpan di chat.",
		bye: "Keluar. Agent di server tetap berjalan.",
		error: (m: string) => `Galat: ${m}`,
		checkOk: (label: string, shared: boolean) => `${label}: siap. ${shared ? "Bisa bersamaan dengan HP." : "Satu perangkat pada satu waktu."}`,
		local: "agent di mesin ini",
	},
};

export type LinkText = typeof id;

const en: LinkText = {
	usage: `Connect with your phone and the GripHub agent on your server

  griphub pair [--alamat <host[:port]>]   register this machine with the server agent
  griphub pair --lupakan                  remove the server connection from this machine
  griphub attach [--takeover] [--check]   continue the chat that is open on the server
  griphub pull                            take a chat from the server to continue here
  griphub pull --hp                       take a chat from the phone through the griphub-sync repo
  griphub send server                     send this chat and its code changes to the server
  griphub send hp                         send this chat to the phone through the griphub-sync repo`,
	needSsh: "The ssh command was not found. Install OpenSSH first (Ubuntu/Debian: sudo apt install openssh-client).",
	notPaired: "This machine is not connected to a server yet. Run: griphub pair",
	pair: {
		intro: (name) => `A key for this machine is ready (griphub-code@${name}).`,
		step1: "1. In the GripHub app, open the server terminal (the agent's account) and paste this line:",
		step2: "2. It prints a code starting with griphubcode1:. Paste that code here.",
		alsoBootstrap: "   A griphub1: code from the server setup script works too.",
		askCode: "Code: ",
		badCode: "That code is incomplete or damaged. Copy one whole line starting with griphubcode1: or griphub1:.",
		askAddress: "Server address (e.g. 203.0.113.5 or vps.example.com:2222): ",
		badAddress: "That address can't be used. Write a host name or IP, optionally with :port.",
		checking: "Checking the connection…",
		done: (label) => `Connected to ${label}. The server's identity is saved; if it changes, the connection stops.`,
		hostKind: (shared) =>
			shared ? "The agent on the server can serve the phone and this machine at the same time." : "The agent on the server serves one device at a time: while you attach, the phone is disconnected until you leave.",
		next: "Next: griphub attach",
		notSetup: "Connected, but the GripHub agent isn't installed on that account (no griphub-attach). Set up the server agent from the app first.",
		forgot: "The server connection was removed from this machine. Its key is still listed on the server; delete its line in the server's ~/.ssh/authorized_keys if this machine won't be used again.",
		nothing: "No server connection yet.",
		existing: (label) => `This machine is already connected to ${label}. Pairing again replaces it.`,
		cancelled: "Cancelled.",
	},
	link: {
		host_down: "The GripHub agent on the server is not running.",
		unreachable: "The server can't be reached.",
		host_key_changed:
			"The server's identity changed since pairing. The connection was stopped: the server may have been reinstalled, or someone may be impersonating it. If you are sure it was reinstalled, run griphub pair again.",
		auth: "The server refused this machine's key. Run griphub pair again, or check ~/.ssh/authorized_keys on the server.",
		not_setup: "The GripHub agent isn't installed on that server account.",
		protocol: "The agent on the server uses a newer protocol. Update ghc: griphub update",
		no_ssh: "The ssh command was not found.",
		other: "The connection failed.",
	},
	attach: {
		takeoverAsk: "The phone will be disconnected from the agent while you are here. The agent keeps working. Continue? [y/N] ",
		connecting: (label) => `Connecting to ${label}…`,
		connected: (label, project, chat) => `Connected to ${label} · ${project} · "${chat}"`,
		untitled: "untitled chat",
		busy: "The agent is working; its reply shows up here.",
		hidden: (n) => `(${n} earlier messages not shown)`,
		help: "Type a message and press Enter. /chats list chats · /stop stop the turn · /keluar leave (the agent keeps working)",
		you: "you",
		dropped: (secs) => `Connection lost. Retrying in ${secs}s (Enter to retry now).`,
		back: "Reconnected.",
		caughtUp: "Reconnected. The agent was restarted, so the chat was reloaded:",
		kicked: "Another device took the connection. The agent keeps working on the server. Run griphub attach to come back.",
		failed: "The connection stopped.",
		maybe: "The connection dropped while the message was being sent. It may have arrived, so it was not sent again. Check above once reconnected.",
		offline: "Not connected; the message was not sent.",
		queued: "Queued: sent when this turn ends.",
		hostError: (m) => `The server refused: ${m}`,
		approval: (tool) => `Permission asked · ${tool}`,
		reason: (r) => `Reason: ${r}`,
		approvalKeys: "[y] allow  [n] deny",
		approvalAsk: "Allow? [y/n] ",
		allowed: "Allowed.",
		denied: "Denied.",
		answeredElsewhere: "This permission card was already answered or cancelled.",
		chatChanged: (name) => `The chat open on the server changed to "${name}".`,
		chats: "Chats on the server (view only; the open one is marked ●):",
		noChats: "No chats yet.",
		switchHint: "To switch: /buka <number>. The phone reloads when you leave.",
		switchAsk: (name) => `Switch the server's chat to "${name}"? ghc switches back when you leave. [y/N] `,
		switchBusy: "The agent is working; the chat can't be switched now.",
		badNumber: "That number isn't in the list.",
		stopped: "Turn stopped.",
		nothingToStop: "No turn is running.",
		ctrlC: "Press Ctrl+C again or type /keluar to leave. The agent on the server keeps working.",
		restoring: "Switching the server back to the original chat…",
		restartAsked: "The server agent was asked to restart when idle, so the phone loads the right chat.",
		stillWorking: "The agent is still working on the server; its reply is kept in the chat.",
		bye: "Left. The agent on the server keeps running.",
		error: (m) => `Error: ${m}`,
		checkOk: (label, shared) => `${label}: ready. ${shared ? "Works alongside the phone." : "One device at a time."}`,
		local: "the agent on this machine",
	},
};

export const LINK_TEXT = { id, en };
