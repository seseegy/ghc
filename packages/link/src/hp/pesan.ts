/**
 * Semua pesan antara layanan `griphub server` dan app di HP. Satu objek JSON per baris.
 *
 * `t` jenis pesan, `id` nomor permintaan dari app, `re` jawaban untuk permintaan mana, `chat` id chat, dan `e` id entri
 * di berkas chat. Setiap permintaan dijawab tepat sekali: `ok`, `error`, `prompt.ack` untuk pesan, atau `welcome` untuk
 * `hello`.
 */

import { any, BadShape, bool, id, int, kinds, list, nullable, num, obj, type Of, one, opt, pair, type Shape, str } from "./bentuk.ts";
import { CODES, type Code } from "./kode.ts";
import { LIMITS } from "./versi.ts";

const rid = int(0, 2 ** 53 - 1);
const chat = id();
const entry = id(64);
const ref = id(64);
const path = str(4_096, 1);
const hex64: Shape<string> = (v, at) => {
	const s = str(64, 64)(v, at);
	if (!/^[0-9a-f]{64}$/.test(s)) throw new BadShape(at, "hex expected");
	return s;
};

const host: Shape<string> = (v, at) => {
	const s = str(100, 1)(v, at);
	if (!/^(?:ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa) [A-Za-z0-9+/]{43}$/.test(s)) throw new BadShape(at, "host key expected");
	return s;
};

export const MODES_HP = ["ask_risky", "ask_all", "plan", "bypass"] as const;
export const THINKING = ["off", "low", "medium", "high", "max"] as const;

/** Gambar disebut dengan sidiknya; isinya sudah dikirim lewat `blob.put`. */
const image = obj({ sha: hex64, mime: one("image/png", "image/jpeg", "image/webp", "image/gif") });

/** Berkas lain, dikirim dengan cara yang sama. Namanya hanya nama, tanpa folder. */
const file = obj({ sha: hex64, name: str(200, 1), size: int(1, LIMITS.attachment) });

/** Sekali di `at`, atau berulang pada jam `time` WIB; `day` 0 = Minggu. */
const when = obj({ kind: one("once", "daily", "workdays", "weekly"), at: opt(int()), time: opt(str(5, 5)), day: opt(int(0, 6)) });

/**
 * Waktu otomasi. `every`: tiap sekian menit, di antara jam `from` dan `to` bila disebut. `days`: beberapa hari dan beberapa
 * jam `times`. Keduanya hanya bila server bisa `check`.
 */
const rhythm = obj({
	kind: one("once", "daily", "workdays", "weekly", "every", "days"), at: opt(int()), time: opt(str(5, 5)), day: opt(int(0, 6)),
	every: opt(int(1, 1_440)), from: opt(str(5, 5)), to: opt(str(5, 5)), days: opt(list(int(0, 6), 7)), times: opt(list(str(5, 5), 24)),
});

const prompt = { ref, text: str(LIMITS.text), images: opt(list(image, LIMITS.attachments)), files: opt(list(file, LIMITS.attachments)) };

// --- dari app ---------------------------------------------------------------------------------------------------------

export const fromPhone = kinds("t", {
	hello: { id: rid, v: int(1, 1_000), app: str(40, 1), lang: one("id", "en"), tz: opt(str(64)), can: opt(list(str(32), 64)) },
	ping: { id: rid, bg: opt(bool) },
	/** Jawaban untuk `ping` dari layanan. */
	pong: {},
	"chats.list": { id: rid, q: opt(str(200)), folder: opt(path), archived: opt(bool), after: opt(str(80)), limit: opt(int(1, 200)) },
	"chat.new": { id: rid, folder: path, model: opt(str(200, 1)), thinking: opt(one(...THINKING)), mode: opt(one(...MODES_HP)), ...prompt, shared: opt(bool) },
	/** [peek]: isinya dibutuhkan widget atau notifikasi, bukan dibaca orang, jadi chatnya tetap belum dibaca. */
	"chat.open": { id: rid, chat, after: opt(entry), limit: opt(int(1, 1_000)), peek: opt(bool) },
	"chat.older": { id: rid, chat, before: entry, limit: opt(int(1, 1_000)) },
	"chat.close": { id: rid, chat },
	prompt: { id: rid, chat, ...prompt, how: one("steer", "queue"), shared: opt(bool) },
	/** Melanjutkan giliran yang terputus, beserta pesan yang belum sempat dibaca. */
	"chat.continue": { id: rid, chat, ref, shared: opt(bool) },
	"queue.change": { id: rid, chat, ref, do: one("now", "remove") },
	/** [answers]: jawaban per pertanyaan untuk kartu `ask`, sebagai nomor pilihannya dan tulisan sendiri. */
	answer: { id: rid, chat, q: id(), choice: id(), note: opt(str(20_000)), seen: str(16, 16), answers: opt(list(obj({ picked: list(int(0, 4), 5), own: opt(str(20_000)) }), 10)) },
	stop: { id: rid, chat, what: one("turn", "job", "agent", "wrap"), which: opt(str(200, 1)) },
	set: { id: rid, chat, model: opt(str(200, 1)), thinking: opt(one(...THINKING)), mode: opt(one(...MODES_HP)) },
	/**
	 * `daily` untuk semua chat, `session` untuk satu chat. Nol berarti tanpa batas. `brake`: bertanya saat satu giliran jauh
	 * lebih mahal dari biasanya; hanya bila `account` menyebutnya.
	 */
	"limits.set": { id: rid, daily: opt(num(0, 1_000_000)), chat: opt(chat), session: opt(num(0, 1_000_000)), brake: opt(bool) },
	output: { id: rid, chat, call: str(200, 1), from: opt(int()) },
	diff: { id: rid, chat, path: opt(path) },
	"diff.mark": { id: rid, chat, ids: list(str(200, 1), 5_000), on: bool },
	"undo.plan": { id: rid, chat, e: entry },
	undo: { id: rid, chat, e: entry, what: one("both", "files", "chat"), plan: opt(id()) },
	/** Tanpa `plan`: menghitung dulu. Dengan `plan`: menjalankannya. */
	redo: { id: rid, chat, plan: opt(id()) },
	"commit.plan": { id: rid, chat },
	"commit.title": { id: rid, chat, paths: list(path, 5_000) },
	commit: { id: rid, chat, paths: list(path, 5_000), message: str(20_000, 1) },
	"chat.name": { id: rid, chat, name: str(200) },
	"chat.archive": { id: rid, chat, on: bool },
	"chat.delete": { id: rid, chat },
	"chat.fork": { id: rid, chat, e: entry },
	"chat.compact": { id: rid, chat },
	/** Isi satu gambar di chat: di pesan pengguna (`e`) atau di hasil tool (`call`). `small`: diperkecil untuk pratinjau. */
	image: { id: rid, chat, e: opt(entry), call: opt(str(200, 1)), i: int(0, 100), small: opt(bool), from: opt(int()) },
	/** Gambar, berkas, atau tautan di chat ini, terbaru lebih dulu. `after`: `key` terakhir yang sudah diterima. */
	media: { id: rid, chat, kind: one("image", "file", "link"), after: opt(str(5_000, 1)), limit: opt(int(1, 200)) },
	/** Judul dan status satu tautan. Selain GitHub hanya diambil bila `open`: pengguna mengetuknya. */
	link: { id: rid, chat, url: str(2_000, 1), open: opt(bool) },
	/** Isi satu berkas proyek, hanya untuk dibaca. `path` boleh hanya sebagian, asal cocok dengan satu berkas. */
	"file.read": { id: rid, chat, path, from: opt(int()) },
	/** Isi konteks, biaya, dan prompt chat ini. */
	"chat.info": { id: rid, chat },
	/** Prompt pengguna untuk chat ini; kosong berarti dihapus. */
	"chat.prompt": { id: rid, chat, text: str(LIMITS.text) },
	"chat.export": { id: rid, chat },
	/** Semua subagent di chat ini, atau pekerjaan salah satunya. */
	agents: { id: rid, chat, which: opt(str(200, 1)) },
	/**
	 * Pesan ke satu subagent: disisipkan bila ia sedang bekerja, atau menjadi tugas susulan. Tanpa `text`: yang terputus
	 * dilanjutkan.
	 */
	"agent.send": { id: rid, chat, which: str(200, 1), text: opt(str(20_000, 1)) },
	/** Memberi tugas langsung ke satu subagent bernama. Tanpa `task` hanya untuk peninjau: ia memeriksa perubahan di folder itu. */
	"agent.start": { id: rid, chat, kind: str(40, 1), task: opt(str(20_000, 1)) },
	/** Subagent bernama untuk satu chat atau folder; tanpa keduanya hanya yang bawaan dan buatan sendiri. */
	"agent.kinds": { id: rid, chat: opt(chat), folder: opt(path) },
	/** Menyimpan subagent buatan sendiri. `old`: yang diubah. `folder`: ditulis di folder itu, bukan untuk semua proyek. */
	"agent.save": {
		id: rid, folder: opt(path), old: opt(str(40, 1)), name: str(200, 1), about: str(2_000, 1), profile: one("read", "full"), model: str(200, 1),
		commands: list(str(1_000, 1), 50), paths: list(str(1_000, 1), 50), credits: opt(num(0, 1_000_000)), minutes: opt(int(1, 1_440)), text: str(20_000),
	},
	"agent.erase": { id: rid, folder: opt(path), kind: str(40, 1) },
	"job.log": { id: rid, chat, job: int(), from: opt(int()) },
	/** Mengembalikan satu berkas ke keadaan sebelum chat ini. Tanpa `plan`: menghitung dulu. */
	"undo.file": { id: rid, chat, path, plan: opt(id()) },
	/** `again`: tesnya pernah ditolak, dan sekarang diizinkan. */
	test: { id: rid, chat, again: opt(bool) },
	/** Tanpa `do`: hanya daftarnya. `old` fakta yang diubah atau dihapus. */
	memory: { id: rid, chat, do: opt(one("add", "edit", "remove")), scope: opt(one("project", "user")), text: opt(str(2_000)), old: opt(str(2_000)) },
	skills: { id: rid, chat },
	mcp: { id: rid, chat, name: opt(str(200, 1)), do: opt(one("again", "off")) },
	/** `!perintah` pengguna sendiri. `silent`: hasilnya tidak dibaca agent (`!!`). */
	shell: { id: rid, chat, command: str(20_000, 1), silent: opt(bool) },
	/** Tanda di daftar chat. `mute` dan `unread` hanya untuk perangkat ini. */
	"chat.mark": { id: rid, chat, pin: opt(bool), mute: opt(bool), unread: opt(bool) },
	/** Nama berkas dan folder proyek yang cocok, untuk `@`. */
	files: { id: rid, chat: opt(chat), folder: opt(path), q: str(200) },
	folders: { id: rid, path: opt(path), q: opt(str(200)) },
	models: { id: rid },
	/** Mode yang boleh dipilih dari HP di server ini. */
	modes: { id: rid },
	/** Pesan terjadwal di server ini, atau hanya yang menuju `chat`. */
	schedules: { id: rid, chat: opt(chat) },
	/** Tanpa `sched`: jadwal baru. Tepat salah satu dari `chat` dan `folder`: yang kedua berarti chat baru setiap kali. */
	"schedule.save": {
		id: rid, sched: opt(id()), name: opt(str(200)), text: str(LIMITS.text, 1), chat: opt(chat), folder: opt(path),
		when: rhythm,
		credits: num(0, 1_000_000), minutes: opt(num(0, 1_440)), perm: one("read", "ask", "bypass"), allow: opt(list(str(200), 50)), answer: opt(num(0, 1_440)), late: opt(one("run", "skip")), branch: opt(bool),
		/** Untuk chat baru; tanpa ini memakai bawaan server. */
		model: opt(str(200, 1)), thinking: opt(one(...THINKING)),
		/** Batas kredit semua jalannya dalam sehari, nol berarti tanpa; dan yang dilakukan bila satu langkah butuh izin. Hanya bila server bisa `automation`. */
		perDay: opt(num(0, 1_000_000)), need: opt(one("deny", "wait")),
		/**
		 * Perintah yang dijalankan server sendiri, tanpa model: agent hanya dibangunkan bila hasilnya sesuai `on`. Dengan `only`
		 * tidak ada agent, dan `on` berarti kapan dikabarkan. `approved`: pengguna baru saja menyetujuinya. Hanya bila server
		 * bisa `check`.
		 */
		check: opt(obj({ command: str(2_000, 1), on: one("failed", "ok", "changed", "always"), approved: opt(bool) })), only: opt(bool),
		/** Nama subagent yang mengerjakannya; kosong berarti agent utama. Hanya bila server bisa `automation.agent`. */
		agent: opt(str(40)),
	},
	/** `run`: jalankan sekali sekarang, tanpa menggeser waktu berikutnya. `approve`: perintahnya disetujui lagi setelah isinya berubah. */
	"schedule.do": { id: rid, sched: id(), do: one("pause", "resume", "remove", "run", "approve") },
	/** Dua puluh jalan terakhir satu jadwal, terbaru lebih dulu. */
	"schedule.history": { id: rid, sched: id() },
	/** Mengizinkan satu perintah yang tadinya ditolak, hanya untuk jadwal ini. */
	"schedule.allow": { id: rid, sched: id(), rule: str(200, 1) },
	/** Bahan pengingat di HP: yang perlu ditinjau, keadaan server, dan pengingat buatan sendiri. */
	reminders: { id: rid },
	/** Tanpa `remind`: pengingat baru. `chat`: yang dibuka bila ditekan. */
	"reminder.save": { id: rid, remind: opt(id()), text: str(2_000, 1), chat: opt(chat), when },
	"reminder.remove": { id: rid, remind: id() },
	/** Siapa yang menulis saran pesan berikutnya: `session`, `cheapest`, `off`, atau id model. Tanpa `to`: hanya bacaannya. */
	suggest: { id: rid, to: opt(str(120, 1)) },
	account: { id: rid },
	/** Aktivitas per hari setahun terakhir, atau chat di satu hari. `folder`: hanya proyek itu. */
	activity: { id: rid, folder: opt(path) },
	"activity.day": { id: rid, day: str(10, 10), folder: opt(path) },
	"blob.put": { id: rid, sha: hex64, size: int(1, LIMITS.attachment), i: int(), n: int(1), data: str(Math.ceil(LIMITS.blobChunk / 3) * 4) },
	devices: { id: rid },
	"device.remove": { id: rid, device: id() },
	/** Dari app yang sudah tersambung, untuk HP lain. `host`: jenis dan sidik kunci server yang dikenal app ini. */
	"pair.start": { id: rid, host },
	/** Persetujuan di sisi server untuk pairing yang dimulai dari app ini. */
	"pair.approve": { id: rid, pairing: id(), ok: bool },
	/** Tiga pesan berikut hanya berlaku di sambungan pairing. `commit` mengikat angka acak dan kunci publik HP. */
	"pair.hello": { id: rid, v: int(1, 1_000), app: str(40, 1), lang: one("id", "en"), name: str(200), commit: hex64 },
	"pair.reveal": { id: rid, nonce: hex64, key: str(300, 1) },
	"pair.same": { id: rid, ok: bool },
	notify: { id: rid, kind: one("off", "ntfy", "apple"), token: opt(str(500)) },
});
export type FromPhone = Of<typeof fromPhone>;
export type PhoneKind = FromPhone["t"];
export type Phone<K extends PhoneKind> = Extract<FromPhone, { t: K }>;

// --- isi satu entri ---------------------------------------------------------------------------------------------------

const testNames = list(str(500), 200);
export const block = kinds("k", {
	/** `device`: id perangkat pengirimnya; namanya dari `devices`. `job`: dikirim jadwal, bukan diketik. */
	user: { text: str(1 << 24), images: opt(list(obj({ mime: str(40), size: int() }), LIMITS.attachments)), files: opt(list(obj({ name: str(200), size: int() }), LIMITS.attachments)), ref: opt(ref), device: opt(str(80)), job: opt(obj({ name: str(200), at: int() })) },
	text: { md: str(1 << 24) },
	call: { call: str(200), title: str(4_000), tool: str(200), arg: opt(str(20_000)) },
	/** `state`: ditolak atau dihentikan, bukan gagal. `why`: arahan yang menyertai penolakannya. */
	result: { call: str(200), ok: bool, state: opt(one("denied", "stopped")), /** Ditolak sendiri karena giliran jadwal tidak ditunggui. */ auto: opt(bool), why: opt(str(20_000)), side: opt(str(200)), tail: opt(str(16_384)), more: opt(bool), ms: opt(int()), diff: opt(pair(int(), int())), images: opt(int()) },
	thought: { ms: int(), atMost: opt(bool), text: opt(str(16_384)) },
	turn: {
		ms: int(), at: int(), models: list(str(200)), auto: bool, requests: int(), tokens: int(), credits: num(0), agents: num(0), settled: bool, aborted: bool,
		/** Token keluaran dan lama fase menulisnya saja, untuk `tok/s`. Tidak ada: tanpa teks, tidak terukur, atau server lama. */
		written: opt(obj({ tokens: int(1), ms: int(1) })),
		/** Kenapa Router Pintar memilih model itu. */
		why: opt(str(1_000)), changed: bool, unsent: opt(bool), error: opt(obj({ kind: str(40), text: str(4_000) })), tests: opt(str(4_000)),
		/** Nama jadwal yang memulainya. */
		job: opt(str(200)),
		/** Yang dilewati karena butuh izin. `rule`: bisa diizinkan dengan `schedule.allow`. */
		refused: opt(list(obj({ what: str(200), rule: opt(str(200)) }), 20)),
	},
	tests: { status: str(20), clean: bool, line: str(4_000), notes: list(str(2_000), 20), failed: testNames, tail: opt(str(16_384)) },
	undo: { what: one("both", "files", "chat"), files: int(), label: opt(str(200)) },
	redo: { what: one("both", "files", "chat"), files: int() },
	compact: { tokens: int() },
	model: { from: opt(str(200)), to: str(200), why: opt(str(1_000)) },
	news: { job: int(), title: str(500), state: str(20), code: nullable(int(-1_000, 1_000)), ms: int() },
	/** Jenis yang belum dikenal app: cukup tampilkan kalimatnya. */
	/** `ask`: pertanyaan agent beserta jawabannya. `agents`: laporan subagent yang tidak ditunggu; `undo`: tugas dari pengguna yang bisa dituju `undo.plan`. [text] memuat isi yang sama untuk app yang belum mengenalnya. */
	note: { text: str(4_000), agents: opt(list(obj({ id: str(200), title: str(500), state: str(20), ms: int(), credits: num(0), line: opt(str(500)), by: opt(str(20)), undo: opt(entry) }), 50)), ask: opt(obj({ items: list(obj({ q: str(1_000), a: list(str(200), 5), own: opt(str(20_000)) }), 10), said: opt(str(20_000)), none: opt(bool), auto: opt(bool) })) },
});
export type Block = Of<typeof block>;
export type BlockOf<K extends Block["k"]> = Extract<Block, { k: K }>;

// --- pertanyaan -------------------------------------------------------------------------------------------------------

export const QUESTIONS = ["permission", "budget", "loop", "plan", "site", "mcp", "secret", "vision", "brake", "remember", "tests", "trust", "empty", "shell", "ask", "remind", "automation"] as const;
export type QuestionKind = (typeof QUESTIONS)[number];

const line = str(200_000);
/** Satu baris isi kartu. Tepat satu kolom terisi. */
const cardLine = obj({ text: opt(line), dim: opt(line), code: opt(line), md: opt(line), path: opt(line), add: opt(line), del: opt(line), warn: opt(line) });
const fact: Shape<[string, string] | [string, string, "warn" | "bad"]> = (v, at) => {
	if (!Array.isArray(v) || v.length < 2 || v.length > 3) throw new BadShape(at, "fact expected");
	const base = [str(200)(v[0], `${at}[0]`), str(20_000)(v[1], `${at}[1]`)] as const;
	return v.length === 3 ? [...base, one("warn", "bad")(v[2], `${at}[2]`)] : [...base];
};
const option = obj({
	id: id(),
	label: str(2_000, 1),
	detail: opt(str(2_000)),
	/** Tombol yang ditonjolkan. */
	main: opt(bool),
	/** Harus ditahan, bukan ditekan. */
	hold: opt(bool),
	/** Meminta tulisan; isinya contoh di kolomnya. */
	note: opt(obj({ title: str(500), hint: opt(str(500)), text: opt(str(20_000)), needed: opt(bool) })),
	/** Meminta sidik jari di app. */
	unlock: opt(bool),
	/** Menghentikan giliran. */
	stop: opt(bool),
});
/** Pertanyaan agent. Isinya juga tertulis di `body` dan `options`, jadi app lama tetap bisa menampilkan dan menjawabnya. */
const asks = list(obj({ question: str(1_000, 1), header: opt(str(60)), multiple: opt(bool), options: list(obj({ label: str(200, 1), detail: opt(str(500)), recommended: opt(bool) }), 5) }), 10);
export const card = obj({ title: str(2_000, 1), tone: opt(one("warn", "bad")), body: list(cardLine, 5_000), facts: opt(list(fact, 20)), options: list(option, 12), ask: opt(asks) });
export type Card = Of<typeof card>;
export type CardLine = Card["body"][number];
export type CardOption = Card["options"][number];

const who = obj({ device: opt(id()), name: str(200) });
/** `until`: sesudah itu dianggap ditolak dan kerjanya lanjut; hanya di giliran jadwal. */
export const question = obj({ q: id(), kind: str(40, 1), at: int(), until: opt(int()), card });
export type Question = Of<typeof question>;

// --- keadaan hidup ----------------------------------------------------------------------------------------------------

export const PHASES = ["idle", "starting", "waiting", "thinking", "writing", "tools", "tests", "retrying", "compacting", "queued", "cut"] as const;
export type Phase = (typeof PHASES)[number];

const state = {
	phase: one(...PHASES),
	/** Langkah ke berapa dari berapa, menurut daftar langkah agent. */
	step: opt(pair(int(), int())),
	steps: opt(list(obj({ text: str(2_000), state: one("todo", "active", "done") }), 200)),
	since: opt(int()),
	credits: opt(num(0)),
	model: opt(str(200)),
	/** Kenapa Router Pintar memilih model itu. */
	why: opt(str(1_000)),
	/** Percobaan ulang ke router. */
	retry: opt(obj({ until: int(), attempt: int(), of: int(), why: str(1_000) })),
	/** Urutan di antrean, mulai dari 1. */
	place: opt(int(1)),
	/** Giliran terputus: kapan, dan apakah layanan atau proses chatnya yang mati. */
	cut: opt(obj({ at: int(), why: one("restart", "crash") })),
	/** Saran pesan berikutnya. `text` mengisi kolom tulis; `ai`: ditulis model. */
	next: opt(list(obj({ label: str(200, 1), text: str(200, 1), ai: opt(bool) }), 3)),
};
export const live = obj(state);
export type Live = Of<typeof live>;

const queued = obj({ ref, text: str(1 << 24), how: one("steer", "queue"), device: opt(str(80)), images: opt(int()) });
export type Queued = Of<typeof queued>;
const settings = obj({ model: str(200), thinking: one(...THINKING), mode: str(20), context: opt(nullable(num(0, 1))) });
export type ChatSettings = Of<typeof settings>;

const agent = obj({ id: str(200), title: str(500), profile: str(20), state: str(20), model: opt(str(200)), ms: int(), credits: num(0), calls: int(), last: opt(str(2_000)), no: opt(int()), back: opt(bool), by: opt(str(20)), as: opt(str(200)) });
export type AgentLine = Of<typeof agent>;
const job = obj({ id: int(), title: str(500), state: str(20), code: nullable(int(-1_000, 1_000)), started: int(), ended: opt(int()), tail: opt(str(4_096)) });
export type JobLine = Of<typeof job>;
const open = obj({ call: str(200), title: str(4_000), tool: str(200), at: int(), out: opt(str(8_192)) });

export const row = obj({
	chat,
	title: str(1_000),
	folder: str(4_096),
	branch: opt(str(500)),
	state: one("waiting", "running", "queued", "cut", "done", "terminal"),
	/** Satu baris keterangan: pertanyaannya, langkahnya, atau hasil terakhir. */
	line: opt(str(1_000)),
	at: int(),
	tip: opt(entry),
	unread: opt(bool),
	archived: opt(bool),
	pinned: opt(bool),
	/** Tidak ada notifikasi di perangkat ini. */
	muted: opt(bool),
	/** Cara giliran terakhir berakhir, selama prosesnya masih mengingatnya. */
	over: opt(one("ok", "failed", "stopped")),
	messages: opt(int()),
	/** Kapan kerja yang sedang jalan dimulai. */
	since: opt(int()),
});
export type ChatRow = Of<typeof row>;

const code: Shape<Code> = one(...(Object.keys(CODES) as Code[]));

// --- dari layanan -----------------------------------------------------------------------------------------------------

export const fromServer = kinds("t", {
	welcome: { re: rid, v: int(1), versi: str(40), epoch: id(), nama: str(200), device: id(), lang: one("id", "en"), can: list(str(32), 64), minApp: str(40), now: int() },
	ok: { re: rid, data: opt(any) },
	error: { re: opt(rid), chat: opt(chat), code, text: str(20_000), retry: bool, kind: opt(str(40)), data: opt(any) },
	/** Potongan jawaban `ok` yang panjang: `data` digabung urut lalu dibaca sebagai JSON. */
	part: { re: rid, i: int(), n: int(1), data: str(1 << 24) },
	/** Tanda hidup; app membalas `pong`. */
	ping: {},
	chats: { rows: list(row), more: bool, next: opt(str(80)) },
	"chat.meta": { row },
	"chat.gone": { chat },
	snapshot: {
		chat, tip: nullable(entry),
		live: obj({ ...state, open: list(open), text: str(1 << 24), thought: opt(str(1 << 24)), question: nullable(question), queue: list(queued), jobs: list(job), agents: list(agent), tests: opt(obj({ command: str(4_000), tail: opt(str(8_192)) })) }),
		set: settings,
		/** Hanya bisa dibaca: sedang dibuka di terminal. */
		terminal: opt(bool),
		/** Masih ada entri yang lebih lama dari yang pertama dikirim. Tidak ada berarti app hanya menyusul, dan tahunya tetap. */
		older: opt(bool),
	},
	/** Cabang aktifnya berganti: entri sesudah `tip` tidak berlaku lagi, dan gantinya segera datang. Null berarti semuanya. */
	reset: { chat, tip: nullable(entry) },
	entry: { chat, e: entry, up: opt(nullable(entry)), at: int(), v: list(block, 1_000) },
	delta: { chat, k: one("text", "thought", "output", "tests"), call: opt(str(200)), add: opt(str(1 << 24)), set: opt(str(1 << 24)) },
	step: { chat, call: str(200), do: one("start", "end"), title: opt(str(4_000)), tool: opt(str(200)), at: opt(int()), ok: opt(bool), side: opt(str(200)), ms: opt(int()) },
	state: { chat, ...state },
	set: { chat, set: settings },
	question: { chat, q: id(), kind: str(40, 1), at: int(), until: opt(int()), card },
	"question.closed": { chat, q: id(), choice: opt(nullable(id())), label: opt(str(2_000)), by: opt(who) },
	"prompt.ack": { re: opt(rid), chat, ref, stage: one("saved", "read", "returned"), e: opt(entry), text: opt(str(1 << 24)) },
	queue: { chat, items: list(queued) },
	agent: { chat, agent },
	job: { chat, job },
	tests: { chat, state: one("running", "done"), command: opt(str(4_000)), line: opt(str(4_000)), status: opt(str(20)), clean: opt(bool), more: opt(bool) },
	notice: { chat: opt(chat), code: id(), text: str(4_000) },
	account: { balance: nullable(num()), today: num(0), daily: num(0), at: opt(int()), brake: opt(bool) },
	bye: { why: one("updating", "stopping", "revoked", "replaced"), text: opt(str(2_000)) },
	/** Permintaan pairing yang menunggu persetujuan app ini. */
	"pair.ask": { pairing: id(), name: str(200), words: list(str(40), 4) },
	"pair.over": { pairing: id(), ok: bool, name: opt(str(200)), why: opt(str(40)) },
	/** Di sambungan pairing: angka acak layanan, dibalas `pair.reveal`. */
	"pair.nonce": { re: rid, nonce: hex64, nama: str(200), versi: str(40) },
	/** Kedua sisi setuju. App menyambung lagi dengan kunci tetapnya. */
	"pair.done": { device: id(), name: str(200) },
});
export type FromServer = Of<typeof fromServer>;
export type ServerKind = FromServer["t"];
export type Server<K extends ServerKind> = Extract<FromServer, { t: K }>;

/** Membaca satu baris dari HP. Melempar [BadShape] tanpa pernah menyertakan isi pesannya. */
export function readPhone(line: string): FromPhone {
	return fromPhone(JSON.parse(line), "");
}

export function readServer(line: string): FromServer {
	return fromServer(JSON.parse(line), "");
}
