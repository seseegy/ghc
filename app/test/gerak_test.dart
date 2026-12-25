// Gerak: barang meluncur dari letak lamanya, semuanya selesai tepat waktu, mati saat HP memintanya, dan getar hanya di tiga kejadian.
library;

import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/kerangka.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/bagian/memuat.dart';
import 'package:griphub_code/bagian/pikiran.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/rupa/nempel.dart';
import 'package:griphub_code/rupa/rupa.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

late Panggung p;
late Naskah n;

/// Hanya pesan baru sejak panggilan sebelumnya.
void lanjut(void Function(Naskah) f) {
  final a = n.pesan.length;
  f(n);
  p.pesan(n.pesan.sublist(a));
}

Future<void> chat(WidgetTester t, {bool diam = false}) async {
  p = Panggung();
  n = Naskah(chatA)
    ..user('Tambah ekspor')
    ..langkah('c1', 'Membaca laporan.ts', 'read')
    ..langkah('c2', 'Mengubah laporan.ts', 'edit', samping: '+24 -6', beda: [24, 6])
    ..langkah('c3', 'Menulis csv.ts', 'write', samping: '+18', beda: [18, 0])
    ..hidup(fase: 'tools');
  final r = p.server.buka(chatA);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r), diam: diam);
  await t.pump(const Duration(seconds: 1));
}

/// Letak tulisan seperti yang terlihat, termasuk selama meluncur.
double tampak(WidgetTester t, String s) {
  final isi = t.renderObject(find.text(s));
  // Pergeseran saat melukis tidak ada di matriks tata letak, jadi dibaca dari lapisannya.
  RenderObject? o = isi;
  while (o != null && !(o.isRepaintBoundary && o.debugLayer != null)) {
    o = o.parent;
  }
  var y = MatrixUtils.transformPoint(isi.getTransformTo(o), Offset.zero).dy;
  for (Layer? l = o!.debugLayer; l != null; l = l.parent) {
    if (l is TransformLayer && l.transform != null) y = MatrixUtils.transformPoint(l.transform!, Offset(0, y)).dy;
    if (l is OffsetLayer) y += l.offset.dy;
  }
  return y / t.view.devicePixelRatio;
}

void selesaikan() => lanjut((n) => n
  ..teks('Tombolnya sudah ada.')
  ..usai()
  ..hidup());

void main() {
  testWidgets('langkah baru: yang lama meluncur naik, tidak melompat', (t) async {
    await chat(t);
    final awal = tampak(t, 'Tambah ekspor');
    lanjut((n) => n
      ..langkah('c4', 'Menjalankan npm test', 'bash')
      ..hidup(fase: 'tools'));
    await t.pump();
    expect(tampak(t, 'Tambah ekspor'), closeTo(awal, 1));
    var dulu = awal;
    for (var i = 0; i < 8; i++) {
      await t.pump(const Duration(milliseconds: 40));
      final y = tampak(t, 'Tambah ekspor');
      expect(y, lessThanOrEqualTo(dulu + .01));
      dulu = y;
    }
    await t.pump(const Duration(milliseconds: 60));
    final akhir = tampak(t, 'Tambah ekspor');
    expect(awal - akhir, inInclusiveRange(30, 50));
    await t.pump(const Duration(seconds: 1));
    expect(tampak(t, 'Tambah ekspor'), akhir);
    await bongkar(t);
  });

  testWidgets('selesai: langkahnya memudar, lipatan dan kartu hasil masuk, tidak ada yang tertinggal', (t) async {
    await chat(t);
    selesaikan();
    await t.pump();
    // Datanya langsung di keadaan akhir; bekas langkahnya hanya gambar yang memudar.
    expect(find.text('3 langkah'), findsOneWidget);
    expect(find.text('Menulis csv.ts'), findsOneWidget);
    await t.pump(const Duration(milliseconds: 100));
    await t.pump(const Duration(milliseconds: 160));
    await t.pump();
    expect(find.text('Menulis csv.ts'), findsNothing);
    expect(find.text('Tinjau'), findsOneWidget);
    await t.pump(const Duration(seconds: 1));
    await bongkar(t);
  });

  testWidgets('langkah berikutnya tiba di tengah gerak: mulai dari letak yang sedang terlihat', (t) async {
    await chat(t);
    void tambah(String c) => lanjut((n) => n
      ..langkah(c, 'Langkah $c', 'bash')
      ..hidup(fase: 'tools'));
    tambah('d1');
    await t.pump();
    await t.pump(const Duration(milliseconds: 60));
    final tengah = tampak(t, 'Tambah ekspor');
    tambah('d2');
    await t.pump();
    expect(tampak(t, 'Tambah ekspor'), closeTo(tengah, 1.5));
    await t.pump(const Duration(seconds: 1));
    await bongkar(t);
  });

  testWidgets('gerak dikurangi: langsung di tempatnya, dan setelah 120 milidetik tidak ada yang bergerak', (t) async {
    await chat(t, diam: true);
    final awal = tampak(t, 'Tambah ekspor');
    lanjut((n) => n
      ..langkah('c4', 'Menjalankan npm test', 'bash')
      ..hidup(fase: 'tools'));
    await t.pump();
    final y = tampak(t, 'Tambah ekspor');
    expect(awal - y, inInclusiveRange(30, 50));
    selesaikan();
    await t.pump();
    expect(find.text('Menulis csv.ts'), findsNothing);
    await t.pump(const Duration(milliseconds: 16));
    await t.pump(const Duration(milliseconds: 125));
    await t.pump(const Duration(milliseconds: 16));
    expect(t.binding.hasScheduledFrame, isFalse);
    await bongkar(t);
  });

  testWidgets('getar: pertanyaan tiba, tahan penuh, dan selesai; tidak ada yang lain', (t) async {
    final getar = <String>[];
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'HapticFeedback.vibrate') getar.add('${m.arguments}'.split('.').last);
      return null;
    });
    await chat(t);
    expect(getar, isEmpty);
    lanjut((n) => n.hidup(fase: 'tools', tanya: izinTahan));
    await t.pump();
    expect(getar, ['mediumImpact']);
    for (var i = 0; i < 30; i++) {
      await t.pump(const Duration(milliseconds: 30));
    }
    final g = await t.startGesture(t.getCenter(find.byType(TombolTahan)));
    await t.pump();
    await t.pump(Gerak.tahan + const Duration(milliseconds: 20));
    await g.up();
    expect(getar, ['mediumImpact', 'heavyImpact']);
    lanjut((n) => n.hidup(fase: 'tools'));
    await t.pump(const Duration(milliseconds: 400));
    selesaikan();
    await t.pump(const Duration(milliseconds: 400));
    expect(getar, ['mediumImpact', 'heavyImpact', 'lightImpact']);
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null);
    await bongkar(t);
  });

  testWidgets('Nempel: badannya sama cukup melompat, lalu diam; tanpa gerak ia hanya berganti gambar', (t) async {
    Widget w(SikapNempel s, {bool diam = false}) => Rupa(warna: Warna.malam, diam: diam, child: Nempel(sikap: s));
    await t.pumpWidget(w(SikapNempel.tenang));
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(w(SikapNempel.bertanya));
    expect(t.binding.hasScheduledFrame, isTrue);
    // Jam geraknya mulai di gambar pertama.
    for (var i = 0; i < 20; i++) {
      await t.pump(const Duration(milliseconds: 16));
    }
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(w(SikapNempel.tenang, diam: true));
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pump(const Duration(seconds: 10));
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('Nempel mengikuti chat: kertas selagi membaca, centang hanya bila selesai dengan baik', (t) async {
    SikapNempel sikap() => t.widget<Nempel>(find.byType(Nempel)).sikap;
    await chat(t);
    lanjut((n) => n.hidup(fase: 'tools', buka: [{'call': 'c9', 'title': 'Membaca a.ts', 'tool': 'read', 'at': 0, 'tail': ''}]));
    await t.pump();
    expect(sikap(), SikapNempel.membaca);
    lanjut((n) => n.hidup(fase: 'tools', tanya: izinTahan));
    await t.pump();
    expect(sikap(), SikapNempel.bertanya);
    lanjut((n) => n.hidup(fase: 'writing'));
    await t.pump(const Duration(milliseconds: 400));
    expect(sikap(), SikapNempel.menulis);
    selesaikan();
    await t.pump();
    expect(sikap(), SikapNempel.selesai);
    lanjut((n) => n.hidup(fase: 'thinking'));
    await t.pump();
    expect(sikap(), SikapNempel.berpikir);
    // Dihentikan pengguna: tidak ada yang perlu dirayakan.
    lanjut((n) => n
      ..usai(henti: true)
      ..hidup());
    await t.pump();
    expect(sikap(), SikapNempel.tenang);
    await t.pump(const Duration(seconds: 1));
    await bongkar(t);
  });

  testWidgets('memuat: yang cepat tidak menampilkan apa pun, yang lama memutar cincin', (t) async {
    await t.pumpWidget(Directionality(textDirection: TextDirection.ltr, child: Bahasa(teks: Teks.untuk('id'), child: const Rupa(warna: Warna.malam, diam: false, child: Center(child: Memuat())))));
    await t.pump(const Duration(milliseconds: 150));
    expect(find.byType(Nempel), findsNothing);
    expect(t.binding.hasScheduledFrame, isFalse);
    await t.pump(const Duration(milliseconds: 60));
    expect(t.state<NempelState>(find.byType(Nempel)).tampak, 'cincin');
    expect(t.binding.hasScheduledFrame, isTrue);
    await t.pumpWidget(const SizedBox());
  });

  Map<String, Object?> potong(String x, [String k = 'text']) => {'t': 'delta', 'chat': chatA, 'k': k, 'add': x};

  testWidgets('tulisan yang mengalir tampil sedikit demi sedikit, lalu mendarat tanpa berkedip', (t) async {
    await chat(t);
    const teks = 'Server ini menjalankan tiga layanan dan semuanya sehat.';
    p.pesan([potong('Memeriksa', 'thought'), potong(teks)]);
    await t.pump();
    expect(find.text(teks, findRichText: true), findsNothing);
    var lama = 0;
    for (var i = 0; i < 12; i++) {
      await t.pump(const Duration(milliseconds: 33));
      final x = find.textContaining('Ser', findRichText: true);
      final n = x.evaluate().isEmpty ? 0 : t.renderObject<RenderParagraph>(x.last).text.toPlainText().trim().length;
      expect(n, greaterThanOrEqualTo(lama));
      lama = n;
    }
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text(teks, findRichText: true), findsOneWidget);
    final y = tampak(t, teks);

    lanjut((n) => n
      ..entri([{'k': 'thought', 'text': 'Memeriksa', 'ms': 2000}, {'k': 'text', 'md': teks}])
      ..hidup(fase: 'tools'));
    for (var i = 0; i < 10; i++) {
      await t.pump(const Duration(milliseconds: 16));
      final isi = find.text(teks, findRichText: true);
      expect(isi, findsOneWidget);
      expect(t.widgetList<FadeTransition>(find.ancestor(of: isi, matching: find.byType(FadeTransition))).every((f) => f.opacity.value == 1), isTrue, reason: 'gambar ke-$i');
      expect(tampak(t, teks), closeTo(y, 3));
    }
    await bongkar(t);
  });

  testWidgets('pikiran yang tiba sekaligus digulirkan di tiga baris sampai baris terakhir, lalu jendelanya menutup', (t) async {
    await chat(t);
    final isi = [for (var i = 0; i < 24; i++) 'Pertimbangan nomor $i tentang susunan berkas.'].join('\n');
    p.pesan([potong(isi, 'thought')]);
    await t.pump();
    final jendela = find.byType(JendelaPikiran);
    expect(jendela, findsOneWidget);
    final tiga = t.getSize(jendela).height;
    // Modelnya langsung selesai: entrinya tiba, dan barisnya pindah ke bagian yang tetap.
    lanjut((n) => n
      ..entri([{'k': 'thought', 'text': isi, 'ms': 600}, {'k': 'text', 'md': 'Sudah kutimbang.'}])
      ..hidup(fase: 'tools'));
    final terlihat = <int>{};
    var lama = 0;
    for (var i = 0; i < 135; i++) {
      await t.pump(const Duration(milliseconds: 33));
      expect(jendela, findsOneWidget);
      final tulisan = find.descendant(of: jendela, matching: find.byType(RichText));
      if (tulisan.evaluate().isEmpty) break;
      if (i > 20) expect(t.getSize(jendela).height, closeTo(tiga, 1), reason: 'gambar ke-$i');
      final s = t.renderObject<RenderParagraph>(tulisan).text.toPlainText();
      final n = [for (final m in RegExp(r'nomor (\d+) ').allMatches(s)) int.parse(m.group(1)!)];
      if (n.isEmpty) continue;
      expect(n.last, greaterThanOrEqualTo(lama));
      lama = n.last;
      terlihat.add(lama);
      // Baris terbaru ada di dalam jendela, bukan terpotong di bawahnya.
      final bawah = t.getBottomLeft(jendela).dy, akhir = t.renderObject(tulisan);
      expect(MatrixUtils.transformPoint(akhir.getTransformTo(null), Offset(0, (akhir as RenderBox).size.height)).dy / t.view.devicePixelRatio, lessThan(bawah + 60));
    }
    expect(terlihat.length, greaterThan(20));
    expect(lama, 23);
    await t.pump(const Duration(seconds: 3));
    await t.pump(const Duration(milliseconds: 400));
    expect(t.getSize(jendela).height, 0);
    expect(find.text('Sudah kutimbang.', findRichText: true), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('pikiran dari riwayat tidak digulirkan, dan saat gerak dikurangi isinya langsung utuh', (t) async {
    await chat(t, diam: true);
    lanjut((n) => n..entri([{'k': 'thought', 'text': 'Pikiran lama.', 'ms': 2000}, {'k': 'text', 'md': 'Jawaban lama.'}]));
    await t.pump();
    expect(find.byType(JendelaPikiran), findsNothing);
    p.pesan([potong('Pikiran baru yang langsung utuh.', 'thought')]);
    await t.pump();
    await t.pump(const Duration(milliseconds: 16));
    await t.pump(const Duration(milliseconds: 16));
    expect(find.text('Pikiran baru yang langsung utuh.', findRichText: true), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('tulisan yang mengalir tidak membangun ulang dok', (t) async {
    await chat(t);
    await t.pump(const Duration(seconds: 1));
    p.pesan([potong('Mulai ')]);
    await t.pump(const Duration(milliseconds: 300));
    var dok = 0;
    debugOnRebuildDirtyWidget = (e, _) {
      if (e.widget is KolomTulis || e.widget is Kepala) dok++;
    };
    for (var i = 0; i < 20; i++) {
      p.pesan([potong('kata $i ')]);
      await t.pump(const Duration(milliseconds: 50));
    }
    debugOnRebuildDirtyWidget = null;
    expect(dok, 0);
    expect(find.textContaining('kata 10', findRichText: true), findsWidgets);
    await bongkar(t);
  });

  testWidgets('saat gerak dikurangi tulisannya langsung tampil utuh', (t) async {
    await chat(t, diam: true);
    p.pesan([potong('Semua kata ini langsung terlihat.')]);
    await t.pump();
    expect(find.text('Semua kata ini langsung terlihat.', findRichText: true), findsOneWidget);
    await bongkar(t);
  });
}
