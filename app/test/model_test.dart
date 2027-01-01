// Layar model dan kredit: mengurutkan, mencari, menyaring, rincian, favorit, model mati, dan batas harian.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 350));
  await t.pump(const Duration(milliseconds: 350));
}

Future<void> tekan(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pump();
  await t.tap(f);
  await maju(t);
}

Future<RuangChat?> model(WidgetTester t, {bool diChat = false, void Function()? dulu}) async {
  t.view
    ..physicalSize = const Size(400, 1600)
    ..devicePixelRatio = 1;
  addTearDown(t.view.reset);
  p = Panggung()..pesan(beranda);
  dulu?.call();
  final r = diChat ? p.server.buka(chatA) : null;
  if (diChat) p.pesan(selesai().pesan);
  await pasang(t, p, LayarModel(server: p.server, ruang: r, awal: modelUji()));
  return r;
}

/// Nama model dari atas ke bawah.
List<String> urutan(WidgetTester t) {
  final semua = [for (final m in (modelUji()['models']! as List).cast<Isi>()) m['id']! as String];
  final ada = [for (final id in semua) if (find.text(id).evaluate().isNotEmpty) (id, t.getTopLeft(find.text(id)).dy)]..sort((a, b) => a.$2.compareTo(b.$2));
  return [for (final x in ada) x.$1];
}

Future<void> kredit(WidgetTester t, {num batas = 2, bool? rem}) async {
  p = Panggung()..pesan(beranda);
  var kini = batas;
  p.hub.jawab = (m) {
    if (m['t'] == 'limits.set') {
      kini = m['daily'] as num? ?? kini;
      rem = m['brake'] as bool? ?? rem;
    }
    return switch (m['t']) { 'account' => {...kreditUji(), 'daily': kini, 'brake': ?rem}, 'limits.set' => const <String, Object?>{}, _ => null };
  };
  await pasang(t, p, LayarKredit(server: p.server, kini: kiniUji));
  await maju(t);
}

void main() {
  test('panjang konteks dan biaya minimum dibaca dari tulisan server, dalam dua bahasa', () {
    double k(Object? x) => panjangKonteks({'facts': {'context': x}});
    expect([k('400k'), k('1,05jt'), k('1.05M'), k('10jt'), k('512'), k('belum diketahui'), k(null), panjangKonteks({})], [400000, 1050000, 1050000, 10000000, 512, 0, 0, 0]);
    expect([biayaMinimum({'price': '0,03/1jt · min 0,01'}), biayaMinimum({'price': '0.03/1M · min 0.01'}), biayaMinimum({'price': '0,03/1jt · min ?'}), biayaMinimum({'price': 'tarif belum diketahui'}), biayaMinimum({})], ['0,01', '0.01', null, null, null]);
  });

  testWidgets('urutan: termurah dulu, konteks terbesar kalau dipilih, dan yang mati selalu di bawah', (t) async {
    await model(t);
    expect(urutan(t), ['gpt-5.6-luna', 'deepseek-v4.1-flash', 'gpt-6.1-terra', 'claude-sonnet-5', 'gpt-6.1-sol', 'gpt-6.3-astra']);
    await tekan(t, find.text(t0.konteksTerbesar));
    expect(urutan(t), ['deepseek-v4.1-flash', 'gpt-6.1-sol', 'gpt-5.6-luna', 'gpt-6.1-terra', 'claude-sonnet-5', 'gpt-6.3-astra']);
    await tekan(t, find.text(t0.bacaGambar));
    expect(urutan(t), isNot(contains('deepseek-v4.1-flash')));
    await bongkar(t);
  });

  testWidgets('tercepat dan terpopuler memakai angka router; yang belum terukur menyusul', (t) async {
    await model(t);
    await tekan(t, find.text(t0.tercepat));
    expect(urutan(t).take(2), ['claude-sonnet-5', 'gpt-5.6-luna']);
    await tekan(t, find.text(t0.terpopuler));
    expect(urutan(t).take(3), ['claude-sonnet-5', 'gpt-5.6-luna', 'deepseek-v4.1-flash']);
    await bongkar(t);
  });

  testWidgets('cari: beberapa kata, dan kalimatnya jelas kalau tidak ada', (t) async {
    await model(t);
    await t.enterText(find.byType(TextField), 'gpt 6.1');
    await maju(t);
    expect(urutan(t), ['gpt-6.1-terra', 'gpt-6.1-sol']);
    await t.enterText(find.byType(TextField), 'tidak ada');
    await maju(t);
    expect(urutan(t), isEmpty);
    expect(find.text(t0.modelTakKetemu), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('rincian: semua yang dikirim server tampil, dan bisa langsung dipakai', (t) async {
    await model(t);
    await tekan(t, find.bySemanticsLabel(t0.rincian('claude-sonnet-5')));
    for (final x in ['0,12 kredit per 1 juta token', '0,05 kredit per permintaan', '200k', '128k', 'Rendah sampai Tinggi', 'belum diketahui', 'bekerja · 99,2% berhasil · mulai menjawab 1,2 dtk · 84 token/dtk', t0.claudeMahal]) {
      expect(find.text(x), findsOneWidget, reason: x);
    }
    await tekan(t, find.text(t0.pakaiModel));
    expect(p.app.baca('baru:model'), 'claude-sonnet-5');
    expect(find.text(t0.modelTerakhir), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('favorit dan terakhir dipakai: di atas, tersimpan, dan setiap model muncul sekali', (t) async {
    await model(t);
    await tekan(t, find.bySemanticsLabel(t0.rincian('gpt-6.1-sol')));
    await tekan(t, find.text(t0.jadikanFavorit));
    await tekan(t, find.text('gpt-6.1-terra'));
    expect(urutan(t).take(3), ['gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-5.6-luna']);
    expect(urutan(t), hasLength(6));
    expect(p.app.baca('model:favorit'), 'gpt-6.1-sol');
    expect(p.app.baca('model:terakhir'), 'gpt-6.1-terra');
    await tekan(t, find.bySemanticsLabel(t0.rincian('gpt-6.1-sol')));
    await tekan(t, find.text(t0.lepasFavorit));
    expect(p.app.baca('model:favorit'), isNull);
    expect(find.text(t0.favorit), findsNothing);
    await bongkar(t);
  });

  testWidgets('model yang mati: ditanya dulu, dan batal tidak mengubah apa pun', (t) async {
    await model(t, diChat: true);
    await tekan(t, find.text('gpt-6.3-astra'));
    expect(find.text(t0.modelMatiTanya('gpt-6.3-astra')), findsOneWidget);
    await tekan(t, find.text(t0.batal));
    expect(kirim('set'), isEmpty);
    await tekan(t, find.text('gpt-6.3-astra'));
    await tekan(t, find.text(t0.tetapPakai));
    expect(kirim('set').last, containsPair('model', 'gpt-6.3-astra'));
    await bongkar(t);
  });

  testWidgets('server lama tanpa rincian: daftar dan pilihannya tetap jalan', (t) async {
    p = Panggung()..pesan(beranda);
    await pasang(t, p, LayarModel(server: p.server, awal: const {
      'auto': {'id': 'auto', 'name': 'Pintar', 'about': 'x'}, 'chosen': 'auto', 'thinking': 'medium',
      'models': [{'id': 'gpt-5.6-luna', 'credits': null, 'health': '', 'down': false}],
    }));
    expect(find.text(t0.konteksTerbesar), findsNothing);
    await tekan(t, find.bySemanticsLabel(t0.rincian('gpt-5.6-luna')));
    expect(find.text(t0.belumTahu), findsOneWidget);
    await tekan(t, find.text(t0.pakaiModel));
    expect(p.app.baca('baru:model'), 'gpt-5.6-luna');
    await bongkar(t);
  });

  testWidgets('kredit: paket diurutkan dari yang paling dulu hangus', (t) async {
    await kredit(t);
    expect(t.getTopLeft(find.text('1,5 kredit')).dy, lessThan(t.getTopLeft(find.text('3,6 kredit')).dy));
    expect(find.text(t0.tidakHangus), findsOneWidget);
    expect(find.text('${t0.tingkatAkun}: Perak'), findsOneWidget);
    await bongkar(t);
  });

  Future<void> isiBatas(WidgetTester t, String x) async {
    await tekan(t, find.text(t0.batasHarianJudul));
    await t.enterText(find.byType(TextField), x);
    await maju(t);
    await tekan(t, find.text(t0.simpan));
    await maju(t);
  }

  testWidgets('batas harian: menurunkan langsung, menaikkan dan mematikan perlu kunci layar', (t) async {
    await kredit(t);
    p.hp.kunci = false;
    await isiBatas(t, '1,5');
    expect(kirim('limits.set').single['daily'], 1.5);
    expect(find.text(t0.batasHarianIsi('1,5')), findsOneWidget);
    await isiBatas(t, '9');
    await tekan(t, find.text(t0.batasHarianJudul));
    await tekan(t, find.text(t0.matikanBatas));
    expect(kirim('limits.set'), hasLength(1));
    p.hp.kunci = true;
    await isiBatas(t, '9');
    expect(kirim('limits.set').last['daily'], 9);
    await tekan(t, find.text(t0.batasHarianJudul));
    await tekan(t, find.text(t0.matikanBatas));
    expect(kirim('limits.set').last['daily'], 0);
    expect(find.text(t0.batasHarianMati), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('giliran boros: mematikannya perlu kunci layar, menyalakannya tidak, dan server lama tidak menampilkannya', (t) async {
    await kredit(t);
    expect(find.text(t0.remBoros), findsNothing);
    await bongkar(t);
    await kredit(t, rem: true);
    expect(find.text(t0.remBorosNyala), findsOneWidget);
    p.hp.kunci = false;
    await tekan(t, find.text(t0.remBoros));
    expect(kirim('limits.set'), isEmpty);
    p.hp.kunci = true;
    await tekan(t, find.text(t0.remBoros));
    expect(kirim('limits.set').single['brake'], false);
    expect(find.text(t0.remBorosMati), findsOneWidget);
    p.hp.kunci = false;
    await tekan(t, find.text(t0.remBoros));
    expect(kirim('limits.set').last['brake'], true);
    expect(find.text(t0.remBorosNyala), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('batas harian: tulisan yang bukan angka tidak bisa disimpan', (t) async {
    await kredit(t, batas: 0);
    for (final x in ['', 'lima', '0', '-2', '1e9']) {
      await tekan(t, find.text(t0.batasHarianJudul));
      await t.enterText(find.byType(TextField), x);
      await maju(t);
      await t.tap(find.text(t0.simpan), warnIfMissed: false);
      await maju(t);
      expect(kirim('limits.set'), isEmpty, reason: x);
      await t.tapAt(const Offset(200, 20));
      await maju(t);
    }
    await bongkar(t);
  });
}
