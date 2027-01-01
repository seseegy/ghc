# Cadangan dan pemulihan

`griphub backup` menyimpan chat, ingatan, dan setelan. `griphub restore` menggabungkannya ke mesin lain, atau ke mesin yang sama setelah datanya hilang. Perlu `griphub` 0.6.0.

## Yang paling sering dipakai

| Perintah | Guna |
|---|---|
| `griphub backup` | Satu berkas di folder home, misalnya `griphub-backup-2026-12-27.tgz` |
| `griphub backup --encrypt` | Sama, dikunci dengan passphrase (`.tgz.enc`) |
| `griphub restore <berkas> --dry-run` | Melihat yang akan berubah, tanpa menulis apa pun |
| `griphub restore <berkas>` | Menggabungkan isinya ke mesin ini |
| `griphub restore --last` | Kembali ke simpanan otomatis sebelum `griphub update` terakhir |
| `griphub backup --github --daily` | Setiap hari ke repo GitHub privat, selalu terkunci |
| `griphub backup --to akun@server` | Pindah ke mesin lain lewat SSH dalam satu langkah |

`griphub backup --help` menyebut semua pilihannya.

## Yang ikut dan tidak

| Isi | Ikut |
|---|---|
| Chat, nama dan sematannya | Ya |
| Percakapan subagent, dengan penyaringan yang sama (sejak `griphub` 0.17.0; cadangannya tidak bisa dibuka versi sebelumnya) | Ya |
| Subagent buatan sendiri di `~/.griphub-code/agents`, dengan penyaringan yang sama (sejak `griphub` 0.18.0; cadangannya tidak bisa dibuka versi sebelumnya) | Ya; yang bernama sama tidak ditimpa |
| Ingatan, setelan, izin tersimpan, kepercayaan folder, server MCP | Ya |
| Kunci API dan token MCP | Hanya dengan `--with-keys`, dan berkasnya selalu terkunci |
| Titik simpan untuk `/undo` | Hanya dengan `--with-checkpoints`, dan berkasnya selalu terkunci: isinya salinan berkas proyek, yang bisa memuat `.env` |
| Kunci SSH, daftar HP, pesan terjadwal, skill, izin perintah dari HP dan mode Bypass, log, dan simpanan sementara | Tidak pernah |

Kunci milikmu sendiri yang pernah tertulis di chat selalu diganti penanda. Rahasia lain di chat dan ingatan ditanyakan: disamarkan, atau ikut di berkas yang dikunci. Pengenalannya berdasarkan bentuk, jadi bisa meleset; untuk disimpan di tempat orang lain, pakai `--encrypt`. Token di konfigurasi MCP diganti nama variabel seperti `${NAMA_TOKEN}`, dan `restore` menyebut variabel yang perlu diisi.

Penguncian memakai scrypt dan AES-256-GCM. **Passphrase yang hilang tidak bisa diganti**, dan tidak ada kunci pemulihan. Simpan di pengelola kata sandi.

## Memulihkan

- Seluruh berkas diperiksa dulu. Yang rusak, terpotong, berpassphrase salah, atau dari format yang lebih baru ditolak sebelum ada yang ditulis.
- Chat yang sudah ada dilewati. Fakta di ingatan, izin, dan server MCP yang belum ada ditambahkan.
- Yang berbeda ditanyakan: setelan, server MCP dan kunci yang sama namanya, dan chat yang lebih panjang di cadangan. `--ya` mempertahankan yang ada di mesin ini.
- Yang diganti disalin dulu ke `~/.griphub-code/backup/diganti`, kecuali kunci.
- Server MCP di cadangan bisa menjalankan program, jadi semuanya ditampilkan sebelum kamu menyetujui. Pulihkan hanya berkas buatanmu sendiri.

**Folder proyek yang letaknya berbeda.** Chat terikat pada folder proyeknya. Bila folder itu tidak ada, `restore` memakai folder proyek git yang sama yang sudah dikenal di sini, lalu letak yang sama di folder home yang baru. Selain itu ditanyakan, atau sebutkan sendiri: `--map /home/lama/toko=/srv/toko`. Kode proyeknya sendiri tidak ikut; pindahkan dengan git.

## Sebelum `griphub update`

`griphub update` menyimpan chat, ingatan, dan setelan dulu di `~/.griphub-code/backup`, tanpa kunci dan titik simpan. Tiga yang terakhir disimpan. Isi chatnya apa adanya, jadi samarkan dulu dengan `griphub backup --mask` kalau mau dibagikan. Memasang ulang langsung dengan `pasang.sh` tidak membuat simpanan ini.

## Ke GitHub

Perlu `git` yang sudah bisa mengirim ke GitHub, dan `gh` untuk mengenali akunmu dan memastikan reponya privat. Repo bawaannya `griphub-backup` di akunmu, dan dibuat hanya setelah kamu setujui. Pilih yang lain dengan `--repo pemilik/nama`.

- Isinya selalu dikunci sebelum dikirim. Repo publik ditolak.
- Repo itu khusus untuk cadangan. Riwayatnya satu commit yang selalu diganti supaya tidak membesar, jadi repo yang berisi hal lain ditolak.
- Tujuh cadangan terakhir dari setiap mesin disimpan.
- `--daily` mengulanginya setiap hari selama `griphub server` jalan, dan melewati hari tanpa perubahan. Pilihan `--keys`, `--checkpoints`, dan `--mask` dari perintah itu ikut dipakai setiap hari. Passphrase-nya disimpan di mesin itu, di berkas yang hanya bisa dibaca akunmu. `--daily=off` menghentikannya dan menghapus passphrase-nya.
- Mengambilnya di mesin lain: `griphub restore --github`.

## Pindah mesin lewat SSH

`griphub backup --to akun@server` memakai `ssh` dan setelan SSH milikmu. Datanya dikunci dengan passphrase acak sekali pakai, dikirim, lalu langsung dipulihkan di sana. Yang sudah ada di sana tidak ditimpa, dan data di mesin ini tidak berubah. Tambahkan `--with-keys` supaya kunci API ikut. Kalau GripHub Code belum ada di sana, kamu ditanya dulu sebelum dipasang.

## App Android

**Pengaturan > Cadangan app** menyimpan setelan tampilan dan draf di HP ke satu berkas, di tempat yang kamu pilih, dan memulihkannya. Chat tidak ada di berkas itu karena yang asli ada di server. Kunci SSH dan sambungan server juga tidak ikut, jadi HP baru perlu disambungkan lagi dengan `griphub hp`. Cadangan otomatis Android tetap mati untuk alasan yang sama.
