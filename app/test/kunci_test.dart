// Kunci app, ruang simpan, dan detail sambungan.
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/layar/dok_sambungan.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/layar/kunci.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'alat/foto.dart';
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> nyalakan(WidgetTester t, {bool kunci = true}) async {
  p = Panggung(setelan: {if (kunci) 'kunci': 'ya'})..pesan(beranda);
  await t.runAsync(siapkanHuruf);
  t.view
    ..physicalSize = const Size(780, 1688)
    ..devicePixelRatio = 2;
  addTearDown(t.view.reset);
  t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  await p.app.mulai();
  addTearDown(() => WidgetsBinding.instance.removeObserver(p.app));
  addTearDown(() => Aplikasi.lamaTerbuka = const Duration(seconds: 30));
  await t.pumpWidget(AppGriphub(p.app));
  await maju(t);
}

void pergi(WidgetTester t) {
  for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
    t.binding.handleAppLifecycleStateChanged(s);
  }
}

void pulang(WidgetTester t) {
  for (final s in [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
    t.binding.handleAppLifecycleStateChanged(s);
  }
}

Future<void> selesai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 70));
  await bongkar(t);
}

void main() {
  testWidgets('dibuka dari awal: terkunci, isinya tidak terbaca, dan tombolnya membuka', (t) async {
    // Yang pertama ditawarkan sendiri, dan dibatalkan pengguna.
    HpTiruan.kunciAwal = false;
    addTearDown(() => HpTiruan.kunciAwal = true);
    await nyalakan(t);
    expect(find.byType(LayarKunci), findsOneWidget);
    expect(find.text('vps-utama'), findsNothing);
    expect(find.bySemanticsLabel(RegExp('Rapikan retur')), findsNothing);
    p.hp.kunci = true;
    await t.tap(find.text(t0.bukaKunci));
    await maju(t);
    expect(find.byType(LayarKunci), findsNothing);
    expect(find.text('vps-utama'), findsOneWidget);
    await selesai(t);
  });

  testWidgets('sebentar pergi tetap terbuka, lama pergi terkunci lagi tanpa kehilangan tulisan', (t) async {
    await nyalakan(t);
    expect(p.app.terkunci, isFalse);
    await t.enterText(find.byType(EditableText), 'belum selesai');
    pergi(t);
    pulang(t);
    await maju(t);
    expect(p.app.terkunci, isFalse);
    p.hp.kunci = false;
    Aplikasi.lamaTerbuka = Duration.zero;
    pergi(t);
    pulang(t);
    await maju(t);
    expect(find.byType(LayarKunci), findsOneWidget);
    p.hp.kunci = true;
    await t.tap(find.text(t0.bukaKunci));
    await maju(t);
    expect(find.text('belum selesai'), findsOneWidget);
    await selesai(t);
  });

  testWidgets('layar PIN yang lama tidak mengunci lagi, tetapi pemeriksaan yang ditinggalkan mengunci', (t) async {
    await nyalakan(t);
    Aplikasi.lamaTerbuka = Duration.zero;
    p.hp.sela = () async {
      pergi(t);
      pulang(t);
    };
    await p.app.periksaKunci('x');
    expect(p.app.terkunci, isFalse);
    p.hp.kunci = false;
    await p.app.periksaKunci('x');
    expect(p.app.terkunci, isTrue);
    p.hp.sela = null;
    await maju(t);
    await selesai(t);
  });

  testWidgets('menyalakan dan mematikan perlu kunci layar HP', (t) async {
    await nyalakan(t, kunci: false);
    p.hp.kunci = false;
    await p.app.aturKunci(true);
    expect(p.app.kunciApp, isFalse);
    p.hp.kunci = null;
    await p.app.aturKunci(true);
    expect(p.app.kunciApp, isFalse);
    expect(p.app.kabar.value, t0.kunciTakAda);
    p.hp.kunci = true;
    await p.app.aturKunci(true);
    expect((p.app.kunciApp, p.app.terkunci), (true, false));
    p.hp.kunci = false;
    await p.app.aturKunci(false);
    expect(p.app.kunciApp, isTrue);
    await selesai(t);
  });

  testWidgets('kunci layar HP dimatikan: app tidak terkunci selamanya', (t) async {
    HpTiruan.kunciAwal = null;
    addTearDown(() => HpTiruan.kunciAwal = true);
    await nyalakan(t);
    expect((p.app.terkunci, p.app.kunciApp), (false, false));
    expect(p.app.kabar.value, t0.kunciTakAda);
    await selesai(t);
  });

  testWidgets('46-terkunci', (t) async {
    HpTiruan.kunciAwal = false;
    addTearDown(() => HpTiruan.kunciAwal = true);
    await nyalakan(t);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/46-terkunci.png'));
    await selesai(t);
  });

  testWidgets('45-sambungan gambar', (t) async {
    p = Panggung(setelan: const {'kunci': 'ya'})..pesan(beranda);
    p.app.terkunci = false;
    p.server
      ..sejak = jam(20, 15)
      ..versi = '0.4.0';
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji));
    final c = t.element(find.byType(LayarPengaturan));
    unawaited(bukaPilihan(c, judul: 'vps-utama', isi: (_) => [FaktaSambungan(server: p.server, jawab: Future.value(48), kini: kiniUji)]));
    await maju(t);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/45-sambungan.png'));
    await selesai(t);
  });

  testWidgets('sambungan: kecepatan diukur, dan putusnya ikut tampil', (t) async {
    p = Panggung()..pesan(beranda);
    p.hub.jawab = (m) => m['t'] == 'ping' ? {} : null;
    p.server.sejak = jam(20, 15);
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji));
    await t.ensureVisible(find.text(t0.faktaServer));
    await t.pump();
    await t.tap(find.text(t0.faktaServer));
    await maju(t);
    expect(find.textContaining('milidetik bolak-balik'), findsOneWidget);
    expect(p.hub.terkirim.where((m) => m['t'] == 'ping').length, 3);
    p.hub.fase(FaseSambung.mati);
    await maju(t);
    expect(find.textContaining('terputus, terakhir'), findsOneWidget);
    await selesai(t);
  });

  test('kosongkan: isi chat hilang, sedangkan daftar, draf, dan pesan yang tertahan tetap', () async {
    final d = Directory.systemTemp.createTempSync('simpan-');
    addTearDown(() => d.deleteSync(recursive: true));
    final s = await Simpanan.buka(databaseFactoryFfiNoIsolate, '${d.path}/a.db');
    for (final b in (beranda.firstWhere((m) => m['t'] == 'chats')['rows']! as List).cast<Isi>()) {
      s.simpanBaris(BarisChat(b));
    }
    for (var i = 0; i < 300; i++) {
      s.simpanEntri(chatA, 'e$i', '{"e":"e$i","b":[{"k":"text","md":"${'isi ' * 200}"}]}');
    }
    s.simpanSetelan('draf:$chatA', 'draf saya');
    await s.pindahKeluar(Pesanan(ref: 'h_1', teks: 'tertahan', dibuat: 1, chat: chatB, foto: [fotoUji(4, 4)]));
    final dulu = await s.ukuran();
    expect(dulu, greaterThan(200 * 1024));
    await s.kosongkan();
    expect(await s.ukuran(), lessThan(dulu ~/ 3));
    expect((await s.entri(chatA)).entri, isEmpty);
    expect(await s.chat(), isNotEmpty);
    expect((await s.keluar()).single.foto, hasLength(1));
    await s.tutup();
  });
}
