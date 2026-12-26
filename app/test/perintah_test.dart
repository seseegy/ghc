// Perintah garis miring: sarannya, yang dijalankan, dan yang tetap jadi pesan biasa.
library;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/perintah.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/layar/urungkan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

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

Future<RuangChat> chat(WidgetTester t, {bool bekerja = false}) async {
  p = Panggung();
  final r = p.server.buka(chatA);
  p
    ..pesan(beranda)
    ..pesan((bekerja ? (selesai()..hidup(fase: 'thinking')) : selesai()).pesan)
    ..hub.jawab = (m) => switch (m['t']) { 'set' || 'chat.name' || 'chat.compact' => <String, Object?>{}, _ => null };
  await pasang(t, p, LayarChat(ruang: r));
  return r;
}

Future<void> tulis(WidgetTester t, String x) async {
  await t.enterText(find.byType(EditableText), x);
  await maju(t);
}

Future<void> tekanKirim(WidgetTester t) async {
  await t.tap(find.bySemanticsLabel(t0.kirim));
  await maju(t);
}

Future<void> usai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 6));
  await bongkar(t);
}

void main() {
  test('yang dikenali dan yang bukan perintah', () {
    final semua = [Perintah('model', (_) {}), Perintah('explain', alias: const ['jelaskan'], isian: true, (_) {})];
    expect(bacaPerintah('/Model', semua)?.perintah?.nama, 'model');
    final x = bacaPerintah('/jelaskan src/a.ts baris 2', semua)!;
    expect((x.perintah!.nama, x.isi), ('explain', 'src/a.ts baris 2'));
    expect(bacaPerintah('/cost', semua)!.perintah, isNull);
    for (final biasa in ['/etc/hosts salah', '/home', 'a /model', '/', '/model.ts rusak', '//model']) {
      expect(bacaPerintah(biasa, semua), isNull, reason: biasa);
    }
    expect([for (final y in saranPerintah('/', semua)) y.nama], ['model', 'explain']);
    expect([for (final y in saranPerintah('/JEL', semua)) y.nama], ['explain']);
    expect(saranPerintah('/model x', semua), isEmpty);
  });

  test('semua perintah punya keterangan di dua bahasa', () {
    for (final n in ['model', 'thinking', 'mode', 'plan', 'balance', 'limit', 'undo', 'redo', 'diff', 'commit', 'agents', 'review', 'explain', 'fix', 'init', 'copy', 'compact', 'new', 'resume', 'delete', 'fork', 'rename', 'reload', 'settings']) {
      expect(Teks.indonesia.perintahIsi(n), isNotEmpty, reason: n);
      expect(Teks.inggris.perintahIsi(n), isNot(Teks.indonesia.perintahIsi(n)), reason: n);
    }
  });

  testWidgets('saran muncul selagi diketik, lalu ditekan', (t) async {
    final r = await chat(t);
    await t.tap(find.bySemanticsLabel(t0.perintah));
    await maju(t);
    expect(r.tulisan.text, '/');
    expect(find.text('/model'), findsOneWidget);
    await tulis(t, '/und');
    expect(find.text('/undo'), findsOneWidget);
    expect(find.text('/model'), findsNothing);
    await t.tap(find.text('/undo'));
    await maju(t);
    expect(find.byType(LayarUrungkan), findsOneWidget);
    expect(r.tulisan.text, '');
    expect(kirim('prompt'), isEmpty);
    await usai(t);
  });

  testWidgets('perintah dengan isi: explain mengisi dulu, lalu terkirim sebagai permintaan lengkap', (t) async {
    final r = await chat(t);
    await tulis(t, '/expl');
    await t.tap(find.text('/explain'));
    await maju(t);
    expect(r.tulisan.text, '/explain ');
    await tekanKirim(t);
    expect(p.app.kabar.value, t0.sebutkanJelaskan);
    await tulis(t, '/explain src/bayar.ts');
    await tekanKirim(t);
    expect(kirim('prompt').single['text'], startsWith('Jelaskan src/bayar.ts: untuk apa'));
    await usai(t);
  });

  testWidgets('dijalankan dari tombol kirim', (t) async {
    await chat(t);
    await tulis(t, '/rename Ekspor laporan');
    await tekanKirim(t);
    expect(kirim('chat.name').single['name'], 'Ekspor laporan');
    await tulis(t, '/plan cek dulu');
    await tekanKirim(t);
    expect(kirim('set').single['mode'], 'plan');
    expect(kirim('prompt').single['text'], 'cek dulu');
    await tulis(t, '/saldo');
    await tekanKirim(t);
    expect(find.byType(LayarKredit), findsOneWidget);
    await usai(t);
  });

  testWidgets('salin jawaban terakhir', (t) async {
    String? papan;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'Clipboard.setData') papan = (m.arguments as Map)['text'] as String;
      return null;
    });
    await chat(t);
    await tulis(t, '/copy');
    await tekanKirim(t);
    expect(papan, contains('Tombol ekspor'));
    await usai(t);
  });

  testWidgets('hanya di terminal, sedang bekerja, atau putus: dikatakan, tidak terkirim, dan tulisannya tetap', (t) async {
    final r = await chat(t, bekerja: true);
    await tulis(t, '/topup');
    await tekanKirim(t);
    expect(p.app.kabar.value, t0.hanyaTerminal('topup'));
    expect(r.tulisan.text, '/topup');
    await tulis(t, '/commit');
    expect(find.text(t0.hentikanDulu), findsOneWidget);
    await tekanKirim(t);
    expect(p.app.kabar.value, t0.hentikanDulu);
    p.hub.fase(FaseSambung.mati);
    await tulis(t, '/reload');
    expect(find.text(t0.putusJudul), findsWidgets);
    expect(kirim('prompt'), isEmpty);
    expect(p.server.keluar, isEmpty);
    await usai(t);
  });

  testWidgets('alamat berkas tetap pesan biasa, tanda seru ditahan di server lama', (t) async {
    await chat(t);
    await tulis(t, '/etc/hosts salah');
    await tekanKirim(t);
    await tulis(t, '!ls');
    expect(find.text(t0.seruBelum), findsOneWidget);
    await tekanKirim(t);
    expect([for (final m in kirim('prompt')) m['text']], ['/etc/hosts salah']);
    await usai(t);
  });

  testWidgets('dari beranda', (t) async {
    p = Panggung()..pesan(beranda);
    p.app.tulis('baru:folder', '/home/kamu/toko-kopi');
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await tulis(t, '/');
    expect(find.text('/undo'), findsNothing);
    await tulis(t, '/model');
    await tekanKirim(t);
    expect(find.byType(LayarModel), findsOneWidget);
    Navigator.of(t.element(find.byType(LayarModel))).pop();
    await maju(t);
    await tulis(t, '/review');
    await tekanKirim(t);
    expect(kirim('chat.new').single['text'], startsWith('Tinjau perubahan yang belum di-commit.'));
    await usai(t);
  });

  for (final (nama, isi) in [('47-perintah', '/'), ('48-perintah-saring', '/re')]) {
    testWidgets(nama, (t) async {
      await chat(t);
      await tulis(t, isi);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama.png'));
      await usai(t);
    });
  }
}
