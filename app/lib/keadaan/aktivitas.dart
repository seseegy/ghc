/// Aktivitas per hari WIB, dihitung server dari riwayat chat. App hanya menggambarnya; tingkat warnanya pun dari server,
/// jadi sama dengan `griphub stats` di terminal.
library;

import 'dart:convert';

import '../protokol/pesan.dart';

/// Tanggal tanpa jam, `2026-12-26`.
DateTime uraiHari(String h) => DateTime.parse('${h}T00:00:00Z');
String tulisHari(DateTime d) => d.toIso8601String().substring(0, 10);
String geserHari(String h, int n) => tulisHari(uraiHari(h).add(Duration(days: n)));

/// Senin 0, Minggu 6.
int hariKe(String h) => uraiHari(h).weekday - 1;

class HariAktif {
  HariAktif(Isi j)
      : hari = j['d']! as String,
        giliran = _bulat(j['turns']),
        chat = _bulat(j['chats']),
        berkas = _bulat(j['files']),
        commit = _bulat(j['commits']),
        kredit = j['credits'] as num?,
        ms = _bulat(j['ms']),
        model = j['model'] as String?,
        tingkat = [for (final x in j['l'] as List? ?? const []) (x as num).toInt().clamp(0, 4)];
  final String hari;
  final int giliran, chat, berkas, commit, ms;

  /// Null di endpoint khusus.
  final num? kredit;
  final String? model;

  /// Satu untuk setiap ukuran di [Aktivitas.ukuran].
  final List<int> tingkat;

  num nilai(String ukuran) => switch (ukuran) { 'output' => berkas + commit, 'credits' => kredit ?? 0, _ => giliran };
}

int _bulat(Object? x) => x is num ? x.round() : 0;

class RingkasAktif {
  RingkasAktif(Isi j)
      : total = j['total'] as num? ?? 0,
        minggu = j['week'] as num? ?? 0,
        lalu = j['before'] as num? ?? 0,
        puncak = switch (j['top']) { {'day': final String h, 'value': final num n} => (hari: h, nilai: n), _ => null };

  /// Setahun, minggu ini sampai sekarang, dan hari yang sama banyaknya di minggu lalu.
  final num total, minggu, lalu;
  final ({String hari, num nilai})? puncak;
}

class Aktivitas {
  Aktivitas(this.mentah)
      : kini = mentah['today']! as String,
        dari = mentah['from']! as String,
        ukuran = (mentah['by']! as List).cast(),
        folder = (mentah['folders'] as List? ?? const []).cast(),
        hari = {for (final x in (mentah['days']! as List).cast<Map<String, Object?>>()) x['d']! as String: HariAktif(x)},
        ringkas = {for (final MapEntry(key: k, value: v) in (mentah['sum']! as Map<String, Object?>).entries) k: RingkasAktif(v! as Isi)};

  /// Null kalau [tulisan] tidak terbaca, misalnya disimpan versi lain.
  static Aktivitas? baca(String? tulisan) {
    if (tulisan == null) return null;
    try {
      return Aktivitas(jsonDecode(tulisan) as Isi);
    } catch (_) {
      return null;
    }
  }

  final Isi mentah;

  /// Hari ini menurut server, dan Senin pertama di grafiknya.
  final String kini, dari;

  /// `turns`, `output`, dan `credits` kalau kreditnya dihitung.
  final List<String> ukuran;
  final List<String> folder;
  final Map<String, HariAktif> hari;
  final Map<String, RingkasAktif> ringkas;

  bool get kosong => hari.isEmpty;

  int tingkat(String h, String ukur) {
    final x = hari[h], i = ukuran.indexOf(ukur);
    return x == null || i < 0 || i >= x.tingkat.length ? 0 : x.tingkat[i];
  }

  /// Kolom minggu di grafik penuh, minggu ini termasuk.
  int get minggu => uraiHari(kini).difference(uraiHari(dari)).inDays ~/ 7 + 1;
}
