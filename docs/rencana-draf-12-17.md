# Rencana pengerjaan Draf 12–17

Ditulis 30 Desember 2026 dari kode `griphub` 0.14.0 dan app 0.15.0. Isi fiturnya ada di [nextupdate.md](nextupdate.md); halaman ini urutan kerja, keputusan, dan cara membuktikannya. **Status: desainnya disetujui 30 Desember 2026. Tahap A dan B selesai di app 0.16.0, Tahap C di `griphub` 0.15.0 dan app 0.17.0, dan Tahap D di `griphub` 0.16.0 dan app 0.18.0.**

**Isi:** [Aturan main](#aturan-main) · [Temuan](#temuan-yang-mengubah-draf) · [Urutan](#urutan) · [Tahap A–G](#tahap-a--lihat-gambar-lampiran-draf-14) · [Keputusan](#keputusan-yang-perlu-disetujui) · [Risiko](#risiko)

## Aturan main

1. Desain disetujui dulu di Figma, baru kodenya ditulis. Desain yang berubah saat dikerjakan ditanyakan lagi.
2. Satu tahap satu PR, berurutan. Tahap berikutnya dimulai setelah CI tahap ini hijau.
3. App baru dengan server lama, dan sebaliknya, tetap jalan. Setiap kemampuan server baru punya nama di `SERVER_CAN` (`packages/link/src/hp/versi.ts`), dan app menyembunyikan yang tidak ada. `HP_VERSION` tetap 1.
4. Bentuk layar tetap tiga lapis: kepala, isi, dok (`app/lib/bagian/kerangka.dart`). Warna, huruf, dan ikon dari `app/lib/rupa/`. Tanpa plugin Flutter baru.
5. Setiap tahap memuat: kalimat Indonesia dan Inggris, uji, gambar acuan gelap dan terang, `docs/app.md` beserta `docs/app.en.md`, dan "Yang baru".

## Temuan yang mengubah draf

| Draf | Yang ditemukan | Akibatnya |
|---|---|---|
| 14 | `AsalGambar.jalur` sudah bisa menunjuk berkas di HP, dan `LayarGambar` sudah memakainya | Penampil penuh layar tidak perlu ditulis ulang |
| 14 | `Hp.gambarDariIsi` sudah mengubah gambar menjadi JPEG, paling besar 2048, tanpa EXIF | Hasil coretan cukup dilewatkan ke sana. Tidak ada kode Kotlin baru |
| 16 | `chat.older` hanya berjalan mundur per halaman | "Lompat ke pesan" memuat halaman lama sampai pesannya ketemu, dengan tanda memuat |
| 17 | `checkUrl` dan `fetchPage` (`packages/core/src/web.ts`) sudah menolak alamat privat, alamat berisi rahasia, dan memeriksa setiap pengalihan | Dipakai ulang, tidak menulis pagar kedua |
| 13 | Nama app dan id paket ada di manifes biner APK. Gradle juga menulis `output-metadata.json` di samping hasilnya | Sebelum diunduh: dari `output-metadata.json` bila ada, kalau tidak nama berkasnya saja. Setelah diunduh: dibaca Android |
| 13 | App tidak boleh melihat daftar app lain di Android 11 ke atas | Tanda tangan yang berbeda diketahui dari jawaban `PackageInstaller`, bukan diperiksa sebelumnya |
| 12 | Menurut dokumentasi Vercel, deploy **pertama** sebuah proyek baru selalu ke produksi | "Bawaannya pratinjau" tidak berlaku untuk deploy pertama. Kasus itu memakai kartu tahan, sama seperti terbit |
| 12 | `vercel` dan `wrangler` sudah dikenal pemeriksa perintah sebagai `publish` dan selalu ditanyakan | Tool deploy yang baru memakai kelas izin yang sama |
| 12 | Vercel MCP hanya menerima klien yang disetujui; Figma MCP hanya OAuth; Cloudflare MCP menerima API token sebagai bearer | Sesuai draf. Token Cloudflare yang dibatasi per alamat IP tidak didukung, dan ini disebut di layarnya |

Perilaku Vercel dan Figma di atas dibaca dari hasil pencarian, belum dicoba. Keduanya diuji di awal Tahap G sebelum kodenya ditulis.

## Urutan

| Tahap | Isi | Yang disentuh | Ukuran | Versi |
|---|---|---|---|---|
| A | Lihat gambar lampiran, ✕ terpisah (14) | App | Kecil | app 0.16.0, selesai |
| B | Coret gambar (14) | App | Sedang | app 0.16.0, selesai |
| C | Media sesi (16) | Server, app | Sedang | griphub 0.15.0, app 0.17.0, selesai |
| D | Pratinjau tautan GitHub (17) | Server, app | Sedang | griphub 0.16.0, app 0.18.0, selesai |
| E | Pasang APK dari chat (13) | Server, app, Android | Besar | griphub 0.18.0, app 0.20.0 |
| F | Dikte (15) | App, Android | Sedang | app 0.21.0 |
| G | Integrasi Vercel, lalu Cloudflare dan Figma (12) | Core, CLI, server, app | Paling besar | griphub 0.19.0, app 0.22.0 |

A lebih dulu karena memperbaiki gambar yang terhapus tanpa sengaja. G terakhir karena menyimpan token akun dan bisa menerbitkan ke produksi.

## Tahap A — Lihat gambar lampiran (Draf 14)

1. `DeretFoto` (`app/lib/bagian/kolom.dart`): ketukan di gambar membuka penampil, dan ✕ menjadi tombol sendiri. Thumbnail 84, area sentuh ✕ 48 x 48 yang menjorok 8 ke luar sudut, jadi sisa gambarnya tetap mudah diketuk.
2. `LayarGambarDraft` (baru) berisi **Hapus** dan **Coret**. Penampilnya dipakai bersama `LayarGambar` lewat `app/lib/bagian/penampil.dart`; untuk gambar chat tombolnya tetap **Simpan** dan **Bagikan**.
3. Lampiran berkas: ✕ juga terpisah. Mengetuk berkasnya tidak melakukan apa-apa, dan tidak menghapus.

**Uji:** ketuk gambar tidak mengubah lampiran; ✕ menghapus yang benar; hapus dari penampil pindah ke gambar berikutnya, dan menutup layar bila habis; label pembaca layar untuk keduanya.

## Tahap B — Coret (Draf 14)

1. `app/lib/layar/coret.dart` (baru): `CustomPaint` di atas gambar. Goresan disimpan dalam piksel gambar. Satu jari mencoret, dua jari memperbesar dan menggeser.
2. Dok: enam warna, tiga ketebalan, **Batal**, dan **Selesai**. Urungkan dan ulangi di kepala.
3. **Selesai** menggambar ulang pada ukuran aslinya, melewatkannya ke `gambarDariIsi`, lalu mengganti gambar di urutan yang sama.
4. Keluar dengan goresan yang belum disimpan bertanya dulu, juga lewat tombol kembali HP.

**Uji:** letak goresan setelah diperbesar dan setelah layar diputar; urungkan satu per satu; jumlah dan urutan lampiran tetap; hasil paling besar 2048; gagal menyimpan tidak menghilangkan gambar asli.

## Tahap C — Media sesi (Draf 16)

1. Protokol: `media` dengan `kind` (`image`, `file`, `link`), `after`, dan `limit`. Kemampuan `media`. Jawabannya memakai kunci yang sama dengan pesan `image` (`e` atau `call`, dan `i`).
2. Server: `packages/server/src/media.ts` (baru) membaca cabang aktif, termasuk bagian sebelum ringkasan. Berkas dari `sent()` dan dari tool `edit` serta `write`. Tautan dari teks jawaban dan pesan, tanpa yang berisi rahasia.
3. App: `app/lib/layar/media.dart` (baru). Tab di dok, supaya terjangkau ibu jari. Gambar memakai `PemuatGambar` ukuran kecil.
4. Ketuk lama: lompat ke pesan, salin, atau bagikan.

**Uji:** media di bagian yang belum dimuat app ikut muncul; lompat ke entri yang jauh; berkas rahasia tidak bisa dibuka; kiriman yang sudah dihapus ditandai; server lama tidak menampilkan menunya.

## Tahap D — Pratinjau tautan (Draf 17)

1. Server: `packages/server/src/pratinjau.ts` (baru; `tautan.ts` sudah dipakai di `link/hp`). Alamat GitHub dibentuk ulang dari pemilik, repo, jenis, dan nomor. Query dan fragmen dibuang, jadi model tidak bisa menitipkan isi di alamatnya.
2. Mengambil lewat `gh api` bila `gh` sudah masuk, kalau tidak lewat API publik. Simpanan 10 menit untuk yang masih terbuka dan sehari untuk yang sudah selesai, karena API publik dibatasi per jam.
3. Situs lain hanya setelah diketuk, lewat `fetchPage`, dan hanya judulnya, paling panjang 200 huruf.
4. App: paling banyak tiga baris di bawah jawaban, sisanya di balik **lainnya**. Sakelar di Pengaturan.

**Uji:** alamat privat, pengalihan ke alamat privat, dan alamat berisi kunci ditolak; situs lain tidak dihubungi sebelum diketuk; judul tidak pernah masuk ke pesan model; gagal menyisakan tautan biasa; tinggi baris tetap, jadi chat tidak bergeser.

## Tahap E — Pasang APK (Draf 13)

1. Server menemukan `.apk` di folder proyek yang berubah selama giliran itu, lalu mencatatnya di ringkasan giliran seperti `written`. Alamatnya diperiksa dengan `realpath`.
2. Protokol: `apk.info` (ukuran, sha256, nama, versi) dan `apk.piece` (dari, panjang). Kemampuan `apk`. Berkas yang berubah selama diunduh dibatalkan karena sha256-nya tidak cocok lagi.
3. App: unduhan ke berkas sementara, dilanjutkan dari potongan terakhir. Data seluler ditanyakan di atas 20 MB.
4. Android: `REQUEST_INSTALL_PACKAGES` dan `PackageInstaller` di `Pasang.kt` (baru). Persetujuannya selalu milik Android.

**Uji:** berkas di luar proyek, symlink keluar, dan yang bukan APK ditolak; putus lalu lanjut; sha256 yang tidak cocok dibuang; pemasang tidak dibuka tanpa ketukan; pemasangan dicoba di emulator CI.

## Tahap F — Dikte (Draf 15)

0. **Uji kecil di HP asli lebih dulu:** sepuluh kalimat campuran, misalnya "tambah endpoint retur di controller". Kalau hasilnya tidak terpakai, tahap ini dihentikan dan dilaporkan.
1. `Dikte.kt` (baru): `SpeechRecognizer`, mengutamakan pengenalan di HP (Android 12 ke atas). Tanpa layanan pengenal, tombolnya tidak tampil.
2. Ketuk untuk mulai dan ketuk untuk berhenti. Hasil sementara tampil redup di posisi kursor.
3. Izin mikrofon diminta saat pertama ditekan. Rekaman berhenti saat app ditinggalkan.

**Uji:** tidak pernah terkirim sendiri; tulisan yang sudah ada tetap; izin ditolak memberi pesan; `docs/privasi.md` menyebut ke mana suaranya.

## Tahap G — Integrasi (Draf 12)

0. **Uji kecil:** deploy pertama dan kedua di Vercel dengan token, dan bentuk keluarannya.
1. **G1, Vercel.** `packages/core/src/integrasi.ts` (baru) menyimpan token 0600 seperti `credentials.ts`. Tool `deploy` dijalankan griphub sendiri, jadi token tidak masuk ke environment `bash` milik agent. Token dikirim lewat environment, bukan argumen.
2. Kartu **Pratinjau siap** hanya dari keluaran tool itu, dengan domain yang diperiksa. Alamat di jawaban model tidak pernah menjadi tombol.
3. Terbit ke produksi, dan deploy pertama proyek baru, selalu memakai tombol tahan, kecuali di mode Bypass.
4. **G2, Cloudflare:** deploy pratinjau dengan cara yang sama, dan MCP dengan token di header. Kartu izin `execute` menampilkan kodenya.
5. **G3, Figma:** REST dengan token akses pribadi, hanya membaca.

**Uji:** token tidak ada di chat, log, ekspor, cadangan tanpa `--with-keys`, dan pesan ke HP; deploy gagal tanpa kartu; alamat palsu tidak menjadi tombol; token salah menyebut layanannya.

## Keputusan yang perlu disetujui

Yang dipakai di desain, kecuali kamu memilih yang lain:

| Draf | Pertanyaan | Usulan | Alasannya |
|---|---|---|---|
| 14 | Jumlah warna | Enam: merah, kuning, hijau, biru, putih, hitam | Terbaca di gambar gelap dan terang, muat satu baris |
| 14 | Coret gambar di riwayat | Belum | Menunggu Tahap B terbukti dipakai |
| 16 | Diagram dan keluaran panjang | Tidak ikut | Bukan berkas, dan sudah punya layarnya |
| 17 | Menyala dari awal | Ya, GitHub saja | Alamatnya dibentuk ulang, jadi risikonya kecil |
| 17 | Situs lain | Setelah diketuk | Sama dengan gambar dari internet sekarang |
| 13 | Batas ukuran | 150 MB | Cukup untuk APK debug Flutter |
| 13 | AAB | Tidak | Tidak bisa dipasang langsung |
| 13 | Menyiapkan Android SDK | Tidak | Ukurannya besar, dan arm64 belum dicek |
| 15 | Tahan atau ketuk | Ketuk | Tangan bebas untuk kalimat panjang |
| 12 | Layanan pertama | Vercel | Satu perintah menghasilkan alamatnya |
| 12 | Token | Per server | Sama dengan kunci API sekarang |
| 12 | Token diisi dari | HP dan terminal | Sambungannya SSH, dan token tidak pernah dikirim balik |

## Risiko

| Risiko | Yang dilakukan |
|---|---|
| PR #10, #13, dan #14 belum masuk `main`, dan tahap ini bertumpuk di atasnya | Cabang kerjanya dimulai dari `searxng-dan-perbaikan-notifikasi` dan sudah memuat isi #13 dan #14 |
| PR #13 mengubah `chat.dart` dan `isi_dok.dart`, yang juga disentuh Tahap A dan C | Isi #13 sudah ditarik ke cabang kerja sebelum Tahap A |
| Google Play membatasi app dengan `REQUEST_INSTALL_PACKAGES` | App ini dibagikan lewat GitHub. Kalau nanti masuk Play, fitur ini perlu dipisah |
| Token bocor lewat keluaran CLI | Keluaran disaring `findSecrets` dan token yang dikenal sebelum masuk chat |
