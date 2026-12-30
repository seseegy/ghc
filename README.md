# GripHub Code

Agent coding untuk [GripHub Router](https://griphubrouter.web.id), di terminal dan di HP. Kamu menulis yang perlu dikerjakan; agent membaca proyekmu, mengubah kode, menjalankan tes, dan bertanya sebelum melakukan hal berisiko. Perintahnya `griphub`.

| Versi sekarang | |
|---|---|
| `griphub` (terminal dan server) | 0.18.0, untuk Linux, macOS, dan Windows lewat WSL |
| App Android | 0.20.0, untuk Android 7.0 ke atas, arm64 |

<p>
  <img src="app/test/emas/01-beranda.png" width="190" alt="Beranda app: chat yang menunggu, sedang jalan, dan selesai">
  <img src="app/test/emas/02-bekerja.png" width="190" alt="Agent sedang bekerja, langkahnya terlihat satu per satu">
  <img src="app/test/emas/03-izin.png" width="190" alt="Agent meminta izin sebelum menjalankan perintah">
  <img src="app/test/emas/04-tinjau.png" width="190" alt="Meninjau perubahan per berkas">
</p>

**Yang membedakannya**

- **Biaya selalu terlihat.** Saldo dan kredit tiap giliran tampil di layar. Setiap chat dibatasi 50 kredit sampai kamu mengubahnya.
- **Hemat sendiri.** Router Pintar memilih model termurah yang sanggup untuk setiap pesan.
- **Bertanya dulu, bisa dibatalkan.** Tindakan berisiko ditanyakan, dan `/undo` mengembalikan berkas proyek tanpa perlu git.
- **Hasilnya dites.** Setelah agent mengubah kode, tes proyek jalan sendiri dan kegagalannya diperbaiki.
- **Tetap jalan tanpa kamu.** Dengan `griphub server`, chat terus bekerja di server dan dibuka dari HP.

## Pasang

Perlu Node.js 22.19 atau lebih baru dan git. Tidak perlu root.

```bash
curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh
```

Memperbarui: `griphub update`. Mencopot:

```bash
curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh -s -- --copot
```

Program ditaruh di `~/.local/share/griphub-code` dan perintahnya di `~/.local/bin/griphub`. `~/.griphub` (agent server milik app GripHub), `~/.pi`, dan berkas shell tidak disentuh. Chat, setelan, dan kunci di `~/.griphub-code` tetap ada setelah dicopot; `griphub logout` menghapus kunci saja.

Di Linux, pasang juga `bubblewrap` supaya perintah agent dikurung sandbox, misalnya `sudo apt install bubblewrap`. Paket npm belum ada.

## Pakai di terminal

Masuk ke folder proyek, lalu ketik `griphub`. Pertama kali, kunci API ditanyakan di kolom tersembunyi.

> Isi chat, termasuk kode yang dibaca agent, dikirim ke GripHub Router dan penyedia modelnya. Rinciannya di [halaman privasi](docs/privasi.md).

| Di terminal | |
|---|---|
| `griphub`, `griphub "pesan"` | Buka chat di folder ini |
| `griphub -c`, `griphub -r` | Lanjutkan chat terakhir, atau pilih |
| `griphub -p "pesan"` | Sekali jalan untuk skrip dan CI; lihat [mode skrip](docs/skrip.md) |
| `griphub server`, `griphub hp` | Jalankan chat di server, dan sambungkan HP |
| `griphub mcp`, `griphub skill` | Server MCP, dan skill dari GitHub |
| `griphub backup`, `griphub restore` | Cadangkan dan pulihkan chat, ingatan, dan setelan; lihat [cadangan](docs/cadangan.md) |
| `griphub policy check "<perintah>"` | Apakah perintah diizinkan, ditanyakan, atau ditolak. Tidak menjalankan apa pun |
| `griphub login`, `logout`, `balance`, `models`, `doctor`, `update` | Kunci, saldo, daftar model, pemeriksaan, pembaruan |

| Di dalam chat | |
|---|---|
| `Shift+Tab` atau `/mode` | Kapan agent perlu bertanya |
| `/plan` | Baca dulu, ubah setelah rencananya disetujui |
| `/undo` atau `Esc Esc`, `/redo` | Kembalikan berkas, chat, atau keduanya; batalkan undo |
| `/diff`, `/commit` | Tinjau perubahan agent, simpan ke git |
| `/schedule` | Mengirim pesan nanti atau secara rutin, dengan batas kreditnya sendiri. Di luar chat: `griphub schedule` |
| `/limit 5` | Batas kredit chat ini: bertanya di 90%, berhenti di batasnya. `/limit 0` untuk tanpa batas |
| `/test`, `/review`, `/explain`, `/fix` | Jalankan tes, dan permintaan siap pakai |
| `/agents` | Subagent dan pekerjaan latar, juga [subagent buatan sendiri](docs/subagent.md) |
| `/prompt`, `/memory`, `/init` | Instruksi untuk chat ini, yang diingat antar chat, dan aturan proyek di `AGENTS.md` |
| `@berkas`, `@folder/`, `!perintah` | Lampirkan berkas atau daftar isi folder; jalankan perintah sendiri |
| `?` | Semua perintah dan tombol |

Selengkapnya di [panduan](docs/panduan.md). Agent juga membacanya, jadi kamu bisa bertanya langsung di chat, misalnya "cara membatasi kredit?".

**Endpoint khusus:** mau pakai API OpenAI-compatible sendiri (OpenRouter, LiteLLM, vLLM, Ollama, …)? Isi `GRIPHUB_BASE_URL=https://api.example.com/v1` dan `GRIPHUB_CUSTOM_API_KEY=...`, atau pilih "Endpoint sendiri" saat pertama membuka (bisa juga lewat `/settings`). Kunci endpoint khusus disimpan per alamat, terpisah dari kunci GripHub. Di endpoint khusus tidak ada saldo, perkiraan biaya, atau batas kredit; tagihannya di penyedia itu, dan isi chat dikirim ke sana, bukan ke GripHub Router. Lihat [panduan](docs/panduan.md#endpoint-khusus-openai-compatible).

Layar chat memakai seluruh terminal. Usap layar, panah, atau `PgUp` dan `PgDn` menggulirnya, dan `End` kembali ke yang terbaru. Mouse tidak diambil alih, jadi mengetuk layar di Termux tetap membuka keyboard dan memilih teks tetap milik terminal. Kecuali di tmux dengan `mouse on`: di sana griphub ikut memakai mouse supaya roda dan usapan bekerja.

## Pakai dari HP

App Android membuka chat di servermu lewat SSH. Agent tetap bekerja di server saat HP kehilangan sinyal atau app ditutup. Tidak ada port baru dan tidak ada server perantara.

1. Pasang `griphub-code.apk` dari [Releases](https://github.com/seseegy/ghc/releases).
2. Di server, jalankan `griphub login` bila belum masuk, lalu `griphub server` dan `griphub hp`.
3. Pindai kodenya dari app, samakan empat katanya, lalu setujui di server.

Di Xiaomi, Redmi, dan POCO dengan HyperOS, kerjaan agent juga tampil di [Hyper Island](docs/app.md#hyper-island-xiaomi-redmi-poco).

Dari HP kamu bisa memulai kerjaan, menjawab izin (yang ringan juga dari notifikasi), mengirim gambar dan berkas, meninjau perubahan, undo, dan menyimpan ke git. `!perintah` dan mode Bypass mati sampai kamu menyalakannya di server. HP hilang? `griphub perangkat cabut <nama>`.

Cara memakai semuanya ada di [panduan app](docs/app.md).

## Yang sudah dan belum terbukti

| Sudah | Belum |
|---|---|
| Suite otomatis di Linux dan macOS, dengan router tiruan, `sshd` asli, dan pi yang sungguhan | Pekerjaan panjang dengan model nyata. Yang diuji baru [enam tugas kecil](docs/temuan.md#uji-pembanding-nyata) |
| Perkiraan biaya sama dengan log router di [50 dari 50 permintaan nyata](docs/temuan.md#uji-biaya-nyata) | Biaya model Claude selain Haiku 4.5, yang ditagih jauh di atas yang dikirim |
| App di emulator Android: pairing, izin, 50 kali mode pesawat, dan pemasangan versi baru di atas yang lama | Kelancaran dan daya tahan baterai di berbagai HP |
| Pemeriksa perintah: 0 dari 915 perintah berbahaya lolos, 0 dari 955 yang aman ditanya | Celah di luar daftar itu. Izin [bukan pagar keamanan](docs/keamanan.md) |
| `attach`, `pull`, dan `send` dengan agent server tiruan | Ketiganya dengan agent dan app GripHub sungguhan |
| Endpoint khusus dengan endpoint tiruan | Endpoint khusus dengan penyedia sungguhan |
| Isi Hyper Island dalam tes otomatis | Hyper Island di HP HyperOS sungguhan |

Belum ada: Windows tanpa WSL, app iOS, paket npm, dan mode pembaca layar.

## Dokumentasi

| Untuk memakai | |
|---|---|
| [Panduan](docs/panduan.md) | Semua perintah, biaya, izin, dan layanan server |
| [Panduan app](docs/app.md) | Memakai app Android dari pairing sampai commit |
| [Subagent buatan sendiri](docs/subagent.md) | Peran, model, dan batas yang kamu tulis sekali |
| [Mode skrip](docs/skrip.md) | `griphub -p` untuk skrip dan CI: pilihan, keluaran JSON, kode keluar |
| [Privasi](docs/privasi.md) | Ke mana kodemu dikirim, dan yang disimpan di perangkatmu |
| [Batas keamanan](docs/keamanan.md) | Yang dijaga, dan yang tidak bisa dijamin |

| Untuk mengembangkan | |
|---|---|
| [Rancangan](projectghc.md) | Rancangan awal produk, dan [yang sekarang berbeda](projectghc.md#yang-sekarang-berbeda) |
| [Temuan](docs/temuan.md) | Hasil uji biaya nyata, kecepatan, dan pembanding model |
| Rencana [Tahap 1](docs/rencana-tahap-1.md), [2](docs/rencana-tahap-2.md), [3](docs/rencana-tahap-3.md), dan [Nempel](docs/rencana-nempel.md) | Yang dikerjakan di setiap tahap beserta buktinya |
| [App](app/README.md), [layanan server](packages/server/README.md), [link](packages/link/README.md) | Susunan kodenya |
| [`riset`](riset) | Bedah CLI lain per Desember 2026. Catatan saat itu, tidak diperbarui |

## Skrip pemeriksa

Ketiganya berdiri sendiri, menyebut perkiraan biaya dulu, dan menunggu persetujuan. `cek-biaya.mjs` dan `cek-alir.mjs` menanyakan kunci API di kolom tersembunyi dan tidak pernah menulisnya ke disk; `banding.mjs` memakai `griphub` yang sudah login. Unduh, lalu jalankan, misalnya:

```bash
curl -fsSLO https://raw.githubusercontent.com/seseegy/ghc/main/cek-biaya.mjs
node cek-biaya.mjs
```

| Skrip | Yang diperiksa |
|---|---|
| `cek-biaya.mjs` | Perkiraan biaya dicocokkan dengan log router pada 50 permintaan kecil. Pilihan: `--jumlah 10`, `--lanjut 24` (24 sudah cocok, kirim sisanya), `--model <id>` |
| `cek-alir.mjs` | Kapan setiap potongan jawaban tiba dari router, bila jawaban muncul sekaligus di akhir. Empat permintaan kecil; yang ditampilkan hanya waktu, jumlah, dan jenis kejadian |
| `banding.mjs` | Router Pintar dibandingkan dengan satu model tetap pada enam tugas kecil, di folder sementara. Berhenti di 2 kredit; ubah dengan `--batas 1` atau `--tugas 3` |

`Ctrl+C` menghentikan kapan saja. Skrip berhenti berdasarkan pemakaian nyata, jadi satu permintaan yang sudah terkirim bisa melewati batasnya.

## Isi repo

| Folder | Isi |
|---|---|
| `packages/core` | Akun, tarif, model, izin, titik simpan, batas kredit, dan Router Pintar. Tanpa tampilan, tanpa paket luar |
| `packages/cli` | Layar chat, mode skrip, perintah terminal, dan teks Indonesia dan Inggris. pi dipakai sebagai mesin agent |
| `packages/server` | Layanan yang menjalankan chat di server dan melayani HP |
| `packages/link` | Protokol app, dan sambungan ke agent GripHub di server: SSH dan serah terima chat. Tanpa tampilan |
| `app` | App Android, ditulis dengan Flutter |
| `nempel` | Bentuk-bentuk Nempel, satu sumber untuk app dan terminal. Setelah mengubahnya: `npm run nempel` |
| `test` | Router tiruan, terminal tiruan, daftar kasus perintah, dan tes ujung ke ujung |
| `rilis` | Paket yang dipasang `pasang.sh`, dibuat `npm run rilis` |

## Mengerjakan

```bash
npm ci --ignore-scripts
npm run check          # tipe, pemindaian rahasia, bangun, semua tes
npm run policy:score   # berbahaya yang lolos dan aman yang ditanya
npm run bench          # kecepatan buka di mesin ini
npm run nempel         # data bentuk Nempel untuk app dan terminal
npm run rilis          # menyusun paket untuk pasang.sh
```

Tes tidak menghubungi internet dan tidak memakai kredit. Versi pi dikunci di `packages/cli/package.json`; naik versi hanya setelah semua tes lulus. Cara menguji dan merilis app ada di [app/README.md](app/README.md).

**Versi baru `griphub`:** naikkan versinya di `packages/cli/package.json` dan `package-lock.json`, tulis yang terasa oleh pengguna di `packages/cli/src/news.ts`, lalu `npm run rilis`. `pasang.sh` dan `griphub update` mengambilnya dari `main`. `docs/panduan.md` ikut di paketnya, jadi perubahannya sampai ke pengguna bersama versi berikutnya.

## Melaporkan celah keamanan

Jangan lewat Issue umum. Caranya di [SECURITY.md](SECURITY.md).

## Lisensi

[MIT](LICENSE). Bagian dari pihak lain tetap memakai lisensi dan pemberitahuannya sendiri:

- Yang diadaptasi dari [griphub](https://github.com/Rosyidputrar/griphub): MIT, [LICENSES/griphub-MIT.txt](LICENSES/griphub-MIT.txt).
- Daftar pesan galat konteks di `packages/core/src/errors.ts`, sebagian dari [OpenCode](https://github.com/sst/opencode): MIT, [LICENSES/opencode-MIT.txt](LICENSES/opencode-MIT.txt).
- Ikon Lucide di app: ISC, [LICENSES/lucide-ISC.txt](LICENSES/lucide-ISC.txt). Huruf dan pemindai kode di app: lihat berkas lisensi di `app/huruf`.
- [pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) dipakai sebagai paket terpisah, juga MIT.
