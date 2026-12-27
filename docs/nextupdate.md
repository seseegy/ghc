# Rencana pembaruan berikutnya

Dibuat 27 Desember 2026. Isinya rencana yang belum dikerjakan, ditulis sebagai draf: belum tentu jadi, dan urutannya bisa berubah. Setiap butir berdiri sendiri, jadi satu butir bisa dikerjakan tanpa menunggu yang lain.

Keadaan terakhir sebelum draf ini ditulis: `griphub` 0.5.1 dan app Android 0.3.0.

## Draf 1 — Kecepatan jawaban (tok/s) di CLI dan APK

### Keadaan sekarang

| Tempat | Yang tampil di bawah jawaban |
|---|---|
| CLI | `✓ selesai · 12s · deepseek-v4.1-flash-abliterated · 1,2 rb token · 0,72 kredit` |
| APK | `0,72 kredit · deepseek-v4.1-flash-abliterated` |

Durasi dan jumlah token sudah ada, tetapi rasionya tidak pernah dihitung. `tok/s` hanya muncul di info model pada CLI (`packages/cli/src/info.ts:162`), dan itu pun angka rata-rata dari router (`health.tokensPerSecond` di `/api/portal/model-status`), bukan kecepatan jawaban yang baru saja jalan.

### Yang mau ditambahkan

Satu angka `tok/s` di baris yang sama, sesudah durasi.

CLI (`packages/cli/src/ui/blocks.ts:700`):

```text
✓ selesai · 12s · 1.580 tok/s · deepseek-v4.1-flash-abliterated · 1,2 rb token · 0,72 kredit
```

APK (`app/lib/bagian/barang.dart:456`):

```text
12 dtk · 1.580 tok/s · 0,72 kredit · deepseek-v4.1-flash-abliterated
```

Bila layarnya sempit, baris APK melipat jadi dua: `12 dtk · 1.580 tok/s` di atas, `0,72 kredit · model` di bawah. Versi Inggris: `12 s · 1,580 tok/s · 0,72 credits · …`.

### Aturan yang dipakai

- Angka dihitung dari **fase model menulis** saja: token keluaran dibagi waktu dari potongan pertama sampai terakhir. Kalau memakai durasi giliran penuh (yang ikut menghitung panggilan tool, izin, dan menunggu jawaban), angkanya jauh lebih kecil dari yang dirasakan pengguna.
- Hanya **token keluaran** yang dihitung, bukan masukan.
- Ditampilkan hanya bila giliran itu memang menghasilkan teks (ada token keluaran); giliran yang isinya cuma panggilan tool tidak diberi `tok/s`.
- Pembulatan: bilangan bulat di atas 100 (`1.580 tok/s`), satu desimal di bawah 100 (`4,2 tok/s`).
- Kredit tetap disembunyikan di endpoint khusus seperti sekarang; `tok/s` tetap tampil karena tidak bergantung pada tarif GripHub.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/cli/src/ui/blocks.ts:700` | Menyusun baris footer giliran; `u.ms` dan `u.tokens` sudah ada di sana |
| `packages/cli/src/text.ts` | Kalimat Indonesia dan Inggris untuk `tok/s` |
| `app/lib/bagian/barang.dart:456` | Baris meta hasil di APK |
| `app/lib/protokol/pesan.dart:378` | `Ringkasan` sudah membaca `ms` dan `kredit`; `tokens` sudah dikirim server (`packages/server/src/tampil.ts:215`) tetapi belum dibaca app |
| `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris untuk `tok/s` |

### Yang belum diputuskan

- Apakah perlu field baru di ringkasan giliran (`packages/server/src/tampil.ts:213`) untuk waktu menulis dan token keluaran saja. Tanpa itu, `tok/s` di APK hanya bisa memakai `ms` dan `tokens` seluruh giliran — angkanya bisa menyesatkan saat agent banyak memakai tool.
- Apakah `tok/s` ikut disimpan di riwayat chat, atau dihitung ulang saat chat dibuka.
- Apakah angka rata-rata per model ikut dicatat di ledger, supaya bisa dibandingkan dengan `health.tokensPerSecond` router.

### Uji yang perlu ada

- Giliran yang hanya memanggil tool tidak menampilkan `tok/s`.
- Giliran yang dihentikan di tengah jalan tidak menampilkan angka yang lebih tinggi dari kenyataan.
- Endpoint khusus: `tok/s` tampil, kredit tidak.
- Lebar sempit: baris APK melipat dua tanpa memotong nama model.

## Draf 2 — Tempel gambar dari keyboard di APK

### Keadaan sekarang

Gambar dari clipboard hanya bisa masuk lewat 📎 → **Tempel gambar** (`app/lib/bagian/kolom.dart:137`). Pilihan itu muncul hanya kalau isi clipboard terakhir berupa gambar (`Gambar.adaTempelan`, `app/android/app/src/main/kotlin/id/griphub/code/Gambar.kt:77`).

Menempel dari panel **Papan klip** keyboard (Gboard dan sejenisnya), atau dari stiker/GIF keyboard, ditolak keyboard sendiri dengan pesan "GripHub Code tidak mendukung penempelan gambar di sini". Sebabnya: `TextField` kolom tulis (`app/lib/bagian/kolom.dart:279`) tidak memasang `contentInsertionConfiguration`, jadi keyboard menganggap kolom itu hanya menerima teks.

### Yang mau ditambahkan

- `TextField` kolom tulis menerima `image/png`, `image/jpeg`, `image/webp`, dan `image/gif` lewat `contentInsertionConfiguration`.
- Di `onContentInserted`, uri `content://` dari keyboard diteruskan ke native lewat method baru, misalnya `"gambarUri"` di `Jembatan.kt` (di sebelah `"tempelan"`, baris 115), yang memanggil `Gambar.simpan(ctx, uri)`. Gambarnya jadi diperlakukan sama seperti dari 📎: diperkecil ke sisi 2048, dibuat ulang sebagai JPEG, dan EXIF/lokasinya dibuang.
- Bila keyboard hanya mengirim bytes tanpa uri, bytes itu disimpan dulu ke berkas sementara lalu melewati jalur yang sama.
- Hasilnya masuk ke daftar lampiran lewat `_ambil` yang sudah ada, jadi batas `Batas.gambarSekali` tetap berlaku.
- GIF dikirim sebagai gambar diam (frame pertama), karena `Gambar.simpan` selalu menghasilkan JPEG.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/lib/bagian/kolom.dart:279` | `contentInsertionConfiguration` dan penerusan ke `_ambil` |
| `app/lib/hp.dart` | Method `gambarDariUri(String uri)` di antarmuka `Hp` dan implementasinya |
| `app/android/app/src/main/kotlin/id/griphub/code/Jembatan.kt:115` | Method channel `"gambarUri"` → `Gambar.simpan` |
| `app/test/alat/panggung_layar.dart` | Tiruan `gambarDariUri` untuk tes layar |
| `app/lib/bahasa/teks.dart` | Pesan bila gambar dari keyboard tidak bisa dibaca |

### Yang belum diputuskan

- Apakah tekan lama → **Tempel** di kolom tulis juga ikut menempel gambar (perlu menu konteks sendiri), atau cukup lewat keyboard dan 📎.
- Apakah GIF ditolak saja daripada dikirim sebagai gambar diam.

### Uji yang perlu ada

- Gambar dari Papan klip keyboard masuk sebagai lampiran, bukan ditolak.
- Gambar yang ditempel lewat keyboard tidak membawa EXIF/lokasi.
- Melebihi `Batas.gambarSekali` memberi pesan yang sama seperti lewat 📎.
- Uri yang tidak bisa dibaca memberi pesan, bukan galat diam.
- Build APK tetap di bawah 20 MB (tidak ada plugin baru).

## Draf 3 — Backup dan pulihkan

### Keadaan sekarang

Belum ada backup. Yang ada hanya `/export` (satu chat ke Markdown atau HTML) dan pindah chat lewat server atau GitHub (`griphub send`, `griphub pull`). Data tersebar di:

| Data | Tempat | Catatan |
|---|---|---|
| Riwayat chat | `~/.griphub-code/agent/sessions`, `~/.griphub-code/server/chat` | Paling berharga |
| Ingatan dan setelan | `memory/`, `settings.json`, `permissions.json`, `trust.json`, `mcp.json`, `mcp-allowed.json` | Kecil, lama dibangun ulang |
| Checkpoint undo | `checkpoints/` | Besar (19 MB di mesin uji) dan terikat folder proyek |
| Kunci | `credentials*.json`, `agent/auth.json` | Paling berisiko |
| Cache dan log | `cache/`, `logs/` | Bisa diambil ulang; tidak ikut |
| Data app HP | `griphub.db`, `griphub-<id>.db` (`app/lib/main.dart:29`) | sqflite |

### Ide 1 — `griphub backup` dan `griphub restore`

- Satu berkas, misalnya `griphub-backup-2026-12-27.tgz`, berisi riwayat chat, ingatan, dan setelan. Ada berkas manifest dengan versi format, versi `griphub`, tanggal, dan daftar isi beserta sha256.
- Kunci tidak ikut secara bawaan. `--with-keys` memasukkannya, dan berkasnya wajib dienkripsi dengan passphrase (scrypt + AES-256-GCM dari `node:crypto`, tanpa dependency baru).
- `--with-checkpoints` memasukkan checkpoint undo; bawaannya tidak.
- Isinya dipindai `findSecrets` sebelum ditulis, seperti `/export`. Rahasia di riwayat chat ditanyakan: samarkan, atau ikut dengan enkripsi.
- Restore menggabungkan, tidak menimpa: chat yang sudah ada dilewati, setelan yang bentrok ditanyakan. `--dry-run` menampilkan yang akan berubah tanpa menulis apa pun.
- Berkas dari versi format yang lebih baru ditolak dengan pesan yang jelas, tidak dibaca setengah.

### Ide 2 — Backup otomatis sebelum `griphub update`

- Sebelum memasang versi baru, snapshot kecil (tanpa checkpoint dan tanpa kunci) disimpan di `~/.griphub-code/backup/`. Hanya tiga terakhir yang disimpan.
- `griphub restore --last` mengembalikan snapshot terakhir bila versi baru merusak simpanan.
- Paling murah dibuat dan paling sering berguna, jadi dikerjakan pertama.

### Ide 3 — Backup ke GitHub

- Memakai ulang jalur GitHub dari `griphub send hp` (Tahap 3, S6), ke repo privat milik pengguna.
- Isinya selalu dienkripsi sebelum di-push, karena riwayat chat bisa berisi kode dan rahasia proyek.
- Bisa dijadwalkan (misalnya harian) lewat layanan server yang sudah berjalan.

### Ide 4 — Backup dari APK

- "Simpan cadangan" di app memakai pemilih berkas Android (`Berkas.simpan` sudah ada), jadi tidak perlu izin penyimpanan.
- Atau HP menitipkan cadangannya ke server lewat sambungan yang sudah ada; setelah HP direset, pair ulang lalu pulihkan dari server.
- Android Auto Backup tetap mati, supaya kunci SSH dan data pairing tidak ikut ke Google Drive.

### Ide 5 — Pindah mesin dalam satu langkah

- `griphub backup --to user@vps-baru` mengirim cadangan lewat SSH dan langsung menjalankan restore di sana.
- Menyempurnakan pilihan "C. Ekspor dan impor" di `projectghc.md:930`.

### Urutan yang disarankan

1. Ide 2 dan Ide 1 tanpa kunci.
2. Enkripsi dan `--with-keys`.
3. Ide 4.
4. Ide 3 dan Ide 5.

### Yang belum diputuskan

- Kunci API boleh ikut (terenkripsi), atau tidak pernah sama sekali.
- Checkpoint ikut secara bawaan atau tidak, mengingat ukurannya terus membesar.
- Passphrase lupa berarti cadangan terenkripsi tidak bisa dibuka; apakah perlu kunci pemulihan.
- Restore chat dari mesin lain: folder proyeknya bisa berbeda, jadi perlu pemetaan seperti `relocate` di `packages/link`.

### Uji yang perlu ada

- Backup lalu restore di folder data kosong menghasilkan chat, ingatan, dan setelan yang sama persis.
- Restore ke data yang sudah berisi tidak menimpa apa pun tanpa ditanya.
- Tanpa `--with-keys`, tidak ada kunci di dalam berkas (dicek dengan pemindai rahasia).
- Berkas terenkripsi dengan passphrase salah ditolak tanpa menulis apa pun.
- Berkas yang terpotong atau sha256-nya tidak cocok ditolak.
- `griphub update` membuat snapshot, dan hanya tiga terakhir yang tersisa.

## Draf 4 — Pusat bantuan di APK

### Keadaan sekarang

APK belum punya pusat bantuan. Yang ada hanya **Yang baru** (`app/lib/layar/versi.dart`, dibuka dari Pengaturan dan kartu di beranda), isinya catatan perubahan per versi.

Panduan lengkapnya sudah ditulis di `docs/app.md` (menyambungkan, memulai kerjaan, menulis pesan, menjawab izin, meninjau/undo/git, mengurus chat, biaya dan model, notifikasi dan Hyper Island, yang harus dinyalakan di server, pengaturan, kalau ada masalah), tetapi hanya ada di repo dan tidak ikut ke APK. CLI sudah membawa `docs/panduan.md` di paketnya.

### Ide 1 — Panduan di dalam app

- `docs/app.md` dibundel sebagai aset (`flutter: assets:` di `app/pubspec.yaml`), jadi bisa dibaca tanpa internet.
- Layar baru, misalnya `app/lib/layar/bantuan.dart`, dibuka dari Pengaturan → **Bantuan**. Isinya daftar bagian dari judul `##`, lalu isi tiap bagian.
- Markdown-nya digambar dengan pengurai yang sudah dipakai jawaban agent dan layar Yang baru (`app/lib/keadaan/uraian.dart`), jadi tidak perlu plugin baru.
- Ada pencarian sederhana di judul dan isi.
- Versi Inggris: `docs/app.en.md`, atau panduan Indonesia saja dulu dengan catatan bahwa terjemahan menyusul.

### Ide 2 — Bantuan di tempat

- Tombol "?" kecil di layar yang paling sering membingungkan (izin, mode, model, sambungan, tinjau) langsung membuka bagian panduan yang sesuai.
- Bagiannya dirujuk dengan jangkar judul, misalnya `#menjawab-izin`, supaya tidak putus saat urutan panduan berubah.

### Ide 3 — Satu sumber, tidak tertinggal

- Aset panduan disalin dari `docs/app.md` saat build, bukan ditulis dua kali.
- Tes memastikan isi aset sama dengan `docs/app.md`, dan setiap jangkar yang dipakai Ide 2 benar-benar ada, seperti pemeriksaan `cek-biaya.mjs` di `test/struktur.test.ts`.

### Ide 4 — Daftar gestur, ikon, dan perintah

- Satu halaman: tekan lama, geser, tarik untuk menyegarkan, perintah `/`, arti setiap ikon dan warna, serta arti mode (Tanya, Bypass, dan lainnya).
- Ikon diambil dari `Ikon` yang sama dengan yang tampil di layar, jadi gambarnya selalu cocok.

### Ide 5 — "Kalau ada masalah" yang interaktif

- Langkah cek berurutan, masing-masing dengan tombol yang menjalankan pemeriksaannya: sambungan ke server, versi `griphub` di server, layanan berjalan, izin notifikasi, dan baterai yang tidak dibatasi.
- Hasilnya bisa disalin sebagai laporan singkat untuk dikirim ke pengembang, tanpa kunci atau isi chat.

### Ide 6 — Tanya agent

- Tombol **Tanya soal app** membuka chat baru yang sudah dibekali panduan app, supaya pengguna bisa bertanya dengan bahasa sendiri.
- Perlu diputuskan: panduannya dikirim dari HP sebagai konteks, atau dibaca agent dari paket `griphub` di server (dengan `docs/app.md` ikut di paket seperti `docs/panduan.md`).

### Urutan yang disarankan

1. Ide 1 dan Ide 3.
2. Ide 2 dan Ide 4.
3. Ide 5.
4. Ide 6.

### Yang belum diputuskan

- Panduan Inggris ditulis sekarang atau menyusul.
- Ukuran APK: panduan berupa teks hanya beberapa puluh KB, tetapi gambar contoh (misalnya dari `app/test/emas/`) bisa menambah banyak; batas 20 MB tetap berlaku.
- Bantuan juga disediakan dari server (selalu terbaru) atau hanya yang dibundel (selalu cocok dengan versi app).

### Uji yang perlu ada

- Setiap bagian `##` di `docs/app.md` muncul di daftar Bantuan.
- Aset panduan sama persis dengan `docs/app.md`.
- Setiap tombol "?" membuka bagian yang ada.
- Pencarian menemukan kata di judul maupun isi.
- Layar Bantuan terbaca tanpa sambungan ke server.

## Draf 5 — Grafik aktivitas harian

Kotak per hari selama setahun, seperti grafik kontribusi GitHub: makin banyak aktivitas, makin hijau.

### Keadaan sekarang

Belum ada. Yang mirip hanya `account.daily` (`packages/core/src/account.ts:72`): kredit per hari WIB, disimpan 60 hari (`DAYS_KEPT`), dan hanya untuk GripHub Router. Endpoint khusus tidak tercatat di sana.

### Yang diukur

| Ukuran | Kelebihan | Kekurangan |
|---|---|---|
| **Giliran** (bawaan) | Jujur soal seberapa sering bekerja dengan agent; ada di riwayat lokal, jadi endpoint khusus ikut | "halo" dan refactor besar sama-sama satu |
| Kredit | Mengawasi pengeluaran | Ditentukan harga model, bukan kerja; nol di endpoint khusus |
| Hasil (berkas diubah, commit) | Paling mirip GitHub | Hari tanya-jawab dan debugging terlihat kosong |
| Lama agent bekerja | Banyaknya kerja agent | Menunggu izin atau tes lambat ikut terhitung |

Skor gabungan tidak dipakai: angkanya tidak bisa dijelaskan ke pengguna.

Keputusan:
- **Kotak**: giliran yang selesai per hari WIB. Giliran yang gagal sebelum menjawab tidak dihitung.
- Pilihan tampilan: giliran (bawaan), hasil, kredit. Kredit disembunyikan di endpoint khusus.
- **Tingkat warna**: lima tingkat (kosong + empat) dari kuartil data pengguna sendiri selama setahun, bukan batas tetap. Pengguna ringan tetap melihat gradasi; pengguna berat tidak selalu hijau tua.
- **Tanpa streak**. Hitungan hari berturut-turut menekan orang untuk membuka app setiap hari. Paling jauh, info kecil di rincian, bukan angka besar.

### Sumber data

- Dihitung dari riwayat chat lokal (`agent/sessions` dan `server/chat`), bukan `account.daily`, supaya tidak terbatas 60 hari dan berlaku di semua endpoint.
- Chat dari HP berjalan di server, jadi `server/chat` sudah mencakupnya. APK meminta angkanya ke server (pesan baru di protokol layanan), tidak menghitung sendiri.
- Hasil per hari disimpan di `cache/aktivitas.json` (giliran, chat, berkas diubah, commit, kredit, ms, model terbanyak), lalu hanya hari yang berubah yang dihitung ulang.
- Saring per proyek: semua proyek, atau folder ini saja.

### Rancangan UI — APK

Mengikuti `Warna` dan `Huruf` di `app/lib/rupa/rupa.dart`, jadi gelap dan terang otomatis cocok.

**Warna kotak** (dari token yang sudah ada, tidak ada warna baru):

| Tingkat | Warna |
|---|---|
| Kosong | `w.tombol` |
| 1 | `Color.lerp(w.tombol, w.berhasil, .30)` |
| 2 | `Color.lerp(w.tombol, w.berhasil, .55)` |
| 3 | `Color.lerp(w.tombol, w.berhasil, .80)` |
| 4 | `w.berhasil` |

Tingkatnya berbeda dalam terang-gelap, bukan hanya rona, supaya tetap terbaca oleh pengguna buta warna.

**Ukuran**: kotak 11 dp, jarak 3 dp, sudut 3 dp. Minggu dimulai Senin. Hari yang belum lewat tidak digambar.

**Kartu di beranda** (lebar penuh, `w.kartu`, sudut sama dengan kartu lain di beranda):

```text
Aktivitas                                   minggu ini 38 ↑12
      Okt        Nov          Des
Sen ▢ ▢ ■ ▢ ■ ■ ▢ ■ ■ ■ ▢ ■ ■ ■ ■ ■ ■ ▢ ■ ■
Rab ▢ ■ ■ ▢ ▢ ■ ■ ■ ▢ ■ ■ ■ ■ ▢ ■ ■ ■ ■ ■ ■
Jum ▢ ▢ ■ ■ ▢ ▢ ■ ■ ■ ▢ ■ ■ ■ ■ ■ ■ ▢ ■ ■ ▣
                               Sedikit ▢ ▢ ■ ■ ■ Banyak
```

- Sebanyak minggu yang muat di lebar layar (sekitar 20 di HP 360 dp), selalu berakhir di minggu ini.
- Judul `Huruf.isi` tebal 600, angka di kanan `Huruf.kecil` warna `w.redup`; naik pakai `w.berhasil`, turun pakai `w.redup` (turun bukan kesalahan, jadi tidak merah).
- Label bulan dan hari `Huruf.kecil`, `w.redup`; hari hanya Sen, Rab, Jum supaya tidak padat.
- Hari ini diberi garis tepi 1,5 dp `w.tautan`.
- Menekan kartu membuka layar Aktivitas.

**Layar Aktivitas** (memakai `Kepala` seperti layar lain):

- Ringkasan di atas: total setahun, minggu ini dibanding minggu lalu, hari paling sibuk.
- Pilihan ukuran (Giliran, Hasil, Kredit) dan proyek, sebagai pil seperti pemilih model di bawah kolom tulis.
- Grafik setahun penuh, bisa digeser ke samping, dan saat dibuka langsung di minggu ini.
- Menekan satu kotak: kotak itu diberi garis tepi `w.teks`, dan **panel rincian** muncul di bawah grafik (bukan tooltip, yang sulit di layar sentuh):

```text
Kamis, 26 Desember 2026
14 giliran · 3 chat · 9 berkas diubah · 2 commit
25,8 kredit · 1 j 12 mnt agent bekerja
Paling sering: deepseek-v4.1-flash-abliterated
```

  Nama model `w.kunci` (sama seperti nama model di tempat lain), waktu `w.tautan`. Menekan baris chat membuka daftar chat hari itu.
- Muncul dengan pegas yang sama dengan layar lain, tanpa animasi tambahan pada kotak.
- Semantik untuk pembaca layar per kotak: "26 Desember, 14 giliran".
- Kosong (pengguna baru): grafik tetap digambar dengan kotak kosong, ditambah satu kalimat "Kotak terisi setiap hari kamu bekerja dengan agent."

### Rancangan UI — CLI

`/stats` di dalam chat dan `griphub stats` di terminal, memakai peran warna di `packages/cli/src/ui/style.ts`.

```text
Aktivitas · semua proyek                       412 giliran dalam setahun
     Okt            Nov            Des
Sen  ■ · ■ ■ · ■ ■ ■ · ■ ■ ■ ■ ■ ■ · ■ ■ ■ ■ ■ ■ ■ ■
Rab  · ■ ■ · · ■ ■ ■ ■ · ■ ■ ■ ■ · ■ ■ ■ ■ ■ ■ ■ ■ ■
Jum  ■ · ■ ■ · · ■ ■ ■ · ■ ■ ■ ■ ■ ■ · ■ ■ ■ ■ ■ ■ ▣
                                     sedikit · ■ ■ ■ ■ banyak
minggu ini 38 ↑12 · paling sibuk Kam 26 Des (14)
```

- Satu kotak dua kolom (`■ `). Banyaknya minggu `min(53, (lebar − 6) / 2)`, jadi terminal sempit menampilkan minggu terakhir saja.
- Warna: kosong `·` dengan peran `dim`; empat tingkat adalah campuran warna `border` ke `ok` (#3DD68C gelap, #18794E terang) di truecolor, empat hijau di 256 warna.
- Terminal 16 warna atau tanpa warna: tingkat dibedakan dengan karakter `· ░ ▒ ▓ █`. Mode ASCII (`sym` versi polos): `. - + * #`.
- Hari ini `▣`. Judul `bold`, angka `dim`, naik `ok`.
- `griphub stats --day 2026-12-26` mencetak rincian hari seperti panel APK; nama model peran `accent`, waktu `accent2`, seperti footer giliran.
- `griphub stats --json` untuk skrip: satu baris per hari dengan semua ukuran.
- `--by hasil|kredit` dan `--project .` sama dengan pilihan di APK.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/core/src/` (modul baru, misalnya `aktivitas.ts`) | Menghitung per hari dari riwayat, kuartil, simpanan `cache/aktivitas.json` |
| `packages/cli/src/terminal.ts` | `griphub stats` |
| `packages/cli/src/ui/commands.ts` | `/stats` |
| `packages/cli/src/text.ts` | Kalimat Indonesia dan Inggris |
| `packages/server/src/` | Pesan protokol untuk APK |
| `app/lib/layar/` (layar baru `aktivitas.dart`) dan `app/lib/layar/beranda.dart` | Layar dan kartu |
| `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Kartu di beranda tampil bawaan, atau bisa dimatikan di Pengaturan.
- Aktivitas dari beberapa mesin (laptop dan VPS) digabung atau per mesin.
- Ukuran "hasil" menghitung berkas dan commit secara terpisah atau dijumlah.

### Uji yang perlu ada

- Hitungan per hari dari riwayat tiruan sama dengan yang diharapkan, dengan batas hari WIB (23.59 dan 00.00).
- Giliran yang gagal sebelum menjawab tidak dihitung.
- Kuartil: data yang semuanya sama tidak membuat semua kotak hijau tua.
- Endpoint khusus: giliran terhitung, pilihan kredit tidak tampil.
- CLI: lebar 40, 80, dan 160 kolom; mode 16 warna dan ASCII tetap membedakan tingkat.
- APK: tangkapan layar emas untuk gelap, terang, kosong, dan panel rincian.
