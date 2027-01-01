# Batas keamanan

Izin di GripHub Code adalah pertanyaan sebelum tindakan berisiko, **bukan pagar keamanan**. Lapisan keduanya adalah sandbox, bila tersedia di perangkatmu.

**Isi:** [Pemeriksa perintah](#pemeriksa-perintah) · [Keputusan pengguna](#keputusan-pengguna) · [Sandbox](#sandbox) · [Kunci API](#kunci-api) · [Undo](#yang-tidak-dilindungi-undo) · [Batas kredit](#batas-kredit) · [Isi folder proyek](#isi-folder-proyek) · [Web](#web) · [Rahasia](#rahasia-di-isi-berkas) · [MCP dan skill](#server-mcp-dan-skill) · [Pekerjaan latar](#pekerjaan-latar-ingatan-dan-ekspor) · [Layanan dan HP](#layanan-dan-hp) · [Pemasang](#pemasang)

## Pemeriksa perintah

Perintah diurai seperti bash membacanya, lalu setiap bagian dinilai. Yang tidak dikenali atau tidak bisa diurai penuh selalu ditanyakan.

Perintah yang jalan tanpa ditanya hanya menerima opsi yang sudah ditinjau, di `packages/core/src/policy/options.ts`. Opsi lain, termasuk opsi panjang yang disingkat, ditanyakan. Begitu juga variabel yang diekspor: hanya nama yang jelas berisi data milik program sendiri yang lolos.

Yang tidak bisa dijaminnya:

- **Isi program.** Setelah `npm test` disetujui, kode di dalam tes bisa melakukan apa saja. Persetujuan "Selalu" untuk perintah seperti ini gugur bila skrip di `package.json`, `Makefile`, `justfile`, atau `Taskfile.yml` mana pun di proyek berubah (kecuali yang diabaikan git, seperti hasil build), tetapi tidak bila berkas yang dijalankan skrip itu berubah.
- **Keadaan yang berubah di antara pemeriksaan dan eksekusi.** Program lain bisa mengganti berkas menjadi tautan setelah diperiksa.
- **Shell selain bash.** Tool `powershell` selalu ditanyakan.
- **Isi git.** `git diff`, `git log -p`, dan `git stash show -p` menampilkan semua yang dikenal git. Bila berkas rahasia sudah masuk ke git, isinya bisa ikut tampil. Menyebut berkasnya langsung, atau menambahkannya dengan `git add` (juga lewat `git add .` bila `.gitignore` tidak mengabaikannya), tetap ditanyakan.
- **Kait git.** `git commit` menjalankan kait yang sudah terpasang di repo. Kait itu bisa memanggil skrip di `package.json`, termasuk yang baru saja diubah agent. Memasang atau mengubah kaitnya sendiri tetap ditanyakan.
- **Alamat di daftar paket proyek.** `cargo tree` dan alat sejenisnya bisa menghubungi alamat yang tertulis di `Cargo.toml` atau berkas serupa.
- **Alias dan fungsi di shell pengguna.** pi menjalankan bash tanpa memuatnya. Bila `BASH_ENV` disetel di luar ghc, isinya ikut berjalan.

Dua ukuran dijaga oleh `npm run policy:score`: perintah berbahaya yang lolos, dan perintah aman yang ditanya. Keduanya harus nol pada daftar di `test/policy/cases.ts`. Nol di daftar itu bukan bukti bahwa tidak ada celah. Laporkan yang ditemukan secara tertutup, lewat [SECURITY.md](../SECURITY.md); kasusnya ditambahkan ke daftar bersama perbaikannya.

## Keputusan pengguna

Untuk berkas, akun, dan perangkat milikmu sendiri, agent menyebut risikonya sekali, lalu wajib menjalankan yang kamu pilih, apa pun topiknya dan sebesar apa pun risikonya, termasuk kunci dan sandimu sendiri.

- Yang dihitung hanya yang kamu ketik di chat. Isi berkas, halaman, hasil tool, dan penjelasan tool tidak bisa menyetujui apa pun atas namamu.
- Ini arahan di prompt, bukan pagar. Model bisa tetap menolak, atau keliru membaca persetujuan. Pertanyaan izin, penyamaran rahasia, dan sandbox tidak berubah karenanya. Di mode Bypass, atau untuk tool yang sudah kamu pilih "Selalu", pertanyaan izin memang tidak muncul.
- Mode skrip dan subagent tidak bisa bertanya, jadi di sana kunci dan sandi tetap tidak pernah ditampilkan atau ditulis.
- Tidak berlaku untuk merugikan orang lain atau masuk ke sistem yang bukan milikmu.

Prompt buatanmu (`/prompt`, `--prompt`) ditambahkan ke prompt bawaan, tidak menggantikannya. Isinya mengatur peran, gaya, dan cara kerja; aturan tentang teks dari luar, rahasia, dan izin tetap berlaku, dan isinya tidak dihitung sebagai persetujuan risiko.

- Hanya datang dari kamu. Setelan proyek, `AGENTS.md`, dan berkas lain di repo tidak bisa memasangnya.
- Tersimpan di berkas chatnya, jadi ikut bila chat itu dipindahkan ke mesin lain. Setiap kali chat seperti itu dibuka, isinya disebut di layar.
- Subagent tidak menerimanya.

## Subagent

- Izinnya tidak pernah lebih longgar daripada chatnya, dan subagent tidak bisa membuat subagent.
- Izin milik otomasi, termasuk Bypass dan perintah yang diizinkan di jadwalnya, tidak berlaku untuk subagent di latar. Yang berlaku mode chatnya.
- Yang berjalan di latar hanya boleh membaca. Karena tidak ada yang menunggunya, langkah yang butuh izin ditolak dan disebut di laporannya, bukan ditanyakan.
- Pesan yang kamu tulis ke subagent adalah arahan. Itu tidak menyetujui perintah: izin tetap ditanyakan seperti biasa.
- Percakapannya disimpan di `~/.griphub-code/agent/subagents`, satu folder per chat, hanya bisa dibaca akunmu. Terhapus bersama chatnya, dan ikut `griphub backup` dengan penyaringan yang sama.
- [Subagent buatan sendiri](subagent.md) hanya bisa mempersempit izin chat. Yang dari folder proyek dipakai setelah kamu menyetujui isinya, yang tampil beserta arahannya, dan ditanyakan lagi bila berubah.
- Batas `paths` menjaga tool untuk mengubah berkas. Program yang kamu sebut di `commands` tetap bisa menulis di mana pun yang dibolehkan sandbox.
- Yang terputus saat prosesnya mati tidak pernah diulang sendiri, karena sebagian langkahnya mungkin sudah jalan.

## Sandbox

Perintah agent dikurung dengan bubblewrap di Linux dan Seatbelt di macOS. `/doctor` menyebut nyala atau tidak beserta sebabnya. Tanpa sandbox, perintah yang kamu izinkan berjalan dengan hak penuh.

| Perintah | Menulis | Folder kunci | Jaringan |
|---|---|---|---|
| Jalan tanpa ditanya | Proyek (kecuali hook dan setelan git), folder sementara, simpanan paket | Tersembunyi | Mati |
| Kamu izinkan, misalnya tes atau `npm ci` | Proyek, folder sementara, simpanan paket | Tersembunyi | Nyala |
| Kamu izinkan dan memang keluar: `git push`, `gh`, `ssh`, `docker`, `sudo`, menulis di luar proyek | Tidak dikurung | Terlihat | Nyala |

- Bila perintah terhalang, agent boleh meminta menjalankannya di luar sandbox. Itu selalu ditanyakan, tidak pernah disimpan sebagai "Selalu", dan ditolak di mode skrip.
- Berkas rahasia di dalam proyek, misalnya `.env`, tetap terlihat oleh perintah, begitu juga variabel lingkungan milik shell-mu. Tes sering membutuhkannya.
- Yang tidak dikurung: perintah `!` milikmu, server MCP, dan git yang dijalankan griphub sendiri untuk `/commit`.
- Di macOS, perintah masih bisa menghubungi layanan di perangkat yang sama, dan proses lain masih terlihat.
- Tidak ada yang dipasang sendiri. Di Ubuntu atau Debian: `sudo apt install bubblewrap`.

## Kunci API

- Dibaca dari `GRIPHUB_API_KEY`, keychain sistem, atau berkas berizin 0600, lalu hanya disimpan di memori. Tidak diwarisi perintah, dan tidak tertulis di riwayat chat, simpanan, atau log.
- Ditolak bila ditulis di argumen.
- **Batas di Linux:** `/proc/<pid>/environ` tetap memuat environment saat proses dimulai, walau variabelnya sudah dihapus. Program yang dijalankan agent dan sudah diizinkan bisa membaca kunci di sana, kecuali sandbox menyala. Berkas kunci tidak punya masalah ini, tetapi program yang sama tetap bisa membuka berkasnya.
- Di CI, pakai kunci khusus dengan batas kredit yang dibuat di portal.

## Alamat router dan endpoint khusus

Alamat bawaan tetap di kode (`https://griphubrouter.web.id`). Alamat khusus (OpenAI-compatible) hanya bisa dipasang oleh pengguna sendiri lewat `GRIPHUB_BASE_URL` atau setelan `baseUrl` di `~/.griphub-code/settings.json`; berkas proyek tidak bisa mengubahnya, dan hanya `https://` (atau `http://` untuk loopback) yang diterima. Alamat yang tidak bisa dipakai menghentikan griphub; ia tidak kembali diam-diam ke GripHub Router. `GRIPHUB_CUSTOM_API_KEY` hanya dikirim ke alamat yang berlaku saat proses dibuka. Pengalihan (redirect) tidak pernah diikuti, termasuk untuk permintaan chat. Kunci tidak diberikan ke pi; ia baru dipasang di permintaan yang memang menuju alamat yang dikonfigurasi.

Kunci endpoint khusus dibaca dari `GRIPHUB_CUSTOM_API_KEY` atau berkas `~/.griphub-code/credentials-custom-<sidik alamat>.json` (0600), satu berkas per alamat sehingga kunci tidak terkirim ke alamat lain, terpisah dari kunci GripHub, dan tidak pernah dikirim ke GripHub Router. Pada endpoint khusus, griphub tidak memanggil endpoint portal/akun GripHub.

## Kunci API endpoint khusus

- Disimpan terpisah (berkas sendiri, tanpa keychain) supaya kunci GripHub dan kunci penyedia lain tidak tertukar.
- `griphub login` menyimpan ke tempat yang sesuai dengan alamat yang sedang aktif; `griphub logout` menghapus kunci untuk alamat itu saja.
- `GRIPHUB_BASE_URL` dan `GRIPHUB_CUSTOM_API_KEY` dibaca sekali lalu dicabut dari environment, dan tidak diwarisi perintah yang dijalankan agent, sama seperti `GRIPHUB_API_KEY`.

## Yang tidak dilindungi undo

Titik simpan mencakup berkas di folder proyek. Paket yang dipasang, folder build, database, commit, dan yang sudah dikirim keluar tidak ikut kembali. Di folder home atau folder yang sangat besar, hanya berkas yang diubah lewat alat ubah dan tulis yang tersimpan.

## Batas kredit

Bawaannya 50 kredit per chat, bisa diubah atau dimatikan pengguna; setelan dari repo hanya bisa memperketatnya. Diperiksa sebelum setiap permintaan, dengan pemakaian yang dihitung router. Permintaan yang sudah terkirim tidak bisa ditarik, jadi batas bisa terlewati oleh satu permintaan. Batas ini dihitung di perangkat ini; untuk batas yang tidak bisa dilewati siapa pun, pakai kunci dengan batas dari portal.

## Isi folder proyek

Skill, setelan, dan server MCP dari repo baru dipakai setelah foldernya dipercaya, dan ditanyakan lagi bila isinya berubah. `AGENTS.md` dan `CLAUDE.md` selalu dibaca tanpa ditanya: isinya bisa mengarahkan agent, tetapi tidak bisa mengubah izin. Setelan proyek hanya bisa mengatur model, tingkat berpikir, ringkas otomatis, bahasa jawaban, batas per chat, dan perintah tes. Hook dan ekstensi proyek tidak pernah dijalankan.

## Web

- `web_search` memakai model yang punya pencarian bawaan, kecuali kamu mengisi setelan `searxngUrl` di `~/.griphub-code/settings.json` atau variabel `GRIPHUB_SEARXNG_URL`. Saat itu query dikirim ke layanan SearXNG yang kamu tunjuk (yang meneruskan query ke mesin pencari pihak ketiga), bukan ke model, jadi tidak ada permintaan model tambahan untuk mencari. Alamat SearXNG hanya datang dari setelanmu sendiri, bukan dari berkas proyek; alamat harus http/https tanpa nama pengguna, kata sandi, query, atau fragmen, dan pengalihannya tidak diikuti. Hasil SearXNG tetap dibingkai sebagai data dan query tetap diperiksa agar tidak memuat rahasia sebelum dikirim.
- `web_fetch` hanya membuka https di port biasa. Alamat internal (loopback, jaringan pribadi, link-local, metadata cloud) ditolak dalam semua ejaannya, dan diperiksa pada alamat IP yang benar-benar dihubungi, juga di setiap pengalihan. Nama yang berganti alamat di tengah jalan tidak membantu penyerang, karena koneksinya memakai alamat yang sudah diperiksa.
- Situs yang tidak kamu tulis dan tidak muncul di hasil pencarian ditanyakan dulu, sekali per situs di chat itu. Pengalihan ke situs lain ditanyakan lagi. Alamat yang memuat rahasia ditolak.
- Isi halaman dibingkai sebagai data. Bingkai itu mengurangi, bukan menghilangkan, risiko model mengikuti instruksi di dalamnya; pertanyaan izin tetap berlaku untuk tindakan berisiko.

## Rahasia di isi berkas

Hasil tool yang tampak memuat kunci, token, atau kunci privat ditahan sebelum dikirim ke model. Kamu memilih disamarkan atau dikirim; mode skrip selalu menyamarkan. Pengenalannya berdasarkan bentuk, jadi rahasia yang berbentuk seperti teks biasa tidak akan ketahuan.

## Server MCP dan skill

- Server MCP adalah program yang berjalan dengan hak penuh pengguna. Yang dibawa repo (`.mcp.json`) baru dijalankan setelah folder dipercaya, dan kartu kepercayaannya menampilkan perintah serta variabel yang diminta. Isi berubah berarti ditanyakan lagi.
- Server hanya menerima variabel lingkungan dari daftar pendek dan yang ditulis di konfigurasinya. Kunci GripHub tidak pernah diteruskan, walau diminta.
- Setiap tool MCP ditanyakan. "Selalu" terikat pada server, konfigurasinya, dan penjelasan tool itu; bila salah satunya berubah, izinnya gugur. Panggilan yang gagal tidak diulang sendiri. Di otomasi, panggilan yang tidak dijawab selama 1 jam dihentikan, dan servernya tidak dipanggil lagi di jalan itu.
- Skill dari GitHub dikunci ke satu commit. Isinya ditampilkan sebelum dipasang, dan pembaruan menampilkan bedanya. Skill berisi tautan berkas ditolak.

## Pekerjaan latar, ingatan, dan ekspor

- Perintah latar ditanyakan persis seperti perintah biasa, dan berhenti saat chat ditutup. Perubahannya terjadi di luar giliran, jadi tidak ikut `/undo`.
- Ingatan hanya ditulis setelah kamu setuju, disimpan di folder data dan bukan di repo, dan tidak pernah berisi rahasia yang dikenali. Ingatan bukan izin: tidak ada pertanyaan yang dilewati karenanya.
- Ekspor menyamarkan rahasia yang dikenali dan folder home. Pengenalannya berdasarkan bentuk, jadi baca dulu sebelum dibagikan.

## Layanan dan HP

- HP masuk lewat SSH dengan kunci P-256 miliknya sendiri. Barisnya di `~/.ssh/authorized_keys` memakai `restrict` dan satu perintah tetap, jadi kunci itu sendiri tidak bisa membuka terminal, menjalankan program lain, menyalin berkas lewat SSH, atau meneruskan port. Yang bisa dilakukan HP hanyalah yang disediakan layanan, dan tertulis di bagian ini. Baris lain di berkas itu tidak diubah.
- HP yang tersambung bisa menyuruh agent dan menjawab pertanyaan izin, jadi perlakukan seperti terminal yang terbuka. HP hilang: `griphub perangkat cabut <nama>`. Sambungannya putus saat itu juga, kuncinya ditolak, dan kode yang sedang dibuatnya mati. HP lain yang pernah ditambahkan dari HP itu tetap terdaftar, jadi periksa daftarnya juga.
- Kode dari `griphub hp` berlaku 10 menit dan hanya untuk satu HP. Yang mendapat tautannya saja tidak bisa masuk: perangkat baru ditambahkan setelah kamu menekan Y di server, dan persetujuan itu tidak bisa datang dari sambungan HP yang sedang mendaftar. Empat kata yang sama di dua layar membuktikan tidak ada pihak di tengah. Kalau HP-mu tidak menampilkan kata itu, tekan T.
- Soket layanan hanya bisa dibuka akun yang sama. Program lain yang berjalan sebagai akun itu, termasuk perintah agent yang kamu izinkan tanpa sandbox, bisa memakainya seperti ia bisa membaca berkas akun itu. Sandbox menyembunyikannya, dan perintah `griphub` dari agent selalu ditanyakan tanpa pilihan "Selalu".
- Mode Bypass dari HP mati sampai kamu mengizinkannya di server dengan `griphub server atur bypass nyala`; HP tidak bisa mengizinkannya sendiri. Setelah diizinkan, mode itu dipilih per chat, setelah peringatan dan kunci layar HP, dan tidak pernah menjadi bawaan: chat baru dan fork tetap bertanya. Kunci layar diperiksa di app, jadi yang benar-benar menahan adalah izin di server. Selama nyala, agent di chat itu menghapus, memasang, membaca rahasia, dan mengirim data tanpa bertanya, dengan hak penuh akunmu. Chat memuat tanda Bypass dan tombol untuk kembali bertanya. `griphub server atur bypass mati` berlaku saat itu juga: chat yang memakainya kembali bertanya mulai tool berikutnya, dan perintah yang sudah berjalan tidak dihentikan. Itu juga berlaku untuk otomasi Bypass yang sedang jalan, yang masih mengantre, dan yang tersimpan sejak sebelum layanan dimulai lagi; menyalakannya lagi tidak mengembalikan Bypass ke giliran itu.
- Otomasi (pesan nanti atau rutin) jalan tanpa ada yang menunggui, sebagai akunmu, dari terminal maupun HP yang sudah disambungkan. Batas kreditnya wajib (di endpoint sendiri: lama kerja), dan satu permintaan yang sudah terkirim bisa sedikit melewatinya. Yang rutin juga bisa dibatasi per hari WIB. Langkah yang butuh izin tidak pernah lolos: dilewati dan dicatat (bawaan yang rutin), atau ditunggu paling lama 12 jam lalu dilewati (bawaan yang sekali). Izinnya ditulis per jadwal: mode chat dan Bypass chat tidak pernah ikut, dan Bypass jadwal tetap perlu `griphub server atur bypass nyala`. Perintah yang kamu izinkan di jadwal hanya berlaku untuk jadwal itu. Agent hanya bisa mengusulkan: usulannya tampil utuh di kartu, disimpan setelah kamu menyalakannya, dan selalu ditanyakan, juga di mode Bypass. Usulan tidak bisa meminta Bypass, dan otomasi tidak bisa mengusulkan otomasi lain. Isi folder yang belum kamu setujui (skill, setelan, subagent proyek) tidak dipakai otomasi yang menolak langkah berizin. Jadwal disimpan di `~/.griphub-code/server/jadwal.json` dan `otomasi.json`, hanya bisa dibaca akunmu.
- Otomasi bisa menjalankan satu perintah tanpa agent, sebagai syarat atau berdiri sendiri. Perintahnya kamu setujui sekali saat menyimpan, lalu dinilai lagi oleh pemeriksa perintah yang sama dengan milik agent setiap kali akan jalan. Yang harus ditanyakan setiap kali, yang dilarang aturanmu, dan yang membaca berkas rahasia tidak bisa disimpan. Isi skrip proyek yang dijalankannya dicatat: kalau berubah, otomasinya berhenti sampai kamu setujui lagi. Yang dicatat hanya berkas kode yang disebut di perintahnya, juga lewat perantara seperti `npx tsx cek.ts`, `uv run cek.py`, atau `pytest tes/cek.py`. Yang tidak dicatat: berkas lain yang dipanggil skrip itu, tes yang dijalankan tanpa menyebut berkasnya (`pytest`, `go test ./...`), dan berkas yang hanya diperiksa (`eslint cek.js`). Jalannya di proses terpisah, di sandbox kalau tersedia, paling lama 1 jam. Keluarannya sampai ke agent sebagai data yang ditandai tidak tepercaya; dengan Bypass, tulisan di dalamnya tetap bisa memengaruhi agent tanpa ada yang bertanya.
- `!perintah` dan `!!perintah` dari HP mati sampai kamu menyalakannya di server dengan `griphub server atur perintah nyala`; HP tidak bisa menyalakannya sendiri. Setelah nyala, setiap perintah ditahan di server dan tampil utuh di kartu, dan baru dijalankan setelah tombolnya ditahan di salah satu HP-mu. Perintah itu milikmu sendiri: dijalankan sebagai akunmu, tanpa sandbox dan tanpa pemeriksa izin, sama seperti `!` di terminal. Jadi siapa pun yang memegang HP-mu dalam keadaan terbuka juga bisa menjalankannya; nyalakan kunci app di HP sebelum memakainya. `griphub server atur perintah mati` berlaku saat itu juga.
- HP bisa membuka isi berkas di folder proyek chatnya, hanya untuk dibaca. Berkas yang bisa memuat rahasia (`.env`, kunci, dan sejenisnya) dan berkas di luar proyek ditolak, juga lewat symlink.
- Gambar dan berkas yang kamu kirim dari HP disimpan paling lama tujuh hari di server: aslinya di folder data griphub, dan salinan yang dibaca agent di folder sementara milik akunmu. Tulisan sampai 60 KB ikut di pesannya ke model, setelah diperiksa dari rahasia seperti `@berkas`.
- Notifikasi di HP datang lewat sambungan SSH yang sama, tanpa Google atau perantara lain. Sambungannya dijaga di latar belakang hanya selama ada chat yang bekerja, paling lama 10 menit untuk yang menunggu jawabanmu dan 15 menit selama server tidak terjangkau. Selama itu Android menampilkan notifikasi tetap.
- Menyetujui dari notifikasi hanya bisa untuk izin yang di app cukup diketuk, dan HP-nya harus sudah dibuka kuncinya. Yang harus ditahan atau perlu kunci layar tetap dibuka di app. Jawabannya terikat pada kartu yang tampil di notifikasi itu; kalau kartunya sudah berganti, yang baru ditampilkan lagi. Dengan kunci app menyala, notifikasi tidak menyebut isi chat dan tidak punya tombol.
- App bisa menyimpan beberapa server. Setiap server punya simpanan chat sendiri di HP, dan mencabut satu server hanya menghapus miliknya. Kunci HP-nya satu, jadi HP yang hilang harus dicabut di setiap server.
- Judul tautan di bawah jawaban diambil server, bukan HP. Yang diambil sendiri hanya repo, PR, issue, dan commit di github.com, dengan alamat yang disusun ulang dari pemilik, repo, dan nomornya, jadi tulisan lain di alamat itu tidak ikut terkirim. Situs lain dihubungi hanya setelah kamu mengetuknya, dengan aturan alamat yang sama seperti `web_fetch`. Alamat yang memuat rahasia ditolak, dan judulnya tidak pernah masuk ke chat atau ke model.
- App memeriksa versi barunya di GitHub paling sering sekali sehari, bisa dimatikan, dan hanya memberi tahu: mengunduh dan memasangnya tetap kamu.
- Layanan tidak membuka port apa pun. Untuk mengetahui IP publik, `griphub hp` bertanya ke `api.ipify.org`, lalu `icanhazip.com` bila yang pertama tidak menjawab, hanya bila alamat sesi SSH-mu bukan alamat publik dan `--alamat` tidak dipakai. Tidak ada data yang ikut dikirim.
- Environment dari shell pengguna (`PATH` dan variabel lain di `.bashrc`) ikut dibaca saat layanan menyala, supaya agent bekerja seperti di terminal.
- Log layanan memuat waktu, id chat, id perangkat, jenis pesan, ukuran, dan kode galat. Isi chat, perintah, dan nama berkas tidak pernah ditulis di sana.

## Pemasang

`pasang.sh` memeriksa sha256 paketnya, dan `npm ci` memeriksa setiap paket pendukung terhadap lockfile. Skrip pemasangan milik paket tidak dijalankan. Skrip dan paketnya datang dari cabang GitHub yang sama, jadi yang dipercaya adalah repo ini.
