// Gambar yang dikirim dari HP: dipilih, dihapus, diunggah sebelum pesannya, dan tidak hilang saat sinyal putus.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/foto.dart';
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);
Future<void> tenang() => Future<void>.delayed(const Duration(milliseconds: 60));

/// Server tiruan yang menerima semua potongan gambar.
Object? terima(Isi m) => m['t'] == 'blob.put' ? {'have': (m['i']! as int) + 1 == m['n']} : null;

RuangChat siap({Object? Function(Isi) jawab = terima}) {
  p = Panggung();
  final n = selesai();
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan)
    ..hub.jawab = jawab;
  return r;
}

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> dariGaleri(WidgetTester t) async {
  await t.tap(find.bySemanticsLabel(t0.lampirkanGambar));
  await maju(t);
  await t.tap(find.text(t0.gambarSatu));
  await maju(t);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('potongannya utuh dan berurutan, baru pesannya', () async {
    final r = siap(), f = fotoUji(700, 500), asli = File(f.jalur).readAsBytesSync();
    r
      ..foto = [f]
      ..tulisan.text = 'lihat ini';
    await r.kirim();
    await tenang();
    final b = kirim('blob.put').toList();
    expect([for (final x in b) (x['i'], x['n'], x['size'])], [for (var i = 0; i < b.length; i++) (i, b.length, asli.length)]);
    expect(b.length, 3);
    final utuh = BytesBuilder();
    for (final x in b) {
      utuh.add(base64Decode(x['data']! as String));
    }
    expect(sha256.convert(utuh.takeBytes()).toString(), f.sha);
    expect(p.hub.terkirim.last['t'], 'prompt');
    expect(p.hub.terkirim.last['images'], [{'sha': f.sha, 'mime': 'image/png'}]);
  });

  test('gambar yang sudah ada di server tidak diunggah lagi', () async {
    final r = siap(jawab: (m) => m['t'] == 'blob.put' ? {'have': true} : null);
    r.foto = [fotoUji(700, 500)];
    await r.kirim();
    await tenang();
    expect(kirim('blob.put').length, 1);
    expect(kirim('prompt').single['text'], '');
  });

  test('pesan berikutnya tidak mendahului pesan yang gambarnya masih diunggah', () async {
    final r = siap(jawab: (m) => null);
    r
      ..foto = [fotoUji(20, 20)]
      ..tulisan.text = 'pertama';
    await r.kirim();
    await r.kirim('kedua');
    await tenang();
    expect(kirim('prompt'), isEmpty);
    p.pesan([{'t': 'ok', 're': kirim('blob.put').single['id'], 'data': {'have': true}}]);
    await tenang();
    expect([for (final x in kirim('prompt')) x['text']], ['pertama', 'kedua']);
  });

  test('putus di tengah unggahan: pesan dan gambarnya tetap ada, lalu dikirim sekali', () async {
    final r = siap(jawab: (m) => null), f = fotoUji(20, 20);
    r
      ..foto = [f]
      ..tulisan.text = 'lihat';
    await r.kirim();
    await tenang();
    p.hub.fase(FaseSambung.mati);
    await tenang();
    expect(p.server.keluar.single.foto.single.sha, f.sha);
    expect([...r.tetap, ...r.hidup].whereType<BarangPesan>().last, isA<BarangPesan>().having((b) => b.gambar, 'gambar', 1).having((b) => b.keadaan, 'keadaan', KeadaanPesan.tertahan));
    expect(File(f.jalur).existsSync(), isTrue);
    p.hub
      ..jawab = terima
      ..fase(FaseSambung.tersambung);
    await tenang();
    expect(kirim('prompt').length, 1);
  });

  test('ditolak server: gambarnya kembali ke kolom tulis dan berkasnya tidak dihapus', () async {
    final r = siap(jawab: (m) => m['t'] == 'prompt' ? {'t': 'error', 're': m['id'], 'code': 'bad_message', 'text': 'tidak bisa', 'retry': false} : terima(m)), f = fotoUji(20, 20);
    r
      ..foto = [f]
      ..tulisan.text = 'lihat';
    await r.kirim();
    await r.kirim('kedua');
    await tenang();
    expect(r.foto.single.sha, f.sha);
    expect(File(f.jalur).existsSync(), isTrue);
    expect([for (final x in kirim('prompt')) x['text']], ['lihat', 'kedua']);
  });

  test('berkas besar: persennya tampil, dan potongan yang sudah ada di server dilewati', () async {
    final terlihat = <int>[];
    late RuangChat r;
    r = siap(jawab: (m) {
      if (m['t'] != 'blob.put') return null;
      terlihat.addAll([for (final b in r.hidup.whereType<BarangPesan>()) ?b.persen]);
      final i = m['i']! as int;
      // Unggahan sebelumnya putus sesudah potongan keenam.
      return i == 0 ? {'have': false, 'next': 6} : {'have': i == 9, 'next': i + 1};
    });
    p.sapa(const ['pair', 'image', 'file', 'attach.any']);
    final jalur = '${Directory.systemTemp.createTempSync('besar').path}/besar.bin';
    File(jalur).writeAsBytesSync(Uint8List(10 * Batas.potongGambar));
    r.foto = [Foto(sha: 'cd' * 32, mime: 'application/octet-stream', ukuran: 10 * Batas.potongGambar, jalur: jalur, nama: 'besar.bin')];
    await r.kirim();
    await tenang();
    expect([for (final x in kirim('blob.put')) x['i']], [0, 6, 7, 8, 9]);
    expect(terlihat, [60, 70, 80, 90]);
    expect(kirim('prompt').length, 1);
    expect(r.hidup.whereType<BarangPesan>().single.persen, isNull);
  });

  test('server lama: lampiran yang terlalu besar tidak dikirim, sebabnya dikatakan, dan lampirannya kembali', () async {
    final r = siap();
    p.sapa(const ['pair', 'image', 'file']);
    r.foto = [Foto(sha: 'cd' * 32, mime: 'application/zip', ukuran: Batas.lampiranLama + 1, jalur: '/tiada', nama: 'besar.zip')];
    await r.kirim();
    await tenang();
    expect(kirim('blob.put'), isEmpty);
    expect(r.galat?.teks, t0.perluServer(t0.kirimBesar));
    expect(r.foto.single.nama, 'besar.zip');
  });

  test('berkas yang hilang dari HP dikatakan, bukan menggantung', () async {
    final r = siap(), f = fotoUji(20, 20);
    File(f.jalur).deleteSync();
    r.foto = [f];
    await r.kirim();
    await tenang();
    expect(r.galat?.teks, t0.gambarHilang);
    expect(p.server.keluar, isEmpty);
  });

  test('gambar ikut tersimpan di kotak keluar', () {
    final a = Pesanan(ref: 'h_1', teks: 'x', dibuat: 1, chat: chatA, foto: [fotoUji(4, 4)]);
    final b = Pesanan.dari({'ref': 'h_1', 'chat': chatA, 'dibuat': 1, 'cara': 'steer', 'teks': 'x', 'lain': jsonEncode(a.toJson())});
    expect(b.foto.single.toJson(), a.foto.single.toJson());
  });

  testWidgets('dipilih, dihapus, dan jumlahnya tidak dibatasi delapan', (t) async {
    final r = siap();
    p.sapa(const ['pair', 'attach.any']);
    await pasang(t, p, LayarChat(ruang: r));
    final semua = [for (var i = 0; i < 9; i++) fotoUji(8, 8, benih: i)];
    p.app.hp as HpTiruan;
    p.hp.gambar = [semua[0], null, semua[1], semua[1]];
    await dariGaleri(t);
    expect(r.foto.length, 2, reason: 'yang rusak dilewati, yang sama tidak dua kali');
    expect(p.hp.diminta, [Batas.lampiranSekali]);
    expect(find.byType(DeretFoto), findsOneWidget);
    await t.tap(find.bySemanticsLabel(t0.hapusGambar(1)));
    await maju(t);
    expect(r.foto.single.sha, semua[1].sha);
    p.hp.gambar = semua;
    await dariGaleri(t);
    expect(r.foto.length, 9);
    expect(p.hp.diminta.last, Batas.lampiranSekali - 1);
    expect(find.text(t0.lampiranPaling(Batas.lampiranSekaliLama)), findsNothing);
    await t.pump(const Duration(seconds: 5));
    await bongkar(t);
  });

  testWidgets('kamera, dan gambar yang baru disalin', (t) async {
    final r = siap();
    await pasang(t, p, LayarChat(ruang: r));
    p.hp.foto = [fotoUji(8, 8)];
    Future<void> lewat(String judul) async {
      await t.tap(find.bySemanticsLabel(t0.lampirkanGambar));
      await maju(t);
      await t.tap(find.text(judul));
      await maju(t);
      await maju(t);
    }

    await lewat(t0.potret);
    expect(r.foto, hasLength(1));
    p.hp.foto = null;
    await lewat(t0.potret);
    expect(r.foto, hasLength(1));
    expect(find.text(t0.potretDitolak), findsOneWidget);
    // Hanya ditawarkan kalau yang terakhir disalin memang gambar.
    await t.tap(find.bySemanticsLabel(t0.lampirkanGambar));
    await maju(t);
    expect(find.text(t0.tempelGambar), findsNothing);
    await t.tapAt(const Offset(200, 60));
    await maju(t);
    await maju(t);
    p.hp.tempelan = [fotoUji(8, 8, benih: 3)];
    await lewat(t0.tempelGambar);
    expect(r.foto, hasLength(2));
    await t.pump(const Duration(seconds: 5));
    await bongkar(t);
  });

  for (final (nama, beranda_) in [('43-gambar-chat', false), ('44-gambar-beranda', true)]) {
    testWidgets(nama, (t) async {
      final r = siap();
      final f = [fotoUji(60, 90, warna: (90, 140, 60)), fotoUji(90, 60, warna: (200, 120, 40)), fotoUji(60, 60, warna: (70, 90, 160))];
      p.app.tulis('baru:folder', '/home/kamu/toko-kopi');
      beranda_ ? p.server.fotoBaru = f : r.foto = f;
      await pasang(t, p, beranda_ ? LayarBeranda(server: p.server, kini: kiniUji) : LayarChat(ruang: r));
      // Membaca dan membuka gambar memakai waktu sungguhan, beberapa langkah bergantian.
      for (var i = 0; i < 12; i++) {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 25)));
        await t.pump();
      }
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama.png'));
      await t.pump(const Duration(seconds: 2));
      await bongkar(t);
    });
  }

  testWidgets('dibagikan dari app lain: masuk ke kolom tulis beranda tanpa menghapus tulisan, dan tidak terkirim sendiri', (t) async {
    p = Panggung()..pesan(beranda);
    await t.runAsync(siapkanHuruf);
    t.view
      ..physicalSize = const Size(780, 1688)
      ..devicePixelRatio = 2;
    addTearDown(t.view.reset);
    await t.pumpWidget(AppGriphub(p.app));
    await maju(t);
    await t.enterText(find.byType(EditableText), 'perbaiki ini');
    p.hp.dibagikan.add((teks: 'TypeError: x is undefined', foto: [fotoUji(8, 8), null]));
    await maju(t);
    await maju(t);
    expect(t.widget<EditableText>(find.byType(EditableText)).controller.text, 'perbaiki ini\nTypeError: x is undefined');
    expect(find.byType(DeretFoto), findsOneWidget);
    expect(p.app.kabar.value, t0.gambarTakTerbaca);
    expect(p.server.keluar, isEmpty);
    await t.pump(const Duration(seconds: 6));
    await bongkar(t);
  });

  test('dibagikan sebelum ada server: dikatakan, bukan hilang diam-diam', () {
    p = Panggung();
    p.app.server = null;
    p.app.terimaBagikan('halo', const []);
    expect(p.app.kabar.value, t0.bagikanBelum);
  });

  testWidgets('chat baru membawa gambar dari beranda', (t) async {
    p = Panggung()..pesan(beranda);
    p.app.tulis('baru:folder', '/home/kamu/toko-kopi');
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    final f = fotoUji(8, 8);
    p.hp.gambar = [f];
    await dariGaleri(t);
    await maju(t);
    await maju(t);
    await t.tap(find.bySemanticsLabel(t0.kirim));
    await maju(t);
    expect(p.server.keluar.single.foto.single.sha, f.sha);
    expect(p.server.fotoBaru, isEmpty);
    await t.pump(const Duration(seconds: 2));
    await bongkar(t);
  });

  group('dari keyboard', () {
    /// Seperti mesin Flutter meneruskan `commitContent` dari keyboard Android.
    Future<void> sisipkan(WidgetTester t, {String mime = 'image/png', String uri = 'content://papan/1', List<int>? isi}) async {
      await t.binding.defaultBinaryMessenger.handlePlatformMessage(
        'flutter/textinput',
        const JSONMethodCodec().encodeMethodCall(MethodCall('TextInputClient.performAction', [-1, 'TextInputAction.commitContent', {'mimeType': mime, 'uri': uri, 'data': ?isi}])),
        (_) {},
      );
      await maju(t);
    }

    Future<RuangChat> buka(WidgetTester t) async {
      final r = siap();
      await pasang(t, p, LayarChat(ruang: r));
      await t.showKeyboard(find.byType(EditableText));
      return r;
    }

    testWidgets('kolomnya mengaku menerima gambar, dan yang ditempel menjadi lampiran', (t) async {
      final r = await buka(t);
      expect(t.testTextInput.setClientArgs!['contentCommitMimeTypes'], ['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
      r.tulisan.text = 'lihat ini';
      p.hp.dariUri['content://papan/1'] = fotoUji(8, 8);
      await sisipkan(t, isi: [1, 2, 3]);
      expect(r.foto.single.sha, p.hp.dariUri.values.single.sha);
      expect(find.bySemanticsLabel(t0.hapusGambar(1)), findsOneWidget);
      expect(r.tulisan.text, 'lihat ini', reason: 'tulisannya tidak berubah');
      expect(kirim('prompt'), isEmpty, reason: 'tidak terkirim sendiri');
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });

    testWidgets('izin membaca alamatnya sudah dicabut, atau tanpa alamat: isinya yang dipakai', (t) async {
      final r = await buka(t), a = fotoUji(8, 8, benih: 2), b = fotoUji(8, 8, benih: 3);
      p.hp.dariIsi = (isi) => isi.first == 2 ? a : b;
      await sisipkan(t, uri: 'content://papan/dicabut', isi: [2, 255, 0]);
      expect([for (final f in r.foto) f.sha], [a.sha]);
      await sisipkan(t, mime: 'image/gif', uri: '', isi: [3]);
      expect([for (final f in r.foto) f.sha], [a.sha, b.sha]);
      expect(p.hp.uriDiminta, ['content://papan/dicabut'], reason: 'alamat kosong tidak dicoba');
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });

    testWidgets('yang tidak bisa dibaca dikatakan, bukan galat diam', (t) async {
      final r = await buka(t);
      await sisipkan(t, isi: [9]);
      expect(find.text(t0.gambarKeyboardTakTerbaca), findsOneWidget);
      expect(r.foto, isEmpty);
      await t.pump(const Duration(seconds: 5));
      await sisipkan(t);
      expect(find.text(t0.gambarKeyboardTakTerbaca), findsOneWidget, reason: 'juga tanpa isi');
      expect(t.takeException(), isNull);
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });

    testWidgets('server lama tetap dibatasi delapan, dan itu dikatakan', (t) async {
      final r = await buka(t);
      p.sapa(const ['pair', 'image', 'file']);
      p.hp.gambar = [for (var i = 0; i < Batas.lampiranSekaliLama + 1; i++) fotoUji(8, 8, benih: i)];
      await dariGaleri(t);
      expect(r.foto.length, Batas.lampiranSekaliLama);
      expect(find.text(t0.lampiranPaling(Batas.lampiranSekaliLama)), findsOneWidget);
      await t.pump(const Duration(seconds: 5));
      await maju(t);
      expect(find.text(t0.lampiranPaling(Batas.lampiranSekaliLama)), findsNothing);
      await t.showKeyboard(find.byType(EditableText));
      p.hp.dariUri['content://papan/1'] = fotoUji(8, 8, benih: 99);
      await sisipkan(t);
      expect(find.text(t0.lampiranPaling(Batas.lampiranSekaliLama)), findsOneWidget);
      expect(r.foto.length, Batas.lampiranSekaliLama);
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });

    testWidgets('dua stiker beruntun: tidak ada yang hilang', (t) async {
      final r = await buka(t), a = fotoUji(8, 8, benih: 5), b = fotoUji(8, 8, benih: 6);
      p.hp.dariUri.addAll({'content://papan/a': a, 'content://papan/b': b});
      for (final x in ['a', 'b']) {
        unawaited(sisipkan(t, uri: 'content://papan/$x').catchError((Object _) {}));
      }
      for (var i = 0; i < 6; i++) {
        await maju(t);
      }
      expect({for (final f in r.foto) f.sha}, {a.sha, b.sha});
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });
  });
}
