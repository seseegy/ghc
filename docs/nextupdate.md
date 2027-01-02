# Rencana pembaruan berikutnya

Dibuat 27 Desember 2026. Setiap draf ditulis sebelum dikerjakan. Yang sudah selesai ditandai **Sudah dikerjakan** di awalnya; sisanya belum tentu jadi, dan urutannya ada di [rencana Draf 12–17](rencana-draf-12-17.md). Setiap butir berdiri sendiri, jadi satu butir bisa dikerjakan tanpa menunggu yang lain.

Keadaan terakhir sebelum draf ini ditulis: `griphub` 0.5.1 dan app Android 0.3.0.

## Draf 1 — Kecepatan jawaban (tok/s) di CLI dan APK

**Sudah dikerjakan** di `griphub` 0.5.3 dan app 0.3.1. Yang tadinya belum diputuskan:

- Ringkasan giliran punya kolom baru `written` (`tokens`, `ms`) dari fase menulis di chat utama. Subagent dan jawaban tanpa teks tidak ikut.
- Angkanya tersimpan bersama ringkasan di riwayat chat, jadi tetap sama saat chat dibuka lagi.
- Rata-rata per model belum dicatat di ledger.
- Tidak ditampilkan kalau tidak bisa dipercaya: jawaban tiba sekaligus, dihentikan sebelum token dihitung, atau token berpikirnya tersembunyi.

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

**Sudah dikerjakan** di app 0.3.1. Yang tadinya belum diputuskan:

- Cukup lewat keyboard dan 📎. Tekan lama → **Tempel** tetap hanya untuk teks.
- GIF diterima dan dikirim sebagai gambar diam.
- Izin membaca uri dicabut Flutter begitu isinya diserahkan, jadi bytes yang ikut diserahkan dipakai kalau uri-nya sudah tidak bisa dibaca.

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
- Build APK tetap di bawah 30 MB (tidak ada plugin baru).

## Draf 3 — Backup dan pulihkan

**Sudah dikerjakan** di `griphub` 0.6.0 dan app 0.4.0; cara pakainya di [cadangan.md](cadangan.md). Yang tadinya belum diputuskan:

- Kunci API boleh ikut lewat `--with-keys`, dan berkasnya selalu terenkripsi.
- Checkpoint tidak ikut secara bawaan. `--with-checkpoints` juga selalu terenkripsi, karena isinya salinan berkas proyek yang tidak bisa dipindai.
- Tidak ada kunci pemulihan. Passphrase diketik dua kali, dan peringatannya ditulis setiap kali.
- Folder proyek dipetakan dari proyek git yang sama, folder home yang baru, `--map`, atau ditanyakan.
- Ide 3 memakai repo sendiri, `griphub-backup`, bukan `griphub-sync`: cadangan yang besar tidak ikut terunduh ke HP.
- Ide 4 memakai pemilih berkas. HP tidak menitipkan cadangan ke server, karena chatnya memang sudah di sana.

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

**Sudah dikerjakan** di app 0.5.0 dan `griphub` 0.6.1, keenam idenya. Yang tadinya belum diputuskan:

- Panduan Inggris ditulis sekarang, di [app.en.md](app.en.md). Tes menjaga bagian, daftar, tabel, dan perintahnya sama dengan yang Indonesia.
- Tanpa gambar contoh, jadi panduannya hanya menambah beberapa KB. Ikon dan tanda di daftarnya digambar langsung oleh app.
- Panduannya hanya yang dibundel: selalu cocok dengan versi app, dan terbaca tanpa sambungan.
- **Tanya soal app** tidak mengirim panduan dari HP. Agent membacanya dari paket `griphub` di server, jadi pesannya tetap pendek.
- Asetnya disalin `npm run build` dan ikut disimpan di repo, seperti `cek-biaya.mjs`, supaya app bisa dibangun tanpa Node.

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
- Ukuran APK: panduan berupa teks hanya beberapa puluh KB, tetapi gambar contoh (misalnya dari `app/test/emas/`) bisa menambah banyak; batas 30 MB tetap berlaku.
- Bantuan juga disediakan dari server (selalu terbaru) atau hanya yang dibundel (selalu cocok dengan versi app).

### Uji yang perlu ada

- Setiap bagian `##` di `docs/app.md` muncul di daftar Bantuan.
- Aset panduan sama persis dengan `docs/app.md`.
- Setiap tombol "?" membuka bagian yang ada.
- Pencarian menemukan kata di judul maupun isi.
- Layar Bantuan terbaca tanpa sambungan ke server.

## Draf 5 — Grafik aktivitas harian

Kotak per hari selama setahun, seperti grafik kontribusi GitHub: makin banyak aktivitas, makin hijau.

**Sudah dikerjakan** di `griphub` 0.7.0 dan app 0.6.0. Yang tadinya belum diputuskan:

- Kartu di beranda tampil bawaan, di bawah yang menunggu dan yang sedang jalan, dan bisa dimatikan di Pengaturan.
- Aktivitas dihitung per mesin. Laptop dan VPS tidak digabung.
- Hasil adalah berkas diubah ditambah commit untuk warna kotaknya; di rincian hari keduanya disebut terpisah.
- "Minggu ini" dibandingkan dengan jumlah hari yang sama minggu lalu, supaya hari Senin tidak selalu terlihat turun.
- Giliran masuk ke hari saat ia selesai. Chat yang dihapus ikut hilang dari grafik.
- Commit dihitung sejak 0.7.0, karena sebelumnya tidak tercatat di riwayat.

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

## Draf 6 — Widget layar utama APK

**Sudah dikerjakan** di app 0.7.0, dengan desain yang disetujui 27 Desember 2026. Yang tadinya belum diputuskan:

- Tolak langsung dari widget hanya selama kunci app mati. Izinkan selalu lewat app.
- Warna GripHub sebagai bawaan; ikut warna HP bisa dipilih di Pengaturan > Widget, untuk Android 12 ke atas.
- Yang ditawarkan hanya Chat aktif, sekali, setelah chat pertama selesai. Kesembilannya bisa dipasang dari Pengaturan > Widget.
- Isi Pantau, Izin, dan Aktivitas hanya dikumpulkan kalau widgetnya terpasang, supaya tidak menambah pemakaian data dan baterai.

### Keadaan sekarang

Ada satu widget: `Papan.kt` dengan `res/layout/papan.xml` dan `res/xml/papan.xml`, diisi dari `app/lib/keadaan/papan.dart`. Isinya judul, satu keterangan ("2 menunggu · 1 jalan"), tombol +, dan paling banyak tiga chat dengan tanda teks `? … × ✓`.

Yang kurang:

- Warna tertanam di XML (`#F4F2FF`, `#A9A3CC`): selalu gelap, tidak ikut tema terang atau Material You.
- Status hanya karakter teks, tanpa warna atau ikon; chat yang menunggu izin tidak menonjol.
- Satu tata letak untuk semua ukuran: tetap tiga baris, dan terpotong di ukuran kecil.
- Isinya ditulis hanya saat app berjalan (`updatePeriodMillis="0"`), lalu bisa basi tanpa tanda apa pun.

### Aturan bersama untuk semua widget

- **Warna** dari token app (`app/lib/rupa/rupa.dart`) yang disalin ke `res/values/` dan `res/values-night/`: latar `kartu`, teks `teks`, keterangan `redup`, garis `garis`. Status: menunggu `tanya`, jalan `tautan`, selesai `berhasil`, putus atau gagal `gagal`, model `kunci`.
- **Android 12 ke atas**: warna latar dan aksen boleh mengikuti Material You (`@android:color/system_accent1_*`), dengan pilihan di Pengaturan untuk tetap memakai warna GripHub.
- **Bentuk**: sudut `@android:dimen/system_app_widget_background_radius` (fallback 20 dp), padding 16 dp, tombol bulat 44 dp seperti tombol + sekarang. Ikon dari set Lucide yang sudah dibundel, sebagai vector drawable.
- **Huruf**: huruf sistem (RemoteViews tidak bisa memakai Plus Jakarta Sans); judul 15 sp tebal, keterangan 12 sp.
- **Kesegaran**: selama ada kerjaan, isi diperbarui dari layanan latar yang sudah ada (`jagaKerja`, yang juga dipakai Hyper Island). Di luar itu, widget menulis "diperbarui 12 mnt lalu" bila isinya lebih tua dari 5 menit, dan tidak pernah pura-pura terbaru.
- **Mode rahasia** (kunci app menyala): judul chat, nama proyek, isi izin, dan perintah tidak ikut, seperti `isiPapan` sekarang. Yang tampil hanya jumlah dan keadaan.
- **Pratinjau**: `previewLayout` untuk Android 12 ke atas, `previewImage` untuk peluncur lama, supaya daftar widget tidak menampilkan kotak kosong.
- **Aksi** lewat `PenerimaAksi` yang sudah ada; aksi yang mengubah sesuatu di server tetap melewati kunci app bila menyala.
- Semuanya XML dan Kotlin tanpa plugin, jadi batas APK 30 MB aman.

### Widget 1 — Chat aktif (perbaikan widget sekarang)

- Status berupa titik berwarna dan ikon, bukan karakter teks. Menunggu izin selalu di atas.
- Tiga tata letak menurut ukuran (`RemoteViews` per ukuran, Android 12 ke atas):
  - 2×1: "2 menunggu · 1 jalan" dan tombol +.
  - 4×2: tiga chat teratas.
  - 4×4: daftar yang bisa digulir (`RemoteCollectionItems`), dengan waktu dan proyek per chat.
- Menekan chat membuka chat itu; tombol + membuka chat baru.

### Widget 2 — Izin menunggu

- Menampilkan permintaan izin yang sedang ditunggu: jenisnya, perintah atau berkasnya, proyek, dan berapa lama sudah menunggu. Lebih dari satu: "dan 2 lainnya".
- **Tolak** bisa langsung dari widget. **Izinkan** membuka kartu izin di app, supaya isinya terbaca utuh dan kunci app tetap berlaku.
- Kosong: "Tidak ada yang menunggu" dengan warna `redup`, bukan widget yang hilang.

### Widget 3 — Tulis cepat

- 4×1, berbentuk kolom tulis "Lanjut apa lagi?" seperti di app, dengan tombol 📎 dan kirim.
- Menekannya membuka kolom tulis langsung di server dan proyek yang dipilih saat widget dipasang (layar konfigurasi widget).
- Bisa dipasang beberapa kali, satu per proyek.

### Widget 4 — Pantau satu chat

- Disematkan ke satu chat saat dipasang.
- Isinya: judul chat, langkah yang sedang berjalan ("Menjalankan tes · 2 mnt"), model (`kunci`), dan biaya sejauh ini; setelah selesai, baris hasil seperti di app (`✓ selesai · 1 mnt · 0,72 kredit`).
- Memakai data yang sama dengan Hyper Island (`Pulau.kt`), yang sudah diperbarui selama agent bekerja.

### Widget 5 — Nempel

- Maskot piksel (`app/lib/rupa/nempel*`) dalam ukuran 1×1 atau 2×2, digambar sebagai bitmap di Kotlin.
- Ekspresi mengikuti keadaan: tidur saat tenang, mengetik saat jalan, melambai saat menunggu izin, sedih saat putus.
- 2×2 menambah satu baris di bawahnya: "2 menunggu", "1 jalan", atau "Tenang".
- Tanpa animasi terus-menerus, supaya baterai tidak terkuras; berganti gambar hanya saat keadaan berubah.

### Widget 6 — Aktivitas

- Grafik kotak dari Draf 5, ukuran 4×2, sekitar 20 minggu terakhir, berakhir di minggu ini.
- Digambar sebagai bitmap di Kotlin karena RemoteViews tidak bisa menggambar grid bebas; `PulauGambar.kt` sudah mencontohkan cara ini.
- Warna dan tingkat sama dengan layar Aktivitas di app (`tombol` ke `berhasil`).
- Menekannya membuka layar Aktivitas.

### Widget 7 — Kredit dan batas

- Saldo, kredit hari ini, dan bar menuju batas harian; bar berwarna `tanya` di atas 80% dan `gagal` saat habis.
- Tidak ditawarkan di endpoint khusus, karena saldo dan batas kredit tidak berlaku di sana.

### Widget 8 — Server

- Satu baris per server: titik online `berhasil` atau putus `gagal`, nama, versi `griphub`, dan jumlah chat yang jalan.
- Berguna untuk yang memakai lebih dari satu VPS. Menekan satu server membuka daftar chatnya.

### Widget 9 — Pintasan proyek

- Grid 2×2 atau 4×2 berisi folder proyek yang paling sering dipakai (dari riwayat), atau yang dipilih sendiri.
- Setiap petak: nama folder dan server. Menekannya membuka chat baru di folder itu.

### Urutan yang disarankan

1. Aturan bersama dan Widget 1.
2. Widget 2 dan Widget 3.
3. Widget 5 dan Widget 4.
4. Widget 6, 7, 8, dan 9.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/android/app/src/main/kotlin/id/griphub/code/Papan.kt` | Dipecah jadi satu provider per widget, dengan tata letak per ukuran |
| `app/android/app/src/main/res/layout/`, `res/xml/`, `res/values/`, `res/values-night/` | Tata letak, provider, dan warna dari token app |
| `app/android/app/src/main/AndroidManifest.xml` | Receiver per widget dan activity konfigurasi |
| `app/lib/keadaan/papan.dart` | Isi per widget; mode rahasia; waktu diperbarui |
| `app/lib/hp.dart` dan `Jembatan.kt` | Menulis isi per widget |
| `Kabar.kt` / layanan `jagaKerja` | Memperbarui widget selama ada kerjaan |
| `app/lib/bahasa/teks.dart` dan `res/values*/strings.xml` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Tolak izin dari widget tanpa membuka app: boleh selama kunci app mati, atau selalu lewat app.
- Material You sebagai bawaan, atau warna GripHub sebagai bawaan.
- Widget yang ditawarkan saat pertama kali memasang app (sekarang `pasangPapan` hanya untuk widget chat).

### Uji yang perlu ada

- Setiap widget pada ukuran terkecil dan terbesarnya tidak memotong isi penting.
- Tema terang dan gelap memakai warna yang benar (tangkapan layar emas).
- Mode rahasia: tidak ada judul chat, proyek, atau isi izin di widget mana pun.
- Isi yang lebih tua dari 5 menit menampilkan waktu diperbarui.
- Tolak izin dari widget sampai ke server dan kartu izinnya hilang di app.
- Widget kredit tidak ditawarkan di endpoint khusus.

## Draf 7 — Ikon app yang ikut suasana

Ikon APK berubah menurut seberapa lama pengguna tidak bekerja dengan agent: semangat kalau hari ini sudah ngoding, lesu kalau belum, sampai pingsan kalau sudah berhari-hari.

**Sudah dikerjakan** di app 0.12.0. Di HP prosdi (HyperOS), uji kecilnya menunjukkan ikon berganti di tempat yang sama; setelah HP dinyalakan ulang belum diketahui. Yang tadinya belum diputuskan, atau berbeda dari draf ini:

- Batas harinya tetap: hari ini, kemarin, 2 sampai 6 hari (bukan 2 sampai 3, supaya tidak ada hari yang tanpa rupa), dan 7 hari atau lebih.
- Tidak ada ikon musiman, dan namanya selalu GripHub Code.
- Paling banyak sekali memburuk dan sekali pulih dalam sehari, supaya ikonnya bisa pulih di hari yang sama.
- Letaknya di layar sendiri, di bawah Tema.
- Ditukar sekitar tiga menit setelah app ditinggalkan, bukan saat itu juga: Android menutup layar yang dibuka dari ikon lama sekitar sedetik setelah ditukar. Setelah sakelarnya ditekan cukup sepuluh detik. Tidak pernah selagi agent bekerja.
- Sebelum memburuk, server ditanya dulu. Tanpa jawaban, hitungannya dilonggarkan sehari.
- Ikon Semangat memakai nama `MainActivity`, dan layar aslinya menjadi `LayarUtama`: layar utama HP mengingat nama itu, jadi ikon yang sudah ada tidak hilang saat app diperbarui.

### Keadaan sekarang

Satu ikon: `android:icon="@mipmap/ic_launcher"` di `AndroidManifest.xml:16`, adaptive (`res/mipmap-anydpi-v26/ic_launcher.xml`) dengan lapis latar `@color/ikon`, depan `@drawable/ic_depan`, dan `monochrome` `@drawable/ic_satu_warna`.

### Caranya di Android

App biasa tidak bisa menggambar ulang ikonnya sendiri (ikon tanggal seperti Google Calendar hanya untuk app bawaan atau peluncur). Yang bisa:

- Satu `<activity-alias>` per keadaan di `AndroidManifest.xml`, semuanya `targetActivity=".MainActivity"` dengan ikon masing-masing. Hanya satu yang `enabled="true"`.
- App menukar alias aktif dengan `PackageManager.setComponentEnabledSetting(..., COMPONENT_ENABLED_STATE_ENABLED / DISABLED, DONT_KILL_APP)`.
- Setiap keadaan punya tiga lapis seperti ikon sekarang (latar, depan, satu warna), supaya tetap rapi di tema ikon Android 13 ke atas.

### Keadaan ikon

| Keadaan | Kapan | Rupa |
|---|---|---|
| Semangat | Ada giliran hari ini (WIB) | Ikon sekarang, mata terbuka |
| Lesu | Belum ada giliran hari ini, kemarin masih | Mata setengah, sedikit menunduk |
| Ngantuk | 2–3 hari tanpa giliran | Mata tertutup, "z" kecil |
| Pingsan | 7 hari atau lebih | Mata ×, versi lucu dari "mati" |

- Opsional: ikon musiman (Tahun Baru, Lebaran, ulang tahun app), mengalahkan keadaan di atas pada tanggalnya.
- Rupanya diambil dari Nempel (`app/lib/rupa/nempel*`), jadi ikon, widget Nempel (Draf 6, widget 5), dan maskot di app tetap satu karakter.
- Latar tetap `@color/ikon` di semua keadaan, supaya ikonnya tetap dikenali di antara app lain.

### Sumber data

- Waktu giliran terakhir dari daftar chat (`BarisChat.waktu`) yang sudah diterima app. Chat dari HP berjalan di server, jadi tercatat di sana juga.
- Bila Draf 5 sudah ada, memakai hitungan per hari yang sama, supaya ikon dan grafik aktivitas tidak pernah berbeda pendapat.
- Tanpa sambungan ke server, keadaan dihitung dari data terakhir yang diketahui dan tidak pernah memburuk lebih cepat dari kenyataan.

### Aturan supaya aman

- **Mati secara bawaan.** Dinyalakan di Pengaturan → Tampilan → "Ikon ikut suasana", dengan pratinjau keempat keadaan. Ikon "pingsan" bisa terasa menyalahkan, jadi pengguna yang memilih.
- **Paling banyak sekali sehari**, dan hanya saat app masuk latar belakang (`onStop`). Mengganti alias saat app terbuka membuat beberapa HP menutup app-nya.
- Pemeriksaan harian memakai `AlarmManager` yang tidak membangunkan HP (inexact), tanpa dependency baru. Keadaan tidak berubah: alias tidak disentuh.
- **Pintasan yang disematkan** (`res/xml/pintasan.xml`), pintasan dinamis, dan widget menunjuk `MainActivity`, bukan alias, supaya tidak putus saat ikon berganti.
- Mematikan fitur ini mengembalikan alias "Semangat" (ikon sekarang) seketika.

### Uji coba kecil sebelum dikerjakan penuh

Yang paling tidak pasti adalah perilaku peluncur, jadi diuji dulu dengan APK percobaan dua alias saja:

1. Pasang di HP HyperOS, taruh ikon di layar utama dan di folder.
2. Tukar alias dari tombol di Pengaturan, lalu tutup app.
3. Catat: ikon berubah atau tidak, berapa lama, apakah ikon di layar utama hilang, pindah ke laci app, atau muncul dua.
4. Ulangi setelah HP dinyalakan ulang, dan dengan tema ikon HyperOS menyala.
5. Ulangi di peluncur lain bila ada (Pixel Launcher, Nova, One UI).

Bila HyperOS menghapus ikon dari layar utama saat alias ditukar, fitur ini tidak ditawarkan di HyperOS, dan widget Nempel menjadi penggantinya.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/android/app/src/main/AndroidManifest.xml` | `<activity-alias>` per keadaan; intent-filter peluncur pindah dari `MainActivity` ke alias |
| `app/android/app/src/main/res/mipmap-*`, `res/drawable/` | Ikon per keadaan, tiga lapis masing-masing |
| `app/android/app/src/main/kotlin/id/griphub/code/` (berkas baru `Ikon.kt`) | Menukar alias, alarm harian, pemeriksaan di `onStop` |
| `Jembatan.kt` dan `app/lib/hp.dart` | Menyalakan, mematikan, dan memberi tahu keadaan |
| `app/lib/layar/pengaturan.dart` | Pilihan dan pratinjau |
| `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Batas hari untuk setiap keadaan (1, 2–3, 7) atau bisa diatur.
- Ikon musiman ikut atau tidak.
- Nama yang tampil di bawah ikon tetap "GripHub Code" di semua alias, atau ikut berubah (sebaiknya tetap).

### Uji yang perlu ada

- Keadaan dari waktu giliran terakhir benar di batas hari WIB (23.59 dan 00.00).
- Alias tidak ditukar saat app di depan, dan tidak lebih dari sekali sehari.
- Tepat satu alias aktif setelah setiap pertukaran, juga setelah app dipasang ulang atau diperbarui.
- Mematikan fitur mengembalikan ikon sekarang.
- Pintasan dan widget tetap berfungsi setelah alias ditukar.

## Draf 8 — Agent bertanya dengan pilihan

**Sudah dikerjakan** di `griphub` 0.8.0 dan app 0.8.0. Yang tadinya belum diputuskan:

- Paling banyak 5 pilihan per pertanyaan, ditambah Tulis sendiri.
- Hanya agent utama yang bisa bertanya. Subagent melaporkan yang belum jelas, lalu agent utama yang menanyakannya.
- Pertanyaan yang tidak dijawab tetap menunggu, tanpa batas waktu. Pilihan yang disarankan tidak pernah dipakai sendiri.
- App lama tetap bisa menjawab: satu pertanyaan dengan tombol, beberapa pertanyaan dengan satu tulisan.

### Keadaan sekarang

Agent tidak punya tool untuk bertanya. Toolnya: `bash`, `find`, `grep`, `job`, `todo`, `remember`, `subagent`, `present_plan`, `web_search`, `web_fetch`, dan `griphub`.

Kartu pertanyaan sudah ada di CLI dan APK, tetapi hanya dipicu sistem. Jenisnya di `QUESTIONS` (`packages/link/src/hp/pesan.ts:155`): izin, anggaran, loop, rencana, situs, MCP, rahasia, gambar, rem biaya, ingat, tes, percaya, kosong, shell. Yang paling dekat adalah `present_plan` (`packages/cli/src/agent/tools.ts:225`), yang hanya bisa disetujui, diubah, atau ditolak.

Akibatnya, agent yang ragu menulis pertanyaan sebagai teks lalu mengakhiri giliran. Tidak ada pilihan yang bisa ditekan, dan di HP tidak ada kartu atau notifikasi "menunggu jawaban", jadi terlihat sama dengan jawaban yang sudah selesai.

### Yang mau ditambahkan

Tool `ask` untuk agent:

```json
{
  "questions": [
    {
      "question": "Backup kunci API ikut atau tidak?",
      "header": "Kunci",
      "options": [
        { "label": "Tidak pernah", "description": "Paling aman; kunci dimasukkan ulang setelah pulih" },
        { "label": "Ikut, terenkripsi", "description": "Perlu passphrase saat pulih" }
      ],
      "multiple": false
    }
  ]
}
```

- **1 sampai 10 pertanyaan** per panggilan. Lebih dari 10 ditolak dengan pesan ke agent supaya dipecah atau dipilih yang penting saja.
- Setiap pertanyaan 2–5 pilihan, masing-masing `label` (pendek) dan `description` (satu kalimat). `header` pendek untuk judul tab atau langkah.
- `multiple: true` untuk pilih beberapa.
- Selalu ada pilihan **Tulis sendiri** di setiap pertanyaan, ditambahkan sistem, bukan agent.
- Pilihan yang disarankan agent boleh ditandai (`recommended: true`) dan tampil pertama dengan tanda kecil, tidak dipilih otomatis.

### Perilaku

- **Giliran tidak berakhir.** Agent menunggu jawaban di dalam giliran yang sama, lalu melanjutkan kerja dengan jawabannya sebagai hasil tool. Konteks dan rencana tidak dibuang.
- **Mode Bypass tetap bertanya**: ini soal arah kerja, bukan izin berisiko.
- **Mode skrip** (`griphub -p`): tool tidak ditawarkan. Prompt sistem meminta agent memilih yang paling aman dan menyebutkan asumsinya di jawaban.
- **Esc atau Batal**: hasil tool "Pengguna tidak menjawab", dan agent diminta melanjutkan dengan asumsi yang disebutkan atau berhenti dan menjelaskan apa yang menghalangi.
- **Prompt sistem** mengarahkan agent untuk bertanya hanya bila jawabannya mengubah hasil, mengumpulkan pertanyaan dalam satu panggilan daripada satu per satu, dan tidak bertanya hal yang bisa ia cari sendiri di proyek.
- Agent yang memanggil `ask` lebih dari tiga kali dalam satu giliran diberi tahu untuk berhenti bertanya dan mengerjakan, seperti penjaga panggilan berulang yang sudah ada.

### Rancangan UI

Memakai sistem kartu yang sudah ada, dengan jenis baru `ask` di `QUESTIONS`, jadi tampilannya sama dengan kartu izin dan ikut ke notifikasi, Hyper Island, dan widget Izin menunggu (Draf 6).

**CLI** (`packages/cli/src/ui/cards.ts`):

```text
? Agent bertanya · 1 dari 3                                  Kunci
  Backup kunci API ikut atau tidak?

  › Tidak pernah              ✦ disarankan
    Paling aman; kunci dimasukkan ulang setelah pulih
    Ikut, terenkripsi
    Perlu passphrase saat pulih
    Tulis sendiri…

  ↑↓ pilih · Enter jawab · ← → pertanyaan lain · Esc batal
```

- Satu pertanyaan per layar bila lebih dari satu, dengan `1 dari 3` dan `←` `→` untuk berpindah; ringkasan semua jawaban sebelum dikirim.
- `multiple`: Spasi mencentang (`[x]`), Enter mengirim.
- Warna peran yang sama dengan kartu izin: judul `warn` (menunggu), pilihan aktif `accent`, keterangan `dim`.

**APK** (`app/lib/bagian/isi_dok.dart`, `KartuTanya`):

- Kartu dengan warna `kartuTanya` dan judul `tanya`, sama seperti kartu izin.
- Lebih dari satu pertanyaan: penanda langkah kecil di atas (titik per pertanyaan), geser atau tombol Lanjut.
- Pilihan berupa baris yang bisa ditekan (`BarisMenu`), keterangan `redup`; `multiple` dengan centang.
- **Tulis sendiri** membuka kolom tulis di kartu itu.
- Notifikasi: "Agent bertanya: Backup kunci API ikut atau tidak?" dengan pilihan pertama sebagai tombol bila hanya ada satu pertanyaan dan paling banyak tiga pilihan; selebihnya membuka app.
- Mode rahasia (kunci app menyala): notifikasi hanya "Agent bertanya", tanpa isi.

### Riwayat

- Pertanyaan dan jawabannya tercatat di riwayat chat sebagai satu blok ("Agent bertanya" → jawaban), terlihat saat chat dibuka di perangkat lain, dilanjutkan, atau diekspor (`/export`).
- Jawaban dari perangkat mana pun berlaku; perangkat lain menutup kartunya, seperti kartu izin.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/cli/src/agent/tools.ts` | Tool `ask`, skema, dan batas 10 pertanyaan |
| `packages/cli/src/agent/engine.ts` | Menunggu jawaban lewat `host`, seperti `plan` (`engine.ts:199`), dan hasil tool |
| `packages/cli/src/agent/prompt.ts` | Kapan bertanya, dan perilaku di mode skrip |
| `packages/cli/src/ui/cards.ts` | Kartu CLI |
| `packages/server/src/kartu.ts`, `packages/server/src/tanya.ts` | Kartu untuk HP, seperti `plan` di `kartu.ts:150` |
| `packages/link/src/hp/pesan.ts` | Jenis `ask` di `QUESTIONS` |
| `app/lib/protokol/pesan.dart`, `app/lib/bagian/isi_dok.dart` | Membaca dan menggambar kartu, banyak langkah, pilih beberapa |
| `packages/cli/src/export.ts` | Pertanyaan dan jawaban ikut diekspor |
| `packages/cli/src/text.ts`, `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Batas pilihan per pertanyaan: 5, atau ikut dinaikkan.
- Apakah subagent boleh bertanya langsung ke pengguna, atau hanya agent utama.
- Pertanyaan yang tidak dijawab lama (misalnya 30 menit, HP tergeletak): tetap menunggu, atau dilanjutkan dengan pilihan yang disarankan.

### Uji yang perlu ada

- 1 dan 10 pertanyaan diterima; 11 ditolak dengan pesan ke agent.
- Jawaban dari CLI dan dari HP menghasilkan hasil tool yang sama, dan kartu di perangkat lain tertutup.
- Esc menghasilkan "tidak menjawab" dan giliran berlanjut, tidak macet.
- Mode Bypass tetap menampilkan kartu; mode skrip tidak menawarkan tool.
- `multiple` dan Tulis sendiri sampai ke agent apa adanya.
- Mode rahasia: notifikasi tanpa isi pertanyaan.
- Riwayat dan `/export` memuat pertanyaan beserta jawabannya.

## Draf 9 — Pesan terjadwal ke agent

**Sudah dikerjakan** di `griphub` 0.9.0 dan app 0.9.0. Yang tadinya belum diputuskan:

- Jadwal hanya dibuat pengguna, bukan agent.
- Hanya jalan dengan layanan server. `griphub schedule list` tetap bisa dibaca saat layanannya mati.
- Batas bawaan 10 kredit sekali jalan, atau 30 menit kerja di endpoint sendiri. Tercapainya batas dihitung sebagai gagal.
- Lewat dari 5 menit dianggap terlewat: yang sekali dijalankan begitu server hidup, yang rutin dilewati.
- Yang butuh izin menunggu tanpa batas waktu. Sejak `griphub` 0.13.0: yang rutin melewati langkah itu lalu melaporkannya, yang sekali menunggu paling lama 12 jam, dan yang menunggu tidak menahan jadwal lain.
- Sejak `griphub` 0.13.0 dan app 0.14.0 namanya Otomasi, dengan batas kredit sehari, 20 jalan terakhir, dan Jalankan sekarang.
- Sejak `griphub` 0.14.0 dan app 0.15.0: selang (paling rapat 5 menit), beberapa hari dan jam, perintah sebagai syarat, dan perintah saja tanpa agent. Belum ada: mencoba lagi sendiri setelah jaringan putus.
- Selagi app tertutup, Android membangunkannya sebentar setelah jadwalnya tiba. HP yang tidur bisa menundanya.

### Keadaan sekarang

Belum ada. Yang sudah ada dan bisa dipakai: layanan server yang selalu hidup (`griphub server jalan`, dijaga systemd atau `@reboot` di crontab, `packages/server/src/unit.ts`), dan antrean pesan (`/queue`).

### Kegunaan

- **Kirim nanti** (sekali): "lanjutkan setelah kuota reset jam 07.00", "mulai refactor ini jam 02.00".
- **Rutin**: tes dan perbaiki yang gagal setiap malam, cek dependency yang usang setiap Senin, ringkas commit kemarin setiap pagi.
- **Pagi sudah ada hasil**: kerjaan berat jalan malam, paginya HP menampilkan ringkasan dan perubahan yang tinggal ditinjau.

### Bentuk

- Dikerjakan dua tahap: **kirim nanti** dulu, lalu **rutin**.
- Rutin memakai pilihan jadi: setiap hari, hari kerja, setiap minggu pada hari tertentu, ditambah jam. Tidak ada sintaks cron di UI. Waktu selalu WIB, sama seperti yang lain.
- Satu jadwal = satu pesan ke satu chat yang sudah ada, atau ke chat baru di folder tertentu (pilihan per jadwal). Rutin ke chat baru supaya konteks tidak menumpuk setiap hari.
- Jadwal disimpan di server (misalnya `~/.griphub-code/server/jadwal.json`), bukan di HP, jadi tetap jalan walau HP mati.

### Aturan karena tidak ada yang menjawab

- **Batas kredit wajib per jadwal.** Tercapai: agent berhenti, mengirim kabar, tidak menunggu saldo habis. Di endpoint khusus batasnya berupa jumlah giliran atau lama kerja.
- **Izin**: jadwal memakai mode Tanya atau mode yang lebih ketat. Pilihan per jadwal: hanya baca dan tes, atau daftar izin khusus jadwal itu. Butuh izin lain: agent berhenti di titik itu, notifikasi dikirim, kerjaan menunggu sampai dijawab.
- **Bypass** untuk jadwal harus dinyalakan per jadwal, dengan peringatan, dan tidak pernah ikut dari setelan chat.
- **Pertanyaan agent** (`ask`, Draf 8): menunggu seperti biasa sambil memberi kabar, atau pilihan per jadwal untuk memakai pilihan yang disarankan setelah batas waktu.
- **Bentrok**: chat yang sedang jalan tidak disela; pesan jadwal masuk antrean.
- **Server mati saat jadwal tiba**: kirim nanti dijalankan sekali begitu server hidup; rutin dilewati sampai jadwal berikutnya. Bisa diubah per jadwal.
- **Perubahan**: hasil jadwal tidak di-commit otomatis. Pilihan per jadwal: biarkan sebagai perubahan yang belum di-commit, atau kerjakan di cabang `jadwal/<nama>-<tanggal>`. Undo dan tinjau berlaku seperti biasa.
- Jadwal yang gagal tiga kali berturut-turut dijeda sendiri dan pengguna diberi tahu.

### Rancangan UI

**APK**:

- Tahan tombol kirim → **Kirim nanti…**: pilihan cepat (1 jam lagi, nanti malam 22.00, besok pagi 07.00, setelah kuota pulih bila diketahui) dan pilih tanggal-jam.
- Info chat → **Jadwal**: daftar jadwal chat itu, masing-masing dengan berikutnya kapan, batas kredit, mode izin, dan sakelar jeda.
- Pengaturan → **Jadwal**: semua jadwal di server itu.
- Pesan terjadwal tampil di chat sebagai baris kabar ("Dikirim terjadwal · 02.00"), dengan warna `redup` dan ikon jam.

**CLI**:

- `/schedule` di chat: membuat jadwal dari pesan berikutnya, dengan kartu pilihan yang sama.
- `griphub schedule list | add | pause | resume | remove`, ditambah `--json`.
- Footer giliran menyebut bahwa giliran itu terjadwal.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/server/src/` (modul baru, misalnya `jadwal.ts`) | Simpanan, penghitung waktu, mengirim pesan ke antrean chat |
| `packages/server/src/chat.ts` | Menjalankan pesan terjadwal dengan batas dan mode milik jadwal |
| `packages/cli/src/agent/engine.ts` | Batas kredit dan mode izin per giliran |
| `packages/cli/src/terminal.ts`, `packages/cli/src/ui/commands.ts` | `griphub schedule` dan `/schedule` |
| `packages/link/src/hp/pesan.ts` | Pesan protokol jadwal untuk HP |
| `app/lib/bagian/kolom.dart`, `app/lib/layar/info_chat.dart`, `app/lib/layar/pengaturan.dart` | Kirim nanti, daftar jadwal |
| `packages/cli/src/text.ts`, `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Jadwal boleh dibuat oleh agent sendiri ("ingatkan aku besok"), atau hanya oleh pengguna.
- Jadwal ikut terminal tanpa layanan server (`griphub` biasa), atau hanya dengan layanan.
- Batas kredit bawaan untuk jadwal baru.

### Uji yang perlu ada

- Kirim nanti berjalan tepat sekali, juga bila server mati saat jadwal tiba lalu hidup lagi.
- Rutin yang terlewat saat server mati tidak dijalankan berulang saat server hidup.
- Batas kredit tercapai: giliran berhenti dan kabar terkirim.
- Butuh izin di luar daftar: kerjaan menunggu, tidak lolos, tidak gagal diam-diam.
- Chat yang sedang jalan tidak disela; pesan jadwal masuk antrean.
- Batas hari WIB dan perpindahan tanggal benar.
- Tiga kegagalan berturut-turut menjeda jadwal.

## Draf 10 — Notifikasi pengingat

Pengingat yang jarang dan relevan: setiap notifikasi berisi sesuatu yang bisa langsung dikerjakan. Pengingat yang hanya "ayo ngoding" tidak dibuat, karena notifikasi yang mengganggu membuat pengguna mematikan semuanya, termasuk izin yang menunggu.

**Sudah dikerjakan** di `griphub` 0.10.0 dan app 0.10.0. Yang tadinya belum diputuskan:

- Angkanya 90 menit untuk sesi panjang, 2 hari untuk kerjaan terakhir, dan 30 hari untuk backup.
- Hanya di HP. CLI tidak menampilkan pengingat.
- Jam tenang punya jamnya sendiri, tidak mengikuti mode Jangan Ganggu.
- Pengingat buatan sendiri juga menunggu jam tenang selesai, dan app menyebutnya saat dibuat.
- Jadwal besar adalah yang batasnya dua kali bawaan atau lebih, atau yang jalan tanpa bertanya.
- "Menunggu agent" muncul setelah agent bekerja 10 menit, karena lamanya tidak bisa diperkirakan di awal.
- Selagi app dipakai, jeda sehat muncul sebagai kartu kecil dari Nempel, bukan notifikasi.
- Pengingat yang waktunya dipilih pengguna membangunkan HP dengan alarm tepat waktu (izin `USE_EXACT_ALARM`), karena alarm biasa boleh ditunda Android sampai satu jam. Yang lain menunggu HP bangun sendiri.

### Keadaan sekarang

Notifikasi dikirim app (`app/android/app/src/main/kotlin/id/griphub/code/Kabar.kt`) saat tersambung ke server atau selama ada kerjaan (`jagaKerja`): izin, pertanyaan, selesai, putus, dan Hyper Island. Belum ada pengingat yang berjalan sendiri, dan belum ada push dari server saat app tertutup.

### Pengingat kerja

| Pengingat | Kapan | Aksi |
|---|---|---|
| Belum ditinjau / belum di-commit | Perubahan agent lebih dari 1 hari belum ditinjau atau di-commit: "3 berkas di ghc belum di-commit sejak kemarin" | Tinjau · Nanti |
| Izin atau pertanyaan menunggu lama | Sekali, 30 menit setelah notifikasi pertama tidak dijawab | Buka · Tolak (izin saja) |
| Kuota pulih | Kuota atau batas harian yang tadi habis sudah pulih, dan ada chat yang berhenti karenanya: "Kuota pulih. Lanjutkan refactor auth?" | Lanjutkan · Nanti |
| Kredit menipis | Saldo tinggal untuk sekitar 5 giliran menurut rata-rata, atau batas harian 80% | Lihat kredit |
| Lanjutkan kerjaan terakhir | 2–3 hari tanpa giliran, sekali saja: "Terakhir kamu mengerjakan *grafik aktivitas* di ghc. Lanjut?" Sejalan dengan ikon lesu (Draf 7), tanpa streak dan tanpa nada menyalahkan | Lanjutkan · Jangan ingatkan |
| Rekap mingguan | Senin 08.00 WIB: giliran, berkas diubah, kredit, chat yang belum selesai | Lihat aktivitas |
| Hasil jadwal | Jadwal (Draf 9) selesai, berhenti karena batas, atau butuh izin; peringatan 10 menit sebelum jadwal besar | Tinjau · Buka |
| Pengingat buatan sendiri | "Ingatkan aku besok jam 9 cek PR", dibuat pengguna atau agent (dengan izin), memakai mesin jadwal Draf 9 | Buka chat · Tunda |

Kuota pulih dan kredit menipis tidak berlaku di endpoint khusus, kecuali penyedianya menyebut kuota (misalnya waktu reset dari kiro-gateway).

### Jeda sehat

Dipicu aktivitas ngoding yang nyata, bukan penghitung waktu biasa.

| Pengingat | Kapan |
|---|---|
| Sesi panjang | Sekitar 90 menit giliran terus-menerus tanpa jeda 15 menit: "Sudah 1,5 jam. Istirahat mata 5 menit?" |
| Menunggu agent | Agent mengerjakan tugas yang diperkirakan lebih dari 10 menit: "Agent masih jalan. Regangkan badan dulu, nanti dikabari kalau selesai." |
| Lewat tengah malam | Masih aktif setelah 00.00 WIB, sekali per malam: "Sudah lewat tengah malam. Mau jadwalkan sisanya untuk besok pagi?" dengan tombol yang membuat Kirim nanti (Draf 9) |

- Dibawakan Nempel (menguap, meregangkan badan), supaya nadanya ringan.
- Tanpa skor, streak, klaim medis, atau kalimat yang menghakimi.
- Datanya hanya waktu giliran yang sudah ada; tidak ada data kesehatan yang dikumpulkan atau dikirim.
- Paling banyak dua per hari, dan tidak muncul bila tidak ada giliran 15 menit terakhir.

### Keamanan dan perawatan

| Pengingat | Kapan |
|---|---|
| Rotasi kunci | Pemindai rahasia (`findSecrets`) menemukan kunci yang ditempel pengguna di chat: sekali, keesokan harinya, menyebut jenis kunci dan chatnya (tanpa isi kuncinya), dengan saran me-rotate di penyedianya |
| Backup | Belum ada cadangan 30 hari, dan ada chat baru sejak itu (Draf 3) |
| Server | Disk server di bawah 10%, atau layanan mati sendiri lebih dari tiga kali sehari, atau server putus lebih dari 1 jam |
| Versi baru | `griphub` atau app versi baru tersedia; sekali per versi |
| Biaya | Satu model memakan lebih dari separuh kredit minggu ini dan ada model dengan kemampuan setara yang jauh lebih murah menurut katalog; paling banyak sekali sebulan, dan hanya bila datanya cukup |

### Aturan bersama

- **Satu channel Android per jenis** (Pengingat kerja, Jeda sehat, Keamanan dan perawatan, Rekap mingguan), supaya bisa dimatikan sendiri-sendiri dari pengaturan HP.
- **Bawaan**: izin menunggu, hasil jadwal, rotasi kunci, dan server menyala; selebihnya mati dan dinyalakan di Pengaturan → Notifikasi.
- **Jam tenang** 22.00–07.00 WIB secara bawaan. Pengecualian hanya izin dan pertanyaan pada kerjaan yang sedang jalan.
- **Batas**: pengingat lunak paling banyak satu per hari (jeda sehat terpisah, paling banyak dua), dan tidak dikirim bila app dibuka dalam 30 menit terakhir.
- **Aksi** di setiap notifikasi: aksi utama, **Tunda 1 jam**, dan **Jangan ingatkan ini lagi** yang langsung mematikan jenis itu.
- **Mode rahasia**: tanpa judul chat, nama proyek, dan isi; cukup "GripHub Code punya pengingat".

### Rancangan notifikasi

- Ikon kecil siluet Nempel (satu warna), warna aksen `aksi` dari token app.
- Judul pendek yang menyebut hal konkret, isi `BigTextStyle` dengan proyek dan chat: "ghc · grafik aktivitas".
- Pengingat dari jenis yang sama dikelompokkan (`setGroup`) dengan ringkasan, tidak ditumpuk satu per satu.
- Menekan notifikasi membuka tempat yang tepat: chat, layar tinjau, kredit, atau Aktivitas, bukan beranda.

### Sumber dan pengiriman

- **Dihitung di HP** dari data terakhir yang diketahui, dengan `AlarmManager` yang tidak membangunkan HP: lanjutkan kerjaan, rekap, kuota pulih (bila waktu reset diketahui), jeda sehat, versi baru.
- **Butuh data server**: belum ditinjau, hasil jadwal, server, disk, rotasi kunci. Dikirim saat app tersambung atau selama `jagaKerja`. Tanpa push dari server, pengingat ini bisa telat; notifikasinya menyebut kapan kejadiannya, bukan "baru saja".
- Push dari server saat app tertutup (tanpa layanan pihak ketiga) dicatat sebagai pekerjaan terpisah.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/android/app/src/main/kotlin/id/griphub/code/Kabar.kt` | Channel per jenis, aksi, kelompok |
| Kotlin baru, misalnya `Pengingat.kt` | Alarm harian, jam tenang, batas per hari |
| `app/lib/keadaan/` (modul baru `pengingat.dart`) | Memutuskan pengingat dari data chat, kredit, dan aktivitas |
| `packages/server/src/` | Kabar untuk belum ditinjau, server, disk, rotasi kunci, hasil jadwal |
| `app/lib/layar/pengaturan.dart` | Pengaturan → Notifikasi per jenis, jam tenang |
| `app/lib/bahasa/teks.dart`, `res/values*/strings.xml` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Angka bawaan: 90 menit sesi panjang, 2–3 hari untuk lanjutkan, 30 hari untuk backup.
- Pengingat yang sama ikut muncul di CLI (misalnya satu baris saat `griphub` dibuka), atau hanya di HP.
- Jam tenang mengikuti mode Jangan Ganggu HP, atau jam sendiri.

### Uji yang perlu ada

- Jam tenang menahan semua pengingat kecuali izin pada kerjaan yang sedang jalan.
- Batas per hari tidak terlampaui, juga saat beberapa pemicu datang bersamaan.
- "Jangan ingatkan ini lagi" mematikan jenis itu dan tetap mati setelah app diperbarui.
- Mode rahasia: tidak ada judul chat, proyek, atau isi.
- Rotasi kunci tidak pernah memuat isi kunci.
- Jeda sehat tidak muncul bila tidak ada giliran 15 menit terakhir.
- Pengingat yang telat menyebut waktu kejadiannya.

## Draf 11 — Saran prompt lanjutan

Setelah agent selesai, kolom tulis menawarkan 1–3 langkah berikutnya: teks samar di CLI, chip di APK.

**Sudah dikerjakan** di `griphub` 0.11.0 dan app 0.11.0. Yang tadinya belum diputuskan:

- Paling banyak 3 saran, juga di HP sempit, karena cipnya bisa digeser.
- Urutannya: yang mendesak dari keadaan (tes gagal, coba lagi, lanjutkan), lalu dari model, lalu "Tinjau perubahan" dan "Commit".
- Setelan untuk semua tugas sampingan belum dikerjakan. Hanya saran lanjutan yang punya setelan.
- `Tab` mengisi kolom, dan `Tab` lagi sebelum diubah berganti ke saran berikutnya.
- Saran dari model yang diawali `/` atau `!` dibuang, supaya mengirimnya tidak pernah menjalankan perintah.
- Giliran dari pesan terjadwal tidak meminta saran.

Dibetulkan di `griphub` 0.19.2: sebagian model menulis sarannya sebagai panggilan tool bernama `next`. Panggilan itu, dan format tool yang bocor ke teks (DSML dan sejenisnya), sekarang dibaca sebagai saran, tanpa langkah gagal dan tanpa permintaan tambahan. Yang menyebut tool lain tidak dipotong.

### Keadaan sekarang

Placeholder kolom tulis selalu sama: "Lanjut apa lagi?" di APK (`app/lib/bahasa/teks.dart:106`) dan teks tetap dari `placeholder` di CLI (`packages/cli/src/ui/app.ts:202`). Belum ada saran.

Tugas sampingan (pesan commit, baca gambar) memakai model termurah yang sanggup lewat `cheapest()` (`packages/cli/src/agent/engine.ts:1629`) dan `side()` (`engine.ts:1603`, `engine.ts:1617`); belum ada setelan model per tugas.

### Asal saran

1. **Aturan dari keadaan** (gratis, selalu ada lebih dulu):
   - Tes gagal → "Perbaiki tes yang gagal".
   - Ada perubahan belum di-commit → "Tinjau perubahan", "Commit".
   - Rencana disetujui → "Kerjakan rencananya".
   - Giliran gagal karena kuota atau batas → "Coba lagi", "Kirim nanti setelah kuota pulih" (Draf 9).
   - Giliran dihentikan → "Lanjutkan".
2. **Dari model** (menurut setelan di bawah): saran yang paham isi pekerjaan, misalnya "Push draf ke main", "Rilis 0.5.3".

Tanpa panggilan model murah terpisah sebagai bawaan; hanya bila setelannya memilih model lain.

### Setelan model

Pengaturan → **Saran lanjutan**:

| Pilihan | Cara kerja | Biaya |
|---|---|---|
| **Model sesi** (bawaan) | Model yang baru menjawab menulis blok `<next>…</next>` di akhir jawabannya: paling banyak 3 baris, masing-masing satu kalimat perintah. Blok dibaca lalu dibuang dari teks yang tampil. Pada `auto`, model yang dipilih Router Pintar untuk giliran itu | Beberapa puluh token keluaran, tanpa permintaan tambahan |
| Termurah yang sanggup | Permintaan terpisah lewat `side()` dengan `purpose: "suggest"`, memakai `cheapest()` | Satu permintaan kecil per giliran |
| Model tertentu | Sama, dengan model pilihan pengguna | Menurut model itu |
| Mati | Hanya saran dari aturan | Tidak ada |

- **Bukan tool call.** Tool `suggest` di akhir jawaban membuat agent loop mengirim satu permintaan lagi setelah hasil tool, jadi biayanya bertambah satu permintaan setiap giliran. Blok di dalam teks jawaban tidak.
- Instruksi menulis `<next>` ada di prompt sistem dan hanya dikirim bila setelannya Model sesi.
- Blok yang rusak atau kosong diabaikan; saran dari aturan tetap tampil. Model yang tidak menulisnya juga tidak dianggap galat.
- Permintaan terpisah hanya mengirim pesan terakhir pengguna, jawaban akhir agent, dan ringkasan keadaan (tes, berkas berubah, mode), bukan seluruh chat. Datang 1–3 detik kemudian tanpa menahan kolom tulis. Biayanya tercatat dengan tujuan "saran", seperti "pesan commit" di rincian biaya.
- Di endpoint khusus semua pilihan tetap jalan; tagihannya di penyedia itu.

### Rancangan UI

**CLI** (`packages/cli/src/ui/editor.ts`):

```text
› Push draf ke main                                   Tab ⇥ 1/3
```

- Saran pertama tampil samar (`dim`) di kolom tulis yang kosong, seperti saran di fish shell.
- `Tab` atau `→` menerima saran ke kolom tulis; `Tab` lagi sebelum menerima berganti ke saran berikutnya; penunjuk `1/3` di kanan.
- Mengetik apa saja langsung menghapus saran. Enter pada kolom kosong tidak pernah mengirim saran.
- Saran dari model diberi `✦` (`accent`), dari aturan tanpa tanda.

**APK** (`app/lib/bagian/kolom.dart`):

- 2–3 chip di atas kolom tulis, gaya sama dengan pil model di bawahnya (`w.tombol`, teks `w.teks`, sudut sama), ikon `✦` untuk saran dari model.
- Menekan chip **mengisi** kolom tulis, tidak mengirim; kirim tetap lewat tombol. Tidak ada giliran berbayar karena salah pencet.
- Chip bisa digeser ke samping bila tidak muat; teks panjang dipotong dengan `…`, isinya utuh saat mengisi kolom.
- Muncul dengan pegas yang sama dengan bagian lain, hilang begitu mulai mengetik.

### Aturan

- **Tidak pernah terkirim otomatis**, di CLI maupun APK.
- Hilang saat mulai mengetik, membuka chat lain, atau giliran baru dimulai. Tidak disimpan di riwayat chat dan tidak ikut `/export`.
- Agent bertanya lewat kartu `ask` (Draf 8): saran tidak ditampilkan, supaya tidak dobel.
- Tidak ada di mode skrip.
- Saran yang berupa tindakan berisiko ("Hapus folder build") tetap melewati izin seperti biasa; menerimanya hanya mengisi teks.
- Saran dipindai pemindai rahasia sebelum tampil; yang berisi rahasia dibuang.
- Mode rahasia (kunci app): chip tidak tampil di notifikasi atau widget.

### Opsi: satu setelan untuk semua tugas sampingan

Pesan commit, ringkasan konteks, baca gambar, dan saran sama-sama tugas sampingan. Setelannya bisa disatukan menjadi Pengaturan → **Model untuk tugas sampingan**, satu baris per tugas:

| Tugas | Bawaan |
|---|---|
| Pesan commit | Termurah yang sanggup (seperti sekarang) |
| Ringkasan konteks | Seperti sekarang |
| Baca gambar | Termurah yang bisa melihat gambar (seperti sekarang) |
| Saran lanjutan | Model sesi |

Masing-masing bisa diisi model sesi, termurah yang sanggup, atau model tertentu. Lebih konsisten, tetapi cakupannya lebih besar; bisa dikerjakan setelah saran lanjutan jadi.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/cli/src/agent/prompt.ts` | Instruksi `<next>` saat setelannya Model sesi |
| `packages/cli/src/agent/engine.ts` | Membaca dan membuang blok `<next>`; saran dari aturan; `side()` dengan `purpose: "suggest"` |
| `packages/cli/src/agent/gateway.ts:17` | `Purpose` baru `"suggest"` |
| `packages/core/src/settings.ts` | Setelan saran (dan opsi tugas sampingan) |
| `packages/cli/src/ui/editor.ts`, `packages/cli/src/ui/app.ts` | Teks samar dan Tab |
| `packages/server/src/` dan `packages/link/src/hp/pesan.ts` | Mengirim saran ke HP |
| `app/lib/bagian/kolom.dart`, `app/lib/layar/pengaturan.dart` | Chip dan setelan |
| `packages/cli/src/text.ts`, `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |

### Yang belum diputuskan

- Jumlah saran: 3, atau 2 di HP sempit.
- Saran dari aturan dan dari model dicampur dalam satu urutan, atau aturan selalu lebih dulu.
- Opsi tugas sampingan dikerjakan bersama atau terpisah.

### Uji yang perlu ada

- Blok `<next>` tidak pernah tampil di jawaban, riwayat, atau `/export`.
- Blok rusak atau tidak ada: saran aturan tetap tampil, tidak ada galat.
- Model sesi tidak menambah permintaan ke router; pilihan lain menambah tepat satu, tercatat sebagai "saran".
- Enter pada kolom kosong tidak mengirim saran; menekan chip tidak mengirim.
- Mengetik menghapus saran; membuka chat lain tidak membawa saran chat sebelumnya.
- Saran tidak tampil saat kartu `ask` terbuka dan di mode skrip.
- Saran berisi rahasia dibuang.

## Draf 12 — Integrasi dan pratinjau web (Vercel, Cloudflare, Figma)

Sambungkan akun sekali, lalu hasil kerja agent bisa dilihat di HP sebagai website yang sudah jalan. Ditulis di `griphub` 0.13.0 dan app 0.14.0.

### Keadaan sekarang

- Server MCP ditambahkan sendiri dengan `griphub mcp add`. Klien MCP mendukung program lokal dan HTTP dengan header. Login OAuth belum didukung (`needsLogin` di `packages/cli/src/text-p2.ts`).
- Gambar di hasil tool sudah tampil di chat app (`DeretGambar`, gambar uji `45-gambar-agent.png`).
- Agent sudah bisa deploy lewat CLI dengan `bash`, tetapi tokennya diurus sendiri dan alamat pratinjaunya hanya berupa teks di jawaban.

### Yang mau ditambahkan

**Layar Integrasi** (di app dan `/settings`), satu kartu per layanan: sambungkan, uji, putuskan. Pengguna tidak perlu tahu mana yang MCP dan mana yang CLI.

| Layanan | Cara | Catatan |
|---|---|---|
| Vercel | CLI dengan access token | Server MCP-nya memakai OAuth, jadi tidak dipakai dulu |
| Cloudflare | MCP `https://mcp.cloudflare.com/mcp` dengan API token di header | Belum dicoba dengan griphub |
| Figma | REST API dengan personal access token, untuk mengambil gambar frame dan keterangannya | Server MCP jarak jauhnya dilaporkan hanya menerima klien yang terdaftar di katalog Figma |

**Kartu "Pratinjau siap"** di bawah jawaban setelah deploy berhasil: alamat, layanan, proyek, tombol **Buka** (browser HP), **Salin**, dan **Terbitkan** bila masih pratinjau.

### Aturan

- Token disimpan di server seperti kunci API (keychain atau berkas 0600). Tidak dikirim ke HP setelah disimpan, tidak masuk chat, log, cadangan tanpa `--with-keys`, atau environment perintah agent yang tidak memerlukannya.
- Deploy bawaannya pratinjau. Terbit ke produksi selalu ditanyakan dengan tombol tahan, di mode mana pun selain Bypass.
- Token diminta dengan izin sesempit mungkin. Tool `execute` Cloudflare bisa memanggil seluruh API akun, jadi kartu izinnya menampilkan kode yang akan dijalankan.
- Alamat pratinjau bisa dibuka siapa saja yang mengetahuinya, kecuali layanannya melindungi. Kartunya menyebut itu.
- Alamat di kartu hanya diambil dari keluaran tool deploy dan domain layanannya, bukan dari teks jawaban model.

### Urutan yang disarankan

1. Token dan kartu pratinjau untuk satu layanan (Vercel atau Cloudflare).
2. Layanan kedua.
3. Figma.
4. Login OAuth di klien MCP, kalau nanti mau menyambung server lain.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/core/src/` (modul baru, misalnya `integrasi.ts`) | Simpanan token dan daftar layanan |
| `packages/cli/src/agent/` | Alat deploy, penanda hasil pratinjau, izin terbit |
| `packages/server/src/`, `packages/link/src/hp/pesan.ts` | Pesan protokol integrasi dan kartu pratinjau |
| `app/lib/layar/` (baru `integrasi.dart`), `app/lib/bagian/barang.dart` | Layar dan kartu |

### Yang belum diputuskan

- Layanan pertama: Vercel atau Cloudflare.
- Token per server atau per proyek.
- Token diisi dari HP (lewat sambungan SSH) atau hanya dari terminal server.

### Uji yang perlu ada

- Token tidak muncul di chat, log, ekspor, maupun pesan ke HP.
- Terbit ke produksi selalu memunculkan kartu izin.
- Deploy gagal tidak menghasilkan kartu pratinjau.
- Alamat palsu di jawaban model tidak menjadi tombol **Buka**.
- Token salah atau dicabut memberi pesan yang menyebut layanannya.

## Draf 13 — Pasang APK dari chat

Untuk proyek Android: agent membangun APK, pengguna mengetuk **Pasang** di HP dan mencobanya.

### Keadaan sekarang

- Agent bisa membangun APK bila server punya alatnya.
- `file.read` hanya mengirim teks dan gambar. Berkas biner seperti APK dibalas `binary: true` (`packages/server/src/isi.ts`), jadi belum bisa diambil dari HP.

### Yang mau ditambahkan

- **Kartu APK** di bawah jawaban bila giliran itu menghasilkan APK: nama app, id paket, versi, ukuran, tombol **Unduh dan pasang**.
- Unduhan per potongan lewat sambungan SSH yang sudah ada, dengan kemajuan, bisa dilanjutkan setelah sinyal putus, dan dicocokkan sha256-nya.
- Pemasangan memakai pemasang bawaan Android, yang tetap meminta persetujuan. App tidak pernah memasang sendiri.

### Aturan

- Hanya berkas `.apk` di dalam folder proyek chat itu.
- Izin Android `REQUEST_INSTALL_PACKAGES` diminta saat pertama kali memasang, bukan saat app dibuka.
- Kartu menyebut bahwa APK ini buatan agent dan belum diperiksa siapa pun.
- APK yang tanda tangannya beda dari yang sudah terpasang ditolak Android. Pesannya menjelaskan bahwa app lama harus dihapus dulu, beserta datanya.
- Unduhan di data seluler ditanyakan dulu bila besar. Berkas di HP dihapus setelah dipasang atau sesudah tujuh hari.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/link/src/hp/pesan.ts`, `packages/server/src/isi.ts` | Pesan unduh berkas biner per potongan |
| `app/android/app/src/main/AndroidManifest.xml`, `Berkas.kt` | Izin dan memanggil pemasang |
| `app/lib/bagian/barang.dart`, `app/lib/hp.dart` | Kartu dan unduhan |

### Yang belum diputuskan

- Batas ukuran APK.
- Ikut menerima AAB (tidak bisa dipasang langsung) atau APK saja.
- griphub membantu menyiapkan Android SDK di server atau tidak. Ukurannya besar, dan dukungan server arm64 belum dicek.

### Uji yang perlu ada

- Berkas di luar proyek, dan yang bukan APK, ditolak.
- Unduhan yang terputus dilanjutkan, dan sha256 yang tidak cocok dibuang.
- Pemasang tidak pernah dibuka tanpa ketukan pengguna.
- Server lama: kartu tidak muncul, tanpa galat.

## Draf 14 — Lihat dan coret gambar lampiran di APK

Gambar di kolom tulis bisa dilihat penuh layar dan dicoret sebelum dikirim, misalnya melingkari bagian tangkapan layar yang salah.

**Sudah dikerjakan** di app 0.16.0. Yang tadinya belum diputuskan:

- Enam warna dan tiga ketebalan. Tebalnya mengikuti ukuran gambar, bukan perbesaran layar.
- Gambar di riwayat chat belum bisa dicoret. Potong, kotak, dan panah juga belum ada.
- Gerak kembali dan Batal bertanya dulu kalau sudah ada coretan. Di layar coret tidak ada geser turun untuk menutup, karena satu jari dipakai mencoret.

### Keadaan sekarang

- Seluruh thumbnail di draft adalah satu tombol hapus (`DeretFoto` di `app/lib/bagian/kolom.dart`). Mengetuk gambarnya menghapusnya, dan tanda ✕ hanya gambar. Lampiran berkas sama.
- Gambar tidak bisa dilihat lebih besar atau diedit sebelum dikirim. `LayarGambar` (`app/lib/layar/gambar.dart`) hanya untuk gambar yang diambil dari server.
- Sebagai pembanding, app Android OpenCode (`anomalyco/opencode-mobile`) membuka foto draft penuh layar, dan punya pena bebas 6 warna dengan urungkan (`feature/media/.../ImageDrawingEditor.kt`). Hasilnya ditambahkan sebagai salinan. Dibaca dari kodenya, belum dijalankan.

### Yang mau ditambahkan

- **Ketuk gambar:** penuh layar, bisa diperbesar, geser untuk pindah antar gambar draft.
- **✕ jadi tombol sendiri** untuk menghapus, dengan area sentuh 48 dp.
- **Coret:** pena bebas, beberapa warna, urungkan, dan zoom dengan dua jari.
- **Selesai:** gambar yang sudah dicoret **menggantikan** yang di draft, supaya tidak terkirim dua gambar tanpa sengaja.

### Aturan

- Hasilnya tetap JPEG dengan sisi paling panjang 2048, tanpa EXIF/lokasi, seperti lampiran lain.
- Coretan digambar pada ukuran piksel gambar, bukan ukuran layar, jadi letaknya tetap setelah diputar atau diperbesar.
- Keluar dengan coretan yang belum disimpan ditanyakan dulu.
- Tanpa plugin baru (`CustomPaint`), jadi batas APK 30 MB aman.

### Urutan yang disarankan

1. Ketuk untuk melihat dan tombol ✕ terpisah. Ini memperbaiki gambar yang terhapus tanpa sengaja.
2. Pena, warna, dan urungkan.
3. Potong, kotak, dan panah bila masih terasa perlu.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/lib/bagian/kolom.dart` | Pisahkan ketuk gambar dan tombol hapus |
| `app/lib/layar/gambar.dart` | Menampilkan berkas yang masih ada di HP |
| `app/lib/layar/` (baru `coret.dart`) | Editor coretan dan menyimpan hasilnya |
| `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris |
| `app/test/` | Uji layar dan gambar acuan |

### Yang belum diputuskan

- Jumlah warna.
- Coret juga untuk gambar di riwayat chat, lalu dilampirkan ke draft.

### Uji yang perlu ada

- Mengetuk gambar tidak menghapusnya; hanya ✕ yang menghapus.
- Gambar setelah dicoret menggantikan yang lama, dan jumlah lampiran tetap.
- Urungkan menghapus satu goresan.
- Keluar tanpa menyimpan tidak mengubah draft.
- Hasilnya paling besar 2048 di sisi panjang dan tanpa EXIF.

## Draf 15 — Dikte pesan di APK

Bicara, teksnya muncul di kolom tulis, periksa, lalu kirim. Berguna saat memberi arahan sambil berjalan.

### Keadaan sekarang

- App tidak punya tombol mikrofon dan tidak meminta izin mikrofon. Yang bisa dipakai sekarang hanya dikte bawaan keyboard.
- App Android OpenCode memakai `SpeechRecognizer` bawaan Android, mengutamakan pengenalan di HP (`DictationClient.kt` di `anomalyco/opencode-mobile`).

### Yang mau ditambahkan

- **Tombol mikrofon** di kolom tulis. Teks sementara tampil selagi bicara, dan ketuk lagi untuk berhenti.
- Hasilnya **mengisi** kolom tulis di posisi kursor, tidak menimpa dan tidak terkirim sendiri.
- Bahasa mengikuti bahasa app (Indonesia atau Inggris), bisa diganti di Pengaturan.

### Aturan

- Tanpa layanan suara berbayar dan tanpa API key.
- Pengenalan di HP dipakai bila ada. Kalau tidak, layanan bawaan HP bisa mengirim rekaman ke penyedianya; itu disebut saat pertama memakai.
- Rekaman tidak disimpan dan tidak dikirim ke server griphub.
- Izin mikrofon diminta saat tombol pertama kali ditekan.
- Rekaman berhenti saat app ditinggalkan.
- HP tanpa layanan pengenal suara: tombolnya tidak tampil.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `app/android/app/src/main/AndroidManifest.xml` | `RECORD_AUDIO` dan `<queries>` untuk layanan pengenal suara |
| Kotlin baru (misalnya `Dikte.kt`), `Jembatan.kt`, `app/lib/hp.dart` | Pengenal suara dan teks sementara |
| `app/lib/bagian/kolom.dart` | Tombol dan keadaan merekam |
| `app/lib/bahasa/teks.dart`, `docs/privasi.md` | Kalimat dan penjelasan privasi |

### Yang belum diputuskan

- Tahan untuk bicara, atau ketuk mulai dan ketuk berhenti.
- Seberapa baik istilah teknis campuran Indonesia-Inggris dikenali. Perlu dicoba di HP asli sebelum dikerjakan penuh.

### Uji yang perlu ada

- Hasil dikte tidak pernah terkirim sendiri.
- Teks yang sudah ada di kolom tidak hilang.
- Izin ditolak memberi pesan, bukan galat diam.
- Meninggalkan app menghentikan rekaman.

## Draf 16 — Media sesi

Satu layar berisi semua gambar, berkas, dan tautan dari satu chat, supaya tidak perlu menggulir riwayat.

**Sudah dikerjakan** di `griphub` 0.15.0 dan app 0.17.0. Yang tadinya belum diputuskan, atau berbeda dari draf ini:

- Keluaran panjang dan diagram tidak ikut: bukan berkas, dan sudah punya layarnya.
- Berkas yang diubah agent adalah yang lewat alat ubah dan tulis. Yang diubah perintah, misalnya formatter, ada di **Tinjau perubahan**.
- Tautan di dalam blok kode, yang menuju jaringan sendiri, dan yang memuat rahasia tidak didaftar.
- Lompat ke langkah yang sedang terlipat membuka pesanmu yang memulainya.

### Keadaan sekarang

- Gambar tampil di tempatnya di chat, baik dari pengguna maupun dari hasil tool. Tidak ada daftar gabungannya.
- App hanya memuat sebagian riwayat chat yang panjang (sisanya dimuat saat digulir ke atas), jadi daftarnya harus disusun server.

### Yang mau ditambahkan

- Menu chat **⋯ → Media**, dengan tiga tab: **Gambar**, **Berkas**, **Tautan**.
- Gambar berupa petak, dibuka penuh layar dan bisa digeser antar gambar.
- Berkas: yang dikirim pengguna dan yang diubah agent di chat itu.
- Ketuk lama satu butir: lompat ke pesan asalnya, salin, atau bagikan.

### Aturan

- Dimuat bertahap; gambar kecil dulu (`small` di pesan `image`).
- Berkas rahasia tidak bisa dibuka, sama seperti `file.read`.
- Kiriman yang sudah dihapus dari server (setelah tujuh hari) ditandai, bukan galat.
- Chat hasil ringkasan tetap menyertakan media lama selama masih ada di berkas chat.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/link/src/hp/pesan.ts`, `packages/server/src/chat.ts` | Pesan daftar media |
| `app/lib/layar/` (baru `media.dart`), `app/lib/layar/urus_chat.dart` | Layar dan menu |
| `app/lib/layar/gambar.dart` | Penampil penuh layar |

### Yang belum diputuskan

- Keluaran panjang dan diagram ikut ditampilkan atau tidak.

### Uji yang perlu ada

- Media dari bagian riwayat yang belum dimuat app ikut muncul.
- Lompat ke pesan asal membuka tempat yang benar.
- Server lama: menunya tidak muncul.

## Draf 17 — Pratinjau tautan

Tautan di bawah jawaban menunjukkan isinya dalam satu baris, misalnya judul PR dan statusnya.

**Sudah dikerjakan** di `griphub` 0.16.0 dan app 0.18.0. Yang tadinya belum diputuskan, atau berbeda dari draf ini:

- Menyala dari awal, hanya untuk GitHub. Situs lain, termasuk yang muncul di hasil pencarian, menunggu diketuk.
- Alamat GitHub disusun ulang di server, jadi query dan fragmen dari model tidak pernah terkirim.
- Paling banyak tiga baris; sisanya di balik **tautan lainnya** dan baru diambil setelah dibuka.
- Judulnya juga dipakai di tab **Tautan** di Media.

### Keadaan sekarang

- Tautan tampil sebagai teks yang bisa diketuk.
- Gambar dari situs lain baru dimuat setelah diketuk, supaya situs itu tidak tahu dibuka. Pratinjau tautan harus menjaga sikap yang sama.

### Yang mau ditambahkan

- Paling banyak tiga baris pratinjau di bawah jawaban, sisanya di balik **lainnya**.
- **GitHub** lebih dulu: PR, issue, commit, dan repo, dengan judul serta status Open, Merged, atau Closed.
- Tautan lain: judul halaman.
- Ketuk lama: salin atau bagikan.

### Aturan

- Yang mengambil **server**, bukan HP, dan hasilnya disimpan sementara.
- Bawaannya hanya GitHub dan alamat yang muncul di hasil pencarian atau disebut pengguna. Situs lain diambil setelah diketuk, karena model bisa menulis alamat yang membawa isi rahasia.
- Alamat yang memuat sesuatu yang mirip kunci tidak diambil.
- Alamat lokal dan jaringan privat ditolak, termasuk setelah pengalihan.
- Judul diperlakukan sebagai data, dipotong, dan tidak pernah dikirim ke model.
- Repo privat memakai `gh` di server bila sudah masuk; kalau tidak, tautannya tetap tampil biasa.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/server/src/` (baru, misalnya `tautan.ts`) | Mengambil judul dan status, dengan pagar alamat |
| `packages/link/src/hp/pesan.ts` | Pesan minta pratinjau |
| `app/lib/bagian/barang.dart`, `app/lib/layar/pengaturan.dart` | Baris pratinjau dan sakelar mati |

### Yang belum diputuskan

- Pratinjau menyala dari awal atau tidak.
- Situs selain GitHub ikut atau tidak di tahap pertama.

### Uji yang perlu ada

- Situs di luar daftar tidak diambil sebelum diketuk.
- Alamat privat, pengalihan ke alamat privat, dan alamat berisi kunci ditolak.
- Gagal mengambil tetap menampilkan tautan biasa.

## Draf 18 — Subagent yang bertahan

Subagent menyimpan percakapannya, jadi bisa dilanjutkan, bukan diulang dari awal.

**Sudah dikerjakan** di `griphub` 0.17.0 dan app 0.19.0:

- Percakapannya disimpan bersama chat, ikut dicadangkan, dan terhapus bersama chatnya. Cabang chat melanjutkan salinannya sendiri.
- Pesan ke subagent yang sedang bekerja, dan tugas susulan setelah selesai, dari `/agents` dan dari app.
- Agent bisa menaruh subagent baca saja di latar. Laporan yang datang berdekatan digabung menjadi satu giliran, dan batas 5 giliran otomatis tetap berlaku.
- Yang terputus saat prosesnya mati ditandai, dan jalan lagi hanya bila dilanjutkan.
- Tetap satu tingkat, 3 bersamaan, 30 menit, dan 10 kredit setiap kali bekerja.

**Sudah dikerjakan** di `griphub` 0.18.0 dan app 0.20.0:

- [Subagent buatan sendiri](subagent.md): peran, model, perintah, folder, dan batasnya di satu berkas Markdown, untuk semua proyek atau satu folder. Isinya hanya mempersempit izin chat.
- Peninjau bawaan yang memeriksa perubahan bila diminta, dan tugas langsung dari pengguna ke satu subagent.

**Sudah dikerjakan** di `griphub` 0.19.0 dan app 0.21.0:

- Agent mengusulkan otomasi lewat kartu, dan hanya pengguna yang menyalakannya, juga di mode Bypass.
- Otomasi bisa dikerjakan satu subagent bernama, dengan perintah, folder, dan batasnya sendiri.
- Sepuluh subagent bersamaan di folder yang sama. Berkas yang baru diubah subagent lain harus dibaca lagi sebelum ditulis ulang.
- Batas dinaikkan: 9.999 langkah agent, 1.000 langkah subagent, 60 menit untuk satu perintah, 5 kerja latar, 100 pencarian web, 100 pertanyaan, 30 giliran otomatis, 1.000 tool MCP tanpa batas waktu, dan 1 jam untuk perintah pemeriksa otomasi.
- Laporan subagent, lampiran dari HP, dan instruksi khusus tidak dibatasi lagi. Tanya saat giliran boros dan saat pesan sangat besar bisa dimatikan.

Dibetulkan di `griphub` 0.19.1 dan app 0.21.1: Bypass otomasi yang tertinggal di subagent latar, arahan subagent di kartu persetujuan, otomasi yang bisa beralih ke subagent lama, server MCP yang tidak menjawab, laporan latar yang hilang, dan `/undo` untuk tugas langsung.

Tidak dikerjakan: folder kerja terpisah untuk tiap subagent, karena beberapa subagent memang dipakai di folder yang sama.
