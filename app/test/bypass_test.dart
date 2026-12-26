// Mode Bypass di app: hanya bisa dipilih kalau server mengizinkan, dengan peringatan dan kunci layar, dan tidak pernah jadi bawaan.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/mode.dart';
import 'package:griphub_code/layar/rute.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> tekan(WidgetTester t, String x) async {
  await t.tap(find.text(x).last);
  await maju(t);
}

RuangChat siap(Naskah n, {bool boleh = true, Iterable<String> kuasa = const ['bypass'], String mode = 'ask_risky'}) {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan(n.pesan)
    ..pesan([
      {'t': 'set', 'chat': n.chat, 'set': {...setelan, 'mode': mode}},
    ])
    ..hub.jawab = (m) => switch (m['t']) {
          'modes' => {'bypass': boleh},
          'set' || 'chat.open' || 'chat.close' => <String, Object?>{},
          _ => null,
        };
  return r;
}

Future<void> bukaMode(WidgetTester t, [String cip = 'ask_risky']) async {
  await t.tap(find.widgetWithText(Cip, t0.mode(cip)));
  await maju(t);
  expect(find.text(t0.modeJudul), findsOneWidget);
}

Future<void> usai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 8));
  await bongkar(t);
}

void emas(String nama) => testWidgets('gambar $nama', (t) async {
      final jalan = nama.contains('bekerja'), nyala = jalan || nama.contains('nyala');
      final r = siap(jalan ? bekerja() : selesai(), mode: nyala ? 'bypass' : 'ask_risky', boleh: !nama.contains('mati'));
      for (final gelap in [true, false]) {
        await pasang(t, p, LayarChat(ruang: r), gelap: gelap);
        await maju(t);
        if (!nyala) await bukaMode(t);
        if (nama.contains('yakin') || nama.contains('cara')) await tekan(t, t0.mode('bypass'));
        await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama${gelap ? '' : '-terang'}.png'));
        await usai(t);
      }
    });

void main() {
  for (final x in ['60-mode-bypass', '61-mode-bypass-mati', '62-bypass-yakin', '63-bypass-cara-mati', '64-bypass-nyala', '65-bypass-bekerja']) {
    emas(x);
  }

  testWidgets('muat di layar kecil dengan huruf besar', (t) async {
    for (final (boleh, mode) in [(true, 'ask_risky'), (false, 'ask_risky'), (true, 'bypass')]) {
      final r = siap(selesai(), boleh: boleh, mode: mode);
      await pasang(t, p, LayarChat(ruang: r), ukuran: const Size(320, 568), huruf: 1.6);
      await maju(t);
      if (mode != 'bypass') {
        await bukaMode(t);
        await t.ensureVisible(find.text(t0.mode('bypass')));
        await tekan(t, t0.mode('bypass'));
      }
      expect(t.takeException(), isNull);
      await usai(t);
    }
  });

  testWidgets('diizinkan: peringatan dulu, lalu kunci layar, baru dikirim', (t) async {
    final r = siap(selesai());
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    await bukaMode(t);
    await tekan(t, t0.mode('bypass'));
    expect(find.text(t0.bypassJudul), findsOneWidget);
    expect(find.text(t0.bypassIsi), findsOneWidget);
    await tekan(t, t0.bypassTidak);
    expect(kirim('set'), isEmpty);

    // Menutup peringatannya, kunci yang salah, dan HP tanpa kunci layar: semuanya berarti tidak.
    await bukaMode(t);
    await tekan(t, t0.mode('bypass'));
    await t.binding.handlePopRoute();
    await maju(t);
    expect(kirim('set'), isEmpty);
    for (final kunci in [false, null]) {
      p.hp.kunci = kunci;
      await bukaMode(t);
      await tekan(t, t0.mode('bypass'));
      await tekan(t, t0.bypassYa);
      expect(kirim('set'), isEmpty);
    }
    expect(find.text(t0.bypassTanpaKunci), findsOneWidget);
    await t.pump(const Duration(seconds: 8));

    p.hp.kunci = true;
    await bukaMode(t);
    await tekan(t, t0.mode('bypass'));
    await tekan(t, t0.bypassYa);
    expect(kirim('set').single, allOf(containsPair('mode', 'bypass'), containsPair('chat', r.chat)));
    await usai(t);
  });

  testWidgets('belum diizinkan: barisnya tetap ada dan menjelaskan caranya, tanpa jalan untuk menyalakannya', (t) async {
    final r = siap(selesai(), boleh: false);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    await bukaMode(t);
    expect(find.text(t0.bypassMati), findsOneWidget);
    await tekan(t, t0.mode('bypass'));
    expect(find.text(perintahBypass), findsOneWidget);
    expect(find.text(t0.bypassYa), findsNothing);
    expect(kirim('set'), isEmpty);
    await usai(t);
  });

  testWidgets('server lama: barisnya menyebut perlu griphub yang lebih baru', (t) async {
    final r = siap(selesai(), kuasa: const ['fork', 'shell']);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    await bukaMode(t);
    expect(find.text(t0.perluServer(t0.bypassMode)), findsOneWidget);
    await tekan(t, t0.mode('bypass'));
    expect(find.text(t0.modeJudul), findsOneWidget, reason: 'tidak bisa ditekan');
    expect(kirim('modes'), isEmpty);
    await usai(t);
  });

  testWidgets('selama nyala tampak jelas, juga saat bekerja, dan satu ketukan mengembalikannya', (t) async {
    final r = siap(bekerja(), mode: 'bypass');
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.text(t0.bypassNyala), findsOneWidget);
    expect(find.textContaining(t0.modeKepala('bypass')), findsOneWidget);
    await tekan(t, t0.bypassBertanya);
    expect(kirim('set').single, containsPair('mode', 'ask_risky'));
    // Dimatikan dari server juga langsung terlihat.
    p.pesan([
      {'t': 'set', 'chat': r.chat, 'set': setelan},
    ]);
    await maju(t);
    expect(find.text(t0.bypassNyala), findsNothing);
    await usai(t);
  });

  testWidgets('chat yang dibuka lagi dari notifikasi selagi layarnya terbuka tetap mengikuti server', (t) async {
    final r = siap(selesai());
    await pasang(t, p, LayarChat(ruang: r), diam: false);
    await maju(t);
    final n = Navigator.of(t.element(find.byType(LayarChat)));
    unawaited(n.push(ruteKe<void>(LayarChat(ruang: r))));
    await maju(t);
    p.hub.terkirim.clear();
    n.pop();
    unawaited(n.push(ruteKe<void>(LayarChat(ruang: r))));
    await maju(t);
    await maju(t);
    expect(kirim('chat.close'), isEmpty);
    expect((r.dilihat, r.menonton), (true, true));
    await t.pumpWidget(const SizedBox());
    expect(kirim('chat.close'), hasLength(1), reason: 'ditutup sekali, setelah layar terakhirnya pergi');
    expect(r.dilihat, isFalse);
    await usai(t);
  });

  testWidgets('chat baru: hanya untuk satu chat berikutnya, dan tidak pernah tersimpan sebagai bawaan', (t) async {
    siap(selesai());
    p.app
      ..tulis('baru:folder', '/home/kamu/pakar')
      ..tulis('baru:mode', 'ask_all');
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await maju(t);
    await bukaMode(t, 'ask_all');
    await tekan(t, t0.mode('bypass'));
    expect(find.text(t0.bypassSekali), findsOneWidget);
    await tekan(t, t0.bypassYa);
    expect(find.widgetWithText(Cip, t0.mode('bypass')), findsOneWidget);
    expect(p.app.baca('baru:mode'), 'ask_all');
    p.app
      ..chatBaru('satu', '/home/kamu/pakar')
      ..chatBaru('dua', '/home/kamu/pakar');
    await maju(t);
    expect([for (final m in kirim('chat.new')) m['mode']], ['bypass', 'ask_all']);
    await usai(t);
  });
}
