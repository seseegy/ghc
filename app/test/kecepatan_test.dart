// Kecepatan jawaban di bawah jawaban: isinya, cara melipatnya di layar sempit, dan server yang belum mengirimnya.
library;

import 'package:flutter/rendering.dart' show RenderParagraph;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/salin.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const model = 'deepseek-v4.1-flash-abliterated';

void main() {
  Future<void> buka(WidgetTester t, {double lebar = 390, double huruf = 1, bool en = false, bool gelap = true, Isi? tulis = const {'tokens': 1580, 'ms': 1000}, double kredit = .72, String model = model}) async {
    final p = Panggung(en: en), n = Naskah(chatA)
      ..user('Pemisahnya apa?')
      ..teks('Titik koma, supaya langsung terbaca di Excel.')
      ..usai(ms: 12000, kredit: kredit, model: model, tulis: tulis)
      ..hidup();
    final r = p.server.buka(n.chat);
    p
      ..pesan(beranda)
      ..pesan(n.pesan);
    await pasang(t, p, LayarChat(ruang: r), ukuran: Size(lebar, 844), huruf: huruf, gelap: gelap);
  }

  /// Tulisan di baris itu, dari atas ke bawah. Yang dipotong Flutter tidak akan terlihat utuh di sini.
  List<String> baris(WidgetTester t) {
    final semua = [for (final e in find.textContaining(RegExp('tok/s|dtk ·| 12 s|kredit|credits|$model|glm-5')).evaluate()) e.renderObject! as RenderParagraph];
    return [
      for (final p in semua) ...[
        if (p.didExceedMaxLines) 'TERPOTONG',
        ...p.text.toPlainText().split('\n'),
      ],
    ];
  }

  Rect kotak(WidgetTester t, String s) => t.getRect(find.textContaining(s));

  test('bulat mulai 100, satu desimal di bawahnya, sama dengan di CLI', () {
    String id(int token, int ms) => Teks.indonesia.kecepatan((token: token, ms: ms));
    expect([id(1580, 1000), id(42, 10000), id(9994, 100000), id(9996, 100000), id(50, 1000), id(1, 90000)], ['1.580 tok/s', '4,2 tok/s', '99,9 tok/s', '100 tok/s', '50,0 tok/s', '0,1 tok/s']);
    expect(const Teks(false).kecepatan((token: 1580, ms: 1000)), '1,580 tok/s');
    expect(const Teks(false).kecepatan((token: 42, ms: 10000)), '4.2 tok/s');
  });

  test('ringkasan dari server lama, atau yang bentuknya lain, tidak punya kecepatan', () {
    ({int token, int ms})? tulis(Object? x) => Ringkasan({'written': ?x}).tulis;
    expect(tulis(null), isNull);
    expect(tulis({'tokens': 0, 'ms': 10}), isNull);
    expect(tulis({'tokens': 10, 'ms': 0}), isNull);
    expect(tulis('cepat'), isNull);
    expect(tulis({'tokens': 10, 'ms': 5, 'baru': 1}), (token: 10, ms: 5));
  });

  testWidgets('layar lebar: satu baris, durasi dan kecepatan lebih dulu', (t) async {
    await buka(t, lebar: 800, model: 'glm-5');
    expect(baris(t), ['12 dtk · 1.580 tok/s · 0,72 kredit · glm-5']);
    await bongkar(t);
    await buka(t, lebar: 800, en: true, model: 'glm-5');
    expect(baris(t), ['12 s · 1,580 tok/s · 0.72 credits · glm-5']);
    await bongkar(t);
  });

  testWidgets('layar sempit: melipat dua di sebelah tombolnya', (t) async {
    await buka(t, model: 'glm-5');
    expect(baris(t), ['12 dtk · 1.580 tok/s', '0,72 kredit · glm-5']);
    expect(kotak(t, 'glm-5').left, greaterThan(t.getRect(find.byType(TombolIkon).last).right - 13));
    await bongkar(t);
  });

  for (final (lebar, huruf) in [(412.0, 1.0), (390.0, 1.0), (360.0, 1.0), (320.0, 1.0), (360.0, 1.5)]) {
    testWidgets('nama model yang panjang tetap utuh di lebar ${lebar.round()}, huruf $huruf', (t) async {
      await buka(t, lebar: lebar, huruf: huruf);
      expect(baris(t), ['12 dtk · 1.580 tok/s', '0,72 kredit · $model']);
      final k = kotak(t, model);
      expect(k.left >= 0 && k.right <= lebar, isTrue, reason: '$k');
      expect(k.top, greaterThanOrEqualTo(kotak(t, 'tok/s').bottom), reason: 'di bawah kecepatannya, bukan menimpanya');
      expect(t.takeException(), isNull);
      await bongkar(t);
    });
  }

  testWidgets('giliran yang hanya memanggil tool, dan server lama: durasi tanpa kecepatan', (t) async {
    await buka(t, model: 'glm-5', tulis: null);
    expect(baris(t), ['12 dtk · 0,72 kredit · glm-5']);
    expect(find.textContaining('tok/s'), findsNothing);
    await bongkar(t);
  });

  testWidgets('endpoint khusus: kecepatan tampil, kredit tidak', (t) async {
    await buka(t, kredit: 0);
    expect(find.textContaining('1.580 tok/s'), findsOneWidget);
    expect(find.textContaining('kredit'), findsNothing);
    expect(find.textContaining(model), findsOneWidget);
    await bongkar(t);
  });

  for (final gelap in [true, false]) {
    testWidgets('65-kecepatan ${gelap ? 'gelap' : 'terang'}', (t) async {
      await buka(t, lebar: 360, gelap: gelap);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/65-kecepatan${gelap ? '' : '-terang'}.png'));
      await bongkar(t);
    });
  }
}
