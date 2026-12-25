# Panduan GripHub Code

Berkas ini ikut terpasang dan dibaca agent saat kamu bertanya tentang GripHub Code.

GripHub Code (perintah `griphub`) adalah agent coding di terminal yang memakai GripHub Router. Satu kunci GripHub untuk semua model. 1 kredit = Rp 300.

## Di terminal

| Perintah | Guna |
|---|---|
| `griphub` | Buka chat di folder ini |
| `griphub "pesan"` | Buka chat dan langsung kirim |
| `griphub -c`, `griphub -r` | Lanjutkan chat terakhir, atau pilih |
| `griphub -p "pesan"` | Sekali jalan tanpa layar, untuk skrip. Pilihan: `--json`, `--allow "<perintah>"`, `--max-credits <n>`, `--max-turns <n>`, `--no-session` |
| `griphub login`, `griphub logout` | Simpan atau hapus kunci. Kunci juga dibaca dari `GRIPHUB_API_KEY` |
| `griphub key rotate` | Ganti kunci. Kunci lama mati di semua perangkat |
| `griphub balance`, `griphub models` | Saldo dan daftar model. `models` juga menyebut kemampuan setiap model: gambar, berpikir, tool, PDF, dan cari web. Tambahkan `--json` untuk skrip |
| `griphub mcp list`, `add`, `remove` | Server MCP. Contoh: `griphub mcp add dokumen -- npx -y nama-paket`, atau `--url https://…` |
| `griphub skill list`, `add`, `update`, `remove` | Skill dari GitHub. Contoh: `griphub skill add pemilik/repo/folder` |
| `griphub policy check "<perintah>"` | Apakah perintah diizinkan, ditanyakan, atau ditolak |
| `griphub doctor`, `griphub update` | Pemeriksaan, dan memasang versi terbaru |

## Di dalam chat

Menulis: `@berkas` melampirkan berkas atau gambar, `@folder/` melampirkan daftar berkasnya, `!perintah` menjalankan perintah sendiri dan hasilnya dibaca agent, `!!perintah` tanpa dibaca agent.

| Perintah | Guna |
|---|---|
| `/model`, `/thinking` | Model dan tingkat berpikir. `Tab` di pemilih model mengganti urutan: rekomendasi, termurah, tercepat, terpopuler. `←` menyaring yang bisa membaca gambar. Kemampuan, konteks, tarif, dan keadaan model yang disorot tampil di bawah daftarnya; yang tidak disebut router ditulis "belum diketahui" |
| `/mode`, `/plan` | Kapan agent bertanya; mode rencana membaca dulu dan mengubah setelah disetujui |
| `/balance`, `/topup`, `/cost`, `/limit` | Saldo, isi saldo, rincian biaya, batas kredit per chat atau harian |
| `/diff`, `/undo`, `/redo`, `/commit` | Tinjau, kembalikan, batalkan undo, dan simpan perubahan ke git |
| `/test` | Jalankan tes proyek. `/test <berkas>` meminta agent menulis tes |
| `/review`, `/explain`, `/fix` | Permintaan siap pakai untuk meninjau, menjelaskan, dan memperbaiki |
| `/init` | Menulis atau memperbarui `AGENTS.md` dari isi proyek |
| `/skills` | Skill yang terpasang dan cara memakainya |
| `/copy` | Salin jawaban terakhir; `/copy code` hanya blok kode terakhirnya. Berfungsi juga lewat SSH bila terminalnya mengizinkan |
| `/agents` | Subagent dan pekerjaan latar: buka untuk melihat langkah dan laporannya, juga setelah selesai, atau hentikan |
| `/queue` | Pesan yang menunggu: ubah, hapus, kirim sekarang |
| `/context`, `/compact` | Isi konteks dan biaya membawanya; ringkas sekarang |
| `/memory` | Yang diingat antar chat. `/memory <fakta>` menambah untuk proyek ini |
| `/new`, `/resume`, `/fork`, `/rename`, `/pin`, `/export` | Chat baru, lanjutkan, cabang, beri nama, sematkan, simpan ke Markdown atau HTML |
| `/delete` | Hapus riwayat chat ini setelah konfirmasi. Untuk chat lain: `Ctrl+X` di `/resume`. Berkas proyek tidak berubah |
| `/mcp` | Keadaan server MCP dan tool-nya |
| `/history`, `/settings`, `/doctor`, `/report`, `/dismiss`, `/login`, `/logout`, `/help`, `/quit` | Pesan lama, setelan, pemeriksaan, laporan masalah, tutup pengumuman, ganti atau hapus kunci, bantuan, keluar |

Tombol: `Enter` kirim (saat agent bekerja: mengarahkan sekarang), `Tab` antre sampai giliran selesai, `Esc` hentikan, `Esc Esc` undo, `Shift+Tab` ganti mode izin, `Ctrl+O` buka detail (setelah giliran selesai, langkahnya dilipat menjadi satu ringkasan), `Ctrl+T` lihat subagent yang bekerja, `Ctrl+J` baris baru, `Ctrl+G` tulis di editor, `Ctrl+V` tempel gambar, `Ctrl+L` pilih model, `Ctrl+R` cari pesan lama, `Ctrl+P` pesan sebelumnya, `?` bantuan. Panah dan `PgUp`/`PgDn` menggulir chat.

## Biaya

- Setiap permintaan ditagih yang lebih besar antara tarif token dan minimum model, lalu dipotong diskon tier.
- Angka dengan `~` masih perkiraan; tanpa `~` sudah dari log router.
- Otomatis (Pintar) memilih model termurah yang sanggup untuk setiap pesan, menghitung juga model yang tesnya sering gagal, dan naik kelas bila gagal. Kelas tertingginya di `/settings`. "lanjut" atau "gas" memakai kelas pekerjaan sebelumnya. Alasan pilihannya tampil di bawah baris Selesai setelah `Ctrl+O`.
- Setiap chat dibatasi 50 kredit, termasuk yang dipakai subagent, dan batasnya tertulis di awal chat. Agent bertanya di 90% dan berhenti di batasnya; dari pertanyaan itu batasnya bisa dinaikkan. Satu permintaan yang sudah terkirim bisa melewati batas.
- `/limit 5` mengganti batas chat ini dan `/limit 0` mematikannya. Pilihan itu ikut chatnya, juga saat dilanjutkan nanti. Bawaan untuk semua chat baru ada di `/settings`, "Batas per chat". `/limit harian 50` membatasi seluruh akun per hari WIB.
- Isi saldo terkecil juga 50 kredit, jadi satu chat bisa memakai semuanya. Kalau saldo habis lebih dulu, agent berhenti dan menawarkan isi saldo.
- `griphub -p` memakai batas yang sama dan tidak bisa bertanya, jadi langsung berhenti di batasnya dengan kode keluar 5. `--max-credits <n>` menggantinya untuk kali itu. Dengan `-c`, pemakaian chat itu sebelumnya ikut dihitung.
- Pesan sangat besar (±20 ribu token) ditanyakan dulu beserta perkiraan kreditnya.
- `konteks 40%` di baris bawah dihitung ke titik ringkas otomatis (bawaannya 120 ribu token), bukan ke jendela model. Di 100% chat diringkas sendiri.
- Bila satu giliran melewati 5 kali rata-rata, agent berhenti dan bertanya.

## Izin

- Mode: Rencana (membaca saja), Tanya semua, Yang berisiko (bawaan), Bypass semua.
- "Selalu" menyimpan aturan untuk perintah itu di proyek ini. Lihat dan hapus di `/mode`.
- Berkas rahasia seperti `.env` dan `~/.ssh` ditanyakan dulu. Bila isi berkas tampak memuat kunci, kamu ditanya sebelum dikirim ke model.
- Sandbox mengurung perintah agent di Linux (butuh `bubblewrap`) dan macOS. `/doctor` menyebut nyala atau tidak. Perintah yang terhalang bisa dijalankan di luar sandbox setelah kamu izinkan.
- Folder yang membawa setelan, skill, atau server MCP ditanyakan sekali, dan ditanyakan lagi bila isinya berubah.

## Verifikasi, subagent, dan pekerjaan latar

- Setelah agent mengubah kode, tes proyek dijalankan sendiri. Bila gagal, agent memperbaiki sampai 3 putaran. Perintah tes dicari sendiri (npm, pnpm, yarn, bun, Dart, Flutter, Gradle, Maven, Cargo, Go, pytest, .NET, PHP, Ruby, Elixir, Deno, Swift, Makefile), atau diisi di `testCommand` pada `.griphub-code/settings.json`.
- Tes yang dilemahkan agent (dihapus, dilewati, atau pemeriksaannya berkurang) disebutkan.
- Subagent mengerjakan tugas kecil di percakapan sendiri, paling banyak 3 bersamaan. Batas waktunya 30 menit dan 10 kredit, bisa diubah di `/settings`.
- Pekerjaan latar untuk perintah panjang: paling banyak 3 per chat, 60 menit. Agent dipanggil saat selesai, paling banyak 5 kali berturut-turut tanpa pesanmu. Berhenti saat chat ditutup.

## Ingatan dan aturan proyek

- Agent mengusulkan ingatan dan kamu yang menyetujui. Tersimpan sebagai Markdown di `~/.griphub-code/memory`, di luar repo. Rahasia ditolak. Bisa dimatikan di `/settings`.
- Aturan untuk satu proyek ditulis di `AGENTS.md` di folder proyek dan selalu dibaca.
- Skill diletakkan di `.agents/skills/<nama>/SKILL.md` di proyek, atau dipasang dengan `griphub skill add`. Panggil dengan `/skill:<nama>`.

## Menyambung dengan HP

Untuk app GripHub di HP: agent di server (VPS), atau app mode HP dengan sinkron GitHub.

| Perintah | Guna |
|---|---|
| `griphub pair` | Mendaftarkan mesin ini ke agent di server. ghc membuat kunci SSH khusus dan menampilkan satu baris untuk ditempel di terminal server di app; baris itu mencetak kode `griphubcode1:` yang ditempel balik. Kode `griphub1:` dari skrip pemasangan server juga diterima. `--lupakan` menghapus sambungannya |
| `griphub attach` | Melanjutkan chat yang terbuka di server dari terminal. Agent server versi sekarang melayani satu perangkat: HP terputus selama kamu di sini (ditanyakan dulu, `--takeover` melewatinya), dan bisa mengambil alih lagi dengan Take over. Keluar tidak menghentikan agent. Perintah di dalamnya: `/chats`, `/buka <nomor>`, `/stop`, `/keluar` |
| `griphub pull` | Mengambil chat dari server menjadi chat baru di sini, bersama perubahan kode yang belum di-commit. Folder yang kotor atau di commit lain mendapat worktree baru |
| `griphub send server` | Mengirim chat terakhir di folder ini dan perubahan kodenya ke server. Chat muncul di daftar chat app tanpa memutus HP |
| `griphub pull --hp`, `griphub send hp` | Lewat repo privat `griphub-sync` milik app mode HP. Selalu chat baru; chat di HP tidak diubah. Sebutkan repo sekali dengan `--repo pemilik/griphub-sync` |

Yang tidak pernah ikut: kunci API, token, kunci SSH, setelan, berkas rahasia (`.env` dan sejenisnya). Rahasia di dalam chat ditanyakan dulu: kirim, samarkan, atau batal. `attach` tidak memakai kunci API mesin ini; agent di server memakai kredit seperti biasa.

## Layanan untuk app GripHub Code di HP

Chat jalan di server walau terminal ditutup, dan bisa dibuka dari HP lewat SSH. App Android-nya, `griphub-code.apk`, ada di GitHub Releases repo ini begitu terbit; di perangkat lain pakai `griphub server coba`. Yang belum ada di app: notifikasi, kirim gambar, undo, dan simpan ke git. Ini terpisah dari app GripHub di bagian sebelumnya.

| Perintah | Guna |
|---|---|
| `griphub server` | Memasang dan menyalakan layanan. Tanpa root: dijaga systemd milik pengguna, atau crontab bila systemd tidak ada. Kalau perlu satu langkah admin supaya hidup setelah restart, perintahnya ditampilkan |
| `griphub server status`, `log` | Versi, memori, chat yang terbuka, HP yang tersambung, galat terakhir. Lognya tidak memuat isi chat |
| `griphub server atur [giliran\|chat\|diam] <angka>` | Giliran yang boleh bekerja bersamaan, chat yang boleh terbuka di memori, dan menit sebelum chat yang diam ditutup dari memori. Bawaannya menurut memori server |
| `griphub server berhenti` | Mematikan layanan sampai `griphub server` dijalankan lagi, juga setelah restart |
| `griphub server cek` | Memeriksa apakah layanan bisa jalan di sini |
| `griphub server kembali` | Memakai lagi versi sebelumnya |
| `griphub hp [--alamat <alamat[:port]>]` | Menyambungkan HP: menampilkan kode QR dan tautan yang berlaku 10 menit, lalu empat kata yang harus sama di HP dan di sini. Alamatnya IP publik server; ganti dengan `--alamat` untuk domain, Tailscale, atau port yang diteruskan |
| `griphub perangkat`, `griphub perangkat cabut <nama>` | Daftar HP, dan memutus satu HP saat itu juga |
| `griphub server coba '<tautan>'` | Klien uji di terminal, dari komputer lain atau Termux. Tautannya dari `griphub hp`. Lain kali cukup `griphub server coba` |

Satu chat hanya ditulis satu tempat pada satu saat. Selama HP sedang bekerja di sebuah chat, terminal tidak bisa membukanya; begitu diam, terminal bisa, dan HP hanya bisa membaca sampai chat itu ditutup di terminal. Giliran yang terpotong karena server mati ditandai terputus dan tidak diulang sendiri: tekan Lanjutkan.

`griphub update` memasang versi baru di samping yang lama. Layanan memeriksanya dulu, menunggu semua chat diam, baru berganti. Kalau pemeriksaannya gagal, layanan tetap memakai versi lama dan HP diberi tahu.

## Data

- Semuanya di `~/.griphub-code`: chat, setelan, izin, ingatan, titik simpan untuk undo. Kunci di keychain bila ada, selain itu di berkas yang hanya bisa kamu baca.
- Chat dikirim ke GripHub Router dan penyedia modelnya. Tidak ada pelacakan pemakaian.
- `/undo` tidak mengembalikan perubahan di luar proyek, di database, atau yang sudah dikirim ke server lain.

## Masalah yang sering ditanyakan

- "Kunci tidak dikenal": `griphub login`, atau ambil kunci yang berlaku dari portal GripHub.
- "Kunci ini tidak boleh memakai …": kuncinya dibatasi untuk model tertentu. Pada Otomatis (Pintar), model lain dipakai sendiri.
- "Batas pemakaian kunci ini sudah tercapai": kunci punya batasnya sendiri, terpisah dari saldo akun. Naikkan di portal.
- Tes gagal karena sandbox: matikan "Sandbox untuk perintah agent" di `/settings`, atau izinkan saat ditanya.
- Agent terlalu sering bertanya: pilih "Selalu" untuk perintah yang kamu percaya.
- Terminal tanpa Unicode atau warna: atur "Simbol" dan "Tema" di `/settings`.
- Belum ada: sinkron chat antar perangkat, layar pembaca khusus, dan Windows tanpa WSL.
