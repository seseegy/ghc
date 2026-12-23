# Rencana kerja Tahap 2: Pembeda

Dibuat 23 Desember 2026. Sumber: [projectghc.md](../projectghc.md) (rancangan), [rencana Tahap 1](rencana-tahap-1.md), dan [temuan](temuan.md). Diperbarui setiap kali satu bagian selesai.

## Ringkasan satu layar

**Tujuan:** `griphub` memeriksa hasil kerjanya sendiri, membagi tugas, dan menjangkau web, dengan biaya yang tetap terlihat.

| Bagian | Yang bisa kamu lakukan setelahnya | Keadaan |
|---|---|---|
| **M1** Perubahan | Meninjau per berkas, commit dari chat, membatalkan undo | selesai |
| **M2** Verifikasi | Hasil kerja dites dulu, kesalahan diperbaiki sendiri | selesai |
| **M3** Subagent | Tugas dibagi ke agent kecil yang punya batas kredit | selesai |
| **M4** Akses luar | Cari di web, baca halaman, MCP, gambar, pasang skill | selesai |
| **M5** Kerja panjang | Ingatan, pekerjaan latar, `/context`, template, ekspor | selesai |
| **M6** Akun dan bantuan | Perkiraan biaya per model, urutan tercepat, ganti kunci | selesai |
| **M7** Sandbox | Perintah agent dikurung di Linux dan macOS | selesai |
| **M8** Uji dan pasang | Versi sendiri untuk VPS, dan pembanding Router Pintar | selesai, satu kali uji |

- **Cakupan:** 37 fitur P2 dari rancangan bagian 4, masing-masing tepat sekali di [daftar periksa](#daftar-periksa-p2), ditambah 6 hal P2 di bagian lain.
- **Tidak masuk:** pasang dari portal (butuh perubahan portal) dan mode pembaca layar (rancangan menaruhnya di Tahap 4).
- **Risiko terbesar:** model asli baru diuji dengan enam tugas kecil. Pencarian web di router asli dan pekerjaan panjang belum pernah dicoba.
- **Yang butuh kamu:** merge ke `main` dan npm tetap menunggu persetujuanmu.

---

## Dasar teknis

| Hal | Pilihan | Alasan |
|---|---|---|
| Cabang | `tahap-2-pembeda`, dari `tahap-1-inti` | Versi Tahap 1 di VPS tidak ikut berubah |
| Permintaan sampingan (pesan commit, cari web, baca gambar, subagent) | Lewat gerbang yang sama dengan chat | Batas kredit, coba ulang, dan catatan biaya berlaku untuk semuanya |
| Permintaan bersamaan | Yang sedang berjalan ikut dihitung sebelum yang baru dikirim | Tiga subagent tidak boleh melewati batas bersama-sama |
| Catatan biaya tanpa pesan | Perkiraannya ditulis segera, lalu diganti angka log | Terminal yang tertutup tidak menghilangkan biaya subagent dari `/cost` |
| Izin | Satu penjaga untuk chat, subagent, pekerjaan latar, dan MCP | Tidak ada jalan yang lebih longgar daripada chat |
| MCP | Klien `pi-mcp` 1.11.0, yang sudah ikut terpasang bersama pi | Tidak menambah paket baru |
| Layar | Komponen kartu dan blok dari Tahap 1 | Tombol dan perilakunya sama di mana-mana |

---

## M1. Perubahan: `/diff`, `/commit`, `/redo`

**Fitur:** `/redo`, `/diff`, `/commit`, petunjuk ubah gagal.

| | Isi |
|---|---|
| **Layar** | Daftar berkas dengan `+14 −2` dan tanda sudah ditinjau. Diff per berkas yang bisa digulir. Pilih berkas untuk commit, lalu kartu pesan: Commit / Ubah / Buat ulang / Batal |
| **Lebar sempit** | Diff satu kolom. Nama berkas dipotong di tengah, angkanya tetap tampil |
| **Mesin** | `core/checkpoints.ts` (tinjau dan kembali), `core/commit.ts`, `core/secrets.ts`, `core/nearest.ts`; `cli/agent/side.ts` untuk pesan commit |
| **Keadaan gagal** | Bukan repo git, tidak ada perubahan, sedang merge, hook menolak, nama git belum diatur, pembuat pesan gagal, berkas berubah saat kartu terbuka |
| **Diuji dengan** | Commit hanya memuat berkas yang dipilih, dan yang sudah di-stage pengguna tidak ikut berubah. Redo mengembalikan byte demi byte, juga setelah beberapa undo |
| **Selesai bila** | Perubahan agent bisa ditinjau, di-commit, diurungkan, dan dikembalikan tanpa keluar dari chat |

## M2. Verifikasi mandiri

**Fitur:** deteksi perintah tes, izin pertama, putaran perbaikan, deteksi tes yang dilemahkan, laporan jujur.

| | Isi |
|---|---|
| **Layar** | Baris `✓ Tes lulus · npm test · 12,3 dtk` sebelum baris akhir giliran. Kartu izin pertama. `/test` untuk menjalankan kapan saja |
| **Alur** | Berkas berubah, lalu tes jalan. Gagal: bukti dikirim ke agent, paling banyak 3 putaran. Lulus: selesai |
| **Mesin** | `core/verify.ts` (deteksi, sidik jari, nilai), `cli/agent/verify.ts` (putaran) |
| **Keadaan gagal** | Tidak ada tes, ditolak, waktu habis, perintah tidak ditemukan, batas kredit tercapai di tengah putaran |
| **Kejujuran** | Yang tidak dijalankan ditulis "tidak dijalankan", tidak pernah "lulus". Tes yang diubah agent diberi keterangan. Pemeriksaan yang hilang atau dilewati tidak dihitung lulus |
| **Diuji dengan** | Proyek contoh untuk tiap bahasa di urutan deteksi. Agent tiruan yang memperbaiki, yang gagal terus, dan yang mengosongkan tes |
| **Selesai bila** | Agent tidak bisa menyatakan selesai di atas tes yang gagal atau dilemahkan tanpa itu terlihat |

## M3. Subagent

**Fitur:** profil baca saja, profil akses penuh, batas, pantau, hentikan, biaya subagent, rem per giliran.

| | Isi |
|---|---|
| **Layar** | Satu baris per subagent: tugas, durasi, kredit, kegiatan sekarang. `/agents` untuk melihat dan menghentikan. Biaya giliran ditulis `~0,42 kredit (+0,3 subagent)` |
| **Mesin** | `cli/agent/subagents.ts`: sesi di memori, tool menurut profil, penjaga yang sama dengan chat |
| **Batas** | 3 bersamaan, 30 menit, 10 kredit per subagent, dan semuanya ikut batas chat. Mendekati batas, subagent diminta menulis laporan sebagian dulu |
| **Keadaan gagal** | Batas tercapai, dihentikan, model gagal, izin ditolak, chat induk dihentikan |
| **Diuji dengan** | Subagent tidak bisa menulis di profil baca, tidak bisa membuat subagent, dan tidak lebih longgar daripada mode chat. Batas chat bertahan dengan tiga subagent bersamaan |
| **Selesai bila** | Pencarian luas masuk ke chat utama sebagai ringkasan, dan biayanya terlihat |

## M4. Akses luar

**Fitur:** cari di web, baca halaman, penerjemah gambar, MCP, pasang skill. Dari bagian lain: URL berisi rahasia ditolak, alamat jaringan internal ditolak, peringatan rahasia ke model, `griphub mcp` dan `griphub skill`.

| | Isi |
|---|---|
| **Layar** | Baris kegiatan dengan sumbernya. Kartu izin per situs, per tool MCP, dan sekali per chat untuk gambar beserta perkiraan biayanya. `/mcp` menampilkan keadaan server |
| **Mesin** | `core/web.ts`, `core/secrets.ts`, `cli/agent/{search,vision,mcp}.ts`, `cli/skills.ts` |
| **Izin web** | Alamat yang kamu tulis atau muncul di hasil pencarian langsung dibaca. Situs lain ditanyakan sekali. Hanya https |
| **Batas** | 20 pencarian per permintaan, 5 MB dan 20 ribu huruf per halaman, 5 pengalihan |
| **MCP** | Server proyek baru jalan setelah folder dipercaya. Environment yang diteruskan memakai daftar izin, dan kunci GripHub tidak pernah ikut |
| **Skill** | Dari GitHub, dikunci ke satu commit, isinya ditampilkan sebelum dipasang |
| **Diuji dengan** | Alamat privat dalam semua ejaan, pengalihan ke jaringan internal, halaman yang menyuruh agent, server MCP yang mati, macet, atau berganti isi |
| **Selesai bila** | Tidak ada isi dari luar yang masuk tanpa bingkai, dan tidak ada rahasia yang keluar lewat alamat |

## M5. Kerja panjang

**Fitur:** ingatan, pekerjaan latar, `/context`, template prompt, sematkan dan ganti nama, kelola antrean, ekspor.

| | Isi |
|---|---|
| **Layar** | Kartu usul ingatan: Simpan / Ubah / Jangan. `/memory`, `/context` dengan biaya diam, `/queue`, `/rename`, `/pin`, `/export`. Baris pekerjaan latar di atas kolom tulis |
| **Mesin** | `core/memory.ts`, `cli/agent/{jobs,context}.ts`, `cli/{templates,export}.ts` |
| **Batas** | Ingatan 400 huruf per fakta dan 600 token per chat. Pekerjaan latar 3 per chat, 60 menit, 5 giliran otomatis beruntun |
| **Keadaan gagal** | Rahasia ditolak masuk ingatan dan disamarkan di ekspor. Keluar saat pekerjaan masih jalan ditanyakan dulu |
| **Diuji dengan** | Pekerjaan yang selesai saat agent diam dan saat sibuk, rantai giliran otomatis, ingatan yang diubah tangan |
| **Selesai bila** | Tes panjang bisa ditinggal, dan chat berlanjut sendiri saat selesai |

## M6. Akun, model, dan bantuan

**Fitur:** ganti kunci, kunci terbatas, tier loyalitas, rupiah, perkiraan biaya per giliran, urutkan, apa yang baru, bantuan.

| | Isi |
|---|---|
| **Layar** | Pemilih model dengan `≈ 0,4 kredit/giliran` dan empat urutan. `griphub key rotate` dengan konfirmasi yang diketik. Catatan versi sekali setelah pembaruan |
| **Mesin** | `core/{ledger,models}.ts`, `cli/terminal.ts`, `docs/panduan.md` yang dibaca agent |
| **Hati-hati** | Bentuk jawaban `/api/user-usage/rotate` belum pernah dilihat. Kunci baru yang tidak dikenali disimpan ke berkas pribadi, bukan hilang |
| **Selesai bila** | Semua angka biaya di pemilih model berasal dari pemakaian sendiri atau diberi tanda perkiraan |

## M7. Sandbox

**Fitur:** sandbox sistem (rancangan 8.5).

| | Isi |
|---|---|
| **Cara** | bubblewrap di Linux, Seatbelt di macOS. Proyek dan folder sementara bisa ditulis, sisanya hanya dibaca, folder rahasia tidak terlihat |
| **Jaringan** | Mati untuk perintah yang jalan tanpa ditanya. Menyala bila perintahnya kamu izinkan |
| **Layar** | `/doctor` dan `/settings` menyebut nyala, mati, atau tidak tersedia beserta sebabnya |
| **Yang tidak dikurung** | Perintah `!` milikmu sendiri |
| **Diuji dengan** | Menulis di luar proyek, membaca `~/.ssh`, membuka jaringan, membaca kunci lewat `/proc`. Di macOS lewat GitHub Actions |
| **Selesai bila** | Percobaan di atas gagal di dalam sandbox, dan tes proyek contoh tetap jalan |

## M8. Uji dan pasang

Pasang: `curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/tahap-2-pembeda/pasang.sh | sh`. Pembanding: `banding.mjs`, dijelaskan di [README](../README.md).

1. Semua tes Tahap 1 dan 2 lulus. Tampilan baru direkam di 40, 60, 80, dan 120 kolom, lalu dilihat satu per satu.
2. Versi `0.2.0-uji.2` dengan perintah pasang sendiri dari cabang ini. Data Tahap 1 tetap terbaca.
3. Skrip pembanding: tugas kecil yang sama dengan Router Pintar dan dengan satu model tetap. Kunci memakai login yang tersimpan atau kolom tersembunyi. Perkiraan biaya tampil dulu, dan skrip berhenti menurut pemakaian nyata.

**Selesai bila** Router Pintar lebih murah dengan tingkat berhasil setara. **Terpenuhi dalam satu kali uji** di VPS pada 23 Desember 2026: 24% lebih murah, keduanya 6 dari 6 lulus. Setiap tugas baru sekali per pihak dan sebagian besar hematnya dari satu tugas; rinciannya di [temuan](temuan.md#uji-pembanding-nyata).

| Yang diperiksa | Hasil |
|---|---|
| Pasang di akun kosong yang sudah berisi Tahap 1 | Berhasil, versi lama disisakan satu |
| Chat, setelan, dan catatan biaya dari Tahap 1 | Terbaca di versi ini, dan chat yang dilanjutkan di sini masih terbuka di Tahap 1 |
| `banding.mjs` dengan router tiruan | `banding.test.ts`: keenam tugas bisa diselesaikan, yang tidak dikerjakan dinilai gagal, berhenti di batas |
| Tampilan 40, 60, 80, dan 120 kolom | Dilihat satu per satu. Kartu setelan melebihi layar ponsel, dan sudah diperbaiki |
| Router dan model asli | Mengerjakan enam tugas kecil sudah terbukti. Pencarian web, ganti kunci, dan pekerjaan panjang belum |

---

## Daftar periksa P2

Keadaan: `[ ]` belum, `[x]` selesai dan terbukti di tes, `[~]` ada tetapi belum lengkap. Kolom bukti menunjuk tes atau alasannya.

| | Rancangan | Fitur | Bagian | Bukti |
|---|---|---|---|---|
| [x] | 4.1 | Ganti kunci | M6 | `akun.test.ts` ganti kunci; bentuk jawaban router belum pernah dilihat, jadi yang tidak dikenali disimpan ke berkas pribadi |
| [x] | 4.1 | Kunci terbatas | M6 | `akun.test.ts` griphub key menjelaskan kunci terbatas |
| [ ] | 4.1 | Pasang dari portal | - | Butuh perubahan portal, jadi tidak dikerjakan di repo ini |
| [x] | 4.2 | Biaya subagent | M3 | `test/subagent`: dua pencarian bersamaan |
| [x] | 4.2 | Rem per giliran | M3 | `test/subagent`: giliran yang jauh lebih mahal |
| [~] | 4.2 | Tier loyalitas | M6 | Tier dan diskon tampil. Jarak ke tier berikutnya belum, karena router belum diketahui mengirimnya |
| [x] | 4.2 | Rupiah | M6 | `tui.test.ts` saldo dan biaya |
| [x] | 4.3 | Perkiraan biaya per giliran | M6 | `akun.test.ts` urutan model |
| [x] | 4.3 | Urutkan | M6 | `akun.test.ts` urutan model, `tui-lain.test.ts` pemilih model |
| [x] | 4.4 | Kelola antrean | M5 | `panjang.test.ts` antrean |
| [x] | 4.5 | Petunjuk ubah gagal | M1 | `test/perubahan`: edit yang meleset; `core/test/perubahan`: potongan terdekat |
| [x] | 4.5 | Pekerjaan latar | M5 | `panjang.test.ts` pekerjaan latar, kabar, dihentikan, lima giliran |
| [x] | 4.6 | `/redo` | M1 | `test/perubahan`: undo lalu redo; `core/test/perubahan`: byte demi byte |
| [x] | 4.6 | `/diff` | M1 | `test/perubahan`: tinjau per berkas; `core/test/perubahan`: tinjauan |
| [x] | 4.6 | `/commit` | M1 | `test/perubahan`: tiga tes commit; `core/test/perubahan`: commit |
| [x] | 4.7 | Deteksi perintah tes | M2 | `core/test/verify`: urutan rancangan, alat sungguhan |
| [x] | 4.7 | Izin pertama | M2 | `core/test/verify`: persetujuan gugur; `test/verifikasi`: sekali per folder |
| [x] | 4.7 | Putaran perbaikan | M2 | `test/verifikasi`: gagal lalu diperbaiki, tidak ada kemajuan |
| [x] | 4.7 | Deteksi tes yang dilemahkan | M2 | `core/test/verify`, `test/verifikasi`: tes yang dikosongkan, perintah diganti |
| [x] | 4.7 | Laporan jujur | M2 | `test/verifikasi`: ditolak, dokumen saja, tanpa tes, mode skrip |
| [x] | 4.8 | Profil **Baca saja** | M3 | `test/subagent`: profil baca |
| [x] | 4.8 | Profil **Akses penuh** | M3 | `test/subagent`: akses penuh, tidak lebih longgar |
| [x] | 4.8 | Batas | M3 | `test/subagent`: tiga bersamaan, batas kredit, batas chat. Batas waktu: `cli/test/subagents` |
| [x] | 4.8 | Pantau | M3 | `test/subagent`: dua pencarian bersamaan |
| [x] | 4.8 | Hentikan | M3 | `test/subagent`: `/agents`, Esc |
| [x] | 4.9 | `/context` | M5 | `panjang.test.ts` isi konteks |
| [x] | 4.9 | Sematkan dan ganti nama | M5 | `panjang.test.ts` isi konteks, nama, sematan |
| [x] | 4.9 | Ingatan | M5 | `panjang.test.ts` ingatan, `memory.test.ts` |
| [x] | 4.9 | Ekspor | M5 | `panjang.test.ts` ekspor yang disaring |
| [x] | 4.10 | Penerjemah gambar | M4 | `luar.test.ts` gambar untuk model yang tidak bisa melihat |
| [x] | 4.10 | Cari di web | M4 | `luar.test.ts` mencari, lalu membaca hasilnya |
| [x] | 4.10 | Baca halaman | M4 | `luar.test.ts` situs yang belum disebut, `web.test.ts` |
| [x] | 4.11 | Pasang skill | M4 | `mcp.test.ts` pasang di satu commit |
| [x] | 4.11 | Template prompt | M5 | `panjang.test.ts` perintah siap pakai; `/test` di M2 |
| [x] | 4.11 | MCP | M4 | `test/mcp.test.ts`, `core/test/mcp.test.ts` |
| [x] | 4.12 | Apa yang baru | M6 | `akun.test.ts` yang baru tampil sekali |
| [x] | 4.12 | Bantuan | M6 | `akun.test.ts` agent menjawab dari panduan |

### P2 di luar bagian 4

| | Rancangan | Hal | Bagian | Bukti |
|---|---|---|---|---|
| [ ] | 5.13 | Mode pembaca layar | - | Rancangan bagian 13 menaruhnya di Tahap 4 |
| [x] | 6.1 | `griphub mcp` dan `griphub skill` | M4 | `mcp.test.ts` mode skrip, pasang di satu commit |
| [x] | 8.5 | Data keluar lewat URL | M4 | `luar.test.ts` situs yang belum disebut |
| [x] | 8.5 | Jaringan internal | M4 | `luar.test.ts` jaringan internal, `web.test.ts` |
| [x] | 8.5 | Rahasia terkirim ke model | M4 | `luar.test.ts` kunci di isi berkas |
| [x] | 8.5 | Sandbox sistem | M7 | `core/test/sandbox.test.ts`, `test/sandbox.test.ts`; macOS lewat CI |

---

## Tambahan setelah dicoba di VPS

Permintaan pengguna setelah memakai `0.2.0-uji.1`, semuanya ada mulai `0.2.0-uji.3`:

- [x] Langkah agent dilipat menjadi satu ringkasan setelah gilirannya selesai. Perubahan berkas, kegagalan, dan penolakan tetap terlihat.
- [x] Setiap perintah yang memakai jaringan menyebut yang sedang diambil, dan bisa dibatalkan dengan `Esc`.
- [x] Subagent yang bekerja tampil di atas kolom tulis. `Ctrl+T` atau `/agents` membuka langkah dan laporannya.
- [x] Lama berpikir dihitung sejak jawabannya dimulai. Bila semuanya tiba sekaligus setelah 5 detik atau lebih, ditulis sebagai perkiraan (`~23 dtk`).
- [x] Blok kode tanpa pagar dan berwarna, daftar tugas dengan kotak, dan tabel lebar menjadi catatan per baris.
- [x] Kemampuan, konteks, tarif, dan keadaan model di `/model` dan `griphub models`.

## Tinjauan dan penyempurnaan (0.2.0-uji.4)

Seluruh mesin, inti, dan layar ditinjau lagi, lalu dicoba di 36, 46, 80, dan 100 kolom dengan router tiruan. Semuanya punya tes di `core/test/penyempurnaan`, `test/penyempurnaan`, atau `test/policy/cases.ts`.

**Yang salah dan sudah dibetulkan**

| Masalah | Akibatnya dulu |
|---|---|
| Titik simpan gagal bila di proyek ada repo git tanpa commit | Perubahan di giliran itu tidak bisa diurungkan sama sekali |
| Router Pintar menilai pesan dari kata pertamanya | "oke, refactor auth supaya aman dari race condition" dikerjakan model kelas ringan |
| "lanjut" dinilai sebagai pesan baru, dan dua kali "lanjut" dianggap gagal | Kelasnya turun di tengah pekerjaan, atau naik tanpa sebab |
| Rem berputar-putar tertipu lama dan jam di keluaran | Tes yang gagal dengan sebab sama tidak pernah dihitung berulang |
| Jawaban yang putus lalu diulang tidak dicatat | Biaya yang sempat ditagih hilang dari total chat |
| Titik simpan dipadatkan di setiap pembukaan, memakai semua inti CPU | Berat tepat saat mulai mengetik, dan masih berjalan setelah griphub ditutup |
| Pesan yang diketik tepat setelah `/new` terkirim ke chat lama, atau hilang (uji.5) | Layar menunggu jawaban yang tidak pernah datang |
| Enter memakai menu `/` yang belum menyusul ketikan (uji.6) | `/agents` yang diketik cepat membuka `/help` |
| Lama berpikir diukur dari jarak antar-potongan, dengan batas tetap (uji.7) | "Berpikir 0,1 dtk" setelah menunggu 10 detik |
| Cari web tidak pindah model | Satu model yang penuh menggagalkan semua pencarian |
| Galat 403 selalu "Kunci ditolak" | Kunci terbatas dari portal disangka rusak |
| Kegagalan web menampilkan kalimat untuk model | Pengguna membaca bahasa Inggris yang bukan untuknya |

**Yang belum ada dan sudah ditambahkan**

- Alasan Router Pintar di detail giliran (rancangan 7.4).
- `/copy`, `/init`, `/skills`, dan `@folder/`.
- Perintah dan jumlah tes untuk Maven, .NET, PHP, Ruby, Elixir, Deno, Swift, dan `test:unit`; jumlah tes dari bun, unittest, Gradle, dan Playwright.
- Persen konteks ke titik ringkas. Sebelumnya dari jendela model, yang di model 1 juta token hampir selalu 0%.
- Melihat status dan log (`systemctl status`, `docker compose logs`, `kubectl logs`, `journalctl`) tidak lagi ditanyakan.

**Yang masih terbuka**

- Bentuk asli galat 403 dan batas kunci dari router belum pernah dilihat; dikenali dari kata-katanya.
- macOS: `0.2.0-uji.5` lulus semua tes di mesin macOS GitHub dengan Node 22.19. Mesinnya jarang didapat, jadi versi lain sering belum terbukti di sana.
- Jarak ke tier berikutnya dan pemasangan dari portal tetap butuh perubahan di router atau portal.

## Yang bertentangan, dan pilihannya

| # | Pertentangan | Yang dipakai |
|---|---|---|
| 1 | `/test` adalah "jalankan verifikasi" di 6.2, tetapi template prompt di 4.11 | `/test` menjalankan tes. `/test <berkas>` meminta agent menulis tes untuk berkas itu |
| 2 | "Izin pertama" untuk tes, sedangkan aturan "Selalu" sudah ada | Izin tes disimpan sendiri per folder dan gugur bila isi skripnya berubah. Aturan "Selalu" yang cocok juga berlaku |
| 3 | Mode skrip tidak boleh bertanya, tetapi tes butuh izin | Tes hanya jalan bila sudah diizinkan lewat `--allow` atau di chat. Selain itu dilaporkan "tidak dijalankan" |
| 4 | Kode keluar 0 berarti "selesai", walaupun tesnya gagal | Tes yang dijalankan dan tetap gagal menutup dengan kode 1. CI tidak boleh hijau di atas tes merah |
| 5 | Setelan perintah tes milik proyek datang dari repo | Hanya dibaca setelah folder dipercaya, dan tetap ditanya sekali |
| 6 | Model Claude tidak dipilih otomatis (temuan Tahap 0), sedangkan sebagian punya pencarian web | Pencarian memakai model GPT yang mendukungnya. Bila tidak ada yang sehat, agent diberi tahu dan tidak mengulang |
| 7 | Sandbox bisa merusak perintah yang wajar, misalnya simpanan npm | Folder simpanan paket yang lazim bisa ditulis. Perintah yang kamu izinkan mendapat jaringan |
| 8 | Skill dari skills.md | Alamat GitHub-nya yang dipakai. Situsnya sendiri tidak dihubungi |
| 9 | Peringatan rahasia ke model datang terlambat bila isinya sudah terkirim | Ditanyakan sebelum dikirim, dengan pilihan menyamarkan. Mode skrip selalu menyamarkan |

## Risiko

| Risiko | Penanganan |
|---|---|
| Putaran perbaikan menghabiskan kredit | Paling banyak 3, ikut batas chat, dan berhenti bila hasil tesnya sama persis dua kali |
| Subagent lebih mahal daripada dikerjakan langsung | Prompt menyuruh memakainya hanya untuk pencarian luas, dan biayanya selalu ditulis terpisah |
| Tes proyek merusak data | Izin sekali per folder, environment tanpa rahasia, dan sandbox bila tersedia |
| Bentuk pencarian web router berubah | Jawaban tanpa bukti pencarian dianggap gagal, bukan dikarang |
| Server MCP jahat atau diretas | Setiap tool ditanya, hasilnya dibingkai sebagai data, environment-nya daftar izin |
| bubblewrap dilarang di sebagian VPS | Diperiksa saat mulai, dan sebabnya disebut di `/doctor` |
| Berkas mesin utama makin besar | Fitur baru di modul sendiri, mesin hanya menyambungkan |
