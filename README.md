# GripHub Code

Coding agent di terminal untuk [GripHub Router](https://griphubrouter.web.id), dengan app Android untuk membuka chat yang sama dari HP. Perintahnya `griphub`.

**Status: Tahap 3 (menyambung dengan HP), versi uji.** `griphub pair`, `attach`, `pull`, dan `send` sudah lulus uji dengan agent server tiruan dan `sshd` asli; dengan agent dan app sungguhan belum dicoba. Sebelumnya, Tahap 2 (fitur pembeda): semua fitur utamanya sudah ada dan lulus tes dengan router tiruan; dengan model nyata baru enam tugas kecil yang diuji. Belum ada di npm. Rancangannya di [projectghc.md](projectghc.md), daftar yang sudah terbukti dan yang kurang di rencana kerja [Tahap 1](docs/rencana-tahap-1.md#daftar-periksa-p1) dan [Tahap 2](docs/rencana-tahap-2.md#daftar-periksa-p2).

## Pasang

Perlu Node.js 22.19 atau lebih baru dan git. Tidak perlu root.

```bash
curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh
```

Program ditaruh di `~/.local/share/griphub-code` dan perintahnya di `~/.local/bin/griphub`. `~/.griphub` (agent server milik app), `~/.pi`, dan berkas shell tidak disentuh. Mencopot:

```bash
curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh -s -- --copot
```

Chat, setelan, dan kunci di `~/.griphub-code` tetap ada setelah dicopot. `griphub logout` menghapus kunci saja.

## Pakai

Masuk ke folder proyek, lalu ketik `griphub`. Pertama kali, kunci API ditanyakan di kolom tersembunyi.

Isi chat, termasuk kode yang dibaca agent, dikirim ke GripHub Router dan penyedia modelnya. Rinciannya di [halaman privasi](docs/privasi.md).

| Di terminal | |
|---|---|
| `griphub`, `griphub "pesan"` | Buka chat di folder ini |
| `griphub -c`, `griphub -r` | Lanjutkan chat terakhir, atau pilih |
| `griphub -p "pesan"` | Sekali jalan untuk skrip; lihat [mode skrip](projectghc.md#9-mode-skrip-dan-ci) |
| `griphub mcp`, `griphub skill` | Server MCP dan skill dari GitHub: `list`, `add`, `remove` |
| `griphub login`, `logout`, `balance`, `models`, `doctor`, `update` | |
| `griphub policy check "<perintah>"` | Apakah perintah diizinkan, ditanyakan, atau ditolak. Tidak menjalankan apa pun |

| Di dalam chat | |
|---|---|
| `/limit 5` | Batas kredit chat ini: bertanya di 90%, berhenti di batasnya. Bawaannya 50 kredit per chat; `/limit 0` untuk tanpa batas |
| `/undo` atau `Esc Esc` | Kembalikan berkas, chat, atau keduanya |
| `/diff`, `/commit`, `/redo` | Tinjau perubahan agent, simpan ke git, batalkan undo |
| `/test` | Jalankan tes proyek. Setelah agent mengubah kode, tesnya jalan sendiri dan kegagalannya diperbaiki |
| `/agents` | Subagent dan pekerjaan latar |
| `/prompt` | Instruksimu sendiri untuk chat ini, atau `griphub --prompt "<teks>"` |
| `/context`, `/memory` | Isi konteks dan biayanya; yang diingat antar chat |
| `/review`, `/explain`, `/fix` | Permintaan siap pakai |
| `/init`, `/skills`, `/copy` | Tulis `AGENTS.md`, lihat skill, salin jawaban atau kodenya |
| `/plan` | Baca dulu, ubah setelah rencananya disetujui |
| `Shift+Tab` atau `/mode` | Kapan agent perlu bertanya |
| `@berkas`, `@folder/`, `!perintah` | Lampirkan berkas atau daftar isi folder; jalankan perintah sendiri |
| `?` | Semua perintah dan tombol; `?` lagi atau `Esc` menutupnya |
| Usap layar, `↑` `↓`, `PgUp` `PgDn` | Gulir chat; `End` kembali ke yang terbaru |
| `Ctrl+P` | Pesan yang pernah dikirim |

Layar chat memakai seluruh terminal, dengan kolom tulis tetap di bawah. Mouse tidak diambil alih, jadi mengetuk layar di Termux tetap membuka keyboard dan memilih teks tetap milik terminal. Kecuali di tmux dengan `mouse on`: di sana griphub ikut memakai mouse supaya roda dan usapan bekerja. Saat keluar, isi chat ditulis ke terminal biasa.

## Dari HP

App Android membuka chat di servermu lewat SSH. Kerjanya tetap di server, jadi agent terus jalan saat HP kehilangan sinyal atau app ditutup. Tidak ada port baru dan tidak ada server perantara.

1. Pasang `griphub-code.apk` dari [Releases](https://github.com/seseegy/ghc/releases). Perlu Android 7.0 ke atas, arm64.
2. Di server, jalankan `griphub server`, lalu `griphub hp`.
3. Pindai kodenya dari app, samakan empat katanya, lalu setujui di server.

APK versi berikutnya dipasang di atas yang lama, tanpa menyambung ulang. `griphub perangkat cabut <nama>` memutus HP yang hilang. Dari HP kamu juga bisa mengirim gambar dan berkas, memakai perintah garis miring, undo, menyimpan ke git, dan menjawab izin lewat notifikasi. `!perintah` mati sampai dinyalakan di server. Perintah server lainnya di [panduan](docs/panduan.md#layanan-untuk-app-griphub-code-di-hp).

## Cek biaya dengan permintaan nyata

Sudah dijalankan pada 22 Desember 2026: 50 dari 50 cocok ([hasilnya](docs/temuan.md#uji-biaya-nyata)). Bisa diulang kapan saja, misalnya setelah tarif berubah.

Mencocokkan perkiraan biaya dengan log router pada 50 permintaan kecil. Berkasnya berdiri sendiri, jadi tidak perlu `npm ci`:

```bash
curl -fsSLO https://raw.githubusercontent.com/seseegy/ghc/main/cek-biaya.mjs
node cek-biaya.mjs
```

Skrip menanyakan API key di kolom tersembunyi, menunjukkan perkiraan biaya, lalu menunggu persetujuan. Kunci tidak pernah ditulis ke disk. `Ctrl+C` menghentikan kapan saja dan hasil yang sudah ada tetap ditampilkan. Pilihan lain: `--jumlah 10`, `--lanjut 24` (24 sudah cocok, kirim sisanya saja), `--model <id>`.

Skrip berhenti berdasarkan pemakaian nyata, dan angka "Paling buruk" memuat satu permintaan sepenuh konteks model. Tidak ada cara memastikan lebih rendah dari itu sebelum router menghitung.

## Cek apakah jawaban mengalir

Kalau jawaban atau proses berpikir muncul sekaligus di akhir, skrip ini mengukur kapan setiap potongan tiba dari router, jadi terlihat apakah alirannya ditahan sebelum sampai ke `griphub`. Empat permintaan kecil, dengan biaya yang disebut dulu sebelum disetujui:

```bash
curl -fsSLO https://raw.githubusercontent.com/seseegy/ghc/main/cek-alir.mjs
node cek-alir.mjs
```

Yang ditampilkan hanya waktu, jumlah, dan jenis kejadian, tanpa kunci atau isi jawaban.

## Bandingkan Router Pintar dengan satu model tetap

Enam tugas coding kecil dikerjakan dua kali, dengan Router Pintar dan dengan satu model tetap, lalu hasilnya diperiksa dengan tes yang tidak ditunjukkan ke agent. Memakai `griphub` yang sudah login:

```bash
curl -fsSLO https://raw.githubusercontent.com/seseegy/ghc/main/banding.mjs
node banding.mjs
```

Perkiraan biaya tampil dulu dan skrip bertanya sebelum mulai. Bawaannya berhenti di 2 kredit menurut pemakaian nyata; ubah dengan `--batas 1`, atau kurangi tugasnya dengan `--tugas 3`. Semuanya di folder sementara, jadi proyekmu tidak disentuh.

## Isi repo

| Folder | Isi |
|---|---|
| `packages/core` | Akun, tarif, model, izin, titik simpan, batas kredit, dan Router Pintar. Tanpa tampilan, tanpa paket luar |
| `packages/link` | Menyambung dengan agent GripHub di server dan app di HP: protokol, SSH, serah terima chat. Tanpa tampilan |
| `packages/server` | Layanan yang menjalankan chat di server dan melayani HP |
| `packages/cli` | Layar chat, mode skrip, perintah terminal, dan teks Indonesia dan Inggris. pi dipakai sebagai mesin agent |
| `app` | App Android, ditulis dengan Flutter; lihat [app/README.md](app/README.md) |
| `test` | Router tiruan, terminal tiruan, daftar kasus perintah, dan tes ujung ke ujung |
| `rilis` | Paket yang dipasang `pasang.sh`, dibuat `npm run rilis` |
| `docs` | Rencana dan daftar periksa [Tahap 1](docs/rencana-tahap-1.md), [Tahap 2](docs/rencana-tahap-2.md), dan [Tahap 3](docs/rencana-tahap-3.md), serta [Nempel](docs/rencana-nempel.md), [panduan](docs/panduan.md), [temuan](docs/temuan.md), [batas keamanan](docs/keamanan.md), dan [privasi](docs/privasi.md) |
| `nempel` | Bentuk-bentuk Nempel, satu sumber untuk app dan terminal. Setelah mengubahnya: `npm run nempel` |

## Mengerjakan

```bash
npm run check          # tipe, pemindaian rahasia, bangun, semua tes
npm run policy:score   # berbahaya yang lolos dan aman yang ditanya
npm run bench          # kecepatan buka di mesin ini
npm run rilis          # menyusun paket untuk pasang.sh
```

Tes tidak menghubungi internet dan tidak memakai kredit. Versi pi dikunci di `packages/cli/package.json`; naik versi hanya setelah semua tes lulus.

## Melaporkan celah keamanan

Jangan lewat Issue umum. Caranya di [SECURITY.md](SECURITY.md).

## Lisensi

[MIT](LICENSE). Bagian dari pihak lain tetap memakai lisensi dan pemberitahuannya sendiri:

- Yang diadaptasi dari [griphub](https://github.com/Rosyidputrar/griphub): MIT, [LICENSES/griphub-MIT.txt](LICENSES/griphub-MIT.txt).
- Daftar pesan galat konteks di `packages/core/src/errors.ts`, sebagian dari [OpenCode](https://github.com/sst/opencode): MIT, [LICENSES/opencode-MIT.txt](LICENSES/opencode-MIT.txt).
- Ikon Lucide di app: ISC, [LICENSES/lucide-ISC.txt](LICENSES/lucide-ISC.txt). Huruf dan pemindai kode di app: lihat berkas lisensi di `app/huruf`.
- [pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) dipakai sebagai paket terpisah, juga MIT.
