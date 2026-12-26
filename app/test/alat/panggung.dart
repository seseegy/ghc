/// Server sungguhan untuk tes: layanan griphub, sshd, dan router tiruan dari `test/fixtures/panggung-app.ts`. Di antara
/// app dan sshd ada penerus TCP yang bisa membeku atau memutus, sebagai pengganti jaringan HP.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';

/// Alasan melewati tes yang butuh server, atau null kalau semuanya ada.
final String? tanpaPanggung = !File('/usr/sbin/sshd').existsSync() || !Directory('../node_modules').existsSync() ? 'butuh sshd, Node, dan npm ci' : null;

class Panggung {
  Panggung._(this._p);
  final Process _p;
  final _jawab = <int, Completer<Map<String, dynamic>>>{};
  final kabar = <Map<String, dynamic>>[];
  final _siap = Completer<void>();
  late Map<String, dynamic> info;
  int _n = 0;

  static Future<Panggung> buka([Map<String, Object?> o = const {}, String naskah = '../test/fixtures/panggung-app.ts']) async {
    final p = Panggung._(await Process.start('node', [naskah, jsonEncode(o)]));
    p._p.stderr.transform(utf8.decoder).listen(stderr.write);
    p._p.stdout.transform(utf8.decoder).transform(const LineSplitter()).listen((b) {
      if (!b.startsWith('{')) return;
      final m = jsonDecode(b) as Map<String, dynamic>;
      if (m['event'] == 'ready') {
        p.info = m;
        p._siap.complete();
      } else if (m['re'] != null) {
        final c = p._jawab.remove(m['re'])!;
        m['error'] != null ? c.completeError(StateError(m['error'] as String)) : c.complete(m);
      } else {
        p.kabar.add(m);
      }
    });
    await p._siap.future.timeout(const Duration(seconds: 30));
    return p;
  }

  int get portSshd => info['port'] as int;
  String get proyek => info['project'] as String;

  Future<Map<String, dynamic>> minta(String t, [Map<String, Object?> m = const {}]) {
    final n = ++_n;
    final c = _jawab[n] = Completer();
    _p.stdin.writeln(jsonEncode({'do': t, 'n': n, ...m}));
    return c.future.timeout(const Duration(seconds: 30));
  }

  Future<void> naskah(List<(String, List<Map<String, Object?>>)> l, {bool tiap = false}) => minta('scripts', {'list': [for (final (w, s) in l) {'when': w, 'steps': s, if (tiap) 'each': true}]});

  Future<void> tutup() async {
    await _p.stdin.close();
    await _p.exitCode.timeout(const Duration(seconds: 20), onTimeout: () {
      _p.kill(ProcessSignal.sigkill);
      return -1;
    });
  }
}

/// [apa]: kalimat, atau fungsi yang membuatnya saat gagal.
Future<void> sampai(Object apa, FutureOr<bool> Function() ok, {Duration batas = const Duration(seconds: 20)}) async {
  final jam = Stopwatch()..start();
  while (!await ok()) {
    if (jam.elapsed > batas) fail('menunggu terlalu lama: ${apa is String Function() ? apa() : apa}');
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
}

/// Kunci P-256 dari openssl. Tanda tangannya DER, sama bentuknya dengan Android Keystore.
class KunciUji {
  KunciUji._(this._dir, this.titik);
  final Directory _dir;
  final Uint8List titik;
  int _n = 0;

  static KunciUji buat() {
    final d = Directory.systemTemp.createTempSync('kunci-');
    void jalan(List<String> a) {
      final r = Process.runSync('openssl', a);
      if (r.exitCode != 0) fail('openssl ${r.stderr}');
    }

    jalan(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', '${d.path}/k.pem']);
    jalan(['ec', '-in', '${d.path}/k.pem', '-pubout', '-outform', 'DER', '-out', '${d.path}/k.der']);
    final der = File('${d.path}/k.der').readAsBytesSync();
    return KunciUji._(d, Uint8List.sublistView(der, der.length - 65));
  }

  Future<Uint8List> tanda(Uint8List data) async {
    final f = File('${_dir.path}/t${_n++}')..writeAsBytesSync(data);
    final r = await Process.run('openssl', ['dgst', '-sha256', '-sign', '${_dir.path}/k.pem', f.path], stdoutEncoding: null);
    return Uint8List.fromList(r.stdout as List<int>);
  }

  void buang() => _dir.deleteSync(recursive: true);
}

/// Penerus TCP: [beku] = paket hilang tanpa kabar (sinyal mati), [putus] = semua soket ditutup.
class Penerus {
  late ServerSocket _s;
  final int tujuan;
  final _soket = <Socket>[];
  bool beku = false, tolak = false;
  Duration jeda = Duration.zero;
  int masuk = 0;

  /// Sambungan baru sebanyak ini dibiarkan diam selamanya, seperti paket yang hilang di tengah jabat tangan.
  int diam = 0;
  Penerus._(this.tujuan);
  int get port => _s.port;

  static Future<Penerus> buka(int tujuan) async {
    final j = Penerus._(tujuan);
    j._s = await ServerSocket.bind('127.0.0.1', 0);
    j._s.listen((a) async {
      j.masuk++;
      unawaited(a.done.catchError((_) {}));
      if (j.tolak) return a.destroy();
      if (j.diam > 0 || j.beku) {
        if (j.diam > 0) j.diam--;
        j._soket.add(a..listen((_) {}, onError: (_) {}));
        return;
      }
      final Socket b;
      try {
        b = await Socket.connect('127.0.0.1', tujuan);
      } catch (_) {
        return a.destroy();
      }
      j._soket.addAll([a, b]);
      unawaited(b.done.catchError((_) {}));
      for (final (x, y) in [(a, b), (b, a)]) {
        x.listen((d) {
          if (j.beku) return;
          j.jeda == Duration.zero ? y.add(d) : Timer(j.jeda, () => y.add(d));
        }, onDone: () => j.beku ? null : y.destroy(), onError: (_) => y.destroy());
      }
    });
    return j;
  }

  void putus() {
    for (final s in _soket) {
      s.destroy();
    }
    _soket.clear();
  }

  Future<void> tutup() async {
    putus();
    await _s.close();
  }
}
