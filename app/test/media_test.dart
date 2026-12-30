// Media satu chat: tab, halaman, pilihan per butir, dan lompat ke pesan yang belum dimuat.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart' show Berjalan;
import 'package:griphub_code/bagian/lampiran.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/gambar.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/gambar.dart';
import 'package:griphub_code/layar/media.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/foto.dart';
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t, [int n = 8]) async {
  for (var i = 0; i < n; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
    await t.pump(const Duration(milliseconds: 60));
  }
}

final kini = jam(21, 1), kemarin = kini - 86400000;
final gambar = [
  for (var i = 0; i < 7; i++) {'key': 'c$i:0', 'e': 'e$i', 'call': 'c$i', 'u': 'u1', 'i': 0, 'at': i < 3 ? kini : kemarin},
];
final berkas = [
  {'key': 'p:src/laporan/laporan.ts', 'e': 'e8', 'call': 'c8', 'u': 'u1', 'at': kini, 'path': 'src/laporan/laporan.ts', 'plus': 24, 'minus': 6},
  {'key': 'p:src/lama.ts', 'e': 'e7', 'call': 'c7', 'u': 'u1', 'at': kini, 'path': 'src/lama.ts', 'plus': 18, 'minus': 0, 'gone': true},
  {'key': 's:u1:0', 'e': 'u1', 'at': kini, 'name': 'contoh-laporan.csv', 'size': 49152},
  {'key': 's:u0:0', 'e': 'u0', 'at': kemarin, 'name': 'catatan-rapat.pdf', 'size': 900, 'gone': true},
];
final tautan = [
  {'key': 'https://github.com/seseegy/pakar/pull/48', 'e': 'a2', 'u': 'u1', 'at': kini, 'url': 'https://github.com/seseegy/pakar/pull/48', 'label': 'PR ekspor CSV'},
  {'key': 'https://www.rfc-editor.org/rfc/rfc4180', 'e': 'a1', 'u': 'u0', 'at': kemarin, 'url': 'https://www.rfc-editor.org/rfc/rfc4180'},
];

Isi entri(String e, String? up, List<Isi> v) => {'t': 'entry', 'chat': chatA, 'e': e, 'up': up, 'at': kini, 'v': v};

/// Chat yang riwayat lamanya, seratus giliran, belum dimuat.
RuangChat siap({Iterable<String> kuasa = const ['image', 'media'], int sekali = 60, Object? Function(Isi)? lain, bool lama = true}) {
  final folder = Directory.systemTemp.createTempSync('gambar-chat-');
  PemuatGambar.tempat = () => folder;
  p = Panggung();
  p.server.gambar.kosongkan();
  final r = p.server.buka(chatA);
  final warna = const [(60, 140, 90), (200, 120, 40), (70, 90, 200)];
  final isi = [for (final w in warna) base64Encode(File(fotoUji(90, 70, warna: w).jalur).readAsBytesSync())];
  final semua = [
    for (var i = 0; i < 100; i++) ...[
      entri('u$i', i == 0 ? null : 'a${i - 1}', [{'k': 'user', 'text': 'Pesan nomor $i'}]),
      entri('a$i', 'u$i', [{'k': 'text', 'md': 'Jawaban nomor $i'}]),
    ],
  ];
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan([
      for (final m in lama ? semua.skip(180) : semua.take(4)) m,
      {'t': 'snapshot', 'chat': chatA, 'tip': lama ? 'a99' : 'a1', 'set': setelan, 'older': lama, 'live': {'phase': 'idle', 'open': <Isi>[], 'text': '', 'question': null, 'queue': <Isi>[], 'jobs': <Isi>[], 'agents': <Isi>[]}},
    ])
    ..hub.jawab = (m) {
      if (lain?.call(m) case final x?) return x;
      switch (m['t']) {
        case 'media':
          final l = switch (m['kind']) { 'image' => gambar, 'file' => berkas, _ => tautan };
          final dari = m['after'] == null ? 0 : l.indexWhere((x) => x['key'] == m['after']) + 1;
          return {'items': l.skip(dari).take(sekali).toList(), 'more': dari + sekali < l.length};
        case 'image':
          final x = isi[int.parse((m['call']! as String).substring(1)) % 3];
          return {'mime': 'image/png', 'data': x, 'from': 0, 'size': x.length};
        case 'chat.older':
          final di = semua.indexWhere((x) => x['e'] == m['before']), dari = di > 100 ? di - 100 : 0;
          return {'entries': semua.sublist(dari, di), 'more': dari > 0};
        case 'diff':
          return {'items': <Isi>[]};
      }
      return null;
    };
  // Salam server menghitung selisih jam terhadap jam sungguhan.
  Berjalan.selisih = 0;
  return r;
}

Future<void> bukaMedia(WidgetTester t, RuangChat r, {bool gelap = true, Size ukuran = const Size(390, 844), double huruf = 1}) async {
  await pasang(t, p, LayarChat(ruang: r), gelap: gelap, ukuran: ukuran, huruf: huruf);
  await maju(t, 4);
  await t.tap(find.bySemanticsLabel(t0.menu));
  await maju(t);
  await t.ensureVisible(find.text(t0.media));
  await t.pump();
  await t.tap(find.text(t0.media));
  await maju(t, 10);
}

Finder tab(int i) => find.bySemanticsLabel(t0.mediaTab(i));

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('server lama: menunya tidak ada', (t) async {
    final r = siap(kuasa: const ['image']);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t, 4);
    await t.tap(find.bySemanticsLabel(t0.menu));
    await maju(t);
    expect(find.text(t0.muatUlang), findsOneWidget);
    expect(find.text(t0.media), findsNothing);
    await bongkar(t);
  });

  for (final gelap in [true, false]) {
    final akhir = gelap ? '' : '-terang';
    testWidgets('gambar acuan ${gelap ? 'gelap' : 'terang'}', (t) async {
      await bukaMedia(t, siap(), gelap: gelap);
      expect(find.byType(IsiGambar), findsNWidgets(7));
      await maju(t, 10);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/109-media-gambar$akhir.png'));
      await t.tap(tab(1));
      await maju(t, 10);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/110-media-berkas$akhir.png'));
      await t.tap(tab(2));
      await maju(t, 10);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/111-media-tautan$akhir.png'));
      await t.longPress(find.text('PR ekspor CSV'));
      await maju(t, 10);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/112-media-pilihan$akhir.png'));
      await bongkar(t);
    });
  }

  testWidgets('halaman berikutnya diminta selama layarnya belum penuh, tanpa yang dobel', (t) async {
    await bukaMedia(t, siap(sekali: 3));
    await maju(t, 10);
    expect([for (final m in kirim('media')) m['after']], [null, 'c2:0', 'c5:0']);
    expect(find.byType(IsiGambar), findsNWidgets(7));
    // Kembali ke tab yang sudah lengkap tidak meminta apa pun lagi.
    await t.tap(tab(1));
    await maju(t, 10);
    final n = kirim('media').length;
    await t.tap(tab(0));
    await maju(t);
    expect(kirim('media').length, n);
    await bongkar(t);
  });

  testWidgets('gambar dibuka di tempatnya; berkas yang diubah dibuka ke tinjauan; tautan ditanyakan dulu', (t) async {
    await bukaMedia(t, siap());
    await t.tap(find.byType(IsiGambar).at(4));
    await maju(t, 10);
    expect(find.byType(LayarGambar), findsOneWidget);
    expect(find.text(t0.keDari(5, 7)), findsOneWidget);
    await t.binding.handlePopRoute();
    await maju(t);
    await t.tap(tab(1));
    await maju(t);
    expect(find.text(t0.mediaTerhapus), findsOneWidget);
    await t.tap(find.text('laporan.ts'));
    await maju(t);
    expect(t.widget<LayarTinjau>(find.byType(LayarTinjau)).awal, 'src/laporan/laporan.ts');
    await t.binding.handlePopRoute();
    await maju(t);
    await t.tap(tab(2));
    await maju(t);
    String? dibuka;
    p.hp.saatBuka = (x) => dibuka = x;
    await t.tap(find.text('rfc-editor.org/rfc/rfc4180'));
    await maju(t);
    expect(find.text('https://www.rfc-editor.org/rfc/rfc4180'), findsOneWidget, reason: 'alamat utuhnya ditampilkan dulu');
    expect(dibuka, isNull);
    await t.tap(find.text(t0.buka));
    await maju(t);
    expect(dibuka, 'https://www.rfc-editor.org/rfc/rfc4180');
    await bongkar(t);
  });

  testWidgets('gambar disimpan dan dibagikan dari pilihannya, dan alamat disalin', (t) async {
    final salinan = <String>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'Clipboard.setData') salinan.add((m.arguments as Map)['text'] as String);
      return null;
    });
    await bukaMedia(t, siap());
    for (final x in [t0.simpanHp, t0.bagikan]) {
      await t.longPress(find.byType(IsiGambar).first);
      await maju(t);
      await t.tap(find.text(x));
      await maju(t, 10);
    }
    expect([for (final x in p.hp.keluar) (x.$1, x.$3)], [('simpan', 'image/png'), ('bagikan', 'image/png')]);
    await t.tap(tab(2));
    await maju(t);
    await t.longPress(find.text('PR ekspor CSV'));
    await maju(t);
    await t.tap(find.text(t0.salinAlamat));
    await maju(t, 14);
    expect(salinan, ['https://github.com/seseegy/pakar/pull/48']);
    await bongkar(t);
  });

  testWidgets('lompat ke pesan yang jauh: riwayatnya dimuat dulu, lalu chatnya terbuka di sana', (t) async {
    final r = siap();
    await bukaMedia(t, r);
    await t.tap(tab(1));
    await maju(t);
    expect(r.k.entri.any((x) => x.e == 'u1'), isFalse);
    await t.longPress(find.text('contoh-laporan.csv'));
    await maju(t);
    await t.tap(find.text(t0.lompatPesan));
    await maju(t, 14);
    expect(find.byType(LayarMedia), findsNothing);
    expect(kirim('chat.older').length, 2);
    final kotak = t.getRect(find.text('Pesan nomor 1'));
    expect(kotak.top, greaterThan(100));
    expect(kotak.bottom, lessThan(500));
    await bongkar(t);
  });

  testWidgets('lompat ke langkah yang tidak tampil sendiri: ke pesan yang memulainya; ke jawaban: ke jawabannya', (t) async {
    final r = siap(lama: false);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t, 4);
    expect(r.kunciDi(TitikChat({'e': 'zz', 'call': 'c5', 'u': 'u1'})), r.kunciDi(TitikChat({'e': 'u1'})));
    expect(r.kunciDi(TitikChat({'e': 'a1', 'u': 'u1'})), startsWith('teks:a1:'));
    expect(r.kunciDi(TitikChat({'e': 'zz'})), isNull);
    await bongkar(t);
  });

  testWidgets('pesannya sudah tidak ada, atau dibatalkan: tetap di sini, dan dikatakan', (t) async {
    final r = siap(lain: (m) => m['t'] == 'media' ? {'items': [if (m['kind'] == 'file') {'key': 's:zz:0', 'e': 'zz', 'at': kini, 'name': 'hilang.txt', 'size': 3}], 'more': false} : null);
    await bukaMedia(t, r);
    await t.tap(tab(1));
    await maju(t);
    Future<void> lompat() async {
      await t.longPress(find.text('hilang.txt'));
      await maju(t, 6);
      await t.tap(find.text(t0.lompatPesan));
      await t.pump();
    }

    final jawab = p.hub.jawab;
    p.hub.jawab = (m) => m['t'] == 'chat.older' ? null : jawab!(m);
    await lompat();
    await maju(t, 4);
    expect(find.text(t0.mencariPesan), findsOneWidget);
    await t.tap(find.text(t0.batal));
    await maju(t);
    expect(find.text(t0.mencariPesan), findsNothing);
    expect(p.app.kabar.value, isNull);
    p.hub.jawab = jawab;
    p.pesan([for (final m in kirim('chat.older').toList()) {'t': 'ok', 're': m['id'], 'data': jawab!(m)}]);
    await maju(t);
    await lompat();
    await maju(t, 14);
    expect(find.byType(LayarMedia), findsOneWidget);
    expect(p.app.kabar.value, t0.pesanTakKetemu);
    await t.pump(const Duration(seconds: 6));
    await bongkar(t);
  });

  testWidgets('kosong, gagal, dan putus dikatakan, dan bisa dicoba lagi', (t) async {
    var gagal = true;
    final r = siap(lain: (m) => m['t'] != 'media' ? null : (gagal ? {'t': 'error', 're': m['id'], 'code': 'internal', 'text': 'Servernya tersandung.', 'retry': true} : {'items': <Isi>[], 'more': false}));
    await bukaMedia(t, r);
    expect(find.text('Servernya tersandung.'), findsOneWidget);
    gagal = false;
    await t.tap(find.text(t0.cobaLagi));
    await maju(t);
    expect(find.text(t0.mediaKosong(0)), findsOneWidget);
    p.hub.fase(FaseSambung.mati);
    await maju(t);
    await t.tap(tab(2));
    await maju(t);
    expect(find.text(t0.putusJudul), findsWidgets);
    expect(t.takeException(), isNull);
    await bongkar(t);
  });

  for (final (ukuran, huruf) in [(const Size(320, 568), 1.0), (const Size(360, 640), 2.0), (const Size(844, 390), 1.0)]) {
    testWidgets('muat di ${ukuran.width.round()} x ${ukuran.height.round()}, huruf $huruf', (t) async {
      final r = siap();
      await pasang(t, p, LayarMedia(ruang: r, onTautan: (_) {}), ukuran: ukuran, huruf: huruf);
      await maju(t, 10);
      for (var i = 0; i < 3; i++) {
        await t.tap(tab(i));
        await maju(t);
        expect(t.takeException(), isNull);
      }
      await bongkar(t);
    });
  }
}
