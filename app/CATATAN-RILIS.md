App Android untuk GripHub Code. Chat berjalan di servermu, dan dibuka dari HP lewat SSH.

**Yang baru di 0.21.1**

- Tugas yang kamu berikan langsung ke subagent bisa **diurungkan**: tekan lama laporannya, atau pakai /undo.
- **Server MCP yang tidak menjawab** di otomasi dikabarkan ke HP. Langkahnya dilewati setelah 1 jam, dan jadwal berikutnya tetap jalan.
- Kartu persetujuan folder menampilkan **arahan lengkap** setiap subagent.
- Perlu `griphub` 0.19.1 di server.

**Yang baru di 0.21.0**

- **Agent bisa mengusulkan otomasi.** Minta di chat, lalu nyalakan dari kartunya. Tanpa ketukanmu tidak ada yang jalan, juga di mode Bypass.
- Otomasi bisa **dikerjakan subagent buatanmu**. Pilih di **Dikerjakan oleh** saat mengaturnya.
- **Lampiran tidak dibatasi lagi** jumlah dan ukurannya. Yang besar menampilkan persen terkirim, dan melanjutkan dari tempatnya bila sambungan putus.
- **Tanya saat giliran boros** bisa dimatikan di layar kredit.
- Perlu `griphub` 0.19.0 di server.

**Yang baru di 0.20.0**

- **Subagent buatan sendiri**: beri peran, model, perintah, folder, dan batasnya sekali, lalu agent utama memakainya saat cocok. Isinya hanya bisa mempersempit izin chat.
- **Peninjau** memeriksa perubahan yang belum di-commit bila kamu minta. Ia hanya membaca.
- Setiap subagent bisa kamu beri tugas langsung, tanpa lewat agent utama.
- Perlu `griphub` 0.18.0 di server.

**Yang baru di 0.19.0**

- Subagent bisa **diberi pesan selagi bekerja**, dan diberi **tugas susulan** setelah selesai. Ia masih ingat yang sudah dibacanya.
- Subagent yang terputus saat server mati ditandai, dengan tombol **Lanjutkan**. Tidak ada yang diulang sendiri.
- Laporan subagent di latar tampil dalam satu kartu. Ketuk barisnya untuk membuka isinya.
- Perlu `griphub` 0.17.0 di server.

**Yang baru di 0.18.0**

- Tautan GitHub di jawaban tampil dengan **judul dan statusnya**: Open, Draft, Merged, atau Closed. Yang mengambil server, bukan HP.
- Situs lain baru diambil judulnya setelah kamu mengetuknya. Tekan lama untuk menyalin atau membagikan alamatnya.
- Bisa dimatikan di **Pengaturan > Pratinjau tautan**. Perlu `griphub` 0.16.0 di server.

**Yang baru di 0.17.0**

- **Media** di menu chat: semua gambar, berkas, dan tautan dari satu chat, juga yang ada di riwayat yang belum dimuat HP.
- Tekan lama satu butir untuk **lompat ke pesannya**, membagikan, menyimpan, atau menyalin alamatnya.
- Perlu `griphub` 0.15.0 di server.

**Yang baru di 0.16.0**

- Gambar di kolom tulis dibuka sebesar layar saat diketuk. Sebelumnya mengetuknya langsung menghapusnya; sekarang hanya tanda silang di sudutnya yang menghapus.
- **Coret** gambar sebelum dikirim: enam warna, tiga ketebalan, urungkan dan ulangi, dan dua jari untuk memperbesar.
- Hasilnya mengganti gambar di pesanmu, bukan menambah satu lagi, dan tetap tanpa lokasi.

**Yang baru di 0.15.0**

- Otomasi dengan **Selang** (paling rapat 5 menit), dan **Pilih hari** untuk beberapa hari dan jam sekaligus.
- **Hanya bila**: satu perintah dijalankan dulu tanpa agent, dan agent hanya dibangunkan bila hasilnya sesuai. Pengecekannya tidak memakai kredit.
- **Perintah saja**: tanpa agent dan tanpa kredit, dengan kabar bila gagal, bila berubah, atau setiap selesai.
- Perintahnya disetujui sekali. Skrip yang berubah menghentikan otomasinya sampai disetujui lagi.
- Perlu `griphub` 0.14.0 di server.

**Yang baru di 0.14.0**

- Pesan terjadwal bernama **Otomasi**, dengan 20 jalan terakhir, **Jalankan sekarang**, dan batas kredit sehari.
- Yang rutin tidak lagi macet saat butuh izin: langkahnya dilewati, sisanya selesai, dan yang dilewati bisa diizinkan untuk jalan berikutnya.
- Perlu `griphub` 0.13.0 di server.

**Yang baru di 0.13.1**

- Notifikasi kerjaan yang selesai bertulisan "Selesai" di layar kunci, layar yang selalu menyala, Hyper Island, dan saat kunci app nyala. Sebelumnya teksnya "Ada kerjaan yang berhenti", padahal gambarnya centang. Yang gagal atau terputus bertulisan "Berhenti sebelum selesai".
- Jadwal yang gagal atau mencapai batasnya selagi app tertutup dikabarkan gagal, beserta sebabnya. Sebelumnya bisa dikabarkan selesai.
- Balasan dari notifikasi yang tidak sampai ke server: notifikasinya tetap ada sampai chatnya dibuka, dan tulisannya menunggu di kolom tulis.
- Pertanyaan agent, chat yang menunggu giliran, jawaban yang sedang dikirim, dan widget yang sedang disegarkan punya teksnya sendiri di notifikasi.
- Contoh Hyper Island di Pengaturan sekarang juga memutar keadaan gagal.

**Yang baru di 0.13.0**

- Notifikasi "Mengirim…" tidak lagi tertahan karena pesan lama yang chatnya tidak pernah jadi dibuat. Tulisan yang tidak bisa dikirim kembali ke kolom tulis di beranda, tidak dibuang.
- Pesan yang ditulis setelah pesan pembuka ditarik atau ditolak sekarang memulai chatnya sendiri.
- **Bantuan** dua kali lebih lengkap: contoh alur kerja, semua perintah, empat mode izin, subagent dan tes, ingatan dan skill, pencarian web, pindah dari OpenCode, endpoint sendiri, keamanan, pembaruan, dan pertanyaan umum.

**Yang baru di 0.12.0**

- **Ikon ikut suasana**: Nempel di ikon app menjadi Semangat (ada giliran hari ini), Lesu (kemarin), Ngantuk (2 sampai 6 hari lalu), atau Pingsan (7 hari atau lebih). Mati dari awal; nyalakan di Pengaturan > Ikon ikut suasana.
- Berganti sekitar tiga menit setelah app ditinggalkan, tidak selagi agent bekerja, dan paling banyak sekali memburuk dan sekali pulih dalam sehari. Harinya menurut WIB, sama dengan grafik aktivitas.
- Ikon yang sudah ada di layar utama tidak berpindah saat app diperbarui. Tanpa izin Android baru.

**Yang baru di 0.11.0**

- **Saran lanjutan**: setelah agent selesai, paling banyak tiga pesan berikutnya ditawarkan di atas kolom tulis, dari keadaan chat (tes gagal, perubahan yang belum di-commit, giliran yang dihentikan) dan dari model. Mengetuknya hanya mengisi kolom; tidak ada yang terkirim sendiri. Perlu `griphub` 0.11.0 di server.
- Ditulis model sesi di akhir jawabannya, tanpa permintaan tambahan. Bisa diganti ke model lain atau dimatikan di Pengaturan > Saran lanjutan.
- Tidak masuk riwayat, ekspor, notifikasi, atau widget, dan yang memuat rahasia dibuang.

**Yang baru di 0.10.0**

- **Pengingat** yang selalu tentang satu hal yang bisa dikerjakan: izin yang 30 menit belum dijawab, jadwal besar yang akan mulai, kunci yang kamu tempel di chat, dan masalah server menyala dari awal. Kuota pulih, kredit menipis, perubahan yang belum di-commit, kerjaan terakhir, backup, versi baru, jeda sehat, dan rekap Senin bisa dinyalakan di Pengaturan > Notifikasi. Perlu `griphub` 0.10.0 di server.
- **Ingatkan aku** di menu chat, atau minta ke agent lalu setujui kartunya. Tidak memulai agent dan tidak memakai kredit.
- **Jam tenang** 22.00 sampai 07.00 WIB, batas per hari, dan tombol Tunda 1 jam serta Jangan ingatkan ini lagi di setiap pengingat.
- Dihitung di HP tanpa layanan pihak ketiga. Dengan kunci app, pengingat tidak menyebut judul, proyek, atau isi, dan isi kunci tidak pernah disebut.
- Izin Android baru: alarm tepat waktu, hanya untuk pengingat yang waktunya kamu pilih. Tanpa itu Android boleh menundanya sampai satu jam.

**Yang baru di 0.9.0**

- **Pesan terjadwal**: tahan tombol kirim untuk mengirim pesan nanti, atau setiap hari, hari kerja, atau setiap minggu. Server yang menjalankannya, jadi tetap jalan walau HP mati. Perlu `griphub` 0.9.0 di server.
- Setiap jadwal punya batas kredit dan izinnya sendiri. Bypass dinyalakan per jadwal, dengan peringatan dan kunci HP. Tiga kali gagal berturut-turut: jadwalnya dijeda.
- Hasilnya dikabarkan walau app sudah ditutup. App dibangunkan Android sebentar setelah jadwalnya tiba, dan hanya kalau ada jadwal.
- Izin Android baru: menyala setelah HP dinyalakan ulang, hanya untuk menanyakan hasil jadwal.

**Yang baru di 0.8.0**

- **Agent bertanya dengan pilihan** di tengah pekerjaan, lalu melanjutkan di giliran yang sama. Ketuk satu, centang beberapa, atau tulis sendiri; beberapa pertanyaan dijawab sekaligus dengan ringkasan sebelum dikirim. Perlu `griphub` 0.8.0 di server.
- Pertanyaan singkat bisa dijawab dari notifikasi. Dengan kunci app, notifikasinya tidak menyebut isi pertanyaan.

**Yang baru di 0.7.0**

- **Sembilan widget** untuk layar utama: Chat aktif, Izin menunggu, Tulis cepat, Pantau satu chat, Nempel, Aktivitas, Kredit dan batas, Server, dan Pintasan proyek. Semuanya mengikuti tema gelap dan terang, dan bisa diubah ukurannya.
- **Pasang dari dalam app**: Pengaturan > Widget. Warnanya warna GripHub, atau ikut warna HP di Android 12 ke atas.
- **Tolak izin dari widget** tanpa membuka app, selama kunci app mati. Mengizinkan selalu lewat app.
- Isi yang sudah lama atau server yang putus ditulis apa adanya, dengan waktunya. Dengan kunci app, widget tidak menyebut judul, proyek, atau isi izin.

**Yang baru di 0.6.0**

- **Aktivitas** di beranda: satu kotak per hari selama setahun, makin banyak giliran makin hijau. Ketuk untuk memilih hasil atau kredit, satu proyek saja, dan rincian beserta chat di satu hari. Kartunya bisa dimatikan di Pengaturan. Perlu `griphub` 0.7.0 di server.

**Yang baru di 0.5.0**

- **Bantuan** di Pengaturan: panduan lengkap dalam bahasa Indonesia dan Inggris, bisa dicari dan dibaca tanpa internet, beserta arti ikon, warna, gestur, mode, dan perintah.
- **Tombol "?"** di kartu izin, mode, model, tinjau, dan sambungan langsung membuka bagian panduannya.
- **Periksa masalah**: sambungan, versi `griphub`, layanan di server, izin notifikasi, dan baterai diperiksa satu per satu. Laporannya bisa disalin, tanpa alamat, kunci, atau isi chat.
- **Tanya soal app**: agent menjawab dari panduan. Perlu `griphub` 0.6.1 di server.

**Yang baru di 0.4.0**

- **Cadangan app** di Pengaturan: simpan setelan tampilan dan draf di HP ini ke satu berkas, dan pulihkan di HP baru. Chat ada di server; cadangkan di sana dengan `griphub backup` (0.6.0).

**Yang baru di 0.3.1**

- **Tempel gambar dari keyboard**: gambar di Papan klip, stiker, dan GIF langsung menjadi lampiran. Lokasi dan data kameranya dibuang, dan GIF dikirim sebagai gambar diam.
- **Kecepatan jawaban** (tok/s) dan lamanya tampil di bawah setiap jawaban. Kecepatannya perlu `griphub` 0.5.3 di server.

**Yang baru di 0.3.0**

- **Hyper Island** di Xiaomi, Redmi, dan POCO dengan HyperOS: Nempel di sekitar kamera depan berubah bentuk mengikuti kerjaan agent. Bisa dimatikan di Pengaturan.
- **Izin dari island** hanya bisa disetujui bila perintahnya terlihat utuh. Selagi HP terkunci, menyetujui ditolak. Dengan kunci app, isi chat tidak disebut.
- HP tanpa notifikasi fokus tidak berubah.

**Yang baru di 0.2.1**

- **Mode Bypass per chat**: agent tidak bertanya sama sekali. Mati sampai kamu mengizinkannya di server dengan `griphub server atur bypass nyala`, dan selalu diminta kunci layar HP.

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
2. Di server, jalankan `griphub update`. Tanpa itu app tetap jalan, tetapi sebagian fitur baru menunggu. Mode Bypass butuh `griphub` 0.4.1.
3. Baru pertama kali: jalankan `griphub server` dan `griphub hp` di server, pindai kodenya dari app, samakan empat katanya, lalu setujui di server.

APK sebelum 24 Desember 2026 memakai kunci lain, jadi harus dihapus dulu.

`griphub-code.apk.sha256` berisi jumlah pemeriksa berkasnya.
