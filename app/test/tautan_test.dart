// Pratinjau tautan di bawah jawaban: yang diambil sendiri, yang menunggu diketuk, dan yang dimatikan.
library;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart' show Berjalan;
import 'package:griphub_code/bagian/pratinjau.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/tautan.dart';
import 'package:griphub_code/keadaan/uraian.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> get diminta => p.hub.terkirim.where((m) => m['t'] == 'link');
Future<void> maju(WidgetTester t, [int n = 6]) async {
  for (var i = 0; i < n; i++) {
    await t.pump(const Duration(milliseconds: 80));
  }
}

const gh = 'https://github.com/seseegy/pakar';
final hasil = <String, Object?>{
  '$gh/pull/48': {'kind': 'pr', 'title': 'Ekspor CSV di laporan', 'ref': 'seseegy/pakar #48', 'state': 'open'},
  '$gh/pull/44': {'kind': 'pr', 'title': 'Komponen tabel bersama', 'ref': 'seseegy/pakar #44', 'state': 'merged'},
  '$gh/issues/41': {'kind': 'issue', 'title': 'Angka retur tidak ikut dijumlah', 'ref': 'seseegy/pakar #41', 'state': 'closed'},
  'https://support.microsoft.com/excel': {'kind': 'site', 'title': 'Pemisah desimal di Excel'},
};

RuangChat siap(String jawaban, {Iterable<String> kuasa = const ['link', 'media'], Object? Function(Isi)? jawab}) {
  p = Panggung();
  final n = Naskah(chatA)
    ..user('Buka PR untuk ekspor CSV')
    ..langkah('c1', 'Menjalankan gh pr create', 'bash')
    ..teks(jawaban)
    ..usai()
    ..hidup();
  final r = p.server.buka(chatA);
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan(n.pesan)
    ..hub.jawab = jawab ??
        (m) => m['t'] != 'link'
            ? null
            : (hasil[m['url']] ?? {'t': 'error', 're': m['id'], 'code': 'no_chat', 'text': 'Judul tautan itu tidak bisa diambil.', 'retry': false});
  Berjalan.selisih = 0;
  return r;
}

const jawabanGithub = 'PR [ekspor CSV]($gh/pull/48) sudah kubuka. Ia menutup $gh/issues/41 dan memakai [tabel]($gh/pull/44).';
const jawabanSitus = 'Aturannya ada di [Excel](https://support.microsoft.com/excel) dan [RFC](https://www.rfc-editor.org/rfc/rfc4180).';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('alamat dikumpulkan dari jawaban: GitHub dulu, tanpa yang sama, kode, dan gambar', () {
    final l = tautanDi(uraikan('Lihat [a](https://a.id/x) dan https://a.id/x.\n\n- butir $gh/pull/1\n\n> kutipan https://b.id\n\n| a | b |\n|---|---|\n| https://c.id | x |\n\n```\nhttps://kode.id\n```\n\n![g](https://g.id/g.png)\n\n[surat](mailto:surat)'));
    expect(l, ['$gh/pull/1', 'https://a.id/x', 'https://b.id', 'https://c.id']);
  });

  test('yang dianggap GitHub sama dengan aturan server', () {
    for (final x in ['$gh/pull/12/files?x#y', 'https://www.github.com/a/b', 'https://github.com/a/b.js/issues/3#c', 'https://github.com/a/b/commit/0123abc', 'https://github.com/a/b/']) {
      expect(tautanGithub(x), isTrue, reason: x);
    }
    for (final x in ['https://github.com/a', 'https://github.com/a/b/tree/main', 'https://github.com/a/b/pull/0', 'https://github.com/a/b/pull/1x', 'https://github.com.jahat.id/a/b', 'https://gist.github.com/a/b', 'https://contoh.id/github.com/a/b']) {
      expect(tautanGithub(x), isFalse, reason: x);
    }
  });

  for (final gelap in [true, false]) {
    final akhir = gelap ? '' : '-terang';
    testWidgets('gambar acuan ${gelap ? 'gelap' : 'terang'}', (t) async {
      final r = siap(jawabanGithub);
      await pasang(t, p, LayarChat(ruang: r), gelap: gelap);
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/113-tautan-github$akhir.png'));
      await t.longPress(find.text('Komponen tabel bersama'));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/114-tautan-pilihan$akhir.png'));
      await bongkar(t);
    });
  }

  testWidgets('situs lain tidak diambil sebelum diketuk, dan tingginya tidak berubah', (t) async {
    final r = siap(jawabanSitus);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(diminta, isEmpty);
    expect(find.text(t0.tautanKetuk), findsNWidgets(2));
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/115-tautan-situs.png'));
    final semula = t.getRect(find.byType(DeretTautan));
    await t.tap(find.text('support.microsoft.com/excel'));
    await maju(t);
    expect([for (final m in diminta) (m['url'], m['open'])], [('https://support.microsoft.com/excel', true)]);
    expect(find.text('Pemisah desimal di Excel'), findsOneWidget);
    await t.tap(find.text('rfc-editor.org/rfc/rfc4180'));
    await maju(t);
    expect(find.text(t0.tautanGagal), findsOneWidget);
    expect(t.getRect(find.byType(DeretTautan)), semula);
    // Setelah judulnya ada, atau gagal, ketukan berikutnya membuka alamat utuhnya dulu.
    await t.tap(find.text('rfc-editor.org/rfc/rfc4180'));
    await maju(t);
    expect(find.text('https://www.rfc-editor.org/rfc/rfc4180'), findsOneWidget);
    expect(diminta.length, 2);
    await bongkar(t);
  });

  testWidgets('GitHub diambil sekali, tanpa tanda ketukan, dan tidak diminta lagi saat chatnya dibuka ulang', (t) async {
    final r = siap(jawabanGithub);
    for (var i = 0; i < 2; i++) {
      await pasang(t, p, LayarChat(ruang: r));
      await maju(t);
      expect(find.text('Ekspor CSV di laporan'), findsOneWidget);
      await t.pumpWidget(const SizedBox());
    }
    expect(diminta.length, 3);
    expect(diminta.every((m) => !m.containsKey('open')), isTrue);
    await bongkar(t);
  });

  testWidgets('lebih dari empat: tiga dulu, sisanya di balik lainnya dan belum diminta', (t) async {
    final r = siap([for (var i = 1; i <= 6; i++) '- $gh/pull/$i'].join('\n'));
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.byType(BarisTautan), findsNWidgets(3));
    expect(diminta.length, 3);
    await t.ensureVisible(find.text(t0.tautanLainnya(3)));
    await maju(t);
    await t.tap(find.text(t0.tautanLainnya(3)));
    await maju(t);
    expect(find.byType(BarisTautan, skipOffstage: false), findsNWidgets(6));
    await bongkar(t);
  });

  testWidgets('disalin dan dibagikan', (t) async {
    final salinan = <String>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'Clipboard.setData') salinan.add((m.arguments as Map)['text'] as String);
      return null;
    });
    final r = siap(jawabanGithub);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    for (final x in [t0.salinAlamat, t0.bagikan]) {
      await t.longPress(find.text('Ekspor CSV di laporan'));
      await maju(t);
      await t.tap(find.text(x));
      await maju(t, 14);
    }
    expect(salinan, ['$gh/pull/48']);
    expect(p.hp.teksDibagikan, ['$gh/pull/48']);
    await bongkar(t);
  });

  testWidgets('server lama atau dimatikan: jawabannya tampil seperti biasa, tanpa permintaan apa pun', (t) async {
    await pasang(t, p = Panggung(), const SizedBox());
    var r = siap(jawabanGithub, kuasa: const ['media']);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.byType(DeretTautan), findsNothing);
    expect(diminta, isEmpty);
    await bongkar(t);
    r = siap(jawabanGithub);
    p.app.tulis('pratinjau', 'mati');
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.byType(DeretTautan), findsNothing);
    expect(diminta, isEmpty);
    // Dinyalakan selagi chatnya terbuka.
    p.app.tulis('pratinjau', null);
    await maju(t);
    expect(find.byType(DeretTautan), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('sakelarnya di Pengaturan', (t) async {
    siap(jawabanGithub);
    await pasang(t, p, LayarPengaturan(server: p.server));
    await maju(t);
    await t.scrollUntilVisible(find.text(t0.pratinjauTautan), 200);
    await maju(t);
    expect(p.app.pratinjauTautan, isTrue);
    await t.tap(find.text(t0.pratinjauTautan));
    await maju(t);
    expect(p.app.pratinjauTautan, isFalse);
    await bongkar(t);
  });

  for (final (ukuran, huruf) in [(const Size(320, 568), 1.0), (const Size(360, 640), 2.0)]) {
    testWidgets('muat di ${ukuran.width.round()} x ${ukuran.height.round()}, huruf $huruf', (t) async {
      final r = siap(jawabanGithub);
      await pasang(t, p, LayarChat(ruang: r), ukuran: ukuran, huruf: huruf);
      await maju(t);
      expect(t.takeException(), isNull);
      await bongkar(t);
    });
  }
}
