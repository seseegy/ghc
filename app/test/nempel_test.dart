/// Nempel berubah bentuk: hitungannya, kapan ia berganti, ketukannya, dan bahwa ia tidak meminta gambar saat diam.
library;

import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/reduksi.dart';
import 'package:griphub_code/keadaan/sikap.dart';
import 'package:griphub_code/rupa/nempel.dart';
import 'package:griphub_code/rupa/nempel_bentuk.dart';
import 'package:griphub_code/rupa/nempel_gerak.dart';
import 'package:griphub_code/rupa/rupa.dart';

const md = Duration(milliseconds: 1);

Widget bungkus(SikapNempel s, {bool diam = false, bool besar = false, bool gelap = true}) =>
    Directionality(textDirection: TextDirection.ltr, child: Rupa(warna: gelap ? Warna.malam : Warna.siang, diam: diam, child: Center(child: Nempel(sikap: s, besar: besar))));

NempelState keadaan(WidgetTester t) => t.state<NempelState>(find.byType(Nempel));

/// Waktu berjalan dengan gambar 60 kali sedetik, seperti di HP.
Future<void> jalan(WidgetTester t, int ms) async {
  for (var i = 0; i < ms; i += 16) {
    await t.pump(md * 16);
  }
}

void main() {
  group('hitungan', () {
    test('setiap bentuk muat, bermata dua, dan semua pikselnya ikut bergerak', () {
      for (final MapEntry(key: nama, value: rows) in bentukNempel.entries) {
        expect(rows.length, 12, reason: nama);
        expect(rows.every((r) => r.length == 14), isTrue, reason: nama);
        expect(mataNempel[nama]!.length, 4, reason: nama);
        final b = BentukSiap(nama, true, CatNempel.biasa);
        final ada = {for (var y = 0; y < 12; y++) for (var x = 0; x < 14; x++) if (rows[y][x] != '.') (x, y)};
        expect({for (var i = 0; i < pikselNempel; i++) (b.x[i].toInt(), b.y[i].toInt())}, ada, reason: '$nama: tidak ada piksel yang hilang');
        expect({for (var i = 0; i < b.cx.length; i++) (b.cx[i].toInt(), b.cy[i].toInt())}.difference(ada), isEmpty, reason: nama);
      }
    });

    test('mulai tepat di bentuk lama dan berakhir tepat di bentuk baru, di setiap perpindahan', () {
      final g = GambarNempel(), pita = pitaCincin(true);
      void sama(BentukSiap b, String kapan, {bool cincin = false}) {
        for (var i = 0; i < pikselNempel; i++) {
          final x = cincin && i < b.cx.length ? b.cx[i] : b.x[i], y = cincin && i < b.cy.length ? b.cy[i] : b.y[i];
          expect(g.x[i], closeTo(x, .01), reason: '$kapan ${b.nama} piksel $i');
          expect(g.y[i], closeTo(y, .01), reason: '$kapan ${b.nama} piksel $i');
          expect(g.besar[i], closeTo(1, .01));
          expect(g.bulat[i], closeTo(0, .01));
        }
      }

      final semua = [for (final n in bentukNempel.keys) BentukSiap(n, true, CatNempel.biasa)];
      for (final a in semua) {
        final b = semua[(semua.indexOf(a) + 5) % semua.length];
        g.cair(a, b, 0);
        sama(a, 'awal cair');
        g.cair(a, b, 1);
        sama(b, 'akhir cair');
        g.keCincin(a, pita, 0, .3);
        sama(a, 'awal cincin', cincin: true);
        g.dariCincin(b, pita, 1, .7);
        sama(b, 'akhir cincin', cincin: true);
        g.lahir(b, 1);
        sama(b, 'akhir lahir');
      }
    });

    test('mata tidak pernah pecah: di setiap saat tetap satu kotak', () {
      final g = GambarNempel(), pita = pitaCincin(true);
      final a = BentukSiap('nempel', true, CatNempel.biasa), b = BentukSiap('gir', true, CatNempel.biasa);
      void utuh() {
        for (final m in [pikselNempel - 8, pikselNempel - 4]) {
          expect(g.x[m + 1] - g.x[m], closeTo(1, .01));
          expect(g.y[m + 2] - g.y[m], closeTo(1, .01));
          expect(g.bulat[m], 0);
        }
      }

      for (var t = 0.0; t <= 1; t += .05) {
        g.cair(a, b, t);
        utuh();
        g.keCincin(a, pita, t, t);
        utuh();
        g.dariCincin(b, pita, t, t);
        utuh();
      }
    });
  });

  testWidgets('diam: hanya berkedip, dan tidak ada gambar yang diminta di antaranya', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.tenang));
    await t.pump(md * 16);
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pump(const Duration(seconds: 3));
    expect(t.binding.hasScheduledFrame, isFalse);
    expect(keadaan(t).gambarDiminta, 0);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('langkah yang datang bertubi-tubi tidak membuatnya gelisah', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.menunggu));
    const s = [SikapNempel.membaca, SikapNempel.mencari, SikapNempel.menjalankan, SikapNempel.berpikir];
    for (var i = 0; i < 20; i++) {
      await t.pumpWidget(bungkus(s[i % 4]));
      await jalan(t, 250);
    }
    expect(keadaan(t).pergantian, lessThanOrEqualTo(3));
    // Setelah tenang ia menyusul ke keadaan yang terakhir.
    await jalan(t, 4000);
    expect(keadaan(t).tampak, 'awan');
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('keadaan yang bertahan diikuti setelah 0,7 detik, dan bentuknya tampil paling sedikit 1,5 detik', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.bekerja));
    await t.pumpWidget(bungkus(SikapNempel.berpikir));
    await jalan(t, 600);
    expect(keadaan(t).tampak, 'nempel');
    await jalan(t, 1000);
    expect(keadaan(t).tampak, 'awan');
    await t.pumpWidget(bungkus(SikapNempel.menulis));
    await jalan(t, 900);
    expect(keadaan(t).tampak, 'awan', reason: 'belum 1,5 detik');
    await jalan(t, 1600);
    expect(keadaan(t).tampak, 'pensil');
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('pertanyaan dan putus tidak menunggu; pertanyaan selalu Nempel', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.berpikir));
    await t.pumpWidget(bungkus(SikapNempel.bertanya));
    await jalan(t, 850);
    expect(keadaan(t).tampak, 'nempel');
    await t.pumpWidget(bungkus(SikapNempel.putus));
    await jalan(t, 850);
    expect(keadaan(t).tampak, 'colokan');
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('berganti saat masih jadi genangan: tujuannya diganti, tidak ada antrean gerak', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.berpikir));
    await t.pumpWidget(bungkus(SikapNempel.tenang));
    await jalan(t, 150);
    await t.pumpWidget(bungkus(SikapNempel.putus));
    await jalan(t, 720);
    expect(keadaan(t).tampak, 'colokan');
    expect(keadaan(t).pergantian, 1);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('menunggu model lebih dari 3 detik menjadi cincin, yang melambat setelah 20 detik', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.menunggu));
    await jalan(t, 2900);
    expect(keadaan(t).tampak, 'nempel');
    await jalan(t, 700);
    expect(keadaan(t).tampak, 'cincin');
    await jalan(t, 21000);
    final n = keadaan(t).gambarDiminta;
    await jalan(t, 3000);
    expect(keadaan(t).gambarDiminta, n, reason: 'jam gambarnya berhenti');
    expect(keadaan(t).tampak, 'cincin');
    await t.pumpWidget(bungkus(SikapNempel.menulis));
    await jalan(t, 1500);
    expect(keadaan(t).tampak, 'pensil');
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('selesai: centang sebentar, lalu Nempel yang tenang', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.menulis));
    await t.pumpWidget(bungkus(SikapNempel.selesai));
    await jalan(t, 900);
    expect(keadaan(t).tampak, 'centang');
    await jalan(t, 2200);
    expect(keadaan(t).tampak, 'nempel');
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('ketukan: mainan yang tidak pernah sama dua kali, lalu kembali; saat bertanya hanya melompat', (t) async {
    final getar = <String>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'HapticFeedback.vibrate') getar.add('${m.arguments}');
      return null;
    });
    addTearDown(() => t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    await t.pumpWidget(bungkus(SikapNempel.berpikir, besar: true));
    String? lalu;
    for (var i = 0; i < 6; i++) {
      await t.tap(find.byType(Nempel));
      await jalan(t, 850);
      final kini = keadaan(t).tampak;
      expect(AturNempel.mainanNempel, contains(kini));
      expect(kini, isNot(lalu));
      lalu = kini;
    }
    await jalan(t, 2600);
    expect(keadaan(t).tampak, 'awan');
    expect(getar.length, 6);
    // Diketuk di tengah gerak: gilirannya datang setelah yang ini tiba.
    await t.tap(find.byType(Nempel));
    await jalan(t, 600);
    await t.tap(find.byType(Nempel));
    await jalan(t, 1200);
    expect(AturNempel.mainanNempel, contains(keadaan(t).tampak));
    await jalan(t, 3000);
    await t.pumpWidget(bungkus(SikapNempel.bertanya, besar: true));
    await jalan(t, 850);
    await t.tap(find.byType(Nempel));
    await jalan(t, 400);
    expect(keadaan(t).tampak, 'nempel');
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('pertanyaan yang tiba menghentikan mainan', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.bekerja));
    await t.tap(find.byType(Nempel));
    await jalan(t, 900);
    await t.pumpWidget(bungkus(SikapNempel.bertanya));
    await jalan(t, 900);
    expect(keadaan(t).tampak, 'nempel');
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('gerak dikurangi: bentuknya langsung berganti dan tidak ada yang bergerak', (t) async {
    await t.pumpWidget(bungkus(SikapNempel.tenang, diam: true, besar: true));
    for (final s in SikapNempel.values) {
      await t.pumpWidget(bungkus(s, diam: true, besar: true));
      await t.pump(const Duration(seconds: 5));
      expect(t.binding.hasScheduledFrame, isFalse, reason: s.name);
    }
    expect(keadaan(t).gambarDiminta, 0);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('di balik layar lain ia berhenti', (t) async {
    Widget w(bool hidup) => TickerMode(enabled: hidup, child: bungkus(SikapNempel.berputar));
    await t.pumpWidget(w(true));
    await jalan(t, 500);
    await t.pumpWidget(w(false));
    await t.pump(md * 16);
    final n = keadaan(t).gambarDiminta;
    await jalan(t, 2000);
    expect(keadaan(t).gambarDiminta, n);
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('usapan di atas Nempel tetap menggulir daftar di belakangnya, dan ketukannya tidak bocor', (t) async {
    var bocor = 0;
    final g = ScrollController();
    await t.pumpWidget(Directionality(
      textDirection: TextDirection.ltr,
      child: Rupa(
        warna: Warna.malam,
        diam: false,
        child: Stack(children: [
          Positioned.fill(child: ListView(controller: g, children: [for (var i = 0; i < 40; i++) GestureDetector(onTap: () => bocor++, child: SizedBox(height: 60, child: Text('$i')))])),
          const Positioned(left: 20, bottom: 100, child: Nempel(sikap: SikapNempel.tenang)),
        ]),
      ),
    ));
    await t.drag(find.byType(Nempel), const Offset(0, -200));
    await jalan(t, 100);
    expect(g.offset, greaterThan(100));
    await t.tap(find.byType(Nempel));
    await jalan(t, 850);
    expect(bocor, 0);
    expect(AturNempel.mainanNempel, contains(keadaan(t).tampak));
    await t.pumpWidget(const SizedBox());
  });

  test('keadaan kerja agent menjadi sikap', () {
    SikapNempel s(String fase, {String? alat, bool coba = false}) {
      final k = KeadaanChat('c');
      k.terapkan({'t': 'state', 'chat': 'c', 'phase': fase, if (coba) 'retry': {'until': 1, 'attempt': 1, 'of': 3, 'why': 'x'}});
      if (alat != null) k.buka['a'] = LangkahBuka('x', alat, 0, '');
      return sikapKerja(k);
    }

    expect(s('waiting'), SikapNempel.menunggu);
    expect(s('thinking'), SikapNempel.berpikir);
    expect(s('writing'), SikapNempel.menulis);
    expect(s('queued'), SikapNempel.antre);
    expect(s('thinking', coba: true), SikapNempel.antre);
    expect(s('tests'), SikapNempel.menjalankan);
    for (final (a, x) in [('read', SikapNempel.membaca), ('grep', SikapNempel.mencari), ('web_search', SikapNempel.mencari), ('edit', SikapNempel.menulis), ('bash', SikapNempel.menjalankan), ('mcp__db__query', SikapNempel.menjalankan)]) {
      expect(s('tools', alat: a), x, reason: a);
    }
    expect(s('tools'), SikapNempel.bekerja);
  });

  // Gerak itu sendiri sebagai gambar acuan: satu lembar per tema.
  for (final gelap in [true, false]) {
    testWidgets('lembar gerak ${gelap ? 'gelap' : 'terang'}', (t) async {
      await t.binding.setSurfaceSize(const Size(8 * 90, 4 * 84));
      addTearDown(() => t.binding.setSurfaceSize(null));
      await t.pumpWidget(CustomPaint(key: const ValueKey('lembar'), painter: _Lembar(gelap)));
      await expectLater(find.byKey(const ValueKey('lembar')), matchesGoldenFile('emas/nempel-gerak${gelap ? '' : '-terang'}.png'));
    });
  }
}

class _Lembar extends CustomPainter {
  const _Lembar(this.gelap);
  final bool gelap;
  @override
  void paint(Canvas c, Size size) {
    c.drawPaint(ui.Paint()..color = (gelap ? Warna.malam : Warna.siang).latar);
    final g = GambarNempel(), cap = CapNempel(), pita = pitaCincin(gelap);
    BentukSiap b(String n, [CatNempel cat = CatNempel.biasa]) => BentukSiap(n, gelap, cat);
    final isi = <void Function(double)>[
      (t) => g.cair(b('nempel'), b('pembesar'), t),
      (t) => t < .5 ? g.keCincin(b('awan'), pita, t * 2, t) : g.dariCincin(b('gir'), pita, t * 2 - 1, t),
      (t) => g.lahir(b('nempel'), t),
      (t) => g.cair(b('kertas'), b('colokan', CatNempel.padam), t),
    ];
    for (final (y, f) in isi.indexed) {
      for (var x = 0; x < 8; x++) {
        f(x / 7);
        c
          ..save()
          ..translate(x * 90 + 10, y * 84 + 14);
        cap.lukis(c, g, 5);
        c.restore();
      }
    }
  }

  @override
  bool shouldRepaint(_Lembar l) => false;
}
