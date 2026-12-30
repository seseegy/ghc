# GripHub Code (ghc): rancangan produk

Coding agent di terminal, khusus untuk GripHub Router. Rancangan per 22 Desember 2026, ditulis sebelum ada kode.

> **Ini rancangan awal, bukan panduan.** Produknya sudah ada: `griphub` 0.4.1 dan app Android 0.2.1 (26 Desember 2026). Untuk memakainya, baca [README](README.md), [panduan](docs/panduan.md), [panduan app](docs/app.md), dan [mode skrip](docs/skrip.md). Isi rancangan dibiarkan seperti aslinya supaya alasannya tetap terbaca; yang berubah dikumpulkan di bawah ini.

Dokumen ini mencakup fitur sampai sub-fitur, tampilan TUI, pemakaian API, keamanan, sinkronisasi dengan app Android GripHub AI Agent, dan urutan pengerjaan. Dasarnya empat hal: kode app GripHub, uji langsung ke GripHub Router, bedah CLI lain (OpenCode, Codex, Gemini CLI, pi, Crush, Kilo, dan lainnya), serta prototipe kecil.

**Cara membaca tanda:** **(uji)** sudah dijalankan. **(usulan)** adalah pilihan rancangan. **(belum diuji)** perlu dibuktikan sebelum diandalkan.

**Isi:** [Yang sekarang berbeda](#yang-sekarang-berbeda) · [1 Ringkasan](#1-ringkasan) · [2 Keputusan](#2-keputusan-yang-perlu-diambil) · [3 Arsitektur](#3-arsitektur) · [4 Peta fitur](#4-peta-fitur) · [5 Desain TUI](#5-desain-tui) · [6 Perintah dan tombol](#6-perintah-dan-tombol) · [7 API dan biaya](#7-api-griphub-dan-biaya) · [8 Keamanan](#8-keamanan-dan-izin) · [9 Mode skrip dan CI](#9-mode-skrip-dan-ci) · [10 Data dan setelan](#10-data-dan-setelan) · [11 Sinkron dengan app](#11-sinkron-dengan-app-android) · [12 Pelajaran](#12-pelajaran-dari-cli-lain) · [13 Tahap](#13-tahap-pengerjaan) · [14 Risiko](#14-risiko) · [Lampiran](#lampiran-a-tabel-model)

---

## Yang sekarang berbeda

| Bagian | Di rancangan | Sekarang |
|---|---|---|
| 1, 3 | pi 1.10.0, dengan fitur ghc sebagai ekstensi dan TUI pi | pi 1.11.0 dipakai sebagai mesin agent. Seluruh layar dibuat sendiri |
| 3.1 | Tanpa layanan latar | Terminal tetap satu proses. `griphub server` bisa dipasang supaya chat tetap jalan dan dibuka dari HP |
| 3.4 | Tiga paket | Ditambah `packages/server`, `app` (Flutter), dan `nempel`. Susunannya di [README](README.md#isi-repo) |
| 4.2, 10.2 | Tanpa batas per sesi | 50 kredit per chat, bisa diubah atau dimatikan |
| 4.13 | Tanpa maskot dan animasi hias | Ada [Nempel](docs/rencana-nempel.md), yang bentuknya menunjukkan pekerjaan agent. Bisa diam lewat setelan Animasi |
| 5.7 | Panel samping di layar lebar | Tidak dibuat |
| 5.13 | `--screen-reader` | Belum ada |
| 6.1 | `griphub devices` | `griphub perangkat` untuk HP. Ditambah `server`, `hp`, dan `pair` |
| 6.3 | Panah untuk pesan sebelumnya | Panah menggulir chat; pesan sebelumnya dengan `Ctrl+P` |
| 6.2 | Daftar perintah awal | Ditambah antara lain `/prompt`, `/queue`, `/pin`, `/delete`, `/copy`, `/init`, `/skills`, `/mcp`, dan `/export` |
| 7 | Hanya GripHub Router | Pengguna bisa memasang [endpoint khusus](docs/keamanan.md#alamat-router-dan-endpoint-khusus) OpenAI-compatible. Berkas proyek tidak bisa |
| 9 | Contoh keluaran JSON | Bentuk yang berlaku di [mode skrip](docs/skrip.md) |
| 11 | HP lewat app GripHub | `attach`, `send`, dan `pull` dibuat sesuai rancangan. Selain itu GripHub Code punya app Android sendiri. Perubahan app GripHub di 11.6 belum dikerjakan. App Android juga memakai [Hyper Island](docs/app.md#hyper-island-xiaomi-redmi-poco) di HyperOS |
| 13 | Tahap 0 sampai 4 | Tahap 0 sampai 3 selesai di sisi ghc. Tahap 4 belum: npm, pasang dari portal, dan mode pembaca layar |

Belum ada dari peta fitur: `/btw`, `/image`, hook, worktree `-w`, PR dan issue (semuanya P3), dan pasang dari portal.

---

## 1. Ringkasan

**Untuk siapa:** pemakai GripHub yang ingin agent bekerja langsung di folder proyek laptop atau VPS, dengan saldo yang sama seperti di HP.

**Yang membedakan ghc dari CLI lain:**

| Pembeda | Bentuknya |
|---|---|
| Biaya selalu jelas | Saldo di layar utama, kredit tiap giliran, batas per sesi yang bertanya sebelum terlewati |
| Hemat secara otomatis | Router Pintar memilih model termurah yang sanggup, dan konteks diringkas berdasarkan biaya |
| Aman untuk pemula | Bertanya sebelum tindakan berisiko, dan perubahan berkas bisa diurungkan tanpa git |
| Membuktikan hasilnya | Menjalankan tes proyek sebelum menyatakan selesai |
| Menyambung dengan HP | Mulai di HP, lanjut di laptop, atau sebaliknya |
| Berbahasa Indonesia | Teks ghc tersedia dalam bahasa Indonesia dan Inggris |

**Pilihan teknis utama:** ghc dibangun di atas **pi** (`@earendil-works/pi-coding-agent` 1.10.0, lisensi MIT), kerangka yang juga dipakai agent di app. Semua fitur ghc berupa ekstensi. Modul app yang sudah teruji (tarif, Router Pintar, verifikasi, ingatan) dipakai ulang.

**Temuan yang paling memengaruhi rancangan:**

1. **Cache tidak mengurangi kredit (uji).** Token yang dikirim ulang dibayar penuh di setiap permintaan, jadi ukuran konteks adalah pengungkit biaya terbesar (bagian 7.3).
2. **Ada biaya minimum per permintaan (uji).** Model bertarif murah bisa lebih mahal untuk pekerjaan dengan banyak langkah kecil.
3. **pi tidak meminta izin, tidak punya undo berkas, dan tidak menampilkan saldo.** Ketiganya wajib ada sejak rilis pertama.
4. **App dan ghc sudah bisa bergantian memakai agent di server pengguna.** Memakainya bersamaan membutuhkan rilis app baru.

---

## 2. Keputusan yang perlu diambil

Rancangan ini memakai kolom "Saran" sampai diputuskan lain.

| # | Pertanyaan | Saran | Alasan |
|---|---|---|---|
| 1 | Nama perintah | **`griphub`**, dengan `ghc` sebagai alias pilihan | `ghc` adalah perintah compiler Haskell, dan nama `ghc` di npm sudah dipakai |
| 2 | Nama paket npm | `griphub-code` | Tidak ditemukan di npm per 22 Desember 2026. Amankan namanya lebih awal |
| 3 | Folder data | `~/.griphub-code` | `~/.ghc` dipakai Haskell, dan `~/.griphub` dipakai agent server GripHub |
| 4 | Mode izin bawaan | "Yang berisiko", dengan pemeriksa perintah baru (bagian 8) | Perintah yang tidak dikenali harus ditanyakan |
| 5 | Sistem operasi v1 | Linux, macOS, dan Windows lewat WSL | PowerShell butuh aturan izin sendiri |
| 6 | Pengguna pertama | Dipakai sendiri, lalu beta kecil | Biaya dan izin perlu terbukti sebelum dibuka umum |
| 7 | Chat HP dan laptop | Terpisah, disambung saat diminta | Dua perangkat yang menulis chat yang sama berisiko kehilangan pesan |
| 8 | Ingatan agent antarperangkat | Tidak ikut tersinkron | App berjanji ingatan tidak keluar dari perangkat |
| 9 | Kunci API | Satu kunci per perangkat | Laptop hilang cukup dicabut kuncinya sendiri |

Di dokumen ini, **ghc** adalah nama produknya dan **`griphub`** adalah perintah yang diketik.

---

## 3. Arsitektur

### 3.1 Gambaran

```mermaid
flowchart TB
  U[Terminal pengguna] --> E[griphub: titik masuk]
  E --> P[pi: TUI, sesi, loop agent, tool dasar]
  E --> X[Ekstensi ghc]
  X --> X1[Akun, saldo, model]
  X --> X2[Izin dan undo]
  X --> X3[Router Pintar dan batas kredit]
  X --> X4[Verifikasi, ingatan, subagent]
  X --> X5[Tampilan dan bahasa]
  P --> R[GripHub Router]
  X1 --> R
  E --> A[griphub attach]
  A -->|SSH| S[Agent di server pengguna]
  H[App Android] -->|SSH| S
```

Satu terminal menjalankan satu proses, tanpa layanan latar bersama. OpenCode memakai layanan bersama dan harus menangani pemilihan proses, beda versi, serta environment lama yang menempel. ghc tidak membutuhkannya.

### 3.2 Kenapa pi

| Pilihan | Untung | Rugi | Putusan |
|---|---|---|---|
| **Pembungkus pi + ekstensi** | TUI, sesi, kompaksi, MCP, dan skill sudah ada; format chat sama dengan app | Menu bawaan pi tetap berbahasa Inggris | **Mulai dari sini** |
| Fork pi | Kendali penuh, termasuk terjemahan menu | Harus terus menggabungkan perubahan pi yang cepat | Bila menu bawaan wajib diterjemahkan |
| Fork OpenCode | TUI matang | Kode sangat besar, format chat berbeda dari app | Tidak |
| Tulis dari nol | Bebas | Mengulang pekerjaan yang sudah selesai | Tidak |

Karena semua fitur berupa ekstensi, sebagian besar kodenya tetap bisa dipakai bila kelak pindah ke fork.

### 3.3 Yang sudah terbukti lewat prototipe

Diuji dengan server tiruan lokal.

| Uji | Hasil |
|---|---|
| Mengganti nama, versi, dan folder data tanpa mengubah kode pi | Berhasil lewat `PI_PACKAGE_DIR` dan `piConfig` |
| Sekali jalan: `-p "halo"` | Menjawab, kode keluar 0, selesai dalam 0,84 detik |
| Mencegat perintah bawaan `/bug` dan `/login` | Berhasil lewat editor turunan |
| Kartu izin menahan `rm -rf build` | Berhasil, dengan pilihan Izinkan / Selalu / Tolak |
| Pemilih `/model` hanya berisi model GripHub | Berhasil **bila** kunci penyedia lain dibuang dari environment ghc. Tanpa itu muncul 254 model dari penyedia lain |

Yang belum dibuktikan: menyimpan kunci di memori tanpa environment, menulis biaya nyata ke riwayat pi, dan kecepatan buka di Termux.

### 3.4 Struktur repo (usulan)

```text
ghc/
  packages/
    core/        tanpa tampilan: akun, tarif, model, router, izin, undo, verifikasi, ingatan
    cli/         titik masuk, ekstensi pi, tampilan, teks id/en
    link/        attach ke server, serah terima chat
  test/
    fixtures/    router tiruan dan contoh jawaban API
  docs/
  projectghc.md
```

Aturan arah: `cli` boleh memakai `core` dan `link`. `core` tidak boleh memakai `cli`, supaya kelak app bisa memakai `core` yang sama.

### 3.5 Modul app yang dipakai ulang

Repo `griphub` berlisensi MIT, jadi kodenya boleh dipakai dengan menyertakan pemberitahuan lisensinya.

| Kelompok | Modul di `griphub/agent/src` | Penyesuaian |
|---|---|---|
| Hampir utuh | `router`, `pricing`, `modelcaps`, `modelboard`, `smartrouter`, `visiontranslate`, `memory`, `todo`, `limits`, `lenient`, `untrusted`, `gitsafe`, `web`, `state`, `subagent`, `promptqueue`, `preview` | Kunci berkas untuk beberapa terminal; tarif cadangan dari server |
| Perlu adaptor | `checkpoints`, `jobs`, `verify`, `skills`, `mcp`, `gitops`, `help`, `secure` | Lokasi folder, penyimpanan kunci desktop, teks |
| Diangkat dari `host.ts` | Alur satu prompt, coba lagi, Router Pintar, penerjemah gambar, verifikasi, ringkasan konteks, anggaran harian, model cadangan | Dijadikan modul dengan masukan yang jelas |
| Ditulis baru | Pemeriksa perintah, penyimpanan aturan izin, seluruh TUI | Bagian 5 dan 8 |
| Tidak dipakai | Pendamping layar, container Android, watchdog, `integrations` secara utuh | `integrations` menulis konfigurasi git dan SSH global, sehingga tidak cocok untuk laptop |

---

## 4. Peta fitur

Prioritas: **P1** rilis pertama · **P2** setelah inti stabil · **P3** bila ada permintaan. Angka batas mengikuti app kecuali diberi catatan.

### 4.1 Masuk dan akun

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Masuk pertama kali | Tempel kunci di kolom tersembunyi → uji ke `/v1/credits` → tampilkan saldo → simpan | P1 |
| Penyimpanan kunci | Keychain sistem; bila tidak ada, berkas dengan izin 0600 dan pengguna diberi tahu | P1 |
| Kunci lewat environment | `GRIPHUB_API_KEY` untuk CI. Dibaca lalu dibuang dari environment yang diteruskan ke perintah | P1 |
| Tolak kunci di argumen | Argumen terlihat di daftar proses dan riwayat shell | P1 |
| Keluar | Hapus kunci dari perangkat; chat tetap ada | P1 |
| Ganti kunci | `griphub key rotate` memakai `/api/user-usage/rotate`. Peringatkan bahwa kunci lama mati di semua perangkat | P2 |
| Kunci terbatas | Arahkan ke portal untuk membuat kunci dengan batas kredit, masa berlaku, dan daftar model | P2 |
| Pasang dari portal | Portal menampilkan perintah pasang ghc, seperti untuk alat lain | P2, perlu perubahan portal |

### 4.2 Saldo, biaya, dan batas

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Saldo di baris status | Diperbarui di akhir giliran, bukan per token | P1 |
| Warna saldo | Normal; oranye bila di bawah 10%, cukup untuk kurang dari 2 hari, atau ada kredit kedaluwarsa dalam 7 hari; merah bila habis | P1 |
| Biaya per giliran | Tampil sebagai perkiraan (`~`), lalu diganti angka log router bila sudah cocok | P1 |
| Biaya subagent | Ditulis terpisah: `(+0,3 subagent)` | P2 |
| `/cost` | Rincian sesi dan hari ini per model, jumlah permintaan, dan berapa yang kena minimum | P1 |
| Batas per sesi | `/limit 20`. Bertanya di 90%, berhenti di 100% bila tidak dinaikkan | P1 |
| Batas harian | Mengikuti hari WIB dan dihitung untuk seluruh akun, jadi pemakaian HP ikut terhitung | P1 |
| Rem per giliran | Bila satu giliran melewati 5 kali biaya rata-rata sesi, berhenti sejenak dan bertanya (usulan) | P2 |
| Saldo habis | Pekerjaan tersimpan. Pilihan: isi saldo, ganti model lebih murah, berhenti. Tidak dicoba ulang | P1 |
| Isi saldo | Membuka portal di browser; lewat SSH tampilkan tautan dan QR | P1 |
| Tier loyalitas | Tier, diskon, dan jarak ke tier berikutnya di `/balance` | P2 |
| Rupiah | Hanya di `/balance` dan `/cost` (1 kredit = Rp 300) | P2 |

### 4.3 Model

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Daftar model | Dari `/v1/models`, disimpan sementara, disegarkan harian | P1 |
| Pemilih model | Nama, tarif, minimum, konteks, kemampuan, kesehatan. Bisa dicari dan diurutkan | P1 |
| Perkiraan biaya per giliran | "≈ 0,4 kredit/giliran" dari pemakaian sendiri, bukan hanya tarif per juta token | P2 |
| Kesehatan model | Bekerja / lambat atau gagal / mati / sepi. Model mati ditaruh di bawah dan diberi tanda | P1 |
| Urutkan | Rekomendasi, termurah, tercepat (TTFT dan token/detik), terpopuler | P2 |
| Otomatis (Pintar) | Pilihan pertama di daftar (bagian 7.4) | P1 |
| Model cadangan | Pindah sekali per prompt saat model gagal atau kehabisan kapasitas; perpindahannya ditampilkan | P1 |
| Tingkat berpikir | Mati / Rendah / Sedang / Tinggi / Maks, dipetakan per keluarga. Model yang selalu berpikir tidak menawarkan "Mati" | P1 |
| Hanya model GripHub | Penyedia lain disembunyikan dan kuncinya tidak dibaca | P1 |

### 4.4 Menulis pesan

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| `@berkas` | Pencarian berkas yang menghormati `.gitignore`; `@berkas#L20-45` untuk rentang | P1 |
| `/` perintah | Pelengkapan otomatis dengan deskripsi | P1 |
| `!perintah` | Menjalankan perintah shell sendiri dan memasukkan hasilnya ke konteks; `!!` tanpa konteks | P1 |
| Tempelan panjang | Lebih dari 1.000 karakter atau 10 baris menjadi `[Tempelan 48 baris]`, bisa dibuka | P1 |
| Gambar | Tempel, seret path, atau `@gambar.png` | P1 |
| Pesan saat agent bekerja | `Enter` mengarahkan pekerjaan sekarang, `Tab` mengantre untuk giliran berikutnya | P1 |
| Kelola antrean | Tampil di atas kolom tulis; bisa diubah atau dihapus | P2 |
| Draf | Prompt yang gagal terkirim kembali ke kolom tulis | P1 |
| Riwayat | Panah atas/bawah dan pencarian | P1 |
| Editor luar | `Ctrl+G` membuka `$EDITOR` | P1 |
| Pertanyaan sampingan | `/btw` menjawab tanpa mengubah arah pekerjaan | P3 |

### 4.5 Kerja agent

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Tool dasar | Baca, cari teks, cari berkas, ubah, tulis, shell | P1 |
| Baca paralel | Prompt sistem mendorong beberapa bacaan dalam satu permintaan, karena setiap permintaan punya biaya minimum | P1 |
| Potong hasil tool | Simpan awal dan akhir, maksimal 2.000 baris atau 50 KB. Hasil penuh disimpan ke berkas dan path-nya diberikan ke agent | P1 |
| Petunjuk ubah gagal | Bila teks lama tidak cocok, agent menerima potongan terdekat agar tidak membaca ulang seluruh berkas | P2 |
| Batas per permintaan | 150 panggilan tool, 20 pencarian web, 10 menit per perintah | P1 |
| Rem berputar-putar | Panggilan tool identik 3 kali: agent diperingatkan. 5 kali: berhenti dan bertanya | P1 |
| Langkah kerja | Daftar langkah dengan satu langkah aktif, tampil ringkas di atas kolom tulis | P1 |
| Mode rencana | Hanya membaca. Hasilnya rencana bernomor dengan pilihan Setujui & jalankan / Ubah / Keluar | P1 |
| Pekerjaan latar | Perintah panjang tetap jalan; chat dipanggil saat selesai. Maksimal 3 per chat, 60 menit, 5 giliran otomatis beruntun | P2 |
| Notifikasi | Bel atau notifikasi terminal saat butuh jawaban atau selesai, hanya bila jendela tidak aktif | P1 |

### 4.6 Perubahan, undo, dan git

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Titik simpan otomatis | Sebelum perubahan pertama tiap giliran, di repo git terpisah milik ghc. Berfungsi untuk folder tanpa git | P1 |
| `/undo` | Tiga pilihan: berkas dan chat, berkas saja, chat saja. Daftar berkas yang akan berubah ditampilkan dulu | P1 |
| `/redo` | Keadaan sebelum undo ikut disimpan, jadi undo bisa dibatalkan | P2 |
| Yang tidak bisa diurungkan | Database, paket global, push, dan folder build. ghc menyebutkannya di layar undo | P1 |
| `/diff` | Semua perubahan sesi, per berkas, dengan tanda "sudah ditinjau" | P2 |
| `/commit` | Tinjau berkas, pesan commit dibuat model murah, bisa diubah sebelum disimpan | P2 |
| Batas folder | Peringatan bila dijalankan di folder home atau folder yang sangat besar | P1 |
| PR dan issue | Memakai login `gh` yang sudah ada bila tersedia | P3 |
| Worktree | `griphub -w nama` bekerja di salinan terpisah | P3 |

### 4.7 Verifikasi mandiri

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Deteksi perintah tes | Setelan proyek → `package.json` → `pubspec.yaml` → Gradle → Cargo → Go → pytest → Makefile | P2 |
| Izin pertama | Perintah tes proyek ditanyakan sekali per folder, dan ditanyakan lagi bila isinya berubah | P2 |
| Putaran perbaikan | Bila gagal, bukti dikirim ke agent; maksimal 3 putaran | P2 |
| Deteksi tes yang dilemahkan | Sidik jari berkas tes. Bila tes berubah, hasil lulus diberi keterangan "tes ikut berubah" | P2 |
| Laporan jujur | Lulus / gagal / tidak ada tes / tidak dijalankan. "Tidak diketahui" tidak pernah ditulis sebagai lulus | P2 |

### 4.8 Subagent

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Profil **Baca saja** | Mencari dan membaca dengan model murah, lalu mengirim ringkasan. Konteks utama tetap kecil | P2 |
| Profil **Akses penuh** | Boleh mengubah berkas; izinnya tidak pernah lebih longgar dari chat induk | P2 |
| Batas | 3 bersamaan, 30 menit, dan batas kredit per subagent. Semuanya ikut batas sesi | P2 |
| Pantau | Satu baris per subagent: tugas, durasi, kredit | P2 |
| Hentikan | Berhenti rapi dengan laporan sebagian, atau paksa berhenti | P2 |

### 4.9 Konteks, sesi, dan ingatan

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Ringkas otomatis | Dipicu oleh biaya, bukan hanya batas model (bagian 7.3) | P1 |
| Pengaman ringkas | Coba ulang hanya setelah konteks tumbuh 25%; berhenti setelah 3 kegagalan | P1 |
| `/context` | Isi konteks per bagian dan biaya "diam", yaitu biaya yang dibayar di setiap permintaan | P2 |
| Lanjutkan chat | `griphub -c` untuk yang terakhir, `/resume` untuk memilih dan mencari | P1 |
| Cabang chat | Mulai arah baru dari pesan mana pun | P1 (bawaan pi) |
| Sematkan dan ganti nama | Sama seperti di app | P2 |
| Ingatan | Agent mengusulkan, pengguna menyetujui. Berkas Markdown yang bisa dibaca dan diubah. Rahasia ditolak | P2 |
| Aturan proyek | Membaca `AGENTS.md`, dengan `CLAUDE.md` sebagai cadangan | P1 |
| Ekspor | Markdown dan HTML, dengan pemindaian rahasia sebelum disimpan | P2 |

### 4.10 Gambar dan web

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Penerjemah gambar | Bila model tidak bisa melihat, model lain membacakan gambar menjadi teks. Izin sekali per chat, biayanya ditampilkan | P2 |
| Buat gambar | `/image`. Selalu menampilkan harga dan meminta izin. Timeout tidak diulang otomatis karena bisa tertagih dua kali | P3 |
| Cari di web | Lewat permintaan terpisah dengan model murah yang punya pencarian bawaan | P2 |
| Baca halaman | Hanya https; alamat jaringan internal dan URL berisi rahasia ditolak | P2 |

### 4.11 Skill, template, dan MCP

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| Skill | Membaca `.agents/skills` dan folder skill ghc | P1 (bawaan pi) |
| Pasang skill | Dari GitHub atau skills.md, dikunci ke commit tertentu | P2 |
| Template prompt | `/review`, `/test`, `/explain`, `/fix` | P2 |
| MCP | Server dari proyek baru berjalan setelah folder dipercaya. Environment yang diteruskan memakai daftar izin | P2 |
| Hook | Sebelum dan sesudah tool, untuk format dan lint | P3 |

### 4.12 Dukungan

| Sub-fitur | Perilaku dan logika | Prioritas |
|---|---|---|
| `/doctor` | Kunci, jaringan, versi Node, warna, tmux, clipboard, ruang disk | P1 |
| `/report` | Menggantikan `/bug` bawaan pi, yang mengirim laporan ke pembuat pi. Isi laporan ditampilkan dulu dan rahasia disensor | P1 |
| Pengumuman | Dari `/api/public/messages`, satu baris saat mulai, bisa ditutup | P1 |
| Pembaruan | Diberitahukan, tidak dipasang diam-diam | P1 |
| Apa yang baru | Sekali setelah versi berubah | P2 |
| Bantuan | Agent menjawab dari panduan ghc, bukan dari tebakan | P2 |

### 4.13 Yang sengaja tidak dibuat

Penyedia model lain, layanan latar bersama, mode suara, maskot dan animasi hias, ratusan perintah, tombol tunggal untuk melewati semua izin, serta LSP di v1.

---

## 5. Desain TUI

### 5.1 Prinsip

1. **Satu keputusan dalam satu waktu.** Hanya satu kotak aktif di layar.
2. **Tenang saat normal.** Warna hanya untuk hal yang butuh perhatian.
3. **Aktivitas satu baris, detail bila diminta.** Kegagalan terbuka otomatis, keberhasilan terlipat.
4. **Tampilan tidak melompat.** Tinggi area bawah tetap selama agent bekerja.
5. **Setiap tombol punya perintah `/`.** Tombol hanya jalan pintas.
6. **Istilah sama dengan app.** Izinkan / Selalu / Tolak, Mode rencana, Router Pintar.

### 5.2 Layar awal

```text
  GripHub Code 0.1.0                                      saldo 1.250 kredit
  ~/proyek/toko  (main)

  Contoh:
    Jelaskan struktur proyek ini
    Cari penyebab tes yang gagal
    Tambahkan validasi di form pendaftaran

╭──────────────────────────────────────────────────────────────────────────╮
│ › Tulis pesan, @ untuk berkas, / untuk perintah                          │
╰──────────────────────────────────────────────────────────────────────────╯
  Yang berisiko · ✦ Otomatis                                     ? bantuan
```

Contoh hanya tampil di folder yang belum punya chat. Folder yang sudah punya chat menampilkan tiga chat terakhir.

### 5.3 Saat bekerja

```text
› Tambahkan validasi email di form pendaftaran

  Saya cek dulu form dan aturan validasi yang sudah ada.

  ✓ Membaca 3 berkas                                     src/form, src/lib
  ✓ Mencari "validate"                                   12 hasil
  ✓ Mengubah src/form/register.tsx                       +14 −2
    12 │ - const ok = email.length > 0
    12 │ + const ok = isEmail(email)
  ◐ Menjalankan npm test                                 12 dtk

  Langkah 3/4 · Menjalankan tes
  ⠋ Bekerja · 45 dtk                                     Esc untuk berhenti
╭──────────────────────────────────────────────────────────────────────────╮
│ ›                                                                        │
╰──────────────────────────────────────────────────────────────────────────╯
  Yang berisiko · ✦ gpt-6.1-terra · konteks 18% · sesi ~0,9 · saldo 1.249
```

### 5.4 Akhir giliran

```text
  Validasi email sudah ditambahkan, dan pesan errornya muncul di bawah kolom.

  ✓ Tes lulus · npm test · 12,3 dtk
  ✓ Selesai · 1 mnt 15 dtk   ✦ gpt-6.1-terra · 24k token · ~0,42 kredit
```

### 5.5 Kartu izin

Kartu menggantikan kolom tulis, jadi tidak ada jendela bertumpuk.

```text
╭─ Jalankan perintah ini? ─────────────────────────────────────────────────╮
│ $ npm install zod                                                        │
│                                                                          │
│ Dampak   mengunduh paket, menjalankan skrip pemasangan, mengubah         │
│          package.json                                                    │
│ Alasan   dari agent: "untuk memvalidasi input form"                      │
│                                                                          │
│   1  Izinkan sekali                                                      │
│   2  Selalu untuk  npm install <paket>  di proyek ini                    │
│   3  Tolak dan beri arahan                                               │
╰──────────────────────────────────────────────────────────────────────────╯
```

| Aturan | Alasan |
|---|---|
| Perintah tampil utuh; bila panjang, bisa digulir | Bagian berbahaya tidak boleh tersembunyi |
| Alasan diberi label "dari agent" | Teks itu ditulis oleh pihak yang meminta izin |
| Pilihan 2 menunjukkan persis aturan yang akan disimpan | Pengguna tahu cakupan persetujuannya |
| Pilihan 2 hilang untuk tindakan merusak | Penghapusan tidak boleh disetujui untuk seterusnya |
| `Enter` tidak langsung mengizinkan, dan tombol diabaikan 300 ms setelah kartu baru muncul | Mencegah persetujuan tanpa sengaja |
| Karakter kontrol dan teks pembalik arah ditampilkan sebagai kode | Mencegah perintah yang tampil beda dari yang dijalankan |

### 5.6 Kartu lain

**Batas sesi hampir tercapai**

```text
╭─ Batas sesi hampir tercapai ─────────────────────────────────────────────╮
│ Terpakai ~18,2 dari 20 kredit. Saldo 1.231.                              │
│   1  Tambah 20 kredit                                                    │
│   2  Lanjut dengan model lebih murah                                     │
│   3  Berhenti di sini                                                    │
╰──────────────────────────────────────────────────────────────────────────╯
```

**Undo**

```text
╭─ Kembali ke sebelum "Tambahkan validasi email…" ─────────────────────────╮
│   src/form/register.tsx    kembali ke isi sebelumnya                     │
│   src/lib/email.ts         dihapus (dibuat oleh agent)                   │
│ Paket yang sudah dipasang tidak ikut dikembalikan.                       │
│   1  Berkas dan chat                                                     │
│   2  Berkas saja                                                         │
│   3  Chat saja                                                           │
╰──────────────────────────────────────────────────────────────────────────╯
```

**Pemilih model**

```text
╭─ Model ─────────────────────────────────────────────── cari: ▏───────────╮
│ › ✦ Otomatis (Pintar)      termurah yang sanggup                         │
│     gpt-5.6-luna           0,3/1jt · min 0,01    1,05jt   bekerja        │
│     gpt-6.1-terra          1,5/1jt · min 0,01    1,05jt   bekerja        │
│     claude-opus-5.6        5/1jt   · min 0,1     1jt      bekerja        │
│     glm-5.4                4/1jt   · min 0,1     1jt      lambat         │
╰──────── Enter pilih · Tab urutkan · → tingkat berpikir · Esc tutup ──────╯
```

### 5.7 Lebar terminal

| Lebar | Tata letak | Baris status |
|---|---|---|
| ≥ 120 | Satu kolom; panel samping opsional untuk langkah dan subagent | Lengkap, dengan folder dan cabang git |
| 80–119 | Satu kolom | `mode · model · konteks · sesi · saldo` |
| 60–79 | Diff satu kolom, tabel menjadi daftar | `mode · model · 18% · −0,9 · 1.249` |
| 40–59 | Kartu selebar layar, petunjuk tombol disembunyikan | Dua baris: mode dan model, lalu konteks dan saldo |
| < 40 | Tanpa kotak, teks polos | Mode dan saldo |

Saat menyempit, yang dibuang lebih dulu: petunjuk tombol, cabang git, folder, konteks, lalu model. **Mode izin dan saldo dibuang paling akhir.**

### 5.8 Warna

Mengikuti app. Latar layar tidak dicat, memakai latar terminal.

| Peran | Gelap | Terang | Dipakai untuk |
|---|---|---|---|
| Aksen | `#9E8CFC` | `#6E56CF` | Prompt, pilihan aktif, langkah aktif |
| Aksen kedua | `#7B93FF` | `#3E63DD` | Sedang bekerja |
| Sukses | `#3DD68C` | `#18794E` | Selesai, baris ditambah |
| Perhatian | `#FF8B3E` | `#C2410C` | Butuh izin, saldo menipis |
| Bahaya | `#FF6369` | `#CE2C31` | Gagal, baris dihapus, saldo habis |
| Redup | `#9E9EA6` | `#5F5F67` | Status dan detail |
| Permukaan | `#17171A` | `#F5F5F7` | Pesan pengguna |

- Urutan pemilihan: `NO_COLOR` → setelan pengguna → truecolor → 256 warna → 16 warna.
- Makna tidak pernah hanya lewat warna; selalu ada simbol atau kata.
- pi tidak mendukung `NO_COLOR`, jadi ghc yang menanganinya.

### 5.9 Simbol

| Arti | Simbol | Tanpa Unicode |
|---|---|---|
| Selesai | `✓` | `ok` |
| Gagal | `✗` | `x` |
| Berjalan | `◐` atau putaran | `...` |
| Menunggu | `○` | `-` |
| Dihentikan | `■` | `stop` |
| Butuh jawaban | `?` | `?` |
| Dipilih Router Pintar | `✦` | `auto` |

Tidak memakai emoji karena lebarnya berbeda di tiap terminal.

### 5.10 Gerak dan kecepatan

| Hal | Sasaran (usulan) |
|---|---|
| `griphub --version` | < 100 ms |
| Siap diketik di laptop | < 500 ms |
| Siap diketik di Termux | < 1,5 detik |
| `Esc` sampai status berubah | < 100 ms |
| Jumlah animasi bersamaan | Satu |
| Menunggu jawaban > 1 detik | Detik berjalan ditampilkan |
| Menunggu jawaban > 10 detik | Nama model, percobaan ke berapa, dan cara membatalkan |

Saat mulai, ghc tidak menunggu jaringan. Model diambil dari simpanan, saldo menyusul.

### 5.11 Masuk pertama kali

Paling banyak empat layar:

1. **Bahasa:** ditebak dari sistem, cukup satu `Enter`.
2. **Kunci:** tempel kunci atau buka portal. Bila cocok, saldo langsung tampil.
3. **Cara kerja:** Yang berisiko (disarankan) atau Tanya semua, masing-masing dengan satu kalimat penjelasan.
4. **Percaya folder ini?** Hanya bila folder berisi MCP, hook, skill, atau setelan proyek. Isinya didaftar.

Pengguna tidak diminta memilih model; bawaannya Otomatis (Pintar).

### 5.12 Pesan error

Susunannya tetap: apa yang terjadi, apa yang aman, apa yang bisa dilakukan.

| Keadaan | Teks |
|---|---|
| Saldo habis | "Saldo habis. Pekerjaanmu tersimpan di chat ini." + pilihan |
| Terlalu banyak permintaan | "Terlalu ramai. Dicoba lagi dalam 12 dtk (2/3)." |
| Model kehabisan kapasitas | "gpt-6.1-terra sedang penuh. Pindah ke gpt-5.6-luna." |
| Kunci ditolak | "Kunci ditolak. Jalankan `griphub login`." |
| Tidak ada koneksi | "Tidak ada koneksi. Pesanmu kembali ke kolom tulis." |
| Agent berputar-putar | "Perintah yang sama dijalankan 5 kali tanpa hasil baru. Mau diarahkan?" |
| Bug ghc | "Terjadi kesalahan. Detailnya ada di `<path log>`." |

### 5.13 Aksesibilitas

- `--screen-reader`: tanpa kotak, tanpa animasi, tiap blok berlabel, menu dijawab dengan angka. (P2)
- Setelan tanpa animasi. (P1)
- Mouse hanya tambahan dan bisa dimatikan. (P1)

---

## 6. Perintah dan tombol

### 6.1 Di terminal

| Perintah | Fungsi | Prioritas |
|---|---|---|
| `griphub` | Buka TUI di folder ini | P1 |
| `griphub "pesan"` | Buka TUI dan langsung kirim | P1 |
| `griphub -p "pesan"` | Sekali jalan tanpa TUI | P1 |
| `griphub -c` / `-r` | Lanjutkan chat terakhir / pilih chat | P1 |
| `griphub login` / `logout` | Kunci API | P1 |
| `griphub balance` | Saldo dan pemakaian; `--json` untuk skrip | P1 |
| `griphub models` | Daftar model; `--json` | P1 |
| `griphub doctor` | Pemeriksaan | P1 |
| `griphub policy check "<perintah>"` | Menunjukkan apakah sebuah perintah diizinkan, ditanyakan, atau ditolak, beserta alasannya | P1 |
| `griphub update` | Pembaruan | P1 |
| `griphub mcp` / `skill` | Kelola MCP dan skill | P2 |
| `griphub attach` | Sambung ke agent di server | P3 |
| `griphub send` / `pull` | Serah terima chat | P3 |
| `griphub devices` | Perangkat tersambung | P3 |

### 6.2 Di dalam chat

Nama utama berbahasa Inggris, sama seperti CLI lain. Alias Indonesia juga diterima.

| Perintah | Alias | Fungsi |
|---|---|---|
| `/help` | `/bantuan` | Daftar perintah dan tombol |
| `/model` | | Pilih model |
| `/thinking` | `/berpikir` | Tingkat berpikir |
| `/mode` | | Mode izin |
| `/plan` | `/rencana` | Mode rencana |
| `/balance` | `/saldo` | Saldo, tier, kedaluwarsa, isi ulang |
| `/cost` | `/biaya` | Rincian biaya |
| `/limit` | `/batas` | Batas kredit sesi dan harian |
| `/undo`, `/redo` | `/urungkan` | Kembalikan perubahan |
| `/diff` | `/perubahan` | Tinjau perubahan |
| `/commit` | | Tinjau dan commit |
| `/test` | `/tes` | Jalankan verifikasi sekarang |
| `/context` | `/konteks` | Isi konteks dan biayanya |
| `/compact` | `/ringkas` | Ringkas sekarang |
| `/new`, `/resume`, `/fork` | `/baru`, `/lanjut`, `/cabang` | Kelola chat |
| `/memory` | `/ingatan` | Lihat dan ubah ingatan |
| `/agents` | `/agen` | Subagent dan pekerjaan latar |
| `/settings` | `/setelan` | Setelan |
| `/doctor`, `/report` | `/lapor` | Pemeriksaan dan laporan masalah |
| `/quit` | `/keluar` | Keluar |

Perintah bawaan pi yang dialihkan: `/login`, `/model`, `/settings`, `/share`, `/bug`, `/changelog`. pi mendahulukan perintah bawaannya sendiri, jadi pengalihan dilakukan di kolom tulis. Cara ini sudah diuji pada `/bug` dan `/login`.

### 6.3 Tombol

| Tombol | Saat diam | Saat bekerja |
|---|---|---|
| `Enter` | Kirim | Arahkan pekerjaan sekarang |
| `Tab` | Pelengkapan | Antre untuk giliran berikutnya |
| `Ctrl+J` | Baris baru | Baris baru |
| `Esc` | Tutup kartu | Hentikan |
| `Esc Esc` | Undo (bila kolom kosong) | |
| `Shift+Tab` | Putar mode: Rencana → Tanya semua → Yang berisiko | Sama |
| `Ctrl+L` | Pilih model | |
| `Ctrl+O` | Buka atau lipat detail | Sama |
| `Ctrl+G` | Editor luar | |
| `Ctrl+C` | Kosongkan; dua kali untuk keluar | Hentikan |
| `?` | Bantuan (bila kolom kosong) | |

- "Bypass semua" sengaja tidak ada di putaran `Shift+Tab`; harus lewat `/mode` dan konfirmasi.
- `Shift+Tab` dipakai pi untuk tingkat berpikir, jadi pemetaan pi dipindah lebih dulu.
- `Ctrl+B`, `Ctrl+A`, `Ctrl+S`, `Ctrl+Q`, dan `Ctrl+Z` tidak dipakai untuk hal penting karena sering direbut tmux, screen, atau terminal.
- Baris tombol bawaan Termux tidak punya `Shift`, jadi semua fungsi juga tersedia lewat perintah.

---

## 7. API GripHub dan biaya

Alamat dasar: `https://griphubrouter.web.id`. Diuji 22 Desember 2026 dengan permintaan kecil.

### 7.1 Endpoint dan pemakaiannya

| Endpoint | Isi | Fitur ghc |
|---|---|---|
| `GET /v1/models` | 66 model: kemampuan, konteks, output, format berpikir | Pemilih model, Router Pintar, batas konteks |
| `POST /v1/responses` | Format OpenAI Responses | Model GPT |
| `POST /v1/messages` | Format Anthropic | Model Claude |
| `POST /v1/chat/completions` | Format OpenAI Chat | Model lainnya |
| `POST /v1/images/generations` | Gambar, dihitung per gambar | `/image` |
| `GET /v1/credits` | Saldo, kedaluwarsa, pemakaian per model, tarif | Cek kunci, baris status |
| `GET /api/user-usage` | Tier, minimum per model (`floorCredits`), stok, pemberitahuan | Tarif, `/balance`, peringatan |
| `GET /api/user-usage/requests` | Log per permintaan: token, kredit, latensi; sampai 200 baris | Biaya nyata, `/cost` |
| `GET /api/portal/model-status` | Tingkat berhasil, latensi, TTFT, token/detik | Kesehatan model, urutan tercepat, cadangan |
| `GET /api/public/model-rank` | Peringkat pemakaian; tanpa kunci | Urutan terpopuler |
| `GET /api/public/messages` | Pengumuman dua bahasa; tanpa kunci | Baris pengumuman |
| `POST /api/user-usage/rotate` | Ganti kunci (dibaca dari portal, belum dipanggil) | `griphub key rotate` |

**Hanya lewat portal:** isi saldo dan pembuatan kunci terbatas. ghc membuka halaman portalnya.

**Tidak tersedia:** `/v1/files`, `/v1/batches`, `/v1/moderations`, dan endpoint pencarian web terpisah.

**Jadwal ambil data (usulan):**

| Data | Kapan diambil |
|---|---|
| Model dan tarif | Sekali sehari, dan saat pemilih dibuka bila sudah lebih dari 1 jam |
| Saldo | Saat mulai dan di akhir giliran, paling sering sekali per menit |
| Log permintaan | Setelah giliran selesai, untuk mencocokkan biaya |
| Kesehatan model | Saat pemilih dibuka dan saat model gagal; disimpan 5 menit |
| Pengumuman | Saat mulai; disimpan 1 jam |

### 7.2 Rumus biaya

```text
kredit = maks(minimum model, tarif × (token masuk + token keluar) / 1.000.000) × (1 − diskon tier)
```

- Cache tidak mengurangi kredit. Permintaan dengan 10.198 token masuk ditagih 0,015327 kredit, baik tanpa cache maupun saat 10.189 token di antaranya berasal dari cache (uji pada Claude Haiku 4.5).
- Minimum berlaku per permintaan. 26 token di GPT-5.6 Luna tetap ditagih 0,01 kredit (uji).
- Diskon tier: Gold 3%, Platinum 5%, Diamond 7%.
- 1 kredit = Rp 300.

**Titik impas** adalah jumlah token saat tarif menyamai minimum. Di bawah titik itu, memperkecil konteks tidak menghemat apa pun.

**Contoh:** satu giliran berisi 10 permintaan dengan konteks 40 ribu token. Token jawaban diabaikan.

| Model | Tarif | Minimum | Per permintaan | 10 permintaan |
|---|---|---|---|---|
| `gpt-5.6-luna` | 0,3 | 0,01 | 0,012 | **0,12** |
| `hy4` | 0,5 | 0,1 | 0,1 (kena minimum) | **1,0** |
| `gpt-6.1-terra` | 1,5 | 0,01 | 0,06 | **0,6** |
| `claude-opus-5.6` | 5 | 0,1 | 0,2 | **2,0** |

Tarif `hy4` lebih murah daripada `gpt-6.1-terra`, tetapi giliran ini lebih mahal karena minimumnya.

### 7.3 Aturan hemat

**Meringkas konteks cepat balik modal.** Karena seluruh konteks dibayar ulang di setiap permintaan, meringkas 150 ribu token menjadi 20 ribu menghemat 130 ribu token per permintaan berikutnya. Biaya meringkasnya sekitar satu kali 150 ribu token, jadi impas setelah kira-kira dua permintaan.

Yang membatasi adalah mutu: ringkasan bisa menghilangkan detail. Usulannya:

| Aturan | Nilai awal |
|---|---|
| Ringkas otomatis | Saat konteks mencapai 120 ribu token atau 65% jendela model, mana yang lebih dulu |
| Yang dipertahankan | Pesan asli pengguna, langkah kerja, berkas yang sudah diubah, 20 ribu token terakhir |
| Batas bawah | Tidak meringkas di bawah titik impas model |
| Waktu | Di antara giliran, atau di antara langkah pada giliran yang panjang |
| Setelan | Hemat (80 ribu) / Seimbang (120 ribu) / Detail (300 ribu, seperti app) |

Angka 80 dan 120 ribu adalah usulan awal dan perlu diuji pada pekerjaan nyata.

**Aturan lain:**

1. **Hasil tool dibayar berulang.** Hasil 10 ribu token yang ikut terkirim di 20 permintaan Opus menghabiskan 1 kredit. Karena itu hasil dipotong dan versi penuhnya disimpan ke berkas.
2. **Gabungkan bacaan.** Lima berkas dalam satu permintaan lebih murah daripada lima permintaan.
3. **Pencarian luas diserahkan ke subagent murah.** Yang masuk ke konteks utama hanya ringkasannya.
4. **Penghangat cache dimatikan.** pi menyalakannya secara bawaan. Di GripHub itu hanya menambah biaya.
5. **Awalan prompt tetap stabil.** Tidak menghemat kredit, tetapi mempercepat jawaban.
6. **Pencarian web dipisah**, supaya hasil panjang tidak menetap di konteks utama.

### 7.4 Router Pintar

Memilih model per pesan. Keputusannya dibuat di perangkat, tanpa memanggil model tambahan.

```mermaid
flowchart LR
  A[Pesan] --> B[Tentukan kelas: ringan, sedang, berat]
  B --> C[Saring model]
  C --> D[Hitung biaya giliran]
  D --> E[Pilih yang termurah]
  E --> F{Berhasil?}
  F -->|gagal atau dikoreksi| G[Naik kelas]
  F -->|3 giliran lancar| H[Boleh turun kelas]
```

| Langkah | Aturan |
|---|---|
| Kelas awal | Coding mulai dari sedang |
| Naik kelas | Kata kerja berat, pesan lebih dari 1.500 karakter, ada blok kode, percakapan panjang |
| Saring | Sehat, stok tersedia, tarif diketahui, mendukung tool, konteks cukup, bisa melihat gambar bila perlu |
| **Biaya giliran** | `perkiraan permintaan × maks(minimum, tarif × rata-rata konteks)` |
| Perkiraan permintaan | Ringan 3, sedang 6, berat 10; lalu belajar dari pemakaian sendiri |
| Gagal | Naik satu kelas untuk giliran berikutnya |
| Tampilan | Selalu menunjukkan model terpilih dan alasannya, misalnya "sedang · termurah yang sehat" |
| Kendali | Kunci ke satu model, larang model tertentu, atau batasi kelas tertinggi |

Router Pintar di app memakai kelas harga sebagai pengganti kemampuan. ghc memulai dengan cara yang sama, lalu memakai hasil verifikasi untuk menilai model mana yang benar-benar berhasil.

### 7.5 Perilaku API yang harus ditangani

| Perilaku (uji) | Penanganan |
|---|---|
| Dua bentuk error: teks langsung atau objek | Satu pengurai untuk keduanya |
| Model kehabisan kapasitas dan batas laju sama-sama berkode 429 | Bedakan dari isi pesan: yang pertama pindah model, yang kedua menunggu |
| Batas 600 permintaan per 60 detik, dengan sisa di header | Satu penghitung bersama untuk chat dan subagent |
| Baris `: keep-alive` di awal aliran | Diabaikan, bukan tanda macet |
| `/v1/messages` mengalirkan jawaban bila `stream` tidak diisi | Selalu mengisi `stream` |
| Nama model di jawaban bisa berbeda dari yang diminta | Tarif dan tampilan memakai nama yang diminta |
| `previous_response_id` yang tidak dikenal diabaikan tanpa error | Selalu mengirim riwayat lengkap |
| Penghitung token bawaan tidak akurat | Biaya dihitung dari `usage` di jawaban |
| Pemikiran terenkripsi tersedia dengan `store: false` | Dikirim balik di antara langkah tool |
| Tidak ada model embedding di daftar | Pencarian kode memakai pencarian teks |

### 7.6 Aturan coba ulang

| Keadaan | Tindakan |
|---|---|
| Jaringan putus sebentar, 5xx | Maksimal 3 kali dengan jeda membesar |
| Batas laju | Tunggu sesuai header, tampilkan hitung mundur |
| Kapasitas model habis | Pindah ke model cadangan, tidak diulang |
| Saldo atau batas habis | Berhenti, tidak diulang |
| Kunci ditolak, permintaan salah | Berhenti dengan penjelasan |
| Gambar timeout | Tidak diulang otomatis; ada kemungkinan sudah tertagih |

---

## 8. Keamanan dan izin

### 8.1 Batasnya

Izin adalah pertanyaan sebelum tindakan berisiko, **bukan pagar keamanan penuh**. Di HP, app dibatasi oleh Android. Di laptop, agent berjalan dengan hak penuh pengguna. ghc harus menyatakan ini di panduan, dan menyediakan sandbox sebagai lapisan kedua di P2.

### 8.2 Mode

| Mode | Membaca | Mengubah berkas proyek | Perintah shell |
|---|---|---|---|
| Rencana | Ya | Ditolak | Hanya yang terbukti hanya membaca |
| Tanya semua | Ya | Ditanya | Ditanya, kecuali yang hanya membaca |
| **Yang berisiko** (bawaan) | Ya | Ya, dengan titik simpan | Yang dikenal aman langsung jalan, sisanya ditanya |
| Bypass semua | Ya | Ya | Ya, dengan peringatan tetap di baris status |

Membaca berkas rahasia selalu ditanya, kecuali di mode Bypass. Untuk skrip tanpa manusia, yang seharusnya ditanya langsung **ditolak**.

### 8.3 Pemeriksa perintah

Pemeriksa ini ditulis baru, dengan prinsip kebalikan dari daftar larangan: **yang tidak dikenali akan ditanyakan.**

```mermaid
flowchart TB
  A[Perintah shell] --> B[Urai menjadi bagian-bagian]
  B --> C{Bisa diurai penuh?}
  C -->|tidak| Q[Tanya, tanpa pilihan Selalu]
  C -->|ya| D[Nilai setiap bagian]
  D --> E{Ada yang dilarang?}
  E -->|ya| T[Tolak]
  E -->|tidak| F{Semua dikenal aman?}
  F -->|ya| J[Jalankan]
  F -->|tidak| Q2[Tanya]
```

| Kelas | Contoh | Hasil bawaan |
|---|---|---|
| Hanya membaca | `ls`, `git status`, `rg`, `cat` pada berkas biasa | Jalan |
| Kerja proyek yang lazim | Perintah tes dan build yang sudah disetujui untuk proyek ini | Jalan |
| Mengubah di dalam proyek | `mkdir`, `mv` di dalam folder | Jalan, setelah titik simpan |
| Menghapus atau membuang perubahan | `rm`, `git reset --hard`, `git clean` | Tanya, tanpa "Selalu" |
| Memasang atau menjalankan kode dari luar | Pemasangan paket, unduh lalu jalankan | Tanya |
| Memublikasikan | `git push`, rilis paket, deploy | Tanya |
| Infrastruktur dan database | Kubernetes, Terraform, Docker, perintah SQL yang mengubah data | Tanya, tanpa "Selalu" |
| Hak istimewa dan sistem | `sudo`, layanan sistem, penjadwal | Tanya, tanpa "Selalu" |
| Di luar folder proyek | Menulis ke path mana pun di luar proyek | Tanya |
| Rahasia | Kunci SSH, kredensial cloud, `.env`, keychain | Tanya |
| Tidak dikenal atau tidak bisa diurai | Semua sisanya | Tanya |

**Syarat lulus:** pemeriksa diuji dengan daftar kasus berisi perintah berbahaya dan perintah aman. Perintah aman yang ikut ditanyakan juga dihitung sebagai kegagalan, karena pertanyaan yang terlalu sering membuat pengguna menekan Izinkan tanpa membaca.

### 8.4 Aturan "Selalu"

- Disimpan per proyek di folder data pengguna, bukan di repo, sehingga repo tidak bisa memberi izin sendiri.
- Berbasis hasil penguraian perintah, bukan awalan teks. Izin untuk `cd app && git push` tidak mencakup `cd app && rm -rf ~`.
- Pola terlalu lebar ditolak, misalnya `bash *`, `python *`, atau `npx *`.
- Bisa dilihat dan dihapus di `/mode`.
- Bila beberapa aturan cocok, yang paling ketat menang.

### 8.5 Perlindungan lain

| Ancaman | Perlindungan | Prioritas |
|---|---|---|
| Repo jahat mengalihkan kunci | Setelan proyek tidak boleh mengatur alamat API, kunci, penyedia, atau mode Bypass | P1 |
| Repo menjalankan kode saat dibuka | MCP, hook, dan ekstensi proyek mati sampai folder dipercaya. Perubahan isinya meminta kepercayaan ulang | P1 |
| Kunci terbaca oleh perintah | `GRIPHUB_API_KEY` dibuang dari environment semua perintah, tes, dan MCP | P1 |
| Agent mengubah izinnya sendiri | Folder data ghc dan `.git/hooks` tidak bisa ditulis agent tanpa izin | P1 |
| Instruksi tersembunyi di web atau issue | Isi dari luar dibingkai sebagai data, bukan perintah | P1 |
| Data keluar lewat URL | URL yang memuat rahasia ditolak | P2 |
| Teks yang menipu di terminal | Kode kontrol dibuang dari teks model dan tool | P1 |
| Jaringan internal | `web_fetch` menolak alamat privat di setiap pengalihan | P2 |
| Rahasia terkirim ke model | Peringatan saat isi berkas tampak seperti kunci | P2 |
| Sandbox sistem | bubblewrap di Linux dan Seatbelt di macOS, dengan keterangan jelas bila tidak tersedia | P2 |
| Paket npm disusupi | Versi pi dikunci, rilis dari CI dengan provenance, tanpa skrip pascapasang | P1 |

---

## 9. Mode skrip dan CI

> Yang berlaku sekarang ada di [docs/skrip.md](docs/skrip.md).

`griphub -p "pesan"` tidak pernah bertanya dan tidak pernah menggantung.

```bash
griphub -p "Perbaiki lint" --allow "npm run lint" --max-credits 5 --json
```

| Flag | Fungsi |
|---|---|
| `--json` | Satu peristiwa JSON per baris; kemajuan ke stderr |
| `--allow "<perintah>"` | Mengizinkan satu pola, bisa diulang |
| `--max-credits N` | Batas kredit, termasuk subagent |
| `--max-turns N` | Batas langkah |
| `--model`, `--thinking` | Pilihan model |
| `--trust` | Mempercayai folder untuk proses ini saja |
| `--no-session` | Tidak menyimpan chat |

| Kode keluar | Arti |
|---|---|
| 0 | Selesai dan tidak ada tindakan yang ditolak |
| 1 | Gagal karena model, jaringan, atau bug |
| 2 | Salah pakai atau salah setelan |
| 3 | Selesai, tetapi ada tindakan yang ditolak |
| 4 | Kunci bermasalah |
| 5 | Saldo atau batas kredit habis |
| 6 | Batas langkah, waktu, atau agent berputar-putar |
| 7 | Folder belum dipercaya |
| 130 / 143 | Dihentikan |

```json
{"v":1,"type":"session.started","session":"…","model":"auto","mode":"deny_risky","credit_limit":50}
{"v":1,"type":"tool.completed","tool":"shell","command":"npm publish","status":"denied","reason":"publikasi"}
{"v":1,"type":"turn.completed","status":"completed_with_denials","credits":0.42,"credits_source":"estimate"}
```

Selalu ada tepat satu peristiwa penutup, dan kode keluar diturunkan dari peristiwa itu. pi sendiri hanya mengembalikan 0 atau 1, jadi ghc membungkusnya.

---

## 10. Data dan setelan

### 10.1 Letak

```text
~/.griphub-code/
  settings.json          setelan pengguna
  permissions.json       aturan "Selalu" per proyek
  agent/                 milik pi: sessions/, skills/, prompts/, AGENTS.md
  cache/                 model, tarif, kesehatan; aman dihapus
  checkpoints/           titik simpan per proyek
  memory/                ingatan global dan per proyek
  logs/

<proyek>/.griphub-code/
  settings.json          perintah tes, model bawaan; terbatas (bagian 8.5)
```

Kunci API disimpan di keychain, bukan di folder ini. Bila keychain tidak ada, dipakai berkas terpisah berizin 0600.

### 10.2 Setelan utama

| Setelan | Bawaan | Pilihan |
|---|---|---|
| Bahasa | Mengikuti sistem | Indonesia, Inggris |
| Bahasa jawaban | Mengikuti pesan | Otomatis, Indonesia, Inggris |
| Model | Otomatis (Pintar) | Semua model |
| Kelas tertinggi Router Pintar | Berat | Ringan, sedang, berat |
| Mode izin | Yang berisiko | Bagian 8.2 |
| Batas harian | Ditawarkan setelah masuk | 0 = tanpa batas |
| Batas per sesi | Tanpa batas | Angka kredit |
| Ringkas otomatis | Seimbang | Hemat, seimbang, detail, mati |
| Verifikasi mandiri | Nyala, 3 putaran | 0–20 putaran |
| Batas subagent | 30 menit, 10 kredit | Bebas. App memakai 50 kredit; di sini diturunkan (usulan) |
| Tema | Mengikuti terminal | Terang, gelap, terminal |
| Animasi | Nyala | Mati |
| Notifikasi | Saat jendela tidak aktif | Selalu, mati |

Urutan pengaruh: flag → environment → setelan proyek yang diizinkan → setelan pengguna → bawaan.

### 10.3 Aturan penyimpanan

- Setiap berkas ditulis utuh lalu ditukar, dengan salinan cadangan. Berkas rusak dikarantina, tidak dianggap kosong.
- Beberapa terminal boleh terbuka bersamaan. Berkas bersama memakai kunci tulis.
- Chat disimpan segera. Terminal yang tertutup mendadak kehilangan paling banyak langkah yang sedang berjalan.
- Tidak ada telemetri di v1. Bila kelak ada, harus dinyalakan pengguna.

---

## 11. Sinkron dengan app Android

### 11.1 Cara menyambung

| Cara | Untuk siapa | Yang terjadi | Status |
|---|---|---|---|
| **A. Agent di server** | Punya VPS | App dan ghc melihat agent, chat, dan berkas yang sama di server | Bisa bergantian dengan app sekarang; bersamaan butuh app baru |
| **B. Sinkron GitHub** | Tanpa server | Chat dikirim lewat repo privat `griphub-sync` | Bisa sekarang, sebagai salinan chat baru |
| **C. Ekspor dan impor** | Pindah sekali | `griphub backup --to akun@server`, atau berkas cadangan yang dipulihkan di sana | Bisa sekarang |
| D. Laptop sebagai host | HP mengendalikan laptop | App tersambung ke laptop | Nanti, perubahan besar |
| E. Layanan perantara | Tanpa server dan VPN | Butuh layanan baru | Tidak direncanakan |

**Cara A adalah jalur utama** karena datanya hanya satu, jadi tidak ada konflik.

### 11.2 Yang dilihat pengguna

**Lanjut di laptop (A)**

```text
$ griphub attach
  Tersambung ke server · toko · "Perbaiki halaman checkout"
  HP akan terputus dari agent selama kamu di sini. Lanjut? [y/N]
```

Peringatan itu hanya muncul bila agent di server masih versi lama, yang melayani satu perangkat. Keluar dari ghc tidak menghentikan pekerjaan agent.

**Kirim ke HP**

| Perintah | Hasil |
|---|---|
| `griphub send server` | Chat dan perubahan kode pindah ke server, lalu muncul di daftar chat app |
| `griphub send phone` | Salinan chat dikirim lewat GitHub dan muncul setelah app menyinkron |
| `griphub pull` | Memilih chat dari HP atau server untuk dilanjutkan di laptop |

Sebelum mengirim, ghc menunjukkan yang ikut dan yang tidak: berkas rahasia, perubahan yang belum di-commit, dan pekerjaan latar.

### 11.3 Serah terima chat

```mermaid
sequenceDiagram
  participant L as ghc di laptop
  participant S as Server
  participant H as App di HP
  L->>L: tunggu giliran selesai
  L->>L: periksa rahasia, tampilkan ringkasan
  L->>S: kirim perubahan kode sebagai git bundle
  alt folder di server bersih
    S->>S: terapkan perubahan
  else ada perubahan lain
    S->>S: buat worktree baru, tidak menimpa
  end
  L->>S: kirim berkas chat
  L->>L: tandai chat lokal hanya-baca
  H->>S: buka daftar chat
  S-->>H: chat muncul
```

**Mencocokkan proyek:** path di HP, server, dan laptop berbeda, jadi proyek dikenali dari alamat `origin` git. Proyek tanpa `origin` dikenali dari nama folder, dan penautan pertamanya ditanyakan.

### 11.4 Bila chat berubah di dua tempat

Yang dibandingkan adalah id setiap pesan, bukan ukuran berkas atau waktu.

| Keadaan | Tindakan |
|---|---|
| Sama | Tidak ada |
| Satu sisi hanya lebih maju | Sisi yang tertinggal menyusul |
| Keduanya punya pesan baru | **Keduanya disimpan.** Chat laptop menjadi chat baru "… (laptop)" |
| Dihapus di satu sisi, berubah di sisi lain | Perubahan dipertahankan, pengguna diberi tahu |

Selama app versi sekarang masih dipakai, ghc **selalu** membuat chat baru saat mengirim lewat GitHub.

### 11.5 Yang ikut dan yang tidak

| Data | Aturan |
|---|---|
| Chat dan namanya | Ikut, satu penulis pada satu waktu |
| Kode proyek | Lewat git |
| Template dan skill | Hanya menambah yang belum ada |
| Sematan | Tahap lanjut |
| Ingatan | Tidak ikut (keputusan 8) |
| Jadwal | Tetap di satu perangkat; salinannya selalu dalam keadaan mati |
| Kunci API, token, kunci SSH | **Tidak pernah** |
| Setelan, MCP, mode izin, aturan "Selalu" | **Tidak pernah** |
| Titik simpan undo | **Tidak pernah**, karena bisa berisi `.env` |

### 11.6 Perubahan yang dibutuhkan di app dan agent server

| # | Perubahan | Hasil |
|---|---|---|
| 1 | Setiap pesan dan peristiwa membawa id chat | Pesan tidak bisa masuk ke chat yang salah setelah pindah perangkat |
| 2 | Agent server melayani beberapa perangkat | HP dan laptop aktif bersamaan |
| 3 | Agent mengumumkan kemampuannya sebelum tersambung | ghc tahu apakah HP akan terputus |
| 4 | Kartu izin yang sudah dijawab hilang di perangkat lain; jawaban pertama yang berlaku | Tidak ada jawaban ganda |
| 5 | Satu perangkat memegang kemudi untuk pindah chat, ganti model, dan undo | Tidak saling menarik |
| 6 | Sinkron GitHub menyimpan kedua versi chat yang bercabang | Tidak ada pesan yang hilang |
| 7 | Daftar perangkat dan pencabutan | Laptop hilang bisa diputus |

Agent server dipasang dari paket di dalam APK, jadi perubahan ini terbit bersama rilis app. Nomor 1 dan 6 layak dikerjakan lebih dulu karena juga berguna tanpa ghc.

### 11.7 Menghubungkan laptop

1. `griphub pair` membuat kunci SSH khusus dan menampilkan satu baris perintah.
2. Baris itu ditempel di terminal server yang ada di app.
3. ghc menyimpan identitas server. Bila identitasnya berubah, koneksi berhenti dan tidak ada pilihan "terima saja".

Untuk bekerja lewat `attach`, laptop tidak membutuhkan kunci API karena yang memanggil router adalah agent di server.

### 11.8 Keadaan gagal

| Kejadian | Perilaku |
|---|---|
| Laptop tidur di tengah giliran | Agent tetap bekerja; ghc menyusul saat tersambung lagi |
| Pesan terkirim tetapi jawaban konfirmasinya hilang | Ditandai "mungkin sudah sampai", tidak dikirim ulang otomatis |
| Proyek belum ada di tujuan | Tawarkan klon, pilih folder, atau buka hanya-baca |
| Berkas chat rusak saat dikirim | Sidik jari tidak cocok, salinan dibuang, yang lama tetap utuh |
| Agent server memakai format lebih baru | Hanya-baca, dengan ajakan memperbarui ghc |
| ghc dijalankan di server itu sendiri | Menyambung ke agent yang sudah berjalan, tidak membuka berkas chat-nya |

---

## 12. Pelajaran dari CLI lain

Rincian lengkap ada di folder [`riset/`](riset/).

| Produk | Ditiru | Dihindari |
|---|---|---|
| **OpenCode** | Aktivitas satu baris, kartu izin menggantikan kolom tulis, tanda "sudah ditinjau" di diff, potong hasil tool awal dan akhir | Layanan latar bersama, menjalankan plugin proyek tanpa bertanya, tidak ada rem berputar-putar |
| **Codex** | Setelan proyek tidak bisa mengalihkan kunci, aturan paling ketat menang, larangan pola terlalu lebar, `Enter` mengarahkan dan `Tab` mengantre | Izin yang sekaligus melepas sandbox, semua kegagalan berkode 1 |
| **Gemini CLI** | Dialog kepercayaan yang mendaftar isi folder, hasil panjang disimpan ke berkas, undo tiga pilihan | Satu tombol untuk menyetujui semua, awal perintah terpotong di kartu izin |
| **pi** | Dasar seluruh ghc | Bawaan tanpa izin, penghangat cache menyala, `/bug` mengirim ke luar |
| **Crush** | Saldo di layar utama, perintah berbahaya tetap ditahan. Hanya polanya; lisensinya membatasi pemakaian kode | |
| **Kilo** | Layar saldo habis yang bisa ditindaklanjuti, peringatan biaya sesi | |
| **Copilot CLI** | Batas lunak yang bertanya di 90%, tampilan sempit yang rapi | |
| **Aider** | Undo yang sederhana, tampilan ramah scrollback | |

Keluhan pengguna yang paling sering muncul di produk-produk ini adalah **biaya yang mengejutkan**. Di situlah ghc paling bisa unggul.

---

## 13. Tahap pengerjaan

Setiap tahap harus bisa dipakai dan memenuhi syarat selesainya sebelum lanjut.

### Tahap 0: Fondasi

- Struktur repo, CI, versi pi terkunci, router tiruan untuk tes.
- Modul `core` pertama: akun, tarif, model, penyimpanan.
- Pemeriksa perintah dan `griphub policy check`.
- Buktikan hal yang belum diuji: kunci tanpa environment, biaya nyata di riwayat, kecepatan buka.

**Selesai bila:** daftar kasus pemeriksa perintah lulus, dan perkiraan biaya cocok dengan log router pada 50 permintaan nyata.

### Tahap 1: Inti yang bisa dipakai

- Semua fitur P1: masuk, saldo, model, Router Pintar, izin, undo, mode rencana, batas kredit, ringkas otomatis, `-p`.
- Teks Indonesia dan Inggris, tampilan 60 sampai 120 kolom.

**Selesai bila:**
- pengguna baru bisa masuk dan mendapat jawaban pertama dalam satu menit;
- satu pekerjaan nyata selesai dari awal sampai commit;
- undo mengembalikan semua berkas proyek yang diubah agent;
- kunci API tidak ditemukan di log, riwayat chat, maupun environment perintah.

### Tahap 2: Pembeda

- Verifikasi mandiri, subagent, ingatan, `/diff`, `/commit`, pekerjaan latar, penerjemah gambar, web, MCP, sandbox.
- Perkiraan biaya per model dari pemakaian sendiri.

**Selesai bila:** pada kumpulan tugas uji yang sama, Router Pintar lebih murah daripada satu model tetap dengan tingkat berhasil yang setara.

### Tahap 3: Menyambung dengan HP

- `pair`, `attach`, `send`, `pull`, dengan app versi sekarang.
- Setelah itu perubahan app di bagian 11.6.

**Selesai bila:** chat berpindah HP → laptop → HP tanpa pesan hilang atau ganda, termasuk saat koneksi diputus di tengah jalan.

### Tahap 4: Rilis umum

- Paket npm dengan provenance, panduan, halaman pasang di portal, pembaruan, mode pembaca layar.

**Selesai bila:** pemasangan bersih berhasil di Linux, macOS, dan WSL, dan beta kecil berjalan tanpa kejadian biaya tak terduga.

### Pengujian di setiap tahap

| Jenis | Isi |
|---|---|
| Unit | Tarif, Router Pintar, pemeriksa perintah, undo |
| Router tiruan | Semua bentuk error, aliran terputus, saldo habis, model penuh |
| Terminal | Rekaman tampilan di 40, 60, 80, dan 120 kolom, gelap, terang, tanpa warna |
| Tugas nyata | Kumpulan tugas tetap untuk mengukur keberhasilan dan kredit per tugas |
| Versi pi | Seluruh suite dijalankan sebelum versi pi dinaikkan |

---

## 14. Risiko

| Risiko | Dampak | Penanganan |
|---|---|---|
| pi berubah cepat | Ekstensi rusak setelah pembaruan | Versi dikunci, naik versi lewat suite penuh |
| Penggantian nama memakai `PI_PACKAGE_DIR`, yang tidak dibuat untuk itu | Bisa berhenti berfungsi | Diuji di CI; fork kecil sebagai cadangan |
| Menu bawaan pi berbahasa Inggris | Bahasa campur | Ganti menu yang paling sering dipakai; fork bila masih mengganggu |
| Izin terlalu cerewet atau terlalu longgar | Pengguna berhenti membaca, atau kerusakan terjadi | Dua ukuran di tes: berbahaya yang lolos dan aman yang ditanya |
| Ringkasan menghilangkan detail | Agent mengulang atau salah | Tiga tingkat setelan, chat asli tetap tersimpan, diukur dengan tugas uji |
| Perkiraan biaya meleset | Kepercayaan turun | Dicocokkan dengan log router; perkiraan selalu diberi `~` |
| Model atau tarif berubah | Data usang | Selalu dari server; cadangan bawaan diberi tanggal |
| Repo ini publik | Rahasia bocor | Tidak ada kunci di repo, pemindaian rahasia di CI |

---

## Lampiran A: Tabel model

Diambil dari API pada 22 Desember 2026. Isinya berubah, jadi ghc selalu membaca data langsung dari server.

- **Tarif:** kredit per 1 juta token, masuk dan keluar sama.
- **Titik impas:** jumlah token saat tarif menyamai minimum.

| Model | Tarif | Minimum | Titik impas | Konteks / output | Masukan selain teks | Pencarian bawaan | Format berpikir | Endpoint |
|---|---|---|---|---|---|---|---|---|
| `gpt-5.6-luna` | 0.3 | 0.01 | 33k | 1.05M / 128k | gambar | ya | openai | Responses |
| `gpt-6-luna` | 0.3 | 0.01 | 33k | 1.05M / 128k | teks | - | openai | Responses |
| `deepseek-v4.1-flash` | 0.4 | 0.01 | 25k | 1M / 384k | gambar | - | deepseek | Chat |
| `hy4` | 0.5 | 0.1 | 200k | 200k / 64k | teks | - | - | Chat |
| `mimo-v2.5` | 0.5 | 0.1 | 200k | 1.05M / 131k | gambar | - | openai | Chat |
| `mimo-v2.6-flash` | 0.5 | 0.1 | 200k | 1.04858M / 131k | gambar, audio, video | - | deepseek (selalu nyala) | Chat |
| `minimax-m3` | 0.5 | 0.1 | 200k | 1.04858M / 512k | gambar, PDF, video | - | minimax | Chat |
| `qwen-3.8-flash` | 0.5 | 0.1 | 200k | 262k / 64k | teks | - | qwen | Chat |
| `glm-5.3-flash` | 0.7 | 0.07 | 100k | 1M / 131k | gambar, PDF, video | - | zai (selalu nyala) | Chat |
| `deepseek-v4.1-flash-abliterated` | 0.8 | 0.08 | 100k | 1M / 128k | gambar | - | deepseek | Chat |
| `glm-5.1` | 1 | 0.1 | 100k | 200k / 128k | teks | - | zai | Chat |
| `glm-5.3-flashx` | 1 | 0.1 | 100k | 1M / 131k | teks | - | zai | Chat |
| `grok-4.5` | 1 | 0.15 | 150k | 500k / 64k | gambar | ya | openai | Chat |
| `kimi-k2.6` | 1 | 0.1 | 100k | 262k / 32k | gambar | - | kimi | Chat |
| `kimi-k2.7` | 1 | 0.1 | 100k | 262k / 32k | gambar | - | kimi (selalu nyala) | Chat |
| `mimo-v2.5-pro` | 1 | 0.1 | 100k | 1.05M / 131k | gambar | - | openai | Chat |
| `minimax-m3.1-flash` | 1 | 0.1 | 100k | 1.04858M / 512k | gambar | - | minimax | Chat |
| `claude-haiku-4.5` | 1.5 | 0.01 | 7k | 200k / 64k | gambar, PDF | ya | claude-budget | Messages |
| `claude-haiku-5.5` | 1.5 | 0.1 | 67k | 200k / 64k | gambar, PDF | ya | claude-budget | Messages |
| `glm-5.3-flash-abliterated` | 1.5 | 0.1 | 67k | 1M / 128k | teks | - | zai (selalu nyala) | Chat |
| `gpt-6.1-terra` | 1.5 | 0.01 | 7k | 1.05M / 128k | gambar | ya | openai | Responses |
| `grok-4.6` | 1.5 | 0.1 | 67k | 500k / 128k | gambar | ya | openai | Chat |
| `grok-4.7` | 1.5 | 0.1 | 67k | 500k / 128k | gambar | ya | openai (selalu nyala) | Chat |
| `mimo-v2.6-pro` | 1.5 | 0.1 | 67k | 1.04858M / 131k | gambar, audio, video | - | deepseek (selalu nyala) | Chat |
| `minimax-m4` | 1.5 | 0.1 | 67k | 200k / 131k | teks | - | minimax (selalu nyala) | Chat |
| `deepseek-v4-pro` | 2 | 0.1 | 50k | 1.04858M / 393k | teks | - | openai | Chat |
| `gemini-4-helium` | 2 | 0.1 | 50k | 1.04858M / 66k | gambar, audio, video | ya | gemini-level (selalu nyala) | Chat |
| `gemini-4-hydrogen` | 2 | 0.1 | 50k | 1.04858M / 66k | gambar, PDF, audio, video | ya | gemini-level (selalu nyala) | Chat |
| `glm-5.2` | 2 | 0.1 | 50k | 1.04858M / 131k | teks | - | zai (selalu nyala) | Chat |
| `gpt-5.6-sol` | 2 | 0.01 | 5k | 1.05M / 128k | gambar | ya | openai | Responses |
| `gpt-5.6-terra` | 2 | 0.01 | 5k | 1.05M / 128k | gambar | ya | openai | Responses |
| `gemini-3.1-flash-image` | 2.5/gambar | - | - | 1.04858M / 64k | gambar | - | - | Images |
| `glm-5.3` | 2.5 | 0.1 | 40k | 1.04858M / 131k | teks | - | zai (selalu nyala) | Chat |
| `gpt-6.2-sol` | 2.5 | 0.01 | 4k | 1.05M / 128k | teks | - | openai | Responses |
| `kimi-k3` | 2.5 | 0.1 | 40k | 1.04858M / 262k | gambar, PDF, video | - | kimi (selalu nyala) | Chat |
| `qwen-3.8-max` | 2.5 | 0.1 | 40k | 1M / 131k | gambar, video | - | qwen | Chat |
| `qwen-4-max` | 2.5 | 0.1 | 40k | 1M / 66k | gambar | - | qwen | Chat |
| `claude-sonnet-4.6` | 3 | 0.1 | 33k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-sonnet-5` | 3 | 0.1 | 33k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-sonnet-5.5` | 3 | 0.1 | 33k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-sonnet-5.6` | 3 | 0.1 | 33k | 1M / 128k | gambar, PDF | ya | claude-adaptive (selalu nyala) | Messages |
| `gpt-6-sol` | 3.5 | 0.01 | 3k | 1.05M / 128k | teks | - | openai | Responses |
| `gpt-6.1-sol` | 3.5 | 0.01 | 3k | 1.05M / 128k | teks | - | openai | Responses |
| `gpt-6.3-astra` | 3.5 | 0.01 | 3k | 1.05M / 128k | teks | - | openai | Responses |
| `gemini-4-carbon` | 4 | 0.1 | 25k | 1.04858M / 66k | gambar, audio, video | ya | gemini-level (selalu nyala) | Chat |
| `glm-5.4` | 4 | 0.1 | 25k | 1M / 128k | gambar, PDF | - | zai (selalu nyala) | Chat |
| `kimi-k3.1-pro` | 4 | 0.1 | 25k | 1.04858M / 131k | gambar, video | - | kimi (selalu nyala) | Chat |
| `qwen-4-max-abliterated` | 4 | 0.1 | 25k | 1M / 66k | gambar | - | qwen | Chat |
| `claude-opus-4.5` | 5 | 0.1 | 20k | 200k / 64k | gambar, PDF | ya | claude-budget | Messages |
| `claude-opus-4.6` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-opus-4.7` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-opus-4.8` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-opus-5` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive | Messages |
| `claude-opus-5.5` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive (selalu nyala) | Messages |
| `claude-opus-5.6` | 5 | 0.1 | 20k | 1M / 128k | gambar, PDF | ya | claude-adaptive (selalu nyala) | Messages |
| `gemini-4-neon` | 5 | 0.1 | 20k | 1.04858M / 66k | gambar, audio, video | ya | gemini-level (selalu nyala) | Chat |
| `gpt-6.2-astra` | 5 | 0.01 | 2k | 1.05M / 128k | teks | - | openai | Responses |
| `gpt-6.1-sol-ultrafast` | 7 | 0.01 | 1k | 1.05M / 128k | gambar | ya | openai | Responses |
| `gpt-6-astra` | 8 | 0.01 | 1k | 1.05M / 128k | teks | - | openai | Responses |
| `gpt-image-2.6-flare` | 8/gambar | - | - | 200k / 64k | teks | - | - | Images |
| `gpt-image-2.6-sunburst` | 8/gambar | - | - | 200k / 64k | teks | - | - | Images |
| `kimi-k3.1-pro-abliterated` | 8 | 0.1 | 12k | 262k / 262k | gambar, PDF, video | - | kimi (selalu nyala) | Chat |
| `claude-fable-5` | 10 | 0.1 | 10k | 1M / 128k | gambar | ya | claude-budget (selalu nyala) | Messages |
| `claude-fable-5.1` | 10 | 0.1 | 10k | 1M / 128k | gambar | ya | claude-adaptive (selalu nyala) | Messages |
| `claude-fable-5.2` | 10 | 0.1 | 10k | 1M / 128k | gambar | ya | claude-adaptive (selalu nyala) | Messages |
| `gpt-6-astra-ultrafast` | 16 | 0.01 | 1k | 1.05M / 128k | gambar | ya | openai | Responses |

## Lampiran B: Sumber

- [`riset/opencode.md`](riset/opencode.md): bedah OpenCode V2.
- [`riset/codex-gemini.md`](riset/codex-gemini.md): Codex dan Gemini CLI, termasuk usulan kontrak mode skrip.
- [`riset/cli-lain-dan-tui.md`](riset/cli-lain-dan-tui.md): pi secara rinci, 11 produk lain, praktik desain TUI, dan matriks fitur.

Laporan riset dibuat dari kode sumber dan dokumen publik; produknya sendiri tidak dijalankan. Bila isi laporan berbeda dari dokumen ini, dokumen ini yang berlaku.
