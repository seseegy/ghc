/// Ringkasan perubahan setiap versi, yang terbaru di atas. Ikut di dalam app, jadi bisa dibaca tanpa internet.
library;

const yangBaru = <({String versi, List<String> id, List<String> en})>[
  (
    versi: '0.21.1',
    id: [
      'Tugas yang kamu berikan langsung ke subagent bisa **diurungkan**: tekan lama laporannya, atau pakai /undo.',
      '**Server MCP yang tidak menjawab** di otomasi dikabarkan ke HP. Langkahnya dilewati setelah 1 jam, dan jadwal berikutnya tetap jalan.',
      'Kartu persetujuan folder menampilkan **arahan lengkap** setiap subagent.',
      'Perlu griphub 0.19.1 di server.',
    ],
    en: [
      'A task you gave a subagent directly can be **undone**: long-press its report, or use /undo.',
      'You are told when **an MCP server does not answer** in an automation. Its step is skipped after 1 hour, and the next runs go on.',
      'The folder approval card shows the **full instructions** of every subagent.',
      'Needs griphub 0.19.1 on the server.',
    ],
  ),
  (
    versi: '0.21.0',
    id: [
      '**Agent bisa mengusulkan otomasi.** Minta di chat, lalu nyalakan dari kartunya. Tanpa ketukanmu tidak ada yang jalan.',
      'Otomasi bisa **dikerjakan subagent buatanmu**. Pilih di Dikerjakan oleh saat mengaturnya.',
      '**Lampiran tidak dibatasi lagi** jumlah dan ukurannya. Yang besar menampilkan persen terkirim, dan melanjutkan dari tempatnya bila sambungan putus.',
      '**Tanya saat giliran boros** bisa dimatikan di layar kredit.',
      'Perlu griphub 0.19.0 di server.',
    ],
    en: [
      '**The agent can propose an automation.** Ask in the chat, then turn it on from its card. Nothing runs without your tap.',
      'An automation can be **done by your own subagent**. Choose it under Done by when setting it up.',
      '**Attachments have no limit** on number or size any more. Large ones show how much was sent, and carry on from the same place when the connection drops.',
      '**Ask when a turn gets costly** can be turned off on the credit screen.',
      'Needs griphub 0.19.0 on the server.',
    ],
  ),
  (
    versi: '0.20.0',
    id: [
      '**Subagent buatan sendiri**: beri peran, model, perintah, folder, dan batasnya sekali. Ada di menu chat, Subagent dan kerja latar, dan di Pengaturan.',
      '**Peninjau** memeriksa perubahan yang belum di-commit bila kamu minta. Ia hanya membaca.',
      'Setiap subagent bisa kamu beri tugas langsung, tanpa lewat agent utama.',
      'Perlu griphub 0.18.0 di server.',
    ],
    en: [
      '**Your own subagents**: set the role, model, commands, folders and limits once. Find them in the chat menu, Subagents and background work, and in Settings.',
      'The **Reviewer** checks the uncommitted changes when you ask. It only reads.',
      'You can give any subagent a task directly, without the main agent.',
      'Needs griphub 0.18.0 on the server.',
    ],
  ),
  (
    versi: '0.19.0',
    id: [
      'Subagent bisa **diberi pesan selagi bekerja**, dan diberi **tugas susulan** setelah selesai. Ia masih ingat yang sudah dibacanya.',
      'Subagent yang terputus saat server mati ditandai, dengan tombol **Lanjutkan**.',
      'Laporan subagent di latar tampil dalam satu kartu. Ketuk barisnya untuk membuka isinya.',
      'Perlu griphub 0.17.0 di server.',
    ],
    en: [
      'You can **message a subagent while it works**, and give it a **follow-up** after it finishes. It still remembers what it read.',
      'Subagents cut off when the server stops are marked, with a **Continue** button.',
      'Reports from background subagents show in one card. Tap a row to open it.',
      'Needs griphub 0.17.0 on the server.',
    ],
  ),
  (
    versi: '0.18.0',
    id: [
      'Tautan GitHub di jawaban tampil dengan **judul dan statusnya**: Open, Draft, Merged, atau Closed. Yang mengambil server, bukan HP.',
      'Situs lain baru diambil judulnya setelah kamu mengetuknya. Tekan lama untuk menyalin atau membagikan alamatnya.',
      'Bisa dimatikan di Pengaturan > Pratinjau tautan. Perlu griphub 0.16.0 di server.',
    ],
    en: [
      'GitHub links in answers show their **title and status**: Open, Draft, Merged, or Closed. The server fetches them, not the phone.',
      'Other sites are only looked up after you tap them. Long-press to copy or share the address.',
      'Turn it off in Settings > Link previews. Needs griphub 0.16.0 on the server.',
    ],
  ),
  (
    versi: '0.17.0',
    id: [
      '**Media** di menu chat mengumpulkan semua gambar, berkas, dan tautan dari satu chat, juga dari riwayat yang belum dimuat.',
      'Tekan lama satu butir untuk **lompat ke pesannya**, membagikan, menyimpan, atau menyalin alamatnya.',
      'Perlu griphub 0.15.0 di server.',
    ],
    en: [
      '**Media** in the chat menu gathers every image, file, and link in a chat, including history that is not loaded yet.',
      'Long-press an item to **jump to its message**, share it, save it, or copy its address.',
      'Needs griphub 0.15.0 on the server.',
    ],
  ),
  (
    versi: '0.16.0',
    id: [
      'Mengetuk gambar di kolom tulis sekarang **membukanya sebesar layar**, bukan menghapusnya. Yang menghapus hanya tanda silang di sudutnya.',
      '**Coret** gambar sebelum dikirim, misalnya melingkari angka yang salah. Satu jari mencoret, dua jari memperbesar.',
      'Gambar yang dicoret menggantikan yang lama di pesanmu, jadi tidak terkirim dua kali.',
    ],
    en: [
      'Tapping a picture in the message box now **opens it full screen** instead of removing it. Only the cross in its corner removes it.',
      '**Draw** on a picture before sending it, for example to circle a wrong number. One finger draws, two fingers zoom.',
      'The picture you drew on replaces the old one in your message, so it is not sent twice.',
    ],
  ),
  (
    versi: '0.15.0',
    id: [
      'Otomasi bisa berulang dengan **Selang**, paling rapat 5 menit, dan di antara dua jam saja. **Pilih hari** menerima beberapa hari dan beberapa jam sekaligus.',
      '**Hanya bila**: satu perintah, misalnya `npm test`, dijalankan dulu tanpa agent. Agent hanya dibangunkan bila perintahnya gagal, berhasil, atau keluarannya berubah, jadi pengecekannya tidak memakai kredit.',
      '**Perintah saja** menjalankan satu perintah tanpa agent, misalnya `npm audit` setiap pagi, lalu mengabarimu hasilnya.',
      'Perintahnya kamu setujui sekali. Kalau skripnya berubah, otomasinya berhenti sampai kamu setujui lagi.',
      'Otomasi yang sudah ada tidak berubah. Yang baru perlu griphub 0.14.0 di server.',
    ],
    en: [
      'Automations can repeat on an **Interval**, at least 5 minutes, and only between two times if you like. **Choose days** takes several days and several times at once.',
      '**Only when**: one command, such as `npm test`, runs first without the agent. The agent only wakes up when the command fails, succeeds, or its output changes, so checking uses no credits.',
      '**Command only** runs one command without the agent, such as `npm audit` every morning, then tells you the result.',
      'You approve the command once. If its script changes, the automation stops until you approve it again.',
      'Your existing automations stay the same. The new options need griphub 0.14.0 on the server.',
    ],
  ),
  (
    versi: '0.14.0',
    id: [
      '**Otomasi**, nama baru untuk pesan terjadwal. Jadwal lamamu tetap ada di dalamnya. Ketuk satu untuk melihat 20 jalan terakhirnya, menjalankannya sekarang, atau mengubahnya.',
      'Yang rutin tidak lagi macet saat butuh izin: langkah itu dilewati, sisanya selesai, dan kamu bisa mengizinkannya untuk jalan berikutnya. Kalau mau ditunggu seperti dulu, paling lama 12 jam, pilih **Tunggu jawabanku**.',
      'Yang rutin bisa diberi batas kredit sehari. Begitu tercapai, otomasinya istirahat sampai besok.',
      'Semua ini perlu griphub 0.13.0 di server.',
    ],
    en: [
      '**Automations**, the new name for scheduled messages. Your existing schedules are still there. Tap one to see its last 20 runs, run it now, or edit it.',
      'Routines no longer get stuck when they need permission: that step is skipped, the rest gets done, and you can allow it for the next run. To wait as before, at most 12 hours, choose **Wait for me**.',
      'Routines can have a credit limit per day. Once reached, the automation rests until tomorrow.',
      'All of this needs griphub 0.13.0 on the server.',
    ],
  ),
  (
    versi: '0.13.1',
    id: [
      'Di layar kunci, Hyper Island, dan saat kunci app nyala, notifikasi kerjaan yang selesai sekarang bertulisan "Selesai", bukan "Ada kerjaan yang berhenti". Yang gagal disebut gagal.',
      'Jadwal yang gagal selagi app tertutup tidak lagi dikabarkan selesai.',
      'Balasan dari notifikasi yang tidak sampai ke server tidak hilang: tulisannya ada di kolom tulis chat itu.',
      'Chat yang masih menunggu giliran tidak lagi disebut sedang bekerja.',
    ],
    en: [
      'On the lock screen, in Hyper Island, and with app lock on, the notification for finished work now says "Finished", not "Some work has stopped". Failed work says that it failed.',
      'A schedule that failed while the app was closed is no longer announced as finished.',
      "A reply from a notification that did not reach the server is not lost: its text is in that chat's message box.",
      'A chat that is still waiting to start is no longer called working.',
    ],
  ),
  (
    versi: '0.13.0',
    id: [
      'Pesan lama yang tidak pernah bisa terkirim tidak lagi menahan notifikasi "Mengirim…". Tulisannya kembali ke kolom tulis di beranda.',
      '**Bantuan** dua kali lebih lengkap: contoh alur kerja, semua perintah, mode izin, pencarian web, pindah dari OpenCode, keamanan, dan pertanyaan umum.',
    ],
    en: [
      'An old message that could never be sent no longer holds the "Sending…" notification. Its text comes back to the box on the home screen.',
      '**Help** is twice as complete: example workflows, every command, permission modes, web search, moving from OpenCode, security, and common questions.',
    ],
  ),
  (
    versi: '0.12.0',
    id: [
      '**Ikon ikut suasana**: Nempel di ikon app menjadi Semangat, Lesu, Ngantuk, atau Pingsan menurut kapan kamu terakhir bekerja. Mati dari awal; nyalakan di Pengaturan > Ikon ikut suasana.',
      'Ikonnya berganti beberapa menit setelah kamu keluar dari app, paling banyak sekali memburuk dan sekali pulih dalam sehari.',
    ],
    en: [
      '**Mood icon**: Nempel on the app icon turns Lively, Droopy, Sleepy, or Passed out with how long ago you last worked. Off from the start; turn it on in Settings > Mood icon.',
      'The icon changes a few minutes after you leave the app, at most once worse and once better in a day.',
    ],
  ),
  (
    versi: '0.11.0',
    id: [
      '**Saran lanjutan**: setelah agent selesai, paling banyak tiga pesan berikutnya ditawarkan di atas kolom tulis. Mengetuknya hanya mengisi kolom. Perlu griphub 0.11.0 di server.',
      'Ditulis model sesi tanpa permintaan tambahan. Ganti modelnya atau matikan di Pengaturan > Saran lanjutan.',
    ],
    en: [
      '**Follow-up suggestions**: when the agent finishes, up to three next messages are offered above the message box. Tapping one only fills the box. Needs griphub 0.11.0 on the server.',
      'The session model writes them with no extra request. Change the model or turn them off in Settings > Follow-up suggestions.',
    ],
  ),
  (
    versi: '0.10.0',
    id: [
      '**Pengingat**: izin yang lama menunggu, jadwal besar, kunci yang perlu diganti, dan masalah server. Yang lain, seperti kuota pulih, jeda sehat, dan rekap Senin, dinyalakan di Pengaturan > Notifikasi. Perlu griphub 0.10.0 di server.',
      '**Ingatkan aku** di menu chat, atau minta ke agent: "ingatkan aku besok jam 9 cek PR".',
      '**Jam tenang** 22.00 sampai 07.00 WIB, dan tombol untuk menunda atau mematikan di setiap pengingat.',
    ],
    en: [
      '**Reminders**: permissions left waiting, large schedules, keys to replace, and server problems. Turn on the others, such as quota, healthy breaks, and the Monday recap, in Settings > Notifications. Needs griphub 0.10.0 on the server.',
      '**Remind me** in the chat menu, or ask the agent: "remind me tomorrow at 9 to check the PR".',
      '**Quiet hours** from 22:00 to 07:00 Jakarta time, and buttons to snooze or stop on every reminder.',
    ],
  ),
  (
    versi: '0.9.0',
    id: [
      '**Pesan terjadwal**: tahan tombol kirim untuk mengirimnya nanti, atau secara rutin. Server yang menjalankannya, jadi tetap jalan walau HP ini mati. Perlu griphub 0.9.0 di server.',
      'Setiap jadwal punya batas kredit dan izinnya sendiri, dan hasilnya dikabarkan walau app sudah ditutup. Daftarnya di Info chat dan Pengaturan.',
    ],
    en: [
      '**Scheduled messages**: hold the send button to send later, or on a routine. The server runs them, even while this phone is off. Needs griphub 0.9.0 on the server.',
      'Every schedule has its own credit limit and permissions, and you are told the result even after the app is closed. Find them in Chat info and Settings.',
    ],
  ),
  (
    versi: '0.8.0',
    id: [
      '**Agent bertanya dengan pilihan** di tengah pekerjaan, lalu melanjutkan dengan jawabanmu. Ketuk satu, centang beberapa, atau tulis sendiri. Perlu griphub 0.8.0 di server.',
      'Pertanyaan yang singkat bisa dijawab dari notifikasi, dan jawabannya tercatat di chat.',
    ],
    en: [
      '**The agent asks with options** in the middle of its work, then carries on with your answer. Tap one, tick several, or write your own. Needs griphub 0.8.0 on the server.',
      'A short question can be answered from the notification, and the answer is kept in the chat.',
    ],
  ),
  (
    versi: '0.7.0',
    id: [
      '**Sembilan widget** untuk layar utama: chat, izin, tulis cepat, pantau satu chat, Nempel, aktivitas, kredit, server, dan proyek. Pasang di Pengaturan > Widget.',
      '**Tolak izin dari widget** tanpa membuka app, selama kunci app mati. Mengizinkan selalu lewat app.',
      'Widget yang sudah terpasang berganti rupa sendiri. Warnanya warna GripHub, atau ikut warna HP.',
    ],
    en: [
      '**Nine widgets** for your home screen: chats, permissions, quick message, one chat, Nempel, activity, credits, servers, and projects. Add them in Settings > Widgets.',
      '**Deny a permission from the widget** without opening the app, while the app lock is off. Allowing always goes through the app.',
      'A widget you already have gets the new look by itself. It uses GripHub colors, or your phone’s colors.',
    ],
  ),
  (
    versi: '0.6.0',
    id: [
      '**Aktivitas** di beranda: satu kotak per hari selama setahun, makin banyak giliran makin hijau. Perlu griphub 0.7.0 di server.',
      'Ketuk kartunya untuk melihat hasil atau kredit, satu proyek saja, dan rincian beserta chat di hari yang kamu pilih. Kartunya bisa dimatikan di Pengaturan.',
    ],
    en: [
      '**Activity** on the home screen: one square per day for a year, greener with more turns. Needs griphub 0.7.0 on the server.',
      'Tap the card for output or credits, a single project, and the details and chats of the day you choose. The card can be turned off in Settings.',
    ],
  ),
  (
    versi: '0.5.0',
    id: [
      '**Bantuan** di Pengaturan: panduan lengkap yang bisa dicari dan dibaca tanpa internet, dan arti setiap ikon, warna, gestur, dan perintah.',
      '**Tombol “?”** di kartu izin, mode, model, tinjau, dan sambungan langsung membuka bagian panduannya.',
      '**Periksa masalah**: sambungan, versi griphub, layanan, izin notifikasi, dan baterai diperiksa satu per satu. Hasilnya bisa disalin.',
      '**Tanya soal app**: agent menjawab dari panduan. Perlu griphub 0.6.1 di server.',
    ],
    en: [
      '**Help** in Settings: the full guide, searchable and readable without internet, and what every icon, color, gesture, and command means.',
      '**The “?” button** on permission cards, modes, models, reviews, and connections opens the matching part of the guide.',
      '**Check for problems**: the connection, griphub version, service, notification permission, and battery are checked one by one. The result can be copied.',
      '**Ask about the app**: the agent answers from the guide. Needs griphub 0.6.1 on the server.',
    ],
  ),
  (
    versi: '0.4.0',
    id: ['**Cadangan app** di Pengaturan: simpan setelan dan draf di HP ini ke berkas, dan pulihkan di HP baru.'],
    en: ['**App backup** in Settings: save the settings and drafts on this phone to a file, and restore them on a new one.'],
  ),
  (
    versi: '0.3.1',
    id: [
      '**Tempel gambar dari keyboard**: Papan klip, stiker, dan GIF langsung menjadi lampiran. GIF dikirim sebagai gambar diam.',
      '**Kecepatan jawaban** (tok/s) dan lamanya tampil di bawah setiap jawaban. Kecepatannya perlu griphub 0.5.3 di server.',
    ],
    en: [
      '**Paste images from the keyboard**: clipboard images, stickers, and GIFs become attachments. GIFs are sent as still images.',
      '**Answer speed** (tok/s) and duration show below every answer. The speed needs griphub 0.5.3 on the server.',
    ],
  ),
  (
    versi: '0.3.0',
    id: [
      '**Hyper Island** di Xiaomi, Redmi, dan POCO dengan HyperOS: Nempel di sekitar kamera depan mengikuti kerjaan agent.',
      '**Izin dari island** hanya bisa disetujui bila perintahnya terlihat utuh. Selagi HP terkunci, menyetujui ditolak.',
      '**Pengaturan Hyper Island**: nyalakan atau matikan, dan coba setiap keadaannya.',
    ],
    en: [
      '**Hyper Island** on Xiaomi, Redmi, and POCO with HyperOS: Nempel around the front camera follows the agent’s work.',
      '**Approving from the island** works only when the whole command is visible. It is refused while the phone is locked.',
      '**Hyper Island settings**: turn it on or off, and try each state.',
    ],
  ),
  (
    versi: '0.2.1',
    id: [
      '**Geser turun** dengan jari untuk menutup panel bawah, melipat kartu izin, dan menutup gambar penuh.',
      '**Mode Bypass** bisa dipilih per chat setelah diizinkan di server, dan dimatikan dengan satu ketukan.',
      '**Diperbaiki**: chat yang sedang terbuka lalu dibuka lagi dari notifikasi tidak lagi berhenti diperbarui.',
    ],
    en: [
      '**Swipe down** to close bottom panels, fold permission cards, and close full-screen images.',
      '**Bypass mode** can be chosen per chat once the server allows it, and turned off with one tap.',
      '**Fixed**: a chat that was already open no longer stops updating after you open it again from a notification.',
    ],
  ),
  (
    versi: '0.2.0',
    id: [
      '**Notifikasi** saat agent menunggu izin, selesai, atau gagal, dan bisa dijawab langsung dari sana.',
      '**Gambar dan berkas** bisa dikirim, dan gambar yang dibaca agent tampil di chat.',
      '**Salin** lewat tombol di blok kode dan di bawah jawaban. Tekan lama untuk pilihan lainnya.',
      '**Urus chat**: hapus, arsipkan, ganti nama, fork, sematkan, cari, dan pilih beberapa sekaligus.',
      '**Perintah garis miring**, dan `!` untuk menjalankan perintah setelah diaktifkan di server.',
      '**Undo dan git**: kembali ke sebelum satu pesan, membatalkan satu berkas, dan menyimpan ke git.',
      '**Lebih dari satu server**, dengan statusnya masing-masing.',
      '**Layar model** dengan tarif, konteks, urutan, dan favorit.',
      '**Rumus dan diagram** Mermaid tampil sebagai gambar.',
      '**Kunci app**, detail langkah, pintasan ikon, dan widget di layar utama.',
    ],
    en: [
      '**Notifications** when the agent needs permission, finishes, or fails, with answers right there.',
      '**Images and files** can be sent, and images the agent reads show up in the chat.',
      '**Copy** with a button on code blocks and below answers. Long-press for more.',
      '**Manage chats**: delete, archive, rename, fork, pin, search, and select several at once.',
      '**Slash commands**, and `!` to run a command once it is turned on at the server.',
      '**Undo and git**: go back to before a message, undo one file, and commit.',
      '**More than one server**, each with its status.',
      '**Model screen** with rates, context, sorting, and favorites.',
      '**Formulas and Mermaid diagrams** show as pictures.',
      '**App lock**, step detail, icon shortcuts, and a home screen widget.',
    ],
  ),
  (
    versi: '0.1.0',
    id: ['App pertama: memulai dan melanjutkan chat, menjawab izin, dan meninjau perubahan dari HP.'],
    en: ['The first app: start and continue chats, answer permissions, and review changes from the phone.'],
  ),
];
