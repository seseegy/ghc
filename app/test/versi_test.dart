// Versi baru, yang baru, pintasan ikon, dan widget layar utama.
library;

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/bahasa/yang_baru.dart';
import 'package:griphub_code/keadaan/papan.dart';
import 'package:griphub_code/keadaan/rilis.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/cari.dart';
import 'package:griphub_code/layar/versi.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart' as isi;
import 'alat/isi.dart' show chatA;
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Map<String, Object?> rilis(String tag, {String isi = 'Isi', bool draf = false, bool pra = false}) => {'tag_name': tag, 'body': isi, 'draft': draf, 'prerelease': pra};

void main() {
  tearDown(() => PemeriksaRilis.ambil = (_) async => throw Exception('tidak ada jaringan'));

  test('urutan versi', () {
    expect(bandingkanVersi('0.10.0', '0.9.9'), greaterThan(0));
    expect(bandingkanVersi('1.0', '1.0.0'), 0);
    expect(bandingkanVersi('0.2.0', '0.2.1'), lessThan(0));
    expect(bandingkanVersi('0.2.0-uji.1', '0.0.1'), lessThan(0));
  });

  test('hanya rilis app yang sudah terbit yang dihitung', () {
    final r = rilisTerbaru([rilis('v9.0.0'), rilis('app-v0.9.0', draf: true), rilis('app-v0.8.0', pra: true), rilis('app-v0.3.0', isi: 'a\r\nb'), rilis('app-v0.4.0-uji.1'), rilis('app-v0.2.9'), 'rusak', {'tag_name': 3}]);
    expect((r!.versi, r.catatan, r.alamat), ('0.3.0', 'a\nb', 'https://github.com/seseegy/ghc/releases/tag/app-v0.3.0'));
    expect(rilisTerbaru({'message': 'rate limit'}), isNull);
    expect(rilisTerbaru([]), isNull);
  });

  test('setiap versi punya catatan dua bahasa, dan yang terpasang ada di atas', () {
    expect(yangBaru.first.versi, versiApp);
    for (final v in yangBaru) {
      expect(v.id.length, v.en.length, reason: v.versi);
    }
  });

  testWidgets('61-versi-baru', (t) async {
    final p = Panggung()..pesan(isi.beranda);
    var diminta = 0;
    PemeriksaRilis.ambil = (_) async {
      diminta++;
      return jsonEncode([rilis('app-v0.9.0', isi: '- Widget lebih besar\n- Perbaikan sambungan')]);
    };
    await p.app.rilis.kalauPerlu();
    await p.app.rilis.kalauPerlu();
    expect(diminta, 1, reason: 'sehari sekali');
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    expect(find.text(t0.versiTersedia('0.9.0')), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/61-versi-baru.png'));
    await t.tap(find.text(t0.versiTersedia('0.9.0')));
    await maju(t);
    expect(find.byType(LayarVersi), findsOneWidget);
    expect(find.text(t0.bukaUnduhan), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/62-yang-baru.png'));
    await t.tap(find.bySemanticsLabel(t0.kembali).last);
    await maju(t);
    expect(find.text(t0.versiTersedia('0.9.0')), findsNothing, reason: 'cukup dikabarkan sekali');
    expect(p.app.rilis.tersedia, isNotNull);
    await bongkar(t);
  });

  testWidgets('pemeriksaan bisa dimatikan, dan yang gagal tidak mengganggu', (t) async {
    final p = Panggung(setelan: {'rilis:periksa': 'mati'});
    var diminta = 0;
    PemeriksaRilis.ambil = (_) async {
      diminta++;
      throw Exception('tidak ada jaringan');
    };
    await p.app.rilis.kalauPerlu();
    expect(diminta, 0);
    expect(await p.app.rilis.periksa(), isFalse);
    expect((p.app.rilis.memeriksa, p.app.rilis.tersedia), (false, null));
    // Rusak di simpanan tidak menjatuhkan app.
    p.app.tulis('rilis:ada', '{rusak');
    expect(p.app.rilis.tersedia, isNull);
    // Versi yang sama atau lebih lama bukan kabar.
    p.app.tulis('rilis:ada', jsonEncode({'v': versiApp, 'c': ''}));
    expect(p.app.rilis.tersedia, isNull);
    await t.pump(const Duration(seconds: 5));
  });

  testWidgets('pintasan ikon: chat baru menaruh kursor, cari membuka pencarian', (t) async {
    final p = Panggung()..pesan(isi.beranda);
    await t.runAsync(siapkanHuruf);
    await t.pumpWidget(AppGriphub(p.app));
    await maju(t);
    p.app.pintasan.value = 'cari';
    await maju(t);
    expect(find.byType(LayarCari), findsOneWidget);
    p.app.pintasan.value = 'baru';
    await maju(t);
    await maju(t);
    expect(find.byType(LayarCari), findsNothing);
    expect(t.widget<EditableText>(find.byType(EditableText)).focusNode.hasFocus, isTrue);
    expect(p.app.pintasan.value, isNull);
    await t.pump(const Duration(seconds: 2));
    await bongkar(t);
  });

  test('widget: yang menunggu di atas, dan tanpa judul kalau app dikunci', () {
    BarisChat b(String id, String k, int waktu) => BarisChat({'chat': id, 'title': 'Judul $id', 'folder': '/x', 'state': k, 'at': waktu});
    final l = [b('a', 'done', 9), b(chatA, 'waiting', 1), b('c', 'running', 5), b('d', 'done', 8)];
    final x = isiPapan(t0, l, nama: 'vps');
    expect((x['judul'], x['ket']), ('vps', '${t0.papanMenunggu(1)} · ${t0.jalan(1)}'));
    expect([for (final y in x['baris']! as List) (y as Map)['chat']], [chatA, 'c', 'a']);
    final y = isiPapan(t0, l, nama: 'vps', rahasia: true);
    expect('$y', isNot(contains('Judul')));
    expect(y['baris'], isEmpty);
    expect(isiPapan(t0, null)['ket'], t0.papanBelum);
    expect(isiPapan(t0, [b('a', 'done', 1)])['ket'], t0.papanTenang);
  });
}
