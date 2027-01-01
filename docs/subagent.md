# Subagent buatan sendiri

Subagent adalah agent kecil yang mengerjakan satu tugas di percakapan terpisah. Kamu bisa membuat sendiri: beri peran, model, dan batasnya sekali, lalu agent utama memakainya saat tugasnya cocok. Ada sejak `griphub` 0.18.0 dan app 0.20.0.

**Cara membuat:** di terminal `/agents`, lalu **Atur subagent**. Di app, menu chat, **Subagent dan kerja latar**, lalu **Atur subagent**; atau **Pengaturan > Subagent**. Bisa juga ditulis langsung sebagai berkas.

Subagent juga bisa mengerjakan [otomasi](app.md#otomasi): pilih di **Dikerjakan oleh** saat mengatur otomasinya, atau `griphub automation add "..." --daily 20:00 --agent <nama>`. Perlu `griphub` 0.19.0. Bila berkasnya dihapus atau isinya di folder proyek belum kamu setujui, otomasinya gagal dan menyebut sebabnya; tugasnya tidak dialihkan ke agent biasa, atau ke subagent lain yang sudah ada di chat itu.

## Tempatnya

| Berkas | Dipakai di |
|---|---|
| `~/.griphub-code/agents/<nama>.md` | Semua proyek |
| `.griphub-code/agents/<nama>.md` di folder proyek | Proyek itu, setelah kamu menyetujui isinya |

Yang dari folder proyek ditanyakan saat foldernya dibuka, lengkap dengan arahannya, dan ditanyakan lagi bila isinya berubah, misalnya setelah `git pull`. Bila namanya sama dengan buatanmu, buatanmu yang dipakai. Paling banyak 20 di setiap tempat.

## Isinya

```markdown
---
name: Penjaga tes
description: Menjalankan tes lalu memperbaiki yang gagal
model: hemat
profile: full
commands:
  - npm test
paths:
  - src
credits: 5
minutes: 15
---

Cari sebabnya dulu, baru ubah kodenya. Jangan melemahkan tesnya.
```

| Kepala | Arti | Bawaan |
|---|---|---|
| `description` | Kapan dipakai. Wajib; agent utama memilih dari sini | |
| `name` | Nama di layar | Dari nama berkasnya |
| `model` | `chat` ikut chat, `hemat` termurah yang sanggup, `pintar` dipilih Router Pintar menurut tugasnya, atau id satu model | `hemat` untuk `read`, `chat` untuk `full` |
| `profile` | `read` hanya membaca, `full` boleh mengubah | `read` |
| `commands` | Perintah yang boleh, selain yang hanya membaca. Ditulis persis, atau diakhiri `*` | `read`: tidak ada. `full`: semua, mengikuti izin chat |
| `paths` | Folder atau berkas yang boleh diubah, dihitung dari folder proyek. Hanya untuk `full` | Semua di folder proyek |
| `credits`, `minutes` | Batas setiap kali bekerja. Yang lebih kecil antara ini dan `/settings` yang berlaku | Ikut `/settings` |

Di bawah kepala adalah arahan untuk subagent itu. Kepala yang salah ketik membuat berkasnya tidak dipakai, dan sebabnya disebut di **Atur subagent**. Jadi `comands:` tidak pernah diam-diam berarti "boleh semua".

## Yang tidak bisa dilakukan definisi

- Melonggarkan izin. Perintah di `commands` tetap ditanyakan sesuai mode izin chatnya, dan mode Rencana tetap hanya membaca.
- Bekerja di latar bila punya `commands` atau `profile: full`, karena tidak ada yang bisa menjawab izinnya.
- Memanggil subagent lain. Subagent tetap satu tingkat.

Batas `paths` berlaku untuk mengubah berkas. Program di `commands` bisa menulis ke mana pun yang diizinkan [sandbox](keamanan.md), jadi sebut hanya program yang kamu percaya.

## Yang sudah ada

| Nama | Gunanya |
|---|---|
| Pembaca (`reader`) | Mencari dan membaca banyak berkas, dengan model hemat |
| Pekerja (`worker`) | Mengerjakan satu tugas, termasuk mengubah berkas |
| Peninjau (`reviewer`) | Memeriksa perubahan sebelum dianggap selesai. Hanya membaca, dan hanya jalan bila diminta |

**Memberi tugas langsung:** pilih subagent-nya di **Atur subagent**, lalu **Beri tugas**. Subagent tidak melihat isi chat, jadi jelaskan tugasnya dengan lengkap. Untuk Peninjau, tugasnya boleh dikosongkan: ia memeriksa perubahan yang belum di-commit. Laporannya diteruskan ke agent utama saat ia bekerja lagi. `/undo` bisa mengembalikan tugas itu seperti mengembalikan pesan, juga bila chatnya belum berisi pesan.

Subagent yang definisinya dihapus masih bisa dibaca percakapannya, tetapi tidak bisa dilanjutkan.
