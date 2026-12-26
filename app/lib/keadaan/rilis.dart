/// Versi baru app: memeriksa daftar rilis di GitHub sehari sekali. Yang dikirim hanya permintaan halaman biasa, tanpa
/// data apa pun tentang HP, server, atau chatnya. APK-nya tidak pernah diunduh atau dipasang sendiri.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../aplikasi.dart';

const _daftar = 'https://api.github.com/repos/seseegy/ghc/releases?per_page=30';
const _awalan = 'app-v';

class RilisApp {
  const RilisApp(this.versi, this.catatan);
  final String versi, catatan;
  String get alamat => '$alamatRilis/tag/$_awalan$versi';
}

/// Lebih dari nol kalau [a] lebih baru. Yang bukan tiga angka dianggap paling lama.
int bandingkanVersi(String a, String b) {
  List<int> u(String s) => RegExp(r'^\d{1,6}(\.\d{1,6}){1,2}$').hasMatch(s) ? [for (final x in s.split('.')) int.parse(x), 0].take(3).toList() : const [-1, 0, 0];
  final x = u(a), y = u(b);
  for (var i = 0; i < 3; i++) {
    if (x[i] != y[i]) return x[i] - y[i];
  }
  return 0;
}

/// Rilis app yang paling baru di daftar itu. Paket server memakai repo yang sama dengan awalan lain.
RilisApp? rilisTerbaru(Object? daftar) {
  RilisApp? hasil;
  if (daftar is! List) return null;
  for (final x in daftar) {
    if (x is! Map || x['draft'] == true || x['prerelease'] == true) continue;
    final tag = x['tag_name'];
    if (tag is! String || !tag.startsWith(_awalan)) continue;
    final v = tag.substring(_awalan.length);
    if (bandingkanVersi(v, '0.0') <= 0 || (hasil != null && bandingkanVersi(v, hasil.versi) <= 0)) continue;
    final isi = x['body'];
    hasil = RilisApp(v, isi is String ? (isi.length > 20000 ? isi.substring(0, 20000) : isi).replaceAll('\r\n', '\n').trim() : '');
  }
  return hasil;
}

class PemeriksaRilis {
  PemeriksaRilis(this.app);
  final Aplikasi app;
  static const jeda = Duration(hours: 24);

  /// Mengambil isi alamat itu sebagai teks. Diganti di tes.
  static Future<String> Function(String alamat) ambil = _ambil;

  bool memeriksa = false;
  bool get otomatis => app.baca('rilis:periksa') != 'mati';

  /// Null kalau yang terpasang sudah yang terbaru.
  RilisApp? get tersedia {
    try {
      final x = jsonDecode(app.baca('rilis:ada') ?? 'null');
      if (x is! Map || bandingkanVersi(x['v'] as String, versiApp) <= 0) return null;
      return RilisApp(x['v'] as String, x['c'] as String);
    } on Object {
      return null;
    }
  }

  Future<void> kalauPerlu() async {
    if (!otomatis) return;
    final lalu = int.tryParse(app.baca('rilis:kapan') ?? '') ?? 0, kini = DateTime.now().millisecondsSinceEpoch;
    // Jam HP yang pernah maju tidak menahan pemeriksaannya selamanya.
    if (lalu <= kini && kini - lalu < jeda.inMilliseconds) return;
    await periksa();
  }

  /// False kalau tidak bisa diperiksa sekarang.
  Future<bool> periksa() async {
    if (memeriksa) return true;
    memeriksa = true;
    app.segarkan();
    try {
      final r = rilisTerbaru(jsonDecode(await ambil(_daftar)));
      if (app.dibuang) return false;
      app
        ..tulis('rilis:kapan', '${DateTime.now().millisecondsSinceEpoch}')
        ..tulis('rilis:ada', r == null ? null : jsonEncode({'v': r.versi, 'c': r.catatan}));
      return true;
    } on Object {
      return false;
    } finally {
      memeriksa = false;
      if (!app.dibuang) app.segarkan();
    }
  }

  static Future<String> _ambil(String alamat) async {
    final k = HttpClient()
      ..connectionTimeout = const Duration(seconds: 10)
      ..userAgent = 'griphub-code-app';
    try {
      final m = await k.getUrl(Uri.parse(alamat));
      m.headers.set(HttpHeaders.acceptHeader, 'application/vnd.github+json');
      final j = await m.close().timeout(const Duration(seconds: 15));
      if (j.statusCode != 200) throw HttpException('${j.statusCode}');
      final b = <int>[];
      await for (final x in j.timeout(const Duration(seconds: 15))) {
        b.addAll(x);
        if (b.length > 2 * 1024 * 1024) throw const HttpException('terlalu besar');
      }
      return utf8.decode(b);
    } finally {
      k.close(force: true);
    }
  }
}
