/// Jalur lewat SSH, satu-satunya berkas yang memakai cara kerja dartssh2.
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
import 'package:pinenacl/ed25519.dart' show SigningKey;

import 'jalur.dart';
import 'server.dart';

/// Kunci sekali pakai dari tautan pairing.
SSHIdentity identitasSekali(Uint8List benih) {
  final k = SigningKey.fromSeed(benih);
  return OpenSSHEd25519KeyPair(Uint8List.fromList(k.verifyKey), Uint8List.fromList(k), '');
}

/// `authorized_keys` menentukan sendiri perintahnya; yang ditulis di sini hanya untuk catatan sshd.
const _perintah = 'griphub sambung';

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

/// Waktu tiap tahap, hanya untuk uji di emulator (`--dart-define=JEJAK=true`).
const _jejak = bool.fromEnvironment('JEJAK');

class _Pelari {
  _Pelari(this.mulai);
  final int mulai;
  ConnectionTask<Socket>? tugas;
  _Soket? soket;
  SSHClient? klien;
  int buka = 0, terakhir = 0;

  void buang() {
    tugas?.cancel();
    unawaited(klien?.close().catchError((_) {}));
    // Di jaringan yang sudah mati, close() menunggu sisa kiriman; destroy() tidak.
    soket?.destroy();
  }
}

class PembukaSsh implements Pembuka {
  PembukaSsh(this.tujuan, this.identitas, {this.batas = const Duration(seconds: 20), this.batasSambung = const Duration(seconds: 10)});
  final Tujuan tujuan;
  final SSHIdentity identitas;

  /// Menyerah setelah selama ini; yang memanggil menentukan jeda berikutnya.
  final Duration batas, batasSambung;

  final _jam = Stopwatch()..start();
  final _pelari = <_Pelari>[];
  final _hasil = Completer<Jalur>();
  Timer? _ulang;
  int? _detakPada;
  int _ditolak = 0;
  bool _tertutup = false;

  int get _kini => _jam.elapsedMilliseconds;
  void _catat(_Pelari p, String s) {
    // ignore: avoid_print
    if (_jejak) print('JEJAK| ${p.mulai} $s $_kini');
  }

  bool get _usai => _hasil.isCompleted;

  @override
  Future<Jalur> buka() {
    if (_ulang == null && !_usai) _detak();
    return _hasil.future;
  }

  @override
  void siap() {
    if (!_usai) unawaited(_luncurkan());
  }

  @override
  void batal() => _gagal(const TidakSampai());

  void _bersih([_Pelari? kecuali]) {
    _ulang?.cancel();
    for (final p in _pelari) {
      if (!identical(p, kecuali)) p.buang();
    }
    _pelari.clear();
  }

  void _gagal(Object sebab) {
    if (_usai) return;
    _hasil
      ..future.ignore()
      ..completeError(sebab);
    _bersih();
  }

  /// Rapat di detik-detik pertama, lalu makin jarang.
  void _detak() {
    if (_usai) return;
    for (final p in _pelari.where((p) => p.soket != null && _kini - p.terakhir > batasSambung.inMilliseconds).toList()) {
      _pelari.remove(p);
      p.buang();
    }
    if (_kini > batas.inMilliseconds) return _gagal(TidakSampai(_tertutup));
    // Terlambat berarti app sendiri yang sedang sibuk, bukan jaringannya yang macet: kiriman yang sudah tiba dibaca dulu.
    final telat = _detakPada != null && _kini - _detakPada! > 250;
    if (!telat) unawaited(_luncurkan());
    final jarak = _kini < 1500 ? 300 : (_kini < 5000 ? 500 : 1000);
    _ulang?.cancel();
    final tunda = telat ? 100 : jarak;
    _detakPada = _kini + tunda;
    _ulang = Timer(Duration(milliseconds: tunda), _detak);
  }

  /// Macet: sudah terbuka, tapi tidak menerima apa pun lebih lama dari yang wajar untuk jaringan itu.
  /// sshd menyapa lebih dulu, jadi yang belum menerima satu byte pun lebih cepat dicurigai. Yang lama tidak ditutup, hanya disaingi.
  bool _macet(_Pelari p) => _kini - p.terakhir > max(p.terakhir == p.buka ? 700 : 1200, 4 * (p.buka - p.mulai));

  Future<void> _luncurkan() async {
    final terbuka = _pelari.where((p) => p.soket != null);
    // Paling banyak tiga jabat tangan sekaligus: sshd baru menghukum alamat yang terlalu sering membuka lalu pergi.
    if (terbuka.any((p) => !_macet(p)) || terbuka.length >= 3) return;
    final p = _Pelari(_kini);
    _pelari.add(p);
    bool basi() => _usai || !_pelari.contains(p);
    var beda = false;
    try {
      final tugas = p.tugas = await Socket.startConnect(tujuan.alamat, tujuan.port);
      // Yang dibatalkan melaporkan galat juga; tanpa ini galat itu tidak ada yang menerima.
      tugas.socket.ignore();
      if (basi()) return tugas.cancel();
      final mentah = await tugas.socket.timeout(batasSambung);
      if (basi()) return mentah.destroy();
      p.buka = p.terakhir = _kini;
      _catat(p, 'terbuka');
      final soket = p.soket = _Soket(mentah, () => p.terakhir = _kini);
      // Yang belum terbuka tidak diperlukan lagi.
      for (final q in _pelari.where((q) => q.soket == null).toList()) {
        _pelari.remove(q);
        q.buang();
      }
      final masuk = Completer<void>();
      final klien = p.klien = SSHClient(
        soket,
        username: tujuan.akun,
        identities: [identitas],
        keepAliveInterval: null,
        handshakeTimeout: batasSambung,
        authTimeout: batasSambung,
        algorithms: SSHAlgorithms(hostkey: tujuan.algoritma),
        onAuthenticated: masuk.complete,
        onVerifyHostKey: (_, sidik) {
          beda = utf8.decode(sidik) != tujuan.sidikHost;
          _catat(p, 'identitas');
          return !beda;
        },
      );
      unawaited(klien.done.then((_) {
        if (!masuk.isCompleted) masuk.completeError(const SocketException('closed'));
      }, onError: (Object e) {
        if (!masuk.isCompleted) masuk.completeError(e);
      }));
      await masuk.future;
      _catat(p, 'masuk');
      if (basi()) return;
      // Kunci diterima: jaringannya jelas hidup, jadi yang lain ditutup sebelum sempat menjalankan apa pun di server.
      _ulang?.cancel();
      final bolakBalik = p.buka - p.mulai;
      for (final q in _pelari.where((q) => !identical(q, p)).toList()) {
        _pelari.remove(q);
        q.buang();
      }
      final sesi = await klien.execute(_perintah).timeout(batasSambung);
      if (basi()) return;
      _pelari.remove(p);
      _hasil.complete(_JalurSsh(p, sesi, max(30, bolakBalik)));
      _bersih();
    } catch (e) {
      _catat(p, 'gagal ${e.runtimeType}');
      if (basi()) return;
      _pelari.remove(p);
      p.buang();
      if (beda) return _gagal(const IdentitasBeda());
      if (e is SSHAuthFailError && ++_ditolak >= 2) return _gagal(const KunciDitolak());
      _tertutup = e is SocketException && (e.osError?.errorCode == 111 || e.osError?.errorCode == 61);
      if (!(_ulang?.isActive ?? false)) {
        _detakPada = null;
        _ulang = Timer(const Duration(milliseconds: 300), _detak);
      }
    }
  }
}

class _JalurSsh implements Jalur {
  _JalurSsh(this._p, this._sesi, this.lamaBolakBalik) {
    // Klien yang rusak tidak selalu menutup alirannya sendiri.
    unawaited(_p.klien!.done.then((_) => _akhir(), onError: (Object _) => _akhir()));
    _sesi.stdout.listen(_keluar.add, onError: (Object _) => _akhir(), onDone: _akhir);
    _sesi.stderr.listen((_) {}, onError: (Object _) {});
  }
  final _Pelari _p;
  final SSHSession _sesi;
  @override
  final int lamaBolakBalik;
  final _keluar = StreamController<Uint8List>();

  void _akhir() {
    if (!_keluar.isClosed) unawaited(_keluar.close());
  }

  @override
  Stream<Uint8List> get masuk => _keluar.stream;
  @override
  void kirim(List<int> data) => _sesi.stdin.add(data is Uint8List ? data : Uint8List.fromList(data));
  @override
  Future<void> ketuk() => _p.klien!.ping();
  @override
  void tutup() {
    _akhir();
    _p.buang();
  }
}
