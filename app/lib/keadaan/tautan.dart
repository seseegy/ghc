/// Judul dan status tautan di jawaban. Yang mengambilnya server, dan hasilnya hanya disimpan selama app terbuka.
library;

import 'package:flutter/foundation.dart';

import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import 'server.dart';
import 'uraian.dart';

class PratinjauTautan {
  PratinjauTautan(Isi x) : jenis = x['kind'] as String? ?? 'site', judul = x['title'] as String? ?? '', sebutan = x['ref'] as String?, keadaan = x['state'] as String?;

  /// `pr`, `issue`, `commit`, `repo`, atau `site`.
  final String jenis, judul;

  /// `pemilik/repo #12`.
  final String? sebutan;

  /// `open`, `draft`, `merged`, atau `closed`.
  final String? keadaan;
}

/// Aturannya sama dengan di server; yang lain ditolak server sebelum diketuk.
bool tautanGithub(String url) => RegExp(r'^https?://(?:www\.)?github\.com/[A-Za-z0-9][A-Za-z0-9-]*/[\w.-]+(?:/?$|[?#]|/(?:pull|issues)/[1-9]\d*(?![\w])|/commit/[0-9a-fA-F]{7,40}(?![\w]))').hasMatch(url);

String situsTautan(String url) => (Uri.tryParse(url)?.host ?? url).replaceFirst(RegExp(r'^www\.'), '');

/// Situs dan jalurnya, tanpa skema, query, dan fragmen.
String alamatPendek(String url) {
  final u = Uri.tryParse(url);
  return u == null ? url : '${situsTautan(url)}${u.path == '/' ? '' : u.path}';
}

/// Alamat web di sebuah jawaban, tanpa yang sama dua kali. GitHub lebih dulu, karena judulnya langsung tampil.
List<String> tautanDi(List<Blok> blok) {
  final ada = <String>{};
  void runs(List<Run> r) => ada.addAll([for (final x in r) if (x.tautan case final u? when u.startsWith('https://') || u.startsWith('http://')) u]);
  void jalan(List<Blok> l) {
    for (final b in l) {
      switch (b) {
        case Paragraf(:final isi) || Judul(:final isi) || Butiran(:final isi):
          runs(isi);
        case Kutipan(:final anak):
          jalan(anak);
        case Tabel(:final baris):
          for (final x in baris) {
            x.forEach(runs);
          }
        default:
      }
    }
  }

  jalan(blok);
  return [...ada.where(tautanGithub), ...ada.where((x) => !tautanGithub(x))];
}

class PemuatTautan {
  PemuatTautan(this.server);
  final Server server;
  bool get bisa => server.bisa.contains('link');

  static const _lama = Duration(minutes: 10), _paling = 200;
  final _ada = <String, (DateTime, PratinjauTautan)>{};
  final _jalan = <String, Future<PratinjauTautan?>>{};

  @visibleForTesting
  static DateTime Function() jam = DateTime.now;

  PratinjauTautan? segera(String url) {
    final x = _ada[url];
    return x == null || jam().difference(x.$1) > _lama ? null : x.$2;
  }

  /// [ketuk]: pengguna sendiri yang memintanya, jadi situs selain GitHub juga boleh. Null: tidak bisa diambil.
  Future<PratinjauTautan?> ambil(String chat, String url, {bool ketuk = false}) {
    if (segera(url) case final x?) return SynchronousFuture(x);
    return _jalan[url] ??= _minta(chat, url, ketuk).whenComplete(() {
      _jalan.remove(url)?.ignore();
    });
  }

  Future<PratinjauTautan?> _minta(String chat, String url, bool ketuk) async {
    try {
      final x = PratinjauTautan(await server.minta('link', {'chat': chat, 'url': url, if (ketuk) 'open': true}) as Isi);
      _ada[url] = (jam(), x);
      if (_ada.length > _paling) _ada.remove(_ada.keys.first);
      return x;
    } on GalatServer {
      return null;
    } on Terputus {
      return null;
    }
  }
}
