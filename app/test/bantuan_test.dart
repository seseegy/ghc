/// Pusat bantuan: panduan di dalam app sama dengan yang di repo, bisa dibaca tanpa server, dan setiap "?" sampai di
/// bagian yang ada.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/bagian/perintah.dart';
import 'package:griphub_code/bagian/rel.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/bantuan.dart';
import 'package:griphub_code/keadaan/periksa.dart';
import 'package:griphub_code/keadaan/uraian.dart';
import 'package:griphub_code/layar/bantuan.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/mode.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/layar/mulai.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/layar/rute.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
String docs(bool id) => File('../docs/${id ? 'app.md' : 'app.en.md'}').readAsStringSync();
List<String> judulDocs(bool id) => [for (final b in docs(id).split('\n')) if (b.startsWith('## ')) b.substring(3)];

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<void> tekan(WidgetTester t, String x) async {
  await t.ensureVisible(find.text(x).last);
  await maju(t);
  await t.tap(find.text(x).last);
  await maju(t);
}

/// Chat [n] di layar, dengan server yang sudah tersambung.
LayarChat chat(Panggung p, Naskah n) {
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  return LayarChat(ruang: r, uji: const UjiDok());
}

String get bagianTerbuka => (find.byType(LayarBagian).evaluate().last.widget as LayarBagian).jangkar;

void main() {
  for (final id in [true, false]) {
    group(id ? 'panduan Indonesia' : 'panduan Inggris', () {
      late Panduan p;
      setUp(() => p = Panduan.urai(docs(id)));

      test('salinan di app sama persis dengan yang di docs', () {
        expect(File('bantuan/${id ? 'app.md' : 'app.en.md'}').readAsStringSync(), docs(id), reason: 'jalankan `npm run build` lalu simpan app/bantuan');
      });

      test('tidak lebih dari 50 KB', () => expect(utf8.encode(docs(id)).length, lessThanOrEqualTo(50 * 1024)));

      test('setiap bagian terbaca, dan versinya sesuai dengan app dan griphub di repo ini', () {
        expect([for (final b in p.bagian) b.judul], judulDocs(id));
        expect(p.bagian.every((b) => b.blok.isNotEmpty), isTrue);
        expect(docs(id), contains('app $versiApp '));
        expect(p.griphub, RegExp(r'^VERSI="(.*)"$', multiLine: true).firstMatch(File('../pasang.sh').readAsStringSync())![1]);
      });

      test('setiap tombol "?" dan tautan di dalam panduan menunjuk bagian yang ada', () {
        for (final x in Topik.values) {
          expect(p.cariJangkar(x.jangkar(id)), isNotNull, reason: x.name);
        }
        final dalam = [for (final m in RegExp(r'\]\(#([^)]+)\)').allMatches(docs(id))) m[1]!];
        expect(dalam.length, greaterThan(10));
        for (final x in dalam) {
          expect(p.cariJangkar(x), isNotNull, reason: x);
        }
        // Yang ke luar menjadi alamat utuh.
        final luar = [for (final b in p.bagian) for (final x in b.blok) ...tautan(x)].where((x) => jangkarDari(x) == null);
        expect(luar, contains('https://github.com/seseegy/ghc/blob/main/README.md#pasang'));
        expect(luar.every((x) => x.startsWith('https://')), isTrue);
      });

      test('pencarian menemukan kata di judul, isi, dan tabel', () {
        final judul = p.cari(id ? 'BIAYA model' : 'COST models');
        expect((judul.first.bagian.jangkar, judul.first.blok), (Topik.model.jangkar(id), 0));
        final isi = p.cari('tailscale').single;
        expect(isi.bagian.jangkar, Topik.menyambungkan.jangkar(id));
        expect(isi.bagian.blok[isi.blok].polos, contains('Tailscale'));
        expect(isi.cuplikan, contains('Tailscale'));
        final tabel = p.cari('griphub server log').where((x) => x.bagian.jangkar == Topik.masalah.jangkar(id)).single;
        expect((tabel.bagian.blok[tabel.blok] is Tabel, tabel.cuplikan.contains('griphub server log')), (true, true));
        // Tok/s, tempel dari keyboard, dan cadangan ada di panduan.
        for (final x in ['tok/s', 'GIF', id ? 'Cadangan app' : 'App backup']) {
          expect(p.cari(x), isNotEmpty, reason: x);
        }
        expect(p.cari('kata-yang-tidak-ada'), isEmpty);
        expect(p.cari('   '), isEmpty);
        for (final kata in ['server', 'chat', 'undo', 'a']) {
          for (final x in p.cari(kata)) {
            expect(x.cuplikan.length, lessThan(130));
            expect('${x.bagian.judul} ${x.cuplikan}'.toLowerCase(), contains(kata));
          }
        }
      });
    });
  }

  test('panduan Inggris punya bagian, daftar, tabel, dan kode yang sama dengan yang Indonesia', () {
    List<Object> bentuk(bool id) => [
          for (final b in Panduan.urai(docs(id)).bagian)
            [for (final x in b.blok) switch (x) { Tabel(:final baris) => 'tabel ${baris.length}', BlokKode(:final teks) => teks, Judul(:final tingkat) => 'judul $tingkat', _ => '${x.runtimeType}' }].join('\n'),
        ];
    expect(bentuk(false), bentuk(true));
    for (final x in Topik.values) {
      final [a, b] = [for (final id in [true, false]) (p: Panduan.urai(docs(id)), id: id)];
      expect(b.p.bagian.indexOf(b.p.cariJangkar(x.jangkar(false))!.bagian), a.p.bagian.indexOf(a.p.cariJangkar(x.jangkar(true))!.bagian), reason: x.name);
    }
  });

  test('judul di dalam blok kode bukan bagian, dan panduan yang kosong tidak menjatuhkan app', () {
    final p = Panduan.urai('# X\n\n## Satu\n\n```\n## bukan\n```\n\n## Dua, dan “tiga”\n\nIsi');
    expect([for (final b in p.bagian) b.jangkar], ['satu', 'dua-dan-tiga']);
    final kosong = Panduan.urai('');
    expect([kosong.bagian.length, kosong.griphub, kosong.cari('x').length], [0, '0.0.0', 0]);
  });

  test('setiap tanda, ikon, dan perintah di daftar punya arti di dua bahasa', () {
    for (final t in [Teks.indonesia, Teks.inggris]) {
      for (final x in LayarGestur.butir) {
        expect(t.butirArti(x.name), isNotEmpty, reason: x.name);
      }
      for (final x in LayarGestur.ikon) {
        expect(t.ikonArti(x.name), isNotEmpty, reason: x.name);
      }
      for (final x in perintahApp) {
        expect(t.perintahIsi(x), isNotEmpty, reason: x);
      }
      for (final x in Cek.values) {
        expect(t.cekNama(x.name), isNot(x.name));
      }
    }
    expect(Teks.indonesia.gesturDaftar.length, Teks.inggris.gesturDaftar.length);
  });

  testWidgets('daftar perintah di Bantuan sama dengan yang ada di chat', (t) async {
    final p = Panggung()..sapa(['activity']);
    await pasang(t, p, chat(p, selesai()));
    final semua = t.widget<SaranPerintah>(find.byType(SaranPerintah)).semua();
    expect([for (final x in semua) x.nama], unorderedEquals(perintahApp));
    await bongkar(t);
  });

  for (final id in [true, false]) {
    testWidgets('terbaca tanpa server dan tanpa sambungan: ${id ? 'Indonesia' : 'Inggris'}', (t) async {
      final p = Panggung(en: !id), teks = id ? Teks.indonesia : Teks.inggris;
      p.app.server = null;
      await pasang(t, p, const LayarBantuan(), ukuran: const Size(390, 2600));
      for (final x in judulDocs(id)) {
        expect(find.text(x), findsOneWidget, reason: x);
      }
      expect(find.text(teks.cekTanpaServer), findsOneWidget, reason: 'yang perlu server menyebut sebabnya');
      for (final x in judulDocs(id)) {
        await tekan(t, x);
        expect(find.byType(LayarBagian), findsOneWidget);
        expect(t.takeException(), isNull);
        await t.tap(find.bySemanticsLabel(teks.kembali).last);
        await maju(t);
      }
      expect(p.hub.terkirim, isEmpty);
      await bongkar(t);
    });
  }

  testWidgets('hasil pencarian membuka bagiannya tepat di tempat yang cocok', (t) async {
    final p = Panggung();
    await pasang(t, p, const LayarBantuan());
    await t.enterText(find.byType(EditableText), 'identitas server');
    await maju(t);
    expect(find.text(t0.panduan), findsNothing);
    await tekan(t, 'Kalau ada masalah');
    expect(bagianTerbuka, 'kalau-ada-masalah');
    final baris = find.textContaining('Identitas server berubah');
    expect(baris, findsOneWidget);
    // Daftarnya ada di bawah kalimat pembuka, dan pembukanya sudah tergulir ke atas.
    expect(t.getTopLeft(find.text('Server tidak bisa dihubungi')).dy, inInclusiveRange(90, 200));
    await t.tap(find.bySemanticsLabel(t0.kembali).last);
    await maju(t);
    await t.enterText(find.byType(EditableText), 'zzz');
    await maju(t);
    expect(find.text(t0.bantuanKosong), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('tautan ke bagian lain dibuka di app, yang ke luar di browser', (t) async {
    final p = Panggung();
    final dibuka = <String>[];
    p.hp.saatBuka = dibuka.add;
    await pasang(t, p, const LayarBagian('hyper-island-xiaomi-redmi-poco'));
    expect(find.text('Notifikasi dan sinyal putus'), findsOneWidget);
    expect(t.getTopLeft(find.text('Hyper Island (Xiaomi, Redmi, POCO)')).dy, lessThan(400));
    await pasang(t, p, const LayarBagian('menulis-pesan'));
    await t.tapOnText(find.textRange.ofSubstring('dinyalakan'));
    await maju(t);
    expect(bagianTerbuka, 'yang-harus-dinyalakan-di-server');
    await t.tapOnText(find.textRange.ofSubstring('batas keamanan'));
    await maju(t);
    expect(dibuka, ['https://github.com/seseegy/ghc/blob/main/docs/keamanan.md#layanan-dan-hp']);
    await bongkar(t);
  });

  final layar = <String, (Topik, Widget Function(Panggung), Future<void> Function(WidgetTester)?)>{
    'kartu izin': (Topik.izin, (p) => chat(p, izin()), null),
    'daftar mode': (Topik.izin, (p) => Builder(builder: (c) => GestureDetector(onTap: () => pilihMode(c, p.server, kini: 'ask_risky', pilih: (_) {}), child: const Text('buka'))), (t) => tekan(t, 'buka')),
    'model': (Topik.model, (p) => LayarModel(server: p.server, awal: modelUji()), null),
    'layanan mati': (Topik.masalah, (p) {
      final l = chat(p, selesai());
      p.hub.fase(FaseSambung.layananMati);
      return l;
    }, null),
    'tinjau': (Topik.tinjau, (p) {
      p.hub.jawab = (m) => m['t'] != 'diff' ? null : (m['path'] == null ? {'items': [{'id': 'i0', 'path': 'src/a.ts', 'action': 'edit', 'plus': 1, 'minus': 0, 'binary': false, 'touched': false, 'reviewed': false}]} : {'path': m['path'], 'id': 'i0', 'binary': false, 'patch': ['--- a/x', '+++ b/x', '@@ -1,1 +1,2 @@', ' a', '+b']});
      return LayarTinjau(ruang: chat(p, selesai()).ruang);
    }, null),
    'halaman pertama': (Topik.menyambungkan, (p) => const LayarHai(), null),
    'menempel kode': (Topik.menyambungkan, (p) => const LayarTempel(), null),
    'periksa masalah': (Topik.masalah, (p) => const LayarPeriksa(), null),
  };
  for (final MapEntry(key: nama, value: (topik, isi, lalu)) in layar.entries) {
    testWidgets('tombol "?" di $nama', (t) async {
      final p = Panggung();
      await pasang(t, p, isi(p));
      await lalu?.call(t);
      expect(find.byType(TombolBantuan), findsOneWidget);
      expect(t.widget<TombolBantuan>(find.byType(TombolBantuan)).topik, topik);
      await t.tap(find.byType(TombolBantuan));
      await maju(t);
      expect(bagianTerbuka, topik.jangkar(true));
      expect(find.text(t0.bantuanKosong), findsNothing);
      // Kembali ke tempat semula, tanpa menjawab atau mengirim apa pun.
      Navigator.of(t.element(find.byType(LayarBagian))).pop();
      await maju(t);
      expect(find.byType(TombolBantuan), findsOneWidget);
      expect(p.hub.terkirim.where((m) => m['t'] == 'answer' || m['t'] == 'prompt'), isEmpty);
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });
  }

  testWidgets('Tanya soal app membuka kolom tulis di beranda, dan pengguna yang mengirimnya', (t) async {
    final p = Panggung()..pesan(beranda);
    p.sapa(const ['guide']);
    await t.runAsync(siapkanHuruf);
    await t.pumpWidget(AppGriphub(p.app));
    await maju(t);
    buka<void>(t.element(find.byType(LayarBeranda)), LayarPengaturan(server: p.server, kini: kiniUji)).ignore();
    await maju(t);
    await t.scrollUntilVisible(find.text(t0.bantuan), 200, scrollable: find.byType(Scrollable).last);
    await tekan(t, t0.bantuan);
    await tekan(t, t0.tanyaApp);
    expect(find.byType(LayarBantuan), findsNothing);
    final kolom = t.widget<EditableText>(find.byType(EditableText));
    expect((kolom.controller.text, kolom.focusNode.hasFocus), (t0.tanyaAppAwal, true));
    expect(p.hub.terkirim.where((m) => '${m['t']}'.startsWith('chat.new') || m['t'] == 'prompt'), isEmpty);
    await t.pump(const Duration(seconds: 5));
    await bongkar(t);
  });

  testWidgets('server lama: Tanya soal app menyebut yang perlu diperbarui, /bantuan tetap jalan', (t) async {
    final p = Panggung()..pesan(beranda);
    p.sapa(const ['undo']);
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await t.enterText(find.byType(EditableText), '/bantuan');
    await maju(t);
    await t.tap(find.bySemanticsLabel(t0.kirim).last);
    await maju(t);
    expect(find.byType(LayarBantuan), findsOneWidget);
    expect(find.text(t0.perluServer(t0.tanyaApp)), findsOneWidget);
    await t.tap(find.text(t0.tanyaApp));
    await maju(t);
    expect(find.byType(LayarBantuan), findsOneWidget);
    await bongkar(t);
  });

  group('periksa masalah', () {
    setUp(() => Pemeriksa.batas = const Duration(seconds: 2));

    Future<Map<Cek, HasilCek>> semua(Panggung p) async => {for (final c in Cek.values) c: await Pemeriksa(p.app).jalankan(c)};

    test('semuanya baik', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      final p = Panggung()..sapa(const []);
      p.hub.jawab = (m) => m['t'] == 'ping' ? <String, Object?>{} : null;
      p.server.versi = '9.0.0';
      final h = await semua(p);
      expect({for (final x in h.values) x.nilai}, {Nilai.baik}, reason: '${[for (final x in h.values) x.isi]}');
    });

    test('setiap kerusakan disebut dengan cara memperbaikinya, dan hanya bagiannya', () async {
      final p = Panggung()..sapa(const []);
      p.hub.jawab = (m) => m['t'] == 'ping' ? <String, Object?>{} : null;
      p.server.versi = '0.5.0';
      p.hp
        ..izinKabar = false
        ..baterai = 'dibatasi';
      var h = await semua(p);
      expect([for (final x in h.values) x.nilai], [Nilai.baik, Nilai.perhatian, Nilai.baik, Nilai.buruk, Nilai.buruk]);
      expect(h[Cek.versi]!.perintah, 'griphub update');
      await h[Cek.baterai]!.setelan!();
      expect((p.hp.setelanDibuka, h[Cek.kabar]!.setelan != null), (1, true));

      p.hub.fase(FaseSambung.layananMati);
      h = await semua(p);
      expect((h[Cek.sambungan]!.nilai, h[Cek.layanan]!.nilai, h[Cek.layanan]!.perintah), (Nilai.baik, Nilai.buruk, 'griphub server'));

      for (final (f, isi) in [(FaseSambung.tanpaJaringan, t0.cekTanpaInternet), (FaseSambung.jeda, t0.cekTakSampai), (FaseSambung.identitasBeda, t0.sidikJudul)]) {
        p.hub.fase(f);
        h = await semua(p);
        expect((h[Cek.sambungan]!.nilai, h[Cek.sambungan]!.isi), (Nilai.buruk, isi));
        expect(h[Cek.layanan]!.nilai, Nilai.tertunda);
      }
      p.hp.baterai = 'biasa';
      p.app.server = null;
      h = await semua(p);
      expect([for (final x in h.values) x.nilai], [Nilai.buruk, Nilai.tertunda, Nilai.tertunda, Nilai.buruk, Nilai.perhatian]);
    });

    test('yang sedang menyambung ditunggu sampai jadi', () async {
      final p = Panggung();
      p.hub.jawab = (m) => m['t'] == 'ping' ? <String, Object?>{} : null;
      p.hub.fase(FaseSambung.menyambung);
      final h = Pemeriksa(p.app).jalankan(Cek.sambungan);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      p.hub.fase(FaseSambung.tersambung);
      expect((await h).nilai, Nilai.baik);
    });

    testWidgets('dijalankan satu per satu atau semuanya, dan laporannya tanpa alamat, nama, atau isi chat', (t) async {
      final p = Panggung()..pesan(beranda);
      p.sapa(const []);
      p.hub.jawab = (m) => m['t'] == 'ping' ? <String, Object?>{} : null;
      p.hp.baterai = 'dibatasi';
      String? salinan;
      t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
        if (m.method == 'Clipboard.setData') salinan = (m.arguments as Map)['text'] as String;
        return null;
      });
      addTearDown(() => t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
      await pasang(t, p, const LayarPeriksa());
      expect(find.text(t0.cekKetuk), findsNWidgets(Cek.values.length));
      await tekan(t, t0.cekSalin);
      expect(salinan, isNull, reason: 'belum ada yang diperiksa');
      await tekan(t, t0.cekNama('baterai'));
      expect(find.text(t0.cekBateraiDibatasi), findsOneWidget);
      expect(find.text(t0.cekKetuk), findsNWidgets(Cek.values.length - 1));
      // Diperbaiki di setelan Android: diperiksa ulang begitu kembali.
      await tekan(t, t0.cekBukaSetelan);
      p.hp.baterai = 'bebas';
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await maju(t);
      expect(find.text(t0.cekBateraiBebas), findsOneWidget);
      await tekan(t, t0.cekSemua);
      await maju(t);
      expect(find.text(t0.cekKetuk), findsNothing);
      expect(find.byWidgetPredicate((w) => w is ButirRel && w.butir == Butir.izin), findsOneWidget, reason: 'griphub di server lebih lama');
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/72-periksa.png'));
      await tekan(t, t0.cekSalin);
      final k = p.server.kenal;
      expect(salinan, allOf(contains('app $versiApp'), contains('griphub 0.5.0'), contains('Android 15'), contains('✓ ${t0.cekNama('baterai')}')));
      for (final x in [k.nama, k.tujuan.alamat, k.tujuan.akun, k.tujuan.host, k.namaHp, k.perangkat, for (final b in p.server.baris.values) ...[b.judul, b.folder]]) {
        expect(salinan, isNot(contains(x)), reason: x);
      }
      await t.pump(const Duration(seconds: 8));
      await bongkar(t);
    });
  });

  for (final (nama, isi) in [('70-bantuan', const LayarBantuan()), ('71-bagian', const LayarBagian('menulis-pesan')), ('73-gestur', const LayarGestur())]) {
    testWidgets(nama, (t) async {
      for (final gelap in [true, false]) {
        final p = Panggung()..sapa(const ['guide']);
        await pasang(t, p, isi, gelap: gelap);
        await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama${gelap ? '' : '-terang'}.png'));
        await bongkar(t);
      }
    });
  }

  testWidgets('huruf HP yang besar dan layar kecil tidak memotong apa pun', (t) async {
    for (final l in const <Widget>[LayarBantuan(), LayarBagian('pengaturan'), LayarGestur(), LayarPeriksa()]) {
      final p = Panggung(en: true)..sapa(const ['guide']);
      await pasang(t, p, l, huruf: 2, ukuran: const Size(320, 600));
      expect(t.takeException(), isNull);
      await bongkar(t);
    }
  });
}

/// Semua tautan di dalam satu blok.
Iterable<String> tautan(Blok b) sync* {
  Iterable<String> run(List<Run> r) => r.map((x) => x.tautan).nonNulls;
  switch (b) {
    case Paragraf(:final isi) || Judul(:final isi) || Butiran(:final isi):
      yield* run(isi);
    case Tabel(:final baris):
      for (final x in baris) {
        for (final s in x) {
          yield* run(s);
        }
      }
    case Kutipan(:final anak):
      yield* anak.expand(tautan);
    default:
  }
}
