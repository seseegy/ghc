# server

Layanan yang membuat chat tetap jalan setelah terminal ditutup, dan membukanya untuk HP. Dinyalakan dengan `griphub server`. Cara memakainya di [panduan](../../docs/panduan.md#layanan-untuk-app-griphub-code-di-hp).

```text
App di HP --SSH--> jembatan --soket Unix--> layanan induk --> satu proses per chat --> GripHub Router
```

Bila [endpoint khusus](../../docs/keamanan.md#alamat-router-dan-endpoint-khusus) dipasang, proses chat menuju alamat itu. Alamat dan kunci dari environment diteruskan induk ke proses chat.

- **Tidak ada port baru.** Kunci HP di `~/.ssh/authorized_keys` hanya boleh menjalankan satu perintah, yaitu jembatan ke soket layanan.
- **Induk tidak memuat mesin agent.** Setiap chat punya proses sendiri, jadi satu chat yang mati tidak membawa yang lain.
- **Pesan tidak hilang dan tidak ganda.** Pesan dari HP ditulis ke disk sebelum dinyatakan tersimpan, dan setiap nomornya diingat 30 hari.
- **Satu chat ditulis satu tempat.** Berkasnya dilepas di antara dua giliran, supaya terminal bisa membukanya.

| Berkas | Isi |
|---|---|
| `layanan.ts`, `jalan.ts` | Induk: soket, daftar chat, giliran, batas, dan pembaruan |
| `chat.ts`, `chat-proses.ts`, `siaran.ts`, `masuk.ts` | Satu chat: mesin, aliran ke HP, dan kotak masuk |
| `kartu.ts`, `tanya.ts` | Pertanyaan izin sebagai kartu di HP |
| `isi.ts`, `berkas.ts` | Yang dibaca HP satu per satu: gambar, berkas, info, ekspor |
| `pairing.ts`, `perangkat.ts`, `kunci.ts`, `qr.ts` | Menyambungkan dan mencabut HP |
| `unit.ts`, `nyala.ts`, `cek.ts`, `kembali.ts`, `versi.ts` | Penjaga (systemd atau crontab), pemeriksaan, dan pergantian versi |
| `coba.ts`, `klien*.ts` | Klien uji di terminal: `griphub server coba` |
| `kata.ts`, `teks.ts` | Teks untuk terminal dan untuk HP |

Datanya di `~/.griphub-code/server`, dan lognya di `~/.griphub-code/logs/server.log` tanpa isi chat. Yang dijaga dan yang tidak ada di [batas keamanan](../../docs/keamanan.md#layanan-dan-hp).
