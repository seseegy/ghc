/// Sambungan SSH yang menyambung ulang sendiri. Tanpa Flutter, supaya bisa diuji dengan sshd asli.
///
/// Sesaat setelah jaringan HP kembali, paket sering masih hilang. Satu soket lalu menunggu jeda kirim ulang milik sistem,
/// yang melebar 1, 3, lalu 7 detik. Karena itu beberapa percobaan dimulai berjarak pendek, dan yang pertama tembus dipakai.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:dartssh2/dartssh2.dart';

import 'kunci.dart';

enum Keadaan { mati, menyambung, tersambung, ditolak }

/// Satu kali tersambung: berapa lama tiap bagiannya, dalam milidetik.
class Masuk {
  Masuk({required this.tunggu, required this.tcp, required this.sidik, required this.kunci, required this.perintah, required this.gema, required this.percobaan, this.sejakPutus, this.sejakJaringan, this.sejakSiap});

  /// Dari mulai mencoba sampai soket yang menang dibuka.
  final int tunggu;

  /// Bagian soket yang menang: membuka TCP, sidik server diterima, kunci diterima, perintah jalan, gema pertama.
  final int tcp, sidik, kunci, perintah, gema;

  /// Banyaknya soket yang dibuka.
  final int percobaan;

  /// Dari sambungan lama putus, dari jaringan kembali, dan dari saat Android menyatakan internetnya bisa dipakai.
  final int? sejakPutus, sejakJaringan, sejakSiap;
  int get total => tunggu + tcp + sidik + kunci + perintah + gema;
}

/// Soket TCP yang mengirim langsung tanpa menunggu (TCP_NODELAY) dan mencatat kapan terakhir menerima data.
class _Soket implements SSHSocket {
  _Soket(this._s, this._diterima) {
    _s.setOption(SocketOption.tcpNoDelay, true);
  }
  final Socket _s;
  final void Function() _diterima;
  @override
  late final Stream<Uint8List> stream = _s.map((d) {
    _diterima();
    return d;
  });
  @override
  StreamSink<List<int>> get sink => _s;
  @override
  Future<void> get done => _s.done;
  @override
  Future<void> close() => _s.close();
  @override
  void destroy() => _s.destroy();
  @override
  Future<void> flush() => _s.flush();
}

class _Pelari {
  _Pelari(this.mulai);
  final int mulai;
  ConnectionTask<Socket>? tugas;
  _Soket? soket;
  SSHClient? klien;
  int buka = 0, sidik = 0, masuk = 0, siap = 0, terakhir = 0;

  void buang() {
    tugas?.cancel();
    klien?.close();
    // Di jaringan yang sudah mati, close() menunggu sisa kiriman; destroy() tidak.
    soket?.destroy();
  }
}

class Sambungan {
  Sambungan({
    required this.server,
    required this.identitas,
    this.jeda = const Duration(seconds: 12),
    this.batasGema = const Duration(seconds: 10),
    this.batasSambung = const Duration(seconds: 10),
    this.saatMasuk,
    this.saatGema,
    this.saatPutus,
    this.saatBerubah,
  });

  final Server server;
  final SSHIdentity identitas;
  final Duration jeda, batasGema, batasSambung;
  final void Function(Masuk)? saatMasuk;

  /// Gema tiba; isinya lama bolak-balik dalam milidetik.
  final void Function(int)? saatGema;
  final void Function(String sebab)? saatPutus;
  final void Function()? saatBerubah;

  Keadaan keadaan = Keadaan.mati;
  String? galat;

  _Pelari? _menang;
  final _pelari = <_Pelari>[];
  SSHSession? _sesi;
  Timer? _denyut, _ulang, _tenggat;
  final _jam = Stopwatch()..start();
  final _menunggu = <int, int>{};
  int _nomor = 0, _giliran = 0, _dibuka = 0, _balap = 0, _singkat = 0, _tersambungPada = 0;
  int? _detakPada, _putusPada, _jaringanPada, _siapPada;
  bool _jalan = false, _adaJaringan = true;

  int get _kini => _jam.elapsedMilliseconds;

  void mulai() {
    if (_jalan) return;
    _jalan = true;
    _sambung();
  }

  void berhenti() {
    _jalan = false;
    _bongkar();
    _ubah(Keadaan.mati);
  }

  /// Memutus dan menyambung lagi dengan sengaja, untuk mengukur.
  void ulangi() {
    if (keadaan != Keadaan.tersambung) return;
    _putus('diulang');
    _sambung();
  }

  /// Jaringan (kembali) ada, atau berganti. Percobaan di jaringan lama dibuang.
  void jaringanAda({bool berganti = true}) {
    _adaJaringan = true;
    if (!_jalan || keadaan == Keadaan.ditolak) return;
    if (keadaan == Keadaan.tersambung) {
      if (!berganti) return;
      _putus('jaringan berganti');
    }
    _jaringanPada = _kini;
    _siapPada = null;
    _singkat = 0;
    _sambung();
  }

  /// Android sudah memeriksa bahwa internet di jaringan ini benar-benar bisa dipakai.
  void jaringanSiap() {
    if (!_jalan || keadaan != Keadaan.menyambung) return;
    _siapPada ??= _kini;
    _luncurkan();
  }

  void jaringanHilang() {
    _adaJaringan = false;
    if (!_jalan) return;
    if (keadaan == Keadaan.tersambung) _putus('jaringan hilang');
    _bongkar();
  }

  void _ubah(Keadaan k) {
    keadaan = k;
    saatBerubah?.call();
  }

  void _bongkar() {
    _giliran++;
    _denyut?.cancel();
    _ulang?.cancel();
    _tenggat?.cancel();
    _tenggat = null;
    _menunggu.clear();
    _sesi = null;
    for (final p in [..._pelari, ?_menang]) {
      p.buang();
    }
    _pelari.clear();
    _menang = null;
  }

  void _putus(String sebab) {
    if (keadaan != Keadaan.tersambung) return;
    _bongkar();
    _putusPada = _kini;
    _jaringanPada = _siapPada = null;
    _ubah(Keadaan.menyambung);
    saatPutus?.call(sebab);
  }

  /// Sambungan yang selalu mati beberapa saat setelah masuk tidak boleh diulang tanpa jeda.
  void _sambungLagi() {
    if (_kini - _tersambungPada > 5000) _singkat = 0;
    final tunda = const [0, 1, 2, 5, 10][min(_singkat++, 4)];
    _ulang = Timer(Duration(seconds: tunda), _sambung);
  }

  void _sambung() {
    _bongkar();
    if (!_jalan || !_adaJaringan) return;
    _balap = _kini;
    _dibuka = 0;
    _detakPada = null;
    _ubah(Keadaan.menyambung);
    _detak();
  }

  /// Rapat di detik-detik pertama, lalu makin jarang.
  void _detak() {
    for (final p in _pelari.where((p) => p.soket != null && _kini - p.terakhir > batasSambung.inMilliseconds).toList()) {
      _pelari.remove(p);
      p.buang();
      galat = 'Belum tersambung: server tidak menjawab.';
    }
    // Terlambat berarti app sendiri yang sedang sibuk, bukan jaringannya yang macet: kiriman yang sudah tiba dibaca dulu.
    final telat = _detakPada != null && _kini - _detakPada! > 250;
    if (!telat) _luncurkan();
    final lama = _kini - _balap;
    final jarak = lama < 1500 ? 300 : (lama < 5000 ? 500 : (lama < 15000 ? 1000 : (lama < 60000 ? 3000 : 10000)));
    _ulang?.cancel();
    final tunda = telat ? 100 : jarak;
    _detakPada = _kini + tunda;
    _ulang = Timer(Duration(milliseconds: tunda), _detak);
  }

  /// Macet: sudah terbuka, tapi tidak menerima apa pun lebih lama dari yang wajar untuk jaringan itu.
  bool _macet(_Pelari p) => _kini - p.terakhir > max(1200, 4 * (p.buka - p.mulai));

  Future<void> _luncurkan() async {
    if (!_jalan || !_adaJaringan || _menang != null) return;
    final terbuka = _pelari.where((p) => p.soket != null);
    // Paling banyak tiga jabat tangan sekaligus: sshd baru menghukum alamat yang terlalu sering membuka lalu pergi.
    if (terbuka.any((p) => !_macet(p)) || terbuka.length >= 3) return;
    final giliran = _giliran;
    final p = _Pelari(_kini);
    _pelari.add(p);
    _dibuka++;
    bool basi() => giliran != _giliran || !_pelari.contains(p);
    var sidikSalah = false;
    try {
      final tugas = p.tugas = await Socket.startConnect(server.alamat, server.port);
      // Yang dibatalkan melaporkan galat juga; tanpa ini galat itu tidak ada yang menerima.
      tugas.socket.ignore();
      if (basi()) return tugas.cancel();
      final mentah = await tugas.socket.timeout(batasSambung);
      if (basi()) return mentah.destroy();
      p.buka = p.terakhir = _kini;
      final soket = p.soket = _Soket(mentah, () => p.terakhir = _kini);
      // Yang belum terbuka tidak diperlukan lagi.
      for (final q in _pelari.where((q) => q.soket == null).toList()) {
        _pelari.remove(q);
        q.buang();
      }
      final masuk = Completer<void>();
      final klien = p.klien = SSHClient(
        soket,
        username: server.akun,
        identities: [identitas],
        keepAliveInterval: null,
        handshakeTimeout: batasSambung,
        authTimeout: batasSambung,
        onAuthenticated: masuk.complete,
        onVerifyHostKey: (_, sidik) {
          final cocok = server.sidik.contains(utf8.decode(sidik));
          sidikSalah = !cocok;
          p.sidik = _kini;
          return cocok;
        },
      );
      unawaited(klien.done.then((_) {
        if (!masuk.isCompleted) masuk.completeError(const SocketException('ditutup server'));
        _selesai(giliran, p, 'server menutup');
      }, onError: (Object e) {
        if (!masuk.isCompleted) masuk.completeError(e);
        _selesai(giliran, p, 'sambungan rusak');
      }));
      await masuk.future;
      if (basi()) return;
      p.masuk = _kini;
      final sesi = await klien.execute(perintahUji);
      if (basi()) return;
      p.siap = _kini;
      final gema = Completer<void>();
      sesi.stdout.cast<List<int>>().transform(utf8.decoder).transform(const LineSplitter()).listen(
        (baris) => gema.isCompleted ? _terima(baris) : gema.complete(),
        onError: (_) {},
        onDone: () => _selesai(giliran, p, 'perintah di server berhenti'),
      );
      sesi.stdin.add(utf8.encode('0\n'));
      await gema.future;
      if (basi()) return;
      _menangkan(p, sesi);
    } catch (e) {
      if (basi()) return;
      _pelari.remove(p);
      p.buang();
      if (sidikSalah || e is SSHAuthError) {
        galat = sidikSalah ? 'Sidik server tidak cocok, jadi app tidak menyambung.' : 'Server menolak kunci uji. Periksa baris di server dan nama akunnya.';
        _bongkar();
        return _ubah(Keadaan.ditolak);
      }
      galat = 'Belum tersambung: ${e is TimeoutException || '$e'.contains('timed out') ? 'server tidak menjawab' : 'alamat atau jaringan tidak bisa dipakai'}.';
      saatBerubah?.call();
    }
  }

  /// Yang pertama menerima gema dipakai, sisanya ditutup.
  void _menangkan(_Pelari p, SSHSession sesi) {
    _ulang?.cancel();
    _pelari.remove(p);
    for (final q in _pelari) {
      q.buang();
    }
    _pelari.clear();
    _menang = p;
    _sesi = sesi;
    final kini = _tersambungPada = _kini;
    galat = null;
    _ubah(Keadaan.tersambung);
    int? sejak(int? t) => _putusPada == null || t == null ? null : kini - t;
    saatMasuk?.call(Masuk(
      tunggu: p.mulai - _balap,
      tcp: p.buka - p.mulai,
      sidik: p.sidik - p.buka,
      kunci: p.masuk - p.sidik,
      perintah: p.siap - p.masuk,
      gema: kini - p.siap,
      percobaan: _dibuka,
      sejakPutus: sejak(_putusPada),
      sejakJaringan: sejak(_jaringanPada),
      sejakSiap: sejak(_siapPada),
    ));
    _denyut = Timer.periodic(jeda, (_) => _kirim());
  }

  void _selesai(int giliran, _Pelari p, String sebab) {
    if (giliran != _giliran || !identical(_menang, p) || keadaan != Keadaan.tersambung) return;
    _putus(sebab);
    _sambungLagi();
  }

  void _kirim() {
    final sesi = _sesi;
    if (sesi == null) return;
    final n = ++_nomor;
    _menunggu[n] = _kini;
    sesi.stdin.add(utf8.encode('$n\n'));
    _tenggat ??= Timer(batasGema, () {
      _tenggat = null;
      if (_menunggu.isEmpty) return;
      _putus('gema tidak datang');
      _sambungLagi();
    });
  }

  void _terima(String baris) {
    final kirim = _menunggu.remove(int.tryParse(baris.trim()));
    if (kirim == null) return;
    _tenggat?.cancel();
    _tenggat = null;
    saatGema?.call(_kini - kirim);
  }
}
