/// Cadangan app: setelan dan draf keluar ke satu berkas, dan masuk lagi tanpa menimpa yang sudah ada.
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/cadangan.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/sambungan/server.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

void main() {
  late Directory folder;
  setUpAll(sqfliteFfiInit);
  setUp(() => folder = Directory.systemTemp.createTempSync('ghc-cadangan-'));
  tearDown(() => folder.deleteSync(recursive: true));
  Future<Simpanan> simpan(String n) => Simpanan.buka(databaseFactoryFfiNoIsolate, '${folder.path}/$n.db');

  test('keluar lalu masuk di HP baru: setelan dan draf sama, dan yang rahasia atau terikat HP lama tidak ikut', () async {
    final lama = await simpan('lama'), baru = await simpan('baru');
    addTearDown(lama.tutup);
    addTearDown(baru.tutup);
    await lama.simpanServer(const ServerKenal(nama: 'vps', perangkat: 'd_rahasia', namaHp: 'Pixel', tujuan: Tujuan(alamat: '10.9.8.7', port: 22, akun: 'dev', host: 'ssh-ed25519 KUNCIHOST')));
    lama
      ..simpanDraf(chatA, 'lanjutkan “é日本”')
      ..simpanDraf('baru:p1', 'belum punya chat');
    final a = Panggung(simpanan: lama, setelan: const {'bahasa': 'id', 'tema': 'gelap', 'rincian': 'lengkap', 'kunci': 'ya', 'server:lain': 's1', 'laporan': 'x', 'baru:model': 'gpt-5.6-luna', 'baru:mode': 'plan'});
    final isi = await susunCadangan(a.app, kiniUji);
    final j = jsonDecode(utf8.decode(isi)) as Map;
    expect(j['settings'], {'tema': 'gelap', 'bahasa': 'id', 'rincian': 'lengkap', 'baru:model': 'gpt-5.6-luna'});
    expect(j['drafts'], {chatA: 'lanjutkan “é日本”'});
    for (final x in ['d_rahasia', '10.9.8.7', 'KUNCIHOST', 'kunci', 's1']) {
      expect(utf8.decode(isi), isNot(contains(x)));
    }

    final b = Panggung(simpanan: baru), c = uraiCadangan(isi)!;
    expect((c.kapan, bentrok(b.app, c)), (kiniUji.millisecondsSinceEpoch, 0));
    expect(await pulihkanCadangan(b.app, c, ganti: false), 4);
    await baru.siram();
    expect((b.app.baca('tema'), b.app.baca('kunci'), b.app.baca('baru:mode')), ('gelap', null, null));
    expect((await baru.setelan())['rincian'], 'lengkap');
    expect(await baru.draf(chatA), 'lanjutkan “é日本”');
    expect(await pulihkanCadangan(b.app, c, ganti: true), 0, reason: 'yang kedua kalinya tidak menulis apa pun');
  });

  test('yang sudah ada tidak ditimpa: draf tidak pernah, setelan hanya kalau diminta', () async {
    final d = await simpan('a');
    addTearDown(d.tutup);
    d.simpanDraf(chatA, 'yang di sini');
    final p = Panggung(simpanan: d, setelan: const {'tema': 'terang'});
    final Cadangan c = (kapan: 1, setelan: {'tema': 'gelap', 'gerak': 'kurang'}, draf: {chatA: 'dari cadangan', 'chat-lain': 'baru'});
    expect(bentrok(p.app, c), 1);
    expect(await pulihkanCadangan(p.app, c, ganti: false), 2);
    expect((p.app.baca('tema'), p.app.baca('gerak')), ('terang', 'kurang'));
    expect((await d.draf(chatA), await d.draf('chat-lain')), ('yang di sini', 'baru'));
    expect(await pulihkanCadangan(p.app, c, ganti: true), 1);
    expect((p.app.baca('tema'), await d.draf(chatA)), ('gelap', 'yang di sini'));
  });

  test('berkas lain ditolak, dan isi yang tidak dikenal dilewati', () {
    List<int> b(Object? j) => utf8.encode(jsonEncode(j));
    for (final x in <List<int>>[[], [0xff, 0xfe], utf8.encode('{"kind"'), b([1]), b({'kind': 'lain', 'format': 1}), b({'kind': 'griphub-app', 'format': 1}), b({'kind': 'griphub-app', 'format': 1, 'at': 1, 'settings': [], 'drafts': {}})]) {
      expect(uraiCadangan(x), isNull);
    }
    expect(() => uraiCadangan(b({'kind': 'griphub-app', 'format': 2, 'apa': 'saja'})), throwsFormatException);
    final c = uraiCadangan(b({'kind': 'griphub-app', 'format': 1, 'at': 5, 'settings': {'tema': 'gelap', 'kunci': 'ya', 'server:aktif': 's9', 'gerak': 3, 'bahasa': 'x' * 500}, 'drafts': {'../x': 'a', 'c1': '', 'c2': 'ok', 'c3': 4}}))!;
    expect(c.setelan, {'tema': 'gelap'});
    expect(c.draf, {'c2': 'ok'});
  });

  testWidgets('dari Pengaturan: disimpan lewat pemilih berkas, lalu dipulihkan setelah pilihannya jelas', (t) async {
    final p = Panggung(setelan: const {'tema': 'gelap', 'rincian': 'lengkap'});
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji));
    Future<void> buka(String menu) async {
      await t.scrollUntilVisible(find.text(t0.cadangan), 200);
      await maju(t);
      await t.tap(find.text(t0.cadangan));
      await maju(t);
      await t.tap(find.text(menu));
      await maju(t);
    }

    await buka(t0.cadanganSimpan);
    expect(p.hp.keluar.single, ('simpan', 'griphub-app-${kiniUji.toIso8601String().substring(0, 10)}.json', 'application/json', p.hp.tersimpan.length));
    await t.pump(const Duration(seconds: 5));

    final f = File('${folder.path}/x.json')..writeAsBytesSync(p.hp.tersimpan);
    p.hp.berkas = [Foto(sha: 'a', mime: 'application/json', ukuran: 1, jalur: f.path, nama: 'x.json')];
    p.app
      ..tulis('tema', 'terang')
      ..tulis('rincian', null);
    await buka(t0.cadanganPulih);
    expect(find.textContaining(t0.cadanganBentrok(1)), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/69-cadangan.png'));
    await t.tap(find.text(t0.cadanganTetap));
    await maju(t);
    expect((p.app.baca('tema'), p.app.baca('rincian')), ('terang', 'lengkap'));
    await t.pump(const Duration(seconds: 5));
    await buka(t0.cadanganPulih);
    await t.tap(find.text(t0.cadanganGanti));
    await maju(t);
    expect(p.app.baca('tema'), 'gelap');
    await t.pump(const Duration(seconds: 5));

    // Berkas yang salah, yang dari app lebih baru, dan yang tidak bisa dibaca mengatakannya dan tidak mengubah apa pun.
    for (final (isi, kata) in [('bukan', t0.cadanganBukan), ('{"kind":"griphub-app","format":9}', t0.cadanganBaru), (null, t0.cadanganBukan)]) {
      if (isi == null) {
        p.hp.berkas = [null];
      } else {
        f.writeAsStringSync(isi);
      }
      await buka(t0.cadanganPulih);
      expect(p.app.kabar.value, kata);
      expect(find.text(t0.cadanganGanti), findsNothing);
      await t.pump(const Duration(seconds: 5));
    }
    expect(p.app.baca('tema'), 'gelap');
    await bongkar(t);
  });
}
