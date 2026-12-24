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
};

export const KATA: Record<Lang, typeof id> = { id, en };
export type Kata = typeof id;
