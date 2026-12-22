# Rencana kerja GripHub Code

Dibuat 22 Desember 2026. Sumber: [projectghc.md](../projectghc.md) (rancangan) dan [temuan.md](temuan.md) (hasil Tahap 0). Rencana ini diperbarui setiap kali satu bagian selesai.

## Ringkasan satu layar

**Tujuan Tahap 1:** `griphub` bisa dipasang di VPS dan dipakai kerja dari masuk sampai commit, dengan izin, undo, dan batas kredit.

| Bagian | Yang bisa kamu lakukan setelahnya | Keadaan |
|---|---|---|
| **M1** Masuk, saldo, model | Masuk, lihat saldo, pilih model, kirim pesan | selesai |
| **M2** Chat, izin, undo | Bekerja di proyek dengan aman dan membatalkan perubahan | selesai |
| **M3** Router Pintar, batas, ringkas | Tidak perlu memilih model, dan biaya terjaga | selesai |
| **M4** Rencana, skrip, dua bahasa | Mode rencana, `-p` untuk CI, bahasa Inggris | selesai |
| **M5** Uji syarat selesai | Empat syarat Tahap 1 terbukti, tampilan diperiksa di semua lebar | selesai |
| **M6** Pasang di VPS | Satu perintah pasang, satu perintah hapus | selesai |
| **M7** Pekerjaan nyata | Kamu mencoba satu tugas kecil dengan batas kredit | menunggu kamu |

- **Cakupan:** 51 fitur P1 dari rancangan bagian 4, masing-masing ada tepat sekali di [daftar periksa](#daftar-periksa-p1).
- **Risiko terbesar:** biaya model Claude bisa jauh di atas yang dikirim, dan tampilan di aplikasi SSH HP belum pernah dilihat. Penanganannya ada di [Risiko](#risiko).
- **Yang butuh kamu:** hanya M7, memakai key dan saldomu sendiri di VPS. Merge ke `main`, rilis, dan npm menunggu persetujuanmu.

---

## Dasar teknis

Semua bagian memakai pilihan yang sama:

| Hal | Pilihan | Alasan |
|---|---|---|
| Mesin | pi 1.11.0, dikunci | Menutup tiga celah pustaka di 1.10.0. Format chat tetap versi 3, sama dengan app (pi 1.10.0) |
| Lapisan | `core` tanpa tampilan, `cli` untuk ekstensi dan layar | `core` bisa dipakai app kelak |
| Permintaan ke router | Satu gerbang di `cli/src/agent/gateway.ts` | Batas kredit, coba ulang, pindah model, dan catatan biaya diperiksa di satu tempat, termasuk saat meringkas |
| Tampilan | Dibuat sendiri di atas `pi-tui`; pi hanya dipakai sebagai mesin lewat SDK-nya | Menambal layar bawaan pi (rencana awal) akan menyisakan menu Inggris, tanda `$`, dan bagian yang rusak saat pi berubah |
| Kartu | Satu komponen untuk semua kartu | Izin, model, undo, batas, dan setelan berperilaku sama |
| Layar | Layar penuh sejak `0.1.0-uji.2`: chat digulir di atas, kolom tulis dan status tetap di bawah | Permintaan pengguna setelah mencoba di HP. Mouse tidak diminta, karena di Termux itu membuat ketukan tidak lagi membuka keyboard |

---

## M1. Masuk, saldo, dan pemilih model

**Fitur:** masuk pertama kali, penyimpanan kunci, kunci lewat environment, tolak kunci di argumen, keluar, saldo di baris status, warna saldo, isi saldo, daftar model, pemilih model, kesehatan model, tingkat berpikir, hanya model GripHub, `/doctor`, pengumuman, pembaruan.

| | Isi |
|---|---|
| **Layar** | Empat layar masuk (bahasa, kunci, cara kerja, percaya folder). Layar awal dengan contoh atau tiga chat terakhir. Baris status. Kartu model dengan pencarian. Kartu isi saldo dengan tautan dan QR |
| **Keadaan** | Memuat, simpanan lama (diberi tanda), tanpa koneksi, kunci ditolak, saldo habis, model mati |
| **Lebar sempit** | Baris status membuang petunjuk, cabang, folder, konteks, lalu model. Mode dan saldo dibuang paling akhir. Tabel model menjadi dua kolom di bawah 80 |
| **Mesin** | `core/{settings,keychain,notices}.ts`; `cli/{services,info,terminal,update}.ts`, `cli/ui/{app,onboarding,commands,cards,card,status,style,qr}.ts` |
| **API** | `/v1/credits`, `/api/user-usage`, `/v1/models`, `/api/portal/model-status`, `/api/public/messages` |
| **Bergantung pada** | Tahap 0 |
| **Diuji dengan** | Router tiruan: kunci salah, saldo 0, router mati, daftar model kosong. Proses sungguhan di terminal semu |
| **Selesai bila** | Pengguna baru tanpa folder data bisa masuk lalu mendapat jawaban pertama di bawah satu menit |

## M2. Chat, kartu izin, dan undo

**Fitur:** biaya per giliran, `@berkas`, `/` perintah, `!perintah`, tempelan panjang, gambar, pesan saat agent bekerja, draf, riwayat, editor luar, tool dasar, potong hasil tool, notifikasi, titik simpan otomatis, `/undo`, yang tidak bisa diurungkan, batas folder, lanjutkan chat, cabang chat.

| | Isi |
|---|---|
| **Layar** | Kolom tulis, satu baris per tool, diff, baris kerja dengan detik berjalan, baris akhir giliran. Kartu izin, kartu undo, daftar chat |
| **Keadaan** | Diam, bekerja, menunggu izin, dihentikan, gagal. Keberhasilan terlipat, kegagalan terbuka |
| **Lebar sempit** | Kartu selebar layar, petunjuk tombol disembunyikan di bawah 60. Di bawah 40 tanpa kotak |
| **Mesin** | `core/checkpoints.ts` (repo git terpisah), `core/files.ts` (pencarian berkas), `core/output.ts` (potong awal dan akhir); `cli/agent/{engine,tools}.ts`, `cli/attach.ts`, `cli/ui/{blocks,editor,history}.ts` |
| **API** | `/v1/responses`, `/v1/messages`, `/v1/chat/completions` mengalir, dan `/api/user-usage/requests` untuk biaya nyata |
| **Bergantung pada** | M1 (kartu, tema, setelan) |
| **Diuji dengan** | Undo untuk berkas baru, diubah, dihapus, diganti nama, biner, dan folder tanpa git. Kartu izin untuk karakter kontrol, perintah panjang, dan tombol yang ditekan terlalu cepat |
| **Selesai bila** | Undo mengembalikan semua berkas yang diubah agent, byte demi byte |

## M3. Router Pintar, batas kredit, dan ringkas otomatis

**Fitur:** `/cost`, batas per sesi, batas harian, saldo habis, Otomatis (Pintar), model cadangan, ringkas otomatis, pengaman ringkas.

| | Isi |
|---|---|
| **Layar** | Kartu batas 90%, kartu saldo habis, baris pindah model, hitung mundur saat ramai, rincian `/cost`, alasan pilihan Router Pintar |
| **Keadaan** | Di bawah batas, 90%, 100%, saldo habis, ramai, model penuh, koneksi putus di tengah jawaban |
| **Lebar sempit** | Tabel `/cost` menjadi daftar di bawah 80 |
| **Mesin** | `core/{budget,smartrouter,ledger,agentguard}.ts`; `cli/agent/gateway.ts` |
| **API** | Header batas laju, bentuk galat router, log permintaan |
| **Bergantung pada** | M1 (tarif, kesehatan) dan M2 (giliran, kartu) |
| **Diuji dengan** | Batas terhadap pemakaian nyata dari router tiruan, termasuk model dengan tambahan token tersembunyi. Setiap galat di rancangan 7.5 dan 7.6 |
| **Selesai bila** | Tidak ada permintaan yang dikirim setelah batas tercapai, dan teks batas menyebut berapa yang bisa terlewat |

## M4. Mode rencana, mode skrip, dan dua bahasa

**Fitur:** baca paralel, batas per permintaan, rem berputar-putar, langkah kerja, mode rencana, aturan proyek, skill, `/report`.

| | Isi |
|---|---|
| **Layar** | Rencana bernomor dengan Setujui & jalankan / Ubah / Keluar. Baris langkah di atas kolom tulis. Kartu arahan saat berputar-putar. Laporan yang ditampilkan dulu. Semua teks dalam bahasa Indonesia dan Inggris |
| **Keadaan** | Folder belum dipercaya, isi folder berubah, rencana diubah |
| **Mesin** | `core/{agentguard,trust,untrusted}.ts`; `cli/agent/prompt.ts`; `cli/run.ts` untuk `-p`, `--json`, dan kode keluar |
| **API** | Tidak ada yang baru |
| **Bergantung pada** | M2 (izin) dan M3 (`--max-credits`) |
| **Diuji dengan** | Setiap kode keluar 0 sampai 7, 130, dan 143. Tepat satu peristiwa penutup. Teks yang hilang di salah satu bahasa membuat tes gagal |
| **Selesai bila** | `-p` tidak pernah menunggu masukan, dan setiap kode keluar terbukti |

## M5. Uji syarat selesai

1. Pengguna baru masuk dan mendapat jawaban pertama dalam satu menit.
2. Satu pekerjaan nyata berjalan dari awal sampai commit.
3. Undo mengembalikan semua berkas yang diubah agent.
4. Kunci API tidak ada di log, riwayat chat, maupun environment perintah.

Ditambah: tampilan direkam di 40, 60, 80, dan 120 kolom, gelap, terang, dan tanpa warna, lalu dilihat satu per satu. Kegagalan dicoba seperti pengguna baru: kunci salah, saldo habis, koneksi putus, model penuh, terminal sempit, `Ctrl+C` di tengah kerja.

**Selesai bila** semua baris di daftar periksa punya bukti, atau ditulis terus terang sebagai kurang.

## M6. Perintah pasang untuk VPS

- Satu perintah, tanpa root, memasang dari cabang GitHub ke folder pengguna.
- Tidak menyentuh `~/.griphub` (agent server app) dan `~/.pi`.
- Ada perintah hapus. Data dan kunci hanya ikut terhapus bila diminta.
- Diuji di akun Linux baru yang kosong dengan Node 22, tanpa Node, dan dengan Node terlalu lama. Bukan container: Docker tidak bisa dijalankan di tempat uji.

**Selesai bila** pasang, jalankan, perbarui, dan hapus berhasil di akun kosong.

## M7. Satu pekerjaan nyata

Kamu menjalankannya di VPS dengan key dan saldomu. Sebelumnya saya sebutkan perkiraan biayanya, dan batas sesi dipasang lebih dulu.

---

## Daftar periksa P1

Keadaan: `[ ]` belum, `[x]` selesai dan terbukti. Kolom bukti menunjuk tes atau rekaman layar. Fitur di luar bagian 4 ada di tabel kedua.

| | Rancangan | Fitur | Bagian | Bukti |
|---|---|---|---|---|
| [x] | 4.1 | Masuk pertama kali | M1 | `test/tui.test.ts` no. 1 |
| [x] | 4.1 | Penyimpanan kunci | M1 | `core/test/tahap1.test.ts` (keychain), `test/tui.test.ts` no. 1 (berkas 0600). Keychain macOS asli belum dicoba |
| [x] | 4.1 | Kunci lewat environment | M1 | `test/agent.test.ts`, `test/tui.test.ts` no. 4 |
| [x] | 4.1 | Tolak kunci di argumen | M1 | `test/tui-lain.test.ts` |
| [x] | 4.1 | Keluar | M1 | `test/tui-lain.test.ts` |
| [x] | 4.2 | Saldo di baris status | M1 | `test/tui.test.ts` no. 1, `test/tui-alur.test.ts` (lebar layar) |
| [x] | 4.2 | Warna saldo | M1 | `core/test/tahap1.test.ts` (ambang), rekaman layar |
| [x] | 4.2 | Biaya per giliran | M2 | `test/agent.test.ts`, `test/tui.test.ts` no. 1 |
| [x] | 4.2 | `/cost` | M3 | Rekaman layar 80 kolom |
| [x] | 4.2 | Batas per sesi | M3 | `test/tui-alur.test.ts`, `test/skrip.test.ts` |
| [x] | 4.2 | Batas harian | M3 | `test/tui-lain.test.ts` |
| [x] | 4.2 | Saldo habis | M3 | `test/tui-alur.test.ts` |
| [x] | 4.2 | Isi saldo | M1 | `test/tui-alur.test.ts`, `test/tui-lain.test.ts` (QR dibaca pemindai) |
| [x] | 4.3 | Daftar model | M1 | `test/tui-lain.test.ts`, `core/test/models.test.ts` |
| [x] | 4.3 | Pemilih model | M1 | `test/tui-lain.test.ts` |
| [x] | 4.3 | Kesehatan model | M1 | `test/tui-lain.test.ts` |
| [x] | 4.3 | Otomatis (Pintar) | M3 | `core/test/tahap1.test.ts`, `test/skrip.test.ts` no. 0 |
| [x] | 4.3 | Model cadangan | M3 | `test/tui-alur.test.ts`, `test/skrip.test.ts` |
| [x] | 4.3 | Tingkat berpikir | M1 | `test/tui-lain.test.ts` |
| [x] | 4.3 | Hanya model GripHub | M1 | `test/agent.test.ts` |
| [x] | 4.4 | `@berkas` | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | `/` perintah | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | `!perintah` | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | Tempelan panjang | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | Gambar | M2 | `test/tui-lain.test.ts`. Tempel dari clipboard belum dicoba di desktop |
| [x] | 4.4 | Pesan saat agent bekerja | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | Draf | M2 | `test/tui-alur.test.ts` |
| [x] | 4.4 | Riwayat | M2 | `test/tui-alur.test.ts`, `test/tui-layar.test.ts` (`Ctrl+P`) |
| [x] | 4.4 | Editor luar | M2 | `test/tui-lain.test.ts` |
| [x] | 4.5 | Tool dasar | M2 | `test/tui.test.ts` no. 2, `test/skrip.test.ts` |
| [x] | 4.5 | Baca paralel | M4 | `test/tui.test.ts` no. 2; dorongannya di `agent/prompt.ts`. Kepatuhan model nyata belum diukur |
| [x] | 4.5 | Potong hasil tool | M2 | `test/tui-lain.test.ts` |
| [x] | 4.5 | Batas per permintaan | M4 | `core/test/tahap1.test.ts` (150 panggilan), `test/skrip.test.ts` (`--max-turns`). 10 menit per perintah hanya diperiksa di kode |
| [x] | 4.5 | Rem berputar-putar | M4 | `test/tui-alur.test.ts`, `test/skrip.test.ts` |
| [x] | 4.5 | Langkah kerja | M4 | Rekaman layar di semua lebar |
| [x] | 4.5 | Mode rencana | M4 | `test/tui-alur.test.ts` |
| [x] | 4.5 | Notifikasi | M2 | `test/tui-lain.test.ts` |
| [x] | 4.6 | Titik simpan otomatis | M2 | `core/test/checkpoints.test.ts`, `test/tui.test.ts` no. 3 |
| [x] | 4.6 | `/undo` | M2 | `test/tui.test.ts` no. 3, `core/test/checkpoints.test.ts` |
| [x] | 4.6 | Yang tidak bisa diurungkan | M2 | `test/tui.test.ts` no. 3 |
| [x] | 4.6 | Batas folder | M2 | `core/test/tahap1.test.ts`, `test/tui-lain.test.ts` |
| [x] | 4.9 | Ringkas otomatis | M3 | `test/skrip.test.ts` |
| [x] | 4.9 | Pengaman ringkas | M3 | `core/test/tahap1.test.ts` |
| [x] | 4.9 | Lanjutkan chat | M2 | `test/tui-alur.test.ts`, `test/skrip.test.ts` |
| [x] | 4.9 | Cabang chat | M2 | `test/tui-alur.test.ts` |
| [x] | 4.9 | Aturan proyek | M4 | `test/tui-lain.test.ts` |
| [x] | 4.11 | Skill | M4 | `test/tui-alur.test.ts` |
| [x] | 4.12 | `/doctor` | M1 | `test/tui-lain.test.ts` |
| [x] | 4.12 | `/report` | M4 | `test/tui-lain.test.ts` |
| [x] | 4.12 | Pengumuman | M1 | `test/tui-lain.test.ts`. Bentuk pengumuman router yang nyata belum pernah terlihat |
| [x] | 4.12 | Pembaruan | M1 | `test/tui-lain.test.ts` (nomor versi). Hanya memberi tahu |

### P1 di luar bagian 4

| | Rancangan | Hal | Bagian | Bukti |
|---|---|---|---|---|
| [x] | 5.7 | Tata letak di 120, 80, 60, 40, dan di bawah 40 kolom | M5 | `test/tui-alur.test.ts` (lebar layar), rekaman layar |
| [x] | 5.8 | Warna gelap, terang, 256, 16, dan `NO_COLOR` | M5 | Rekaman layar, `test/tui-alur.test.ts` |
| [x] | 5.9 | Simbol pengganti tanpa Unicode | M1 | `test/tui-alur.test.ts` |
| [x] | 5.12 | Tujuh teks error | M3 | `test/tui-alur.test.ts`. Teks kunci ditolak di `test/tui.test.ts` no. 1 |
| [x] | 5.13 | Setelan tanpa animasi; mouse bisa dimatikan | M1 | `test/tui-lain.test.ts`. Mouse hanya dipakai di tmux dengan `mouse on` |
| [x] | 6.1 | Sepuluh perintah terminal P1 | M1 | `test/tui-lain.test.ts`, `test/skrip.test.ts`, `cli/test/cli.test.ts` |
| [x] | 6.2 | Perintah chat dan alias Indonesia | M2 | `test/tui-alur.test.ts`, `test/tui-lain.test.ts` |
| [x] | 6.3 | Semua tombol, dan perintah `/` sebagai gantinya | M2 | `test/tui-alur.test.ts`, `test/tui-lain.test.ts` |
| [x] | 8.2 | Empat mode izin | M2 | `test/tui-alur.test.ts`, `test/policy.test.ts` |
| [x] | 8.4 | Aturan "Selalu" bisa dilihat dan dihapus di `/mode` | M2 | `test/tui-alur.test.ts` |
| [x] | 8.5 | Setelan proyek tidak bisa mengatur alamat, kunci, penyedia, atau Bypass | M4 | `core/test/tahap1.test.ts`, `test/tui-alur.test.ts` |
| [x] | 8.5 | MCP, hook, dan ekstensi proyek mati; perubahan isi meminta kepercayaan ulang | M4 | `test/tui-alur.test.ts` |
| [x] | 8.5 | Kunci dibuang dari environment perintah | M2 | `test/tui.test.ts` no. 4, `test/agent.test.ts` |
| [x] | 8.5 | Folder data ghc dan `.git/hooks` tidak bisa ditulis agent tanpa izin | M2 | `test/policy.test.ts` |
| [x] | 8.5 | Isi dari luar dibingkai sebagai data | M4 | `test/skrip.test.ts` |
| [x] | 8.5 | Kode kontrol dibuang dari teks model dan tool | M2 | `test/skrip.test.ts`, `test/tui-alur.test.ts` |
| [x] | 8.5 | Versi pi dikunci, tanpa skrip pascapasang | M6 | `pasang.sh`, `scripts/rilis.mjs` |
| [x] | 9 | Flag, peristiwa JSON, dan kode keluar mode skrip | M4 | `test/skrip.test.ts` |
| [x] | 10.3 | Tulis utuh lalu tukar, karantina berkas rusak, kunci tulis | M1 | `core/test/storage.test.ts` |

### Yang kurang atau berbeda dari rancangan

| Hal | Keadaan |
|---|---|
| Panel samping di layar 120 kolom ke atas (5.7, opsional) | Belum ada. Langkah kerja tampil di atas kolom tulis di semua lebar |
| Undo untuk folder sangat besar atau folder home | Hanya berkas yang diubah lewat alat ubah dan tulis; perubahan dari perintah shell tidak ikut. Diberi tahu saat dibuka dan di kartu izin |
| Batas kredit | Bisa terlewati oleh satu permintaan yang sudah terkirim. Angka terburuknya ditulis saat batas dipasang |
| Tempel gambar dari clipboard | Hanya di desktop dengan `wl-clipboard`, `xclip`, atau macOS, dan belum dicoba di sana. Lewat SSH pakai `@gambar.png` |
| `↑` untuk pesan sebelumnya | Diganti `Ctrl+P` dan `Ctrl+N`. Di layar penuh, usapan di Termux dan roda mouse datang sebagai `↑` dan `↓`, jadi keduanya dipakai menggulir chat |
| Info perintah (`?`, `/balance`, `/cost`, `/doctor`, `/topup`) | Panel di atas kolom tulis, bukan bagian chat. Ditutup dengan perintah yang sama, `Esc`, atau saat pesan dikirim |
| Proses berpikir | Selagi mengalir: waktu berjalan dan tiga baris terakhir. Setelah selesai: satu baris per giliran, "Berpikir 6 dtk · Ctrl+O untuk lihat". Lamanya dihitung dari potongan pikiran pertama sampai isi lain datang, dijumlahkan per giliran, dan disimpan di riwayat chat (`griphub.thought`) |
| Warna (5.8) | Ditambah satu warna, toska, untuk yang bisa dibuka atau diketik: berkas, perintah, kode, tombol. Ungu untuk model dan pikirannya, biru untuk waktu. Artinya dicatat di `ui/style.ts`. Rancangan awal hanya mewarnai yang butuh perhatian; diubah atas permintaan pengguna |
| Isi pembuka | Contoh dan daftar chat terakhir hanya untuk chat kosong: hilang begitu ada pesan atau `!perintah`, kembali di chat baru, dan tidak muncul di chat yang dilanjutkan. Versi, folder, dan saldo tetap di atas |
| Lama berpikir singkat | Pikiran yang tiba sekaligus (kurang dari 50 milidetik) tidak bisa diukur dari alirannya, jadi yang tampil batas atasnya sejak permintaan dikirim, misalnya "<2 dtk". Chat dari versi yang belum mencatat lamanya memakai batas atas dari lama jawabannya |
| Hapus chat | Tidak ada di rancangan; diminta pengguna. `Ctrl+X` atau `Del` di `/resume`, dan `/hapus` untuk chat yang terbuka, selalu ditanya dulu dengan "tidak" sebagai bawaan. Yang dihapus: berkas riwayat di `~/.griphub-code/agent/sessions/<proyek>/` dan pesannya di `cache/history`, kecuali pesan yang juga ada di chat lain. Titik simpan tidak disentuh, karena isinya dipakai bersama cabang; salinan berkas di sana terhapus setelah 30 hari, saat proyeknya dibuka lagi. Total biaya hari ini dari log router, jadi tidak berubah. Chat yang terbuka di terminal lain ditolak lewat penanda di `cache/open` |
| Huruf miring | Tidak dipakai di isi pikiran, dan jawaban menyisakan satu kolom di kanan. Di HP pengguna, huruf miring di kolom terakhir tidak tergambar; keluaran griphub dan tmux sendiri utuh |
| Usapan di Termux | Perilakunya dibaca dari kode sumber Termux dan ditiru di tes dan tmux; belum dicoba di HP sungguhan |
| macOS | Tes otomatis berjalan di GitHub Actions; belum pernah dipakai orang di Mac sungguhan |
| Model nyata | Bukti di atas memakai router tiruan. Dari pemakaian pertama di VPS: masuk, saldo, pemilihan model otomatis, dan jawaban biasa jalan di router asli. Ubah berkas, kartu izin, undo, dan batas kredit belum |

---

## Yang bertentangan, dan pilihannya

| # | Pertentangan | Yang dipakai |
|---|---|---|
| 1 | Rancangan 7.6 minta pindah model saat kapasitas habis; pi mengulang model yang sama empat kali | Coba ulang pi dimatikan. Gerbang ghc yang menunggu, mengulang, atau pindah |
| 2 | Tarif Haiku 4.5 tampak murah, tetapi tagihannya sekitar tiga kali perkiraan | Router Pintar menilai dari token yang benar-benar dihitung. Model Claude tidak dipilih otomatis sampai ada pemakaian nyata darinya |
| 3 | "Berhenti di 100%" padahal biaya baru diketahui setelah jawaban datang | Berhenti sebelum permintaan berikutnya, dan teksnya menyebut kelebihan paling banyak satu permintaan |
| 4 | `/redo`, `/diff`, `/commit`, `/test`, `/context`, `/memory`, `/agents` ada di 6.2 tetapi P2 di bagian 4 | Mengikuti bagian 4. Bila diketik, ghc menjawab fiturnya belum ada. Keadaan sebelum undo sudah disimpan untuk `/redo` nanti |
| 5 | Syarat selesai minta "sampai commit", sedangkan `/commit` P2 | Commit dilakukan agent dengan `git commit`, atau oleh kamu dengan `!git commit` |
| 6 | Rancangan 10.1 memakai `<proyek>/.griphub-code/settings.json`, yang juga dibaca pi sebagai setelannya sendiri, termasuk program shell | pi selalu dijalankan tanpa kepercayaan proyek. ghc membaca berkas itu sendiri dan hanya mengambil setelan yang diizinkan |
| 7 | Batas harian "ditawarkan setelah masuk", sedangkan masuk paling banyak empat layar | Ditawarkan sebagai satu baris di layar awal, bukan layar kelima |
| 8 | Batas 20 pencarian web adalah P1, tetapi pencarian web P2 | Penghitungnya menyusul bersama fiturnya di Tahap 2 |
| 9 | "Isi dari luar dibingkai sebagai data" P1, tetapi baca web P2 | Berlaku untuk hasil perintah yang mengambil isi dari jaringan, seperti `curl` dan `gh` |
| 10 | Biaya di giliran "diganti" angka log, padahal riwayat pi hanya bisa ditambah | Angka nyata disimpan sebagai catatan terpisah, dan layar menampilkan yang nyata lebih dulu |
| 11 | `Enter` memilih di semua kartu, tetapi tidak boleh langsung mengizinkan | Kartu izin dibuka tanpa pilihan aktif. Tekan `1`, `2`, `3`, atau panah lalu `Enter` |
| 12 | `Esc Esc` dipakai pi untuk membuka pohon chat | Dialihkan ke undo |
| 13 | Menu bawaan pi berbahasa Inggris (rancangan 3.2) | Seluruh tampilan dibuat sendiri, jadi menu pi tidak pernah muncul. Pohon chat (`/tree`) tidak ada; `/fork` dan `/resume` menggantikannya |
| 14 | pi 1.11.0 menulis path persis seperti diberikan, termasuk `@` dan spasi khusus | Pemeriksa izin menilai semua kemungkinan path, dan yang paling ketat menang |

## Risiko

| Risiko | Penanganan |
|---|---|
| Model Claude ditagih jauh di atas yang dikirim, sebabnya belum diketahui | Peringatan saat selisihnya besar, dan pemakaian nyata dipakai untuk perkiraan |
| pi berubah saat dinaikkan versinya | Versi dikunci. Tes ujung ke ujung memakai pi yang sungguhan, jadi perubahan perilakunya terlihat |
| Batas kredit terlewat oleh satu permintaan besar | Disebutkan di teks batas. Permintaan yang perkiraan biayanya melebihi sisa batas ditanyakan dulu |
| Ringkasan menghilangkan detail | Chat asli tetap tersimpan, dan tingkatnya bisa diatur |
| Undo pada folder sangat besar lambat | Peringatan folder besar, folder build dan paket dilewati dan disebutkan |
| Tampilan di aplikasi SSH HP berbeda dari yang diuji | Simbol tanpa Unicode dan mode tanpa warna tersedia; M7 dipakai untuk memeriksanya |
| Bentuk galat saldo habis yang nyata belum pernah dilihat | Dikenali dari status 402 dan kata-katanya, lalu diperbaiki bila berbeda |

---

## Garis besar Tahap 2 sampai 4

### Tahap 2: Pembeda

| Urutan | Isi | Bergantung pada |
|---|---|---|
| 1 | `/diff`, `/commit`, `/redo` | Titik simpan M2 |
| 2 | Verifikasi mandiri: deteksi perintah tes, putaran perbaikan, tes yang dilemahkan | Izin M2, langkah M4 |
| 3 | Subagent baca saja dan akses penuh, dengan batas kredit | Gerbang M3 |
| 4 | Web, MCP, dan penerjemah gambar | Kepercayaan folder M4 |
| 5 | Ingatan, pekerjaan latar, `/context` | Subagent |
| 6 | Sandbox di Linux dan macOS | Izin M2 |

**Selesai bila** Router Pintar lebih murah daripada satu model tetap dengan tingkat berhasil setara, pada kumpulan tugas yang sama.

### Tahap 3: Menyambung dengan HP

`pair`, `attach`, `send`, `pull` dengan app versi sekarang, lalu perubahan app di rancangan 11.6. **Selesai bila** chat berpindah HP, laptop, lalu HP tanpa pesan hilang atau ganda, juga saat koneksi putus.

### Tahap 4: Rilis umum

Paket npm dengan provenance, panduan, halaman pasang di portal, dan mode pembaca layar. **Selesai bila** pemasangan bersih berhasil di Linux, macOS, dan WSL, dan beta kecil berjalan tanpa biaya tak terduga.
