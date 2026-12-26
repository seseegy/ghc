# App GripHub Code

App Android yang membuka chat di server lewat SSH. Server menjalankannya dari `griphub hp`; kerjanya tetap di server.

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
| `lib/bagian`, `lib/layar`, `lib/rupa` | Tampilan |
| `android/.../id/griphub/code` | Kunci di chip, kamera, kabar jaringan, tautan |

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
- Dikte diserahkan ke papan ketik HP.
- Perintah garis miring memakai nama yang sama dengan CLI dan membuka layar yang sudah ada. `/review`, `/explain`, `/fix`, dan `/init` dikirim sebagai pesan biasa. Tulisan seperti `/etc/hosts` tidak dianggap perintah.
- Gambar yang dikirim dibuat ulang jadi JPEG paling besar 2048 piksel: lokasi dan data kameranya tidak ikut. Diunggah sebelum pesannya, dan menunggu di kotak keluar saat sinyal putus.
- Kunci app (mati dari awal) memakai kunci layar HP dan mengunci lagi setelah 30 detik ditinggalkan. Kalau kunci layar HP dihapus, kunci app ikut mati, supaya app tidak terkunci selamanya.
- Undo dan simpan ke git selalu menampilkan berkasnya dulu. Kalau berkasnya berubah sebelum disetujui, server menolak dan daftarnya diambil lagi. Menyimpan ke git tidak pernah mendorong ke luar.
- Gambar dari internet di dalam jawaban baru dimuat setelah ditekan. Alamatnya ditulis agent, dan membukanya memberi tahu situs itu bahwa ada yang membaca.
- Muat ulang chat meminta isinya dengan `after` yang tidak dikenal server. Server lalu mengirim `reset` lebih dulu, jadi salinan lama baru dibuang saat yang baru mulai datang.

## Rilis

`app/ci/kunci.sh` membuat kunci tanda tangan, sekali saja, oleh pemilik repo. Tag `app-v<versi>` menjalankan semua tes, membangun APK, dan menyiapkan draf di GitHub Releases. Pemilik repo yang menerbitkannya.

Catatan galat yang disalin dari HP dibaca dengan `flutter symbolize` dan artefak `simbol` dari build yang sama.
