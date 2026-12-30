/// Notifikasi: kapan muncul, apa isinya, dan apa yang terjadi saat tombolnya ditekan. Kabarnya datang lewat sambungan ke
/// server sendiri, yang dijaga tetap hidup hanya selama ada chat yang bekerja. Tidak lewat Google atau pihak lain.
library;

import 'dart:async';
import 'dart:math';

import '../aplikasi.dart';
import '../bagian/barang.dart' show Berjalan;
import '../bahasa/teks.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../protokol/sidik.dart';
import '../sambungan/penghubung.dart' show FaseSambung;
import 'chat.dart';
import 'pulau.dart';
import 'server.dart';

/// `semua`: izin, selesai, dan gagal. `perlu`: hanya yang menunggu jawaban dan yang gagal. `mati`: tidak ada.
const tingkatKabar = ['semua', 'perlu', 'mati'];

class Pengabar {
  Pengabar(this.app);
  final Aplikasi app;

  /// Chat yang sedang tidak menghasilkan apa-apa tetapi menunggu jawaban masih dijaga selama ini.
  static Duration lamaMenunggu = const Duration(minutes: 10);

  /// Server yang tidak bisa dihubungi tidak dijaga selamanya.
  static Duration lamaPutus = const Duration(minutes: 15);

  String get tingkat => app.baca('kabar') ?? 'semua';

  /// Keadaan Hyper Island di HP ini (`Hp.pulau`), dan apakah pengguna memakainya.
  String pulauHp = 'tidak';
  bool get pulauNyala => app.baca('pulau') != 'mati';
  bool get _pulau => pulauNyala && pulauHp != 'tidak';

  /// Langkah agent berganti cepat; island diperbarui paling sering sekali dalam rentang ini, selama Nempel tampil.
  static Duration jedaPulau = const Duration(milliseconds: 1500);
  Timer? _tundaPulau;
  bool _baruDikirim = false;
  bool boleh = false;
  bool _belakang = false, _jaga = false;
  bool get menjaga => _jaga;
  final _semua = <Server>[];
  Server? _punya(String chat) => _semua.where((s) => s.baris.containsKey(chat)).firstOrNull;

  /// Keadaan terakhir setiap chat, untuk mengenali yang baru berubah.
  final _dulu = <String, String>{};

  /// Waktu entri terakhir yang sudah dikabarkan, menurut chatnya. Disimpan, karena hasil jadwal diperiksa app yang baru
  /// saja dihidupkan Android dan tidak tahu apa yang tampil sebelumnya.
  late final Map<String, int> _sudah = _catatan('kabar:sudah');

  /// Yang sama untuk hasil perintah otomasi, menurut id otomasinya.
  late final Map<String, int> _sudahPerintah = _catatan('kabar:otomasi');
  Map<String, int> _catatan(String apa) => {for (final x in (app.baca(apa) ?? '').split(' ')) if (x.split('=') case [final c, final w]) c: int.tryParse(w) ?? 0};

  /// Pesan terjadwal yang belum selesai ditanyakan lagi setelah selama ini, dan server yang tidak menjawab setelah itu.
  static const jedaJadwal = Duration(minutes: 10), jedaTakTerjawab = Duration(minutes: 30);

  /// Yang memakai selang ditanyakan paling sering sekali dalam rentang ini, supaya HP tidak dibangunkan tiap lima menit.
  static const jedaSelang = Duration(minutes: 30);
  int _terakhirDitanya = 0;

  /// Penanda notifikasi hasil perintah otomasi, di tempat id chat.
  static const _otomasi = 'otomasi:';
  int? _periksaPada;
  bool _takTerjawab = false;

  /// Notifikasi yang sedang tampil: `tanya`, `selesai`, atau `belum` untuk balasan yang tidak sampai.
  final _tampil = <String, String>{};
  Timer? _perpanjang, _tungguHabis, _putusHabis;
  bool _menungguHabis = false, _terputusLama = false;
  String _tulisanJaga = '';
  int _mengerjakan = 0;

  /// Yang sedang diurus saat tidak ada chat yang bekerja: mengirim jawaban, atau hanya mengambil keadaan terbaru.
  bool _menjawab = false;

  // --- server dan depan-belakang ---

  void pasang(Server s) {
    _semua.add(s);
    for (final b in s.baris.values) {
      _dulu[b.chat] = _tanda(b);
    }
    s.addListener(_berubah);
    unawaited(segarkanIzin());
    unawaited(app.hp.kabarAktif().then((l) {
      for (final c in l) {
        // Hasil perintah otomasi bukan milik satu chat: tetap tampil sampai digeser atau ditekan.
        if (c.startsWith(_otomasi)) continue;
        _tampil.putIfAbsent(c, () => 'lama');
      }
      _berubah();
    }).catchError((Object _) {}));
  }

  /// Server itu tidak ada lagi; tanpa [s], semuanya.
  void lepas([Server? s]) {
    for (final x in [if (s == null) ..._semua else s]) {
      x.removeListener(_berubah);
      _semua.remove(x);
      for (final c in x.baris.keys) {
        _dulu.remove(c);
        if (_tampil.containsKey(c)) _tutup(c);
      }
    }
    if (_semua.isNotEmpty) return _atur();
    _dulu.clear();
    for (final c in _tampil.keys.toList()) {
      _tutup(c);
    }
    _hentikan();
  }

  Future<void> segarkanIzin() async {
    try {
      pulauHp = await app.hp.pulau();
    } catch (_) {
      pulauHp = 'tidak';
    }
    try {
      boleh = await app.hp.kabarBoleh();
    } catch (_) {
      boleh = false;
    }
  }

  /// Dipanggil setelah pengguna menyuruh agent bekerja, saat gunanya jelas. Hanya sekali; sesudahnya lewat pengaturan.
  Future<void> tawarkan() async {
    if (tingkat == 'mati' || app.baca('kabar:tanya') != null) return;
    app.tulis('kabar:tanya', 'ya');
    try {
      boleh = await app.hp.kabarMinta();
    } catch (_) {
      // Tanpa izin, app tetap berjalan seperti biasa.
    }
  }

  /// Mengembalikan true kalau sambungannya dijaga, jadi tidak perlu diputus.
  bool keBelakang() {
    _belakang = true;
    _terakhirDitanya = Berjalan.kiniServer.millisecondsSinceEpoch;
    _menungguHabis = _terputusLama = false;
    _atur();
    for (final s in _semua) {
      s.istirahat = true;
    }
    return _jaga;
  }

  void keDepan() {
    _belakang = _takTerjawab = false;
    for (final s in _semua) {
      s.istirahat = false;
    }
    _hentikan();
    unawaited(segarkanIzin());
  }

  /// Chat ini sedang dilihat.
  void lihat(String chat) {
    if (_tampil.containsKey(chat)) _tutup(chat);
  }

  // --- menjaga sambungan ---

  static Iterable<BarisChat> _yang(Server s, Set<String> k) => s.baris.values.where((b) => k.contains(b.keadaan) && !b.bisu);
  static bool _mengirim(Server s) => s.keluar.any((p) {
        if (p.diterima) return false;
        final chat = p.chat;
        // Pesan yang menunggu chat baru yang pembukanya sudah tidak ada tidak akan pernah terkirim; jangan tahan penjaga.
        return chat == null || !chat.startsWith('baru:') || s.keluar.any((x) => x.ref == chat.substring(5));
      });

  void _atur() {
    if (_semua.isEmpty || !_belakang) return;
    _aturPeriksa();
    // Server yang berhenti sampai diperbaiki orang tidak ditunggu.
    final hidup = [for (final s in _semua) if (!s.berhentiTotal) s];
    final kerja = [for (final s in hidup) ..._yang(s, const {'running', 'queued'})], menunggu = hidup.any((s) => _yang(s, const {'waiting'}).isNotEmpty);
    // Pesan yang belum sampai dihitung bekerja: chatnya baru muncul di daftar setelah server menerimanya, dan saat itu
    // Android sudah tidak mengizinkan layanannya dinyalakan dari belakang.
    final mengirim = hidup.any(_mengirim), sibuk = kerja.isNotEmpty || mengirim;
    if (sibuk || !menunggu) {
      _tungguHabis?.cancel();
      _tungguHabis = null;
      if (sibuk) _menungguHabis = false;
    } else {
      _tungguHabis ??= Timer(lamaMenunggu, () {
        _menungguHabis = true;
        _atur();
      });
    }
    if (hidup.any((s) => s.tersambung && (_mengirim(s) || _yang(s, const {'running', 'queued', 'waiting'}).isNotEmpty))) {
      _putusHabis?.cancel();
      _putusHabis = null;
      _terputusLama = false;
    } else {
      _putusHabis ??= Timer(lamaPutus, () {
        _terputusLama = true;
        for (final s in _semua) {
          if (_mengirim(s) || _yang(s, const {'running', 'queued', 'waiting'}).isNotEmpty) app.ingat.takMenjawab(s);
        }
        _atur();
      });
    }
    final perlu = _mengerjakan > 0 || (boleh && tingkat != 'mati' && !_terputusLama && (sibuk || (menunggu && !_menungguHabis)));
    if (!perlu) {
      if (!_jaga) return;
      _hentikan();
      app.lepasJaga();
      return;
    }
    final t = app.teks;
    final judul = kerja.isNotEmpty
        ? (kerja.every((b) => b.keadaan == 'queued') ? t.chatAntre(kerja.length) : t.chatBekerja(kerja.length))
        : (mengirim || _menjawab ? t.pesanKirim : (menunggu ? t.menungguJawabanmu : t.memperbarui));
    final isi = app.kunciApp ? '' : (kerja.length == 1 ? kerja.first.judul : kerja.map((b) => b.judul).join(', '));
    final pulau = _pulau && kerja.isNotEmpty && boleh && tingkat != 'mati' ? pulauKerja(t, kerja, tutupi: app.kunciApp, kini: DateTime.now().millisecondsSinceEpoch) : null;
    final baru = '$judul|$isi|$sibuk|${pulau?['bentuk']}|${pulau?['langkah']}';
    if (_jaga && baru == _tulisanJaga) return;
    // Yang berubah hanya langkahnya: ditahan sebentar, lalu yang terbaru yang dikirim.
    if (_jaga && pulau != null && _baruDikirim && _tulisanJaga.startsWith('$judul|$isi|$sibuk|')) return;
    if (pulau != null) {
      _baruDikirim = true;
      _tundaPulau?.cancel();
      _tundaPulau = Timer(jedaPulau, () {
        _baruDikirim = false;
        _atur();
      });
    }
    _jaga = true;
    _tulisanJaga = baru;
    void kirim() => unawaited(app.hp.jagaKerja(true, judul: judul, isi: isi, bangun: sibuk || _mengerjakan > 0, pulau: pulau).catchError((Object _) {
          // Android menolak, misalnya karena app sudah terlalu lama di belakang.
          _jaga = false;
        }));
    kirim();
    _perpanjang?.cancel();
    _perpanjang = Timer.periodic(const Duration(minutes: 5), (_) => kirim());
  }

  void _hentikan() {
    _perpanjang?.cancel();
    _tungguHabis?.cancel();
    _putusHabis?.cancel();
    _tundaPulau?.cancel();
    _baruDikirim = false;
    _perpanjang = _tungguHabis = _putusHabis = _tundaPulau = null;
    _tulisanJaga = '';
    if (!_jaga) return;
    _jaga = false;
    unawaited(app.hp.jagaKerja(false).catchError((Object _) {}));
  }

  // --- kapan memberi tahu ---

  /// Pertanyaan baru punya baris yang berbeda walau keadaannya sama.
  static String _tanda(BarisChat b) => b.keadaan == 'waiting' ? 'waiting:${b.baris}' : b.keadaan;

  void _berubah() {
    for (final s in _semua) {
      _periksa(s);
    }
    // Yang tersisa dari server yang sudah tidak punya chat itu.
    for (final c in _tampil.keys.toList()) {
      if (_semua.isNotEmpty && _punya(c) == null && _semua.every((s) => s.tersambung && s.dimuat)) _tutup(c);
    }
    _atur();
  }

  void _periksa(Server s) {
    _kabariPerintah(s);
    for (final b in s.baris.values.toList()) {
      final lama = _dulu[b.chat], kini = _tanda(b);
      _dulu[b.chat] = kini;
      final jenis = _tampil[b.chat];
      // Sudah dijawab atau dibaca, dari sini maupun dari perangkat lain.
      if (jenis != null && s.tersambung && jenis != 'belum' && (jenis == 'tanya' ? b.keadaan != 'waiting' : jenis == 'selesai' ? !b.belumDibaca : (b.keadaan != 'waiting' && !b.belumDibaca))) _tutup(b.chat);
      if (kini == lama || lama == null || !_belakang || !boleh || tingkat == 'mati' || b.bisu) continue;
      if (b.keadaan == 'waiting') {
        unawaited(_kabariTanya(b));
      } else if (const {'done', 'cut'}.contains(b.keadaan) && (lama.startsWith('waiting') || const {'running', 'queued'}.contains(lama))) {
        _kabariSelesai(b);
      }
    }
  }

  void _tutup(String chat) {
    _tampil.remove(chat);
    unawaited(app.hp.tutupKabar(chat).catchError((Object _) {}));
  }

  void _kirim(BarisChat b, String jenis, {required String isi, String? panjang, List<Map<String, Object?>> aksi = const [], bool diam = false, Map<String, Object?>? pulau, required String publik}) {
    final tutupi = app.kunciApp;
    _tampil[b.chat] = jenis;
    _sudah
      ..remove(b.chat)
      ..[b.chat] = b.waktu;
    app.tulis('kabar:sudah', _sudah.entries.skip(max(0, _sudah.length - 40)).map((x) => '${x.key}=${x.value}').join(' '));
    unawaited(app.hp.kabar({
      'chat': b.chat, 'saluran': jenis == 'selesai' ? 'selesai' : 'tanya', 'judul': tutupi ? 'GripHub Code' : b.judul, 'isi': tutupi ? publik : isi, 'panjang': tutupi ? publik : panjang ?? isi, //
      'publik': publik, 'waktu': b.waktu, 'aksi': tutupi ? const <Object>[] : aksi, 'diam': diam, if (_pulau) 'pulau': ?pulau,
    }).catchError((Object _) {}));
  }

  /// [hasil]: menurut catatan jadwalnya. Server lupa cara giliran berakhir setelah prosesnya ditutup, catatan itu tidak.
  void _kabariSelesai(BarisChat b, {({String hasil, String? teks})? hasil, int ditolak = 0}) {
    final t = app.teks;
    final akhir = b.akhir ?? hasil?.hasil;
    final gagal = b.keadaan == 'cut' || const {'failed', 'limit', 'cut'}.contains(akhir);
    if (akhir == 'stopped' || (tingkat == 'perlu' && !gagal)) return;
    final baris = ((gagal ? hasil?.teks : null) ?? b.baris).trim();
    _kirim(b, 'selesai', publik: gagal ? t.kerjaanGagal : t.kerjaanSelesai, pulau: pulauSelesai(t, b, gagal: gagal, tutupi: app.kunciApp), isi: [gagal ? t.kerjaanGagal : [t.kerjaanSelesai, if (ditolak > 0) t.nDitolak(ditolak)].join(', '), if (baris.isNotEmpty) baris].join(': '), aksi: [if (b.keadaan != 'cut') {'id': 'balas', 'label': t.balas, 'petunjuk': t.dokLanjut, 'aman': false}]);
  }

  /// Kartunya diambil dulu, supaya yang tampil di notifikasi sama dengan yang akan dijawab.
  Future<void> _kabariTanya(BarisChat b) async {
    final t = app.teks;
    _kirim(b, 'tanya', isi: b.baris.isEmpty ? t.agentMenunggu : b.baris, publik: t.agentMenunggu, pulau: pulauTanya(t, b, tutupi: app.kunciApp));
    final q = await ambilTanya(b.chat);
    // Sementara itu bisa sudah dijawab dari tempat lain.
    if (q == null || _tampil[b.chat] != 'tanya') return;
    final isi = isiKartu(q.kartu);
    final aksi = aksiKartu(q);
    if (q.kartu.soal.firstOrNull case final s?) {
      final satu = '${t.agentBertanya}: ${s.tanya}';
      return _kirim(b, 'tanya', isi: satu, panjang: q.kartu.soal.length > 1 ? isi : [satu, for (final o in s.pilihan) '• ${o.label}'].join('\n'), publik: t.agentBertanya, aksi: aksi, diam: true, pulau: pulauTanya(t, b, q: q, aksi: aksi, tutupi: app.kunciApp));
    }
    _kirim(b, 'tanya', isi: q.kartu.judul, publik: t.agentMenunggu, panjang: [q.kartu.judul, if (isi.isNotEmpty) isi].join('\n'), aksi: aksi, diam: true, pulau: pulauTanya(t, b, q: q, aksi: aksi, tutupi: app.kunciApp));
  }

  /// Kartu pertanyaan yang sedang menunggu di chat itu. Null kalau sudah tidak ada atau belum bisa dibaca.
  Future<Tanya?> ambilTanya(String chat) async {
    final s = _punya(chat);
    if (s == null) return null;
    final r = s.buka(chat);
    for (var i = 0; i < 40 && !r.dimuat; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    if (!r.menonton) await r.tonton();
    for (var i = 0; i < 60 && r.k.tanya == null && r.baris?.keadaan == 'waiting'; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    final q = r.k.tanya;
    if ((!r.dilihat || s.istirahat) && r.menonton && s.tersambung) {
      r.menonton = false;
      s.minta('chat.close', {'chat': chat}).ignore();
    }
    return q;
  }

  /// Isi kartu sebagai beberapa baris tulisan.
  static String isiKartu(Kartu k) => [
        for (final x in k.isi)
          for (final n in const ['code', 'path', 'text', 'md', 'dim'])
            if (x[n] case final String s) s,
      ].join('\n').split('\n').take(8).join('\n');

  /// Tombol di notifikasi. Yang harus ditahan atau dibuka dengan kunci layar di app tidak pernah ditawarkan di sini:
  /// untuk itu notifikasinya ditekan, dan kartunya dijawab di app. Menolak selalu boleh.
  List<Map<String, Object?>> aksiKartu(Tanya q) => aksiKartuSaja(app.teks, q);
  static List<Map<String, Object?>> aksiKartuSaja(Teks t, Tanya q) {
    final sidik = sidikKartu(q.kartu), pilihan = q.kartu.pilihan;
    Map<String, Object?> satu(Pilihan p, {required bool aman, String? petunjuk}) => {'id': p.id, 'label': p.label, 'tanya': q.q, 'sidik': sidik, 'aman': aman, 'petunjuk': ?petunjuk};
    // Pertanyaan agent bukan izin: pilihan pertamanya boleh dijawab dari sini selama semua pilihannya sedikit dan terbaca.
    if (q.kartu.soal.firstOrNull case final s?) return [if (q.kartu.soal.length == 1 && !s.banyak && s.pilihan.length <= 3 && pilihan.first.id == 'o0') satu(pilihan.first, aman: false)];
    final ya = pilihan.where((p) => p.utama && !p.tahan && !p.sidik && !p.henti && !(p.catatan?.wajib ?? false)).firstOrNull;
    final tidak = pilihan.where((p) => p.id == 'deny' || p.id == 'no').firstOrNull;
    // Selama satu saja pilihan utamanya berat, menyetujuinya hanya di app.
    final berat = pilihan.any((p) => p.utama && (p.tahan || p.sidik));
    return [
      if (ya != null && !berat) satu(ya, aman: false),
      if (tidak != null) ...[satu(tidak, aman: true), if (tidak.catatan case final c? when !c.wajib) satu(tidak, aman: false, petunjuk: c.contoh ?? c.judul)..['id'] = '${tidak.id}+'..['label'] = t.arahkan],
    ].take(3).toList();
  }

  // --- tombolnya ditekan ---

  /// Mengembalikan chat yang harus dibuka, atau null kalau sudah diurus di sini.
  Future<String?> aksi(Map<String, String?> x) async {
    final chat = x['chat'], apa = x['aksi'];
    if (chat == null) return null;
    if (chat.startsWith(_otomasi)) {
      final id = chat.substring(_otomasi.length), s = _semua.where((s) => s.jadwal.any((x) => x.id == id)).firstOrNull ?? _semua.firstOrNull;
      if (s != null) app.pintasan.value = 'ingat:${s.id}|jadwal:$id';
      return null;
    }
    if (apa == null) {
      _tampil.remove(chat);
      return chat;
    }
    // Widget terlihat siapa pun yang memegang HP-nya. Dengan kunci app, menolak pun lewat app.
    if (x['asal'] == 'papan' && app.kunciApp) return chat;
    _mengerjakan++;
    _menjawab = true;
    _belakang = !app.diDepan;
    // Layanannya sudah dinyalakan Android saat tombolnya ditekan.
    _jaga = true;
    app.sambungkan();
    try {
      final s = _punya(chat);
      final siap = s != null && await _tersambung(s);
      final b = s?.baris[chat];
      if (!siap || b == null) {
        if (b != null && apa == 'balas') {
          await s!.buka(chat).titip(x['teks'] ?? '');
          _belum(b, jenis: 'belum');
        } else if (b != null) {
          _belum(b);
        }
        return null;
      }
      apa == 'balas' ? await _balas(s, b, x['teks'] ?? '') : await _jawab(s, b, x);
    } finally {
      _mengerjakan--;
      _menjawab = false;
      _tulisanJaga = '';
      if (x['asal'] == 'papan') app.papan.tulis(paksa: true, usai: x['tanya']);
      _belakang ? _atur() : _hentikan();
    }
    return null;
  }

  /// Tombol perbarui di widget: menyambung sebentar, mengambil keadaan terbaru, lalu melepas lagi.
  Future<void> segarkanPapan() async {
    _mengerjakan++;
    _belakang = !app.diDepan;
    _jaga = true;
    app.sambungkan();
    try {
      await Future.wait([for (final s in _semua) _tersambung(s)]);
      // Daftar chatnya tiba sesaat setelah tersambung.
      await Future<void>.delayed(const Duration(milliseconds: 1500));
    } finally {
      _mengerjakan--;
      _tulisanJaga = '';
      app.papan.tulis(paksa: true);
      _belakang ? _atur() : _hentikan();
    }
  }

  // --- pesan terjadwal, selagi app tertutup ---

  /// Hasilnya hanya perlu ditanyakan setelah waktunya tiba, jadi sampai saat itu app boleh mati dan tidak memakai baterai.
  void _aturPeriksa() {
    final kini = Berjalan.kiniServer.millisecondsSinceEpoch;
    int? pada;
    if (boleh && tingkat != 'mati') {
      for (final x in [for (final s in _semua) ...s.jadwal]) {
        // Sebentar setelah mulai: yang cepat selesai atau langsung meminta izin sudah kelihatan.
        final n = (x.jalan?.sedang ?? false) || (x.kerja?.sedang ?? false) || x.tunggu != null ? kini + jedaJadwal.inMilliseconds : (x.nyala && x.berikut != null ? max(x.berikut! + 60000, x.waktu.jenis == 'every' ? _terakhirDitanya + jedaSelang.inMilliseconds : 0) : null);
        // Server yang lama tidak menjawab tidak ditanyai selamanya.
        if (n == null || n < kini - 12 * 3600000) continue;
        final t = max(n, kini + (_takTerjawab || n < kini ? jedaTakTerjawab.inMilliseconds : 0));
        if (pada == null || t < pada) pada = t;
      }
    }
    pada = pada == null ? null : pada - Berjalan.selisih;
    if (pada == _periksaPada || (pada != null && _periksaPada != null && (pada - _periksaPada!).abs() < 60000)) return;
    _periksaPada = pada;
    unawaited(app.hp.periksaJadwal(pada).catchError((Object _) {}));
  }

  /// Dibangunkan Android setelah waktunya tiba: menyambung sebentar, mengabarkan yang baru, lalu melepas lagi.
  Future<void> periksaJadwal() async {
    _periksaPada = null;
    if (app.diDepan) return app.hp.periksaUsai();
    _belakang = true;
    _terakhirDitanya = Berjalan.kiniServer.millisecondsSinceEpoch;
    app.sambungkan();
    var semua = true;
    try {
      await segarkanIzin();
      for (final s in List.of(_semua)) {
        if (!await _tersambung(s)) {
          if (s.jadwal.isNotEmpty && !s.berhentiTotal) {
            semua = false;
            app.ingat.takMenjawab(s);
          }
          continue;
        }
        // Daftar chatnya tiba sesaat setelah tersambung.
        await Future<void>.delayed(const Duration(milliseconds: 1500));
        semua = await s.ambilJadwal() && semua;
        if (_belakang) _kabariJadwal(s);
      }
      // Yang tidak punya chat dikabarkan lewat pengingat. Dipasang sekarang, karena Android boleh mematikan app sesudah ini.
      if (_belakang) await app.ingat.atur();
    } finally {
      _tulisanJaga = '';
      app.papan.tulis(paksa: true);
      if (_belakang) {
        _takTerjawab = !semua;
        // Yang masih jalan dijaga sampai selesai kalau Android mengizinkannya; kalau tidak, ditanyakan lagi nanti.
        _atur();
        await Future<void>.delayed(const Duration(milliseconds: 500));
        if (!_jaga) app.lepasJaga(langsung: true);
      }
      await app.hp.periksaUsai().catchError((Object _) {});
    }
  }

  /// Menyambung sebentar selagi app di belakang, menjalankan [ambil] di setiap server yang menjawab, lalu melepas lagi.
  Future<void> sebentar(Future<void> Function(Server s) ambil) async {
    _mengerjakan++;
    _belakang = !app.diDepan;
    app.sambungkan();
    try {
      for (final s in List.of(_semua)) {
        if (!await _tersambung(s)) {
          if (!s.berhentiTotal) app.ingat.takMenjawab(s);
          continue;
        }
        // Daftar chatnya tiba sesaat setelah tersambung.
        await Future<void>.delayed(const Duration(milliseconds: 1500));
        await ambil(s);
      }
    } finally {
      _mengerjakan--;
    }
  }

  /// Pasangan [sebentar], setelah hasilnya selesai dipakai.
  void lepaskan() {
    if (!_belakang || _mengerjakan > 0) return;
    _tulisanJaga = '';
    _atur();
    if (!_jaga) app.lepasJaga(langsung: true);
  }

  void _kabariJadwal(Server s) {
    if (!boleh || tingkat == 'mati') return;
    for (final x in s.jadwal) {
      // Yang bertanya bisa jalan sebelumnya, kalau yang berikutnya sudah mulai.
      final h = x.kerja, b = s.baris[x.tanya?.chat ?? h?.chat];
      if (b == null || b.bisu || _tampil.containsKey(b.chat)) continue;
      if (b.keadaan == 'waiting') {
        unawaited(_kabariTanya(b));
      } else if (const {'done', 'cut'}.contains(b.keadaan) && b.belumDibaca && (_sudah[b.chat] ?? 0) < b.waktu) {
        _kabariSelesai(b, hasil: h == null ? null : (hasil: h.hasil, teks: h.teks), ditolak: h?.ditolak.length ?? 0);
      }
    }
  }

  /// Hasil otomasi yang hanya menjalankan perintah. Tidak punya chat, jadi yang ditekan membuka riwayatnya.
  void _kabariPerintah(Server s) {
    for (final x in s.jadwal) {
      final h = x.kabar;
      // Selagi dibangunkan Android, izin notifikasinya bisa belum sempat dibaca: jangan dianggap sudah dikabarkan.
      if (h == null || (_sudahPerintah[x.id] ?? 0) >= h.waktu || (_belakang && !boleh)) continue;
      _sudahPerintah[x.id] = h.waktu;
      app.tulis('kabar:otomasi', _sudahPerintah.entries.skip(max(0, _sudahPerintah.length - 100)).map((x) => '${x.key}=${x.value}').join(' '));
      // Selagi app dibuka, hasilnya sudah disebut di layar dan ada di daftarnya.
      if (!_belakang || tingkat == 'mati' || (tingkat == 'perlu' && !h.gagal)) continue;
      final t = app.teks, tutupi = app.kunciApp, publik = t.perintahSelesai(h.gagal);
      unawaited(app.hp.kabar({
        'chat': '$_otomasi${x.id}', 'saluran': 'selesai', 'judul': tutupi ? 'GripHub Code' : x.nama, 'isi': tutupi ? publik : h.teks, 'panjang': tutupi ? publik : h.teks, //
        'publik': publik, 'waktu': h.waktu, 'aksi': const <Object>[], 'diam': false,
      }).catchError((Object _) {}));
    }
  }

  /// Jawaban atau balasan yang tidak sampai. Itu juga yang disebut saat isinya disembunyikan, bukan bahwa agent menunggu.
  void _belum(BarisChat b, {String jenis = 'tanya', String? isi}) => _kirim(b, jenis, isi: isi ?? app.teks.belumTerkirimBuka, publik: app.teks.belumTerkirimBuka);

  Future<bool> _tersambung(Server s) async {
    for (var i = 0; i < 300 && !(s.tersambung && s.dimuat) && !s.berhentiTotal; i++) {
      if (i % 50 == 0 && s.fase == FaseSambung.mati) s.hub.cobaSekarang();
      await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    return s.tersambung;
  }

  Future<void> _balas(Server s, BarisChat b, String teks) async {
    if (teks.trim().isEmpty) return;
    _tutup(b.chat);
    final RuangChat r = s.buka(b.chat);
    await r.kirim(teks);
  }

  Future<void> _jawab(Server s, BarisChat b, Map<String, String?> x) async {
    final q = await ambilTanya(b.chat);
    if (q == null) return _tutup(b.chat);
    final id = x['aksi']!, arahan = id.endsWith('+'), pilih = arahan ? id.substring(0, id.length - 1) : id;
    // Yang disetujui harus persis kartu yang tadi tampil di notifikasi.
    if (q.q != x['tanya'] || sidikKartu(q.kartu) != x['sidik'] || !aksiKartu(q).any((a) => a['id'] == id)) return _kabariTanya(b);
    try {
      await s.minta('answer', {'chat': b.chat, 'q': q.q, 'choice': pilih, if (arahan && (x['teks'] ?? '').trim().isNotEmpty) 'note': x['teks']!.trim(), 'seen': x['sidik']});
      _tutup(b.chat);
      if (x['asal'] == 'papan') app.papan.ditolak(b.chat, q);
    } on GalatServer catch (e) {
      e.kode == Kode.ditutup ? _tutup(b.chat) : _belum(b, isi: e.teks);
    } on Terputus {
      _belum(b);
    }
  }
}
