/// Membuka satu berkas proyek dari namanya: tulisan, gambar, atau pilihan kalau ada beberapa yang bernama sama.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/isi_dok.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/gambar.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import 'dok_sambungan.dart';
import 'gambar.dart';
import 'langkah.dart';
import 'rute.dart';

final _letak = RegExp(r':(\d{1,7})(?:[:-]\d{1,7})?$');

/// [sebutan] boleh diakhiri nomor baris, misalnya `src/bayar.ts:12`.
Future<void> bukaBerkas(BuildContext context, RuangChat r, String sebutan) async {
  final s = r.server, n = Navigator.of(context), t = context.t;
  if (!s.bisa.contains('read')) return s.saatKabar?.call(t.perluServer(t.lihatBerkas));
  final m = _letak.firstMatch(sebutan);
  final path = m == null ? sebutan : sebutan.substring(0, m.start);
  Future<Isi> potong([int? dari]) async => await s.minta('file.read', {'chat': r.chat, 'path': path, 'from': ?dari}) as Isi;
  final Isi d;
  try {
    d = await potong();
  } on GalatServer catch (e) {
    final pilihan = (e.data?['paths'] as List?)?.cast<String>() ?? const <String>[];
    if (pilihan.isEmpty || !context.mounted) return s.saatKabar?.call(e.teks);
    return bukaPilihan(context, judul: t.beberapaBerkas, isi: (tutup) => [
          for (final p in pilihan)
            BarisMenu(ikon: Ikon.berkas, judul: namaTerakhir(p), sub: p, onTap: () {
              tutup();
              unawaited(bukaBerkas(n.context, r, m == null ? p : '$p:${m[1]}'));
            }),
        ]);
  } on Terputus {
    return s.saatKabar?.call(t.putusJudul);
  }
  if (!n.mounted) return;
  final nyata = d['path']! as String;
  if (d['binary'] == true) return s.saatKabar?.call(t.berkasBinerIsi(namaTerakhir(nyata), t.ukuran(d['bytes']! as int)));
  if (d['mime'] != null) return n.push<void>(ruteKe<void>(LayarGambar(pemuat: s.gambar, chat: r.chat!, asal: [AsalGambar(path: nyata, i: 0)], judul: namaTerakhir(nyata))));
  return n.push<void>(ruteKe<void>(LayarKeluaran(
    sumber: SumberBerkas(potong, d),
    judul: namaTerakhir(nyata),
    samping: nyata.contains('/') ? nyata.substring(0, nyata.lastIndexOf('/')) : t.ukuran(d['bytes']! as int),
    nomor: 1,
    bahasa: nyata.contains('.') ? nyata.split('.').last.toLowerCase() : '',
    baris: m == null ? null : int.parse(m[1]!),
  )));
}

const _akhiran = {
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'jsonc', 'md', 'mdx', 'py', 'dart', 'kt', 'kts', 'java', 'go', 'rs', 'rb', 'php', 'css', 'scss', 'less', 'html', 'htm', 'yml', 'yaml', //
  'toml', 'ini', 'cfg', 'conf', 'env', 'lock', 'sh', 'bash', 'zsh', 'ps1', 'sql', 'txt', 'xml', 'svg', 'csv', 'log', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'swift', 'm', 'vue', 'svelte', 'astro', //
  'gradle', 'properties', 'proto', 'graphql', 'prisma', 'tf', 'lua', 'r', 'ex', 'exs', 'png', 'jpg', 'jpeg', 'gif', 'webp',
};
final _jalur = RegExp(r'^(?:\.{1,2}/|~?/)?(?:[\w@+.()\[\]-]+/)*[\w@+.()\[\]-]+(?::\d+(?:[:-]\d+)?)?$');

/// Tulisan di antara tanda petik terbalik yang menyebut berkas, bukan `console.log` atau nama perintah.
bool sebutanBerkas(String s) {
  if (s.length < 3 || s.length > 300 || !_jalur.hasMatch(s)) return false;
  final nama = s.replaceFirst(_letak, '').split('/').last;
  final titik = nama.lastIndexOf('.');
  if (titik < 0) return const {'Dockerfile', 'Makefile', 'LICENSE'}.contains(nama);
  final a = nama.substring(titik + 1).toLowerCase();
  // `console.log` dan `m.r` juga cocok bentuknya; tanpa folder, akhiran seperti itu dianggap kode.
  if (!s.contains('/') && const {'log', 'env', 'm', 'r', 'c', 'h', 'go', 'lock'}.contains(a)) return s == '.env' || (a == 'go' || a == 'c' || a == 'h' || a == 'lock') && RegExp(r'^[a-z0-9_-]+$').hasMatch(nama.substring(0, titik));
  return _akhiran.contains(a);
}
