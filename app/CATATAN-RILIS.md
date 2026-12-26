App Android untuk GripHub Code. Chat berjalan di servermu, dan dibuka dari HP lewat SSH.

**Yang baru di 0.2.0**

- **Notifikasi** saat agent menunggu izin, selesai, atau gagal. Yang ringan bisa dijawab langsung dari sana.
- **Gambar dan berkas** bisa dikirim dari galeri, kamera, papan klip, atau app lain. Gambar yang dibaca agent tampil di chat.
- **Tombol salin** di blok kode dan di bawah jawaban, dan menu tekan lama untuk memilih, mengutip, atau fork.
- **Urus chat**: hapus, arsipkan, ganti nama, sematkan, bisukan, cari, saring per folder, ekspor, dan muat ulang.
- **Perintah garis miring** seperti di terminal, saran berkas dengan `@`, dan `!perintah` setelah dinyalakan di server.
- **Undo dan git**: kembali ke sebelum satu pesan, membatalkan satu berkas, dan menyimpan ke git.
- **Layar model** dengan tarif, konteks, kecepatan, urutan, dan favorit. Batas kredit bisa diatur per hari dan per chat.
- **Beberapa server**, kunci app, detail langkah, pintasan ikon, dan widget.
- **Markdown** lebih lengkap: tabel, kutipan, catatan kaki, rumus, dan diagram Mermaid.

**Cara memasang**

1. Pasang `griphub-code.apk`. Perlu Android 7.0 ke atas dengan prosesor arm64. Kalau sudah punya versi sebelumnya, pasang di atasnya: chat dan sambungannya tetap ada.
2. Di server, jalankan `griphub update`. Tanpa itu app tetap jalan, tetapi sebagian fitur baru menunggu.
3. Baru pertama kali: jalankan `griphub server` dan `griphub hp` di server, pindai kodenya dari app, samakan empat katanya, lalu setujui di server.

APK sebelum 24 Desember 2026 memakai kunci lain, jadi harus dihapus dulu.

`griphub-code.apk.sha256` berisi jumlah pemeriksa berkasnya.
