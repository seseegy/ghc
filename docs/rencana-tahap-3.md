# Rencana kerja Tahap 3: Menyambung dengan HP

Dibuat 23 Desember 2026. Sumber: [projectghc.md](../projectghc.md) bagian 11 dan 13, rancangan sinkron (`sinkron-lengkap.md`, dikirim pengguna 22 Desember), [rencana Tahap 2](rencana-tahap-2.md), dan [temuan](temuan.md). Diperbarui setiap kali satu bagian selesai.

## Ringkasan satu layar

**Tujuan:** chat berpindah HP → laptop → HP tanpa pesan hilang atau ganda, juga saat koneksi putus di tengah jalan.

| Bagian | Yang bisa kamu lakukan setelahnya | Keadaan |
|---|---|---|
| **S1** Protokol dan host tiruan | (dasar) ghc bisa bicara dengan agent di server, putus dan sambung lagi tanpa kehilangan | selesai, juga diuji melawan `Hub` asli app |
| **S2** `griphub pair` | Laptop atau VPS didaftarkan ke server lewat satu baris di terminal app | selesai |
| **S3** `griphub attach` | Melanjutkan chat yang terbuka di server dari terminal, lalu kembali ke HP | selesai |
| **S4** Modul sesi | (dasar) proyek dikenali di tiap perangkat, chat dibandingkan per pesan, rahasia dicari | selesai |
| **S5** Lewat server | `griphub send server` dan `griphub pull` dari server | selesai |
| **S6** Lewat GitHub | `griphub send hp` dan `griphub pull --hp` dari HP tanpa server | selesai, tanpa uji balapan push |
| **S7** Uji pindah chat | Bukti HP → laptop → HP, juga saat koneksi diputus | selesai dengan host tiruan |
| **S8** Versi uji | `0.3.0-uji.1` dipasang dari cabang ini | selesai |
| **S9** Perubahan app | Pesan membawa id chat, HP dan laptop bersamaan, kartu izin hilang di perangkat lain | belum; sumber ditemukan, lihat di bawah |
| **S10** Gabung dan rilis | Menunggu persetujuanmu | menunggu |

- **Cakupan:** fase 0 rancangan sinkron (ghc saja, app versi sekarang) secara penuh, lalu fase 1 di app bila sumbernya tersedia.
- **Sumber app:** `seseegy/griphub` berisi app lama (v1.0.11, 26 Oktober). Sumber yang dipakai rancangan ada di `Rosyidputrar/griphub`: `main` di v1.0.167 (23 Desember), dengan 9aeaa61 (v1.0.165) sebagai leluhurnya. Itu yang menjadi acuan perilaku host.
- **Seberapa dekat dengan host asli:** klien ghc lulus uji melawan `Hub` asli dari `agent/src/transport.ts` (resume, tendang, gap, ping; `packages/link/test/hub-asli.test.ts`, jalan bila `GRIPHUB_APP_DIR` diisi). Perintah agent (`prompt`, `messages`, persetujuan) diuji dengan host tiruan yang ditulis dari `host.ts`. Agent asli lengkap di VPS dan app di HP belum pernah dicoba.
- **Yang butuh kamu:** sumber app terbaru, mencoba versi uji di VPS dan HP, dan persetujuan untuk merge atau rilis.

---

## Dasar teknis

| Hal | Pilihan | Alasan |
|---|---|---|
| Cabang ghc | `tahap-3-sambung`, dari `tahap-2-pembeda` | Versi Tahap 2 di VPS tetap jalan |
| Cabang app | `ghc-sambung`, dari `main` Rosyidputrar/griphub (v1.0.167) | `main` app tidak disentuh; push cabang tidak memicu rilis (`release.yml` hanya dari `main`) |
| Paket | Kode baru di `packages/link`, tanpa tampilan; perintah di `packages/cli` | `link` dan `core` bisa diuji tanpa terminal |
| Folder data | `~/.griphub-code/link/` (kunci SSH, `known_hosts`, profil server, catatan serah terima) | `~/.griphub` milik agent server tidak pernah ditulis ghc |
| SSH | `ssh` sistem dengan berkas config sendiri, `StrictHostKeyChecking yes`, `known_hosts` sendiri | Sama dengan app; `~/.ssh/config` pengguna tidak disentuh |
| Protokol | Tetap `1`. Fitur baru hanya dipakai bila host mengumumkannya | App versi sekarang menolak `protocol > 1` |
| Kunci API | Tidak dibutuhkan untuk `attach` dan tidak pernah ikut berpindah | Agent di server memanggil router dengan kuncinya sendiri |
| Uji | Host tiruan (Node), `sshd` asli di port lokal, repo git bare sebagai GitHub tiruan, router tiruan | Tidak memakai kredit, tidak menyentuh VPS dan HP |

---

## S1. Protokol dan host tiruan

| | Isi |
|---|---|
| **Mesin** | `link/src/frame.ts` (JSONL, LF saja, baris maks. 64 MiB, buffer yang tidak mencari ulang dari awal), `link/src/protocol.ts` (bentuk record), `link/src/client.ts` (`HubClient`) |
| **Perilaku klien** | Terima `hello_server` dan `ready`; kirim `resume {since, epoch}`; buang record dengan `seq` yang sudah dilihat; `gap:true` berarti muat ulang `state`, pesan, dan persetujuan; balas `ping`, lapor `background` setelah 5 menit tanpa ketikan; sambung ulang 1, 2, 4, 8, 16, 30 detik; `kicked` berhenti dan tidak menyambung sendiri |
| **Perintah yang sedang terbang saat putus** | Ditandai "mungkin sudah sampai". Tidak pernah dikirim ulang otomatis (host lama tidak mengenal `clientMsgId`) |
| **Host tiruan** | `test/fixtures/host-tiruan.mjs`: Hub satu klien (klien baru menendang yang lama), `seq` untuk record yang di-replay, buffer 5.000 record, `epoch`, `gap`, ping 15 detik dan putus setelah 45 detik diam, chat pi asli di disk, persetujuan, `open_session` tanpa siaran. Mode `multi_client` bisa dinyalakan untuk menguji jalur host baru |
| **Diuji dengan** | Putus di tengah aliran lalu resume: tidak ada record ganda atau bolong. Epoch berganti: muat ulang. Ditendang: berhenti dengan pesan. Prompt terbang saat putus: tanda "mungkin sudah sampai", tidak ada giliran kedua |
| **Selesai bila** | Klien bertahan dari putus, restart host, dan tendangan tanpa salah tampil |

## S2. `griphub pair`

| | Isi |
|---|---|
| **Layar** | `griphub pair` membuat kunci `ed25519` khusus (komentar `griphub-code@<nama>`, bukan `griphub-app`) dan menampilkan satu baris untuk ditempel di terminal server di app. Baris itu menambah kunci ke `authorized_keys` tanpa menghapus kunci HP, lalu mencetak kode `griphubcode1:` berisi identitas server. Kode itu ditempel kembali ke ghc |
| **Juga diterima** | Kode `griphub1:` dari `bootstrap.sh` (alamat, port, akun, identitas server) |
| **Pengaman** | Identitas server dipin. Bila berubah, koneksi berhenti dan tidak ada pilihan "terima saja". Kunci privat 0600 |
| **Keadaan gagal** | Kode rusak atau terpotong, alamat tidak terjangkau, kunci ditolak, identitas tidak cocok, `ssh` tidak terpasang, server tanpa agent GripHub |
| **Diuji dengan** | `sshd` asli di port lokal: kunci HP tetap ada setelah kunci laptop ditambah (T26), identitas palsu ditolak (G15), kode rusak ditolak |
| **Selesai bila** | `griphub pair` lalu `griphub attach --check` tersambung tanpa sandi dan tanpa menyentuh `~/.ssh` pengguna |

## S3. `griphub attach`

| | Isi |
|---|---|
| **Sebelum tersambung** | Baca `~/.griphub/host.json` lewat SSH. Tidak ada berarti host lama: tanya "HP akan terputus dari agent selama kamu di sini. Lanjut? [y/N]" (`--takeover` melewati pertanyaan) |
| **Layar** | Baris kepala: server, proyek, nama chat. Riwayat chat terbuka, lalu jawaban yang mengalir. Kartu izin dengan Izinkan/Tolak. Ctrl+C menghentikan giliran, Ctrl+D atau `/keluar` keluar. Pesan sistem untuk putus, menyambung, dan "mungkin sudah sampai" |
| **Disiplin chat (S1 di rancangan)** | Bawaan: tidak pindah chat. `/chats` hanya menampilkan daftar. Bila pengguna memilih pindah, ghc mengingat chat semula, mengembalikannya saat keluar, lalu meminta host restart saat idle supaya app memuat ulang |
| **Keluar** | Agent di server tetap bekerja. Bila giliran masih berjalan, ghc mengatakannya |
| **Keadaan gagal** | Host mati (keluar 3 dari `griphub-attach`), ditendang HP, laptop tidur (sambung lagi dan menyusul), host restart (muat ulang), agent sibuk saat attach (tampilkan giliran yang berjalan) |
| **Juga** | Dijalankan di server itu sendiri sebagai akun agent: tersambung langsung ke soket, tanpa SSH (G21) |
| **Diuji dengan** | Host tiruan lewat `sshd` asli: prompt, jawaban, izin, putus di tengah giliran, tendangan, host restart |
| **Selesai bila** | Chat yang dibuka di HP bisa dilanjutkan di terminal dan kembali ke HP dengan isi yang sama |

## S4. Modul sesi

| | Isi |
|---|---|
| **Mesin** | `link/src/session.ts`: baca header dan entri; `revision` (`entries`, `lastEntryId`, `idsHash`); hubungan dua salinan (sama, maju, tertinggal, bercabang); fork dengan id baru, `cwd` tujuan, `parentSession`, dan catatan serah terima `griphub_handoff` yang tidak tampil |
| **Proyek** | `link/src/project.ts`: `projectKey` dari `origin` git (ssh dan https sama), lalu nama folder, `.chats`, dan akar; subfolder sebagai `rel`; peta lokal di `~/.griphub-code/link/projects.json` |
| **Rahasia** | Pindai chat dengan pola rahasia yang sudah ada di `core`; tampilkan jenis dan jumlah, tidak pernah nilainya. Pilihan: kirim, samarkan di salinan, batal |
| **Format** | Versi header lebih baru dari yang dikenal: hanya-baca (G22) |
| **Diuji dengan** | Tabel peta proyek (T18), chat hasil fork dibuka pi asli dengan isi sama (T19), sifat "tidak ada pesan yang hilang" untuk pasangan salinan acak (T20) |

## S5. Lewat server: `send server` dan `pull`

| | Isi |
|---|---|
| **`griphub send server`** | Tunggu giliran selesai. Tampilkan yang ikut dan tidak: berkas rahasia, perubahan belum di-commit, pekerjaan latar. Proyek ada di `~/workspace/<nama>` server, atau diklon. Perubahan kerja dikirim sebagai `git bundle` ke `refs/griphub/handoff/<id>`; folder server bersih: diterapkan, kotor: worktree baru. Berkas chat ditulis dengan `cwd` server ke nama sementara, diperiksa `sha256`, lalu di-rename. Chat lokal menjadi hanya-baca |
| **`griphub pull`** | Pilih chat dari server. Agent sibuk: tunggu atau tawarkan `attach`. Ambil berkas chat lewat SSH tanpa attach, jadi HP tidak terputus. Kode dibawa lewat `git bundle`. Folder lokal kotor: worktree baru. Chat menjadi chat lokal baru (fork) |
| **Keadaan gagal** | Proyek tidak ada di tujuan, folder kotor, berkas terpotong (G14), disk penuh, chat lebih baru di server sejak ditarik |
| **Diuji dengan** | `sshd` asli dan folder server tiruan: chat muncul di daftar host tiruan tanpa menendang klien; pohon kotor, belum dilacak, berkas rahasia (T24); berkas rusak dibuang dan yang lama utuh |

## S6. Lewat GitHub: `send phone` dan `pull`

| | Isi |
|---|---|
| **Untuk siapa** | Pengguna app mode HP (tanpa server), lewat repo privat `griphub-sync` yang dibuat app |
| **`griphub pull --phone`** | Ambil repo, kelompokkan chat menurut proyek, fork ke id baru dengan `cwd` laptop. Proyek dengan remote diklon; perubahan belum di-commit di HP tidak ada di repo, dan ghc mengatakannya |
| **`griphub send phone`** | Pelajari akar workspace HP dari chat lain di repo (tidak menebak). Selalu chat baru, tidak pernah menambah ke chat milik HP. Pindai rahasia, minta konfirmasi, tambah chat dan `projects.json`, push. Push kalah balapan: ambil ulang, hitung ulang, maks. 3 kali |
| **Akses GitHub** | Memakai `git` dan login GitHub yang sudah ada di mesin itu. ghc tidak menyimpan token |
| **Keadaan gagal** | Repo belum ada, belum pernah sync dari HP (akar tidak diketahui), proyek tanpa remote, push ditolak, repo dikosongkan (tidak menghapus apa pun di lokal) |
| **Diuji dengan** | Repo bare lokal sebagai GitHub. `sync.ts` dari app yang bisa dijangkau dijalankan atas repo yang diisi ghc: folder `ghc/` bertahan, chat baru masuk (T22). Catatan: itu `sync.ts` v1.0.11, bukan v1.0.165 |

## S7. Uji pindah chat

Skenario utama, otomatis, tanpa kredit:

1. HP (klien tiruan yang berperilaku seperti app) membuka chat dan mengirim 2 pesan lewat host tiruan.
2. Laptop `attach`, HP ditendang. Laptop mengirim 2 pesan. Koneksi SSH **diputus paksa** di tengah jawaban; ghc menyambung lagi dan menyusul.
3. Laptop keluar. HP mengambil alih dan mengirim 1 pesan.
4. Periksa berkas chat di disk: 5 pesan pengguna, urut, tidak ada yang ganda, semua jawaban ada.

Varian: prompt terkirim tepat saat putus (ditandai, tidak diulang), host restart di tengah, jalur `pull` lalu `send server`, dan jalur GitHub `pull --phone` lalu `send phone`.

## S8. Versi uji

- Sejak `0.3.0-uji.6` semua tahap ada di `main`; `pasang.sh` dan `griphub update` menunjuk ke sana.
- Panduan singkat di `docs/panduan.md`: pair, attach, send, pull, dan apa yang belum terbukti.
- Langkah di VPS dan HP kamu jalankan sendiri. `attach` tidak memakai kredit ghc; agent di server memakai kredit seperti biasa saat kamu mengirim pesan.

## S9. Perubahan app (bagian 11.6)

Belum dikerjakan. Sumbernya sudah ditemukan, tetapi sesi kerja ini tidak bisa menyimpan ke repo itu (namanya bentrok dengan `seseegy/griphub` di sesi yang sama), jadi dikerjakan di sesi terpisah. PR #44 (`claude/fix-approval-gaps`, celah persetujuan) sudah digabung ke `main` dan mengubah `guard.ts`, yang juga disentuh nomor 4; cabang baru dibuat di atasnya. Urutan yang direncanakan, sesuai rancangan (nomor 1 dan 6 dulu karena berguna tanpa ghc):

| # | Perubahan | Di mana |
|---|---|---|
| 1 | `event.sessionId`, `prompt.expectSession`, `prompt.clientMsgId`; app memuat `state` setiap tersambung lagi | host + app |
| 6 | Sinkron GitHub menyimpan kedua versi chat yang bercabang (S2 di rancangan) | host |
| 3 | `host.json` dan `features` di `hello_server` | host |
| 4 | `approval_dismiss` saat dijawab, jawaban terlambat diberi tahu | host |
| 2, 5 | Hub banyak klien dan kemudi | host + app |
| 7 | Daftar perangkat dan pencabutan | host + app |

Setiap perubahan diuji dengan tes host yang ada (T1 sampai T17) dan app versi sekarang harus tetap bekerja (T32). Rilis app dan unggah ke toko menunggu persetujuanmu.

## S10. Gabung dan rilis

ghc sudah digabung ke `main` atas persetujuanmu, mulai `0.3.0-uji.6`. npm, perubahan app, rilis app, dan Tahap 4 tetap menunggu persetujuanmu.

---

## Daftar periksa

Keadaan: `[ ]` belum, `[x]` selesai dan terbukti di tes, `[~]` ada tetapi belum lengkap, `[-]` terhalang.

| | Rancangan | Hal | Bagian | Bukti |
|---|---|---|---|---|
| [x] | 11.7, 10.1 | `pair`: kunci khusus, satu baris, identitas dipin | S2 | `link/test/ssh`: pair lalu periksa |
| [x] | 10.1 | Kode `griphub1:` dari bootstrap diterima | S2 | `link/test/ssh`: kode griphub1 |
| [x] | 11.7 | Identitas berubah: berhenti tanpa "terima saja" (G15) | S2 | `link/test/ssh`: identitas server berubah |
| [x] | 15 T26 | Kunci laptop ditambah tanpa menghapus kunci HP | S2 | `link/test/ssh`: kunci HP tetap ada |
| [x] | 1.6 | Resume, buang `seq` ganda, `gap` memuat ulang | S1 | `link/test/client`, `link/test/hub-asli` |
| [x] | 1.1 | Ping, `background`, sambung ulang bertahap | S1 | `link/test/client`: ping, host mati |
| [x] | 11.8 | Prompt terbang saat putus: "mungkin sudah sampai" (G5) | S1 | `link/test/client`: prompt di jalan |
| [x] | 11.2, 8.2 | Peringatan host lama sebelum attach, `--takeover` | S3 | `link/test/ssh`: host versi sekarang dikenali; `test/sambung` |
| [x] | 11.2 | Keluar tidak menghentikan agent | S3 | `test/sambung`: HP melanjutkan chat yang sama |
| [~] | 1.6 S1 | Tidak pindah chat bawaan; pulihkan chat dan restart saat idle | S3 | Dibuat di `cli/link/attach.ts`; belum ada uji otomatis untuk `/buka` |
| [x] | 14 G1 | Laptop tidur, menyusul saat tersambung lagi | S3 | `test/sambung`: koneksi diputus di tengah jawaban |
| [x] | 14 G2 | Host restart: muat ulang, kartu izin lama dibuang | S3 | `link/test/client`: host restart; `test/sambung`: dinyalakan ulang saat menunggu izin |
| [~] | 14 G21 | Di server sendiri: soket langsung | S3 | `socketWire` diuji; pemilihan otomatis di `cli/link/remote.ts` belum diuji |
| [x] | 9.1 | `projectKey` dan peta folder (T18) | S4 | `link/test/session`: proyek |
| [x] | 9.3 | Hubungan salinan per id pesan, fork saat bercabang (T20) | S4 | `link/test/session`: sifat, 300 pasangan acak |
| [x] | 9.2 | Hanya `cwd` header yang berubah, catatan serah terima (T19) | S4 | `link/test/session`: fork dibuka pi asli |
| [x] | 13 | Pindai rahasia: jenis dan jumlah, tanpa nilai | S4 | `link/test/session`: rahasia di chat |
| [x] | 12 aturan 5 | Format lebih baru: hanya-baca (G22) | S4 | `link/test/session`: berkas rusak atau lebih baru |
| [x] | 11.3, 9.6 B | `send server`: bundle, worktree bila kotor, rename atomik | S5 | `test/sambung`: pull lalu send server |
| [x] | 11.5 | Berkas rahasia tidak ikut, namanya disebut | S5 | `test/sambung`: `.env` tidak ikut |
| [x] | 9.5 B | `pull` dari server tanpa menendang HP | S5 | `test/sambung`: dibaca lewat SSH, bukan attach |
| [x] | 14 G14 | Berkas terpotong: dibuang, yang lama utuh | S5 | sidik jari diperiksa di kedua sisi; `link/test/session`: tidak pernah menimpa |
| [x] | 14 G12, G13 | Proyek tidak ada, pohon kotor | S5 | `test/sambung`: worktree baru; klon bila tidak ada |
| [x] | 9.5 C | `pull --hp` dari `griphub-sync` | S6 | `test/sambung`: lewat griphub-sync |
| [x] | 9.6 C | `send hp`: selalu chat baru, akar HP dipelajari | S6 | `test/sambung`: lewat griphub-sync |
| [~] | 14 G10, G11 | Push kalah balapan, repo dikosongkan | S6 | Ulang maks. 3 kali dibuat; balapan belum diuji. Repo kosong: ghc menolak mengirim, tidak menghapus apa pun |
| [~] | 15 T22 | `sync.ts` app memproses repo isian ghc | S6 | Dibandingkan dengan kode `sync.ts` v1.0.167 (nama folder, `projects.json`, chat baru), belum dijalankan |
| [x] | 13 | HP → laptop → HP tanpa hilang atau ganda, dengan putus | S7 | `test/sambung`, dengan host tiruan; belum dengan agent dan app asli |
| [x] | | Versi `0.3.0-uji.6` dan pasang dari `main` | S8 | `pasang.sh` dari `main` |
| [ ] | 11.6 #1-7 | Perubahan app dan host | S9 | Sumber ditemukan; dikerjakan di sesi terpisah |

---

## Yang bertentangan, dan pilihannya

| Hal | Pilihan | Alasan |
|---|---|---|
| Rancangan memakai nama `ghc attach`; perintah ghc adalah `griphub` | `griphub attach`, `griphub pair`, dan seterusnya | Satu nama perintah untuk pengguna |
| Folder data `~/.ghc` (sinkron-lengkap 9.2) dan `~/.griphub-code` (projectghc) | `~/.griphub-code` | Sudah dipakai sejak Tahap 0 |
| Tampilan `attach`: TUI penuh atau baris | Tampilan baris dengan penggambar markdown dan kartu yang sudah ada | TUI Tahap 1 terikat pada agent lokal; menyalinnya untuk agent jauh adalah pekerjaan besar yang belum dibutuhkan |
| pi ghc 1.11.0, host 1.10.0 | Header chat versi 3 di keduanya; versi lebih baru dibuka hanya-baca | Aturan 5 di rancangan bagian 12 |

## Pertanyaan terbuka dari rancangan

Pertanyaan 1, 3, 7, dan 8 (memori, kunci per akun, E2EE, umur app lama) tidak dibutuhkan untuk fase 0. Pertanyaan 5 (pemilik VPS atau pengguna HP tanpa server) menentukan urutan uji lapangan; keduanya dibangun.

## Risiko

| Risiko | Penanganan |
|---|---|
| Host asli berbeda dari host tiruan | Lapisan sambungan diuji melawan `Hub` asli; perintah agent ditulis dari `host.ts` v1.0.167. Galat yang tidak dikenal dilaporkan apa adanya |
| Proses `node` di server tidak ada di PATH SSH | Pembantu memakai `node` atau `/usr/local/bin/node`, sama dengan unit systemd host |
| App mencampur transkrip setelah ghc pindah chat (S1) | ghc tidak pindah chat kecuali diminta, dan memulihkan saat keluar |
| Chat bercabang tertimpa sinkron GitHub app (S2) | ghc selalu membuat chat baru dan tidak pernah menambah ke chat milik HP |
| Rahasia di chat ikut berpindah | Dipindai dan ditanyakan sebelum dikirim |
