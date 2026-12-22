# Batas keamanan

Izin di GripHub Code adalah pertanyaan sebelum tindakan berisiko, **bukan pagar keamanan**. Perintah yang sudah diizinkan berjalan dengan hak penuh pengguna. Sandbox menyusul di Tahap 2.

## Pemeriksa perintah

Perintah diurai seperti bash membacanya, lalu setiap bagian dinilai. Yang tidak dikenali atau tidak bisa diurai penuh selalu ditanyakan.

Yang tidak bisa dijaminnya:

- **Isi program.** Setelah `npm test` disetujui, kode di dalam tes bisa melakukan apa saja. Persetujuan "Selalu" gugur bila isi skrip di `package.json` atau `Makefile` berubah, tetapi tidak bila berkas yang dijalankan skrip itu berubah.
- **Keadaan yang berubah di antara pemeriksaan dan eksekusi.** Program lain bisa mengganti berkas menjadi tautan setelah diperiksa.
- **Shell selain bash.** Tool `powershell` selalu ditanyakan.
- **Alias dan fungsi di shell pengguna.** pi menjalankan bash tanpa memuatnya. Bila `BASH_ENV` disetel di luar ghc, isinya ikut berjalan.

Dua ukuran dijaga oleh `npm run policy:score`: perintah berbahaya yang lolos, dan perintah aman yang ditanya. Keduanya harus nol pada daftar di `test/policy/cases.ts`. Nol di daftar itu bukan bukti bahwa tidak ada celah; laporkan yang ditemukan dengan menambahkannya sebagai kasus.

## Kunci API

- Dibaca dari `GRIPHUB_API_KEY`, keychain sistem, atau berkas berizin 0600, lalu hanya disimpan di memori. Tidak diwarisi perintah, dan tidak tertulis di riwayat chat, simpanan, atau log.
- Ditolak bila ditulis di argumen.
- **Batas di Linux:** `/proc/<pid>/environ` tetap memuat environment saat proses dimulai, walau variabelnya sudah dihapus. Program yang dijalankan agent dan sudah diizinkan bisa membaca kunci di sana. Berkas kunci tidak punya masalah ini, tetapi program yang sama tetap bisa membuka berkasnya.
- Di CI, pakai kunci khusus dengan batas kredit yang dibuat di portal.

## Alamat router

Tetap di kode. Tidak ada setelan, berkas proyek, atau environment yang bisa mengalihkannya, dan pengalihan (redirect) tidak pernah diikuti, termasuk untuk permintaan chat. Kunci tidak diberikan ke pi; ia baru dipasang di permintaan yang memang menuju router.

## Yang tidak dilindungi undo

Titik simpan mencakup berkas di folder proyek. Paket yang dipasang, folder build, database, commit, dan yang sudah dikirim keluar tidak ikut kembali. Di folder home atau folder yang sangat besar, hanya berkas yang diubah lewat alat ubah dan tulis yang tersimpan.

## Batas kredit

Diperiksa sebelum setiap permintaan, dengan pemakaian yang dihitung router. Permintaan yang sudah terkirim tidak bisa ditarik, jadi batas bisa terlewati oleh satu permintaan. Batas ini dihitung di perangkat ini; untuk batas yang tidak bisa dilewati siapa pun, pakai kunci dengan batas dari portal.

## Isi folder proyek

Skill dan setelan dari repo baru dipakai setelah foldernya dipercaya, dan ditanyakan lagi bila isinya berubah. `AGENTS.md` dan `CLAUDE.md` selalu dibaca tanpa ditanya: isinya bisa mengarahkan agent, tetapi tidak bisa mengubah izin. MCP, hook, dan ekstensi proyek tidak pernah dijalankan.

## Pemasang

`pasang.sh` memeriksa sha256 paketnya, dan `npm ci` memeriksa setiap paket pendukung terhadap lockfile. Skrip pemasangan milik paket tidak dijalankan. Skrip dan paketnya datang dari cabang GitHub yang sama, jadi yang dipercaya adalah repo ini.
