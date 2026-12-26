// Gambar di dalam chat dan berkas yang dikirim: diambil hanya kalau terlihat, dibuka sebesar layar, dan aman dengan server lama.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/lampiran.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/gambar.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/gambar.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/foto.dart';
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);
Future<void> tenang() => Future<void>.delayed(const Duration(milliseconds: 80));
Foto berkasUji(String nama, String isi) {
  final f = File('${Directory.systemTemp.createTempSync('berkas-').path}/x')..writeAsStringSync(isi);
  return Foto(sha: 'ab' * 32, mime: 'text/plain', ukuran: isi.length, jalur: f.path, nama: nama);
}

/// Chat yang agentnya membaca dua gambar, dan pesannya sendiri membawa satu gambar dan satu berkas.
RuangChat siap({Iterable<String> kuasa = const ['image', 'file'], int potong = 1 << 30, bool ada = true}) {
  final folder = Directory.systemTemp.createTempSync('gambar-chat-');
  PemuatGambar.tempat = () => folder;
  p = Panggung();
  final r = p.server.buka(chatA);
  final gambar = [for (final w in const [(60, 140, 90), (200, 120, 40), (70, 90, 200)]) base64Encode(File(fotoUji(90, 70, warna: w).jalur).readAsBytesSync())];
  p.server.gambar.kosongkan();
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan([
      {'t': 'entry', 'chat': chatA, 'e': 'e1', 'up': null, 'at': 1, 'v': [{'k': 'user', 'text': 'Samakan dengan desain ini', 'images': [{'mime': 'image/png', 'size': 10}], 'files': [{'name': 'catatan-klien.pdf', 'size': 48213}]}]},
      {'t': 'entry', 'chat': chatA, 'e': 'e2', 'up': 'e1', 'at': 2, 'v': [
        {'k': 'call', 'call': 'c1', 'tool': 'read', 'title': 'Read desain/beranda.png'},
        {'k': 'call', 'call': 'c2', 'tool': 'bash', 'title': 'npm run foto'},
      ]},
      {'t': 'entry', 'chat': chatA, 'e': 'e3', 'up': 'e2', 'at': 3, 'v': [{'k': 'result', 'call': 'c1', 'ok': true, 'side': '90 × 70', 'images': 1}]},
      {'t': 'entry', 'chat': chatA, 'e': 'e4', 'up': 'e3', 'at': 4, 'v': [{'k': 'result', 'call': 'c2', 'ok': true, 'side': '2 gambar', 'images': 2}]},
    ])
    ..hub.jawab = (m) {
      if (m['t'] != 'image') return null;
      if (!ada) return {'t': 'error', 're': m['id'], 'code': 'no_chat', 'text': 'Gambarnya tidak ada.', 'retry': false};
      final isi = m['e'] != null ? gambar[2] : gambar[m['call'] == 'c1' ? 0 : m['i']! as int];
      final dari = m['from'] as int? ?? 0;
      return {'mime': 'image/png', 'data': isi.substring(dari, dari + potong < isi.length ? dari + potong : isi.length), 'from': dari, 'size': isi.length};
    };
  return r;
}

Future<void> maju(WidgetTester t, [int n = 8]) async {
  for (var i = 0; i < n; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    await t.pump(const Duration(milliseconds: 60));
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('gambar terikat pada pesan dan langkahnya', () {
    final r = siap();
    final b = r.tetap;
    expect(b.whereType<BarangPesan>().single.asal, [const AsalGambar(e: 'e1', i: 0)]);
    expect(b.whereType<BarangPesan>().single.berkas.single.nama, 'catatan-klien.pdf');
    expect([for (final x in b.whereType<BarangLangkah>()) [for (final g in x.gambar) g.kunci]], [['c:c1:0'], ['c:c2:0', 'c:c2:1']]);
  });

  test('potongan digabung utuh, disimpan di HP, dan tidak diminta dua kali', () async {
    siap(potong: 100);
    const a = AsalGambar(call: 'c1', i: 0);
    final x = await p.server.gambar.ambil(chatA, a);
    expect(jenisGambar(x).$1, 'image/png');
    expect(kirim('image').length, greaterThan(1));
    expect([for (final m in kirim('image').skip(1)) m['from']], [for (var i = 1; i < kirim('image').length; i++) i * 100]);
    await tenang();
    final n = kirim('image').length;
    expect(await p.server.gambar.ambil(chatA, a), x);
    // Pemuat baru, seperti app yang dibuka lagi: dari penyimpanan HP.
    expect(await PemuatGambar(p.server).ambil(chatA, a), x);
    expect(kirim('image').length, n);
    expect(await p.server.gambar.ukuran(), x.length);
    await p.server.gambar.kosongkan();
    expect(await p.server.gambar.ukuran(), 0);
  });

  test('putus di tengah: diminta lagi setelah tersambung', () async {
    siap();
    final jawab = p.hub.jawab;
    p.hub.jawab = null;
    final f = p.server.gambar.ambil(chatA, const AsalGambar(call: 'c1', i: 0));
    await tenang();
    p.hub.fase(FaseSambung.mati);
    await tenang();
    p.hub
      ..jawab = jawab
      ..fase(FaseSambung.tersambung);
    expect((await f).length, greaterThan(50));
    expect(kirim('image').length, 2);
  });

  testWidgets('45-gambar-agent', (t) async {
    final r = siap();
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t, 14);
    expect(find.byType(DeretGambar), findsNWidgets(3));
    expect({for (final m in kirim('image')) m['small']}, {true});
    expect(kirim('image').length, 4);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/45-gambar-agent.png'));

    await t.tap(find.bySemanticsLabel(t0.bukaGambar(2, 2)));
    await maju(t, 14);
    expect(find.byType(LayarGambar), findsOneWidget);
    expect(kirim('image').last, containsPair('i', 1));
    expect(kirim('image').last.containsKey('small'), isFalse);
    expect(find.text(t0.keDari(2, 2)), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/46-gambar-penuh.png'));
    await t.tap(find.text(t0.simpan));
    await maju(t);
    await t.tap(find.text(t0.bagikan));
    await maju(t);
    expect([for (final x in p.hp.keluar) (x.$1, x.$3)], [('simpan', 'image/png'), ('bagikan', 'image/png')]);
    expect(p.hp.keluar.first.$2, matches(RegExp(r'^griphub-\d{8}-\d{6}\.png$')));
    expect(p.app.kabar.value, t0.gambarTersimpan);

    // Dua ketukan membesarkan, dua lagi mengembalikan.
    final tengah = t.getCenter(find.byType(InteractiveViewer).last);
    Future<double> dua() async {
      await t.tapAt(tengah);
      await t.pump(const Duration(milliseconds: 60));
      await t.tapAt(tengah);
      await maju(t);
      return t.widget<InteractiveViewer>(find.byType(InteractiveViewer).last).transformationController!.value.getMaxScaleOnAxis();
    }

    Future<void> tarik(double jauh) async {
      final g = await t.startGesture(tengah);
      for (var i = 0; i < 10; i++) {
        await g.moveBy(Offset(0, jauh / 10));
        await t.pump(const Duration(milliseconds: 16));
      }
      await t.pump(const Duration(milliseconds: 300));
      await g.up();
      await maju(t);
    }

    expect(await dua(), 2.5);
    // Yang dibesarkan digeser untuk melihat bagian lainnya.
    await tarik(300);
    expect(find.byType(LayarGambar), findsOneWidget);
    expect(await dua(), 1);
    // Dua jari memperbesar, bukan menutup.
    final a = await t.startGesture(tengah - const Offset(0, 20)), b = await t.startGesture(tengah + const Offset(0, 20));
    for (var i = 0; i < 10; i++) {
      await a.moveBy(const Offset(0, -6));
      await b.moveBy(const Offset(0, 12));
      await t.pump(const Duration(milliseconds: 16));
    }
    await a.up();
    await b.up();
    await maju(t);
    expect(find.byType(LayarGambar), findsOneWidget);
    expect(t.widget<InteractiveViewer>(find.byType(InteractiveViewer).last).transformationController!.value.getMaxScaleOnAxis(), greaterThan(1.5));
    await dua();
    await tarik(60);
    expect(find.byType(LayarGambar), findsOneWidget);
    await tarik(300);
    expect(find.byType(LayarGambar), findsNothing);
    expect(find.byType(LayarChat), findsOneWidget);
    await t.pump(const Duration(seconds: 6));
    await bongkar(t);
  });

  testWidgets('server lama: hanya jumlahnya yang tampil, dan tidak ada yang diminta', (t) async {
    final r = siap(kuasa: const ['pair']);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.byType(DeretGambar), findsNothing);
    expect(find.text(t0.gambar(1)), findsOneWidget);
    expect(kirim('image'), isEmpty);
    expect(find.bySemanticsLabel(t0.lampirkanGambar), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('gambar yang sudah tidak ada dikatakan', (t) async {
    final r = siap(ada: false);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    await t.tap(find.bySemanticsLabel(t0.bukaGambar(1, 2)));
    await maju(t);
    expect(find.text(t0.gambarTiada), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('berkas dipilih, tampil di kolom tulis, lalu dikirim beserta namanya', (t) async {
    final r = siap();
    p.hub.jawab = (m) => m['t'] == 'blob.put' ? {'have': (m['i']! as int) + 1 == m['n']} : null;
    p.hp.berkas = [berkasUji('galat produksi.log', 'TypeError: x'), null];
    await pasang(t, p, LayarChat(ruang: r));
    await t.tap(find.bySemanticsLabel(t0.lampirkan));
    await maju(t);
    await t.tap(find.text(t0.lampirkanBerkas));
    await maju(t);
    expect(r.foto.single.nama, 'galat produksi.log');
    expect(p.app.kabar.value, t0.berkasTakTerbaca);
    r.foto = [...r.foto, fotoUji(60, 60, warna: (200, 90, 90))];
    r.beri();
    await t.pump(const Duration(seconds: 6));
    await maju(t, 14);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/47-berkas-dikirim.png'));
    await t.tap(find.bySemanticsLabel(t0.kirim));
    await maju(t);
    expect(kirim('prompt').single['files'], [{'sha': 'ab' * 32, 'name': 'galat produksi.log', 'size': 12}]);
    expect((kirim('prompt').single['images']! as List).length, 1);
    final b = r.hidup.whereType<BarangPesan>().single;
    expect((b.gambar, b.berkas.single.nama), (1, 'galat produksi.log'));
    await bongkar(t);
  });

  test('server lama menolak berkas sebelum apa pun dikirim, dan lampirannya kembali', () async {
    final r = siap(kuasa: const ['pair']);
    r.foto = [berkasUji('a.log', 'x')];
    await r.kirim();
    await tenang();
    expect(kirim('blob.put'), isEmpty);
    expect(kirim('prompt'), isEmpty);
    expect(r.galat?.teks, t0.perluServer(t0.kirimBerkas));
    expect(r.foto.single.nama, 'a.log');
  });

  test('nama berkas ikut tersimpan di kotak keluar', () {
    final a = berkasUji('laporan.pdf', 'x');
    expect(Foto.dari(a.toJson()).nama, 'laporan.pdf');
    expect(Foto.dari(fotoUji(4, 4).toJson()).nama, isNull);
  });
}
