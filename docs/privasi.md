# Privasi: ke mana kodemu dikirim

Isi chat, termasuk kode yang dibaca agent, dikirim ke GripHub Router dan penyedia modelnya. Tanpa itu, model tidak bisa bekerja. GripHub Code sendiri tidak punya server lain dan tidak melacak pemakaian. Bila kamu memasang [endpoint khusus](#yang-dikirim-ke-router), isi chat dikirim ke alamat itu, bukan ke GripHub Router.

Halaman ini menjelaskan yang dilakukan program di repo ini, per 27 Desember 2026 (`griphub` 0.6.0 dan app 0.4.0). Penyimpanan di router dan penyedia model diatur pihak masing-masing; lihat [yang belum bisa dipastikan](#yang-belum-bisa-dipastikan).

> **In short:** your chat, including the code the agent reads, is sent to GripHub Router and its model providers. If you set your own endpoint, it goes there instead. GripHub Code has no other server and no usage tracking. Chats, settings and memory stay in `~/.griphub-code` on your device. What the router and the providers keep is listed below as an open question.

## Yang dikirim ke router

Semua permintaan model menuju `https://griphubrouter.web.id`. Router meneruskannya ke penyedia model yang dipakai. Pada Otomatis (Pintar), modelnya dipilih per pesan, jadi penyedianya bisa berganti di satu chat.

Bila kamu memasang endpoint khusus (`GRIPHUB_BASE_URL` atau setelan `baseUrl`), semua yang disebut di tabel bawah dikirim ke alamat itu dengan kunci endpoint khusus (`GRIPHUB_CUSTOM_API_KEY` atau `~/.griphub-code/credentials-custom-<sidik alamat>.json`), bukan ke GripHub Router. Kebijakan penyimpanan di endpoint itu diatur pemiliknya. griphub tidak mengirim kunci endpoint khusus ke GripHub Router dan tidak memanggil portal akun GripHub saat mode itu aktif.

| Isi | Kapan |
|---|---|
| Pesanmu, jawaban sebelumnya, dan ringkasannya | Setiap permintaan |
| Isi berkas, hasil pencarian, dan keluaran perintah yang dibaca agent, juga lewat subagent | Setelah agent membacanya, lalu ikut di permintaan berikutnya selama masih di konteks |
| Berkas dan gambar yang kamu lampirkan, dan keluaran `!perintah` (`!!perintah` tidak dikirim) | Saat kamu mengirimnya |
| `AGENTS.md` atau `CLAUDE.md`, instruksimu dari `/prompt`, ingatan yang kamu setujui, dan daftar skill | Setiap permintaan di chat |
| Letak folder proyek, yang bisa memuat nama akunmu, dan jenis sistem operasi | Setiap permintaan di chat |
| Perubahan kode, nama berkas, beberapa judul commit, dan pesan terakhirmu | Saat meminta pesan commit lewat `/commit` |
| Kata pencarian | Saat agent mencari di web |
| Kunci API | Setiap permintaan yang memerlukan akun, untuk mengenali akunmu |
| Id acak chat | Bersama permintaan chat, untuk cache |

Saldo, pemakaian, daftar model, dan pengumuman juga dibaca dari router.

## Yang ditahan dulu

- Berkas rahasia seperti `.env` dan `~/.ssh` ditanyakan sebelum dibaca agent. Mode skrip menolaknya, dan mode Bypass semua tidak bertanya.
- Isi berkas, keluaran perintah agent, dan hasil MCP yang tampak memuat kunci atau token ditanyakan sebelum dikirim. Mode skrip menyamarkannya. Untuk pesan commit, rahasia yang dikenali disamarkan.
- Pengenalannya berdasarkan bentuk, jadi bisa meleset. Yang kamu ketik sendiri (termasuk `/prompt`), keluaran `!perintah`, dan isi `AGENTS.md` tidak disaring seperti itu.

Cara paling pasti supaya sebuah berkas tidak dikirim: jangan simpan di folder yang dibuka agent. Batas lainnya ada di [batas keamanan](keamanan.md).

## Yang dihubungi selain router

| Ke mana | Kapan | Yang dikirim |
|---|---|---|
| GitHub | Mencari versi baru saat chat dibuka, paling sering sekali sehari; memasang, memperbarui, dan mengambil skill | Tidak ada isi chat atau kode |
| GitHub, lewat `gh` atau API publiknya | Saat jawaban yang memuat tautan repo, PR, issue, atau commit dibuka di app Android; bisa dimatikan di **Pengaturan > Pratinjau tautan** | Nama repo dan nomornya |
| Situs yang tautannya kamu ketuk di bawah jawaban | Untuk membaca judulnya, sekali | Alamat halamannya |
| npm | Memasang dan memperbarui | Nama paket pendukung |
| Situs yang dibuka agent | Saat agent membaca halaman web, langsung dari perangkatmu | Alamat halamannya |
| `api.ipify.org`, atau `icanhazip.com` bila yang pertama tidak menjawab | `griphub hp`, bila IP publik server belum diketahui | Tidak ada, selain alamat IP yang memang terlihat |
| SearXNG yang kamu pasang di setelan | Saat agent mencari di web, sebagai ganti model yang punya pencarian | Kata pencariannya, yang diteruskan SearXNG ke mesin pencari |
| Server MCP yang kamu pasang | Saat agent memakai tool-nya, setelah kamu setujui | Isi panggilan tool itu |
| Server atau repo sinkronmu | `griphub pair`, `attach`, `pull`, `send` | Chat dan perubahan kode yang kamu pindahkan |
| Repo GitHub privatmu, atau mesin yang kamu sebut | `griphub backup --github` (juga setiap hari bila dinyalakan), `griphub backup --to` | [Cadangan](cadangan.md) chat, ingatan, dan setelan, dikunci sebelum dikirim |

Setiap pihak yang dihubungi melihat alamat IP-mu, termasuk router. Perintah yang kamu izinkan, misalnya `git push` atau `npm ci`, bisa menghubungi alamat lain.

## Yang disimpan di perangkatmu

Semuanya di `~/.griphub-code`, kecuali yang disebut lain:

- **Chat:** isi lengkap, sampai kamu menghapusnya.
- **Titik simpan untuk `/undo`:** salinan berkas proyek, sekitar 30 hari.
- **Setelan, izin, dan ingatan.**
- **Simpanan sebelum pembaruan:** salinan chat, ingatan, dan setelan dari tiga `griphub update` terakhir, tanpa kunci.
- **Simpanan saldo dan daftar model.**
- **Log galat:** kunci disamarkan.
- **Kunci API:** di keychain bila ada, selain itu di berkas yang hanya bisa dibaca akunmu.
- **Gambar dan berkas yang dikirim dari HP:** di server, paling lama tujuh hari.
- **Layanan server:** daftar HP yang tersambung dan log tanpa isi chat, perintah, atau nama berkas.
- **Keluaran perintah yang panjang:** di folder sementara sistem, `griphub-code-<id akun>`.

Menghapus: `/delete` untuk satu chat, `griphub logout` untuk kunci, dan `rm -rf ~/.griphub-code` untuk semuanya. Yang sudah dikirim tidak ikut terhapus.

## App Android

Chat dan kunci API ada di servermu, bukan di app, jadi yang ditulis di atas berlaku untuk server itu. App berhubungan dengan servermu lewat SSH, tanpa perantara, juga untuk notifikasi. Selain itu ia hanya membuka GitHub untuk memeriksa versi baru, paling sering sekali sehari dan bisa dimatikan, dan situs yang kamu buka sendiri: gambar dari internet di jawaban baru dimuat setelah diketuk. Foto yang kamu kirim dibuat ulang di HP, jadi lokasi dan data kameranya tidak ikut. Salinan chat disimpan di HP dan tidak ikut cadangan Android. Berkas dari **Cadangan app** berisi setelan dan drafmu apa adanya. Catatan galat app tetap di HP sampai kamu menyalinnya sendiri.

## Laporan masalah

`/report` menampilkan isinya dulu dan tidak mengirim apa pun. Isinya versi, sistem, hasil pemeriksaan, model, mode, dan 40 baris terakhir log galat. Isi chat dan saldo tidak dimasukkan; kunci, alamat email, dan letak folder home disamarkan. Log galat bisa menyebut nama berkas, jadi baca dulu sebelum ditempel di tempat umum.

## Yang belum bisa dipastikan

Situs router menyatakan bahwa isi prompt tidak disimpan sebagai teks penuh, dan yang dicatat hanya model, jumlah token, lama, status, dan kunci yang dipakai (tanya jawab di [griphubrouter.web.id](https://griphubrouter.web.id), dibaca 25 Desember 2026). Itu pernyataan pengelola router; kode di repo ini tidak bisa membuktikannya.

Yang belum ada jawabannya:

- Apakah router menyimpan sebagian isi permintaan atau jawaban, misalnya saat terjadi galat, dan berapa lama.
- Berapa lama catatan pemakaian disimpan, dan cara meminta penghapusannya.
- Perusahaan mana saja yang menerima isi permintaan untuk setiap model, dan di negara mana.
- Apakah penyedia itu menyimpan isinya atau memakainya untuk melatih model.

Sampai ini terjawab, anggap isi yang dikirim bisa disimpan pihak lain, dan jangan pakai untuk kode yang tidak boleh keluar.
