/// Kalimat yang hanya ada di HP, dalam dua bahasa. Pertanyaan agent, galat, dan judul langkah datang dari layanan dalam
/// bahasa perangkat, jadi tidak diulang di sini.
library;

import 'package:flutter/widgets.dart';

import '../keadaan/jadwal.dart';
import '../keadaan/pengingat.dart' show JenisIngat, KelompokIngat;
import '../keadaan/suasana.dart' show Suasana;

class Bahasa extends InheritedWidget {
  const Bahasa({super.key, required this.teks, required super.child});
  final Teks teks;
  @override
  bool updateShouldNotify(Bahasa lama) => lama.teks != teks;
}

extension BahasaContext on BuildContext {
  Teks get t => dependOnInheritedWidgetOfExactType<Bahasa>()!.teks;
}

class Teks {
  const Teks(this.id);
  static const indonesia = Teks(true), inggris = Teks(false);
  static Teks untuk(String kode) => kode == 'en' ? inggris : indonesia;

  /// Benar untuk bahasa Indonesia.
  final bool id;
  String get kode => id ? 'id' : 'en';
  String _(String a, String b) => id ? a : b;

  // --- selamat datang dan menyambungkan ---
  String get haiIsi => _('Agent bekerja di servermu. HP ini layarnya, jadi kerjaan tetap jalan walau HP mati.', 'The agent works on your server. This phone is the screen, so work goes on even when the phone is off.');
  String get haiSambung => _('Sambungkan server', 'Connect a server');
  String get haiBelum => _('Belum punya griphub di server', 'No griphub on the server yet');
  String get pasangJudul => _('Pasang griphub di server', 'Install griphub on the server');
  String get pasangIsi => _('Tempel perintah ini di terminal servermu. Setelah selesai, jalankan griphub login, lalu griphub hp.', 'Paste this command in the terminal of your server. When it is done, run griphub login, then griphub hp.');
  String get salinPerintah => _('Salin perintah', 'Copy command');
  String get tersalin => _('Tersalin', 'Copied');
  String get pindaiJudul => _('Sambungkan servermu', 'Connect your server');
  String get pindaiIsi => _('Jalankan ini di server, lalu arahkan kamera ke kodenya.', 'Run this on the server, then point the camera at the code.');
  String get pindaiSini => _('Server dibuka dari HP ini juga?', 'Is the server open on this phone too?');
  String get pindaiTempel => _('Tempel kodenya saja', 'Paste the code instead');
  String get pindaiBukan => _('Itu bukan kode dari griphub hp', 'That is not a code from griphub hp');
  String get kameraMati => _('Kamera tidak bisa dipakai', 'The camera cannot be used');
  String get kameraIzin => _('Izin kamera ditolak, jadi tempel kodenya di sini.', 'Camera access was denied, so paste the code here.');
  String get tempelJudul => _('Tempel kode dari server', 'Paste the code from the server');
  String get tempelIsi => _('Di Termux, jalankan griphub hp lalu tekan lama tautannya dan pilih Salin.', 'In Termux, run griphub hp, then long-press the link and choose Copy.');
  String get tempelKolom => _('Tekan untuk menempel', 'Tap to paste');
  String get tempelBukan => _('Yang disalin bukan tautan dari griphub hp.', 'What was copied is not a link from griphub hp.');
  String tempelSisa(String server, int n) => _('$server · berlaku $n menit lagi', '$server · valid for $n more ${n == 1 ? 'minute' : 'minutes'}');
  String get lanjut => _('Lanjut', 'Continue');
  String get pindaiSaja => _('Pindai kode saja', 'Scan the code instead');
  String get kodeBasi => _('Kode ini sudah tidak berlaku', 'This code is no longer valid');
  String get kodeBasiIsi => _('Kode hanya berlaku 10 menit dan hanya sekali pakai. Jalankan griphub hp lagi di server.', 'A code works for 10 minutes and only once. Run griphub hp again on the server.');
  String get pindaiBaru => _('Pindai kode baru', 'Scan a new code');
  String get tempelKode => _('Tempel kode', 'Paste a code');
  String get kataJudul => _('Empat kata ini harus sama', 'These four words must match');
  String get kataIsi => _('Lihat layar server. Kalau ada satu kata yang beda, jangan lanjut.', 'Look at the server screen. If one word differs, do not go on.');
  String get kataYa => _('Sama, sambungkan', 'They match, connect');
  String get kataBeda => _('Ada yang beda', 'Something differs');
  String get kataTunggu => _('Sekarang tekan Y di server', 'Now press Y on the server');
  String get kataBedaJudul => _('Kodenya dibatalkan', 'The code was cancelled');
  String get faktaServer => _('Server', 'Server');
  String get faktaAkun => _('Akun', 'Account');
  String get faktaHp => _('HP ini', 'This phone');
  String get faktaHpIsi => _('hanya boleh membuka griphub', 'may only open griphub');
  String get menyambung => _('Menyambung…', 'Connecting…');
  String get alamatGagal => _('Server tidak bisa dihubungi', 'The server cannot be reached');
  String alamatIsi(String alamat) => _('Alamat $alamat tidak menjawab. Kalau server punya alamat lain, tulis di sini.', '$alamat did not answer. If the server has another address, enter it here.');
  String get pasanganGagal => _('Belum berhasil menyambung', 'Could not connect');


  // --- beranda ---
  String get tersambung => _('Tersambung', 'Connected');
  String get mencari => _('Menyambungkan…', 'Connecting…');
  String jalan(int n) => _('$n jalan', '$n running');
  String get menungguKamu => _('Menunggu kamu', 'Waiting for you');
  String get sedangJalan => _('Sedang jalan', 'Running');
  String get antre => _('Antre', 'Queued');
  String get selesai => _('Selesai', 'Done');
  String get tulisKerjaan => _('Kerjaan baru…', 'New work…');
  String get lihatPermintaan => _('Lihat permintaannya', 'See the request');
  String get kosongJudul => _('Mau mulai di folder mana?', 'Which folder do you want to start in?');
  String get kosongIsi => _('Pilih satu, lalu tulis yang mau dikerjakan.', 'Pick one, then write what should be done.');
  String get folderLain => _('Folder lain di server', 'Another folder on the server');
  String kerjaanPertama(String f) => _('Kerjaan pertama di $f…', 'First work in $f…');
  String get contoh1 => _('Jelaskan proyek ini', 'Explain this project');
  String get contoh2 => _('Cari bug kecil', 'Find a small bug');
  String get kredit => _('kredit', 'credits');
  String get muatLagi => _('Tampilkan yang lebih lama', 'Show older');
  String get berhentiTiba => _('terputus', 'cut off');
  String get dibukaTerminal => _('dibuka di terminal', 'open in a terminal');

  // --- folder ---
  String get pilihFolder => _('Pilih folder', 'Choose a folder');
  String get folder => _('Folder', 'Folder');
  String get naikFolder => _('naik satu folder', 'up one folder');
  String gitCabang(String c) => _('git · cabang $c', 'git · branch $c');
  String get git => 'git';
  String get tanpaGit => _('folder biasa, tanpa git', 'plain folder, no git');
  String get cariFolder => _('Cari folder', 'Search folders');
  String get pakaiFolder => _('Pakai folder ini', 'Use this folder');
  String get folderKosong => _('Tidak ada folder di sini', 'No folders here');
  String get folderBanyak => _('Hanya 500 folder pertama yang tampil. Cari namanya di bawah.', 'Only the first 500 folders are shown. Search by name below.');
  String get terakhirDipakai => _('Terakhir dipakai', 'Recent');

  // --- dok ---
  String get dokArahkan => _('Arahkan selagi jalan…', 'Steer while it runs…');
  String get saranNama => _('Saran lanjutan', 'Follow-up suggestions');
  String saranIsi(String x) => _('Isi kolom tulis dengan: $x', 'Fill the message box with: $x');
  String get saranTentang => _('Setelah agent selesai, beberapa pesan berikutnya ditawarkan di atas kolom tulis. Tidak ada yang terkirim sendiri. Berlaku juga di terminal.', 'When the agent finishes, a few next messages are offered above the message box. Nothing is sent on its own. This also applies in the terminal.');
  String saranDari(String x) => switch (x) {
        'session' => _('Model sesi', 'Session model'),
        'cheapest' => _('Termurah yang sanggup', 'Cheapest that can'),
        'other' => _('Model tertentu', 'A specific model'),
        _ => _('Mati', 'Off'),
      };
  String saranBiaya(String x) => switch (x) {
        'session' => _('Ditulis di akhir jawaban, tanpa permintaan tambahan', 'Written at the end of the answer, with no extra request'),
        'cheapest' => _('Satu permintaan kecil setiap giliran', 'One small request every turn'),
        'other' => _('Satu permintaan setiap giliran', 'One request every turn'),
        _ => _('Hanya dari keadaan: tes, commit, dan yang terputus', 'Only from the state: tests, commits, and work that stopped'),
      };
  String get dokLanjut => _('Lanjut apa lagi?', 'What next?');
  String get dokNanti => _('Tulis dulu, dikirim nanti…', 'Write now, sent later…');
  String get dokTambah => _('Tambah pesan…', 'Add a message…');
  String get cipArahkan => _('Arahkan sekarang', 'Steer now');
  String get cipAntre => _('Antre', 'Queue');
  String get pintar => _('Pintar', 'Smart');
  String get kirim => _('Kirim', 'Send');
  String get hentikan => _('Hentikan', 'Stop');
  String get hentikanTes => _('Hentikan tes', 'Stop tests');
  String get batalkan => _('Batalkan', 'Cancel');
  String get batal => _('Batal', 'Cancel');
  String get kirimArahan => _('Kirim arahan', 'Send direction');
  String get cobaLagi => _('Coba lagi', 'Try again');
  String langkahKe(int a, int b) => _('Langkah $a dari $b', 'Step $a of $b');
  String mode(String m) => switch (m) {
        'ask_risky' => _('Yang berisiko', 'Risky only'),
        'ask_all' => _('Tanya semua', 'Ask for all'),
        'plan' => _('Rencana', 'Plan'),
        'bypass' => 'Bypass',
        _ => m,
      };
  String modeIsi(String m) => switch (m) {
        'ask_risky' => _('Agent bertanya hanya untuk perintah yang berisiko', 'The agent asks only for risky commands'),
        'ask_all' => _('Agent bertanya sebelum setiap perubahan dan perintah', 'The agent asks before every change and command'),
        'plan' => _('Agent hanya membaca, lalu mengajukan rencana', 'The agent only reads, then proposes a plan'),
        'bypass' => _('Agent tidak bertanya sama sekali', 'The agent never asks'),
        _ => '',
      };
  String get modeJudul => _('Kapan agent harus bertanya?', 'When should the agent ask?');
  String get bypassMode => _('Mode Bypass', 'Bypass mode');
  String get bypassMati => _('Belum diizinkan. Ketuk untuk caranya.', 'Not allowed yet. Tap to see how.');
  String get bypassCaraJudul => _('Izinkan Bypass di server', 'Allow Bypass on the server');
  String get bypassCara => _('HP tidak bisa mengizinkannya sendiri. Jalankan ini di terminal server, lalu buka daftar mode lagi.', 'The phone cannot allow it by itself. Run this in the server\'s terminal, then open the mode list again.');
  String get bypassJudul => _('Jalankan semuanya tanpa bertanya?', 'Run everything without asking?');
  String get bypassIsi => _('Agent bisa menghapus berkas, memasang paket, membaca rahasia, dan mengirim data keluar tanpa bertanya, dengan hak penuh akunmu. Pakai hanya di mesin yang boleh rusak.', 'The agent can delete files, install packages, read secrets, and send data out without asking, with your account\'s full rights. Only use this on a machine that may break.');
  String get bypassChatIni => _('Berlaku untuk chat ini saja, sampai kamu menggantinya.', 'Applies to this chat only, until you change it.');
  String get bypassSekali => _('Berlaku untuk satu chat yang kamu mulai berikutnya saja.', 'Applies only to the next chat you start.');
  String get bypassTidak => _('Tidak', 'No');
  String get bypassYa => _('Ya, bypass semua', 'Yes, bypass everything');
  String get bypassAlasan => _('Menyalakan mode Bypass', 'Turn on Bypass mode');
  String get bypassTanpaKunci => _('HP ini belum punya kunci layar, jadi mode Bypass tidak bisa dinyalakan.', 'This phone has no screen lock, so Bypass mode cannot be turned on.');
  String get bypassNyala => _('Bypass nyala', 'Bypass is on');
  String get bypassBertanya => _('Tanya lagi', 'Ask again');
  String modeKepala(String m) => _('mode ${mode(m)}', '${mode(m)} mode');
  String fase(String f) => switch (f) {
        'starting' || 'waiting' => _('Menunggu jawaban model', 'Waiting for the model'),
        'thinking' => _('Berpikir', 'Thinking'),
        'writing' => _('Menulis jawaban', 'Writing the answer'),
        'tools' => _('Bekerja', 'Working'),
        'tests' => _('Menjalankan tes', 'Running tests'),
        'retrying' => _('Router sedang penuh', 'The router is busy'),
        'compacting' => _('Meringkas chat', 'Summarizing the chat'),
        'queued' => _('Menunggu giliran', 'Waiting for a free slot'),
        _ => '',
      };
  String cobaRouter(int dtk, int ke, int dari) => _('Dicoba lagi dalam $dtk dtk · $ke dari $dari', 'Trying again in $dtk s · $ke of $dari');
  String get ringkasIsi => _('Supaya chat panjang tetap muat', 'So a long chat still fits');
  String antreIsi(int tempat) => tempat <= 1 ? _('Mulai sendiri setelah satu kerjaan lain selesai.', 'Starts by itself once another job is done.') : _('Antrean ke-$tempat. Mulai sendiri begitu gilirannya tiba.', 'Number $tempat in line. Starts by itself when its turn comes.');

  // --- keadaan pesan ---
  String get pesanTahan => _('Dikirim begitu tersambung', 'Sent once connected');
  String get pesanKirim => _('Mengirim…', 'Sending…');
  String mengunggah(int persen) => _('Mengunggah lampiran, $persen%', 'Uploading attachments, $persen%');
  String get pesanMenyusul => _('Menyusul, dibaca di langkah berikutnya', 'Read at the next step');
  String get pesanAntre => _('Antre, setelah giliran ini selesai', 'Queued until this turn ends');
  String get pesanKembali => _('Belum sempat dibaca, jadi dikembalikan ke sini', 'Not read yet, so it is back here');
  String get pesanTersangkut => _('Ada pesan lama yang belum terkirim. Tulisannya kembali ke kolom tulis di beranda', 'An old message was never sent. Its text is back in the box on the home screen');
  String get bacaSekarang => _('Baca sekarang', 'Read now');
  String get ubah => _('Ubah', 'Edit');
  String get hapus => _('Hapus', 'Delete');
  String get pesanAntreJudul => _('Pesan yang belum dibaca', 'Message not read yet');
  String get sudahDibaca => _('Agent sudah telanjur membacanya.', 'The agent has already read it.');
  String gambar(int n) => _('$n gambar', '$n ${n == 1 ? 'image' : 'images'}');

  // --- sinyal dan server ---
  String get putusJudul => _('Sinyal putus', 'No connection');
  String get putusIsi => _('Agent tetap bekerja di server', 'The agent keeps working on the server');
  String get putusDiam => _('Chat tersimpan di HP ini', 'Chats are stored on this phone');
  String putusCoba(int n) => n <= 0 ? _('Mencoba…', 'Trying…') : _('Coba, $n dtk', 'Retry, $n s');
  String get perbaruiServer => _('Server memperbarui griphub', 'The server is updating griphub');
  String get perbaruiServerIsi => _('Tersambung lagi sendiri', 'Reconnects by itself');
  String get layananMati => _('griphub di server tidak jalan', 'griphub is not running on the server');
  String get layananMatiIsi => _('Server menjawab, tetapi layanannya mati dan tidak bisa dinyalakan dari sini.', 'The server answers, but the service is off and cannot be started from here.');
  String get sidikJudul => _('Identitas server berubah', 'The server identity changed');
  String get sidikIsi => _('Sambungan dihentikan. Lanjutkan hanya kalau kamu sendiri yang baru memasang ulang server ini.', 'The connection was stopped. Continue only if you reinstalled this server yourself.');
  String get dariAwal => _('Sambungkan dari awal', 'Connect from scratch');
  String get dariAwalYakin => _('Simpanan chat dan kunci di HP ini dihapus, lalu kamu menyambungkan ulang dengan kode baru.', 'Chats and the key on this phone are deleted, then you connect again with a new code.');
  String get terminalJudul => _('Sedang dibuka di terminal', 'Open in a terminal');
  String get terminalIsi => _('Di sini hanya bisa dibaca. Tutup di terminal untuk melanjutkan dari HP.', 'Read only here. Close it in the terminal to continue from the phone.');
  String get salinChat => _('Salin ke chat baru di HP', 'Copy to a new chat on the phone');
  String get perbaruiApp => _('App perlu diperbarui', 'The app needs an update');
  String get perbaruiAppIsi => _('Server memakai griphub yang lebih baru dari yang dimengerti app ini. Chat tetap bisa dibaca.', 'The server runs a newer griphub than this app understands. Chats can still be read.');
  String get unduhBaru => _('Unduh versi baru', 'Download the new version');
  String get serverLama => _('griphub di server perlu diperbarui', 'griphub on the server needs an update');
  String get serverLamaIsi => _('App ini lebih baru dari griphub di server. Jalankan ini di server.', 'This app is newer than griphub on the server. Run this on the server.');
  String get cabutJudul => _('HP ini sudah dicabut', 'This phone was removed');
  String get cabutIsi => _('Simpanan chat di HP ini sudah dihapus, dan chat di server tetap ada.', 'Chats stored on this phone were deleted; chats on the server remain.');
  String cabutTertahan(int n) => _('$n pesan belum sempat terkirim. Salin dulu kalau masih perlu.', '$n ${n == 1 ? 'message was' : 'messages were'} not sent yet. Copy ${n == 1 ? 'it' : 'them'} if still needed.');
  String get salinPesan => _('Salin pesannya', 'Copy messages');
  String get sambungLagi => _('Sambungkan lagi', 'Connect again');
  String get akunJudul => _('Akun GripHub perlu masuk lagi', 'The GripHub account must sign in again');
  String get akunIsi => _('Kunci di server ditolak router. Jalankan ini di server, lalu kirim pesanmu lagi.', 'The router rejected the key on the server. Run this on the server, then send your message again.');
  String get folderDipakai => _('Folder ini sedang dipakai', 'This folder is in use');
  String folderDipakaiIsi(String judul, String folder) => _('Chat “$judul” sedang mengubah $folder. Dua agent di folder yang sama bisa saling menimpa.', 'The chat “$judul” is changing $folder. Two agents in one folder can overwrite each other.');
  String get tetapMulai => _('Tetap mulai', 'Start anyway');
  String get bukaItu => _('Buka chat itu', 'Open that chat');
  String get terputusJudul => _('Terputus di tengah giliran', 'Cut off mid-turn');
  String terputusIsi(String jam, bool layanan) => layanan
      ? _('Server menyala ulang pukul $jam. Berkas yang sudah diubah tetap ada, dan tidak ada yang diulang sendiri.', 'The server restarted at $jam. Changed files are still there, and nothing is repeated by itself.')
      : _('Chat ini berhenti tiba-tiba pukul $jam. Berkas yang sudah diubah tetap ada, dan tidak ada yang diulang sendiri.', 'This chat stopped unexpectedly at $jam. Changed files are still there, and nothing is repeated by itself.');
  String get lanjutkan => _('Lanjutkan', 'Continue');
  String get belumTerkirim => _('Pesan belum terkirim', 'The message was not sent');

  // --- izin ---
  String tahanUntuk(String label) => _('Tahan untuk ${_kecil(label)}', 'Hold to ${_kecil(label)}');
  String get izinLepas => _('Lepas untuk batal', 'Release to cancel');
  String izinLain(String label, String nama) => _('“$label” dari $nama', '“$label” from $nama');
  String get izinTutup => _('Pertanyaannya sudah ditutup', 'The question was closed');
  String get izinYakin => _('Yakin?', 'Are you sure?');
  String get ya => _('Ya', 'Yes');
  String get tidak => _('Tidak', 'No');
  String get sidikAlasan => _('Menaikkan batas kredit', 'Raise the credit limit');
  String get sidikTakAda => _('HP ini belum punya kunci layar, jadi batas kredit hanya bisa dinaikkan di server.', 'This phone has no screen lock, so the credit limit can only be raised on the server.');
  String get diizinkan => _('Diizinkan', 'Allowed');
  String get menungguJawabmu => _('Menunggu jawabanmu', 'Waiting for your answer');
  String get menungguIzin => _('Menunggu izinmu', 'Waiting for your permission');
  String get menungguJawab => _('Menunggu jawabanmu', 'Waiting for your answer');
  static String _kecil(String s) => s.isEmpty ? s : s[0].toLowerCase() + s.substring(1);

  // --- chat ---
  String langkah(int n) => _('$n langkah', '$n ${n == 1 ? 'step' : 'steps'}');
  String get bukaLangkah => _('Buka langkahnya', 'Show the steps');
  String get lipat => _('Lipat lagi', 'Fold again');
  String membacaBerkas(int n) => _('Membaca $n berkas', 'Read $n files');
  String berkasLagi(int n) => _('$n berkas lagi', '$n more ${n == 1 ? 'file' : 'files'}');
  String get berpikir => _('Berpikir', 'Thinking');
  String berpikirLama(String lama) => _('Berpikir $lama', 'Thought for $lama');
  String get ditolak => _('ditolak', 'denied');
  String get dihentikan => _('dihentikan', 'stopped');
  String get gagal => _('gagal', 'failed');
  String diringkas(String n) => _('Chat diringkas, tadinya $n token', 'Chat summarized, was $n tokens');
  String pindahModel(String m) => _('Pindah ke $m', 'Switched to $m');
  String diurungkan(int n, String apa) => apa == 'chat' ? _('Chat dikembalikan', 'Chat rolled back') : _('Diurungkan, $n berkas kembali', 'Undone, $n ${n == 1 ? 'file' : 'files'} restored');
  String diulangi(int n) => _('Undo dibatalkan, $n berkas', 'Undo reverted, $n ${n == 1 ? 'file' : 'files'}');
  String latarSelesai(String s) => _('Kerja latar selesai: $s', 'Background work finished: $s');
  String latarGagal(String s) => _('Kerja latar gagal: $s', 'Background work failed: $s');
  String berkasBerubah(int n) => _('$n berkas berubah', '$n ${n == 1 ? 'file' : 'files'} changed');
  String get tesLulus => _('tes lulus', 'tests passed');
  String get tinjau => _('Tinjau', 'Review');
  String get mintaPerbaiki => _('Minta agent memperbaiki', 'Ask the agent to fix it');
  String get perbaikiPesan => _('Tesnya masih gagal. Cari sebabnya, betulkan, lalu jalankan lagi.', 'The tests still fail. Find the cause, fix it, then run them again.');
  String get giliranHenti => _('Dihentikan', 'Stopped');
  String get bukaSemua => _('Buka semua', 'Show all');
  String barisLagi(int n) => _('$n baris lagi', '$n more lines');
  String get salin => _('Salin', 'Copy');
  String get salinPesanIni => _('Salin pesan', 'Copy message');
  String get salinBagian => _('Salin bagian ini', 'Copy this part');
  String get salinKode => _('Salin kode', 'Copy code');
  String get salinJawaban => _('Salin seluruh jawaban', 'Copy the whole answer');
  String get salinSemua => _('Salin semua', 'Copy all');
  String get jawaban => _('Jawaban', 'Answer');
  String get pilihTeks => _('Pilih sebagian teks', 'Select text');
  String get pilihanLain => _('Pilihan lain', 'More options');
  String get kodeSaja => _('kode', 'code');
  String get kodePatah => _('Patahkan baris panjang', 'Wrap long lines');
  String get kodeGeser => _('Jangan patahkan baris', 'Do not wrap lines');
  String get forkSini => _('Fork dari sini', 'Fork from here');
  String get forkSiniIsi => _('Chat baru dengan isi sampai di sini', 'A new chat with everything up to here');
  String get forkPesanIsi => _('Chat baru sampai sebelum pesan ini, lalu pesannya bisa diubah', 'A new chat up to just before this message, which you can then edit');
  String sebutan(String jenis) => switch (jenis) { 'tip' => _('Saran', 'Tip'), 'important' => _('Penting', 'Important'), 'warning' => _('Peringatan', 'Warning'), 'caution' => _('Hati-hati', 'Caution'), _ => _('Catatan', 'Note') };
  String get gambarSatu => _('Gambar', 'Image');
  String gambarDari(String situs) => _('Dari $situs. Tekan untuk memuat', 'From $situs. Tap to load');
  String gambarServer(String alamat) => _('$alamat, ada di server', '$alamat, on the server');
  String get gambarGagal => _('Tidak bisa dimuat. Tekan untuk mencoba lagi', 'Could not be loaded. Tap to try again');
  String get bukaTautan => _('Buka tautan ini?', 'Open this link?');
  String get buka => _('Buka', 'Open');
  String get keBawah => _('Ke bawah', 'To the bottom');
  String get kembali => _('Kembali', 'Back');
  String get menu => _('Menu chat', 'Chat menu');
  String get memuat => _('Memuat…', 'Loading…');
  String get bukaChat => _('Membuka chat…', 'Opening the chat…');
  String get lebihLama => _('Muat yang lebih lama', 'Load older');
  String perkiraan(String n) => _('~$n kredit', '~$n credits');
  String biaya(String n, bool pasti) => _('${pasti ? '' : '~'}$n kredit', '${pasti ? '' : '~'}$n credits');
  String get chatHilang => _('Chat ini sudah tidak ada', 'This chat no longer exists');
  String get gagalGambar => _('Bagian ini gagal digambar, jadi ditampilkan polos.', 'This part could not be drawn, so it is shown plain.');

  // --- perintah garis miring; kalimatnya sama dengan di CLI ---
  String get perintah => _('Perintah', 'Commands');
  String hanyaTerminal(String x) => _('Perintah /$x baru bisa di terminal', 'The /$x command only works in the terminal for now');
  String get seruBelum => perluServer(_('Perintah dengan !', 'Running commands with !'));
  String get seruDiChat => _('Perintah dengan ! dijalankan dari dalam chat. Di sini akan terkirim sebagai pesan biasa.', 'Commands with ! run from inside a chat. Here this is sent as a normal message.');
  String get seruIsi => _('Dijalankan di server setelah kamu setujui, dan agent membaca hasilnya', 'Runs on the server after you approve it, and the agent reads the result');
  String get seruDiam => _('Dijalankan di server setelah kamu setujui, tanpa dibaca agent', 'Runs on the server after you approve it, and the agent does not read it');
  String bukaChatDulu(String x) => _('Buka chat dulu untuk memakai /$x', 'Open a chat first to use /$x');
  String get belumAdaJawaban => _('Belum ada jawaban untuk disalin', 'There is no answer to copy yet');
  String get belumAdaPesan => _('Belum ada pesan yang bisa diurungkan', 'There is no message to undo yet');
  String get sebutkanJelaskan => _('Sebutkan yang mau dijelaskan, misalnya /explain src/bayar.ts', 'Say what to explain, for example /explain src/pay.ts');
  String perintahIsi(String x) => switch (x) {
        'model' => _('pilih model', 'choose a model'),
        'thinking' => _('tingkat berpikir', 'thinking level'),
        'mode' => _('kapan agent perlu bertanya', 'when the agent has to ask'),
        'plan' => _('baca dulu, ubah setelah rencananya disetujui', 'read first, change after you approve the plan'),
        'balance' => _('saldo dan masa berlakunya', 'balance and when it expires'),
        'limit' => _('batas kredit harian', 'daily credit limit'),
        'automation' => _('kirim pesan nanti atau secara rutin', 'send a message later or on a routine'),
        'stats' => _('grafik aktivitas harian', 'daily activity graph'),
        'undo' => _('kembalikan berkas dan chat ke sebelum pesan terakhir', 'put files and chat back to before your last message'),
        'redo' => _('batalkan undo terakhir', 'reverse the last undo'),
        'diff' => _('tinjau perubahan di chat ini', 'review the changes in this chat'),
        'commit' => _('pilih berkas, tinjau pesannya, lalu commit', 'pick files, review the message, then commit'),
        'agents' => _('lihat atau hentikan subagent dan pekerjaan latar', 'see or stop subagents and background jobs'),
        'review' => _('tinjau perubahan yang belum di-commit', 'review the changes that are not committed'),
        'explain' => _('jelaskan berkas atau bagian kode', 'explain a file or a part of the code'),
        'fix' => _('cari sebab lalu perbaiki', 'find the cause, then fix it'),
        'init' => _('tulis AGENTS.md, aturan proyek untuk setiap chat', 'write AGENTS.md, project rules for every chat'),
        'copy' => _('salin jawaban terakhir; /copy code: kodenya saja', 'copy the last answer; /copy code: only its code'),
        'compact' => _('ringkas chat sekarang', 'summarize the chat now'),
        'new' => _('chat baru', 'new chat'),
        'resume' => _('lanjutkan chat lain', 'continue another chat'),
        'delete' => _('hapus chat ini', 'delete this chat'),
        'fork' => _('salin ke chat baru dan ambil arah lain', 'copy to a new chat and take another direction'),
        'rename' => _('beri nama chat ini', 'name this chat'),
        'reload' => _('ambil ulang isi chat dari server', 'fetch this chat from the server again'),
        'settings' => _('pengaturan', 'settings'),
        'help' => _('panduan, arti ikon, dan periksa masalah', 'guide, what icons mean, and a problem check'),
        'context' => _('isi konteks dan yang paling besar', 'what fills the context and what is largest'),
        'cost' => _('kredit chat ini per model', "this chat's credits per model"),
        'memory' => _('yang diingat antar chat; /memory lalu tulis untuk menambah', 'what is remembered between chats; type after /memory to add'),
        'prompt' => _('instruksi khusus untuk chat ini', 'custom instructions for this chat'),
        'skills' => _('skill yang bisa dipakai agent', 'skills the agent can use'),
        'mcp' => _('server MCP dan keadaannya', 'MCP servers and their state'),
        'test' => _('jalankan tes proyek ini', "run this project's tests"),
        'pin' => _('sematkan chat ini di atas daftar, atau lepaskan', 'pin this chat to the top of the list, or unpin it'),
        'export' => _('simpan atau bagikan chat sebagai Markdown', 'save or share the chat as Markdown'),
        _ => '',
      };
  String mintaTinjau(String x) => _('Tinjau ${x.isEmpty ? 'perubahan yang belum di-commit' : x}. Cari bug, kasus tepi yang terlewat, masalah keamanan, dan tes yang kurang. Sebutkan path:baris dan akibatnya, urut dari yang terparah, dan abaikan soal selera. Jangan ubah apa pun.', 'Review ${x.isEmpty ? 'the changes that are not committed yet' : x}. Look for bugs, missed edge cases, security problems and missing tests. Give path:line and the consequence, worst first, and leave out matters of taste. Do not change anything.');
  String mintaJelaskan(String x) => _('Jelaskan $x: untuk apa, bagaimana jalannya dari awal sampai akhir, dan bagian yang mudah salah dipahami. Sebutkan path:baris. Jangan ubah apa pun.', 'Explain $x: what it is for, how it works from start to end, and the parts that are easy to misunderstand. Give path:line. Do not change anything.');
  String mintaFix(String x) => x.isEmpty
      ? _('Jalankan pemeriksaan proyek ini (tes, tipe, dan lint yang tersedia), lalu perbaiki yang gagal mulai dari sebab utamanya. Jangan melemahkan tesnya.', "Run this project's checks (the tests, types and lint it has), then fix what fails, starting from the root cause. Do not weaken the tests.")
      : _('Perbaiki ini: $x\n\nUlangi dulu masalahnya, cari sebab utamanya, lalu perbaiki dengan perubahan sekecil mungkin dan buktikan dengan tes.', 'Fix this: $x\n\nReproduce the problem first, find the root cause, then fix it with the smallest change that works and prove it with a test.');
  String mintaInit(String x) => _('Tulis AGENTS.md di akar proyek ini, atau perbarui kalau sudah ada, berisi yang perlu diketahui agent di setiap chat: untuk apa proyeknya, letak bagian pentingnya, perintah untuk memasang, menjalankan, dan menguji, serta kebiasaan kode yang benar-benar terlihat di repo. Baca dulu README, berkas konfigurasi, dan beberapa berkas kodenya. Tulis hanya yang kamu temukan, jangan menebak. Paling banyak 60 baris, karena isinya dibayar di setiap permintaan. Pertahankan aturan yang sudah ditulis pengguna.${x.isEmpty ? '' : ' Perhatikan juga: $x'}', 'Write AGENTS.md at the root of this project, or update it if it exists, with what an agent needs in every chat: what the project is for, where the important parts are, the commands to install, run and test it, and the code conventions that are really visible in the repo. Read the README, the configuration files and some of the code first. Write only what you found, do not guess. At most 60 lines, because it is paid for in every request. Keep the rules the user already wrote.${x.isEmpty ? '' : ' Also consider: $x'}');

  // --- aktivitas ---
  String get aktivitas => _('Aktivitas', 'Activity');
  String get mingguIni => _('minggu ini', 'this week');
  String get sedikit => _('Sedikit', 'Less');
  String get banyak => _('Banyak', 'More');
  String get aktivitasKosong => _('Kotak terisi setiap hari kamu bekerja dengan agent.', 'A square fills in every day you work with the agent.');
  String get ketukKotak => _('Ketuk satu kotak untuk melihat rincian harinya.', 'Tap a square to see the details of that day.');
  String get hariSepi => _('Tidak ada aktivitas di hari itu.', 'No activity on that day.');
  String get proyek => _('Proyek', 'Project');
  String get semuaProyek => _('Semua proyek', 'All projects');
  String get palingSering => _('Paling sering', 'Most used');
  String get agentBekerja => _('agent bekerja', 'of agent work');
  String get kartuAktivitas => _('Kartu aktivitas di beranda', 'Activity card on the home screen');
  String get kartuAktivitasIsi => _('Grafiknya tetap ada di /stats', 'The graph stays available with /stats');
  String ukuranAktif(String u) => switch (u) { 'output' => _('Hasil', 'Output'), 'credits' => _('Kredit', 'Credits'), _ => _('Giliran', 'Turns') };
  String dalamSetahun(String u) => switch (u) { 'output' => _('hasil dalam setahun', 'results in a year'), 'credits' => _('kredit dalam setahun', 'credits in a year'), _ => _('giliran dalam setahun', 'turns in a year') };
  String nilaiAktif(num n, String u) => angka(n, u == 'credits' ? 1 : 0);
  String nGiliran(int n) => _('$n giliran', '$n ${n == 1 ? 'turn' : 'turns'}');
  String nChat(int n) => _('$n chat', '$n ${n == 1 ? 'chat' : 'chats'}');
  String nCommit(int n) => _('$n commit', '$n ${n == 1 ? 'commit' : 'commits'}');
  String berkasDiubah(int n) => _('$n berkas diubah', '$n ${n == 1 ? 'file' : 'files'} changed');
  String lihatChat(int n) => _('Lihat $n chat hari itu', n == 1 ? 'See the chat from that day' : 'See the $n chats from that day');
  static const _hariPanjang = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
  static const _hariPanjangEn = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  static const _bulanPanjang = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  static const _bulanPanjangEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  List<String> get hariPendek => id ? const ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] : const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  String bulanPendek(int n) => (id ? _bulan : _month)[n - 1];

  /// [h]: `2026-12-26`.
  String tanggalPanjang(String h) {
    final d = DateTime.parse('${h}T00:00:00Z');
    return '${(id ? _hariPanjang : _hariPanjangEn)[d.weekday - 1]}, ${d.day} ${(id ? _bulanPanjang : _bulanPanjangEn)[d.month - 1]} ${d.year}';
  }

  String palingSibuk(String h, num n, String u) {
    final d = DateTime.parse('${h}T00:00:00Z');
    return '${_('paling sibuk', 'busiest')} ${hariPendek[d.weekday - 1]} ${d.day} ${bulanPendek(d.month)} (${nilaiAktif(n, u)})';
  }

  String aHari(String h, num n, String u) {
    final d = DateTime.parse('${h}T00:00:00Z');
    final isi = switch (u) { 'output' => _('${nilaiAktif(n, u)} hasil', '${nilaiAktif(n, u)} ${n == 1 ? 'result' : 'results'}'), 'credits' => '${nilaiAktif(n, u)} $kredit', _ => nGiliran(n.round()) };
    return '${d.day} ${(id ? _bulanPanjang : _bulanPanjangEn)[d.month - 1]}, $isi';
  }

  String aMingguIni(num n, num beda, String u) => '$mingguIni ${nilaiAktif(n, u)}${beda == 0 ? '' : ', ${beda > 0 ? _('naik', 'up') : _('turun', 'down')} ${nilaiAktif(beda.abs(), u)}'}';

  // --- bantuan ---
  String get bantuan => _('Bantuan', 'Help');
  String get bantuanSub => _('Panduan, arti ikon, dan periksa masalah', 'Guide, what icons mean, and a problem check');
  String get bantuanCari => _('Cari di panduan', 'Search the guide');
  String get bantuanKosong => _('Tidak ada di panduan. Coba kata lain.', 'Not in the guide. Try another word.');
  String get panduan => _('Panduan', 'Guide');
  String get tanyaApp => _('Tanya soal app', 'Ask about the app');
  String get tanyaAppIsi => _('Agent menjawab dari panduan, di chat baru', 'The agent answers from the guide, in a new chat');
  String get tanyaAppAwal => _('Soal app GripHub Code di HP: ', 'About the GripHub Code app on my phone: ');
  String get gestur => _('Gestur, ikon, dan perintah', 'Gestures, icons, and commands');
  String get gesturSub => _('Arti yang tampil di layar', 'What you see on the screen');
  String get gesturJari => _('Dengan jari', 'With your finger');
  List<(String, String)> get gesturDaftar => id
      ? const [
          ('Tekan lama pesan atau jawaban', 'Menyalin, memilih teks, mengutip, fork, atau mengurungkan sampai di sana'),
          ('Tekan lama chat di beranda', 'Mengganti nama, menyematkan, mengarsipkan, menghapus, atau memilih beberapa'),
          ('Tarik daftar ke bawah', 'Mengambil daftar terbaru dari server, di beranda, pencarian, dan kredit'),
          ('Geser panel ke bawah', 'Menutup menu. Pertanyaan agent hanya terlipat dan tetap menunggu'),
          ('Tahan tombolnya', 'Menyetujui yang tidak bisa dikembalikan, supaya tidak tertekan tanpa sengaja'),
          ('Tahan tombol kirim', 'Mengirim pesannya nanti, atau secara rutin'),
          ('Tahan satu baris perubahan', 'Memberi arahan tentang baris itu. Geser ke samping untuk berkas lain'),
        ]
      : const [
          ('Long-press a message or an answer', 'Copy, select text, quote, fork, or undo to that point'),
          ('Long-press a chat on the home screen', 'Rename, pin, archive, delete, or select several'),
          ('Pull a list down', 'Fetch the latest from the server, on the home screen, in search, and in credits'),
          ('Slide a panel down', 'Closes a menu. A question from the agent only folds and keeps waiting'),
          ('Hold the button', 'Approve something that cannot be undone, so it is never pressed by accident'),
          ('Hold the send button', 'Send the message later, or on a routine'),
          ('Hold a changed line', 'Give directions about that line. Swipe sideways for another file'),
        ];
  String get gesturTanda => _('Tanda di samping langkah', 'Marks beside a step');
  String butirArti(String x) => switch (x) {
        'jalan' => _('Sedang dikerjakan', 'In progress'),
        'selesai' => _('Selesai', 'Done'),
        'izin' => _('Menunggu jawabanmu', 'Waiting for your answer'),
        'gagal' => _('Gagal atau ditolak', 'Failed or refused'),
        'subagent' => _('Dikerjakan subagent', 'Done by a subagent'),
        'latar' => _('Berjalan di latar', 'Running in the background'),
        _ => '',
      };
  String get gesturIkon => _('Ikon', 'Icons');
  String ikonArti(String x) => switch (x) {
        'klip' => _('Lampirkan gambar atau berkas', 'Attach a picture or a file'),
        'panahAtas' => _('Kirim', 'Send'),
        'bintang' => _('Model dan tingkat berpikir', 'Model and thinking level'),
        'perisai' => _('Kapan agent harus bertanya', 'When the agent has to ask'),
        'folder' => _('Folder proyek', 'Project folder'),
        'cari' => _('Cari chat', 'Search chats'),
        'sematkan' => _('Chat disematkan di atas', 'The chat is pinned to the top'),
        'loncengMati' => _('Chat dibisukan', 'The chat is muted'),
        'titikTiga' => _('Menu lain', 'More'),
        'bungkus' => _('Patahkan baris panjang di kode', 'Wrap long lines in code'),
        'salin' => _('Salin', 'Copy'),
        'sidikJari' => _('Perlu sidik jari atau PIN HP', 'Needs your fingerprint or phone PIN'),
        _ => '',
      };
  String get gesturWarna => _('Warna', 'Colors');
  String get warnaTanya => _('Menunggu kamu, atau perlu perhatian', 'Waiting for you, or needs attention');
  String get warnaBerhasil => _('Selesai, tersambung, atau baris yang ditambah', 'Done, connected, or an added line');
  String get warnaGagal => _('Gagal, menghapus, Bypass, atau baris yang dibuang', 'Failed, deleting, Bypass, or a removed line');
  String get warnaTautan => _('Bisa ditekan, atau yang sedang dipilih', 'Can be tapped, or is selected');
  String get gesturPerintah => _('Perintah di kolom tulis', 'Commands in the text field');
  String get periksaMasalah => _('Periksa masalah', 'Check for problems');
  String get periksaMasalahIsi => _('Sambungan, versi, layanan, notifikasi, dan baterai', 'Connection, version, service, notifications, and battery');
  String cekNama(String x) => switch (x) {
        'sambungan' => _('Sambungan ke server', 'Connection to the server'),
        'versi' => _('Versi griphub di server', 'griphub version on the server'),
        'layanan' => _('Layanan di server', 'Service on the server'),
        'kabar' => _('Izin notifikasi', 'Notification permission'),
        'baterai' => _('Baterai', 'Battery'),
        _ => x,
      };
  String get cekKetuk => _('Ketuk untuk memeriksa', 'Tap to check');
  String get cekMemeriksa => _('Memeriksa…', 'Checking…');
  String get cekSemua => _('Periksa semua', 'Check all');
  String get cekSalin => _('Salin laporan', 'Copy report');
  String get cekTersalin => _('Laporan tersalin, tanpa alamat, kunci, atau isi chat', 'Report copied, without addresses, keys, or chat contents');
  String get cekBukaSetelan => _('Buka setelan', 'Open settings');
  String get cekGagal => _('Tidak bisa diperiksa di HP ini', 'Cannot be checked on this phone');
  String get cekTanpaServer => _('Belum ada server yang disambungkan', 'No server is connected yet');
  String cekTersambung(int ms) => ms > 1500 ? _('Tersambung, tetapi lambat: $ms milidetik', 'Connected, but slow: $ms milliseconds') : _('Tersambung, menjawab dalam $ms milidetik', 'Connected, answers in $ms milliseconds');
  String get cekTakMenjawab => _('Tersambung, tetapi server tidak menjawab', 'Connected, but the server does not answer');
  String get cekSampai => _('HP sampai ke server', 'The phone reaches the server');
  String get cekTanpaInternet => _('HP ini tidak punya internet', 'This phone has no internet');
  String get cekTakSampai => _('Server tidak bisa dihubungi. Periksa server, port SSH, dan firewall-nya. Kalau alamatnya berubah, buat kode baru di server.', 'The server cannot be reached. Check the server, its SSH port, and its firewall. If its address changed, make a new code on the server.');
  String get cekBelumSambung => _('Bisa diperiksa setelah tersambung', 'Can be checked once connected');
  String cekVersiLama(String ada, String perlu) => _('griphub $ada. App ini paling cocok dengan $perlu atau lebih baru.', 'griphub $ada. This app works best with $perlu or later.');
  String cekLayanan(int n) => _('Berjalan · $n chat bekerja', 'Running · $n ${n == 1 ? 'chat' : 'chats'} working');
  String get cekKabarMati => _('Dimatikan di Pengaturan app ini', 'Turned off in this app’s Settings');
  String get cekBateraiBebas => _('Tidak dibatasi', 'Not restricted');
  String get cekBateraiBiasa => _('Diatur Android. Kalau notifikasi sering terlambat, izinkan pemakaian baterai tanpa batas.', 'Managed by Android. If notifications are often late, allow unrestricted battery use.');
  String get cekBateraiDibatasi => _('Dibatasi, jadi sambungannya diputus saat app di belakang', 'Restricted, so the connection is cut while the app is in the background');
  String get cekLaporan => _('GripHub Code: hasil pemeriksaan', 'GripHub Code: check results');
  String get cekFase => _('Keadaan sambungan', 'Connection state');

  // --- kunci app, simpanan, dan sambungan ---
  String get kunciApp => _('Kunci app', 'App lock');
  String get kunciAppIsi => _('Minta sidik jari atau PIN HP saat dibuka', 'Ask for your fingerprint or phone PIN on open');
  String get kunciAlasan => _('Membuka GripHub Code', 'Open GripHub Code');
  String get kunciTakAda => _('HP ini belum punya kunci layar, jadi kunci app tidak bisa dipakai.', 'This phone has no screen lock, so the app lock cannot be used.');
  String get appTerkunci => _('GripHub Code terkunci', 'GripHub Code is locked');
  String get bukaKunci => _('Buka kunci', 'Unlock');
  String get ruangSimpan => _('Ruang simpan', 'Storage');
  String ruangSimpanSub(String besar) => _('$besar salinan chat di HP ini', '$besar of chat copies on this phone');
  String get kosongkanTanya => _('Kosongkan salinan chat?', 'Clear chat copies?');
  String get kosongkanIsi => _('Chatnya tetap ada di server dan diambil lagi saat dibuka. Draf dan pesan yang belum terkirim tidak ikut dihapus.', 'The chats stay on the server and are fetched again when opened. Drafts and unsent messages are kept.');
  String get cadangan => _('Cadangan app', 'App backup');
  String get cadanganSub => _('Setelan dan draf di HP ini', 'Settings and drafts on this phone');
  String get cadanganIsi => _('Chat ada di server; cadangkan di sana dengan griphub backup. Kunci dan sambungan server tidak ikut, jadi HP baru tetap perlu disambungkan lagi.', 'Chats are on the server; back them up there with griphub backup. Keys and server connections are not included, so a new phone still has to be paired.');
  String get cadanganSimpan => _('Simpan cadangan', 'Save a backup');
  String get cadanganPulih => _('Pulihkan cadangan', 'Restore a backup');
  String get cadanganBukan => _('Berkas itu bukan cadangan app', 'That file is not an app backup');
  String get cadanganBaru => _('Cadangan ini dari app yang lebih baru. Perbarui app dulu.', 'This backup is from a newer app. Update the app first.');
  String cadanganDari(String kapan, int setelan, int draf) => _('Dari $kapan · $setelan setelan · $draf draf. Draf yang sudah ada di sini tidak diganti.', 'From $kapan · $setelan settings · $draf drafts. Drafts already here are not replaced.');
  String cadanganBentrok(int n) => _('$n setelan di HP ini berbeda.', '$n settings on this phone are different.');
  String get cadanganTetap => _('Biarkan yang di sini', 'Keep what is here');
  String get cadanganGanti => _('Pakai cadangan', 'Use the backup');
  String cadanganUsai(int n) => n == 0 ? _('Semuanya sudah ada di sini', 'Everything is already here') : _('$n hal dipulihkan', '$n items restored');
  String get dikosongkan => _('Salinan chat dikosongkan', 'Chat copies cleared');
  String get fAlamat => _('Alamat', 'Address');
  String get fAkun => _('Akun', 'Account');
  String get fVersi => _('Versi', 'Version');
  String get fJawab => _('Kecepatan', 'Response');
  String fJawabIsi(int? ms) => ms == null ? _('belum terukur', 'not measured') : _('$ms milidetik bolak-balik', '$ms ms round trip');
  String get fSambungan => _('Sambungan', 'Connection');
  String fSejak(String kapan) => _('tersambung sejak $kapan', 'connected since $kapan');
  String fTerakhir(String? kapan) => kapan == null ? _('terputus', 'disconnected') : _('terputus, terakhir $kapan', 'disconnected, last $kapan');
  String get fSidik => _('Sidik', 'Fingerprint');

  // --- gambar yang dikirim ---
  String get lampirkanGambar => _('Lampirkan gambar', 'Attach images');
  String hapusGambar(int n) => _('Hapus gambar $n', 'Remove image $n');
  String hapusBerkas(String nama) => _('Hapus $nama', 'Remove $nama');
  String get gambarTakTerbaca => _('Sebagian gambar tidak bisa dibaca', 'Some images could not be read');
  String get gambarKeyboardTakTerbaca => _('Gambar dari keyboard tidak bisa dibaca. Coba lewat tombol lampirkan.', 'The image from the keyboard could not be read. Try the attach button.');
  String lampiranPaling(int n) => _('Paling banyak $n lampiran per pesan', 'At most $n attachments per message');
  String get bagikanBelum => _('Sambungkan server dulu, lalu bagikan lagi', 'Connect a server first, then share again');
  String get gambarHilang => _('Lampirannya sudah tidak ada di HP ini. Lampirkan lagi.', 'The attachment is no longer on this phone. Attach it again.');

  // --- pratinjau tautan ---
  String get pratinjauTautan => _('Pratinjau tautan', 'Link previews');
  String get pratinjauTautanIsi => _('Judul dan status dari GitHub. Yang mengambil server, bukan HP', 'Titles and status from GitHub. The server fetches them, not the phone');
  String get tautanKetuk => _('Ketuk untuk melihat judulnya', 'Tap to see its title');
  String get tautanMemuat => _('Mengambil judul…', 'Getting the title…');
  String get tautanGagal => _('Judulnya tidak bisa diambil', 'The title could not be fetched');
  String tautanLainnya(int n) => _('$n tautan lainnya', n == 1 ? '1 more link' : '$n more links');
  String tautanStatus(String x) => switch (x) { 'open' => 'Open', 'draft' => 'Draft', 'merged' => 'Merged', _ => 'Closed' };

  // --- media ---
  String get media => _('Media', 'Media');
  String get mediaIsi => _('Gambar, berkas, dan tautan', 'Images, files, and links');
  String mediaTab(int i) => _(const ['Gambar', 'Berkas', 'Tautan'][i], const ['Images', 'Files', 'Links'][i]);
  String get mediaDiubah => _('Diubah agent', 'Changed by the agent');
  String get mediaDikirim => _('Dikirim kamu', 'Sent by you');
  String get mediaTerhapus => _('Sudah dihapus dari server', 'Already removed from the server');
  String get mediaTiada => _('sudah tidak ada', 'no longer there');
  String mediaKosong(int i) => _(const ['Belum ada gambar', 'Belum ada berkas', 'Belum ada tautan'][i], const ['No images yet', 'No files yet', 'No links yet'][i]);
  String mediaKosongIsi(int i) => _(
        const ['Gambar yang kamu kirim atau dibuka agent muncul di sini.', 'Berkas yang kamu kirim atau diubah agent muncul di sini.', 'Tautan yang kamu kirim atau disebut agent muncul di sini.'][i],
        const ['Images you send or the agent opens show up here.', 'Files you send or the agent changes show up here.', 'Links you send or the agent mentions show up here.'][i],
      );
  String get lompatPesan => _('Lompat ke pesan', 'Jump to message');
  String get mencariPesan => _('Memuat riwayat lama', 'Loading older history');
  String get mencariPesanIsi => _('Sampai pesannya ketemu', 'Until the message is found');
  String get pesanTakKetemu => _('Pesannya sudah tidak ada di chat ini', 'The message is no longer in this chat');
  String get simpanHp => _('Simpan ke HP', 'Save to phone');
  String get bukaBrowser => _('Buka di browser', 'Open in browser');
  String get salinAlamat => _('Salin alamat', 'Copy address');
  String get salinNama => _('Salin nama berkas', 'Copy file name');

  // --- coret ---
  String get coret => _('Coret', 'Draw');
  String get dicoret => _('sudah dicoret', 'drawn on');
  String get coretUrungkan => _('Urungkan coretan', 'Undo stroke');
  String get coretUlangi => _('Ulangi coretan', 'Redo stroke');
  String warnaCoret(int i) => _(const ['Merah', 'Kuning', 'Hijau', 'Biru', 'Putih', 'Hitam'][i], const ['Red', 'Yellow', 'Green', 'Blue', 'White', 'Black'][i]);
  String tebalCoret(int i) => _(const ['Tipis', 'Sedang', 'Tebal'][i], const ['Thin', 'Medium', 'Thick'][i]);
  String coretUtuh(int persen) => _('Diperbesar $persen%. Kembali ke gambar utuh', 'Zoomed to $persen%. Show the whole image');
  String get coretBuang => _('Buang coretan?', 'Discard drawing?');
  String get coretBuangIsi => _('Gambar aslinya tetap terlampir.', 'The original image stays attached.');
  String get buang => _('Buang', 'Discard');
  String get coretLanjut => _('Lanjut mencoret', 'Keep drawing');
  String get coretGagal => _('Coretannya tidak bisa disimpan. Coba lagi.', 'The drawing could not be saved. Try again.');

  String bukaGambar(int n, int dari) => dari == 1 ? _('Buka gambar', 'Open image') : _('Buka gambar $n dari $dari', 'Open image $n of $dari');
  String get gambarTiada => _('Gambarnya tidak ada lagi di server', 'The image is no longer on the server');
  String get gambarTersimpan => _('Gambar tersimpan', 'Image saved');
  String get gambarGagalSimpan => _('Gambarnya tidak bisa disimpan di sana', 'The image could not be saved there');
  String keDari(int n, int dari) => _('$n dari $dari', '$n of $dari');
  String get bagikan => _('Bagikan', 'Share');
  String get lampirkan => _('Lampirkan', 'Attach');
  String get potret => _('Kamera', 'Camera');
  String get potretIsi => _('Memotret sekarang', 'Take a photo now');
  String get potretDitolak => _('Izin kamera ditolak. Buka lagi di setelan Android.', 'Camera permission was denied. Turn it on in Android settings.');
  String get tempelGambar => _('Tempel gambar', 'Paste the image');
  String get tempelGambarIsi => _('Yang terakhir disalin di HP', 'The last one you copied on this phone');
  String get kutip => _('Kutip ke pesan', 'Quote in a message');
  String get kutipSemua => _('Kutip semua', 'Quote it all');
  String get bagikanKeluaran => _('Bagikan', 'Share');
  String get lampirkanBerkas => _('Berkas', 'File');
  String get lampirkanBerkasIsi => _('PDF, log, zip, atau apa saja', 'PDF, log, zip, or anything else');
  String get lampirkanGambarIsi => _('Dari galeri, dikecilkan kalau perlu', 'From your gallery, resized if needed');
  String get berkasTakTerbaca => _('Sebagian berkas tidak bisa dibaca, kosong, atau penyimpanan HP penuh', 'Some files could not be read, are empty, or this phone is out of storage');
  String get kirimBerkas => _('Mengirim berkas', 'Sending files');
  String get kirimBesar => _('Lebih dari 8 lampiran atau berkas di atas 10 MB', 'More than 8 attachments, or a file over 10 MB,');

  /// [apa] membuka kalimatnya, misalnya "Mengirim berkas".
  String perluServer(String apa) => _('$apa perlu griphub yang lebih baru di server. Jalankan griphub update di sana.', '$apa needs a newer griphub on the server. Run griphub update there.');

  // --- notifikasi ---
  String get notifikasi => _('Notifikasi', 'Notifications');
  String kabarNama(String x) => switch (x) { 'perlu' => _('Hanya saat perlu kamu', 'Only when you are needed'), 'mati' => _('Mati', 'Off'), _ => _('Izin, selesai, dan gagal', 'Questions, finished, and failed') };
  String? kabarNamaIsi(String x) => switch (x) { 'perlu' => _('agent menunggu jawabanmu, atau gagal', 'the agent waits for your answer, or failed'), 'mati' => _('sambungan diputus saat app ditutup', 'the connection ends when you leave the app'), _ => null };
  String get kabarIsi => _('Selama agent bekerja, app tetap tersambung ke servermu sendiri di belakang. Tidak lewat Google. Satu chat bisa dibisukan dari menunya.', 'While the agent works, the app stays connected to your own server in the background. Nothing goes through Google. You can mute a chat from its menu.');
  String get kabarDilarang => _('Belum diizinkan di Android', 'Not allowed in Android yet');
  // --- Hyper Island ---
  String get pulauNama => 'Hyper Island';
  String get pulauIsi => _('Kerjaan agent tampil di sekitar kamera depan: Nempel berubah bentuk mengikuti yang sedang dikerjakan.', 'The agent’s work shows around the front camera: Nempel changes shape to match what it is doing.');
  String get pulauNyala => _('Tampilkan di island', 'Show in the island');
  String get pulauCoba => _('Coba sekarang', 'Try it now');
  String get pulauCobaIsi => _('putar contoh setiap keadaan', 'plays an example of every state');
  String get pulauDilarang => _('Sistem HP belum mengizinkan notifikasi fokus untuk app ini. Cek di setelan notifikasinya.', 'The phone does not allow focus notifications for this app yet. Check its notification settings.');
  String get pulauBerpikir => _('Berpikir', 'Thinking');
  String get pulauIzin => _('Izin?', 'Allow?');
  String get pulauJawab => _('Jawab?', 'Answer?');
  String get pulauGagal => _('Gagal', 'Failed');
  String get pulauBuka => _('Buka chat', 'Open chat');
  String get pulauLihat => _('Lihat hasil', 'See result');
  String pulauChat(int n) => _('$n chat', '$n chats');
  String get pulauContohJudul => _('Contoh: validasi form', 'Example: form validation');
  String get pulauContohBaca => _('Membaca src/daftar.ts', 'Read src/signup.ts');
  String get pulauContohUbah => _('Mengubah src/daftar.ts', 'Edit src/signup.ts');
  String get pulauContohJalan => _('Menjalankan npm test', 'Run npm test');
  String get pulauContohTanya => _('Jalankan perintah ini?', 'Run this command?');
  String get pulauContohHasil => _('3 berkas, tes lulus', '3 files, tests pass');

  String chatBekerja(int n) => _('$n chat sedang bekerja', '$n ${n == 1 ? 'chat is' : 'chats are'} working');
  String chatAntre(int n) => _('$n chat menunggu giliran', '$n ${n == 1 ? 'chat is' : 'chats are'} waiting to start');
  String get pulauAntre => _('Menunggu giliran', 'Waiting to start');
  String get memperbarui => _('Memperbarui…', 'Refreshing…');
  String get menungguJawabanmu => _('Agent menunggu jawabanmu', 'The agent is waiting for your answer');
  String get kerjaanSelesai => _('Selesai', 'Finished');
  String get kerjaanGagal => _('Berhenti sebelum selesai', 'Stopped before it finished');
  String get balas => _('Balas', 'Reply');
  String get arahkan => _('Beri arahan', 'Give direction');
  String get belumTerkirimBuka => _('Jawabanmu belum terkirim. Buka app untuk mengulanginya.', 'Your answer was not sent. Open the app to try again.');

  // --- info chat ---
  String get infoChat => _('Info chat', 'Chat info');
  String get konteksJudul => _('Konteks', 'Context');
  String get konteksTerminal => _('Chat ini sedang dibuka di terminal, jadi rincian konteksnya ada di sana.', 'This chat is open in a terminal, so its context details are there.');
  String get konteksBelum => _('Belum ada isi yang dihitung', 'Nothing counted yet');
  String konteksDari(String n, String dari, bool pasti) => _('${pasti ? '' : '~'}$n dari $dari token', '${pasti ? '' : '~'}$n of $dari tokens');
  String diringkasDi(String n) => _('diringkas otomatis di $n', 'summarized automatically at $n');
  String get palingBesar => _('Hasil yang paling besar', 'Largest results');
  String get kreditChat => _('Kredit chat ini', "This chat's credits");
  String dariBatas(String n) => _('dari batas $n', 'of a $n limit');
  String permintaan(int n) => _('$n permintaan', '$n ${n == 1 ? 'request' : 'requests'}');
  String kenaMinimum(int n) => _('$n kena minimum', '$n at the minimum');
  String get alasanPintar => _('Pilihan Router Pintar terakhir', "Smart Router's last choice");
  String get chatIni => _('Chat ini', 'This chat');
  String get mulaiPada => _('Mulai', 'Started');
  String get pesanmuJumlah => _('Pesanmu', 'Your messages');
  String get instruksiKhusus => _('Instruksi khusus', 'Custom instructions');
  String get instruksiKosong => _('belum ada', 'none yet');
  String get instruksiIsi => _('Selalu diikuti agent di chat ini saja. Kosongkan untuk menghapusnya.', 'The agent always follows this, in this chat only. Leave empty to remove it.');
  String get instruksiPetunjuk => _('Misalnya: jawab singkat dan pakai pnpm', 'For example: answer briefly and use pnpm');
  String get instruksiSimpan => _('Instruksi tersimpan', 'Instructions saved');
  String get instruksiHapus => _('Instruksi dihapus', 'Instructions removed');
  String get ingatan => _('Ingatan', 'Memory');
  String get ingatanSub => _('yang diingat antar chat', 'what is remembered between chats');
  String get ingatanMati => _('Ingatan sedang dimatikan di setelan griphub, jadi ini tidak dibaca agent.', 'Memory is turned off in the griphub settings, so the agent does not read this.');
  String get ingatanProyek => _('Proyek ini', 'This project');
  String get ingatanUmum => _('Semua proyek', 'All projects');
  String get ingatanKosong => _('Belum ada yang diingat untuk proyek ini', 'Nothing remembered for this project yet');
  String get ingatanUmumKosong => _('Belum ada yang diingat untuk semua proyek', 'Nothing remembered for all projects yet');
  String get ingatanProyekIsi => _('Dibaca agent di setiap chat di folder proyek ini.', "The agent reads this in every chat in this project's folder.");
  String get ingatanUmumIsi => _('Dibaca agent di setiap chat, di semua proyek di server ini.', 'The agent reads this in every chat, in all projects on this server.');
  String get tambahIngatan => _('Tambah ingatan', 'Add to memory');
  String get ingatanPetunjuk => _('Misalnya: proyek ini memakai pnpm', 'For example: this project uses pnpm');
  String get ingatanTersimpan => _('Akan diingat di proyek ini', 'Will be remembered in this project');
  String get untukSemua => _('Untuk semua', 'For all');
  String get untukProyek => _('Untuk proyek ini', 'For this project');
  String get skillSub => _('petunjuk siap pakai untuk agent', 'ready-made guides for the agent');
  String get skillIsi => _('Agent membacanya sendiri saat cocok dengan pekerjaannya.', 'The agent reads these by itself when they fit the work.');
  String get skillKosong => _('Belum ada skill. Pasang di server dengan griphub skill add.', 'No skills yet. Install them on the server with griphub skill add.');
  String get mcpSub => _('server alat tambahan', 'extra tool servers');
  String get mcpIsi => _('Berlaku untuk chat ini. Pilih satu untuk melihat alatnya.', 'For this chat. Choose one to see its tools.');
  String get mcpKosong => _('Belum ada server MCP. Tambahkan di server dengan griphub mcp add.', 'No MCP servers yet. Add one on the server with griphub mcp add.');
  String get matikanChat => _('Matikan di chat ini', 'Turn off in this chat');
  String get nyalakan => _('Nyalakan', 'Turn on');
  String get sambungUlang => _('Sambung ulang', 'Reconnect');
  String get dariProyek => _('dari proyek ini', 'from this project');
  String get ekspor => _('Ekspor chat', 'Export chat');
  String get eksporSub => _('Markdown, untuk dibagikan atau disimpan', 'Markdown, to share or save');
  String eksporSamar(int n) => _('$n bagian yang mirip rahasia sudah disamarkan. Baca lagi sebelum membagikannya.', '$n ${n == 1 ? 'part that looks' : 'parts that look'} like a secret ${n == 1 ? 'was' : 'were'} hidden. Read it again before sharing.');
  String get eksporPeriksa => _('Baca lagi sebelum membagikannya.', 'Read it again before sharing.');
  String get simpanKeHp => _('Simpan ke HP', 'Save to the phone');
  String tersimpanDi(String nama) => _('$nama tersimpan', '$nama saved');
  String get tesKosong => _('Tidak ada perintah tes yang dikenali di proyek ini', 'No test command was recognized in this project');
  String get tesDitolak => _('Tes di folder ini pernah kamu tolak', 'You turned down tests in this folder before');
  String get tesIzinkan => _('Izinkan dan jalankan', 'Allow and run');
  String get sematkan => _('Sematkan', 'Pin');
  String get lepasSemat => _('Lepas sematan', 'Unpin');
  String get disematkan => _('Disematkan', 'Pinned');
  String get bisukan => _('Bisukan notifikasi', 'Mute notifications');
  String get bunyikan => _('Bunyikan notifikasi', 'Unmute notifications');
  String get dibisukan => _('Notifikasi chat ini dibisukan', "This chat's notifications are muted");
  String get dibunyikan => _('Notifikasi chat ini menyala lagi', "This chat's notifications are on again");
  String get tandaiBelum => _('Tandai belum dibaca', 'Mark as unread');
  String get menandaiChat => _('Menyematkan dan membisukan chat', 'Pinning and muting chats');
  String get urungkanBerkas => _('Urungkan berkas ini', 'Undo this file');
  String urungkanBerkasIsi(String nama) => _('Perubahan agent di $nama selama chat ini akan dibuang. Berkas lain tidak ikut.', "The agent's changes to $nama in this chat will be thrown away. Other files are not touched.");
  String get tahanUrungkan => _('Tahan untuk mengurungkan', 'Hold to undo');
  String get bukaBerkasnya => _('Lihat berkasnya', 'View the file');

  // --- berkas, subagent, dan log ---
  String get lihatBerkas => _('Melihat isi berkas', 'Viewing files');
  String get beberapaBerkas => _('Ada beberapa berkas dengan nama ini', 'Several files have this name');
  String berkasBinerIsi(String nama, String ukuran) => _('$nama bukan tulisan ($ukuran), jadi tidak bisa ditampilkan', '$nama is not text ($ukuran), so it cannot be shown');
  String baruAwal(String semua) => _('Baru bagian awalnya. Seluruhnya $semua.', 'Only the beginning so far. All of it is $semua.');
  String keadaanAgent(String k) => switch (k) {
        'waiting' => _('menunggu giliran', 'waiting for a turn'),
        'running' => _('sedang jalan', 'running'),
        'closing' => _('menulis laporan', 'writing its report'),
        'done' => _('selesai', 'done'),
        'partial' => _('selesai sebagian', 'partly done'),
        'stopped' => _('dihentikan', 'stopped'),
        'cut' => _('terputus', 'cut off'),
        _ => _('gagal', 'failed'),
      };
  String get tugasnya => _('Tugasnya', 'Its task');
  String get laporannya => _('Laporannya', 'Its report');
  String get terputusTersimpan => _('Terputus. Isinya masih tersimpan.', 'Cut off. Its work is still saved.');
  String get tanpaLaporan => _('Berhenti tanpa laporan', 'Stopped without a report');
  String pemakaianAlat(int n) => _('$n langkah', '$n ${n == 1 ? 'step' : 'steps'}');

  // --- undo dan git ---
  String get urungkanSini => _('Urungkan sampai sini', 'Undo to here');
  String get urungkanIsi => _('Berkas dan chat kembali ke sebelum pesan ini', 'Files and chat go back to before this message');
  String get urungkanTugas => _('Urungkan tugas ini', 'Undo this task');
  String get urungkanTugasIsi => _('Berkas dan chat kembali ke sebelum tugas ini', 'Files and chat go back to before this task');
  String sebelumPesan(String p) => _('Kembali ke sebelum: “$p”', 'Back to before: “$p”');
  String undoDari(String p) => _('Yang dibatalkan: undo ke “$p”', 'Cancels the undo to “$p”');
  String get batalkanUndo => _('Batalkan undo', 'Redo');
  String get tanpaBerkasUndo => _('Tidak ada berkas yang diubah agent sejak pesan ini.', 'The agent has not changed any file since this message.');
  String aksiUndo(String a) => switch (a) {
        'delete' => _('dihapus, karena dibuat oleh agent', 'deleted, because the agent created it'),
        'recreate' => _('dibuat lagi, karena dihapus oleh agent', 'created again, because the agent deleted it'),
        _ => _('kembali ke isi sebelumnya', 'back to its earlier content'),
      };
  String get berubahSetelahnya => _('berubah lagi setelahnya', 'changed again afterwards');
  String get berubahIkutHilang => _('Sebagian berkas berubah lagi setelah agent selesai. Perubahan itu ikut hilang.', 'Some files changed again after the agent finished. Those changes will be lost too.');
  String undoTidakIkut(String x, int n) => _('Tidak tersimpan, jadi tidak ikut kembali ($n): $x', 'Not saved, so not restored ($n): $x');
  String get undoTidakBisa => _('Paket yang sudah dipasang, folder build, database, commit, dan yang sudah dikirim keluar tidak ikut kembali.', 'Installed packages, build folders, databases, commits, and anything already sent out are not restored.');
  String get berkasSaja => _('Berkas saja', 'Files only');
  String get chatSaja => _('Chat saja', 'Chat only');
  String get berkasDanChat => _('Berkas dan chat', 'Files and chat');
  String get berkasKembali => _('Berkas sudah dikembalikan', 'Files restored');
  String get chatKembali => _('Chat sudah dikembalikan, berkas tidak berubah', 'Chat rolled back, files unchanged');
  String get undoDibatalkan => _('Undo dibatalkan', 'Undo reverted');
  String get simpanGit => _('Simpan ke git', 'Commit to git');
  String keCabang(String c) => _('di cabang $c', 'on branch $c');
  String get gitBersih => _('Tidak ada perubahan yang perlu disimpan', 'Nothing to commit');
  String berkasDipilih(int n, int dari) => _('$n dari $dari berkas dipilih', '$n of $dari files selected');
  String get pilihSemua => _('Pilih semua', 'Select all');
  String get kosongkan => _('Kosongkan', 'Clear');
  String jenisUbah(String k) => switch (k) { 'new' => berkasBaru, 'deleted' => berkasDihapus, _ => _('diubah', 'changed') };
  String get mungkinRahasia => _('mungkin berisi rahasia', 'may contain secrets');
  String get rahasiaDipilih => _('Ada berkas yang mungkin berisi rahasia. Yang sudah disimpan ke git sulit dihapus.', 'A selected file may contain secrets. Once committed, they are hard to remove.');
  String get tungguAgent => _('Tunggu sampai agent selesai.', 'Wait until the agent is done.');
  String get judulCommit => _('Judul perubahan ini, atau minta agent menuliskannya dengan sedikit kredit', 'A title for this change, or have the agent write it for a few credits');
  String get tulisJudul => _('Tuliskan judul', 'Write a title');
  String get tahanSimpan => _('Tahan untuk tetap menyimpan', 'Hold to commit anyway');
  String tersimpanGit(String id) => id.isEmpty ? _('Tersimpan ke git', 'Committed to git') : _('Tersimpan ke git, $id', 'Committed to git, $id');

  // --- isi langkah ---
  String get bukaDaftar => _('Buka daftarnya', 'Show the list');
  String get cariKeluaran => _('Cari di keluaran ini', 'Search this output');
  String temuan(int a, int b) => b == 0 ? _('Tidak ada', 'None') : _('$a dari $b', '$a of $b');
  String get temuanSebelum => _('Temuan sebelumnya', 'Previous match');
  String get temuanBerikut => _('Temuan berikutnya', 'Next match');
  String get tutupCari => _('Tutup pencarian', 'Close search');
  String get gantiModel => _('Ganti model', 'Change model');
  String get lihatKredit => _('Lihat kredit', 'See credits');
  String get salinGalat => _('Salin pesan galat', 'Copy the error');
  String get cobaLagiPesan => _('Coba lagi.', 'Try again.');
  String get lipatKartu => _('Lipat pertanyaan ini', 'Fold this question');
  String get agentMenunggu => _('Agent menunggu jawabanmu', 'The agent is waiting for your answer');
  String get agentBertanya => _('Agent bertanya', 'The agent asks');
  String dariSekian(int i, int n) => _('$i dari $n', '$i of $n');
  String get bolehBeberapa => _('Boleh pilih beberapa', 'Pick any number');
  String get tulisSendiri => _('Tulis sendiri…', 'Write your own…');
  String get jawabanSendiri => _('Jawabanmu dengan kata-katamu sendiri', 'Your answer in your own words');
  String get disarankan => _('disarankan', 'recommended');
  String get janganJawab => _('Jangan jawab', 'Do not answer');
  String get lewatiSoal => _('Lewati', 'Skip');
  String get pakaiJawaban => _('Pakai', 'Use this');
  String get kirimJawaban => _('Kirim jawaban', 'Send answer');
  String get kirimJawabanIni => _('Kirim jawaban ini?', 'Send these answers?');
  String get ubahJawaban => _('Ubah jawaban', 'Change the answer');
  String get dilewati => _('Dilewati, agent memutuskan sendiri', 'Skipped, the agent decides');
  String get tidakDijawab => _('Tidak dijawab', 'Not answered');
  String get jawabKartu => _('Jawab', 'Answer');
  String get petunjukArahan => _('Tahan satu baris untuk memberi arahan.', 'Hold a line to give a direction.');
  String get batalTandai => _('Batal tandai', 'Unmark');
  String get berikutnya => _('Berikutnya', 'Next');
  String keluaranAkhir(String a, String b) => _('Menampilkan $a terakhir dari $b.', 'Showing the last $a of $b.');
  String get tanpaKeluaran => _('Tidak ada keluaran', 'No output');
  String get masihJalan => _('Masih jalan', 'Still running');

  // --- subagent dan kerja latar ---
  String get yangJalan => _('Yang sedang jalan', 'What is running');
  String get subagent => 'Subagent';
  String get kerjaLatar => _('Kerja latar', 'Background work');
  String get mintaLaporan => _('Minta laporan sekarang', 'Ask for a report now');
  String subagentIsi(String profil, int alat, String kredit) => _('${profil == 'read' ? 'membaca' : 'mengubah'} · $alat alat · $kredit kredit', '${profil == 'read' ? 'reading' : 'changing'} · $alat tools · $kredit credits');
  String get menungguGiliran => _('menunggu giliran', 'waiting for a slot');
  String get ditungguAgent => _('Ditunggu agent utama', 'The main agent is waiting for these');
  String get diLatarMenyusul => _('Di latar, laporannya menyusul', 'In the background, reports come later');
  String get terputusMati => _('Terputus saat server mati', 'Cut off when the server stopped');
  String terputusDi(int n) => n == 0 ? _('Belum sempat mulai', 'Had not started yet') : _('Tersimpan sampai langkah ke-$n', 'Saved up to step $n');
  String get subagentSelesai => _('Sudah selesai', 'Finished');
  String subagentMelapor(int n) => n == 1 ? _('Subagent melapor', 'A subagent reported') : _('$n subagent melapor', '$n subagents reported');
  String get kirimKeSubagent => _('Kirim pesan ke subagent', 'Message the subagent');
  String get tugasSusulan => _('Tugas susulan', 'Follow-up task');
  String get sampaiSubagent => _('Sampai ke subagent', 'The subagent got it');
  String get belumDibacaSubagent => _('Dibaca sebelum langkah berikutnya', 'Read before its next step');
  String get dariAgentUtama => _('Dari agent utama', 'From the main agent');
  String get lanjutkanSubagent => _('Lanjutkan', 'Continue');
  String get aturSubagent => _('Atur subagent', 'Manage subagents');
  String get subagentSub => _('Buatan sendiri, dengan peran dan batasnya', 'Your own, with a role and limits');
  String get subagentBaru => _('Subagent baru', 'New subagent');
  String asalSubagent(String dari, String folder) => switch (dari) { 'mine' => _('Buatanmu, di semua proyek', 'Yours, in every project'), 'folder' => _('Dari folder $folder', 'From the folder $folder'), _ => _('Bawaan', 'Built in') };
  String modelSubagent(String m) => switch (m) { 'chat' => _('Ikut chat', 'Same as chat'), 'hemat' => _('Hemat', 'Saver'), 'pintar' => _('Pintar', 'Smart'), _ => m };
  String modelSubagentKet(String m) => switch (m) {
        'chat' => _('Model yang sedang dipakai chatnya.', 'The model the chat is using.'),
        'hemat' => _('Termurah yang sanggup.', 'The cheapest one that can.'),
        'pintar' => _('Dipilih Router Pintar menurut tugasnya.', 'Picked by the Smart Router for each task.'),
        _ => _('Selalu model ini. Kalau sedang tidak bisa dipakai, model chatnya yang bekerja.', 'Always this model. When it is not available, the chat model does the work.'),
      };
  String bolehSubagent(bool ubah) => ubah ? _('Mengubah berkas', 'Change files') : _('Hanya baca', 'Read only');
  String nPerintahSaja(int n) => _('$n perintah saja', '$n ${n == 1 ? 'command' : 'commands'} only');
  String hanyaDi(String x) => _('hanya di $x', 'only in $x');
  String get namaSubagent => _('Nama', 'Name');
  String get namaSubagentContoh => _('Misalnya Penerjemah', 'For example Translator');
  String get kapanDipakai => _('Kapan dipakai', 'When to use it');
  String get kapanDipakaiContoh => _('Misalnya menerjemahkan teks app ke bahasa Inggris', 'For example translating the app text into English');
  String get arahanSubagent => _('Arahan', 'Instructions');
  String get arahanSubagentContoh => _('Cara kerjanya, dan apa yang harus dilaporkan', 'How it works, and what it should report');
  String get bolehApa => _('Boleh', 'Allowed');
  String get perintahSubagent => _('Perintah yang diizinkan', 'Allowed commands');
  String get perintahSubagentKet => _('Satu per baris, selain perintah yang hanya membaca. Setiap perintah tetap mengikuti izin chat.', 'One per line, besides commands that only read. Every command still follows the chat permissions.');
  String perintahKosong(bool ubah) => ubah ? _('Semua, mengikuti izin chat', 'All, following the chat permissions') : _('Hanya yang membaca', 'Only commands that read');
  String get berkasSubagent => _('Berkas yang boleh diubah', 'Files it may change');
  String get berkasSubagentKet => _('Satu folder atau berkas per baris, dihitung dari folder proyek. Misalnya docs atau src/lib.', 'One folder or file per line, counted from the project folder. For example docs or src/lib.');
  String get berkasSubagentKosong => _('Semua di folder proyek', 'Everything in the project folder');
  String get batasSubagent => _('Batas kredit dan menit', 'Limit in credits and minutes');
  String get batasSubagentKet => _('Kosongkan untuk ikut setelan server.', 'Leave empty to follow the server settings.');
  String get kreditSatuan => _('kredit', 'credits');
  String get menitSatuan => _('menit', 'minutes');
  String get mempersempit => _('Subagent hanya bisa mempersempit izin chat, tidak pernah melonggarkannya.', 'A subagent can only narrow what the chat allows, never widen it.');
  String get dipakaiDi => _('Dipakai di', 'Used in');
  String get folderIniSaja => _('Folder ini saja', 'This folder only');
  String get tersimpanDiRepo => _('Tersimpan di repo, jadi ikut terbawa ke orang lain yang memakainya.', 'Saved in the repo, so others who use it get it too.');
  String get beriTugas => _('Beri tugas', 'Give a task');
  String tugasUntuk(String x) => _('Tugas untuk $x', 'Task for $x');
  String get subagentTidakLihat => _('Subagent tidak melihat isi chat ini, jadi jelaskan tugasnya dengan lengkap.', 'The subagent does not see this chat, so explain the task fully.');
  String get tulisTugas => _('Tulis tugasnya', 'Write the task');
  String get periksaPerubahan => _('Periksa perubahan sekarang', 'Check the changes now');
  String get periksaPerubahanKet => _('Yang diperiksa adalah perubahan yang belum di-commit. Atau tulis apa yang harus diperiksa.', 'It checks the uncommitted changes. Or write what it should check.');
  String get subagentBelumDisetujui => _('Folder ini membawa subagent yang belum kamu setujui', 'This folder brings subagents you have not approved');
  String get subagentBelumDisetujuiKet => _('Kamu akan ditanya saat memulai chat baru di folder ini.', 'You will be asked when you start a new chat in this folder.');
  String get subagentFolderDitolak => _('Subagent dari folder ini tidak dipakai', 'The subagents from this folder are not used');
  String get subagentFolderDitolakKet => _('Foldernya tidak kamu percaya.', 'You did not trust the folder.');
  String berkasTidakDipakai(String x) => _('$x.md tidak dipakai', '$x.md is not used');
  String get kalahNama => _('Tidak dipakai, namanya sama dengan buatanmu', 'Not used, one of yours has the same name');
  String get hapusSubagent => _('Hapus subagent', 'Delete subagent');
  String hapusSubagentTanya(String x) => _('Hapus $x?', 'Delete $x?');
  String get hapusSubagentIsi => _('Percakapan lamanya masih bisa dibaca, tetapi tidak bisa dilanjutkan.', 'Its earlier conversations stay readable, but cannot be continued.');
  String subagentDisimpan(String x) => _('$x disimpan', '$x saved');
  String subagentDihapus(String x) => _('$x dihapus', '$x deleted');
  String get mintaLaporanSingkat => _('Minta laporan', 'Ask for a report');
  String get tidakAdaJalan => _('Tidak ada yang sedang jalan', 'Nothing is running');
  String berhentiKode(int? k) => k == null ? _('berhenti', 'stopped') : _('berhenti, kode $k', 'stopped, code $k');
  String cipLatar(int n) => _('$n di latar', '$n in background');

  // --- tinjau ---
  String berkasDari(int a, int b) => _('Berkas $a dari $b', 'File $a of $b');
  String get sudahBerikut => _('Sudah, berikutnya', 'Done, next');
  String get sudahSelesai => _('Sudah, selesai', 'Done, finish');
  String barisSama(int n) => _('$n baris sama', '$n ${n == 1 ? 'line' : 'lines'} unchanged');
  String get tanpaPerubahan => _('Tidak ada perubahan yang bisa ditinjau', 'No changes to review');
  String get berkasBiner => _('Berkas ini bukan teks, jadi isinya tidak ditampilkan.', 'This file is not text, so its content is not shown.');
  String get berubahLagi => _('Berubah lagi setelah agent selesai', 'Changed again after the agent finished');
  String get berkasBaru => _('baru', 'new');
  String get berkasDihapus => _('dihapus', 'deleted');
  String belumDitinjau(int n, int belum) => belum == 0 ? _('$n berkas, semua sudah ditinjau', '$n files, all reviewed') : _('$n berkas, $belum belum ditinjau', '$n files, $belum not reviewed');

  String arahanBaris(int? n) => n == null ? _('Arahan untuk baris ini', 'Direction for this line') : _('Arahan untuk baris $n', 'Direction for line $n');
  String get arahanIsi => _('Apa yang harus diubah di sini?', 'What should change here?');
  String get arahanTerkirim => _('Arahan dikirim ke agent', 'Direction sent to the agent');
  String get aTambah => _('ditambah', 'added');
  String get aKurang => _('dihapus', 'removed');

  // --- mengurus chat ---
  String get gantiNama => _('Ganti nama', 'Rename');
  String get namaChat => _('Nama chat', 'Chat name');
  String get simpan => _('Simpan', 'Save');
  String get forkChat => _('Fork ke chat baru', 'Fork to a new chat');
  String get ringkasChat => _('Ringkas chat', 'Summarize the chat');
  String get belumRingkas => _('Belum bisa diringkas. Mungkin isinya masih terlalu pendek.', 'It cannot be summarized yet. It may still be too short.');
  String get muatUlang => _('Muat ulang chat', 'Reload the chat');
  String get muatUlangIsi => _('Ambil lagi isinya dari server', 'Fetch its content from the server again');
  String get dimuatUlang => _('Chat dimuat ulang', 'Chat reloaded');
  String get arsipkan => _('Arsipkan', 'Archive');
  String get keluarArsip => _('Keluarkan dari arsip', 'Unarchive');
  String get diarsipkan => _('Diarsipkan. Ada di Cari, bagian Arsip', 'Archived. Find it in Search, under Archive');
  String get dariArsip => _('Kembali ke daftar chat', 'Back in the chat list');
  String get hapusChat => _('Hapus chat', 'Delete chat');
  String get hapusTanya => _('Hapus chat ini?', 'Delete this chat?');
  String hapusIsi(String judul) => _('“$judul” hilang untuk selamanya, juga dari server dan terminal. Berkas yang sudah diubah agent tidak ikut berubah.', '“$judul” is gone for good, on the server and in the terminal too. Files the agent changed stay as they are.');
  String get chatTerhapus => _('Chat dihapus', 'Chat deleted');
  String get hentikanDulu => _('Hentikan agent dulu', 'Stop the agent first');
  String get tutupTerminal => _('Tutup di terminal dulu', 'Close it in the terminal first');
  String get cariChat => _('Cari chat', 'Search chats');
  String get cariChatIsi => _('Cari judul atau folder', 'Search title or folder');
  String get semuaFolder => _('Semua folder', 'All folders');
  String get arsip => _('Arsip', 'Archive');
  String get arsipKosong => _('Belum ada yang diarsipkan', 'Nothing archived yet');
  String get tidakKetemu => _('Tidak ada chat yang cocok', 'No matching chats');
  String get cariPutus => _('Sinyal putus. Yang tampil hanya chat yang tersimpan di HP ini.', 'No connection. Only chats stored on this phone are shown.');

  /// Kelompok chat yang sudah selesai, menurut harinya.
  String hariSelesai(int hari) => switch (hari) { 0 => selesai, 1 => _('Kemarin', 'Yesterday'), 2 => _('Seminggu terakhir', 'Past week'), _ => _('Lebih lama', 'Older') };

  // --- diagram ---
  String get diagram => _('Diagram', 'Diagram');
  String get lihatDiagram => _('Lihat diagramnya', 'Show the diagram');
  String get lihatKode => _('Lihat kodenya', 'Show the code');
  String get ketukPenuh => _('Ketuk untuk melihat semuanya', 'Tap to see all of it');
  String get bukaPenuh => _('buka penuh', 'open full screen');

  // --- lebih dari satu server ---
  String get server => _('Server', 'Servers');
  String get tambahServer => _('Tambah server', 'Add a server');
  String get tambahServerSub => _('Pindai kode dari griphub hp di server itu', 'Scan the code from griphub hp on that server');
  String tambahServerTanya(String n) => _('Tambah server $n?', 'Add the server $n?');
  String tambahServerIsi(String alamat) => _('HP ini akan menghubungi $alamat. Lanjutkan hanya kalau kodenya dari servermu sendiri. Server yang sekarang tetap tersambung.', 'This phone will contact $alamat. Continue only if the code came from your own server. Your current server stays connected.');
  String serverTercabut(String n) => _('HP ini dicabut dari $n', 'This phone was removed from $n');
  String get keServerLain => _('Ke server lain', 'Go to another server');
  String diServerLain(int n) => _('$n menunggu di server lain', '$n waiting on another server');

  // --- versi, pintasan, dan widget ---
  String get yangBaru => _('Yang baru', 'What’s new');
  String get terpasang => _('terpasang', 'installed');
  String versiTersedia(String v) => _('Versi $v tersedia', 'Version $v is available');
  String versiTerpasang(String v) => _('Versi $v terpasang', 'Version $v installed');
  String get lihatYangBaru => _('Lihat yang baru', 'See what’s new');
  String get periksaVersi => _('Periksa versi baru', 'Check for new versions');
  String get periksaVersiIsi => _('Sehari sekali ke GitHub, tanpa mengirim data app', 'Once a day at GitHub, sending no app data');
  String get periksaSekarang => _('Periksa sekarang', 'Check now');
  String get periksaGagal => _('Belum bisa memeriksa. Coba lagi nanti.', 'Could not check. Try again later.');
  String get sudahTerbaru => _('Ini sudah versi terbaru', 'This is the latest version');
  String get bukaUnduhan => _('Buka halaman unduhan', 'Open the download page');
  String get tanpaCatatan => _('Tidak ada catatan untuk versi ini.', 'No notes for this version.');
  String get widget => _('Widget', 'Widgets');
  String get widgetIsi => _('Sembilan widget untuk layar utama HP', 'Nine widgets for your phone’s home screen');
  String get warnaWidget => _('Warna widget', 'Widget colors');
  String get warnaHp => _('Ikut warna HP', 'Match the phone');
  String get warnaHpIsi => _('Berlaku di Android 12 ke atas. Warna kuning, hijau, dan merah tetap sama.', 'Works on Android 12 and later. Yellow, green, and red stay the same.');
  String get pasang => _('Pasang', 'Add');
  String pasangNama(String x) => _('Pasang $x', 'Add $x');
  String aturNama(String x) => _('Atur $x', 'Set up $x');
  String terpasangN(int n) => _('$n terpasang', '$n added');
  String get widgetDariHp => _('Layar utama HP ini tidak menerima widget dari app. Tekan lama layar utama, pilih Widget, lalu cari GripHub Code.', 'This phone’s home screen does not accept widgets from apps. Long-press the home screen, choose Widgets, then find GripHub Code.');
  String papanNama(String x) => switch (x) {
        'chat' => _('Chat aktif', 'Active chats'),
        'izin' => _('Izin menunggu', 'Waiting for permission'),
        'tulis' => _('Tulis cepat', 'Quick message'),
        'pantau' => _('Pantau satu chat', 'Follow one chat'),
        'nempel' => 'Nempel',
        'aktivitas' => aktivitas,
        'kredit' => _('Kredit dan batas', 'Credits and limit'),
        'server' => _('Server', 'Servers'),
        _ => _('Pintasan proyek', 'Project shortcuts'),
      };
  String papanIsi(String x) => switch (x) {
        'chat' => _('menunggu dan jalan · 4×2', 'waiting and running · 4×2'),
        'izin' => _('tolak dari layar utama · 4×2', 'deny from the home screen · 4×2'),
        'tulis' => _('langsung ke satu proyek · 4×1', 'straight to one project · 4×1'),
        'pantau' => _('langkah dan kredit · 4×2', 'steps and credits · 4×2'),
        'nempel' => _('keadaan agent · 1×1', 'how the agent is doing · 1×1'),
        'aktivitas' => _('kotak per hari · 4×2', 'one square per day · 4×2'),
        'kredit' => _('sisa dan hari ini · 2×2', 'left and today · 2×2'),
        'server' => _('tersambung atau putus · 4×2', 'connected or not · 4×2'),
        _ => _('chat baru di folder · 2×2', 'new chat in a folder · 2×2'),
      };
  String get pilihProyekSering => _('Yang paling sering dipakai', 'The ones used most');
  String get pilihProyekSeringIsi => _('Berganti sendiri mengikuti kebiasaanmu', 'Changes by itself as you work');
  String get dipakaiHariIni => _('dipakai hari ini', 'used today');
  String dipakaiTerakhir(String x) => _('terakhir $x', 'last used $x');
  String get belumAdaChat => _('Belum ada chat', 'No chats yet');
  String get tawarWidget => _('Taruh di layar utama?', 'Put it on your home screen?');
  String get tawarWidgetIsi => _('Lihat agent yang menunggumu tanpa membuka app. Widget lain ada di Pengaturan.', 'See which agent is waiting without opening the app. More widgets are in Settings.');
  String get nanti => _('Nanti', 'Later');
  String get papanBelum => _('Belum tersambung ke server', 'Not connected to a server');
  String papanMenunggu(int n) => _('$n menunggumu', '$n waiting for you');
  String get papanTenang => _('Tidak ada yang bekerja', 'Nothing at work');

  // Kalimat di widget. `{n}` dan `{x}` diisi Android, karena waktunya terus berjalan setelah app ditutup.
  String get papanBelumIsi => _('Buka GripHub Code sekali untuk mengisinya.', 'Open GripHub Code once to fill it.');
  String get papanMenungguN => _('{n} menunggu', '{n} waiting');
  String get papanJalanN => _('{n} jalan', '{n} running');
  String get papanTenangSaja => _('Tenang', 'All quiet');
  String get papanDtk => _('{n} dtk', '{n} s');
  String get papanMnt => _('{n} mnt', '{n} min');
  String get papanJam => _('{n} j', '{n} h');
  String get papanHari => _('{n} hari', '{n} d');
  String get papanLalu => _('diperbarui {x} lalu', 'updated {x} ago');
  String get papanPada => _('diperbarui {x}', 'updated {x}');
  String get papanMemperbarui => _('memperbarui…', 'refreshing…');
  String get papanPerbarui => _('Perbarui', 'Refresh');
  String get papanLama => _('Isi lama', 'Old');
  String get papanPutus => _('Putus', 'Offline');
  String get papanTerakhir => _('terakhir {x}', 'last {x}');
  String get papanTadiMenunggu => _('tadi menunggu', 'was waiting');
  String get papanTadiJalan => _('tadi jalan', 'was running');
  String get papanAntre => _('antre', 'queued');
  String get papanMenungguIzin => _('Menunggu izinmu', 'Waiting for you');
  String get papanBaru => _('Chat baru', 'New chat');
  String get papanTersembunyi => _('Judul chat disembunyikan', 'Chat titles are hidden');
  String get papanNMenunggu => _('{n} chat menunggumu', '{n} waiting for you');
  String get papanNJalan => _('{n} chat sedang jalan', '{n} at work');
  String get papanBelumChat => _('Belum ada chat', 'No chats yet');
  String get papanBelumChatIsi => _('Tekan + untuk memulai yang pertama.', 'Tap + to start the first one.');
  String get papanSudahDitolak => _('Sudah ditolak', 'Denied');
  String get papanMenolak => _('Menolak…', 'Denying…');
  String get papanBerikutnya => _('Izin berikutnya muncul sebentar lagi', 'The next one shows up shortly');
  String get papanLanjutTanpa => _('Agent lanjut tanpa perintah ini.', 'The agent goes on without it.');
  String get papanBukaChat => _('Buka chat', 'Open chat');
  String get papanServerPutus => _('Server tidak tersambung', 'Server not connected');
  String get papanPutusIzin => _('Izin belum bisa dijawab. Terakhir tersambung {x}.', 'Can’t answer yet. Last connected {x}.');
  String get papanBukaApp => _('Buka app', 'Open the app');
  String get papanTakMenunggu => _('Tidak ada yang menunggu', 'Nothing is waiting');
  String get papanTakMenungguIsi => _('Kalau agent minta izin, permintaannya muncul di sini.', 'When an agent needs permission, it shows up here.');
  String get papanNIzin => _('{n} izin menunggu', '{n} waiting for permission');
  String get papanIzinRahasia => _('Isinya hanya tampil di app, setelah kuncinya dibuka.', 'Only shown in the app, once unlocked.');
  String get papanBukaKunci => _('Buka kunci', 'Unlock');
  String get papanMungkinDijawab => _('Mungkin sudah dijawab', 'May be answered already');
  String get papanPeriksa => _('Periksa di app', 'Check in the app');
  String get papanLainnya => _('dan {n} lainnya', 'and {n} more');
  String get papanMintaIzin => _('Minta izin', 'Permission');
  String get papanLihat => _('Lihat', 'View');
  String get papanMenungguLama => _('menunggu {x}', 'waiting {x}');
  String get papanLihatIzinkan => _('Lihat & izinkan', 'View & allow');
  String get papanTolak => _('Tolak', 'Deny');
  String papanDi(String x) => _('di $x', 'in $x');
  String get papanPilihProyek => _('Ketuk untuk memilih proyek', 'Tap to choose a project');
  String get papanPilihProyekPendek => _('Pilih proyek', 'Choose project');
  String get papanTulis => _('Tulis pesan', 'Write a message');
  String get papanPilihChat => _('Pilih chat', 'Choose a chat');
  String get papanPilihChatIsi => _('Pilih chat untuk dipantau di sini.', 'Choose a chat to follow here.');
  String get papanChatDihapus => _('Chat ini sudah dihapus', 'This chat was deleted');
  String get papanSatuDipantau => _('Satu chat dipantau', 'Following one chat');
  String get papanPantauRahasia => _('Judul dan langkah disembunyikan', 'Title and steps are hidden');
  String get papanSedangJalan => _('Sedang jalan', 'Running');
  String get papanSelesai => _('selesai', 'done');
  String get papanGagal => _('gagal', 'failed');
  String get papanTinjau => _('Tinjau', 'Review');
  String get papanTetapBekerja => _('Agent tetap bekerja di server. Hasilnya muncul lagi begitu tersambung.', 'The agent keeps working on the server. Results return once connected.');
  String get papanLangkahTerakhir => _('Terakhir: {x}', 'Last: {x}');
  String get papanAktivitasBelum => _('Perlu griphub 0.7.0 di server.', 'Needs griphub 0.7.0 on the server.');
  String get papanAktivitasKosong => _('Terisi setiap hari kamu bekerja dengan agent.', 'Fills up each day you work with the agent.');
  String get papanTanpaKredit => _('Tanpa kredit', 'No credits');
  String get papanTanpaKreditIsi => _('Endpoint khusus tidak memakai kredit GripHub.', 'A custom endpoint does not use GripHub credits.');
  String get papanSaldoBelum => _('Saldo belum diketahui', 'Balance not known yet');
  String get papanBatasHabis => _('Batas hari ini habis', 'Daily limit reached');
  String get papanBesok => _('Lanjut lagi besok', 'Back tomorrow');
  String papanDariBatas(String n) => _('dari batas $n', 'of the $n limit');
  String papanBatas(String n) => _('batas $n', 'limit $n');
  String papanPersen(int p, String n) => _('$p% dari batas $n', '$p% of the $n limit');
  String papanTersambung(int n, int dari) => _('$n dari $dari tersambung', '$n of $dari connected');
  String get papanProyekRahasia => _('Proyek disembunyikan', 'Projects are hidden');
  String get papanProyekRahasiaIsi => _('Nama folder hanya tampil di app, setelah kuncinya dibuka.', 'Folder names only show in the app, once unlocked.');
  String get papanBelumProyek => _('Belum ada proyek', 'No projects yet');
  String get papanBelumProyekIsi => _('Folder yang kamu pakai untuk chat muncul di sini.', 'Folders you use for chats show up here.');

  // --- pemisah, tempelan, dan memilih banyak ---
  String get baruSejak => _('Baru', 'New');
  String hariTanda(int ms, DateTime kini) {
    final k = kapan(ms, kini);
    return k == jam(DateTime.fromMillisecondsSinceEpoch(ms)) ? _('Hari ini', 'Today') : k;
  }

  String get kePesanLalu => _('Ke pesanmu sebelumnya', 'To your previous message');
  String tempelan(int baris) => _('Tempelan · $baris baris', baris == 1 ? 'Pasted · 1 line' : 'Pasted · $baris lines');
  String get lihatIsi => _('Lihat isinya', 'View it');
  String get tempelanKolom => _('Masukkan ke kolom tulis', 'Put it in the text box');
  String get tempelanKolomIsi => _('Supaya bisa diubah', 'So you can edit it');
  String get pilihBeberapa => _('Pilih beberapa', 'Select several');
  String dipilih(int n) => _('$n dipilih', '$n selected');
  String get centangSemua => _('Semua', 'All');
  String get kosongkanPilihan => _('Kosongkan', 'None');
  String diarsipkanBanyak(int n) => _('$n chat diarsipkan', n == 1 ? '1 chat archived' : '$n chats archived');
  String dihapusBanyak(int n) => _('$n chat dihapus', n == 1 ? '1 chat deleted' : '$n chats deleted');
  String hapusBanyakTanya(int n) => _('Hapus $n chat?', n == 1 ? 'Delete 1 chat?' : 'Delete $n chats?');
  String get hapusBanyakIsi => _('Isinya hilang dari server dan semua perangkat, dan tidak bisa dikembalikan. Berkas di foldernya tidak berubah.', 'They are removed from the server and every device, and cannot be restored. Files in their folders do not change.');
  String get detailLangkah => _('Detail langkah', 'Step detail');
  String rincianNama(String? x) => switch (x) { 'ringkas' => _('Ringkas', 'Brief'), 'lengkap' => _('Lengkap', 'Full'), _ => _('Sedang', 'Medium') };
  String rincianIsi(String? x) => switch (x) {
        'ringkas' => _('Hanya langkah yang sedang dikerjakan, tanpa pikiran dan keluarannya', 'Only the current step, without its thoughts or output'),
        'lengkap' => _('Semua langkah, pikiran, dan keluaran terbuka', 'Every step, thought, and output open'),
        _ => _('Dilipat setelah selesai', 'Folded once finished'),
      };

  // --- menu ---
  String get tinjauPerubahan => _('Tinjau perubahan', 'Review changes');
  String get subagentLatar => _('Subagent dan kerja latar', 'Subagents and background work');
  String get modelBerpikir => _('Model dan berpikir', 'Model and thinking');
  String get modeIzin => _('Kapan agent bertanya', 'When the agent asks');
  String konteks(int n) => _('Konteks terisi $n%', 'Context $n% full');

  // --- model dan kredit ---
  String get kreditJudul => _('Kredit', 'Credits');
  String get kreditTersisa => _('kredit tersisa', 'credits left');
  String hariIni(String n) => _('Hari ini $n', 'Today $n');
  String batasHarian(String n) => _('batas harian $n', 'daily limit $n');
  String get tanpaBatas => _('tanpa batas harian', 'no daily limit');
  String get untukChat => _('Untuk chat ini', 'For this chat');
  String get untukBaru => _('Untuk chat baru', 'For new chats');
  /// Tarif model, bukan biaya satu pesan.
  String get angkaTarif => _('Angka di kanan: kredit per 1 juta token.', 'Numbers on the right: credits per 1M tokens.');
  String get tarif => _('Tarif', 'Price');
  String tarifIsi(String n) => _('$n kredit per 1 juta token', '$n credits per 1M tokens');
  String get palingSedikit => _('Paling sedikit', 'Minimum');
  String palingSedikitIsi(String n) => _('$n kredit per permintaan', '$n credits per request');
  String get belumTahu => _('belum diketahui', 'unknown');
  String get konteksModel => _('Konteks', 'Context');
  String konteksSingkat(String n) => _('konteks $n', '$n context');
  String get jawabanModel => _('Jawaban maks', 'Longest answer');
  String get bacaGambar => _('Baca gambar', 'Reads images');
  String get alatModel => _('Pakai alat', 'Uses tools');
  String get cariWeb => _('Cari web', 'Web search');
  String get keadaanModel => _('Keadaan', 'State');
  String get claudeMahal => _('Router bisa menghitung token model Claude jauh lebih banyak dari yang dikirim. Pantau biayanya.', 'The router can count far more tokens for Claude models than were sent. Watch the cost.');
  String get favorit => _('Favorit', 'Favorites');
  String get jadikanFavorit => _('Jadikan favorit', 'Add to favorites');
  String get lepasFavorit => _('Lepas favorit', 'Remove favorite');
  String get modelTerakhir => _('Terakhir dipakai', 'Recently used');
  String get modelTakKetemu => _('Tidak ada model yang cocok', 'No matching models');
  String get semuaModel => _('Semua model', 'All models');
  String get sedangMati => _('Sedang mati', 'Down right now');
  String modelMatiTanya(String m) => _('$m sedang mati', '$m is down');
  String get modelMatiIsi => _('Menurut router, model ini sedang tidak menjawab. Pesanmu kemungkinan gagal sampai modelnya hidup lagi.', 'The router says this model is not answering. Your message will probably fail until it is back.');
  String get tetapPakai => _('Tetap pakai', 'Use anyway');
  String get pakaiModel => _('Pakai model ini', 'Use this model');
  String get termurah => _('Termurah', 'Cheapest');
  String get tercepat => _('Tercepat', 'Fastest');
  String get terpopuler => _('Terpopuler', 'Most popular');
  String get konteksTerbesar => _('Konteks terbesar', 'Largest context');
  String rincian(String m) => _('Rincian $m', 'Details of $m');
  String get paketKredit => _('Paket kredit', 'Credit packs');
  String paketSisa(String n) => _('$n kredit', '$n credits');
  String hangus(String tgl) => _('hangus $tgl', 'expires $tgl');
  String get tidakHangus => _('tidak hangus', 'never expires');
  String get tingkatAkun => _('Tingkat akun', 'Account tier');
  String get batasHarianJudul => _('Batas harian', 'Daily limit');
  String batasHarianIsi(String n) => _('$n kredit per hari, untuk semua chat di server ini', '$n credits a day, for every chat on this server');
  String get remBoros => _('Tanya saat giliran boros', 'Ask when a turn gets costly');
  String get remBorosNyala => _('Agent berhenti dan bertanya kalau satu giliran jauh lebih mahal dari biasanya.', 'The agent stops and asks when one turn costs far more than usual.');
  String get remBorosMati => _('Mati. Yang masih menghentikan hanya batas kredit chat dan batas harian.', 'Off. Only the chat limit and the daily limit still stop it.');
  String get batasHarianMati => _('Mati. Pemakaian per hari tidak dibatasi.', 'Off. Daily use is not limited.');
  String get batasPetunjuk => _('Kredit per hari, misalnya 5', 'Credits a day, such as 5');
  String get batasChatJudul => _('Batas chat ini', 'Limit for this chat');
  String batasChatIsi(String n) => _('Agent bertanya di 90% dan berhenti di $n kredit', 'The agent asks at 90% and stops at $n credits');
  String get batasChatMati => _('Tanpa batas', 'No limit');
  String get batasChatPetunjuk => _('Kredit untuk chat ini, misalnya 20', 'Credits for this chat, such as 20');
  String get batasChatTersimpan => _('Batas chat diganti', 'Chat limit changed');
  String get batasNaik => _('Menaikkan atau mematikan batas perlu kunci layar HP.', 'Raising the limit or turning it off needs your screen lock.');
  String get matikanBatas => _('Matikan batas', 'Turn off the limit');
  String get batasTersimpan => _('Batas harian diganti', 'Daily limit changed');
  String get seberapaDalam => _('Seberapa dalam berpikir', 'How deep to think');
  String tingkat(String t) => switch (t) {
        'off' => _('Mati', 'Off'),
        'low' => _('Rendah', 'Low'),
        'medium' => _('Sedang', 'Medium'),
        'high' => _('Tinggi', 'High'),
        _ => _('Maks', 'Max'),
      };
  String get bisaGambar => _('gambar', 'images');
  String get bisaBerpikir => _('berpikir', 'thinking');
  String get modelBerlaku => _('Berlaku di giliran berikutnya', 'Applies from the next turn');
  String get cariModel => _('Cari model', 'Search models');
  String get saldoTakTahu => _('Saldo belum diketahui', 'Balance not known yet');

  // --- pengaturan ---
  String get pengaturan => _('Pengaturan', 'Settings');
  String get perangkat => _('Perangkat', 'Devices');
  String get app => 'App';
  String get hpIni => _('HP ini', 'This phone');
  String get tersambungSekarang => _('Tersambung sekarang', 'Connected now');
  String terakhir(String w) => _('Terakhir $w', 'Last $w');
  String get belumPernah => _('Belum pernah tersambung', 'Never connected');
  String get cabut => _('Cabut', 'Remove');
  String cabutTanya(String n) => _('Cabut $n?', 'Remove $n?');
  String get cabutTanyaIsi => _('Perangkat itu langsung terputus dan harus disambungkan ulang dengan kode baru.', 'That device is disconnected right away and needs a new code to connect again.');
  String get cabutIniIsi => _('HP ini terputus, lalu simpanan chat dan kuncinya dihapus.', 'This phone is disconnected, then its stored chats and key are deleted.');
  String get tambahPerangkat => _('Tambah perangkat', 'Add a device');
  String get tambahIsi => _('Pindai kode ini dari GripHub Code di HP lain. Berlaku 10 menit.', 'Scan this code from GripHub Code on the other phone. Valid for 10 minutes.');
  String get salinTautan => _('Salin tautannya', 'Copy the link');
  String mauMasuk(String n) => _('$n mau disambungkan', '$n wants to connect');
  String get mauMasukIsi => _('Setujui hanya kalau keempat katanya sama dengan yang tampil di HP itu.', 'Approve only if all four words match the ones on that phone.');
  String get setujui => _('Sama, setujui', 'They match, approve');
  String get tema => _('Tema', 'Theme');
  String temaNama(String t) => switch (t) { 'gelap' => _('Gelap', 'Dark'), 'terang' => _('Terang', 'Light'), _ => _('Mengikuti HP', 'Follow the phone') };
  String get bahasa => _('Bahasa', 'Language');
  String get suasana => _('Ikon ikut suasana', 'Mood icon');
  String get suasanaIkuti => _('Ikuti suasana', 'Follow along');
  String get suasanaIsi => _('Nempel di ikon berubah menurut kapan kamu terakhir bekerja.', 'Nempel on the icon changes with how long ago you last worked.');
  String get suasanaRupa => _('Rupanya', 'The looks');
  String suasanaNama(Suasana x) => switch (x) { Suasana.semangat => _('Semangat', 'Lively'), Suasana.lesu => _('Lesu', 'Droopy'), Suasana.ngantuk => _('Ngantuk', 'Sleepy'), Suasana.pingsan => _('Pingsan', 'Passed out') };
  String suasanaKapan(Suasana x) => switch (x) {
        Suasana.semangat => _('Ada giliran hari ini', 'A turn finished today'),
        Suasana.lesu => _('Giliran terakhir kemarin', 'Last turn was yesterday'),
        Suasana.ngantuk => _('2 sampai 6 hari lalu', '2 to 6 days ago'),
        Suasana.pingsan => _('7 hari lalu atau lebih', '7 days ago or more'),
      };
  String get suasanaKini => _('Sekarang', 'Now');
  String get suasanaMati => _('Selama ini mati, ikonnya selalu Semangat. Ketuk salah satu untuk melihat contohnya di atas.', 'While this is off, the icon is always Lively. Tap one to preview it above.');
  String get suasanaNyala => _('Ikon berganti beberapa menit setelah kamu keluar dari app, bukan saat app terbuka.', 'The icon changes a few minutes after you leave the app, never while it is open.');
  String get bahasaIkut => _('Mengikuti HP', 'Follow the phone');
  String get kurangiGerak => _('Kurangi gerak', 'Reduce motion');
  String get kurangiGerakIsi => _('Perpindahan menjadi pudar singkat', 'Transitions become short fades');
  String serverIsi(String versi, int n) => _('griphub $versi · $n chat jalan', 'griphub $versi · $n ${n == 1 ? 'chat' : 'chats'} running');
  String versiApp(String v) => _('Versi app $v', 'App version $v');
  String get catatanGalat => _('Catatan galat', 'Error notes');
  String catatanGalatSub(int n) => _('$n catatan, hanya di HP ini', '$n ${n == 1 ? 'note' : 'notes'}, on this phone only');
  String get catatanGalatIsi => _('Kesalahan app yang terjadi di HP ini. Tidak ada yang dikirim sendiri. Periksa isinya sebelum kamu bagikan.', 'App errors that happened on this phone. Nothing is sent by itself. Check the contents before you share them.');
  String get gagalTampil => _('Bagian ini gagal ditampilkan.', 'This part could not be shown.');
  String get lisensi => _('Lisensi', 'Licenses');

  // --- angka dan waktu ---
  String angka(num n, [int desimal = 2]) {
    final kecil = n != 0 && n.abs() < 1 && desimal == 2 && n.abs() < 0.095;
    var s = n.toStringAsFixed(n.abs() >= 100 ? 0 : (kecil && n.abs() < 0.0095 ? 3 : desimal));
    if (s.contains('.')) s = s.replaceFirst(RegExp(r'\.?0+$'), '');
    if (s == '-0') s = '0';
    final [bulat, ...sisa] = s.split('.');
    final ribuan = bulat.replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]}${id ? '.' : ','}');
    return sisa.isEmpty ? ribuan : '$ribuan${id ? ',' : '.'}${sisa.first}';
  }

  String token(num n) => n >= 999500 ? '${angka(n / 1e6, 1)}${_('jt', 'M')}' : (n >= 1000 ? '${(n / 1000).round()}k' : '${n.round()}');

  /// Kecepatan menulis: bulat mulai 100, satu desimal di bawahnya. Sama dengan di CLI.
  String kecepatan(({int token, int ms}) x) {
    final n = x.token * 1000 / x.ms;
    return '${n >= 99.95 ? angka(n, 0) : (n < .1 ? .1 : n).toStringAsFixed(1).replaceFirst('.', id ? ',' : '.')} tok/s';
  }

  /// Singkat untuk sisi kanan baris: `41 dtk`, `2 mnt`, `1 j`.
  String lama(int ms) {
    final s = (ms / 1000).round().clamp(0, 1 << 40);
    if (s < 60) return _('$s dtk', '$s s');
    final m = s ~/ 60;
    return m < 60 ? _('$m mnt', '$m min') : _('${m ~/ 60} j${m % 60 == 0 ? '' : ' ${m % 60} mnt'}', '${m ~/ 60} h${m % 60 == 0 ? '' : ' ${m % 60} min'}');
  }

  /// Berjalan terus: `2.14` di Indonesia, `2:14` di Inggris.
  String hitungan(int ms) {
    final s = (ms / 1000).floor().clamp(0, 1 << 40);
    if (s < 60) return _('$s dtk', '$s s');
    final p = id ? '.' : ':';
    final (j, m, d) = (s ~/ 3600, s ~/ 60 % 60, '${s % 60}'.padLeft(2, '0'));
    return j > 0 ? '$j$p${'$m'.padLeft(2, '0')}$p$d' : '$m$p$d';
  }

  String jam(DateTime w) => '${'${w.hour}'.padLeft(2, '0')}${id ? '.' : ':'}${'${w.minute}'.padLeft(2, '0')}';
  static const _bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  static const _month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /// `19.40` untuk hari ini, lalu `Kemarin`, lalu `21 Des`.
  String kapan(int ms, DateTime kini) {
    final w = DateTime.fromMillisecondsSinceEpoch(ms);
    final hari = DateTime(kini.year, kini.month, kini.day).difference(DateTime(w.year, w.month, w.day)).inHours;
    if (hari <= 0) return jam(w);
    if (hari < 36) return _('Kemarin', 'Yesterday');
    return '${w.day} ${(id ? _bulan : _month)[w.month - 1]}${w.year == kini.year ? '' : ' ${w.year}'}';
  }

  String tanggal(DateTime w, DateTime kini) => '${w.day} ${(id ? _bulan : _month)[w.month - 1]}${w.year == kini.year ? '' : ' ${w.year}'}';

  String kapanLengkap(int ms, DateTime kini) {
    final w = DateTime.fromMillisecondsSinceEpoch(ms);
    final k = kapan(ms, kini);
    return k == jam(w) ? _('hari ini, $k', 'today, $k') : '${k.toLowerCase() == _('kemarin', 'yesterday') ? k.toLowerCase() : k}, ${jam(w)}';
  }

  String ukuran(int b) => b < 1024 ? '$b B' : (b < 1024 * 1024 ? '${(b / 1024).round()} KB' : '${angka(b / 1024 / 1024, 1)} MB');

  // --- pesan terjadwal. Semua waktunya WIB, di mana pun HP ini berada. ---
  static const _hariId = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  static const _hariEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  String namaHari(int i) => (id ? _hariId : _hariEn)[i];
  String hariSingkat(int i) => namaHari(i).substring(0, 3);
  String jamWib(int ms) => jam(wib(ms));
  String jamTulis(String x) => id ? x.replaceAll(':', '.') : x;

  /// `Hari ini`, `Besok`, atau `Rab 30 Des`.
  String hariJadwal(int ms, int kini) {
    final x = wib(ms), k = wib(kini);
    return switch (DateTime.utc(x.year, x.month, x.day).difference(DateTime.utc(k.year, k.month, k.day)).inDays) {
      0 => _('Hari ini', 'Today'),
      1 => _('Besok', 'Tomorrow'),
      _ => '${hariSingkat(x.weekday % 7)} ${tanggal(x, k)}',
    };
  }

  /// `besok 07.00` di tengah kalimat.
  String padaJadwal(int ms, int kini) {
    final h = hariJadwal(ms, kini), dekat = const {'Hari ini', 'Besok', 'Today', 'Tomorrow'}.contains(h);
    return '${dekat ? h.toLowerCase() : h} ${jamWib(ms)}';
  }

  String waktuJadwal(WaktuJadwal x, int kini) => switch (x.jenis) {
        'daily' => _('Setiap hari ${jamTulis(x.jam!)}', 'Every day ${jamTulis(x.jam!)}'),
        'workdays' => _('Hari kerja ${jamTulis(x.jam!)}', 'Workdays ${jamTulis(x.jam!)}'),
        'weekly' => _('Setiap ${namaHari(x.hari!)} ${jamTulis(x.jam!)}', 'Every ${namaHari(x.hari!)} ${jamTulis(x.jam!)}'),
        'every' => ['${tiapJadwal(x.tiap!)}${x.mulai == null ? '' : ' ${antaraJadwal(x)}'}', if (x.banyakHari case final h?) _('hanya ${daftarHari(h)}', 'only ${daftarHari(h)}')].join(', '),
        'days' => () {
            final pukul = x.banyakJam!.map(jamTulis).join(', '), h = x.banyakHari!;
            return h.length == 7 ? _('Setiap hari $pukul', 'Every day $pukul') : _('Setiap ${daftarHari(h)} $pukul', 'Every ${daftarHari(h)} $pukul');
          }(),
        _ => _('Sekali, ${padaJadwal(x.at!, kini)}', 'Once, ${padaJadwal(x.at!, kini)}'),
      };

  /// Senin lebih dulu, seperti di pilihannya.
  String daftarHari(List<int> h) => [for (final i in const [1, 2, 3, 4, 5, 6, 0]) if (h.contains(i)) hariSingkat(i)].join(', ');
  String lamaSelang(int menit) => [if (menit >= 60) _('${menit ~/ 60} jam', menit ~/ 60 == 1 ? '1 hour' : '${menit ~/ 60} hours'), if (menit % 60 > 0) _('${menit % 60} menit', '${menit % 60} minutes')].join(' ');
  String tiapJadwal(int menit) => _('Setiap ${lamaSelang(menit)}', 'Every ${lamaSelang(menit)}');
  String antaraJadwal(WaktuJadwal x) => _('dari ${jamTulis(x.mulai!)} sampai ${jamTulis(x.sampai!)}', 'from ${jamTulis(x.mulai!)} to ${jamTulis(x.sampai!)}');
  String get jadwalNama => _('Otomasi', 'Automations');
  String get jadwalSub => _('Pesan yang dikirim server pada waktunya', 'Messages the server sends on time');
  String get jadwalChatSub => _('Kirim pesan ke chat ini nanti, atau secara rutin', 'Send a message to this chat later, or on a routine');
  String get jadwalKosong => _('Belum ada otomasi. Otomasi dijalankan server, jadi tetap jalan walau HP ini mati.', 'No automations yet. The server runs them, so they run even when this phone is off.');
  String get jadwalKosongChat => _('Belum ada otomasi untuk chat ini. Otomasi dijalankan server, jadi tetap jalan walau HP ini mati.', 'No automations for this chat yet. The server runs them, so they run even when this phone is off.');
  String get jadwalBaru => _('Otomasi baru', 'New automation');
  String get jadwalUbah => _('Ubah otomasi', 'Edit automation');
  String get kirimNanti => _('Kirim nanti', 'Send later');
  String get kirimNantiPetunjuk => _('tahan untuk kirim nanti', 'hold to send later');
  String kirimNantiIsi(String batas) => _('Agent berhenti setelah $batas. Yang perlu izin menunggu jawabanmu.', 'The agent stops after $batas. Anything that needs permission waits for you.');
  String cepatJadwal(String x) => switch (x) {
        'sejam' => _('1 jam lagi', 'In 1 hour'),
        'malam' => _('Nanti malam', 'Tonight'),
        'pagi' => _('Besok pagi', 'Tomorrow morning'),
        _ => _('Setelah batas harian pulih', 'After the daily limit resets'),
      };
  String get waktuLain => _('Waktu lain atau rutin', 'Another time or a routine');
  String get waktuLainSub => _('Tanggal, jam, batas, dan izinnya', 'Date, time, limit, and permissions');
  String lihatJadwal(int n) => _('Lihat $n otomasi chat ini', 'See ${n == 1 ? 'the automation' : 'the $n automations'} for this chat');
  String get jadwalTanpaGambar => _('Lampiran belum bisa dijadwalkan. Lepas dulu, atau kirim sekarang.', 'Attachments cannot be scheduled yet. Remove them first, or send now.');
  String jadwalTersimpan(String pada) => _('Dijadwalkan $pada', 'Scheduled for $pada');
  String jadwalTersimpanRutin(String kapan) => _('Dijadwalkan. $kapan', 'Scheduled. $kapan');
  String jadwalBerikut(String pada) => _('Berikutnya $pada', 'Next $pada');
  String jadwalDiam(String x) => switch (x) {
        'failed' => _('Dijeda setelah 3 kali gagal', 'Paused after 3 failures'),
        'chat' => _('Dijeda, chatnya sudah dihapus', 'Paused, its chat was deleted'),
        'changed' => _('Dijeda, skrip yang dijalankannya berubah', 'Paused, the script it runs has changed'),
        'done' => _('Selesai', 'Done'),
        _ => _('Dijeda', 'Paused'),
      };
  String jadwalTunggu(String x) => x == 'terminal' ? _('Menunggu chatnya ditutup di terminal', 'Waiting for the chat to close in the terminal') : _('Menunggu chat lain di folder ini selesai', 'Waiting for another chat in this folder');
  String hasilJadwal(String x) => switch (x) {
        'running' => _('sedang jalan', 'running'),
        'ok' => _('berhasil', 'succeeded'),
        'failed' => _('gagal', 'failed'),
        'limit' => _('batasnya tercapai', 'reached its limit'),
        'stopped' => _('dihentikan', 'stopped'),
        'cut' => _('terputus', 'interrupted'),
        'skipped' => _('dilewati', 'skipped'),
        'checking' => _('menjalankan perintahnya', 'running its command'),
        'quiet' => _('dicek', 'checked'),
        _ => x,
      };
  String jadwalTerakhir(String hasil, String pada) => _('Terakhir $hasil, $pada', 'Last run $hasil, $pada');
  String chatBaruDi(String folder) => _('Chat baru di $folder', 'New chat in $folder');
  String keChat(String judul) => _('Ke chat $judul', 'To chat $judul');
  String batasJadwal(DaftarJadwal d, num kredit, int menit) => d.khusus ? _('$menit menit', '$menit minutes') : _('${angka(kredit)} kredit', '${angka(kredit)} credits');
  String get jadwalPesan => _('Pesan', 'Message');
  String get jadwalPesanPetunjuk => _('Misalnya: jalankan semua tes dan perbaiki yang gagal', 'For example: run all tests and fix what fails');
  String get jadwalWaktu => _('Waktu, WIB', 'Time, in Jakarta time');
  String get dikerjakanOleh => _('Dikerjakan oleh', 'Done by');
  String get agentUtama => _('Agent utama', 'Main agent');
  String get agentUtamaIsi => _('Bekerja sendiri, dan boleh memanggil subagent.', 'Works by itself, and may call subagents.');
  String get olehSubagentIsi => _('Agent utama hanya menyerahkan tugasnya dan merangkum hasilnya. Batas subagent ini tetap berlaku.', 'The main agent only hands over the task and sums up the result. This subagent keeps its own limits.');
  String oleh(String nama) => _('Dikerjakan $nama', 'Done by $nama');
  String agentTiada(String id) => _('Subagent $id sudah tidak ada', 'Subagent $id no longer exists');
  String get agentTiadaIsi => _('Otomasi ini akan gagal sampai kamu memilih yang lain.', 'This automation will fail until you pick another one.');
  String ulangJadwal(String x) => switch (x) { 'every' => _('Selang', 'Interval'), 'days' => _('Pilih hari', 'Choose days'), 'once' => _('Sekali', 'Once'), 'daily' => _('Setiap hari', 'Every day'), 'workdays' => _('Hari kerja', 'Workdays'), _ => _('Setiap minggu', 'Every week') };
  String get jadwalJam => _('Jam, misalnya 02.00', 'Time, for example 02:00');
  String get jadwalJamSalah => _('Tulis jamnya, misalnya 02.00', 'Write a time, for example 02:00');
  String get jadwalJamBanyak => _('Satu jam atau lebih, misalnya 08.00, 20.00', 'One or more times, for example 08:00, 20:00');
  String get jadwalJamBanyakSalah => _('Tulis jamnya, dipisah koma. Misalnya 08.00, 20.00', 'Write the times, separated by commas. For example 08:00, 20:00');
  String get jadwalAntaraSalah => _('Tulis dua jam yang berbeda, misalnya 08.00 dan 22.00', 'Write two different times, for example 08:00 and 22:00');
  String get pilihHariDulu => _('Pilih paling sedikit satu hari', 'Choose at least one day');
  String get sepanjangHari => _('Sepanjang hari', 'All day');
  String get antaraJam => _('Hanya di antara dua jam', 'Only between two times');
  String kaliSehari(int n) => _('$n kali sehari', n == 1 ? 'once a day' : '$n times a day');
  String get jadwalLewat => _('Waktu ini sudah lewat', 'This time has passed');
  String jadwalBatas(bool khusus) => khusus ? _('Batas lama kerja, dalam menit', 'Working time limit, in minutes') : _('Batas kredit sekali jalan', 'Credit limit per run');
  String get jadwalBatasIsi => _('Tidak ada yang menunggui otomasi ini, jadi agent berhenti begitu batasnya tercapai.', 'Nobody watches this automation, so the agent stops as soon as it reaches the limit.');
  String get jadwalBatasSalah => _('Tulis angka lebih dari nol', 'Write a number above zero');
  String get jadwalIzin => _('Izin', 'Permissions');
  String izinJadwal(String x) => switch (x) { 'read' => _('Hanya baca dan tes', 'Read and test only'), 'bypass' => 'Bypass', _ => _('Tanya', 'Ask') };
  String izinJadwalIsi(String x) => switch (x) {
        'read' => _('Mengubah berkas pun butuh izin', 'Even changing files needs permission'),
        'bypass' => _('Tidak pernah bertanya, hanya untuk otomasi ini', 'Never asks, for this automation only'),
        _ => _('Yang berisiko tetap butuh izin', 'Risky steps still need permission'),
      };
  String get bypassJadwal => _('Ini berlaku setiap kali otomasi ini jalan, dan tidak ada yang menungguinya. Yang membatasinya hanya batas otomasi ini.', 'This applies every time this automation runs, and nobody is watching it. Only this automation\'s limit holds it back.');
  String get jadwalIzinkan => _('Perintah yang diizinkan', 'Allowed commands');
  String get jadwalIzinkanKosong => _('Tidak ada tambahan', 'None added');
  String get jadwalIzinkanIsi => _('Satu perintah per baris, hanya untuk otomasi ini. Misalnya npm test atau git push origin main.', 'One command per line, for this automation only. For example npm test or git push origin main.');
  String get jadwalTujuan => _('Dikirim ke', 'Sent to');
  String get chatBaruSetiap => _('Chat baru', 'New chat');
  String get jadwalLain => _('Lainnya', 'Other');
  String get jadwalCabang => _('Cabang sendiri', 'Own branch');
  String get jadwalCabangIsi => _('Dikerjakan di cabang jadwal/nama-tanggal, kalau foldernya tidak punya perubahan yang belum di-commit', 'Works on a branch named jadwal/name-date, when the folder has no uncommitted changes');
  String get jadwalJawab => _('Kalau agent bertanya', 'When the agent asks');
  String jadwalJawabIsi(int? menit) => menit == null ? _('Tunggu jawabanku', 'Wait for me') : _('Pakai yang disarankan setelah $menit menit', 'Use the recommended option after $menit minutes');
  String get jadwalTelat => _('Kalau server mati saat waktunya tiba', 'When the server was off at that time');
  String jadwalTelatIsi(bool susul) => susul ? _('Jalankan sekali begitu server hidup', 'Run once as soon as the server is up') : _('Lewati, tunggu waktu berikutnya', 'Skip it and wait for the next time');
  String get jadwalkan => _('Jadwalkan', 'Schedule');
  String get jadwalHapus => _('Hapus otomasi', 'Delete automation');
  String get jadwalHapusTanya => _('Hapus otomasi ini?', 'Delete this automation?');
  String get jadwalHapusIsi => _('Chat dan hasil yang sudah ada tidak ikut terhapus.', 'Its chats and results stay.');
  String get jadwalDihapus => _('Otomasi dihapus', 'Automation deleted');
  String get bukaHasil => _('Buka chat hasilnya', 'Open the resulting chat');
  String jadwalSakelar(String nama) => _('Otomasi $nama', 'Automation $nama');
  String dikirimTerjadwal(String jam) => _('Otomasi · $jam', 'Automation · $jam');
  String get dijawabOtomatis => _('Dijawab otomatis dengan pilihan yang disarankan', 'Answered automatically with the recommended option');

  // --- otomasi: rincian, riwayat, dan yang butuh izin ---
  String get perluKamu => _('Perlu kamu', 'Needs you');
  String get otomasiAktif => _('Aktif', 'Active');
  String get otomasiHenti => _('Berhenti', 'Stopped');
  String get otomasiHilang => _('Otomasi ini sudah dihapus.', 'This automation was deleted.');
  String nKredit(num n) => _('${angka(n)} kredit', '${angka(n)} credits');
  String kreditHariIni(num n) => _('${angka(n)} kredit hari ini', '${angka(n)} credits today');
  String kreditDari(num n, num batas) => _('${angka(n)} dari ${angka(batas)} kredit hari ini', '${angka(n)} of ${angka(batas)} credits today');
  String kreditSekali(num n) => _('${angka(n)} kredit sekali jalan', '${angka(n)} credits per run');
  String kreditSekaliSehari(num n, num sehari) => _('${angka(n)} kredit sekali jalan, ${angka(sehari)} sehari', '${angka(n)} credits per run, ${angka(sehari)} a day');
  String menitSekali(int n) => _('$n menit sekali jalan', '$n minutes per run');
  String kaliBekerja(int n) => _('$n kali bekerja', 'Worked $n ${n == 1 ? 'time' : 'times'}');
  String kaliHariIni(int n) => _('$n kali bekerja hari ini', 'Worked $n ${n == 1 ? 'time' : 'times'} today');
  String menungguSejak(String pada) => _('Menunggu jawabanmu sejak $pada', 'Waiting for you since $pada');
  String tungguSampai(int ms) => _('sampai ${jamWib(ms)} WIB', 'until ${jamWib(ms)} Jakarta time');
  String menungguSampai(int ms) => _('Menunggu sampai ${jamWib(ms)} WIB. Lewat dari itu, langkah ini dilewati.', 'Waiting until ${jamWib(ms)} Jakarta time. After that, this step is skipped.');
  String get langkahDilewati => _('Butuh izin dan kamu tidak ada, jadi dilewati', 'Needed permission while you were away, so it was skipped');
  String nDitolak(int n) => _('$n langkah ditolak', '$n ${n == 1 ? 'step' : 'steps'} refused');
  String izinkanPerintah(String x) => _('Izinkan $x', 'Allow $x');
  String izinDitambah(String x) => _('$x diizinkan mulai jalan berikutnya', '$x is allowed from the next run');
  String get riwayat => _('Riwayat, 20 terakhir', 'History, last 20');
  String get riwayatKosong => _('Belum pernah jalan', 'Has not run yet');
  String get dilewatiMati => _('Server mati saat waktunya tiba', 'The server was off at that time');
  String get dijalankanSendiri => _('dijalankan sendiri', 'run by hand');
  String get jalankanSekarang => _('Jalankan sekarang', 'Run now');
  String get dijalankanSekarang => _('Dijalankan. Waktu berikutnya tidak bergeser', 'Running now. The next time does not move');
  String get batasSehari => _('Batas kredit sehari', 'Credit limit per day');
  String get tanpaBatasSehari => _('Tanpa batas', 'No limit');
  String get batasSehariIsi => _('Untuk semua jalannya dalam sehari. Begitu tercapai, otomasi ini istirahat sampai besok.', 'For all its runs in one day. Once reached, this automation rests until tomorrow.');
  String get bilaButuh => _('Bila butuh izin dan kamu tidak ada', 'When it needs permission and you are away');
  String butuhIzin(bool tunggu) => tunggu ? _('Tunggu jawabanku', 'Wait for me') : _('Tolak langkah itu dan lanjutkan', 'Refuse that step and go on');
  String butuhIzinIsi(bool tunggu) => tunggu ? _('Paling lama 12 jam, tanpa menahan otomasi lain', 'At most 12 hours, without holding up other automations') : _('Sisanya tetap selesai, yang ditolak dilaporkan', 'The rest still gets done, and what was refused is reported');
  String bilaButuhIzin(bool tunggu) => tunggu ? _('Bila butuh izin: tunggu jawabanku', 'If it needs permission: wait for me') : _('Bila butuh izin: tolak dan lanjutkan', 'If it needs permission: refuse and go on');

  /// Untuk ujung baris riwayat: jamnya saja hari ini, selain itu tanggalnya juga.
  String padaRiwayat(int ms, int kini) => hariJadwal(ms, kini) == _('Hari ini', 'Today') ? jamWib(ms) : '${tanggal(wib(ms), wib(kini))} ${jamWib(ms)}';

  // --- otomasi: perintah yang dijalankan server sendiri ---
  String get yangDikerjakan => _('Yang dikerjakan', 'What it does');
  String jenisOtomasi(bool perintah) => perintah ? _('Perintah saja', 'Command only') : _('Pesan ke agent', 'Message to the agent');
  String get perintahSajaIsi => _('Tanpa agent dan tanpa kredit. Hasilnya tersimpan di riwayat.', 'No agent and no credits. The result is kept in the history.');
  String get perintahPetunjuk => _('Misalnya: npm audit', 'For example: npm audit');
  String get syaratPetunjuk => _('Misalnya: npm test', 'For example: npm test');
  String get dijalankanDi => _('Dijalankan di', 'Runs in');
  String get hanyaBila => _('Hanya bila', 'Only when');
  String syarat(String x) => switch (x) { 'failed' => _('Perintah ini gagal', 'This command fails'), 'ok' => _('Perintah ini berhasil', 'This command succeeds'), 'changed' => _('Keluarannya berubah', 'Its output changes'), _ => _('Selalu jalan', 'Always run') };
  String? syaratIsi(String x) => switch (x) {
        'failed' => _('Misalnya tesnya gagal', 'For example when tests fail'),
        'ok' => _('Misalnya ada pembaruan yang ditemukan', 'For example when it finds an update'),
        'changed' => _('Dibanding pengecekan sebelumnya', 'Compared with the previous check'),
        _ => _('Agent bangun setiap waktunya tiba', 'The agent wakes up every time'),
      };
  String get syaratKet => _('Dicek server tanpa model, jadi tidak memakai kredit. Keluarannya ikut dibaca agent.', 'The server checks this without a model, so it uses no credits. The agent also reads the output.');
  String get syaratBypass => _('Keluaran perintahnya ikut dibaca agent. Dengan Bypass, tulisan di dalamnya bisa mengarahkan langkah agent tanpa kamu ditanya.', 'The agent reads the command output. With Bypass, text inside it could steer the agent without you being asked.');
  String get kabariAku => _('Kabari aku', 'Tell me');
  String kabariBila(String x) => switch (x) { 'failed' => _('Hanya bila gagal', 'Only when it fails'), 'changed' => _('Bila keluarannya berubah', 'When its output changes'), _ => _('Setiap kali selesai', 'Every time it finishes') };

  /// `Hanya bila perintah ini gagal`, di atas perintahnya.
  String syaratJudul(String x) => switch (x) { 'failed' => _('Hanya bila perintah ini gagal', 'Only when this command fails'), 'ok' => _('Hanya bila perintah ini berhasil', 'Only when this command succeeds'), _ => _('Hanya bila keluaran perintah ini berubah', 'Only when the output of this command changes') };
  String syaratBaris(String x, String perintah) => switch (x) { 'failed' => _('Hanya bila $perintah gagal', 'Only when $perintah fails'), 'ok' => _('Hanya bila $perintah berhasil', 'Only when $perintah succeeds'), _ => _('Hanya bila keluaran $perintah berubah', 'Only when the output of $perintah changes') };
  String kabarBaris(String x) => switch (x) { 'failed' => _('Dikabari bila gagal', 'Tells you when it fails'), 'changed' => _('Dikabari bila keluarannya berubah', 'Tells you when its output changes'), _ => _('Dikabari setiap selesai', 'Tells you every time') };
  String get sekaliDisetujui => _('Disetujui sekali, lalu jalan sendiri', 'Approved once, then runs on its own');
  String get izinkanOtomatis => _('Izinkan jalan otomatis?', 'Allow it to run on its own?');
  String izinkanOtomatisIsi(String folder, String kapan) => _('Di folder $folder, ${kapan[0].toLowerCase()}${kapan.substring(1)}, paling lama 1 jam sekali jalan.', 'In the folder $folder, ${kapan[0].toLowerCase()}${kapan.substring(1)}, for at most 1 hour each time.');
  String get izinkanOtomatisKet => _('Kalau perintah atau skripnya berubah, kamu ditanya lagi.', 'If the command or its script changes, you are asked again.');
  String get setujuiPerintah => _('Setujui', 'Approve');
  String get setujuiLagi => _('Setujui lagi', 'Approve again');
  String get skripBerubah => _('Skrip yang dijalankannya berubah', 'The script it runs has changed');
  String get skripBerubahIsi => _('Otomasi ini berhenti sampai kamu setujui lagi. Periksa dulu perubahannya kalau bukan kamu yang membuatnya.', 'This automation stays stopped until you approve it again. Check the change first if you did not make it.');
  String get disetujuiLagi => _('Disetujui, otomasinya jalan lagi', 'Approved, the automation is running again');
  String get sehariWajib => _('Wajib untuk selang, karena jalannya berkali-kali. Begitu tercapai, otomasi ini istirahat sampai besok.', 'Required for an interval, because it runs many times. Once reached, this automation rests until tomorrow.');
  String kaliDicek(int n) => _('$n kali dicek tanpa membangunkan agent', 'Checked $n ${n == 1 ? 'time' : 'times'} without waking the agent');
  String nPerintahJalan(int n) => _('$n kali menjalankan perintah saja', 'Ran a command alone $n ${n == 1 ? 'time' : 'times'}');

  /// Baris riwayat yang tidak membangunkan agent, menurut syaratnya.
  String sepi(String bila) => switch (bila) { 'failed' => _('perintahnya berhasil', 'the command succeeded'), 'ok' => _('perintahnya belum berhasil', 'the command did not succeed yet'), 'changed' => _('keluarannya sama', 'the output was the same'), _ => _('dicek', 'checked') };
  String kaliHasil(int n, String hasil) => _('$n kali $hasil', '$n times $hasil');
  String get agentTidur => _('Agent tidak dibangunkan', 'The agent was not woken');

  /// Dua saat di hari WIB yang sama.
  bool sehariSama(int a, int b) => wib(a).day == wib(b).day && (a - b).abs() < 24 * 3600000;
  String kodeKeluar(int n) => _('kode $n', 'code $n');
  String get keluaranPerintah => _('Keluaran perintahnya', 'Command output');
  String perintahSelesai(bool gagal) => gagal ? _('Perintah otomasi gagal', 'An automation command failed') : _('Perintah otomasi selesai', 'An automation command finished');

  // --- pengingat ---
  /// Hari dan jam WIB dari sesuatu yang sudah lewat: `hari ini 14.05`, `kemarin 21.10`, `Sab 26 Des 09.00`.
  String saatWibLalu(int ms, int kini) {
    final x = wib(ms), k = wib(kini);
    if (DateTime.utc(k.year, k.month, k.day).difference(DateTime.utc(x.year, x.month, x.day)).inDays == 1) return '${_('kemarin', 'yesterday')} ${jamWib(ms)}';
    return padaJadwal(ms, kini);
  }

  String sejakPukul(int ms, int kini) => _('Sejak ${saatWibLalu(ms, kini)}', 'Since ${saatWibLalu(ms, kini)}');
  String seharusnya(String pada) => _('Seharusnya $pada', 'Was due $pada');
  String menurutData(String pada) => _('menurut data $pada', 'as of $pada');
  String kreditSebanyak(num n) => _('${angka(n)} kredit', '${angka(n)} credits');
  String get punyaPengingat => _('GripHub Code punya pengingat', 'GripHub Code has a reminder');
  String get ingatBuka => _('Buka', 'Open');
  String get ingatBukaChat => _('Buka chat', 'Open chat');
  String get ingatLanjutkan => _('Lanjutkan', 'Continue');
  String get ingatTinjauAksi => _('Tinjau', 'Review');
  String get ingatLihatKredit => _('Lihat kredit', 'See credits');
  String get ingatLihatAktivitas => _('Lihat aktivitas', 'See activity');
  String get ingatLihatVersi => _('Lihat', 'View');
  String get ingatPilihModel => _('Pilih model', 'Choose model');
  String get ingatCaraServer => _('Cara memperbaikinya', 'How to fix it');
  String get ingatCaraCadangan => _('Cara backup', 'How to back up');
  String get tundaSejam => _('Tunda 1 jam', 'Snooze 1 hour');
  String get janganIngatkan => _('Jangan ingatkan ini lagi', 'Stop these reminders');
  String get ingatIzin => _('Agent masih menunggu jawabanmu', 'The agent is still waiting for you');
  String ingatPukul(String jam) => _('Pengingat pukul $jam', 'Reminder for $jam');
  String ingatJadwal(String nama, String jam) => _('Jadwal "$nama" mulai pukul $jam', 'Schedule "$nama" starts at $jam');
  String ingatJadwalLuput(String nama, {required bool dilewati}) => dilewati ? _('Jadwal "$nama" dilewati', 'Schedule "$nama" was skipped') : _('Jadwal "$nama" gagal dijalankan', 'Schedule "$nama" could not run');
  String ingatMcpMacet(String nama) => _('Server MCP tidak menjawab di "$nama"', 'An MCP server did not answer in "$nama"');
  String ingatJadwalIsi(bool khusus, PesanTerjadwal x) => [khusus ? _('sampai ${x.menit} menit', 'up to ${x.menit} minutes') : _('sampai ${angka(x.kredit)} kredit', 'up to ${angka(x.kredit)} credits'), if (x.izin == 'bypass') _('tanpa bertanya', 'without asking')].join(', ');
  String jenisKunci(String k) => switch (k) {
        'private_key' => _('kunci privat', 'private key'),
        'github' => _('token GitHub', 'GitHub token'),
        'aws' => _('kunci AWS', 'AWS key'),
        'google' => _('kunci Google', 'Google key'),
        'slack' => _('token Slack', 'Slack token'),
        'npm' => _('token npm', 'npm token'),
        'api_key' => _('kunci API', 'API key'),
        'jwt' => _('token masuk (JWT)', 'sign-in token (JWT)'),
        'url_password' => _('kata sandi di alamat', 'password in an address'),
        _ => _('kunci atau kata sandi', 'key or password'),
      };
  String ingatKunci(String jenis) => _('Ganti $jenis yang pernah kamu tempel', 'Replace the $jenis you pasted');
  String ingatKunciIsi(String pada, String? judul, String proyek) => _('Ditempel $pada di ${judul == null ? 'satu chat di $proyek' : '"$judul"'}, jadi tersimpan di riwayatnya. Buat yang baru di penyedianya, lalu cabut yang lama.', 'Pasted $pada in ${judul == null ? 'a chat in $proyek' : '"$judul"'}, so it is stored in that history. Create a new one at its provider, then revoke the old one.');
  String ingatTinjau(int n, String proyek) => _('$n berkas di $proyek belum di-commit', '$n ${n == 1 ? 'file' : 'files'} in $proyek not committed yet');
  String ingatKuota(String? judul) => judul == null ? _('Kuota pulih. Lanjutkan kerjaanmu?', 'Quota is back. Continue your work?') : _('Kuota pulih. Lanjutkan $judul?', 'Quota is back. Continue $judul?');
  String ingatKuotaIsi(String pada) => _('berhenti $pada', 'stopped $pada');
  String ingatKredit(int n) => n < 1 ? _('Kredit hampir habis', 'Credits are almost gone') : _('Kredit tinggal untuk sekitar $n giliran', 'Credits left for about $n ${n == 1 ? 'turn' : 'turns'}');
  String ingatKreditIsi(num saldo, num rata) => _('Saldo ${angka(saldo)}, rata-rata ${angka(rata)} per giliran', 'Balance ${angka(saldo)}, about ${angka(rata)} per turn');
  String ingatBatas(int persen) => _('Batas harian sudah terpakai $persen%', '$persen% of the daily limit is used');
  String ingatBatasIsi(num pakai, num batas) => _('${angka(pakai)} dari ${angka(batas)} kredit. Mulai lagi pukul 00.00 WIB', '${angka(pakai)} of ${angka(batas)} credits. Starts over at 00:00 Jakarta time');
  String ingatLanjut(String? judul, String proyek) => _('Lanjutkan ${judul ?? 'kerjaan di $proyek'}?', 'Continue ${judul ?? 'your work in $proyek'}?');
  String ingatLanjutIsi(String pada) => _('Terakhir dikerjakan $pada', 'Last worked on $pada');
  String ingatRekap(int giliran, int berkas) => _('Minggu lalu: $giliran giliran, $berkas berkas diubah', 'Last week: $giliran ${giliran == 1 ? 'turn' : 'turns'}, $berkas ${berkas == 1 ? 'file' : 'files'} changed');
  String ingatRekapSisa(int n) => _('$n chat belum selesai', '$n ${n == 1 ? 'chat' : 'chats'} unfinished');
  String ingatSesi(int menit) => _('Sudah ${_lamaSesi(menit)}. Istirahat mata 5 menit?', '${_lamaSesi(menit)} already. Rest your eyes for 5 minutes?');
  String _lamaSesi(int menit) {
    final s = (menit / 30).round() / 2;
    return _('${angka(s)} jam', '${angka(s)} hours');
  }

  String get ingatSesiIsi => _('Kerjaanmu tidak ke mana-mana.', 'Your work is not going anywhere.');
  String get ingatTunggu => _('Agent masih jalan. Regangkan badan dulu', 'The agent is still working. Stretch a little');
  String get ingatTungguIsi => _('Nanti dikabari kalau selesai', 'You will be told when it is done');
  String get ingatMalam => _('Sudah lewat tengah malam', 'It is past midnight');
  String get ingatMalamIsi => _('Mau jadwalkan sisanya untuk besok pagi?', 'Schedule the rest for tomorrow morning?');
  String ingatPutus(String server, String pada) => _('$server tidak menjawab sejak $pada', '$server has not answered since $pada');
  String get ingatPutusIsi => _('Cek apakah server menyala dan tersambung ke internet.', 'Check that the server is on and connected to the internet.');
  String ingatDisk(String server, int persen) => _('Disk $server tinggal $persen%', '$server has $persen% disk space left');
  String ingatDiskIsi(int sisa) => _('Sisa ${ukuran(sisa)}. Kalau penuh, chat tidak bisa disimpan', '${ukuran(sisa)} left. When it is full, chats cannot be saved');
  String ingatMati(String server, int n) => _('griphub di $server mati $n kali dalam sehari', 'griphub on $server stopped $n times in a day');
  String ingatMatiIsi(String pada) => _('Terakhir $pada, dan sudah menyala lagi. Sebabnya ada di griphub server log.', 'Last $pada, and it is running again. The cause is in griphub server log.');
  String get ingatBelumCadangan => _('Chat di server belum pernah di-backup', 'The chats on the server have never been backed up');
  String ingatCadangan(int hari) => _('Backup terakhir $hari hari yang lalu', 'Last backup was $hari days ago');
  String ingatCadanganIsi(int n) => _('$n chat baru sejak itu. Jalankan griphub backup di server', '$n new ${n == 1 ? 'chat' : 'chats'} since. Run griphub backup on the server');
  String ingatVersi(String apa) => _('$apa tersedia', '$apa is available');
  String get ingatVersiServer => _('Perbarui dengan griphub update di server', 'Update with griphub update on the server');
  String get ingatVersiApp => _('Yang baru dan cara memasangnya ada di app', 'What is new and how to install it is in the app');
  String ingatBiaya(String model, int persen) => _('$model memakai $persen% kreditmu minggu ini', '$model used $persen% of your credits this week');
  String ingatBiayaIsi(String ganti, num kali) => _('$ganti setara menurut katalog, sekitar ${angka(kali, 1)} kali lebih murah', '$ganti is comparable in the catalog, about ${angka(kali, 1)} times cheaper');

  // --- pengaturan notifikasi dan pengingat ---
  String get kabarChat => _('Kabar dari chat', 'News from chats');
  String get kabarMatiIsi => _('pengingat juga tidak muncul, dan sambungan diputus saat app ditutup', 'reminders do not show either, and the connection ends when you leave the app');
  String get kabarDilarangIsi => _('Buka setelan notifikasi app ini di HP', 'Open the notification settings of this app');
  String get pengingat => _('Pengingat', 'Reminders');
  String get pengingatmu => _('Pengingat buatanmu', 'Your reminders');
  String pengingatmuIsi(int n) => n == 0 ? _('Buat sendiri, atau minta ke agent', 'Make one yourself, or ask the agent') : _('$n menunggu waktunya', '$n waiting');
  String get jamTenang => _('Jam tenang', 'Quiet hours');
  String jamTenangSub(String a, String b) => _('${jamTulis(a)} sampai ${jamTulis(b)} WIB', '${jamTulis(a)} to ${jamTulis(b)}, Jakarta time');
  String get jamTenangIsi => _('Pengingat yang jatuh di jam ini menunggu sampai jamnya selesai. Hanya izin dan pertanyaan dari kerjaan yang sedang jalan yang tetap muncul. Jam WIB.', 'Reminders due in these hours wait until they end. Only permissions and questions from running work still show. Jakarta time.');
  String get jamTenangSalah => _('Tulis dua jam yang berbeda, misalnya 22.00 dan 07.00', 'Write two different times, for example 22:00 and 07:00');
  String get dariJam => _('Dari', 'From');
  String get sampaiJam => _('Sampai', 'To');
  String get matikan => _('Matikan', 'Turn off');
  String kelompokIngat(KelompokIngat k) => switch (k) {
        KelompokIngat.kerja => _('Pengingat kerja', 'Work reminders'),
        KelompokIngat.jeda => _('Jeda sehat', 'Healthy breaks'),
        KelompokIngat.aman => _('Keamanan dan perawatan', 'Security and upkeep'),
        KelompokIngat.rekap => _('Rekap mingguan', 'Weekly recap'),
      };
  String get jedaIsi => _('Dari waktu giliranmu saja, paling banyak dua kali sehari. Tidak ada data kesehatan yang dikumpulkan.', 'Based only on when your turns ran, at most twice a day. No health data is collected.');
  String get pengingatAturan => _('Pengingat yang tidak mendesak muncul paling banyak satu kali sehari, dan tidak dalam 30 menit setelah kamu memakai app. Di setiap notifikasinya ada tombol untuk menunda dan mematikan jenis itu.', 'Reminders that are not urgent show at most once a day, and not within 30 minutes after you used the app. Every notification has buttons to snooze it and to turn that kind off.');
  String namaIngat(JenisIngat j) => switch (j) {
        JenisIngat.izin => _('Izin yang lama menunggu', 'Permissions left waiting'),
        JenisIngat.buatan => _('Pengingat buatanmu', 'Your reminders'),
        JenisIngat.jadwal => _('Otomasi besar akan mulai', 'Large automation about to start'),
        JenisIngat.kunci => _('Ganti kunci yang ditempel', 'Replace pasted keys'),
        JenisIngat.server => _('Masalah server', 'Server problems'),
        JenisIngat.kuota => _('Kuota pulih', 'Quota is back'),
        JenisIngat.kredit => _('Kredit menipis', 'Credits running low'),
        JenisIngat.tinjau => _('Belum di-commit', 'Not committed yet'),
        JenisIngat.rekap => _('Rekap Senin pagi', 'Monday morning recap'),
        JenisIngat.lanjut => _('Lanjutkan kerjaan terakhir', 'Continue your last work'),
        JenisIngat.cadangan => _('Backup chat', 'Chat backup'),
        JenisIngat.versi => _('Versi baru', 'New versions'),
        JenisIngat.biaya => _('Model yang lebih murah', 'Cheaper model'),
        JenisIngat.sesi => _('Sesi panjang', 'Long session'),
        JenisIngat.tunggu => _('Menunggu agent', 'Waiting for the agent'),
        JenisIngat.malam => _('Lewat tengah malam', 'Past midnight'),
      };
  String namaIngatIsi(JenisIngat j) => switch (j) {
        JenisIngat.izin => _('sekali, setelah 30 menit tidak dijawab', 'once, after 30 minutes without an answer'),
        JenisIngat.buatan => _('di waktu yang kamu pilih', 'at the time you chose'),
        JenisIngat.jadwal => _('10 menit sebelumnya, kalau batasnya dua kali bawaan atau jalan tanpa bertanya', '10 minutes ahead, when its limit is twice the default or it runs without asking'),
        JenisIngat.kunci => _('sehari setelah kamu menempel kunci atau kata sandi di chat', 'a day after you paste a key or password in a chat'),
        JenisIngat.server => _('disk hampir penuh, sering mati, atau tidak menjawab lebih dari sejam', 'disk almost full, stopping often, or not answering for over an hour'),
        JenisIngat.kuota => _('ada chat yang tadi berhenti karenanya', 'when a chat had stopped because of it'),
        JenisIngat.kredit => _('tinggal sekitar 5 giliran, atau batas harian 80%', 'about 5 turns left, or 80% of the daily limit'),
        JenisIngat.tinjau => _('perubahan agent sudah lebih dari sehari', 'changes by the agent older than a day'),
        JenisIngat.rekap => _('pukul 08.00 WIB: giliran, berkas, dan kredit', 'at 08:00 Jakarta time: turns, files, and credits'),
        JenisIngat.lanjut => _('sekali, setelah dua hari tanpa giliran', 'once, after two days without a turn'),
        JenisIngat.cadangan => _('30 hari tanpa backup, dan ada chat baru', '30 days without a backup, and there are new chats'),
        JenisIngat.versi => _('app atau griphub di server, sekali per versi', 'the app or griphub on the server, once per version'),
        JenisIngat.biaya => _('satu model memakan lebih dari separuh kreditmu, paling banyak sebulan sekali', 'one model uses more than half your credits, at most once a month'),
        JenisIngat.sesi => _('90 menit bekerja tanpa jeda 15 menit', '90 minutes of work without a 15-minute break'),
        JenisIngat.tunggu => _('agent sudah bekerja lebih dari 10 menit', 'the agent has worked for more than 10 minutes'),
        JenisIngat.malam => _('sekali per malam, dengan tombol untuk menjadwalkan sisanya', 'once a night, with a button to schedule the rest'),
      };
  String get pengingatKosong => _('Belum ada. Pengingat hanya menampilkan tulisanmu di waktunya, tanpa memulai agent dan tanpa kredit.', 'None yet. A reminder only shows your text at its time. It does not start the agent or use credits.');
  String get pengingatCara => _('Agent juga bisa membuatnya: minta saja di chat, lalu setujui kartunya.', 'The agent can make them too: just ask in a chat, then approve the card.');
  String get dibuatAgent => _('dibuat agent', 'made by the agent');
  String get pengingatBaru => _('Pengingat baru', 'New reminder');
  String get pengingatUbah => _('Ubah pengingat', 'Edit reminder');
  String get pengingatApa => _('Ingatkan aku', 'Remind me');
  String get pengingatApaPetunjuk => _('Misalnya: cek PR yang menunggu review', 'For example: check the PR waiting for review');
  String pengingatKeChat(String judul) => _('Membuka chat $judul saat ditekan', 'Opens the chat $judul when tapped');
  String get pengingatPasang => _('Pasang pengingat', 'Set reminder');
  String pengingatDipasang(String pada) => _('Akan diingatkan $pada', 'Will remind you $pada');
  String pengingatDitahan(String pada) => _('Itu di jam tenang, jadi muncul $pada', 'That is in quiet hours, so it shows $pada');
  String get pengingatHapus => _('Hapus pengingat', 'Delete reminder');
  String get pengingatDihapus => _('Pengingat dihapus', 'Reminder deleted');
  String get ingatkanAku => _('Ingatkan aku', 'Remind me');

  // --- pembaca layar ---
  String get aSelesai => _('selesai', 'done');
  String get aJalan => _('sedang jalan', 'running');
  String get aTanya => _('menunggu izinmu', 'waiting for your permission');
  String get aGagal => _('gagal', 'failed');
  String get aBelumDibaca => _('belum dibuka', 'not opened yet');
  String get aPesanmu => _('Pesanmu', 'Your message');
  String get aTutup => _('Tutup', 'Close');
}
