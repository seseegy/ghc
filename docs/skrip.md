# Mode skrip dan CI

`griphub -p "pesan"` mengerjakan satu permintaan tanpa layar, lalu selesai. Ia tidak pernah bertanya: yang seharusnya ditanyakan langsung **ditolak**, dan agent diberi tahu apa yang boleh sejak awal.

```bash
griphub -p "Perbaiki lint" --allow "npm run lint" --max-credits 5
```

Jawaban agent ditulis ke stdout. Kemajuan, biaya, dan peringatan ditulis ke stderr, jadi keluarannya bisa langsung dialirkan ke program lain. Pesan `-` dibaca dari masukan:

```bash
git diff | griphub -p - --no-session
```

## Pilihan

| Pilihan | Guna |
|---|---|
| `--allow "<perintah>"` | Mengizinkan satu pola perintah, bisa diulang. Pola yang terlalu lebar, seperti `bash *`, ditolak |
| `--max-credits <n>` | Batas kredit, termasuk subagent. Bawaannya mengikuti batas per chat, yaitu 50 |
| `--max-turns <n>` | Batas langkah |
| `--json` | Satu peristiwa JSON per baris di stdout |
| `--no-session` | Tidak menyimpan chat |
| `-c` | Melanjutkan chat terakhir di folder ini |
| `--model <id>`, `--thinking <tingkat>` | Model (`auto` = Router Pintar) dan tingkat berpikir: `off`, `low`, `medium`, `high`, `max` |
| `--prompt "<instruksi>"` | Prompt tambahan, misalnya gaya jawaban |
| `--trust` | Mempercayai folder untuk sekali ini saja |
| `--lang id\|en` | Bahasa |

## Kunci API

Di CI, simpan kunci sebagai rahasia dan berikan lewat `GRIPHUB_API_KEY`. Pakai kunci khusus dengan batas kredit yang dibuat di portal GripHub. Kunci di argumen ditolak, karena argumen terlihat di daftar proses.

Untuk endpoint OpenAI-compatible sendiri, isi `GRIPHUB_BASE_URL` (misalnya `https://api.example.com/v1`) dan `GRIPHUB_CUSTOM_API_KEY`. Keduanya bisa dipakai bersama `-p` tanpa `griphub login`. Pada mode ini tidak ada saldo kredit GripHub, jadi `--max-credits` tidak membatasi tagihan penyedia.

## Kode keluar

| Kode | `status` | Arti |
|---|---|---|
| 0 | `completed` | Selesai, dan tidak ada tindakan yang ditolak |
| 1 | `failed` | Gagal karena model, jaringan, atau bug. Juga bila tes proyek dijalankan dan tetap gagal |
| 2 | `misuse` | Salah pakai atau salah setelan |
| 3 | `completed_with_denials` | Selesai, tetapi ada tindakan yang ditolak |
| 4 | `invalid_key` | Kunci bermasalah |
| 5 | `credits_exhausted` | Saldo habis, atau batas kredit tercapai (`"reason":"credit_limit"`) |
| 6 | `limit_reached` | Batas langkah tercapai (`--max-turns`, atau 9.999 panggilan alat), atau agent mengulang perintah yang sama 5 kali |
| 7 | `untrusted_folder` | Folder membawa setelan, skill, atau server MCP yang belum dipercaya. Buka `griphub` di sana sekali, atau pakai `--trust` |
| 130, 143 | `interrupted` | Dihentikan |

## Keluaran `--json`

Setiap baris memuat `v` (versi bentuk, sekarang 1) dan `type`. Peristiwa penutupnya selalu tepat satu, yaitu `turn.completed`, dan kode keluar sama dengan `exit_code` di sana.

```json
{"v":1,"type":"session.started","session":"01a2b2f6-…","model":"auto","mode":"deny_risky","credit_limit":5}
{"v":1,"type":"model.selected","model":"gpt-5.6-luna","class":"light","reasons":["cheapest"]}
{"v":1,"type":"tool.completed","tool":"shell","command":"npm publish","status":"denied","reason":"publish"}
{"v":1,"type":"message.completed","text":"Selesai."}
{"v":1,"type":"turn.completed","status":"completed_with_denials","exit_code":3,"credits":0.02,"credits_source":"router","requests":2,"session":"01a2b2f6-…","denied":1}
```

| `type` | Isi |
|---|---|
| `session.started` | Id chat, model, dan batas kredit |
| `model.selected` | Model yang dipilih Router Pintar dan alasannya |
| `model.switched`, `request.retrying` | Pindah model, atau mencoba lagi, beserta sebabnya |
| `tool.completed` | Satu langkah: `completed`, `failed`, atau `denied` dengan alasannya |
| `message.completed` | Satu jawaban utuh |
| `agent.completed` | Satu subagent selesai, dengan biayanya |
| `verify.completed` | Hasil tes proyek |
| `turn.completed` | Penutup: status, kode keluar, dan kredit. `credits_source`: `router` bila angkanya dari log router, `estimate` bila masih perkiraan, `unknown` bila tarifnya tidak diketahui |

## Yang berbeda dari chat biasa

- Berkas rahasia tidak dibaca, dan rahasia yang dikenali di isi berkas selalu disamarkan sebelum dikirim ke model.
- Tes proyek hanya jalan bila perintahnya diizinkan lewat `--allow` atau pernah kamu setujui di chat.
- Selalu ditolak: menjalankan perintah di luar sandbox, tool MCP yang belum kamu beri "Selalu" di chat, dan situs yang tidak kamu sebut di pesan atau tidak muncul di hasil pencarian.
- Perintah yang perlu izin ditolak kecuali kamu sebut di `--allow`, misalnya `--allow "npm install"`. Izin itu tidak mencakup `npm install nama-paket`, yang harus disebut sendiri. Yang di chat tidak menawarkan "Selalu", seperti menghapus dengan `rm` atau `node -e`, tetap ditolak walau disebut di sana.
