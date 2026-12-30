/// Cadangan milik app: setelan dan draf di HP ini. Chatnya ada di server, dan dicadangkan di sana dengan
/// `griphub backup`. Kunci SSH, alamat server, dan kunci layar tidak pernah ikut.
library;

import 'dart:convert';
import 'dart:typed_data';

import '../aplikasi.dart';
import 'pengatur_ingat.dart' show kunciIngat;
import 'suasana.dart' show kunciSuasana;

/// Setelan yang berguna di HP lain. Yang lain hanya catatan app sendiri, atau terikat pada HP ini.
final _ikut = ['tema', 'bahasa', 'gerak', 'rincian', 'kabar', 'pulau', 'rilis:periksa', 'baru:model', 'baru:berpikir', 'aktivitas:kartu', 'papan:warna', kunciSuasana, 'ingat:tenang', ...kunciIngat];
const _format = 1;
const jenisCadangan = 'application/json';

typedef Cadangan = ({int kapan, Map<String, String> setelan, Map<String, String> draf});

Future<Uint8List> susunCadangan(Aplikasi a, DateTime kini) async {
  final draf = <String, String>{};
  for (final s in a.servers) {
    draf.addAll(await s.simpanan?.semuaDraf() ?? const {});
  }
  return Uint8List.fromList(utf8.encode(const JsonEncoder.withIndent(' ').convert({
    'kind': 'griphub-app',
    'format': _format,
    'app': versiApp,
    'at': kini.millisecondsSinceEpoch,
    'settings': {for (final k in _ikut) k: ?a.baca(k)},
    'drafts': draf,
  })));
}

/// Null kalau bukan cadangan app ini. Format dari app yang lebih baru: [FormatException].
Cadangan? uraiCadangan(List<int> isi) {
  Object? j;
  try {
    j = jsonDecode(utf8.decode(isi));
  } on FormatException {
    return null;
  }
  if (j case {'kind': 'griphub-app', 'format': final int f}) {
    if (f > _format) throw const FormatException();
    if (j case {'at': final int kapan, 'settings': final Map<String, Object?> s, 'drafts': final Map<String, Object?> d}) {
      return (
        kapan: kapan,
        setelan: {for (final k in _ikut) if (s[k] case final String v when v.length <= 200) k: v},
        draf: {for (final MapEntry(key: k, value: v) in d.entries) if (v is String && v.isNotEmpty && RegExp(r'^[\w-]{1,80}$').hasMatch(k)) k: v},
      );
    }
  }
  return null;
}

/// Setelan yang sudah diatur berbeda di sini.
int bentrok(Aplikasi a, Cadangan c) => c.setelan.entries.where((x) => (a.baca(x.key) ?? x.value) != x.value).length;

/// Menggabungkan, tidak menimpa: draf yang sudah ada selalu tetap, dan setelan yang berbeda hanya diganti kalau [ganti].
/// Mengembalikan berapa yang ditulis.
Future<int> pulihkanCadangan(Aplikasi a, Cadangan c, {required bool ganti}) async {
  var n = 0;
  for (final MapEntry(key: k, value: v) in c.setelan.entries) {
    final kini = a.baca(k);
    if (kini == v || (kini != null && !ganti)) continue;
    a.tulis(k, v);
    n++;
  }
  for (final MapEntry(key: chat, value: teks) in c.draf.entries) {
    final d = a.serverUntuk(chat)?.simpanan;
    if (d == null || (await d.draf(chat)).isNotEmpty) continue;
    d.simpanDraf(chat, teks);
    n++;
  }
  return n;
}
