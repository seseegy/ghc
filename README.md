# GripHub Code

Coding agent di terminal untuk [GripHub Router](https://griphubrouter.web.id). Perintahnya `griphub`.

**Status: Tahap 0 (fondasi) selesai.** Belum ada tampilan chat, belum ada di npm. Rancangan lengkapnya di [projectghc.md](projectghc.md).

## Yang sudah bisa dipakai

Perlu Node.js 22.19 atau lebih baru.

```bash
git clone -b tahap-0-fondasi https://github.com/seseegy/ghc
cd ghc
npm ci
npm run griphub -- policy check "rm -rf build"
```

| Perintah | Isi |
|---|---|
| `griphub policy check "<perintah>"` | Apakah perintah diizinkan, ditanyakan, atau ditolak, beserta alasannya. Tidak menjalankan apa pun |
| `griphub -p "<pesan>" --model <id>` | Percobaan sekali jalan di atas pi. Memakai kredit. Tindakan yang seharusnya ditanyakan langsung ditolak |

Di dalam repo, tulis `npm run griphub --` di depannya. Kode keluar `policy check`: 0 diizinkan, 3 ditanyakan atau ditolak, 2 salah pakai.

## Cek biaya dengan permintaan nyata

Sudah dijalankan pada 22 Desember 2026: 50 dari 50 cocok ([hasilnya](docs/temuan.md#uji-biaya-nyata)). Bisa diulang kapan saja, misalnya setelah tarif berubah.

Mencocokkan perkiraan biaya dengan log router pada 50 permintaan kecil. Berkasnya berdiri sendiri, jadi tidak perlu `npm ci`:

```bash
curl -fsSLO https://raw.githubusercontent.com/seseegy/ghc/tahap-0-fondasi/cek-biaya.mjs
node cek-biaya.mjs
```

Skrip menanyakan API key di kolom tersembunyi, menunjukkan perkiraan biaya, lalu menunggu persetujuan. Kunci tidak pernah ditulis ke disk. `Ctrl+C` menghentikan kapan saja dan hasil yang sudah ada tetap ditampilkan. Pilihan lain: `--jumlah 10`, `--lanjut 24` (24 sudah cocok, kirim sisanya saja), `--model <id>`.

Skrip berhenti berdasarkan pemakaian nyata, dan angka "Paling buruk" memuat satu permintaan sepenuh konteks model. Tidak ada cara memastikan lebih rendah dari itu sebelum router menghitung.

## Isi repo

| Folder | Isi |
|---|---|
| `packages/core` | Akun, tarif, model, penyimpanan, dan pemeriksa perintah. Tanpa tampilan, tanpa paket luar |
| `packages/cli` | Titik masuk `griphub`, teks Indonesia dan Inggris, ekstensi pi |
| `packages/link` | Kosong, untuk Tahap 3 |
| `test` | Router tiruan, daftar kasus perintah, dan tes lewat proses sungguhan |
| `docs` | [Temuan Tahap 0](docs/temuan.md) dan [batas keamanan](docs/keamanan.md) |

## Mengerjakan

```bash
npm run check          # tipe, pemindaian rahasia, bangun, semua tes
npm run policy:score   # berbahaya yang lolos dan aman yang ditanya
npm run bench          # kecepatan buka di mesin ini
```

Tes tidak menghubungi internet dan tidak memakai kredit. Versi pi dikunci di `packages/cli/package.json`; naik versi hanya setelah semua tes lulus.

## Lisensi

Lisensi untuk kode repo ini belum dipilih. Bagian yang diadaptasi dari [griphub](https://github.com/Rosyidputrar/griphub) tetap berlisensi MIT, dengan pemberitahuannya di [LICENSES/griphub-MIT.txt](LICENSES/griphub-MIT.txt). [pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) dipakai sebagai paket terpisah, juga MIT.
