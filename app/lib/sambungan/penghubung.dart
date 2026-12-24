/// Sisi layar dari penjaga sambungan. Penjaganya berjalan di isolate sendiri.
library;

import 'dart:async';
import 'dart:isolate';
import 'dart:typed_data';

import '../protokol/pesan.dart';
import 'jalur_ssh.dart';
import 'kerja.dart';
import 'server.dart';

export 'kerja.dart' show FaseSambung, Kabar, KabarPesan, KabarSambung, SetelanKerja;

abstract class Penghubung {
  /// Dipasang sebelum [mulai].
  void Function(Kabar) saatKabar = (_) {};
  void mulai();
  void berhenti();
  void cobaSekarang();
  void bangun();
  void jaringan({required bool ada, bool berganti = false, bool siap = false});
  void kirim(Isi pesan);
  void setelan(SetelanKerja s);
  Future<void> tutup();
}

class _Awal {
  const _Awal(this.port, this.tujuan, this.titik, this.setelan);
  final SendPort port;
  final Tujuan tujuan;
  final Uint8List titik;
  final SetelanKerja setelan;
}

typedef _MintaTanda = ({int n, Uint8List data});

/// Menjalankan [Kerja] di isolate. Tanda tangan diminta balik ke isolate utama, karena chip HP dicapai lewat Android.
class PenghubungIsolate extends Penghubung {
  PenghubungIsolate({required this.tujuan, required this.titik, required this.tanda, required this._setelan});
  final Tujuan tujuan;
  final Uint8List titik;
  final Penanda tanda;
  SetelanKerja _setelan;

  Isolate? _iso;
  SendPort? _ke;
  final _dari = ReceivePort();
  final _tunda = <Object>[];
  bool _dibuka = false, _tutup = false;

  void _perintah(Object x) {
    final ke = _ke;
    if (ke != null) {
      ke.send(x);
    } else {
      _tunda.add(x);
      if (!_dibuka) unawaited(_buka());
    }
  }

  Future<void> _buka() async {
    _dibuka = true;
    _dari.listen((x) async {
      switch (x) {
        case final Kabar k:
          if (!_tutup) saatKabar(k);
        case final SendPort p:
          _ke = p;
          _tunda
            ..forEach(p.send)
            ..clear();
        case final _MintaTanda m:
          Uint8List? hasil;
          try {
            hasil = await tanda(m.data);
          } catch (_) {}
          _ke?.send((n: m.n, hasil: hasil));
        case [final Object e, final Object? s]:
          Zone.current.handleUncaughtError(e, StackTrace.fromString('$s'));
        case null:
          // Penjaganya mati sendiri: mulai yang baru supaya app tidak diam tanpa sambungan.
          if (_tutup) return;
          _ke = null;
          await Future<void>.delayed(const Duration(seconds: 1));
          if (_tutup) return;
          _iso = await Isolate.spawn(_jalankan, _Awal(_dari.sendPort, tujuan, titik, _setelan), onExit: _dari.sendPort, onError: _dari.sendPort);
          mulai();
      }
    });
    _iso = await Isolate.spawn(_jalankan, _Awal(_dari.sendPort, tujuan, titik, _setelan), onExit: _dari.sendPort, onError: _dari.sendPort);
  }

  @override
  void mulai() => _perintah('mulai');
  @override
  void berhenti() => _perintah('berhenti');
  @override
  void cobaSekarang() => _perintah('coba');
  @override
  void bangun() => _perintah('bangun');
  @override
  void jaringan({required bool ada, bool berganti = false, bool siap = false}) => _perintah((ada: ada, berganti: berganti, siap: siap));
  @override
  void kirim(Isi pesan) => _perintah(pesan);
  @override
  void setelan(SetelanKerja s) => _perintah(_setelan = s);

  @override
  Future<void> tutup() async {
    _tutup = true;
    _ke?.send('berhenti');
    await Future<void>.delayed(const Duration(milliseconds: 30));
    _iso?.kill();
    _dari.close();
  }
}

void _jalankan(_Awal a) {
  final terima = ReceivePort();
  final tunggu = <int, Completer<Uint8List>>{};
  var n = 0;
  Future<Uint8List> tanda(Uint8List data) {
    final c = Completer<Uint8List>();
    tunggu[++n] = c;
    a.port.send((n: n, data: data));
    return c.future;
  }

  final kerja = Kerja(pembuka: () => PembukaSsh(a.tujuan, identitasChip(a.titik, tanda)), setelan: a.setelan, kabar: a.port.send);
  terima.listen((x) {
    switch (x) {
      case 'mulai':
        kerja.mulai();
      case 'berhenti':
        kerja.berhenti();
      case 'coba':
        kerja.cobaSekarang();
      case 'bangun':
        kerja.bangun();
      case (:final bool ada, :final bool berganti, :final bool siap):
        if (!ada) {
          kerja.jaringanHilang();
        } else if (siap && !berganti) {
          kerja.jaringanSiap();
        } else {
          kerja.jaringanAda(berganti: berganti);
        }
      case (:final int n, :final Uint8List? hasil):
        final c = tunggu.remove(n);
        hasil == null ? c?.completeError(StateError('signature')) : c?.complete(hasil);
      case final SetelanKerja s:
        kerja.setelan = s;
      case final Map m:
        kerja.kirim(m.cast<String, Object?>());
    }
  });
  a.port.send(terima.sendPort);
}
