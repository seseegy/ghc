# Rencana pembaruan berikutnya

Dibuat 27 Desember 2026. Isinya rencana yang belum dikerjakan, ditulis sebagai draf: belum tentu jadi, dan urutannya bisa berubah. Setiap butir berdiri sendiri, jadi satu butir bisa dikerjakan tanpa menunggu yang lain.

Keadaan terakhir sebelum draf ini ditulis: `griphub` 0.5.1 dan app Android 0.3.0.

## Draf 1 — Kecepatan jawaban (tok/s) di CLI dan APK

### Keadaan sekarang

| Tempat | Yang tampil di bawah jawaban |
|---|---|
| CLI | `✓ selesai · 12s · deepseek-v4.1-flash-abliterated · 1,2 rb token · 0,72 kredit` |
| APK | `0,72 kredit · deepseek-v4.1-flash-abliterated` |

Durasi dan jumlah token sudah ada, tetapi rasionya tidak pernah dihitung. `tok/s` hanya muncul di info model pada CLI (`packages/cli/src/info.ts:162`), dan itu pun angka rata-rata dari router (`health.tokensPerSecond` di `/api/portal/model-status`), bukan kecepatan jawaban yang baru saja jalan.

### Yang mau ditambahkan

Satu angka `tok/s` di baris yang sama, sesudah durasi.

CLI (`packages/cli/src/ui/blocks.ts:700`):

```text
✓ selesai · 12s · 1.580 tok/s · deepseek-v4.1-flash-abliterated · 1,2 rb token · 0,72 kredit
```

APK (`app/lib/bagian/barang.dart:456`):

```text
12 dtk · 1.580 tok/s · 0,72 kredit · deepseek-v4.1-flash-abliterated
```

Bila layarnya sempit, baris APK melipat jadi dua: `12 dtk · 1.580 tok/s` di atas, `0,72 kredit · model` di bawah. Versi Inggris: `12 s · 1,580 tok/s · 0,72 credits · …`.

### Aturan yang dipakai

- Angka dihitung dari **fase model menulis** saja: token keluaran dibagi waktu dari potongan pertama sampai terakhir. Kalau memakai durasi giliran penuh (yang ikut menghitung panggilan tool, izin, dan menunggu jawaban), angkanya jauh lebih kecil dari yang dirasakan pengguna.
- Hanya **token keluaran** yang dihitung, bukan masukan.
- Ditampilkan hanya bila giliran itu memang menghasilkan teks (ada token keluaran); giliran yang isinya cuma panggilan tool tidak diberi `tok/s`.
- Pembulatan: bilangan bulat di atas 100 (`1.580 tok/s`), satu desimal di bawah 100 (`4,2 tok/s`).
- Kredit tetap disembunyikan di endpoint khusus seperti sekarang; `tok/s` tetap tampil karena tidak bergantung pada tarif GripHub.

### Tempat yang perlu diubah

| Berkas | Untuk apa |
|---|---|
| `packages/cli/src/ui/blocks.ts:700` | Menyusun baris footer giliran; `u.ms` dan `u.tokens` sudah ada di sana |
| `packages/cli/src/text.ts` | Kalimat Indonesia dan Inggris untuk `tok/s` |
| `app/lib/bagian/barang.dart:456` | Baris meta hasil di APK |
| `app/lib/protokol/pesan.dart:378` | `Ringkasan` sudah membaca `ms` dan `kredit`; `tokens` sudah dikirim server (`packages/server/src/tampil.ts:215`) tetapi belum dibaca app |
| `app/lib/bahasa/teks.dart` | Kalimat Indonesia dan Inggris untuk `tok/s` |

### Yang belum diputuskan

- Apakah perlu field baru di ringkasan giliran (`packages/server/src/tampil.ts:213`) untuk waktu menulis dan token keluaran saja. Tanpa itu, `tok/s` di APK hanya bisa memakai `ms` dan `tokens` seluruh giliran — angkanya bisa menyesatkan saat agent banyak memakai tool.
- Apakah `tok/s` ikut disimpan di riwayat chat, atau dihitung ulang saat chat dibuka.
- Apakah angka rata-rata per model ikut dicatat di ledger, supaya bisa dibandingkan dengan `health.tokensPerSecond` router.

### Uji yang perlu ada

- Giliran yang hanya memanggil tool tidak menampilkan `tok/s`.
- Giliran yang dihentikan di tengah jalan tidak menampilkan angka yang lebih tinggi dari kenyataan.
- Endpoint khusus: `tok/s` tampil, kredit tidak.
- Lebar sempit: baris APK melipat dua tanpa memotong nama model.
