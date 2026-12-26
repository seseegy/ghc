// Panel yang ditarik turun dengan jari: mengikuti jari, menutup atau kembali, dan tidak pernah menjawab apa pun.
library;

import 'dart:async';
import 'dart:ui' show SemanticsAction;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/isi_dok.dart';
import 'package:griphub_code/bagian/kerangka.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/dok_sambungan.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t, [int ms = 400]) async {
  await t.pump();
  for (var i = 0; i < ms ~/ 20; i++) {
    await t.pump(const Duration(milliseconds: 20));
  }
}

Future<RuangChat> chat(WidgetTester t, Naskah n, {bool diam = false}) async {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r), diam: diam);
  await maju(t);
  return r;
}

Finder get panel => find.byType(Dok).last;
double atas(WidgetTester t) => t.getTopLeft(panel).dy;

/// Tarikan pelan: jarinya berhenti dulu sebelum diangkat, jadi yang menentukan jaraknya.
Future<void> tarik(WidgetTester t, Offset dari, double jauh, {bool angkat = true}) async {
  final g = await t.startGesture(dari);
  for (var i = 0; i < 10; i++) {
    await g.moveBy(Offset(0, jauh / 10));
    await t.pump(const Duration(milliseconds: 16));
  }
  if (!angkat) return;
  await t.pump(const Duration(milliseconds: 300));
  await g.up();
  await maju(t);
}

Future<void> bukaMenu(WidgetTester t) async {
  await t.tap(find.bySemanticsLabel(t0.menu));
  await maju(t);
  expect(find.text(t0.gantiNama), findsOneWidget);
}

Future<void> bukaPanjang(WidgetTester t, int n) async {
  unawaited(bukaPilihan(t.element(find.byType(LayarChat)), judul: 'Panjang', isi: (_) => [for (var i = 0; i < n; i++) SizedBox(height: 48, child: Text('baris $i'))]));
  await maju(t);
}

void main() {
  testWidgets('menu chat mengikuti jari, kembali kalau dekat, dan menutup kalau jauh', (t) async {
    await chat(t, selesai());
    await bukaMenu(t);
    final awal = atas(t), pegang = Offset(195, awal + 12);
    final g = await t.startGesture(pegang);
    for (var i = 0; i < 6; i++) {
      await g.moveBy(const Offset(0, 10));
      await t.pump(const Duration(milliseconds: 16));
    }
    expect(atas(t) - awal, inInclusiveRange(38, 60), reason: 'ikut jari, dikurangi jarak sebelum tarikannya dikenali');
    await g.moveBy(const Offset(0, -80));
    await t.pump();
    expect(atas(t), awal, reason: 'tidak naik melebihi tempatnya');
    await g.up();
    await maju(t);
    expect(find.text(t0.gantiNama), findsOneWidget);

    await tarik(t, pegang, 60);
    expect(find.text(t0.gantiNama), findsOneWidget);
    expect(atas(t), awal);

    await tarik(t, pegang, 300);
    expect(find.text(t0.gantiNama), findsNothing);
    expect(find.byType(LayarChat), findsOneWidget, reason: 'hanya menunya yang tertutup');
  });

  testWidgets('sentakan cepat menutup walau pendek, dan sentakan ke atas tidak', (t) async {
    await chat(t, selesai());
    await bukaMenu(t);
    await t.flingFrom(Offset(195, atas(t) + 12), const Offset(0, -90), 1500);
    await maju(t);
    expect(find.text(t0.gantiNama), findsOneWidget);
    await t.flingFrom(Offset(195, atas(t) + 12), const Offset(0, 90), 1500);
    await maju(t);
    expect(find.text(t0.gantiNama), findsNothing);
  });

  testWidgets('dari baris menu pun bisa, dan barisnya tidak ikut tertekan', (t) async {
    await chat(t, selesai());
    await bukaMenu(t);
    await tarik(t, t.getCenter(find.text(t0.gantiNama)), 260);
    expect(find.text(t0.gantiNama), findsNothing);
    expect(p.hub.terkirim.where((m) => (m['t'] as String).startsWith('chat.')).where((m) => m['t'] != 'chat.open'), isEmpty);
  });

  testWidgets('menutup konfirmasi hapus dengan digeser sama dengan batal', (t) async {
    await chat(t, selesai());
    await bukaMenu(t);
    await t.ensureVisible(find.text(t0.hapusChat));
    await maju(t);
    await t.tap(find.text(t0.hapusChat));
    await maju(t);
    final jumlah = find.byType(Dok).evaluate().length;
    await tarik(t, Offset(195, atas(t) + 12), 300);
    expect(find.byType(Dok).evaluate().length, jumlah - 1);
    expect(kirim('chat.delete'), isEmpty);
    expect(find.byType(LayarChat), findsOneWidget);
  });

  testWidgets('isi yang panjang: di tengah menggulir, dan hanya tarikan yang mulai dari atas yang menutup', (t) async {
    await chat(t, selesai());
    await bukaPanjang(t, 40);
    final awal = atas(t), tengah = Offset(195, awal + 300);
    ScrollPosition gulir() => t.state<ScrollableState>(find.descendant(of: panel, matching: find.byType(Scrollable)).first).position;
    await tarik(t, tengah, -200);
    expect(gulir().pixels, greaterThan(100));
    final p0 = gulir().pixels;
    await tarik(t, tengah, 60);
    expect(gulir().pixels, lessThan(p0));
    expect(atas(t), awal);
    // Mulai dari tengah lalu melewati atas: berhenti di atas, panelnya tetap.
    await tarik(t, tengah, 400);
    expect(gulir().pixels, 0);
    expect(atas(t), awal);
    expect(find.text('Panjang'), findsOneWidget);

    // Dari atas: panelnya turun, dan tarikan balik mengembalikannya sebelum isinya bergulir.
    final g = await t.startGesture(tengah);
    for (var i = 0; i < 10; i++) {
      await g.moveBy(const Offset(0, 10));
      await t.pump(const Duration(milliseconds: 16));
    }
    final turun = atas(t) - awal;
    expect(turun, greaterThan(60));
    await g.moveBy(Offset(0, -turun));
    await t.pump();
    expect(atas(t), closeTo(awal, .5));
    expect(gulir().pixels, closeTo(0, .5));
    await g.moveBy(const Offset(0, -50));
    await t.pump();
    expect(gulir().pixels, closeTo(50, 1));
    await g.up();
    await maju(t);
    gulir().jumpTo(0);
    await tarik(t, tengah, 260);
    expect(find.text('Panjang'), findsNothing);
  });

  testWidgets('gerak dikurangi: tetap ikut jari, dan kembalinya langsung', (t) async {
    await chat(t, selesai(), diam: true);
    await bukaMenu(t);
    final awal = atas(t), g = await t.startGesture(Offset(195, awal + 12));
    await g.moveBy(const Offset(0, 30));
    await g.moveBy(const Offset(0, 30));
    await t.pump();
    expect(atas(t), greaterThan(awal));
    await t.pump(const Duration(milliseconds: 300));
    await g.moveBy(Offset.zero);
    await g.up();
    await t.pump();
    expect(atas(t), awal);
    await tarik(t, Offset(195, awal + 12), 300);
    expect(find.text(t0.gantiNama), findsNothing);
  });

  testWidgets('pembaca layar bisa menutup panelnya', (t) async {
    final s = t.ensureSemantics();
    await chat(t, selesai());
    await bukaMenu(t);
    final simpul = find.semantics.byAction(SemanticsAction.dismiss);
    expect(simpul, findsOne);
    t.semantics.performAction(simpul, SemanticsAction.dismiss);
    await maju(t);
    expect(find.text(t0.gantiNama), findsNothing);
    s.dispose();
  });

  for (final (nama, q) in [('perintah', pertanyaan['p01-perintah']!), ('tahan', izinTahan)]) {
    testWidgets('kartu $nama digeser turun: dilipat, tidak dijawab', (t) async {
      await chat(t, izin(q));
      await maju(t, 1000);
      expect(find.byType(KartuTanya), findsOneWidget);
      final awal = atas(t);
      await tarik(t, Offset(195, awal + 12), 40);
      expect(find.byType(KartuTanya), findsOneWidget);
      expect(atas(t), closeTo(awal, .5));
      await tarik(t, Offset(195, awal + 12), 260);
      expect(find.byType(KartuTanya), findsNothing);
      expect(find.text(t0.jawabKartu), findsOneWidget);
      expect(kirim('answer'), isEmpty);
      final lipat = atas(t);
      expect(lipat, greaterThan(awal));
      // Yang terlipat dan kolom tulis biasa tidak bisa ditarik.
      await tarik(t, Offset(195, lipat + 12), 200);
      expect(atas(t), closeTo(lipat, .5));
      await t.tap(find.text(t0.jawabKartu));
      await maju(t);
      expect(find.byType(KartuTanya), findsOneWidget);
      expect(atas(t), closeTo(awal, .5));
    });
  }

  testWidgets('kartu yang sedang ditulisi catatan tidak bisa digeser, supaya tulisannya tidak hilang', (t) async {
    await chat(t, izin(pertanyaan['p05-berputar']));
    await maju(t, 1000);
    await t.tap(find.text('Beri arahan'));
    await maju(t);
    await t.enterText(find.byType(EditableText), 'pakai pnpm');
    await maju(t);
    await tarik(t, Offset(195, atas(t) + 12), 260);
    expect(find.text('pakai pnpm'), findsOneWidget);
    await t.tap(find.text(t0.batal));
    await maju(t);
    await tarik(t, Offset(195, atas(t) + 12), 260);
    expect(find.byType(KartuTanya), findsNothing);
    expect(kirim('answer'), isEmpty);
  });
}
