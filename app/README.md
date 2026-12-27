# App GripHub Code

App Android yang membuka chat di server lewat SSH. HP disambungkan dengan `griphub hp`; kerjanya tetap di server.

Halaman ini untuk yang mengerjakan app. Cara memakainya ada di [panduan app](../docs/app.md).

## Menjalankan

Flutter 3.50.4, sama dengan yang dipakai CI. Layanan server dibangun dulu dari akar repo dengan `npm ci --ignore-scripts` dan `npm run build`.

```
flutter pub get
flutter analyze
flutter test                      # butuh Node, sshd, dan sqlite3 di komputer
flutter test --update-goldens test/layar_test.dart
```

Tes yang memakai server menyalakan `test/fixtures/panggung-app.ts`: layanan sungguhan, sshd sungguhan, dan router tiruan. Tidak ada kredit yang terpakai.

## Susunan

| Folder | Isi |
| --- | --- |
| `lib/protokol` | Pesan, diperiksa dengan contoh yang sama seperti `packages/link/src/hp` |
| `lib/sambungan` | SSH, sambung ulang, dan pairing. Berjalan di isolate; `jalur_ssh.dart` satu-satunya yang mengenal dartssh2 |
| `lib/data` | SQLite: salinan chat dan kotak keluar |
| `lib/keadaan` | Pesan menjadi keadaan, lalu menjadi barang yang digambar |
| `lib/bagian`, `lib/layar`, `lib/rupa` | Tampilan. Data bentuk Nempel di `lib/rupa/nempel_bentuk.dart` dibuat `npm run nempel` dari [`nempel/bentuk.json`](../nempel/bentuk.json) |
| `lib/bahasa` | Semua teks, Indonesia dan Inggris |
| `android/.../id/griphub/code` | Kunci di chip, kamera, kabar jaringan, tautan, notifikasi, widget, galeri, dan berkas |
| `test` | Tes per layar dan alur. `test/emas` berisi gambar acuan setiap layar, dan empat di antaranya tampil di README |
| `integration_test`, `ci` | Uji di emulator, kunci tanda tangan, dan pemeriksaan sebelum rilis |

## Yang berbeda dari rencana

- Pesan diurai di isolate, tetapi dimasukkan ke keadaan di jalur gambar. Menyalin seluruh keadaan antar isolate lebih mahal daripada menghitungnya.
- Pemindai kode memakai kamera sendiri dan ZXing, tanpa layanan Google. Kode juga bisa ditempel.
- Teks dua bahasa ada di satu berkas bertipe, `lib/bahasa/teks.dart`, bukan `.arb`.
- Baris `chat` dan `keluar` menyimpan isi pesannya sebagai JSON, jadi kolom baru dari server tidak mengubah tabel.
- Pesan di kotak keluar dihapus setelah dibaca agent atau dikembalikan, bukan setelah diterima server.
- Di belakang, sambungan dijaga layanan di depan Android (`PenjagaKerja`) selama ada chat yang bekerja, supaya notifikasi izin, selesai, dan gagal tiba tanpa Google. Kalau tidak ada yang bekerja, sambungannya diputus setelah 60 detik.
- Beberapa server hidup bersamaan. Yang pertama memakai `griphub.db`, yang lain `griphub-<id>.db`, jadi data dari versi 0.1.0 dipakai apa adanya.
- Yang butuh griphub baru di server dikenali dari `can` di sapaan server. Kalau belum ada, app menyebut `griphub update`, dan tulisannya tidak hilang. `test/server_lama_test.dart` menjalankannya melawan griphub sebelum 0.2.0.
- Rumus dan diagram Mermaid digambar sendiri (`bagian/rumus.dart`, `bagian/diagram.dart`): alur, keadaan, dan urutan. Yang tidak dikenali tetap tampil sebagai kode.
- Hyper Island (`keadaan/pulau.dart`, `Pulau.kt`) memakai kunci `miui.focus.*` pada notifikasi yang sama. Frame Nempel dan `PulauGambar.kt` dibuat `npm run nempel`. Supaya APK tetap kecil (batasnya 30 MB), kartunya memakai huruf sistem dan gerak naik-turun dibuat dengan menggeser gambar.
- Dikte diserahkan ke papan ketik HP.
- Perintah garis miring memakai nama yang sama dengan CLI dan membuka layar yang sudah ada. `/review`, `/explain`, `/fix`, dan `/init` dikirim sebagai pesan biasa. Tulisan seperti `/etc/hosts` tidak dianggap perintah.
- Gambar dari keyboard dibaca dari alamat `content://`-nya, lalu dari isi yang ikut diserahkan: Flutter mencabut izin alamat itu begitu isinya diteruskan. Di emulator dicoba dengan papan ketik kecil di `ci/papan`, yang tidak ikut ke APK.
- Gambar yang dikirim dibuat ulang jadi JPEG paling besar 2048 piksel: lokasi dan data kameranya tidak ikut. Diunggah sebelum pesannya, dan menunggu di kotak keluar saat sinyal putus.
- Kunci app (mati dari awal) memakai kunci layar HP dan mengunci lagi setelah 30 detik ditinggalkan. Kalau kunci layar HP dihapus, kunci app ikut mati, supaya app tidak terkunci selamanya.
- Undo dan simpan ke git selalu menampilkan berkasnya dulu. Kalau berkasnya berubah sebelum disetujui, server menolak dan daftarnya diambil lagi. Menyimpan ke git tidak pernah mendorong ke luar.
- Gambar dari internet di dalam jawaban baru dimuat setelah ditekan. Alamatnya ditulis agent, dan membukanya memberi tahu situs itu bahwa ada yang membaca.
- Muat ulang chat meminta isinya dengan `after` yang tidak dikenal server. Server lalu mengirim `reset` lebih dulu, jadi salinan lama baru dibuang saat yang baru mulai datang.

## Rilis

`app/ci/kunci.sh` membuat kunci tanda tangan, sekali saja, oleh pemilik repo. Tag `app-v<versi>` menjalankan semua tes, membangun APK, dan menyiapkan draf di GitHub Releases. Pemilik repo yang menerbitkannya.

Sebelum menandai: naikkan `version` di `pubspec.yaml` dan perbarui [CATATAN-RILIS.md](CATATAN-RILIS.md). Isinya menjadi catatan di GitHub Releases dan tampil di layar "Yang baru" di app. Kalau fiturnya butuh `griphub` yang lebih baru, terbitkan paket itu ke `main` lebih dulu.

Catatan galat yang disalin dari HP dibaca dengan `flutter symbolize` dan artefak `simbol` dari build yang sama.
