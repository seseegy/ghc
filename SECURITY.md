# Melaporkan celah keamanan

Jangan tulis rincian celah di Issue, Discussion, atau grup, karena semuanya bisa dibaca umum.

1. Buka [laporan tertutup](https://github.com/seseegy/ghc/security/advisories/new) di tab **Security** repo ini. Hanya kamu dan pengelola repo yang bisa membacanya.
2. Bila tombol **Report a vulnerability** tidak ada, buat [Issue](https://github.com/seseegy/ghc/issues/new) yang hanya berbunyi "minta jalur tertutup untuk laporan keamanan", tanpa rincian apa pun, supaya pengelola bisa membukakan jalurnya.

Yang membantu: versi (`griphub --version`), sistem operasi, langkah untuk mengulanginya, dan akibatnya. Jangan sertakan kunci API atau data orang lain.

## In English

Please do not post details in public issues. Use [private reporting](https://github.com/seseegy/ghc/security/advisories/new) in the **Security** tab. If the **Report a vulnerability** button is missing, open an issue that only asks for a private channel, with no details.

## Yang termasuk

- Perintah atau tindakan berisiko yang jalan tanpa ditanya, atau lolos dari sandbox.
- Kunci API atau rahasia yang tampil, tertulis, atau terkirim ke tempat yang salah.
- Repo, halaman web, skill, atau server MCP yang bisa mengubah izin atau mengambil alih agent.
- Pemasangan, pembaruan, dan sambungan ke HP.

Batas yang sudah diketahui ada di [batas keamanan](docs/keamanan.md). Bila batas itu ternyata lebih longgar dari yang tertulis, laporkan juga.

Perbaikan hanya dibuat untuk versi terbaru, jadi jalankan `griphub update` dulu. Celah di situs atau API GripHub Router ditangani pengelola router, lewat kontak di [situsnya](https://griphubrouter.web.id).
