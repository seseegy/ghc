# Panduan GripHub Code

GripHub Code (perintah `griphub`) adalah agent coding yang memakai GripHub Router. Satu kunci untuk semua model. 1 kredit = Rp 300.

## Di terminal

| Perintah | Guna |
|---|---|
| `griphub` | Buka chat di folder ini |
| `griphub "pesan"` | Buka chat dan langsung kirim |
| `griphub -c`, `griphub -r` | Lanjutkan chat terakhir, atau pilih |
| `griphub -p "pesan"` | Sekali jalan untuk skrip. Pilihan: `--json`, `--allow "<perintah>"`, `--max-credits <n>`, `--max-turns <n>`, `--no-session`. Yang perlu izin ditolak |
| `--model <id>`, `--thinking <tingkat>`, `--trust` | Sekali buka: model (`auto` = Pintar), tingkat berpikir, percayai folder |
| `griphub login`, `griphub logout` | Simpan/hapus kunci. Juga dibaca dari `GRIPHUB_API_KEY` |
| `griphub key rotate` | Ganti kunci. Kunci lama mati di semua perangkat |
| `griphub balance`, `griphub models` | Saldo, dan daftar model beserta kemampuannya. `--json` untuk skrip |
| `griphub mcp list`, `add`, `remove` | Server MCP. `griphub mcp add dokumen -- npx -y nama-paket`, atau `--url https://…` |
| `griphub skill list`, `add`, `update`, `remove` | Skill GitHub: `griphub skill add pemilik/repo/folder` |
| `griphub policy check "<perintah>"` | Apakah perintah diizinkan, ditanyakan, atau ditolak |
| `griphub doctor`, `griphub update` | Pemeriksaan, dan memasang versi terbaru |
| `griphub stats` | Aktivitas per hari selama setahun. `--by hasil`, `--project .`, `--day <tanggal>`, `--json` |
| `griphub backup`, `griphub restore` | Cadangkan/pulihkan chat, ingatan, setelan, ke GitHub atau mesin lain (`--help`) |
| `griphub import opencode` | Impor chat OpenCode (`--help`) |

## Di dalam chat

Menulis: `@berkas` melampirkan berkas atau gambar, `@folder/` melampirkan daftar berkasnya, `!perintah` menjalankan perintah sendiri dan hasilnya dibaca agent, `!!perintah` tanpa dibaca agent.

| Perintah | Guna |
|---|---|
| `/model`, `/thinking` | Model dan tingkat berpikir. `Tab` di pemilih model mengganti urutan: rekomendasi, termurah, tercepat, terpopuler. `←` menyaring yang bisa membaca gambar. |
| `/prompt` | Instruksimu sendiri untuk chat ini, seperti peran atau gaya. `/prompt <teks>` memasang, `/prompt hapus` menghapus; dari terminal `--prompt "<teks>"`. |
| `/mode`, `/plan` | Kapan agent bertanya; mode rencana membaca dulu dan mengubah setelah disetujui |
| `/balance`, `/topup`, `/cost`, `/limit`, `/stats` | Saldo, isi saldo, rincian biaya, batas kredit, grafik aktivitas |
| `/diff`, `/undo`, `/redo`, `/commit` | Tinjau, kembalikan, batalkan undo, dan simpan perubahan ke git |
| `/test` | Jalankan tes proyek. `/test <berkas>` meminta agent menulis tes |
| `/review`, `/explain`, `/fix` | Permintaan siap pakai untuk meninjau, menjelaskan, dan memperbaiki |
| `/init` | Menulis atau memperbarui `AGENTS.md` dari isi proyek |
| `/skills` | Skill yang terpasang |
| `/copy` | Salin jawaban terakhir; `/copy code` hanya blok kode terakhirnya. |
| `/agents` | Subagent dan pekerjaan latar: buka untuk melihat langkah dan laporannya, juga setelah selesai, atau hentikan |
| `/queue` | Pesan yang menunggu: ubah, hapus, kirim sekarang |
| `/context`, `/compact` | Isi konteks dan biaya membawanya; ringkas sekarang |
| `/memory` | Yang diingat antar chat. `/memory <fakta>` menambah untuk proyek ini |
| `/new`, `/resume`, `/fork`, `/rename`, `/pin`, `/export` | Chat baru, lanjutkan, cabang, beri nama, sematkan, simpan ke Markdown atau HTML |
| `/delete` | Hapus chat ini setelah konfirmasi (chat lain: `Ctrl+X` di `/resume`). Berkas proyek tetap |
| `/mcp` | Keadaan server MCP dan tool-nya |
| `/history`, `/settings`, `/doctor`, `/report`, `/dismiss`, `/login`, `/logout`, `/help`, `/quit` | Pesan lama, setelan, pemeriksaan, laporan masalah, tutup pengumuman, ganti atau hapus kunci, bantuan, keluar |

Tombol: `Enter` kirim (saat agent bekerja: mengarahkan sekarang), `Tab` antre sampai giliran selesai, atau mengisi saran samar di kolom kosong, `Esc` hentikan, `Esc Esc` undo, `Shift+Tab` ganti mode izin, `Ctrl+O` buka detail (setelah selesai, langkah dilipat), `Ctrl+T` lihat subagent yang bekerja, `Ctrl+J` baris baru, `Ctrl+G` tulis di editor, `Ctrl+V` tempel gambar, `Ctrl+L` pilih model, `Ctrl+R` cari pesan lama, `Ctrl+P` pesan sebelumnya, `?` bantuan. Panah, `PgUp`/`PgDn` menggulir.

## Endpoint khusus (OpenAI-compatible)

Pilih saat pertama membuka atau di `/settings`; skrip: `GRIPHUB_BASE_URL` + `GRIPHUB_CUSTOM_API_KEY`. Di sana tanpa saldo dan batas kredit. `web_search` bisa lewat SearXNG-mu sendiri: `/settings` atau `GRIPHUB_SEARXNG_URL`. Lihat [keamanan](keamanan.md).

## Biaya

- Setiap permintaan ditagih yang lebih besar antara tarif token dan minimum model, lalu dipotong diskon tier.
- `~` berarti perkiraan; tanpa `~` dari log router.
- Otomatis (Pintar) memilih model termurah yang sanggup untuk setiap pesan, termasuk yang tesnya sering gagal, dan naik kelas bila gagal. Kelas tertingginya di `/settings`. "lanjut" atau "gas" memakai kelas pekerjaan sebelumnya. Alasan pilihannya tampil di bawah baris Selesai setelah `Ctrl+O`.
- Setiap chat dibatasi 50 kredit, termasuk subagent. Agent bertanya di 90% dan berhenti di batasnya; satu permintaan yang sudah terkirim bisa melewatinya. `/limit 5` untuk chat ini, `/limit 0` tanpa batas, `/limit harian 50` untuk seluruh akun per hari WIB; bawaannya di `/settings`. `griphub -p` memakai `--max-credits`.
- Pesan sangat besar (±20 ribu token) ditanyakan dulu beserta perkiraan kreditnya.
- `konteks 40%` di baris bawah dihitung ke titik ringkas otomatis (bawaannya 120 ribu token), bukan ke jendela model. Di 100% chat diringkas sendiri.
- Bila satu giliran melewati 5 kali rata-rata, agent berhenti dan bertanya.

## Izin

- Mode: Rencana (membaca saja), Tanya semua, Yang berisiko (bawaan), Bypass semua.
- "Selalu" menyimpan aturan untuk perintah itu di proyek ini. Lihat dan hapus di `/mode`.
- Berkas rahasia seperti `.env` dan `~/.ssh` ditanyakan dulu. Bila isi berkas tampak memuat kunci, kamu ditanya sebelum dikirim ke model.
- Sandbox mengurung perintah agent di Linux (butuh `bubblewrap`) dan macOS. `/doctor` menyebut nyala atau tidak. Perintah yang terhalang bisa dijalankan di luarnya setelah kamu izinkan.
- Folder yang membawa setelan, skill, atau server MCP ditanyakan sekali, dan lagi bila isinya berubah.
- Bila arahnya belum jelas, agent bertanya dengan pilihan di tengah giliran, di mode mana pun. `Spasi` mencentang bila boleh beberapa, `←` `→` pindah pertanyaan, dan jawabannya bisa ditulis sendiri. `Esc`: agent lanjut dengan asumsinya.

## Verifikasi, subagent, dan pekerjaan latar

- Setelah agent mengubah kode, tes proyek dijalankan sendiri. Bila gagal, agent memperbaiki sampai 3 putaran. Perintah tes dicari sendiri (npm, Flutter, Gradle, Cargo, Go, pytest, Makefile, dan lainnya), atau diisi di `testCommand` pada `.griphub-code/settings.json`.
- Tes yang dilemahkan agent (dihapus, dilewati, atau pemeriksaannya berkurang) disebutkan.
- Subagent mengerjakan tugas kecil di percakapan sendiri, paling banyak 3 bersamaan. Batas waktunya 30 menit dan 10 kredit, bisa diubah di `/settings`.
- Pekerjaan latar untuk perintah panjang: paling banyak 3 per chat, 60 menit. Agent dipanggil saat selesai, paling banyak 5 kali beruntun tanpa pesanmu. Berhenti saat chat ditutup.

## Ingatan dan aturan proyek

- Agent mengusulkan ingatan dan kamu yang menyetujui. Tersimpan sebagai Markdown di `~/.griphub-code/memory`, di luar repo. Rahasia ditolak. Bisa dimatikan di `/settings`.
- Aturan untuk satu proyek ditulis di `AGENTS.md` di folder proyek dan selalu dibaca.
- Skill diletakkan di `.agents/skills/<nama>/SKILL.md` di proyek, atau dipasang dengan `griphub skill add`. Panggil dengan `/skill:<nama>`.

## Menyambung dengan app GripHub

Untuk app **GripHub**. App **GripHub Code** ada di bagian berikutnya.

| Perintah | Guna |
|---|---|
| `griphub pair` | Mendaftarkan mesin ini ke agent di server: tempel baris yang ditampilkan di terminal server, lalu tempel balik kode `griphubcode1:`-nya. `--lupakan` menghapus sambungannya |
| `griphub attach` | Melanjutkan chat di server dari terminal. HP terputus selama di sini (`--takeover` tanpa ditanya). Keluar tidak menghentikan agent. Perintah: `/chats`, `/buka <nomor>`, `/stop`, `/keluar` |
| `griphub pull` | Mengambil chat dari server menjadi chat baru di sini, bersama perubahan kode yang belum di-commit. Folder yang kotor atau di commit lain mendapat worktree baru |
| `griphub send server` | Mengirim chat terakhir di folder ini dan perubahan kodenya ke server. Chat muncul di app tanpa memutus HP |
| `griphub pull --hp`, `griphub send hp` | Lewat repo privat `griphub-sync` milik app mode HP. Selalu chat baru. Sebutkan repo sekali dengan `--repo pemilik/griphub-sync` |

Yang tidak pernah ikut: kunci API, token, kunci SSH, setelan, berkas rahasia (`.env` dan sejenisnya). Rahasia di dalam chat ditanyakan dulu: kirim, samarkan, atau batal. `attach` tidak memakai kunci API mesin ini; agent di server memakai kredit seperti biasa.

## Layanan untuk app GripHub Code di HP

Chat jalan di server walau terminal ditutup, dan bisa dibuka dari HP lewat SSH. App Android: `griphub-code.apk` di GitHub Releases `seseegy/ghc`; cara pakai di `docs/app.md`. Terpisah dari app GripHub.

| Perintah | Guna |
|---|---|
| `griphub server` | Memasang dan menyalakan layanan, tanpa root |
| `griphub server status`, `log` | Versi, memori, chat terbuka, HP tersambung, galat terakhir. Lognya tanpa isi chat |
| `griphub server atur [giliran\|chat\|diam] <angka>` | Jumlah giliran bersamaan, chat terbuka di memori, dan menit sebelum chat yang diam ditutup dari memori. `atur perintah nyala` mengizinkan `!` dari HP, `atur bypass nyala` mode Bypass |
| `griphub schedule` | Pesan nanti atau rutin (WIB), dengan batas kredit per jadwal. Di chat: `/schedule`; di app: tahan tombol kirim. `--help` untuk semua pilihan |
| `griphub server berhenti` | Mematikan layanan sampai `griphub server` dijalankan lagi, juga setelah restart |
| `griphub server cek` | Memeriksa syarat layanan |
| `griphub server kembali` | Memakai lagi versi sebelumnya |
| `griphub hp [--alamat <alamat[:port]>]` | Menyambungkan HP: kode QR dan tautan untuk 10 menit, lalu empat kata yang harus sama di HP dan di sini. `--alamat` untuk domain, Tailscale, atau port selain IP publik server |
| `griphub perangkat`, `griphub perangkat cabut <nama>` | Daftar HP, dan memutus satu HP saat itu juga |
| `griphub server coba '<tautan>'` | Klien uji di terminal lain, dengan tautan dari `griphub hp` |

Satu chat hanya ditulis dari satu tempat. Terminal baru bisa membukanya setelah HP selesai bekerja di sana, dan HP lalu hanya bisa membaca sampai chatnya ditutup di terminal. Giliran yang terpotong karena server mati tidak diulang sendiri: tekan Lanjutkan.

Setelah `griphub update`, layanan menunggu semua chat diam, baru berganti versi. Kalau gagal, versi lama tetap dipakai dan HP diberi tahu.

## Data

- Semuanya di `~/.griphub-code`: chat, setelan, izin, ingatan, titik undo. Kunci di keychain atau berkas 0600.
- Chat dikirim ke GripHub Router dan penyedia modelnya. Tidak ada pelacakan pemakaian.
- `griphub update` menyimpan data dulu; `griphub restore --last` mengembalikannya.
- `/undo` tidak mengembalikan perubahan di luar proyek, di database, atau yang sudah dikirim ke server lain.

## Masalah yang sering ditanyakan

- "Kunci tidak dikenal": `griphub login`, atau ambil kunci yang berlaku dari portal GripHub.
- "Kunci ini tidak boleh memakai …": kuncinya dibatasi untuk model tertentu. Pada Otomatis (Pintar), model lain dipakai sendiri.
- "Batas pemakaian kunci ini sudah tercapai": kunci punya batasnya sendiri, terpisah dari saldo akun. Naikkan di portal.
- Tes gagal karena sandbox: izinkan saat ditanya, atau matikan di `/settings`.
- Agent terlalu sering bertanya: pilih "Selalu" untuk perintah yang kamu percaya.
- Terminal tanpa Unicode atau warna: atur "Simbol" dan "Tema" di `/settings`.
- Belum ada: mode pembaca layar, app iOS, paket npm, dan Windows tanpa WSL.
