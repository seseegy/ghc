/** Yang baru di setiap versi, ditampilkan sekali setelah pembaruan. Tulis yang terasa oleh pengguna, bukan daftar commit. */

import type { Lang } from "./text.ts";

export const NEWS: Record<string, Record<Lang, string[]>> = {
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
