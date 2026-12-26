// Undo dan simpan ke git: yang ditampilkan sebelum disetujui, dan pesan yang dikirim ke server.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/simpan_git.dart';
import 'package:griphub_code/layar/urungkan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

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

Future<void> tekan(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pump();
  await t.tap(f);
  await maju(t);
}

Future<RuangChat> chat(WidgetTester t, Naskah n, Object? Function(Isi) jawab) async {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan)
    ..hub.jawab = jawab;
  await pasang(t, p, LayarChat(ruang: r));
  return r;
}

Object galat(Isi m, String kode, String teks) => {'t': 'error', 're': m['id'], 'code': kode, 'text': teks, 'retry': false};

Future<void> bukaUndo(WidgetTester t) async {
  await t.longPress(find.textContaining('dibuka di Excel'));
  await maju(t);
  await tekan(t, find.text(t0.urungkanSini));
}

Future<void> bukaGit(WidgetTester t, Object? Function(Isi) jawab, {bool bekerja = false}) async {
  p = Panggung();
  final r = p.server.buka(chatA);
  p
    ..pesan(beranda)
    ..pesan((bekerja ? (selesai()..hidup(fase: 'thinking')) : selesai()).pesan)
    ..hub.jawab = jawab;
  await pasang(t, p, LayarSimpanGit(ruang: r));
  await maju(t);
}

void main() {
  testWidgets('undo: berkasnya ditampilkan dulu, lalu pesannya kembali ke kolom tulis', (t) async {
    final r = await chat(t, selesai(), (m) => switch (m['t']) { 'undo.plan' => rencanaUndo(), 'undo' => {'text': 'Tambahkan tombol'}, _ => null });
    await bukaUndo(t);
    expect(kirim('undo'), isEmpty);
    expect(find.text('src/laporan.ts'), findsOneWidget);
    expect(find.text(t0.berubahIkutHilang), findsOneWidget);
    await tekan(t, find.text(t0.berkasDanChat));
    expect(kirim('undo').single, allOf(containsPair('what', 'both'), containsPair('plan', 'u_1')));
    expect(find.byType(LayarUrungkan), findsNothing);
    expect(r.tulisan.text, 'Tambahkan tombol');
    await bongkar(t);
  });

  testWidgets('undo chat saja tidak menyertakan rencana berkas', (t) async {
    await chat(t, selesai(), (m) => switch (m['t']) { 'undo.plan' => rencanaUndo(), 'undo' => {'text': null}, _ => null });
    await bukaUndo(t);
    await tekan(t, find.text(t0.chatSaja));
    expect(kirim('undo').single['what'], 'chat');
    expect(kirim('undo').single.containsKey('plan'), isFalse);
    await bongkar(t);
  });

  testWidgets('undo: berkasnya berubah di tengah jalan, jadi daftarnya diambil lagi dan tidak ada yang diulang sendiri', (t) async {
    await chat(t, selesai(), (m) => switch (m['t']) { 'undo.plan' => rencanaUndo(), 'undo' => galat(m, 'plan_old', 'Berkasnya sudah berubah'), _ => null });
    await bukaUndo(t);
    await tekan(t, find.text(t0.berkasDanChat));
    expect(find.byType(LayarUrungkan), findsOneWidget);
    expect(p.app.kabar.value, 'Berkasnya sudah berubah');
    expect(kirim('undo.plan'), hasLength(2));
    expect(kirim('undo'), hasLength(1));
    await bongkar(t);
  });

  testWidgets('undo tanpa berkas hanya menawarkan chat, dan tidak bisa selagi agent bekerja', (t) async {
    await chat(t, selesai(), (m) => m['t'] == 'undo.plan' ? {'plan': 'u_1', 'items': <Isi>[], 'skipped': <String>[]} : null);
    await bukaUndo(t);
    expect(find.text(t0.berkasDanChat), findsNothing);
    expect(find.text(t0.chatSaja), findsOneWidget);
    await bongkar(t);
    await chat(t, bekerja(), (m) => null);
    await t.longPress(find.textContaining('pakai titik koma'));
    await maju(t);
    await t.tap(find.text(t0.urungkanSini), warnIfMissed: false);
    await maju(t);
    expect(kirim('undo.plan'), isEmpty);
    await bongkar(t);
  });

  testWidgets('batalkan undo: tombolnya di bawah catatan undo yang terakhir', (t) async {
    final n = selesai()
      ..entri([{'k': 'undo', 'what': 'both', 'files': 2, 'label': 'Tambahkan tombol'}])
      ..hidup();
    await chat(t, n, (m) => m['t'] != 'redo' ? null : (m['plan'] == null ? {...rencanaUndo(), 'what': 'both', 'label': 'Tambahkan tombol'} : const <String, Object?>{}));
    await tekan(t, find.text(t0.batalkanUndo));
    expect(find.text(t0.undoDari('Tambahkan tombol')), findsOneWidget);
    expect(kirim('redo').single.containsKey('plan'), isFalse);
    await tekan(t, find.widgetWithText(Tombol, t0.batalkanUndo));
    expect(kirim('redo').last['plan'], 'u_1');
    expect(find.byType(LayarUrungkan), findsNothing);
    await bongkar(t);
  });

  // --- git ---

  testWidgets('git: yang diubah agent sudah dipilih, judulnya ditulis kalau diminta, lalu disimpan', (t) async {
    await bukaGit(t, (m) => switch (m['t']) { 'commit.plan' => rencanaGit(), 'commit.title' => {'message': 'Tambah ekspor CSV\n\nPakai titik koma.', 'risky': <Isi>[]}, 'commit' => {'id': 'a1b2c3d', 'title': 'x'}, _ => null });
    expect(find.text(t0.berkasDipilih(2, 4)), findsOneWidget);
    expect(kirim('commit.title'), isEmpty, reason: 'menulis judul memakai kredit, jadi hanya kalau ditekan');
    await tekan(t, find.text('README.md'));
    await tekan(t, find.text(t0.tulisJudul));
    await tekan(t, find.text(t0.simpan));
    expect(kirim('commit').single, allOf(containsPair('paths', ['src/laporan.ts', 'src/csv.ts', 'README.md']), containsPair('message', 'Tambah ekspor CSV\n\nPakai titik koma.')));
    expect(p.app.kabar.value, t0.tersimpanGit('a1b2c3d'));
    await bongkar(t);
  });

  testWidgets('git: berkas rahasia tidak dipilih sendiri, dan menyimpannya harus ditahan', (t) async {
    await bukaGit(t, (m) => switch (m['t']) { 'commit.plan' => rencanaGit(), 'commit' => {'id': '', 'title': 'x'}, _ => null });
    await tekan(t, find.text('.env'));
    await t.enterText(find.byType(TextField), 'Tambah setelan');
    await maju(t);
    expect(find.text(t0.rahasiaDipilih), findsOneWidget);
    expect(find.text(t0.simpan), findsNothing);
    await t.tap(find.byType(TombolTahan));
    await maju(t);
    expect(kirim('commit'), isEmpty);
    final g = await t.startGesture(t.getCenter(find.byType(TombolTahan)));
    await t.pump();
    await t.pump(const Duration(milliseconds: 700));
    await g.up();
    await maju(t);
    expect(kirim('commit').single['paths'], contains('.env'));
    await bongkar(t);
  });

  testWidgets('git: isi yang mirip rahasia menurut server juga harus ditahan', (t) async {
    await bukaGit(t, (m) => switch (m['t']) { 'commit.plan' => rencanaGit(), 'commit.title' => {'message': 'Judul', 'risky': [{'path': 'src/csv.ts', 'kinds': ['kunci API']}]}, _ => null });
    await tekan(t, find.text(t0.tulisJudul));
    expect(find.textContaining('kunci API'), findsOneWidget);
    expect(find.byType(TombolTahan), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('git: tidak bisa selagi agent bekerja atau tanpa judul, dan foldernya yang bukan git dijelaskan', (t) async {
    await bukaGit(t, (m) => m['t'] == 'commit.plan' ? rencanaGit() : null, bekerja: true);
    await t.enterText(find.byType(TextField), 'Judul');
    await maju(t);
    await t.tap(find.text(t0.simpan), warnIfMissed: false);
    await maju(t);
    expect(find.text(t0.tungguAgent), findsOneWidget);
    expect(kirim('commit'), isEmpty);
    await bongkar(t);
    await bukaGit(t, (m) => m['t'] == 'commit.plan' ? galat(m, 'not_git', 'Folder ini bukan repo git') : null);
    expect(find.text('Folder ini bukan repo git'), findsOneWidget);
    await bongkar(t);
  });
}
