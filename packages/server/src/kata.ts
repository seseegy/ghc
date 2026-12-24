/** Kalimat perintah `griphub server`, `griphub hp`, dan `griphub perangkat` di terminal server. */

import type { Lang } from "../../cli/src/text.ts";

const id = {
	usage: `Layanan di server, supaya chat tetap jalan dan bisa dibuka dari HP:

  griphub server                 pasang dan nyalakan layanan
  griphub server status          versi, memori, dan perangkat yang tersambung
  griphub server log             catatan terakhir (tanpa isi chat)
  griphub server atur            batas giliran, chat, dan waktu diam
  griphub server berhenti        matikan layanan
  griphub server cek             periksa apakah layanan bisa jalan di sini
  griphub server kembali         pakai lagi versi sebelumnya
  griphub hp                     sambungkan HP baru
  griphub perangkat              daftar HP yang tersambung
  griphub perangkat cabut <nama> putuskan dan larang satu HP`,
	running: (pid: number | null) => `Layanan griphub sudah jalan${pid ? ` (pid ${pid})` : ""}.`,
	down: "Layanan griphub tidak jalan. Nyalakan dengan: griphub server",
	device: {
		none: "Belum ada HP yang disambungkan. Sambungkan dengan: griphub hp",
		title: "HP yang boleh masuk:",
		online: "tersambung sekarang",
		last: (ago: string) => `terakhir ${ago}`,
		never: "belum pernah tersambung",
		which: "HP mana yang dicabut? Tulis namanya, misalnya: griphub perangkat cabut hp1",
		unknown: (n: string) => `Tidak ada HP bernama ${n}.`,
		many: (n: string) => `Ada lebih dari satu HP bernama ${n}. Pakai id-nya:`,
		gone: (n: string) => `${n} dicabut. Sambungannya diputus, dan kuncinya sudah tidak berlaku.`,
	},
	hp: {
		usage: "Pakai: griphub hp [--alamat <alamat[:port]>]",
		needsTerminal: "griphub hp harus dijalankan langsung di terminal, karena kamu yang menyetujui HP-nya di sini.",
		badAddress: (a: string) => `${a} bukan alamat yang benar. Contohnya: 203.0.113.10, vps.contoh.id, atau 203.0.113.10:2222`,
		noAddress: "Alamat publik server ini tidak ketahuan.",
		askAddress: "Alamat server yang bisa dibuka dari internet (kosongkan untuk batal): ",
		noSshd: (p: number) => `Tidak ada server SSH yang menjawab di port ${p}. HP menyambung lewat SSH, jadi nyalakan dulu sshd di server ini.`,
		loose: (p: string) => `Perhatian: ${p} bisa ditulis akun lain, jadi SSH mungkin menolak kunci HP. Perbaiki dengan: chmod go-w ${p}`,
		scan: "Buka app GripHub Code di HP, tekan Sambungkan server, lalu arahkan kamera ke kode ini.",
		narrow: (n: number) => `Terminal ini terlalu sempit untuk kode QR. Lebarkan sampai ${n} kolom lalu ulangi, atau pakai tautannya.`,
		orLink: "Kalau tidak bisa memindai, tekan atau salin tautan ini di HP:",
		where: (a: string, until: string) => `Alamat server: ${a}. Kodenya berlaku sampai ${until} dan hanya sekali pakai.`,
		internal: (a: string) => `Perhatian: ${a} hanya bisa dibuka dari jaringan yang sama dengan server.`,
		change: "Kalau alamat atau portnya lain, tekan Ctrl+C lalu jalankan: griphub hp --alamat <alamat[:port]>",
		waiting: "Menunggu HP…",
		phone: (n: string) => `HP ${n} sedang menyambung…`,
		words: (n: string) => `Cocokkan empat kata ini dengan yang tampil di ${n}:`,
		compare: "Kalau HP-mu menampilkan kata lain, atau tidak menampilkan apa-apa, tekan T. Berarti yang sedang menyambung bukan HP-mu.",
		ask: "Sama? [Y/T] ",
		yes: "y",
		no: "tn",
		pressed: "Tekan juga Sama di HP kalau belum.",
		sameThere: "HP sudah menekan Sama.",
		done: (n: string) => `${n} tersambung. Lihat atau cabut kapan saja dengan: griphub perangkat`,
		over: {
			ok: "",
			refused: "Ditolak. HP itu tidak disambungkan. Untuk mencoba lagi: griphub hp",
			differs: "Di HP katanya beda, jadi tidak disambungkan. Untuk mencoba lagi: griphub hp",
			lost: "Sambungan ke HP putus sebelum selesai. Untuk mencoba lagi: griphub hp",
			expired: "Waktunya habis dan kodenya sudah tidak berlaku. Untuk kode baru: griphub hp",
			cancelled: "Dibatalkan. Kodenya sudah tidak berlaku.",
			failed: "Server gagal menyimpan HP ini. Lihat griphub server log.",
			proof: "Bukti dari HP tidak cocok, jadi tidak disambungkan. Untuk mencoba lagi: griphub hp",
		},
	},
};

const en: typeof id = {
	usage: `The service on the server, so chats keep running and open from your phone:

  griphub server                 install and start the service
  griphub server status          version, memory, and connected devices
  griphub server log             recent records (without chat content)
  griphub server atur            limits for turns, chats, and idle time
  griphub server berhenti        turn the service off
  griphub server cek             check whether the service can run here
  griphub server kembali         go back to the previous version
  griphub hp                     connect a new phone
  griphub perangkat              list the connected phones
  griphub perangkat cabut <name> disconnect and block one phone`,
	running: (pid) => `The griphub service is already running${pid ? ` (pid ${pid})` : ""}.`,
	down: "The griphub service is not running. Start it with: griphub server",
	device: {
		none: "No phone is connected yet. Connect one with: griphub hp",
		title: "Phones that may enter:",
		online: "connected now",
		last: (ago) => `last seen ${ago}`,
		never: "never connected",
		which: "Which phone should be removed? Write its name, for example: griphub perangkat cabut hp1",
		unknown: (n) => `There is no phone named ${n}.`,
		many: (n) => `More than one phone is named ${n}. Use its id:`,
		gone: (n) => `${n} was removed. Its connection is closed and its key no longer works.`,
	},
	hp: {
		usage: "Use: griphub hp [--alamat <address[:port]>]",
		needsTerminal: "griphub hp must run directly in a terminal, because you approve the phone here.",
		badAddress: (a) => `${a} is not a valid address. Examples: 203.0.113.10, vps.example.com, or 203.0.113.10:2222`,
		noAddress: "The public address of this server could not be found.",
		askAddress: "Server address that opens from the internet (leave empty to cancel): ",
		noSshd: (p) => `No SSH server answers on port ${p}. The phone connects over SSH, so start sshd on this server first.`,
		loose: (p) => `Careful: ${p} can be written by other accounts, so SSH may refuse the phone's key. Fix it with: chmod go-w ${p}`,
		scan: "Open the GripHub Code app on your phone, press Connect a server, then point the camera at this code.",
		narrow: (n) => `This terminal is too narrow for the QR code. Widen it to ${n} columns and try again, or use the link.`,
		orLink: "If you cannot scan, press or copy this link on your phone:",
		where: (a, until) => `Server address: ${a}. The code is valid until ${until} and works once.`,
		internal: (a) => `Careful: ${a} only opens from the same network as the server.`,
		change: "If the address or port is different, press Ctrl+C and run: griphub hp --alamat <address[:port]>",
		waiting: "Waiting for the phone…",
		phone: (n) => `${n} is connecting…`,
		words: (n) => `Compare these four words with the ones shown on ${n}:`,
		compare: "If your phone shows other words, or shows nothing, press N. Then the one connecting is not your phone.",
		ask: "The same? [Y/N] ",
		yes: "y",
		no: "nt",
		pressed: "Also press They match on the phone if you have not.",
		sameThere: "The phone pressed They match.",
		done: (n) => `${n} is connected. See or remove it anytime with: griphub perangkat`,
		over: {
			ok: "",
			refused: "Refused. That phone was not connected. To try again: griphub hp",
			differs: "The words differ on the phone, so it was not connected. To try again: griphub hp",
			lost: "The connection to the phone dropped before it finished. To try again: griphub hp",
			expired: "Time ran out and the code is no longer valid. For a new code: griphub hp",
			cancelled: "Cancelled. The code is no longer valid.",
			failed: "The server could not save this phone. See griphub server log.",
			proof: "The proof from the phone does not match, so it was not connected. To try again: griphub hp",
		},
	},
};

export const KATA: Record<Lang, typeof id> = { id, en };
export type Kata = typeof id;
