# Temuan Tahap 0

Diuji pada 22 Desember 2026 dengan router tiruan, kecuali bagian "Uji biaya nyata". Setiap baris yang menyebut tes bisa diulang dengan `npm test`.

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

Tes di macOS menemukan satu celah yang tidak terlihat di Linux: `cat /etc/shadow` lolos, karena `/etc` di sana adalah tautan ke `/private/etc`. Sudah ditutup, bersama letak rahasia khas macOS.

## Uji biaya nyata

Dijalankan di VPS pengguna pada 22 Desember 2026, dalam dua bagian (24 lalu 26 permintaan). **50 dari 50 cocok dengan log router, kredit dan token.** Syarat biaya Tahap 0 terpenuhi.

| Model | Format | Cocok | Kena minimum | Dihitung dari token |
|---|---|---|---|---|
| `gpt-5.6-luna` | Responses | 26 dari 26 | 23 | 3 |
| `deepseek-v4.1-flash` | Chat Completions | 18 dari 18 | 16 | 2 |
| `claude-haiku-4.5` | Messages | 6 dari 6 | 0 | 6 |

Pembagian minimum dan token per model diturunkan dari susunan permintaannya; jumlah totalnya (39 dan 11) tercetak di hasil. Uji ini memakai jawaban tanpa streaming dan akun tanpa diskon tier. Streaming dan diskon baru diuji dengan router tiruan.

Yang dibuktikan adalah perhitungan **setelah** jawaban datang. Perkiraan **sebelum** dikirim adalah masalah lain, seperti di bawah.

### Haiku 4.5 ditagih jauh di atas yang dikirim

| Permintaan | Token dikirim | Token dihitung router |
|---|---|---|
| Kecil, 4 kali | sekitar 40 | 20.704 sampai 20.710 |
| Besar, yang pertama atau kedua | sekitar 8.600 | sekitar 107.200 |
| Besar, satunya lagi | sekitar 8.600 | sekitar 64.000 (dihitung balik dari kreditnya) |

Dua permintaan besar itu isinya sama persis. GPT-5.6 Luna dan DeepSeek V4.1 Flash tidak begini: selisihnya paling banyak 20 token.

Enam permintaan Haiku memakai 0,381 kredit. Satu permintaan kecil sekitar 0,031 kredit, tiga kali minimumnya. Catatan API mencatat tambahan sekitar 90 token untuk model Claude, jadi keadaannya berubah atau berbeda tiap permintaan.

**Belum bisa dijelaskan:**

- Dari mana 20,7 ribu token di permintaan kecil. Mungkin instruksi yang disisipkan router atau penyedianya.
- Kenapa permintaan besar bertambah lebih banyak lagi. Angkanya pas dengan 20,7 ribu ditambah isi permintaan yang dihitung 5 kali dan 10 kali (5,00 dan 10,01). Itu hanya pola dari dua permintaan, bukan sebab yang terbukti.
- Apakah model Claude lain juga begini. **Tidak satu pun diuji.**

Dugaan awal, 39 ribu token tetap di setiap permintaan, ternyata salah. Rata-ratanya kebetulan cocok dengan hasil bagian pertama.

Cara memeriksanya: lihat baris Haiku di log portal, atau tanyakan ke pengelola router kenapa `inputTokens` jauh di atas isi permintaan.

### Artinya untuk Tahap 1

1. **Batas kredit** berhenti berdasarkan pemakaian nyata setelah setiap jawaban. Angka yang dijanjikan ke pengguna harus memuat satu permintaan terburuk (`requestCeiling`, dari ukuran konteks model). Perkiraan dikali cadangan tidak cukup: skrip pertama menjanjikan paling banyak 0,564 kredit dan memakai 0,571.
2. **Router Pintar** harus membandingkan biaya nyata per model dari log, bukan hanya tarif dan minimum. Menurut tarif, Haiku setara dengan Luna untuk langkah kecil; nyatanya tiga kali lebih mahal, dan lebih buruk lagi untuk konteks besar.
3. **`Forecast` belum cukup untuk konteks besar.** Tambahannya dianggap tetap per permintaan, sedangkan di Haiku ikut membesar bersama isinya. Perlu belajar dari beberapa ukuran, atau menandai model yang hitungannya tidak wajar.
4. **Peringatan ke pengguna** saat token yang dihitung router jauh di atas yang dikirim. Tanpa itu, saldo habis tanpa sebab yang terlihat.
5. **Titik impas** di tabel model tidak berlaku untuk model seperti ini.

## Uji pembanding nyata

Dijalankan di VPS pengguna pada 23 Desember 2026 (WIB) dengan `banding.mjs` dan versi 0.2.0-uji.1. Enam tugas kecil, masing-masing sekali dengan Router Pintar dan sekali dengan `gpt-6-sol`. **Router Pintar 24% lebih murah, dan keduanya lulus 6 dari 6.** Uji ini memakai 1,33 kredit.

| Tugas | Router Pintar | Kredit | `gpt-6-sol` | Lebih murah |
|---|---|---|---|---|
| Cari letak kode | `deepseek-v4.1-flash` | 0,03 | 0,02 | model tetap |
| Perbaiki halaman | `gpt-6.1-terra` | 0,09 | 0,0964 | Router Pintar |
| Tambah fungsi | `gpt-6.1-terra` | 0,11 | 0,1413 | Router Pintar |
| Baca CSV | `gpt-6.1-terra` | 0,09 | 0,2334 | Router Pintar |
| Rapikan kode kembar | `gpt-6.1-sol` | 0,1463 | 0,1283 | model tetap |
| Cari penyebab balapan | `gpt-6.3-astra` | 0,1069 | 0,1344 | Router Pintar |
| **Jumlah** | | **0,5732** | **0,7538** | |

Batas bukti ini:

- **Setiap tugas hanya sekali per pihak.** Jumlah permintaan model berubah di setiap percobaan, jadi 24% bukan angka tetap.
- **Sebagian besar hematnya dari satu tugas.** Tanpa Baca CSV selisihnya 0,4832 banding 0,5204, sekitar 7%.
- **Router Pintar lebih mahal di dua tugas.** Di pertanyaan ringan, model yang lebih murah memakai tiga permintaan sedangkan model tetap dua, dan semuanya kena minimum.
- Pembandingnya satu model, dan tugasnya kecil. Pekerjaan panjang belum dibandingkan.

### Perintah yang ditolak

Delapan dari 12 percobaan selesai dengan catatan ada tindakan yang ditolak: empat tugas yang proyeknya tidak punya tes, di kedua pihak. Hasil waktu itu tidak mencatat perintahnya, jadi sebabnya dicari dengan router tiruan. Ada dua:

1. **Penolakan yang keliru.** `node --test 2>&1 | tail` ditolak walaupun `node --test` diizinkan. Menggabung galat ke keluaran, atau membuangnya ke `/dev/null`, tidak mengubah perintahnya. Sekarang keduanya mengikuti izin perintah aslinya. Yang menulis ke tempat lain tetap ditolak.
2. **Agent tidak diberi tahu batasnya.** Ia baru tahu setelah mencoba, misalnya `node -e` untuk memeriksa hasilnya sendiri, dan setiap percobaan yang ditolak ikut dibayar. Sekarang perintah yang boleh disebut sejak awal, dan disebut lagi saat ada yang ditolak.

`node -e`, menjalankan skrip, menghapus, dan memasang tetap ditolak di mode skrip. Berapa kredit yang terhemat belum diketahui: itu bergantung pada model asli. Mulai 0.2.0-uji.2, `banding.mjs` menuliskan perintah yang ditolak.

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

- **Sebab tagihan Haiku 4.5, dan keadaan model Claude lain.** Lihat "Uji biaya nyata".
- **Bentuk galat saat saldo habis.** Belum ada contoh nyata; dikenali dari status 402 dan kata-katanya.
- **Satuan `x-ratelimit-reset`.** Detik tersisa, detik epoch, dan milidetik epoch ketiganya dibaca.
- **Arti `stockStatus`.** Hanya disimpan untuk ditampilkan, tidak dipakai menyembunyikan model.
- **Windows.** Belum diuji. Linux dan macOS diuji oleh CI. Di macOS, perbandingan dengan bash asli dilewati karena bash bawaannya versi 3.2.
