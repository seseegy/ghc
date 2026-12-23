/// Sambungan SSH yang menyambung ulang sendiri. Tanpa Flutter, supaya bisa diuji dengan sshd asli.
library;

import 'dart:async';
import 'dart:convert';

import 'package:dartssh2/dartssh2.dart';

import 'kunci.dart';

enum Keadaan { mati, menyambung, tersambung, ditolak }

/// Satu kali tersambung: berapa lama tiap bagiannya.
class Masuk {
  Masuk({required this.tcp, required this.kunci, required this.gema, required this.sejakPutus, required this.sejakJaringan});

  /// Membuka TCP, lalu jabat tangan dan kunci, lalu gema pertama. Milidetik.
  final int tcp, kunci, gema;

  /// Dari sambungan lama putus, dan dari jaringan kembali. Null untuk sambungan pertama.
  final int? sejakPutus, sejakJaringan;
  int get total => tcp + kunci + gema;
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

  SSHClient? _klien;
  SSHSocket? _soket;
  SSHSession? _sesi;
  Timer? _denyut, _ulang, _tenggat;
  final _jam = Stopwatch()..start();
  final _menunggu = <int, int>{};
  Completer<void>? _gemaPertama;
  int _nomor = 0, _giliran = 0, _gagal = 0;
  int? _putusPada, _jaringanPada;
  bool _jalan = false, _adaJaringan = true;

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

  /// Jaringan (kembali) ada, atau berganti. Percobaan yang sedang menggantung di jaringan lama dibuang.
  void jaringanAda({bool berganti = true}) {
    _adaJaringan = true;
    if (!_jalan || keadaan == Keadaan.ditolak) return;
    if (keadaan == Keadaan.tersambung) {
      if (!berganti) return;
      _putus('jaringan berganti');
    }
    _jaringanPada = _jam.elapsedMilliseconds;
    _gagal = 0;
    _sambung();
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
    _menunggu.clear();
    final (klien, soket) = (_klien, _soket);
    _klien = null;
    _soket = null;
    _sesi = null;
    klien?.close();
    // Di jaringan yang sudah mati, close() menunggu sisa kiriman; destroy() tidak.
    soket?.destroy();
  }

  void _putus(String sebab) {
    if (keadaan != Keadaan.tersambung) return;
    _bongkar();
    _putusPada = _jam.elapsedMilliseconds;
    _jaringanPada = null;
    _ubah(Keadaan.menyambung);
    saatPutus?.call(sebab);
  }

  void _coba() {
    _ulang?.cancel();
    if (!_jalan) return;
    const tunggu = [300, 1000, 2000, 5000, 10000];
    _ulang = Timer(Duration(milliseconds: tunggu[_gagal.clamp(0, tunggu.length - 1)]), _sambung);
    _gagal++;
  }

  Future<void> _sambung() async {
    _bongkar();
    if (!_jalan || !_adaJaringan) return;
    final giliran = _giliran;
    bool basi() => giliran != _giliran;
    _ubah(Keadaan.menyambung);
    var sidikSalah = false;
    final w = Stopwatch()..start();
    try {
      final soket = await SSHSocket.connect(server.alamat, server.port, timeout: batasSambung);
      if (basi()) return soket.destroy();
      _soket = soket;
      final tcp = w.elapsedMilliseconds;
      final klien = _klien = SSHClient(
        soket,
        username: server.akun,
        identities: [identitas],
        keepAliveInterval: null,
        handshakeTimeout: batasSambung,
        authTimeout: batasSambung,
        onVerifyHostKey: (_, sidik) {
          final cocok = server.sidik.contains(utf8.decode(sidik));
          sidikSalah = !cocok;
          return cocok;
        },
      );
      unawaited(klien.done.then((_) => _selesai(giliran, 'server menutup'), onError: (Object e) => _selesai(giliran, 'sambungan rusak')));
      final sesi = await klien.execute(perintahUji);
      if (basi()) return;
      _sesi = sesi;
      final kunci = w.elapsedMilliseconds - tcp;
      final pertama = _gemaPertama = Completer<void>();
      sesi.stdout.cast<List<int>>().transform(utf8.decoder).transform(const LineSplitter()).listen(_terima, onError: (_) {}, onDone: () => _selesai(giliran, 'perintah di server berhenti'));
      _kirim();
      await pertama.future.timeout(batasGema);
      if (basi()) return;
      final kini = _jam.elapsedMilliseconds;
      _gagal = 0;
      galat = null;
      _ubah(Keadaan.tersambung);
      saatMasuk?.call(Masuk(
        tcp: tcp,
        kunci: kunci,
        gema: w.elapsedMilliseconds - tcp - kunci,
        sejakPutus: _putusPada == null ? null : kini - _putusPada!,
        sejakJaringan: _putusPada == null || _jaringanPada == null ? null : kini - _jaringanPada!,
      ));
      _denyut = Timer.periodic(jeda, (_) => _kirim());
    } catch (e) {
      if (basi()) return;
      _bongkar();
      if (sidikSalah) {
        galat = 'Sidik server tidak cocok, jadi app tidak menyambung.';
        return _ubah(Keadaan.ditolak);
      }
      if (e is SSHAuthError) {
        galat = 'Server menolak kunci uji. Periksa baris di server dan nama akunnya.';
        return _ubah(Keadaan.ditolak);
      }
      galat = 'Belum tersambung: ${e is TimeoutException || '$e'.contains('timed out') ? 'server tidak menjawab' : 'alamat atau jaringan tidak bisa dipakai'}.';
      _ubah(Keadaan.menyambung);
      _coba();
    }
  }

  void _selesai(int giliran, String sebab) {
    if (giliran != _giliran || keadaan != Keadaan.tersambung) return;
    _putus(sebab);
    _coba();
  }

  void _kirim() {
    final sesi = _sesi;
    if (sesi == null) return;
    final n = ++_nomor;
    _menunggu[n] = _jam.elapsedMilliseconds;
    sesi.stdin.add(utf8.encode('$n\n'));
    if (keadaan != Keadaan.tersambung) return;
    _tenggat ??= Timer(batasGema, () {
      _tenggat = null;
      if (_menunggu.isEmpty) return;
      _putus('gema tidak datang');
      _coba();
    });
  }

  void _terima(String baris) {
    final kirim = _menunggu.remove(int.tryParse(baris.trim()));
    if (kirim == null) return;
    _tenggat?.cancel();
    _tenggat = null;
    if (!(_gemaPertama?.isCompleted ?? true)) _gemaPertama!.complete();
    saatGema?.call(_jam.elapsedMilliseconds - kirim);
  }
}
