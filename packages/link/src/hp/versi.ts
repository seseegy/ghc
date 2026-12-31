/** Versi bahasa antara layanan di server dan app di HP, serta batas yang dipegang kedua sisi. */

/** Naik hanya kalau pesan lama berubah arti. Menambah kolom atau jenis pesan tidak menaikkannya. */
export const HP_VERSION = 1;

/** App yang lebih lama dari ini diminta memperbarui diri; chatnya tetap bisa dibaca dari simpanannya. */
export const MIN_APP = "0.1.0";

/** Yang bisa dilakukan layanan ini. App menyembunyikan tombol yang tidak ada di sini. */
export const SERVER_CAN = [
	"undo", "commit", "jobs", "agents", "fork", "blob", "pair",
	"image", "file", "find", "read", "info", "prompt", "export", "agent", "log", "undo.file", "test", "memory", "skills", "mcp", "mark", "shell", "bypass", "guide", "activity", "peek", "schedule", "remind", "suggest", "automation", "check", "media", "link", "agent.send", "agent.kinds", "automation.agent", "attach.any",
] as const;

const MB = 1024 * 1024;

export const LIMITS = {
	/** Satu baris dari HP. */
	line: MB,
	/** Jawaban yang lebih panjang dari ini dipecah menjadi `part`. */
	part: 256 * 1024,
	/** Yang boleh menunggu terkirim ke satu HP. */
	outgoing: 4 * MB,
	/** Ukuran dan jumlah lampiran hanya dibatasi disk server; angka ini sekadar penjaga bentuk pesan. */
	attachment: 2 ** 40,
	attachments: 2_000,
	/** Satu potongan isi gambar atau berkas ke HP, dalam huruf base64. */
	piece: 512 * 1024,
	/** Isi satu potongan gambar sebelum base64. */
	blobChunk: 512 * 1024,
	perSecond: 50,
	devices: 10,
	/** Panjang satu pesan pengguna. */
	text: 512 * 1024,
} as const;

/** Waktu dalam milidetik. */
export const TIMES = {
	/** Sambungan yang belum menyapa ditutup. */
	hello: 15_000,
	/** Sepi selama ini: layanan mengirim `ping`. */
	ping: 15_000,
	/** HP tidak mengirim apa pun selama ini: sambungannya dianggap mati. */
	silent: 45_000,
	/** Jarak antar-kiriman tulisan yang mengalir. */
	delta: 50,
} as const;

/** `1.2.10` lebih baru dari `1.2.9`. Akhiran seperti `-uji.1` diabaikan. */
export function olderThan(a: string, b: string): boolean {
	const parts = (v: string) => (v.split("-")[0] ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
	const [x, y] = [parts(a), parts(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
	return false;
}
