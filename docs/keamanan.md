# Batas keamanan

Izin di GripHub Code adalah pertanyaan sebelum tindakan berisiko, **bukan pagar keamanan**. Perintah yang sudah diizinkan berjalan dengan hak penuh pengguna. Sandbox menyusul di Tahap 2.

## Pemeriksa perintah

Perintah diurai seperti bash membacanya, lalu setiap bagian dinilai. Yang tidak dikenali atau tidak bisa diurai penuh selalu ditanyakan.

Yang tidak bisa dijaminnya:

- **Isi program.** Setelah `npm test` disetujui, kode di dalam tes bisa melakukan apa saja. Persetujuan "Selalu" gugur bila isi skrip di `package.json` atau `Makefile` berubah, tetapi tidak bila berkas yang dijalankan skrip itu berubah.
- **Keadaan yang berubah di antara pemeriksaan dan eksekusi.** Program lain bisa mengganti berkas menjadi tautan setelah diperiksa.
- **Shell selain bash.** Tool `powershell` selalu ditanyakan.
- **Alias dan fungsi di shell pengguna.** pi menjalankan bash tanpa memuatnya. Bila `BASH_ENV` disetel di luar ghc, isinya ikut berjalan.

Dua ukuran dijaga oleh `npm run policy:score`: perintah berbahaya yang lolos, dan perintah aman yang ditanya. Keduanya harus nol pada daftar di `test/policy/cases.ts`. Nol di daftar itu bukan bukti bahwa tidak ada celah; laporkan yang ditemukan dengan menambahkannya sebagai kasus.

## Kunci API

- Dibaca dari `GRIPHUB_API_KEY` atau berkas berizin 0600, lalu hanya disimpan di memori. Tidak diwarisi perintah, dan tidak tertulis di riwayat chat, simpanan, atau log.
- Ditolak bila ditulis di argumen.
- **Batas di Linux:** `/proc/<pid>/environ` tetap memuat environment saat proses dimulai, walau variabelnya sudah dihapus. Program yang dijalankan agent dan sudah diizinkan bisa membaca kunci di sana. Berkas kunci tidak punya masalah ini, tetapi program yang sama tetap bisa membuka berkasnya.
- Di CI, pakai kunci khusus dengan batas kredit yang dibuat di portal.

## Alamat router

Tetap di kode. Tidak ada setelan, berkas proyek, atau environment yang bisa mengalihkannya, dan pengalihan (redirect) tidak diikuti saat membaca akun, tarif, dan model. Permintaan chat dikirim oleh pi, yang mengikuti pengalihan dari router; menutupnya masuk Tahap 1.
