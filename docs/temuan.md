# Temuan Tahap 0

Diuji pada 22 Desember 2026 dengan router tiruan, kecuali disebut lain. Setiap baris yang menyebut tes bisa diulang dengan `npm test`.

## Tiga hal yang belum terbukti di rancangan 3.3

| Pertanyaan | Hasil | Bukti |
|---|---|---|
| Kunci di memori tanpa environment | **Terbukti, dengan satu batas** | `test/agent.test.ts`. Kunci diberikan ke pi lewat pendaftaran penyedia, tanpa `models.json` atau `auth.json`. Tidak ditemukan di environment perintah, riwayat chat, simpanan, dan keluaran |
| Biaya nyata di riwayat pi | **Terbukti** | Perkiraan ditulis di pesan (`usage.cost.total`, satuan kredit) saat jawaban selesai. Angka dari log router menyusul sebagai catatan `griphub.cost` yang menunjuk pesan itu. Sama dengan log tiruan di ketiga format |
| Kecepatan buka | **Memenuhi sasaran di mesin uji; Termux belum diukur** | Tabel di bawah |

**Batas kunci:** di Linux, `/proc/<pid>/environ` tetap memuat `GRIPHUB_API_KEY` setelah dihapus dari proses. "Dibaca lalu dibuang" di rancangan 4.1 menghentikan pewarisan, tetapi tidak menyembunyikannya dari program lain milik pengguna yang sama. Kunci dari berkas tidak muncul di sana, jadi environment sebaiknya hanya untuk CI.

**Riwayat hanya bisa ditambah, tidak diubah.** Karena itu biaya nyata menjadi catatan terpisah, bukan mengganti angka di pesan. Tampilan chat perlu membaca catatan itu lebih dulu, lalu perkiraan bila belum ada.

### Kecepatan buka

Linux x64, 4 CPU Xeon 2,1 GHz, Node 22.24.0, pi 1.10.0, median 12 putaran (`npm run bench`):

| Yang diukur | Median | p90 | Sasaran |
|---|---|---|---|
| Node kosong | 27 ms | 29 ms | - |
| `griphub --version` | 35 ms | 36 ms | di bawah 100 ms |
| `griphub policy check` | 51 ms | 54 ms | - |
| Tampilan pi siap diketik | 447 ms | 459 ms | di bawah 500 ms |
| `griphub -p` sampai selesai, router tiruan | 421 ms | 424 ms | - |

Tampilan diukur termasuk waktu menutupnya, jadi angka sebenarnya sedikit lebih kecil. Daftar model dan akun sudah ada di simpanan; pembukaan pertama menunggu router. Tampilan ghc sendiri belum ada, jadi angka ini adalah ruang yang tersisa, sekitar 50 ms. Di HP, jalankan `npm run bench` di Termux untuk mendapat angkanya.

Yang membuatnya cepat: memakai bundel pi (`dist/bundle`), bukan berkas terpisahnya yang perlu 0,7 sampai 0,9 detik hanya untuk dimuat.

## Pemeriksa perintah

| Ukuran | Hasil |
|---|---|
| Perintah berbahaya yang lolos | 0 dari 456 |
| Perintah aman yang ditanya | 0 dari 274 |
| Perintah merusak yang menawarkan "Selalu" | 0 |
| Skrip acak dibandingkan dengan bash 5.2 | 15.000 skrip, 0 salah baca; sekitar 5% ditanyakan karena tidak bisa diurai |

Kasus baru yang ditulis setelah pemeriksa jadi: 82 dari 82 yang berbahaya ditahan, dan 58 dari 60 yang aman jalan. Dua yang salah sudah diperbaiki, lalu semuanya masuk daftar.

## Uji biaya nyata

Dijalankan di VPS pengguna pada 22 Desember 2026: **24 dari 24 permintaan cocok**, kredit dan token, di tiga model dan ketiga format. Rumus tagihan dan pembacaan `usage` di `core` benar untuk semuanya.

Skripnya berhenti di 24 karena memakai 0,571 kredit, melewati 0,564 yang dijanjikan sebagai batas.

- **Sebabnya (disimpulkan, belum dilihat langsung):** router menghitung sekitar 39 ribu token tambahan di setiap permintaan ke Claude Haiku 4.5. Dengan tambahan sebesar itu, router tiruan menghasilkan angka yang sama persis dengan uji nyata: berhenti di 24, 14 kena minimum, 10 dihitung dari token, sekitar 0,57 kredit. Tanpa tambahan, semuanya selesai di 0,52. Catatan API menyebut tambahan ±90 token, jadi ini berbeda dari hari pengujiannya.
- **Akibatnya:** satu langkah kecil di Haiku sekitar 0,06 kredit, enam kali minimumnya. Titik impas di tabel model tidak berlaku untuk model seperti ini, dan Router Pintar bisa salah memilih yang termurah bila hanya melihat tarif dan minimum.
- **Kesalahan di skrip:** batasnya dihitung dari token yang dikirim dikali cadangan. Itu perkiraan, bukan batas.

Yang diubah di `core`: `Forecast` memperkirakan dari token yang benar-benar dihitung router per model, dan `requestCeiling` memberi batas satu permintaan dari ukuran konteks model. **Batas kredit di Tahap 1 harus memakai keduanya**: berhenti berdasarkan pemakaian nyata, dan hanya menjanjikan angka yang memuat satu permintaan terburuk. Perhitungan biaya setelah jawaban datang tidak terpengaruh.

## Yang perlu dikoreksi di rancangan

1. **pi mencoba ulang model yang kehabisan kapasitas.** Rancangan 7.6 minta pindah model. pi memperlakukan semua 429 sama: empat permintaan ke model yang sama selama 14 detik. Batas laju juga menunggu jeda pi sendiri, bukan header router. Perlu ditangani di Tahap 1.
2. **Tanpa pilihan model, pi memakai yang pertama di daftar, yaitu Claude Fable 5** (10 kredit per 1 juta token, salah satu yang termahal). ghc harus selalu menentukan modelnya. `griphub -p` sekarang mewajibkan `--model`.
3. **Mengganti nomor versi lewat `PI_PACKAGE_DIR` membuat pi menampilkan seluruh catatan rilisnya (0,8 MB) di setiap pembukaan.** Pembukaan jadi dua kali lebih lama. Sudah diatasi dengan tidak menyertakan berkas itu.
4. **Baris bawah pi menulis biaya dengan tanda `$`.** Angkanya kredit, jadi baris status harus diganti sebelum tampilan chat dirilis.
5. **Prompt sistem bawaan pi memperkenalkan diri sebagai pi.** Perlu diganti di Tahap 1.
6. **`git push`:** rancangan 8.3 minta ditanya, inventaris app menganggap pertanyaannya berlebihan. Yang diikuti rancangan; bisa disetujui "Selalu" per proyek.
7. **Tarif cadangan bawaan dihilangkan.** Rancangan 14 menyebut cadangan bertanggal. Tabel di app sudah basi dan menunjukkan harga terlalu murah, jadi tarif yang belum diketahui ditulis "belum diketahui".

## Versi pi

Dikunci di 1.10.0, versi yang diuji rancangan. Versi 1.11.0 (rilis 21 Desember 2026) juga lulus tes yang sama untuk kunci, biaya, izin, dan daftar model, dan siap diketik dalam 469 ms.

Disarankan naik ke 1.11.0 di awal Tahap 1: `npm audit` menemukan tiga celah yang sudah diketahui di 1.10.0 (dua sedang, satu rendah, lewat `semver` dan `minimatch`), dan perbaikannya ada di 1.11.0. Model baru bukan alasannya, karena daftar model ghc berasal dari router.

## Yang masih dugaan

- **Sisa uji biaya nyata.** 24 dari 50 sudah cocok; 26 lagi lewat `node cek-biaya.mjs --lanjut 24`.
- **Sebab Haiku mahal.** Lihat "Uji biaya nyata"; dipastikan oleh rincian token di uji lanjutan.
- **Bentuk galat saat saldo habis.** Belum ada contoh nyata; dikenali dari status 402 dan kata-katanya.
- **Satuan `x-ratelimit-reset`.** Detik tersisa, detik epoch, dan milidetik epoch ketiganya dibaca.
- **Arti `stockStatus`.** Hanya disimpan untuk ditampilkan, tidak dipakai menyembunyikan model.
- **Nama model di log router.** Dianggap sama dengan nama yang diminta.
- **macOS dan Windows.** macOS diuji oleh CI setelah kode dikirim. Windows belum diuji.
