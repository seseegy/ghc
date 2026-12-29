# Panduan app Android

[English](app.en.md)

App GripHub Code membuka chat yang berjalan di servermu. HP hanya layarnya: agent, berkas, dan kunci API tetap di server, dan HP tersambung lewat SSH dengan kuncinya sendiri.

Panduan ini untuk app 0.12.0 dengan `griphub` 0.11.1 di server. Isinya juga ada di dalam app: **Pengaturan > Bantuan**, dan bisa dibaca tanpa internet.

**Isi:** [Menyambungkan](#menyambungkan) · [Memulai kerjaan](#memulai-kerjaan) · [Menulis pesan](#menulis-pesan) · [Menjawab izin](#menjawab-izin) · [Pertanyaan agent](#menjawab-pertanyaan-agent) · [Pesan terjadwal](#pesan-terjadwal) · [Meninjau, undo, dan git](#meninjau-undo-dan-git) · [Mengurus chat](#mengurus-chat) · [Backup chat](#backup-chat) · [Biaya dan model](#biaya-dan-model) · [Notifikasi](#notifikasi-dan-sinyal-putus) · [Pengingat](#pengingat) · [Widget](#widget) · [Ikon](#ikon-ikut-suasana) · [Yang dinyalakan di server](#yang-harus-dinyalakan-di-server) · [Pengaturan](#pengaturan) · [Masalah](#kalau-ada-masalah)

## Menyambungkan

Yang diperlukan: HP dengan Android 7.0 ke atas dan prosesor arm64, serta server Linux yang bisa dijangkau lewat SSH.

1. **Di HP:** pasang `griphub-code.apk` dari [Releases](https://github.com/seseegy/ghc/releases).
2. **Di server:** [pasang `griphub`](../README.md#pasang), lalu jalankan:
   ```bash
   griphub login
   griphub server
   griphub hp
   ```
3. **Di app:** ketuk **Sambungkan server**, lalu pindai kode QR-nya. Kalau server dibuka dari HP yang sama, salin tautannya dan ketuk **Tempel kodenya saja**.
4. **Samakan empat kata** di HP dan di server. Kalau semuanya sama, ketuk **Sama, sambungkan**, lalu tekan `Y` di server.

Kodenya berlaku 10 menit dan hanya untuk satu HP. Satu server menerima sampai 10 HP.

- **Alamatnya salah?** Bawaannya IP publik server. Untuk domain, Tailscale, atau port lain: `griphub hp --alamat vps.contoh.id:2222`.
- **HP kedua:** bisa ditambahkan dari **Pengaturan > Tambah perangkat**, tanpa membuka server.
- **Server kedua:** ketuk nama server di beranda, lalu **Tambah server**. Semua server tersambung bersamaan.

## Memulai kerjaan

Beranda menampilkan chat menurut keadaannya: **Menunggu kamu**, **Sedang jalan**, **Antre**, **Disematkan**, dan **Selesai**.

Untuk mulai, pilih folder proyek, tulis yang perlu dikerjakan, lalu kirim. Folder, model, dan mode izinnya tampil di bawah kolom tulis dan bisa diketuk untuk diganti.

Di dalam chat, setiap langkah agent terlihat satu per satu. Ketuk satu langkah untuk membuka isinya. **Hentikan** menghentikan agent; berkas yang sudah diubah tetap ada.

**Aktivitas** adalah kotak per hari selama setahun: makin banyak giliran, makin hijau. Tingkat warnanya dibandingkan dengan harimu yang lain, bukan batas tetap. Ketuk kartunya untuk memilih ukuran lain (**Hasil**: berkas diubah dan commit, atau **Kredit**) dan proyek, lalu ketuk satu kotak untuk melihat rincian dan chat hari itu. Yang dihitung hanya chat di server ini, dan harinya berganti pukul 00.00 WIB. Perlu `griphub` 0.7.0 di server.

Nempel, tokoh kecil di atas kolom tulis, berubah bentuk menurut yang dikerjakan: awan saat berpikir, kaca pembesar saat mencari, kertas saat membaca, pensil saat menulis, dan gir saat menjalankan perintah. Kutubnya oranye saat agent menunggu jawabanmu.

## Menulis pesan

| Yang ditulis atau diketuk | Gunanya |
|---|---|
| Cip di atas kolom tulis | [Saran lanjutan](#saran-lanjutan) setelah agent selesai. Mengetuknya hanya mengisi kolom |
| Pesan selagi agent bekerja | Mengarahkan pekerjaan yang sedang jalan. Ketuk **Arahkan sekarang** untuk menggantinya menjadi antre sampai giliran selesai |
| Ikon klip | Mengirim gambar dari galeri, kamera, atau papan klip, dan berkas sampai 10 MB. Paling banyak 8 per pesan |
| Papan klip, stiker, atau GIF di keyboard | Melampirkan gambarnya ke pesan. GIF dikirim sebagai gambar diam |
| Tombol Bagikan di app lain | Mengirim teks, gambar, atau berkas ke GripHub Code |
| `@` | Saran berkas dari proyek |
| `/` | Perintah, dengan nama yang sama seperti di terminal |
| `!perintah` | Menjalankan perintahmu sendiri di server, setelah [dinyalakan](#yang-harus-dinyalakan-di-server). `!!perintah` tanpa dibaca agent |

Foto dibuat ulang di HP sebelum dikirim, jadi lokasi dan data kameranya tidak ikut.

Yang hanya ada di terminal: `/topup`, `/history`, `/doctor`, `/report`, `/dismiss`, `/login`, dan `/logout`.

**Tekan lama** pesan atau jawaban untuk menyalin, memilih sebagian teks (lalu mengutipnya ke pesan), atau membuat chat baru dari titik itu (**Fork dari sini**).

### Saran lanjutan

Setelah agent selesai, paling banyak tiga pesan berikutnya ditawarkan sebagai cip di atas kolom tulis, misalnya "Perbaiki tes yang gagal" atau "Push ke main". Yang bertanda ✦ ditulis model; selebihnya dari keadaan chat, seperti tes yang gagal, perubahan yang belum di-commit, atau giliran yang dihentikan. Perlu `griphub` 0.11.0 di server.

- **Tidak pernah terkirim sendiri.** Mengetuknya mengisi kolom tulis, dan kamu bisa mengubahnya dulu.
- **Hilang** begitu kamu mulai mengetik, atau saat giliran baru dimulai. Tidak masuk riwayat chat maupun ekspor.
- **Siapa yang menulisnya:** **Pengaturan > Saran lanjutan**. Bawaannya model sesi, yang menulisnya di akhir jawaban tanpa permintaan tambahan. Pilihan lain: model termurah yang sanggup atau satu model tertentu, masing-masing satu permintaan setiap giliran, atau mati. Berlaku untuk semua perangkat dan terminal di server ini.
- **Di terminal:** sarannya tampil samar di kolom kosong. `Tab` atau `→` mengisinya, dan `Tab` lagi berganti ke saran berikutnya.

## Menjawab izin

Saat agent perlu izin, kartunya menampilkan perintah utuh, dampaknya, alasan agent, dan apakah undo bisa mengembalikannya.

- **Bisa dikembalikan:** cukup diketuk.
- **Tidak bisa dikembalikan:** tombolnya harus ditahan, supaya tidak tersentuh tanpa sengaja.
- **Tolak dan beri arahan:** agent mencoba cara lain sesuai tulisanmu.

Kapan agent bertanya diatur di **Kapan agent harus bertanya?**: Yang berisiko (bawaan), Tanya semua, Rencana, atau Bypass.

## Menjawab pertanyaan agent

Kalau arah kerjanya belum jelas, agent bertanya dengan pilihan, lalu melanjutkan di giliran yang sama. Ini berbeda dari izin, jadi tetap muncul di mode Bypass.

- **Satu pertanyaan:** ketuk jawabannya. Yang disarankan agent ditandai, tetapi tidak pernah dipilih sendiri.
- **Beberapa pertanyaan:** satu per layar. Geser ke samping atau ketuk titiknya untuk berpindah, lalu periksa ringkasannya sebelum **Kirim jawaban**.
- **Boleh pilih beberapa:** pilihannya berbentuk kotak centang.
- **Tulis sendiri** ada di setiap pertanyaan. **Jangan jawab** membuat agent lanjut dengan asumsi yang ia sebutkan.

Pertanyaannya menunggu sampai kamu jawab, dari HP mana pun, dan jawabannya tercatat di chat. Perlu `griphub` 0.8.0 di server.

## Pesan terjadwal

Tahan tombol kirim untuk membuka **Kirim nanti**: 1 jam lagi, nanti malam, besok pagi, atau setelah batas harian pulih. **Waktu lain atau rutin** untuk memilih tanggal dan jam, atau mengulangnya setiap hari, hari kerja, atau setiap minggu. Semua waktunya WIB.

Dari dalam chat, pesannya dikirim ke chat itu. Dari beranda, pesannya memulai chat baru di folder yang dipilih, setiap kali. Server yang menjalankannya, jadi HP boleh mati. Pesannya bertanda **Dikirim terjadwal** di chat.

| Pilihan | Isinya |
|---|---|
| Batas kredit sekali jalan | Wajib, bawaannya 10. Agent berhenti begitu tercapai. Di endpoint sendiri: lama kerja, bawaannya 30 menit |
| Izin | **Tanya** (bawaan), **Hanya baca dan tes**, atau **Bypass** untuk jadwal ini saja. Mode chatnya tidak ikut. Perintah tertentu bisa diizinkan dari awal |
| Cabang sendiri | Hasilnya di cabang `jadwal/nama-tanggal`. Tidak ada yang di-commit otomatis |
| Kalau agent bertanya | Menunggu jawabanmu, atau memakai yang disarankan setelah beberapa menit |
| Kalau server mati saat waktunya tiba | Yang sekali dijalankan begitu server hidup, yang rutin dilewati. Bisa diubah |

- **Butuh izin:** kerjanya berhenti di titik itu dan menunggu jawabanmu, tanpa batas waktu.
- **Chat yang sedang jalan tidak disela.** Pesannya menunggu giliran itu selesai. Chat yang terbuka di terminal ditunggu sampai ditutup.
- **Gagal tiga kali berturut-turut:** jadwalnya dijeda, dan app memberi tahu.
- **Daftarnya** di **Info chat > Jadwal** untuk satu chat, dan **Pengaturan > Jadwal** untuk semuanya. Sakelarnya menjeda, dan ketukan membuka pengaturan serta hasil terakhirnya.
- **Hasilnya dikabarkan** walau app sudah ditutup. Android bisa menundanya sampai HP dipakai lagi. HP yang membatasi app di belakang bisa menahannya; periksa di **Bantuan > Periksa masalah**.

Lampiran belum bisa dijadwalkan. Perlu `griphub` 0.9.0 di server.

## Meninjau, undo, dan git

- **Tinjau perubahan** membuka perubahan per berkas. Tahan satu baris untuk memberi arahan tentang baris itu, atau urungkan satu berkas saja.
- **Urungkan sampai sini** ada di menu tekan lama pesanmu. Daftar berkasnya tampil dulu, lalu pilih berkas, chat, atau keduanya. `/redo` membatalkannya.
- **Simpan ke git** menampilkan berkas yang berubah. Pilih berkasnya, tulis judul atau ketuk **Tuliskan judul**, lalu simpan. Berkas yang mungkin berisi rahasia ditandai. App tidak pernah melakukan `git push`.

Paket yang sudah dipasang, folder build, database, commit, dan yang sudah dikirim keluar tidak ikut kembali saat undo.

## Mengurus chat

Tekan lama chat di beranda, atau buka menu **⋯** di dalam chat, untuk mengganti nama, menyematkan, membisukan, mengarsipkan, fork, dan menghapus. Beberapa chat bisa dipilih sekaligus dari beranda.

- **Cari** menemukan chat menurut judul atau folder. Chat yang diarsipkan ada di sana, di bagian **Arsip**.
- **Info chat** menampilkan isi konteks, kredit per model, batas chat, [jadwal](#pesan-terjadwal), instruksi khusus, ingatan, skill, dan server MCP. Mengekspor chat ke Markdown juga dari sana.
- **Menghapus chat berlaku di mana-mana**, termasuk di server dan terminal. Berkas proyek tidak berubah.
- **Satu chat, satu tempat.** Chat yang sedang dibuka di terminal hanya bisa dibaca di HP. Tutup di terminal untuk melanjutkannya di sini.

## Backup chat

Chat, ingatan, dan setelan ada di server, jadi cadangannya dibuat dari terminal di sana. Pengingat **Backup chat** muncul kalau sudah 30 hari tanpa backup dan ada chat baru sejak itu.

- **Sekali:** `griphub backup` membuat satu berkas di folder home. Tambahkan `--encrypt` untuk menguncinya dengan passphrase.
- **Setiap hari:** `griphub backup --github --daily` menyimpannya ke repo GitHub privat, selalu terkunci.
- **Memulihkan:** `griphub restore`, di mesin yang sama atau yang baru.

Rinciannya di [panduan cadangan](cadangan.md). Setelan dan draf di HP ini disimpan terpisah lewat **Pengaturan > Cadangan app**.

## Biaya dan model

- Ketuk saldo di beranda untuk melihat sisa kredit, tanggal hangusnya, dan batas harian.
- Batas satu chat ada di **Info chat**. Bawaannya 50 kredit. Menaikkan atau mematikan batas perlu kunci layar HP.
- Di bawah setiap jawaban ada lama giliran, kecepatan model menulis (`tok/s`), kredit, dan modelnya. `tok/s` dihitung dari token keluaran selama model menulis saja, tanpa menunggu, tool, dan berpikir yang disebut terpisah oleh penyedianya. Kalau tidak terukur, misalnya jawabannya tiba sekaligus atau dihentikan, angkanya tidak ditampilkan. Perlu `griphub` 0.5.3 di server.
- Layar model bisa diurutkan menurut yang termurah, tercepat, terpopuler, atau konteks terbesar, dan model bisa dijadikan favorit. **Pintar** memilih yang termurah yang sanggup.

Mengisi saldo dilakukan di portal GripHub atau dengan `/topup` di terminal.

## Notifikasi dan sinyal putus

Notifikasi datang lewat sambungan ke servermu sendiri, tanpa Google. App memberi tahu saat agent menunggu izin, selesai, atau gagal. Izin yang cukup diketuk bisa dijawab dari notifikasi, setelah HP dibuka kuncinya.

Selama ada chat yang bekerja, Android menampilkan satu notifikasi tetap, tanda bahwa sambungannya dijaga. Penjagaan berhenti setelah 10 menit menunggu jawabanmu, atau 15 menit server tidak terjangkau. Kalau tidak ada yang bekerja, sambungan diputus 60 detik setelah app ditinggalkan. Kalau ada [pesan terjadwal](#pesan-terjadwal), Android membangunkan app sebentar setelah waktunya tiba.

**Sinyal putus?** Agent tetap bekerja, chat yang sudah dibuka tetap bisa dibaca, dan pesanmu menunggu di HP lalu terkirim sekali saat tersambung lagi.

### Hyper Island (Xiaomi, Redmi, POCO)

Di HyperOS, kerjaan agent juga tampil di sekitar kamera depan. Nempel berubah bentuk mengikuti yang sedang dikerjakan, dan kartunya terbuka bila disentuh lama.

- Perintah bisa diizinkan dari island hanya bila terlihat utuh di kartunya. Yang panjang hanya bisa ditolak atau dibuka. Selagi HP terkunci, menyetujui ditolak.
- Dengan kunci app, island tidak menyebut isi chat dan tidak bisa menjawab.
- Coba lewat Pengaturan, Hyper Island, Coba sekarang. Di sana juga bisa dimatikan.
- HyperOS membatasi notifikasi fokus untuk app tertentu. Kalau island tidak muncul, notifikasinya tetap datang seperti biasa; cek izin notifikasi fokus di setelan HP.

## Pengingat

Pengingat selalu tentang satu hal yang bisa langsung dikerjakan, dan menekannya membuka tempatnya. Pilih yang kamu mau di **Pengaturan > Notifikasi**. Perlu `griphub` 0.10.0 di server.

| Kelompok | Isinya |
|---|---|
| Pengingat kerja | Izin yang 30 menit belum dijawab, jadwal besar yang akan mulai, kuota pulih, kredit menipis, perubahan yang belum di-commit, kerjaan terakhir, dan buatanmu sendiri |
| Jeda sehat | 90 menit bekerja tanpa jeda, agent yang bekerja lebih dari 10 menit, dan lewat tengah malam |
| Keamanan dan perawatan | Kunci yang kamu tempel di chat, masalah server, backup, versi baru, dan model yang lebih murah |
| Rekap mingguan | Senin pukul 08.00 WIB |

- **Yang menyala dari awal:** izin, jadwal besar, buatanmu sendiri, kunci, dan masalah server. Selebihnya kamu yang menyalakan.
- **Ingatkan aku:** tekan lama sebuah chat atau buka menunya, lalu pilih **Ingatkan aku**. Bisa juga minta ke agent, misalnya "ingatkan aku besok jam 9 cek PR", lalu setujui kartunya. Pengingat tidak memulai agent dan tidak memakai kredit.
- **Jam tenang:** 22.00 sampai 07.00 WIB, bisa diubah. Hanya izin dan pertanyaan dari kerjaan yang sedang jalan yang tetap muncul; yang lain menunggu sampai jamnya selesai.
- **Tidak beruntun:** yang tidak mendesak paling banyak satu per hari, jeda sehat paling banyak dua. Setiap notifikasi punya tombol **Tunda 1 jam** dan **Jangan ingatkan ini lagi**.
- **Kunci app:** kalau menyala, pengingat tidak menyebut judul, proyek, atau isi apa pun. Isi kunci yang kamu tempel tidak pernah disebut.
- **Bisa telat:** semuanya dihitung di HP ini tanpa layanan pihak ketiga, jadi notifikasinya menyebut kapan kejadiannya. Yang waktunya kamu pilih sendiri memakai alarm tepat waktu Android.

## Widget

Pasang dari **Pengaturan > Widget**: ketuk **Pasang**, lalu setujui pertanyaan Android. Kalau layar utama HP-mu tidak menerimanya, tekan lama layar utama, pilih **Widget**, lalu cari GripHub Code.

| Widget | Isi |
|---|---|
| Chat aktif | Yang menunggu dan yang jalan. Dibesarkan, daftarnya bisa digulir |
| Izin menunggu | Permintaan yang paling lama menunggu. **Tolak** langsung dari sini; **Lihat & izinkan** membuka app |
| Tulis cepat | Kolom tulis untuk satu proyek. Bisa dipasang beberapa kali, satu per proyek |
| Pantau satu chat | Langkah, model, dan kredit chat yang kamu pilih. Perlu `griphub` 0.7.1 di server; di bawah itu hanya langkah terakhirnya |
| Nempel | Mengetik saat agent bekerja, melambai saat ada yang menunggumu, tidur saat tenang, sedih saat putus |
| Aktivitas | Kotak per hari, sama dengan di beranda |
| Kredit dan batas | Sisa kredit dan pemakaian hari ini. Tidak ada di endpoint sendiri |
| Server | Tersambung atau putus, untuk setiap server |
| Pintasan proyek | Chat baru di satu folder: yang paling sering dipakai, atau yang kamu pilih |

- **Mengganti pilihannya:** tekan lama widgetnya, lalu ketuk ikon pengaturan. Di Android 11 ke bawah, hapus lalu pasang lagi.
- **Kesegaran:** isinya mengikuti selama app terbuka atau ada chat yang bekerja. Yang lebih lama dari 5 menit ditulis waktunya, dan tombol putar memperbaruinya.
- **Kunci app:** kalau menyala, widget hanya menampilkan jumlah dan keadaan. Judul, proyek, dan isi izin disembunyikan, dan menolak pun lewat app.
- **Warna:** warna GripHub, atau ikut warna HP di Android 12 ke atas.

## Ikon ikut suasana

Nempel di ikon app bisa berubah menurut hari terakhir kamu bekerja dengan agent. Mati dari awal; nyalakan di **Pengaturan > Ikon ikut suasana**, setelah melihat contoh keempat rupanya.

| Rupa | Kapan |
|---|---|
| Semangat | Ada giliran yang selesai hari ini |
| Lesu | Giliran terakhir kemarin |
| Ngantuk | 2 sampai 6 hari lalu |
| Pingsan | 7 hari lalu atau lebih |

- **Kapan berganti:** sekitar tiga menit setelah kamu keluar dari app, tidak saat app terbuka atau agent masih bekerja. App bisa hilang dari daftar app terakhir saat itu; chat dan drafnya tetap ada.
- **Seberapa sering:** paling banyak sekali memburuk dan sekali pulih dalam sehari. Harinya menurut WIB, sama dengan grafik aktivitas, dan giliran dari terminal ikut dihitung.
- **Tanpa sambungan:** sebelum ikonnya memburuk, app bertanya dulu ke server. Kalau tidak terjawab, hitungannya dilonggarkan sehari.
- **Mematikannya** mengembalikan ikon Semangat setelah kamu keluar dari app. Nama app-nya selalu GripHub Code.

## Yang harus dinyalakan di server

Dua hal ini mati dari awal, dan HP tidak bisa menyalakannya sendiri:

| Di terminal server | Yang diizinkan |
|---|---|
| `griphub server atur perintah nyala` | `!perintah` dari HP. Berjalan sebagai akunmu, tanpa sandbox; setiap perintah tetap harus kamu tahan untuk menyetujuinya |
| `griphub server atur bypass nyala` | Mode Bypass: agent tidak bertanya sama sekali. Dipilih per chat, dengan peringatan dan kunci layar HP |

Ganti `nyala` dengan `mati` untuk mencabutnya; berlaku saat itu juga. Sebelum menyalakannya, aktifkan **Kunci app**, karena siapa pun yang memegang HP-mu dalam keadaan terbuka bisa memakainya. Rinciannya di [batas keamanan](keamanan.md#layanan-dan-hp).

## Pengaturan

| Pengaturan | Isi |
|---|---|
| Tema, Bahasa | Mengikuti HP, atau dipilih sendiri |
| Ikon ikut suasana | [Nempel di ikon app](#ikon-ikut-suasana) berubah menurut kapan kamu terakhir bekerja |
| Kurangi gerak | Perpindahan menjadi pudar singkat, dan Nempel diam |
| Kartu aktivitas di beranda | Bisa dimatikan. Grafiknya tetap ada di `/stats` |
| Detail langkah | Ringkas, Sedang (bawaan), atau Lengkap |
| Saran lanjutan | Siapa yang menulis [saran pesan berikutnya](#saran-lanjutan), atau mati |
| Jadwal | Semua [pesan terjadwal](#pesan-terjadwal) di server ini |
| Notifikasi | Kabar dari chat, jenis [pengingat](#pengingat), dan jam tenang |
| Widget | Memasang [sembilan widget](#widget) di layar utama HP, dan memilih warnanya |
| Kunci app | Minta sidik jari atau PIN HP saat dibuka. Notifikasi juga tidak menyebut isi chat |
| Ruang simpan | Mengosongkan salinan chat di HP. Chatnya tetap ada di server |
| Cadangan app | Menyimpan setelan dan draf di HP ke berkas, dan memulihkannya. [Yang ikut dan tidak](cadangan.md#app-android) |
| Bantuan | Panduan ini, arti ikon dan gestur, pemeriksaan masalah, dan bertanya ke agent soal app |
| Yang baru | Catatan versi, dan pemeriksaan versi baru: sehari sekali ke GitHub, bisa dimatikan. App tidak memasang apa pun sendiri |

## Kalau ada masalah

Mulai dari **Pengaturan > Bantuan > Periksa masalah**. App memeriksa sambungan, versi `griphub`, layanan di server, izin notifikasi, dan baterai satu per satu, lalu menyebut yang perlu diperbaiki. Hasilnya bisa disalin sebagai laporan, tanpa alamat server, kunci, atau isi chat.

| Yang tampil | Yang bisa dilakukan |
|---|---|
| Server tidak bisa dihubungi | Periksa alamat dan port SSH-nya, juga firewall server. Ulangi dengan `griphub hp --alamat …` |
| Kode ini sudah tidak berlaku | Jalankan `griphub hp` lagi. Kode berlaku 10 menit |
| Empat katanya beda | Jangan lanjut. Tekan `T` di server, lalu buat kode baru |
| griphub di server tidak jalan | `griphub server`, lalu `griphub server log` kalau masih gagal |
| griphub di server perlu diperbarui | `griphub update` di server. App tetap bisa dipakai, tetapi sebagian fitur menunggu |
| Akun GripHub perlu masuk lagi | `griphub login` di server, lalu kirim pesannya lagi |
| Identitas server berubah | Lanjutkan hanya kalau kamu sendiri yang baru memasang ulang server itu |
| Terputus di tengah giliran | Berkas yang sudah diubah tetap ada, dan tidak ada yang diulang sendiri. Ketuk **Lanjutkan** |
| APK tidak bisa dipasang di atas yang lama | APK dari sebelum 24 Desember 2026 memakai kunci lain. Hapus dulu yang lama, lalu sambungkan lagi |

**HP hilang:** jalankan `griphub perangkat` di server untuk melihat daftarnya, lalu `griphub perangkat cabut <nama>`. Sambungannya putus saat itu juga. Kalau app-nya memakai beberapa server, cabut di setiap server.

Kesalahan app disimpan di **Pengaturan > Catatan galat** dan tidak dikirim ke mana pun. Baca dulu isinya sebelum kamu salin ke [Issue](https://github.com/seseegy/ghc/issues).
