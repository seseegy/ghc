// Tindakan setelah galat, kartu yang dilipat, bacaan yang dibuka, layar keluaran, dan daftar berkas di tinjauan.
library;

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/langkah.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
String? papan;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> tekan(WidgetTester t, Finder f) async {
  await t.tap(f);
  await maju(t);
}

Future<RuangChat> chat(WidgetTester t, Naskah n) async {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r));
  return r;
}

Naskah gagal(String jenis, {bool lanjut = false}) {
  final n = Naskah(chatA)
    ..user('Kerjakan')
    ..entri([
      {'k': 'turn', 'ms': 1000, 'at': jam(21, 3), 'models': ['gpt-5.6-luna'], 'auto': true, 'requests': 1, 'tokens': 10, 'credits': .01, 'agents': 0, 'settled': true, 'aborted': false, 'changed': false, 'error': {'kind': jenis, 'text': 'Galat $jenis dari router'}}
    ]);
  if (lanjut) {
    n
      ..user('Lagi')
      ..teks('Beres.')
      ..usai();
  }
  return n..hidup();
}

Future<LayarLangkah> keluaran(WidgetTester t, String isi, {String alat = 'bash', String judul = 'Menjalankan npm test'}) async {
  p = Panggung()..pesan(beranda);
  final r = p.server.buka(chatA);
  p
    ..pesan(selesai().pesan)
    ..hub.jawab = (m) => m['t'] == 'output' ? {'text': isi, 'from': 0, 'size': isi.length} : null;
  final l = LayarLangkah(ruang: r, langkah: BarangLangkah('call:c6', call: 'c6', judul: judul, alat: alat, keadaan: KeadaanLangkah.selesai));
  await pasang(t, p, l);
  await maju(t);
  return l;
}

void main() {
  setUp(() {
    papan = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'Clipboard.setData') papan = (m.arguments as Map)['text'] as String;
      return null;
    });
  });

  // --- galat ---

  for (final (jenis, ada, tidak) in [
    ('network', [t0.cobaLagi], [t0.gantiModel, t0.lihatKredit]),
    ('model_capacity', [t0.cobaLagi, t0.gantiModel], [t0.lihatKredit]),
    ('credits_exhausted', [t0.lihatKredit], [t0.cobaLagi]),
    ('context_too_long', [t0.ringkasChat, t0.gantiModel], [t0.cobaLagi]),
    ('jenis_baru', <String>[], [t0.cobaLagi, t0.gantiModel]),
  ]) {
    testWidgets('galat $jenis: hanya tindakan yang masuk akal, dan pesannya bisa disalin', (t) async {
      await chat(t, gagal(jenis));
      for (final x in ada) {
        expect(find.text(x), findsOneWidget, reason: x);
      }
      for (final x in tidak) {
        expect(find.text(x), findsNothing, reason: x);
      }
      await tekan(t, find.bySemanticsLabel(t0.salinGalat));
      expect(papan, 'Galat $jenis dari router');
      await t.pump(const Duration(seconds: 2));
      expect(kirim('prompt'), isEmpty);
      await bongkar(t);
    });
  }

  testWidgets('galat: coba lagi mengirim satu pesan, ganti model dan kredit membuka layarnya', (t) async {
    await chat(t, gagal('server'));
    await tekan(t, find.text(t0.gantiModel));
    expect(find.byType(LayarModel), findsOneWidget);
    await tekan(t, find.bySemanticsLabel(t0.kembali));
    await tekan(t, find.text(t0.cobaLagi));
    expect(kirim('prompt').single['text'], t0.cobaLagiPesan);
    // Begitu pesan berikutnya masuk, tombol di bawah galat lama hilang.
    p.pesan((gagal('server')..pesan.removeLast()..user('Lagi')..hidup(fase: 'thinking')).pesan.skip(2).toList());
    await maju(t);
    expect(find.text(t0.gantiModel), findsNothing);
    await bongkar(t);
    await chat(t, gagal('limit'));
    await tekan(t, find.text(t0.lihatKredit));
    expect(find.byType(LayarKredit), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('galat lama yang sudah dilewati tidak menawarkan apa pun', (t) async {
    await chat(t, gagal('server', lanjut: true));
    expect(find.text(t0.cobaLagi), findsNothing);
    await bongkar(t);
  });

  // --- kartu ---

  testWidgets('kartu dilipat: tidak menjawab, bisa dibuka lagi, dan kartu berikutnya terbuka sendiri', (t) async {
    await chat(t, izin(pertanyaan['p01-perintah']));
    await maju(t);
    await tekan(t, find.bySemanticsLabel(t0.lipatKartu));
    expect(find.text('Izinkan sekali'), findsNothing);
    expect(find.text(t0.agentMenunggu), findsOneWidget);
    expect(kirim('answer'), isEmpty);
    await tekan(t, find.text(t0.jawabKartu));
    await maju(t);
    await tekan(t, find.bySemanticsLabel(t0.lipatKartu));
    p.pesan([{'t': 'question', 'chat': chatB, ...pertanyaan['p01-perintah']!, 'q': 'q_lain'}]);
    await maju(t);
    await maju(t);
    await tekan(t, find.text('Izinkan sekali'));
    expect(kirim('answer').single['q'], 'q_lain');
    await bongkar(t);
  });

  testWidgets('perintah di kartu bisa disalin tanpa menjawab kartunya', (t) async {
    await chat(t, izin(pertanyaan['p01-perintah']));
    final kode = [for (final b in Tanya(pertanyaan['p01-perintah']!).kartu.isi) if (b['code'] case final String s) s].join('\n');
    expect(kode, isNotEmpty);
    await tekan(t, find.bySemanticsLabel(t0.salin));
    expect(papan, kode);
    expect(kirim('answer'), isEmpty);
    await t.pump(const Duration(seconds: 2));
    await bongkar(t);
  });

  // --- bacaan ---

  testWidgets('beberapa bacaan dibuka jadi daftar, lalu dilipat lagi', (t) async {
    await chat(t, Naskah(chatA)
      ..user('Baca')
      ..langkah('b1', 'Membaca a.ts', 'read')
      ..langkah('b2', 'Membaca b.ts', 'read')
      ..hidup(fase: 'thinking'));
    expect(find.text('Membaca b.ts'), findsNothing);
    await tekan(t, find.text(t0.membacaBerkas(2)));
    expect(find.text('Membaca a.ts'), findsOneWidget);
    await tekan(t, find.text('Membaca b.ts'));
    expect(t.widget<LayarLangkah>(find.byType(LayarLangkah)).langkah.call, 'b2');
    await tekan(t, find.bySemanticsLabel(t0.kembali));
    await tekan(t, find.text(t0.membacaBerkas(2)));
    expect(find.text('Membaca b.ts'), findsNothing);
    await bongkar(t);
  });

  // --- keluaran ---

  testWidgets('68-berkas-bernomor', (t) async {
    await keluaran(t, "import { x } from './x';\n\n/* komentar\n   dua baris */\nexport const a = angka(1);\n${'// panjang ' * 9}\nreturn a;", judul: 'Membaca src/laporan.ts:98-104', alat: 'read');
    expect(find.textContaining(' 98  import', findRichText: true), findsOneWidget);
    expect(find.textContaining('104  return a;', findRichText: true), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/68-berkas-bernomor.png'));
    await tekan(t, find.bySemanticsLabel(t0.bagikanKeluaran));
    expect(p.hp.keluar.single.$2, 'laporan.ts');
    await bongkar(t);
  });

  testWidgets('keluaran: dicari, berpindah temuan sampai ke baris yang jauh, lalu ditutup', (t) async {
    await keluaran(t, [for (var i = 0; i < 600; i++) i % 200 == 150 ? 'baris $i GAGAL' : 'baris $i'].join('\n'));
    await tekan(t, find.bySemanticsLabel(t0.cariKeluaran));
    await t.enterText(find.byType(TextField), 'gagal');
    await maju(t);
    expect(find.text(t0.temuan(1, 3)), findsOneWidget);
    expect(find.textContaining('baris 150 GAGAL', findRichText: true), findsOneWidget);
    await tekan(t, find.bySemanticsLabel(t0.temuanSebelum));
    expect(find.text(t0.temuan(3, 3)), findsOneWidget);
    expect(find.textContaining('baris 550 GAGAL', findRichText: true), findsOneWidget);
    await t.enterText(find.byType(TextField), 'tidak ada');
    await maju(t);
    expect(find.text(t0.temuan(0, 0)), findsOneWidget);
    await tekan(t, find.bySemanticsLabel(t0.tutupCari));
    expect(find.byType(TextField), findsNothing);
    await tekan(t, find.bySemanticsLabel(t0.bagikanKeluaran));
    expect(p.hp.keluar.single.$1, 'bagikan');
    expect(p.hp.keluar.single.$2, endsWith('.txt'));
    expect(p.hp.keluar.single.$4, greaterThan(5000), reason: 'seluruhnya, bukan hanya yang tampil');
    await bongkar(t);
  });

  testWidgets('keluaran: baris panjang bisa dipatahkan, dan perintah panjang tertulis utuh', (t) async {
    final judul = 'Menjalankan ${'npm run uji -- --berkas=laporan.test.ts ' * 3}'.trim();
    await keluaran(t, 'x' * 300, judul: judul);
    expect(find.text(judul), findsNWidgets(2));
    await tekan(t, find.bySemanticsLabel(t0.salinPerintah));
    expect(papan, judul);
    await t.pump(const Duration(seconds: 2));
    final isi = find.textContaining('xxxx', findRichText: true);
    final satu = t.getSize(isi).height;
    await tekan(t, find.bySemanticsLabel(t0.kodePatah));
    expect(t.getSize(isi).height, greaterThan(satu * 3));
    await bongkar(t);
  });

  // --- tinjau ---

  testWidgets('tinjauan: melompat lewat daftar, dan tanda bisa dibatalkan', (t) async {
    p = Panggung()..pesan(beranda);
    final r = p.server.buka(chatA);
    p
      ..pesan(selesai().pesan)
      ..hub.jawab = (m) => switch (m['t']) {
            'diff' when m['path'] == null => {'items': [for (final (i, f) in ['src/a.ts', 'src/b.ts', 'c.ts'].indexed) {'id': 'i$i', 'path': f, 'action': 'edit', 'plus': 1, 'minus': 0, 'binary': false, 'touched': false, 'reviewed': i == 2}]},
            'diff' => {'path': m['path'], 'id': 'x', 'binary': false, 'patch': ['--- a/x', '+++ b/x', '@@ -1,1 +1,2 @@', ' satu', '+dua ${m['path']}']},
            'diff.mark' => const <String, Object?>{},
            _ => null,
          };
    await pasang(t, p, LayarTinjau(ruang: r));
    await maju(t);
    expect(find.text(t0.petunjukArahan), findsOneWidget);
    await tekan(t, find.text(t0.berkasDari(1, 3)));
    await tekan(t, find.text('c.ts').last);
    expect(find.text(t0.berkasDari(3, 3)), findsOneWidget);
    await tekan(t, find.text(t0.batalTandai));
    expect(kirim('diff.mark').single, allOf(containsPair('on', false), containsPair('ids', ['i2'])));
    expect(find.text(t0.sudahSelesai), findsOneWidget);
    // Setelah sekali memberi arahan, petunjuknya tidak perlu lagi.
    await t.longPress(find.textContaining('dua c.ts', findRichText: true));
    await maju(t);
    await t.enterText(find.byType(TextField), 'Ganti');
    await maju(t);
    await tekan(t, find.bySemanticsLabel(t0.kirim));
    expect(kirim('prompt').single['text'], 'c.ts:2\nGanti');
    expect(find.text(t0.petunjukArahan), findsNothing);
    await bongkar(t);
  });
}
