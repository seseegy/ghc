# Panduan app Android

[English](app.en.md)

App GripHub Code membuka chat yang berjalan di servermu. HP hanya layarnya: agent, berkas, dan kunci API tetap di server, dan HP tersambung lewat SSH dengan kuncinya sendiri.

Panduan ini untuk app 0.21.1 dengan `griphub` 0.19.1 di server. Isinya juga ada di dalam app: **Pengaturan > Bantuan**, dan bisa dibaca tanpa internet.

**Isi:** [Menyambungkan](#menyambungkan) · [Memulai kerjaan](#memulai-kerjaan) · [Menulis pesan](#menulis-pesan) · [Menjawab izin](#menjawab-izin) · [Pertanyaan agent](#menjawab-pertanyaan-agent) · [Otomasi](#otomasi) · [Meninjau, undo, dan git](#meninjau-undo-dan-git) · [Mengurus chat](#mengurus-chat) · [Backup chat](#backup-chat) · [Biaya dan model](#biaya-dan-model) · [Notifikasi](#notifikasi-dan-sinyal-putus) · [Pengingat](#pengingat) · [Widget](#widget) · [Ikon](#ikon-ikut-suasana) · [Yang dinyalakan di server](#yang-harus-dinyalakan-di-server) · [Pengaturan](#pengaturan) · [Contoh alur kerja](#contoh-alur-kerja) · [Perintah](#perintah) · [Subagent dan tes](#subagent-kerja-latar-dan-tes) · [Instruksi dan ingatan](#instruksi-ingatan-skill-dan-mcp) · [Pencarian web](#pencarian-web) · [Pindah dari OpenCode](#pindah-dari-opencode) · [Endpoint sendiri](#endpoint-sendiri) · [Keamanan](#keamanan-dan-privasi) · [Memperbarui](#memperbarui-app-dan-server) · [Gestur](#gestur-dan-tanda) · [Pertanyaan umum](#pertanyaan-yang-sering-muncul) · [Istilah](#istilah) · [Masalah](#kalau-ada-masalah)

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

### Memilih folder

Beranda menawarkan folder yang terakhir dipakai. **Folder lain di server** membuka daftarnya: masuk ke folder dengan mengetuknya, cari namanya di bawah, lalu ketuk **Pakai folder ini**. Folder git menampilkan cabangnya.

- **Folder tanpa git** tetap bisa dipakai. Undo jalan di sana, tetapi **Simpan ke git** dan cabang sendiri untuk otomasi tidak ada.
- **Folder sedang dipakai:** kalau chat lain masih mengubah folder yang sama, app memberi tahu dulu, karena dua agent bisa saling menimpa. Pilih **Buka chat itu** untuk melanjutkannya di sana, atau **Tetap mulai**.
- **Antre:** server membatasi jumlah chat yang bekerja bersamaan. Yang lebih dari itu menunggu di **Antre** dan jalan sendiri begitu ada tempat.

### Membaca jawaban agent

- **Langkah yang sudah selesai dilipat** supaya jawabannya mudah dibaca. **Buka langkahnya** menampilkannya lagi. Seberapa banyak yang tampil diatur di **Pengaturan > Detail langkah**.
- **Kode** bisa disalin dari tombolnya, dan baris panjang bisa dipatahkan atau digeser.
- **Tautan GitHub** tampil di bawah jawaban dengan judul dan statusnya. Situs lain baru diambil judulnya setelah diketuk. Bisa dimatikan di **Pengaturan > Pratinjau tautan**. Perlu `griphub` 0.16.0 di server.
- **Tabel, diagram, dan rumus** digambar langsung. Ketuk diagram untuk melihatnya sepenuh layar, atau lihat kodenya.
- **Gambar dari situs lain** baru dimuat setelah kamu mengetuknya, supaya situs itu tidak tahu kamu membukanya.
- **Nama berkas** di jawaban bisa diketuk untuk melihat isinya. Berkas yang mungkin berisi rahasia dan yang di luar proyek tidak dibuka.
- **Keluaran panjang** punya pencarian sendiri, dan bisa disalin, dikutip ke pesan, atau dibagikan.
- **Baru** menandai isi yang belum pernah tampil di HP ini, jadi kamu tahu mulai membaca dari mana.

## Menulis pesan

| Yang ditulis atau diketuk | Gunanya |
|---|---|
| Cip di atas kolom tulis | [Saran lanjutan](#saran-lanjutan) setelah agent selesai. Mengetuknya hanya mengisi kolom |
| Pesan selagi agent bekerja | Mengarahkan pekerjaan yang sedang jalan. Ketuk **Arahkan sekarang** untuk menggantinya menjadi antre sampai giliran selesai |
| Ikon klip | Mengirim gambar dari galeri, kamera, atau papan klip, dan berkas apa saja. Jumlah dan ukurannya tidak dibatasi app; yang masih membatasi adalah ruang di HP dan server, serta yang sanggup dibaca modelnya |
| Gambar yang sudah dilampirkan | Membukanya sebesar layar untuk dilihat, dicoret, atau dihapus. Tanda silang di sudutnya langsung menghapus |
| **Coret** di gambar itu | Menandai bagian yang dimaksud dengan satu jari. Dua jari memperbesar. **Selesai** mengganti gambar di pesanmu |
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

## Contoh alur kerja

Lima cara memakai app ini dari awal sampai selesai. Semuanya bisa dikerjakan dari HP saja.

### Memperbaiki bug

1. Di beranda, pilih folder proyeknya lalu tulis gejalanya, misalnya "Tombol bayar tidak jalan di Safari". Lampirkan tangkapan layar kalau ada.
2. Agent membaca kode, mencoba mengulang masalahnya, lalu mengubah berkas. Jawab izinnya kalau diminta.
3. Setelah selesai, tes proyek dijalankan sendiri. Hasilnya tampil di bawah jawaban.
4. Buka **Tinjau perubahan**. Tahan baris yang kurang pas dan tulis arahannya.
5. Ketuk **Simpan ke git**, pilih berkasnya, lalu simpan.

### Pekerjaan besar yang perlu direncanakan

1. Ketuk mode izin di bawah kolom tulis, lalu pilih **Rencana**.
2. Tulis tujuannya. Agent hanya membaca, lalu mengajukan rencana.
3. Beri koreksi sampai rencananya cocok, lalu setujui. Baru setelah itu berkas diubah.

### Memahami kode orang lain

Tulis `/explain src/bayar.ts`, atau tanyakan langsung dengan `@` untuk menyebut berkasnya. Mode Rencana memastikan tidak ada yang berubah selama kamu bertanya.

### Pekerjaan malam hari

1. Tulis pesannya, lalu tahan tombol kirim dan pilih **Nanti malam**.
2. Pilih izin **Hanya baca dan tes** kalau tidak ada yang akan menjawab, atau izinkan beberapa perintah dari awal.
3. Nyalakan **Cabang sendiri** supaya hasilnya terpisah dari cabang yang sedang kamu pakai.
4. Baca hasilnya besok pagi dari notifikasi.

### Mencoba dua pendekatan

Tekan lama pesan tempat arahnya mulai berbeda, lalu pilih **Fork dari sini**. Chat barunya berisi semua sampai titik itu, dan chat lamanya tidak berubah. Berkas proyeknya tetap satu, jadi kerjakan bergantian atau simpan ke git dulu.

## Perintah

Ketik `/` di kolom tulis untuk melihat daftarnya. Namanya sama dengan di terminal, dan sebagian besar juga punya tombol di app.

### Model dan izin

| Perintah | Gunanya |
|---|---|
| `/model` | Memilih model |
| `/thinking` | Tingkat berpikir: makin tinggi makin teliti, makin lama, dan makin mahal |
| `/mode` | Kapan agent perlu bertanya |
| `/plan` | Membaca dulu, mengubah setelah rencananya kamu setujui |

### Pekerjaan

| Perintah | Gunanya |
|---|---|
| `/review` | Meninjau perubahan yang belum di-commit, dari yang paling parah |
| `/explain` | Menjelaskan satu berkas atau bagian kode, misalnya `/explain src/bayar.ts` |
| `/fix` | Mencari sebabnya lalu memperbaiki. Tanpa keterangan: menjalankan pemeriksaan proyek dan membetulkan yang gagal |
| `/test` | Menjalankan tes proyek |
| `/init` | Menulis `AGENTS.md`, aturan proyek yang dibaca di setiap chat |
| `/agents` | Melihat, melanjutkan, atau menghentikan subagent dan kerja latar |
| `/automation` | Mengirim pesan nanti atau secara rutin |

### Perubahan

| Perintah | Gunanya |
|---|---|
| `/diff` | Meninjau perubahan di chat ini |
| `/undo`, `/redo` | Mengembalikan berkas dan chat ke sebelum pesan terakhir, atau membatalkannya |
| `/commit` | Memilih berkas, meninjau judulnya, lalu commit |

### Chat

| Perintah | Gunanya |
|---|---|
| `/new`, `/resume` | Chat baru, atau melanjutkan chat lain |
| `/fork` | Menyalin ke chat baru dan mengambil arah lain |
| `/rename`, `/pin`, `/delete` | Memberi nama, menyematkan, atau menghapus chat ini |
| `/copy` | Menyalin jawaban terakhir. `/copy code` hanya kodenya |
| `/export` | Menyimpan atau membagikan chat sebagai Markdown |
| `/compact` | Meringkas chat sekarang, supaya konteksnya lega |
| `/context` | Isi konteks dan bagian yang paling besar |
| `/reload` | Mengambil lagi isi chat dari server |

### Biaya dan pengetahuan

| Perintah | Gunanya |
|---|---|
| `/balance`, `/limit` | Saldo dan masa berlakunya, dan batas kredit harian |
| `/cost` | Kredit chat ini per model |
| `/stats` | Grafik aktivitas harian |
| `/prompt` | Instruksi khusus untuk chat ini |
| `/memory` | Yang diingat antar chat. `/memory proyek ini memakai pnpm` langsung menambah |
| `/skills`, `/mcp` | Skill dan server MCP yang bisa dipakai agent |
| `/settings`, `/help` | Pengaturan, dan bantuan ini |

## Menjawab izin

Saat agent perlu izin, kartunya menampilkan perintah utuh, dampaknya, alasan agent, dan apakah undo bisa mengembalikannya.

- **Bisa dikembalikan:** cukup diketuk.
- **Tidak bisa dikembalikan:** tombolnya harus ditahan, supaya tidak tersentuh tanpa sengaja.
- **Tolak dan beri arahan:** agent mencoba cara lain sesuai tulisanmu.

Kapan agent bertanya diatur di **Kapan agent harus bertanya?**: Yang berisiko (bawaan), Tanya semua, Rencana, atau Bypass.

### Empat mode

| Mode | Kapan agent bertanya |
|---|---|
| Yang berisiko | Hanya untuk perintah yang berisiko. Membaca, mengubah berkas di proyek, dan perintah yang jelas aman jalan sendiri |
| Tanya semua | Sebelum setiap perubahan dan perintah |
| Rencana | Tidak mengubah apa pun. Agent membaca, lalu mengajukan rencana untuk kamu setujui |
| Bypass | Tidak pernah. Perlu [diizinkan di server](#yang-harus-dinyalakan-di-server) dulu |

Mode berlaku untuk satu chat dan bisa diganti kapan saja, juga di tengah pekerjaan.

### Yang selalu ditanyakan

Di luar mode Bypass, beberapa hal ditanyakan di mode mana pun yang boleh mengubah berkas:

- Perintah yang tidak dikenali, dan yang menulis di luar folder proyek.
- Mengirim sesuatu keluar, misalnya `git push` atau `ssh`.
- Membuka berkas rahasia seperti `.env`. Kalau isi berkas tampak memuat kunci, kamu juga ditanya sebelum isinya dikirim ke model: disamarkan, atau dikirim apa adanya.
- Membuka situs yang tidak kamu sebut dan tidak muncul di hasil pencarian.

**Selalu** di kartu menyimpan aturan untuk perintah itu di proyek ini saja. Pilihan itu tidak ada untuk yang tidak bisa dikembalikan. Daftar aturannya dilihat dan dihapus lewat `/mode` di terminal.

Izin adalah pertanyaan sebelum tindakan berisiko, bukan pagar keamanan. Program yang kamu izinkan bisa melakukan apa saja yang boleh dilakukan akunmu.

## Menjawab pertanyaan agent

Kalau arah kerjanya belum jelas, agent bertanya dengan pilihan, lalu melanjutkan di giliran yang sama. Ini berbeda dari izin, jadi tetap muncul di mode Bypass.

- **Satu pertanyaan:** ketuk jawabannya. Yang disarankan agent ditandai, tetapi tidak pernah dipilih sendiri.
- **Beberapa pertanyaan:** satu per layar. Geser ke samping atau ketuk titiknya untuk berpindah, lalu periksa ringkasannya sebelum **Kirim jawaban**.
- **Boleh pilih beberapa:** pilihannya berbentuk kotak centang.
- **Tulis sendiri** ada di setiap pertanyaan. **Jangan jawab** membuat agent lanjut dengan asumsi yang ia sebutkan.

Pertanyaannya menunggu sampai kamu jawab, dari HP mana pun, dan jawabannya tercatat di chat. Perlu `griphub` 0.8.0 di server.

## Otomasi

Tahan tombol kirim untuk membuka **Kirim nanti**: 1 jam lagi, nanti malam, besok pagi, atau setelah batas harian pulih. **Waktu lain atau rutin** untuk memilih tanggal dan jam, atau mengulangnya: tiap sekian menit atau jam, setiap hari, hari kerja, atau beberapa hari dan jam sekaligus. Semua waktunya WIB.

Dari dalam chat, pesannya dikirim ke chat itu. Dari beranda, pesannya memulai chat baru di folder yang dipilih, setiap kali. Server yang menjalankannya, jadi HP boleh mati. Pesannya bertanda **Otomasi** di chat.

| Pilihan | Isinya |
|---|---|
| Batas kredit sekali jalan | Wajib, bawaannya 10. Agent berhenti begitu tercapai. Di endpoint sendiri: lama kerja, bawaannya 30 menit |
| Dikerjakan oleh | Agent utama, atau satu subagent pilihanmu. Subagent-nya bekerja dengan perintah, folder, dan batasnya sendiri, dan agent utama hanya merangkum hasilnya |
| Hanya bila | Satu perintah dijalankan dulu tanpa agent, dan agent hanya dibangunkan bila perintahnya gagal, berhasil, atau keluarannya berubah |
| Batas kredit sehari | Untuk yang rutin, boleh kosong. Wajib untuk selang. Begitu tercapai, otomasinya istirahat sampai besok |
| Izin | **Tanya** (bawaan), **Hanya baca dan tes**, atau **Bypass** untuk otomasi ini saja. Mode chatnya tidak ikut. Perintah tertentu bisa diizinkan dari awal |
| Bila butuh izin dan kamu tidak ada | **Tolak langkah itu dan lanjutkan** (bawaan yang rutin), atau **Tunggu jawabanku** (bawaan yang sekali) |
| Cabang sendiri | Hasilnya di cabang `jadwal/nama-tanggal`. Tidak ada yang di-commit otomatis. Cabangnya dimulai dari cabang yang kamu pakai, bukan dari hasil otomasi lain |
| Kalau agent bertanya | Menunggu jawabanmu, atau memakai yang disarankan setelah beberapa menit |
| Kalau server mati saat waktunya tiba | Yang sekali dijalankan begitu server hidup, yang rutin dilewati. Bisa diubah |

- **Butuh izin, ditolak:** langkah itu dilewati, sisanya tetap selesai, dan yang dilewati tercatat di hasilnya. Tombol **Izinkan** di sana mengizinkannya mulai jalan berikutnya.
- **Isi folder yang belum kamu setujui,** seperti skill atau subagent milik proyek, tidak dipakai oleh otomasi yang menolak. Itu juga disebut di hasilnya.
- **Butuh izin, ditunggu:** paling lama 12 jam, lalu langkahnya dilewati. Selama menunggu, otomasi lain tetap jalan, kecuali yang satu folder bila salah satunya memakai **Cabang sendiri**.
- **Server MCP yang tidak menjawab selama 1 jam** dilewati, kamu dikabari, dan jadwal berikutnya tetap jalan. Di chat biasa tidak ada batasnya.
- **Satu folder dikerjakan bergantian.** Otomasi lain di folder yang sama menunggu sampai yang sedang jalan selesai, lalu mulai sendiri.
- **Chat yang sedang jalan tidak disela.** Pesannya menunggu giliran itu selesai. Chat yang terbuka di terminal ditunggu sampai ditutup.
- **Gagal tiga kali berturut-turut:** otomasinya dijeda, dan app memberi tahu.
- **Daftarnya** di **Info chat > Otomasi** untuk satu chat, dan **Pengaturan > Otomasi** untuk semuanya. Sakelarnya menjeda. Ketukan membuka rinciannya: 20 jalan terakhir dengan kredit dan lamanya, **Jalankan sekarang**, dan **Ubah**.
- **Hasilnya dikabarkan** walau app sudah ditutup. Android bisa menundanya sampai HP dipakai lagi. HP yang membatasi app di belakang bisa menahannya; periksa di **Bantuan > Periksa masalah**.

### Agent mengusulkan otomasi

Cukup minta di chat, misalnya "cek tesnya tiap setengah jam, betulkan kalau gagal". Agent menyiapkan otomasinya di satu kartu: kapan jalannya, tugasnya, perintahnya, izinnya, dan biaya terbanyak dalam sehari.

- **Nyalakan** menyimpannya. Tanpa ketukan itu tidak ada yang jalan, juga di mode Bypass.
- **Ubah** mengirim arahanmu, lalu agent mengusulkannya lagi.
- Agent tidak bisa memilih Bypass untuk otomasi, dan otomasi tidak bisa membuat otomasi lain.

Usulan dan pilihan subagent perlu `griphub` 0.19.0 di server.

### Hemat kredit dengan perintah

Yang dicek berkali-kali tidak harus membangunkan agent setiap kali. Contohnya: tiap 30 menit jalankan `npm test`, dan bangunkan agent hanya bila gagal. Pengecekannya tidak memakai kredit, dan keluarannya ikut dibaca agent saat dibangunkan.

**Perintah saja** tidak memakai agent sama sekali, misalnya `npm audit` setiap pagi. Pilih kapan dikabari: bila gagal, bila keluarannya berubah, atau setiap kali. Hasilnya ada di riwayat otomasi itu, dan bisa diketuk.

- **Disetujui sekali.** Sebelum disimpan, perintah dan foldernya ditampilkan untuk kamu setujui. Kalau perintahnya diubah, kamu ditanya lagi.
- **Skrip yang berubah dihentikan.** Kalau skrip proyek yang dijalankannya sudah berbeda dari yang kamu setujui, otomasinya berhenti sampai kamu ketuk **Setujui lagi**.
- **Tidak semua perintah bisa.** Yang harus ditanyakan setiap kali, seperti menghapus berkas atau membaca berkas rahasia, ditolak. Yang lain jalan persis seperti kamu setujui, juga `git push`, jadi baca dulu perintahnya.
- **Paling lama 1 jam** sekali jalan, dan paling banyak dua perintah bersamaan. Yang lebih lama dihentikan dan dihitung gagal.
- **Selang paling rapat 5 menit.** Selagi app tertutup, hasilnya ditanyakan ke server paling sering tiap 30 menit supaya hemat baterai.

Lampiran belum bisa dijadwalkan. Perlu `griphub` 0.9.0 di server. Batas sehari, riwayat, **Jalankan sekarang**, dan pilihan bila butuh izin perlu 0.13.0. Selang, beberapa hari dan jam, serta perintah perlu 0.14.0.

## Meninjau, undo, dan git

- **Tinjau perubahan** membuka perubahan per berkas. Tahan satu baris untuk memberi arahan tentang baris itu, atau urungkan satu berkas saja.
- **Urungkan sampai sini** ada di menu tekan lama pesanmu. Daftar berkasnya tampil dulu, lalu pilih berkas, chat, atau keduanya. `/redo` membatalkannya. Untuk tugas yang kamu berikan langsung ke subagent, tekan lama laporannya.
- **Simpan ke git** menampilkan berkas yang berubah. Pilih berkasnya, tulis judul atau ketuk **Tuliskan judul**, lalu simpan. Berkas yang mungkin berisi rahasia ditandai. App tidak pernah melakukan `git push`.

Paket yang sudah dipasang, folder build, database, commit, dan yang sudah dikirim keluar tidak ikut kembali saat undo.

## Subagent, kerja latar, dan tes

**Subagent** mengerjakan tugas kecil di percakapan terpisah, misalnya mencari di banyak berkas, supaya konteks chat utamanya tidak penuh. Paling banyak sepuluh berjalan bersamaan di folder yang sama, dan masing-masing dibatasi 30 menit serta 10 kredit setiap kali bekerja. Kreditnya dihitung ke chat ini.

**Kerja latar** adalah perintah panjang yang jalan sambil agent melanjutkan yang lain, misalnya server pengembangan atau build. Paling banyak lima per chat, sampai 60 menit. Agent diberi tahu saat selesai.

- **Melihatnya:** ketuk cip **di latar** di atas kolom tulis, atau `/agents`. Di sana ada tugasnya, langkahnya, dan laporannya.
- **Menghentikannya:** dari layar yang sama. **Minta laporan sekarang** menyuruh subagent melaporkan yang sudah ia dapat tanpa menunggu selesai.
- **Memberi pesan selagi bekerja:** buka subagent-nya, lalu tulis di kolom bawah. Pesannya dibaca sebelum langkah berikutnya.
- **Tugas susulan:** tulis di kolom yang sama setelah ia selesai. Ia melanjutkan percakapannya sendiri, jadi masih ingat yang sudah dibaca, dan laporannya diteruskan ke agent utama.
- **Di latar:** agent bisa menaruh subagent baca saja di latar dan melanjutkan yang lain. Laporan yang datang berdekatan digabung dalam satu kartu; ketuk barisnya untuk membuka isinya.
- **Terputus:** kalau server mati di tengah jalan, subagent-nya ditandai terputus dan tidak diulang sendiri. Ketuk **Lanjutkan** untuk meneruskannya.
- **Subagent buatan sendiri:** ketuk **Atur subagent** di layar yang sama, atau **Pengaturan > Subagent**. Tulis kapan dipakai dan arahannya, lalu pilih model, perintah, folder, dan batasnya. Isinya hanya bisa mempersempit izin chat. Yang dari folder proyek dipakai setelah kamu setujui.
- **Memberi tugas langsung:** ketuk subagent-nya di **Atur subagent**, lalu tulis tugasnya. **Peninjau** boleh tanpa tugas: ia memeriksa perubahan yang belum di-commit, dan hanya membaca.
- **Undo** mencakup perubahan dari tugas susulan, tetapi tidak yang dibuat kerja latar.

Percakapan subagent tersimpan di server bersama chatnya, ikut saat dicadangkan, dan terhapus bersama chatnya. Pesan, tugas susulan, dan **Lanjutkan** perlu `griphub` 0.17.0 di server; subagent buatan sendiri dan Peninjau perlu 0.18.0.

**Tes proyek** dijalankan sendiri setelah agent mengubah kode, kalau perintahnya dikenali. Kalau gagal, agent mencoba memperbaiki sampai tiga putaran. Tes yang dihapus, dilewati, atau dilemahkan agent disebutkan di hasilnya.

- **Menjalankannya sendiri:** `/test`. Yang pertama kali di satu folder perlu izinmu.
- **Masih gagal:** ketuk **Minta agent memperbaiki**.
- **Perintahnya tidak dikenali:** isi `testCommand` di `.griphub-code/settings.json` pada proyek itu.

## Mengurus chat

Tekan lama chat di beranda, atau buka menu **⋯** di dalam chat, untuk mengganti nama, menyematkan, membisukan, mengarsipkan, fork, dan menghapus. Beberapa chat bisa dipilih sekaligus dari beranda.

- **Cari** menemukan chat menurut judul atau folder. Chat yang diarsipkan ada di sana, di bagian **Arsip**.
- **Media** mengumpulkan semua gambar, berkas, dan tautan dari satu chat. Tekan lama satu butir untuk lompat ke pesannya, membagikan, atau menyimpan. Perlu `griphub` 0.15.0 di server
- **Info chat** menampilkan isi konteks, kredit per model, batas chat, [otomasi](#otomasi), instruksi khusus, ingatan, skill, dan server MCP. Mengekspor chat ke Markdown juga dari sana.
- **Menghapus chat berlaku di mana-mana**, termasuk di server dan terminal. Berkas proyek tidak berubah.
- **Satu chat, satu tempat.** Chat yang sedang dibuka di terminal hanya bisa dibaca di HP. Tutup di terminal untuk melanjutkannya di sini.

## Instruksi, ingatan, skill, dan MCP

Empat cara membuat agent tahu lebih banyak tanpa kamu mengulang penjelasan. Semuanya ada di **Info chat**.

| Yang mana | Berlaku untuk | Kapan dipakai |
|---|---|---|
| `AGENTS.md` di folder proyek | Semua chat di proyek itu, untuk semua orang yang memakai reponya | Cara memasang, menguji, dan kebiasaan kode. Buat dengan `/init` |
| Instruksi khusus | Satu chat | Gaya atau peran, misalnya "jawab singkat dan pakai pnpm" |
| Ingatan | Satu proyek, atau semua proyek di server ini | Fakta pendek yang sering kamu ulang |
| Skill | Saat cocok dengan pekerjaannya | Petunjuk siap pakai yang lebih panjang |

- **Ingatan** diusulkan agent dan baru disimpan setelah kamu setujui. Tambahkan sendiri dengan `/memory`, lalu pilih **Untuk proyek ini** atau **Untuk semua**. Tersimpan di server, di luar repo, dan rahasia yang dikenali ditolak.
- **Skill** dipasang di server dengan `griphub skill add pemilik/repo/folder`. Agent membacanya sendiri saat perlu.
- **Server MCP** memberi agent alat tambahan, misalnya dokumentasi atau database. Tambahkan di server dengan `griphub mcp add`. Dari HP kamu bisa melihat alatnya, menyambungkannya ulang, atau mematikannya untuk satu chat. Setiap alat MCP ditanyakan dulu.

Skill, setelan, dan server MCP yang dibawa sebuah repo baru dipakai setelah kamu mempercayai foldernya, dan ditanyakan lagi kalau isinya berubah.

## Pencarian web

Agent mencari di web saat perlu fakta yang bisa berubah, misalnya versi terbaru sebuah paket atau arti pesan galat, lalu membuka halamannya. Sumbernya disebut di jawaban. Kamu juga bisa memintanya langsung: "cek di web versi terbaru Flutter".

- **Bawaannya** setiap pencarian memakai satu permintaan ke model yang punya pencarian, jadi ikut memakai kredit.
- **Dengan SearXNG** pencarian dikirim ke layanan pencari milikmu sendiri, tanpa permintaan model tambahan. Ini juga cara mencari di [endpoint sendiri](#endpoint-sendiri) yang modelnya tidak punya pencarian.
- Satu giliran dibatasi 100 pencarian. Kata pencarian yang tampak memuat kunci atau sandi ditolak sebelum dikirim.
- Isi halaman dan hasil pencarian diperlakukan sebagai data, bukan perintah. Itu mengurangi, bukan menghilangkan, risiko halaman yang mencoba mengarahkan agent.

### Memakai SearXNG

Perlu `griphub` 0.12.0 di server, dan SearXNG yang bisa dijangkau dari server itu.

1. Di SearXNG, nyalakan format JSON: tambahkan `json` ke `search.formats` di `settings.yml`, lalu mulai ulang. Bawaannya hanya HTML, dan tanpa ini pencarian gagal dengan status 403.
2. Di terminal server, buka `griphub`, ketik `/settings`, lalu isi **Layanan pencarian SearXNG** dengan alamatnya, misalnya `http://127.0.0.1:8888`.
3. Buka chat baru dari HP dan minta agent mencari sesuatu.

Alamatnya berlaku untuk chat yang dibuka setelah itu. Kosongkan untuk kembali ke pencarian bawaan model. Berkas proyek tidak bisa mengubah alamat ini.

## Backup chat

Chat, ingatan, dan setelan ada di server, jadi cadangannya dibuat dari terminal di sana. Pengingat **Backup chat** muncul kalau sudah 30 hari tanpa backup dan ada chat baru sejak itu.

- **Sekali:** `griphub backup` membuat satu berkas di folder home. Tambahkan `--encrypt` untuk menguncinya dengan passphrase.
- **Setiap hari:** `griphub backup --github --daily` menyimpannya ke repo GitHub privat, selalu terkunci.
- **Memulihkan:** `griphub restore`, di mesin yang sama atau yang baru.

Rinciannya di [panduan cadangan](cadangan.md). Setelan dan draf di HP ini disimpan terpisah lewat **Pengaturan > Cadangan app**.

## Pindah dari OpenCode

`griphub import opencode` menyalin chat OpenCode menjadi chat GripHub Code. Jalankan di server; beberapa detik kemudian chatnya muncul di beranda HP dan bisa dilanjutkan dari sana. Perlu `griphub` 0.12.0 di server dan OpenCode 2.

| Di terminal server | Gunanya |
|---|---|
| `griphub import opencode` | Memilih satu sesi dari daftar |
| `griphub import opencode <id>` | Mengimpor sesi dengan id itu |
| `griphub import opencode --file sesi.json` | Mengimpor hasil `opencode session export`, juga dari mesin lain |

- **Yang ikut:** pesan, jawaban, pikiran, langkah beserta hasilnya, gambar, judul, dan ringkasan chat panjang. Berkas selain gambar hanya disebut jenisnya.
- **Yang tidak ikut:** titik undo, dan biaya di OpenCode. Kredit chat itu mulai dari nol.
- **Folder:** mengikuti folder sesi aslinya. Kalau folder itu tidak ada di server, dipakai folder tempat kamu menjalankan perintahnya. Sebutkan yang lain dengan `--cwd /folder/proyek`.
- **Model:** chat dilanjutkan dengan model yang kamu pilih di sini, bukan model lamanya.
- **Periksa dulu** dengan `--dry-run`. Pangkas chat yang sangat panjang dengan `--last 50` atau `--max-tool-output 20`.
- **Tidak menimpa:** sesi yang sudah diimpor ditolak. Hapus chatnya dulu kalau mau mengulang.

Chat aslinya di OpenCode tidak berubah. Kalau ada kunci atau sandi di dalamnya, kamu diberi tahu saat mengimpor.

## Biaya dan model

- Ketuk saldo di beranda untuk melihat sisa kredit, tanggal hangusnya, dan batas harian.
- Batas satu chat ada di **Info chat**. Bawaannya 50 kredit. Menaikkan atau mematikan batas perlu kunci layar HP.
- Di bawah setiap jawaban ada lama giliran, kecepatan model menulis (`tok/s`), kredit, dan modelnya. `tok/s` dihitung dari token keluaran selama model menulis saja, tanpa menunggu, tool, dan berpikir yang disebut terpisah oleh penyedianya. Kalau tidak terukur, misalnya jawabannya tiba sekaligus atau dihentikan, angkanya tidak ditampilkan. Perlu `griphub` 0.5.3 di server.
- Layar model bisa diurutkan menurut yang termurah, tercepat, terpopuler, atau konteks terbesar, dan model bisa dijadikan favorit. **Pintar** memilih yang termurah yang sanggup.

Mengisi saldo dilakukan di portal GripHub atau dengan `/topup` di terminal.

### Cara biaya dihitung

- Setiap permintaan ditagih yang lebih besar antara tarif token dan minimum model itu, lalu dipotong diskon tingkat akun.
- Angka dengan `~` masih perkiraan. Tanpa `~` berarti sudah dari catatan router.
- Agent bertanya saat pemakaian chat sampai 90% dari batasnya, dan berhenti di batas itu. Satu permintaan yang sudah terkirim bisa sedikit melewatinya.
- Chat yang panjang membawa isi lama di setiap permintaan. Chat diringkas sendiri begitu konteksnya penuh, atau sekarang juga dengan `/compact`.

### Menghemat kredit

- **Biarkan Pintar yang memilih.** Modelnya naik kelas hanya kalau yang murah gagal. Alasan pilihan terakhirnya ada di **Info chat**.
- **Turunkan tingkat berpikir** untuk pekerjaan sederhana, seperti mengganti teks.
- **Mulai chat baru** untuk pekerjaan yang berbeda, daripada melanjutkan chat lama yang isinya sudah panjang.
- **Sebut berkasnya** dengan `@`, supaya agent tidak perlu mencari.
- **Pasang batas harian** dari layar saldo. Batas itu berlaku untuk semua chat di server ini.
- **Tanya saat giliran boros** di layar yang sama menghentikan agent dan bertanya kalau satu giliran jauh lebih mahal dari biasanya. Bisa dimatikan.

## Endpoint sendiri

Server bisa memakai API lain yang kompatibel dengan OpenAI, misalnya OpenRouter, LiteLLM, atau Ollama, sebagai ganti GripHub Router. Atur di terminal server lewat `/settings`, di **Endpoint API khusus**. Kuncinya disimpan terpisah dan tidak pernah dikirim ke GripHub.

Yang berbeda di app:

- **Tanpa saldo dan kredit.** Saldo, batas kredit, dan widget kredit tidak berlaku. Biayanya ditagih penyediamu.
- **Otomasi** dibatasi lama kerja, bawaannya 30 menit, bukan kredit.
- **Daftar model** datang dari penyediamu. Kemampuan yang tidak disebut penyedianya ditulis "belum diketahui", dan modelnya tetap bisa dicoba.
- **Pencarian web** hanya jalan kalau ada model yang punya pencarian, atau kalau kamu memasang [SearXNG](#pencarian-web).

## Notifikasi dan sinyal putus

Notifikasi datang lewat sambungan ke servermu sendiri, tanpa Google. App memberi tahu saat agent menunggu izin, selesai, atau gagal. Izin yang cukup diketuk bisa dijawab dari notifikasi, setelah HP dibuka kuncinya.

Di layar kunci, dan saat kunci app nyala, notifikasi hanya menyebut keadaannya tanpa isi chat: **Selesai**, **Berhenti sebelum selesai**, **Agent bertanya**, atau **Agent menunggu jawabanmu**. Chat yang kamu hentikan sendiri tidak dikabarkan. Kalau balasanmu dari notifikasi tidak sampai ke server, notifikasinya bilang begitu dan tulisannya menunggu di kolom tulis chat itu.

Selama ada chat yang bekerja, Android menampilkan satu notifikasi tetap, tanda bahwa sambungannya dijaga. Penjagaan berhenti setelah 10 menit menunggu jawabanmu, atau 15 menit server tidak terjangkau. Kalau tidak ada yang bekerja, sambungan diputus 60 detik setelah app ditinggalkan. Kalau ada [otomasi](#otomasi), Android membangunkan app sebentar setelah waktunya tiba.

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
| Pengingat kerja | Izin yang 30 menit belum dijawab, otomasi besar yang akan mulai, kuota pulih, kredit menipis, perubahan yang belum di-commit, kerjaan terakhir, dan buatanmu sendiri |
| Jeda sehat | 90 menit bekerja tanpa jeda, agent yang bekerja lebih dari 10 menit, dan lewat tengah malam |
| Keamanan dan perawatan | Kunci yang kamu tempel di chat, masalah server, backup, versi baru, dan model yang lebih murah |
| Rekap mingguan | Senin pukul 08.00 WIB |

- **Yang menyala dari awal:** izin, otomasi besar, buatanmu sendiri, kunci, dan masalah server. Selebihnya kamu yang menyalakan.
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
| Otomasi | Semua [otomasi](#otomasi) di server ini |
| Notifikasi | Kabar dari chat, jenis [pengingat](#pengingat), dan jam tenang |
| Widget | Memasang [sembilan widget](#widget) di layar utama HP, dan memilih warnanya |
| Kunci app | Minta sidik jari atau PIN HP saat dibuka. Notifikasi juga tidak menyebut isi chat |
| Ruang simpan | Mengosongkan salinan chat di HP. Chatnya tetap ada di server |
| Cadangan app | Menyimpan setelan dan draf di HP ke berkas, dan memulihkannya. [Yang ikut dan tidak](cadangan.md#app-android) |
| Bantuan | Panduan ini, arti ikon dan gestur, pemeriksaan masalah, dan bertanya ke agent soal app |
| Yang baru | Catatan versi, dan pemeriksaan versi baru: sehari sekali ke GitHub, bisa dimatikan. App tidak memasang apa pun sendiri |

## Keamanan dan privasi

| Yang disimpan | Di mana |
|---|---|
| Chat, berkas proyek, ingatan, setelan agent | Di servermu |
| Kunci API | Di servermu. HP tidak pernah menerimanya |
| Kunci SSH milik HP | Di HP, tidak ikut cadangan apa pun |
| Salinan chat yang pernah dibuka | Di HP, paling besar 50 MB. Kosongkan di **Pengaturan > Ruang simpan** |
| Gambar dan berkas yang kamu kirim | Di server, paling lama tujuh hari |

- **Yang dibaca model:** pesanmu, instruksi, dan isi berkas yang dibuka agent dikirim ke GripHub Router dan penyedia modelnya, atau ke endpoint yang kamu pasang.
- **Tidak ada pelacakan** pemakaian. Notifikasi dan pengingat juga tidak lewat pihak ketiga.
- **Kunci HP dibatasi:** lewat SSH ia hanya bisa membuka layanan griphub, bukan terminal, dan tidak bisa menyalin berkas atau meneruskan port.
- **HP yang tersambung bisa menyuruh agent dan menyetujui izin,** jadi jaga seperti terminal yang terbuka. Nyalakan **Kunci app**.
- **Ekspor chat** menyamarkan yang mirip rahasia. Pengenalannya berdasarkan bentuk, jadi baca lagi sebelum membagikannya.

Rincian lengkapnya ada di [penjelasan keamanan](keamanan.md) dan [privasi](privasi.md).

## Memperbarui app dan server

App dan `griphub` di server diperbarui terpisah. Keduanya tetap saling mengerti kalau versinya berbeda, tetapi fitur baru sering perlu keduanya. **Periksa masalah** menyebut versi yang disarankan.

1. **Server dulu:** jalankan `griphub update`. Chat, ingatan, dan setelan disimpan otomatis sebelumnya. Layanan menunggu semua chat diam, baru berganti versi, dan app tersambung lagi sendiri.
2. **Lalu app:** unduh APK terbaru, dan pasang di atas yang lama. Chat, draf, sambungan server, dan widgetnya tetap ada.

- **Versi barunya bermasalah?** `griphub server kembali` memakai lagi versi sebelumnya di layanan.
- **Data kembali ke sebelum pembaruan:** `griphub restore --last`.
- **Diberi tahu:** app memeriksa versi baru sehari sekali. Memasangnya selalu kamu.

## Gestur dan tanda

| Gestur | Gunanya |
|---|---|
| Tekan lama pesan atau jawaban | Menyalin, memilih teks, mengutip, fork, atau mengurungkan sampai di sana |
| Tekan lama chat di beranda | Mengganti nama, menyematkan, mengarsipkan, menghapus, atau memilih beberapa |
| Tarik daftar ke bawah | Mengambil yang terbaru dari server |
| Geser panel ke bawah | Menutup menu. Pertanyaan agent hanya terlipat dan tetap menunggu |
| Tahan tombol di kartu | Menyetujui yang tidak bisa dikembalikan |
| Tahan tombol kirim | Mengirim pesannya nanti atau secara rutin |
| Tahan satu baris perubahan | Memberi arahan tentang baris itu |

Warna punya arti yang sama di mana-mana: oranye berarti menunggu kamu, hijau selesai atau tersambung, dan merah gagal, menghapus, atau Bypass. Arti setiap ikon ada di **Bantuan > Gestur, ikon, dan perintah**.

## Pertanyaan yang sering muncul

**Apakah agent berhenti kalau HP mati atau app ditutup?**
Tidak. Agent jalan di server. HP hanya perlu menyala saat kamu ingin melihat atau menjawab.

**Bisakah satu chat dibuka di dua HP?**
Bisa. Keduanya melihat isi yang sama, dan yang menjawab lebih dulu yang berlaku.

**Bisakah saya melanjutkan chat dari terminal di HP, atau sebaliknya?**
Bisa, satu tempat pada satu waktu. Tutup di terminal, lalu lanjutkan di HP. Di terminal, `griphub -r` menampilkan chat proyek itu, termasuk yang dibuat dari HP.

**Apakah perlu membuka port tambahan di server?**
Tidak. App hanya memakai SSH yang sudah ada.

**Apakah app melakukan `git push`?**
Tidak dari tombolnya. Agent bisa melakukannya kalau kamu minta, setelah kamu menyetujui kartunya.

**Kenapa pesan saya tertulis "Dikirim begitu tersambung"?**
HP sedang tidak tersambung. Pesannya tersimpan di HP dan terkirim sekali saja begitu sinyal kembali, juga kalau app sempat ditutup.

**Kenapa ada pesan lama di kolom tulis beranda?**
Versi app sebelum 0.13.0 kadang menyisakan pesan yang tidak pernah bisa terkirim. Tulisannya dikembalikan supaya kamu bisa mengirimnya lagi atau menghapusnya.

**Apa bedanya mengarahkan dan mengantre?**
Arahan dibaca agent di langkah berikutnya dan bisa mengubah yang sedang dikerjakan. Antrean baru dibaca setelah giliran itu selesai.

**Bisakah dipakai tanpa server?**
Tidak. Agent perlu mesin Linux yang bisa dijangkau HP lewat SSH.

**Apakah ada versi iPhone?**
Belum ada.

## Istilah

| Istilah | Artinya |
|---|---|
| Agent | Program di server yang membaca kode, mengubah berkas, dan menjalankan perintah dengan bantuan model |
| Giliran | Satu pesanmu dan semua yang dikerjakan agent sampai menjawab |
| Konteks | Semua yang dibawa ke model di setiap permintaan: pesan, jawaban, dan isi berkas yang dibuka |
| Token | Potongan kata yang dihitung model. Tarif dan konteks memakai satuan ini |
| Pintar | Pilihan otomatis: model termurah yang sanggup untuk setiap pesan |
| Fork | Chat baru yang menyalin isi chat lama sampai satu titik |
| Sandbox | Kurungan untuk perintah agent di server, supaya tidak menyentuh yang di luar proyek |
| Layanan | `griphub server`, yang menjaga chat tetap jalan dan menerima sambungan HP |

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
| Folder ini sedang dipakai | Chat lain masih mengubah folder yang sama. Buka chat itu, atau ketuk **Tetap mulai** |
| Sedang dibuka di terminal | Tutup chatnya di terminal, atau salin ke chat baru di HP |
| Pencarian web gagal dengan status 403 | Format JSON di SearXNG belum menyala. Caranya di [Pencarian web](#pencarian-web) |
| Notifikasi datang terlambat | Izinkan pemakaian baterai tanpa batas untuk app ini di setelan Android |
| Pesan belum terkirim | Baca sebabnya di kartu. Tulisannya kembali ke kolom tulis, jadi bisa langsung dikirim lagi |
| APK tidak bisa dipasang di atas yang lama | APK dari sebelum 24 Desember 2026 memakai kunci lain. Hapus dulu yang lama, lalu sambungkan lagi |

**HP hilang:** jalankan `griphub perangkat` di server untuk melihat daftarnya, lalu `griphub perangkat cabut <nama>`. Sambungannya putus saat itu juga. Kalau app-nya memakai beberapa server, cabut di setiap server.

Kesalahan app disimpan di **Pengaturan > Catatan galat** dan tidak dikirim ke mana pun. Baca dulu isinya sebelum kamu salin ke [Issue](https://github.com/seseegy/ghc/issues).
