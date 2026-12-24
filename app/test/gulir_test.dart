// Chat panjang: yang dibaca tidak pernah bergeser, yang baru diikuti hanya dari bawah, dan yang digambar hanya yang terlihat.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart';
import 'package:griphub_code/bagian/daftar.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/keadaan/uraian.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

/// Riwayat sepanjang [n] giliran; kira-kira 10 baris per giliran di layar HP.
Naskah panjang(int n) {
  final x = Naskah(chatA);
  for (var i = 0; i < n; i++) {
    x
      ..user('Pertanyaan $i')
      ..langkah('b$i', 'Membaca berkas-$i.ts', 'read')
      ..langkah('u$i', 'Mengubah berkas-$i.ts', 'edit', samping: '+$i', beda: [i, 0])
      ..teks('Jawaban $i dengan **tebal** dan `kode`, cukup panjang untuk patah menjadi beberapa baris di layar HP yang sempit seperti ini.\n\n- butir satu $i\n- butir dua $i\n\n```ts\nconst a$i = ${i * 2};\nexport default a$i;\n```')
      ..usai();
  }
  return x;
}

double? atas(WidgetTester t, String teks) {
  final f = find.textContaining(teks, findRichText: true);
  return f.evaluate().isEmpty ? null : t.getTopLeft(f.first).dy;
}

void main() {
  late Panggung p;
  late Naskah n;
  Future<LayarChat> buka(WidgetTester t, int banyak, {bool diam = true}) async {
    p = Panggung();
    n = panjang(banyak)..hidup(fase: 'writing', teks: 'Mulai', lain: {'since': jam(21, 3)});
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan(n.pesan);
    final l = LayarChat(ruang: r);
    await pasang(t, p, l, diam: diam);
    return l;
  }

  void tambah(String s) => p.pesan([{'t': 'delta', 'chat': chatA, 'k': 'text', 'add': s}]);

  testWidgets('di bawah: tulisan yang mengalir selalu terlihat', (t) async {
    await buka(t, 30);
    for (var i = 0; i < 40; i++) {
      tambah(' kata$i yang cukup panjang.\n\n');
      await t.pump(const Duration(milliseconds: 16));
      expect(atas(t, 'kata$i '), isNotNull, reason: 'potongan ke-$i');
      expect(atas(t, 'kata$i '), lessThan(700));
    }
    expect(t.state<DaftarChatState>(find.byType(DaftarChat)).ikut, true);
    await bongkar(t);
  });

  testWidgets('digulir ke atas: tulisan, langkah, dan entri baru tidak menggeser yang dibaca', (t) async {
    await buka(t, 60);
    await t.drag(find.byType(DaftarChat), const Offset(0, 2600));
    await t.pump();
    await t.pump(const Duration(milliseconds: 300));
    final d = t.state<DaftarChatState>(find.byType(DaftarChat));
    expect(d.ikut, false);
    expect(d.jauh.value, true);
    final tampak = [for (var i = 0; i < 60; i++) if (atas(t, 'Pertanyaan $i') case final y? when y > 120 && y < 600) (i, y)].first;
    void sama(String kapan) => expect(atas(t, 'Pertanyaan ${tampak.$1}'), closeTo(tampak.$2, .01), reason: kapan);
    for (var i = 0; i < 30; i++) {
      tambah(' terus menulis baris yang panjang sekali.\n\n');
      await t.pump(const Duration(milliseconds: 16));
      sama('tulisan $i');
    }
    p.pesan(Naskah(chatA).pesan);
    final lama = n.pesan.length;
    n
      ..pesan.removeLast()
      ..teks('Selesai menulis.')
      ..langkah('zz', 'Menjalankan tes', 'bash')
      ..usai()
      ..hidup();
    p.pesan(n.pesan.sublist(lama - 1));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    sama('giliran selesai');
    d.keBawah();
    await t.pump();
    await t.pump(const Duration(seconds: 1));
    expect(d.ikut, true);
    expect(atas(t, 'Selesai menulis.'), isNotNull);
    await bongkar(t);
  });

  testWidgets('lipatan dibuka: kepalanya tetap di tempat', (t) async {
    await buka(t, 20);
    await t.drag(find.byType(DaftarChat), const Offset(0, 900));
    await t.pump(const Duration(milliseconds: 300));
    double? y;
    Finder? f;
    for (var i = 0; i < 10 && y == null; i++) {
      for (final e in find.byWidgetPredicate((w) => w is GambarBarang && w.b is BarangLipat).evaluate()) {
        final x = find.byWidget(e.widget), dy = t.getTopLeft(x).dy;
        if (dy > 200 && dy < 550) (y, f) = (dy, find.byKey(ValueKey((e.widget as GambarBarang).b.kunci)));
      }
      if (y == null) await t.drag(find.byType(DaftarChat), const Offset(0, 150));
      await t.pump(const Duration(milliseconds: 300));
    }
    await t.tap(f!);
    await t.pump();
    for (var i = 0; i < 40; i++) {
      await t.pump(const Duration(milliseconds: 16));
      expect(t.getTopLeft(f).dy, closeTo(y!, .6), reason: 'gambar ke-$i');
    }
    expect(find.textContaining('Membaca berkas-', findRichText: true), findsWidgets);
    await bongkar(t);
  });

  testWidgets('yang lebih lama dimuat saat hampir sampai atas, tanpa melompat', (t) async {
    p = Panggung();
    final semua = panjang(40).pesan;
    final potong = semua.length ~/ 2;
    final Isi batas = semua[potong];
    final hidup = Naskah(chatA)..hidup();
    p.hub.jawab = (m) => m['t'] == 'chat.older' ? {'entries': semua.sublist(0, potong), 'more': false} : null;
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan([...semua.sublist(potong), {...hidup.pesan.single, 'tip': semua.last['e'], 'older': true}]);
    await pasang(t, p, LayarChat(ruang: r));
    expect(batas['up'], isNotNull);
    for (var i = 0; i < 40 && !p.hub.terkirim.any((m) => m['t'] == 'chat.older'); i++) {
      await t.drag(find.byType(DaftarChat), const Offset(0, 500));
      await t.pump(const Duration(milliseconds: 16));
    }
    await t.pump(const Duration(milliseconds: 100));
    expect(p.hub.terkirim.where((m) => m['t'] == 'chat.older'), hasLength(1));
    expect(r.k.entri, hasLength(semua.length));
    expect(r.k.lompat, 0);
    await t.drag(find.byType(DaftarChat), const Offset(0, 100000));
    await t.pump(const Duration(milliseconds: 100));
    for (var i = 0; i < 60 && atas(t, 'Pertanyaan 0') == null; i++) {
      await t.drag(find.byType(DaftarChat), const Offset(0, 1500));
      await t.pump(const Duration(milliseconds: 16));
    }
    expect(atas(t, 'Pertanyaan 0'), isNotNull);
    await bongkar(t);
  });

  testWidgets('10.000 baris: hanya yang terlihat yang dibangun, dan satu potongan tulisan tidak membangun yang lain', (t) async {
    final jam = Stopwatch()..start();
    await buka(t, 1000);
    final buka1 = jam.elapsedMilliseconds;
    expect(find.byType(GambarBarang).evaluate().length, lessThan(40));
    jam.reset();
    for (var i = 0; i < 100; i++) {
      tambah(' lagi $i');
      await t.pump(const Duration(milliseconds: 16));
    }
    final alir = jam.elapsedMilliseconds / 100;
    jam.reset();
    for (var i = 0; i < 100; i++) {
      await t.drag(find.byType(DaftarChat), const Offset(0, 300));
      await t.pump(const Duration(milliseconds: 16));
    }
    final gulir = jam.elapsedMilliseconds / 100;
    // ignore: avoid_print
    print('1.000 giliran: buka $buka1 ms, tulisan $alir ms per gambar, gulir $gulir ms per gambar (mode debug di komputer)');
    expect(alir, lessThan(16));
    expect(gulir, lessThan(40));
    await bongkar(t);
  });

  testWidgets('tinjau: berkas 5.000 baris', (t) async {
    p = Panggung();
    final baris = ['--- a/x', '+++ b/x', '@@ -1,2500 +1,5000 @@', for (var i = 0; i < 2500; i++) ...['+  const tambah$i = hitung($i, "teks"); // komentar', ' lama$i']];
    p.hub.jawab = (m) => m['t'] != 'diff' ? null : (m['path'] == null ? {'items': [{'id': 'i', 'path': 'besar.ts', 'action': 'edit', 'plus': 2500, 'minus': 0, 'binary': false, 'touched': false, 'reviewed': false}]} : {'path': 'besar.ts', 'id': 'i', 'binary': false, 'patch': baris});
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan((Naskah(chatA)..user('x')..hidup()).pesan);
    final jam = Stopwatch()..start();
    await pasang(t, p, LayarTinjau(ruang: r));
    final buka = jam.elapsedMilliseconds;
    expect(find.textContaining('tambah0 ', findRichText: true), findsOneWidget);
    jam.reset();
    for (var i = 0; i < 100; i++) {
      await t.drag(find.byType(GambarBeda), const Offset(0, -700));
      await t.pump(const Duration(milliseconds: 16));
    }
    final gulir = jam.elapsedMilliseconds / 100;
    // ignore: avoid_print
    print('5.000 baris: buka $buka ms, gulir $gulir ms per gambar (mode debug di komputer)');
    expect(find.byType(RichText).evaluate().length, lessThan(300));
    expect(gulir, lessThan(40));
    // Baris yang ditekan lama bisa diberi arahan, dan arahannya menyebut berkas dan nomornya.
    final satu = find.textContaining('const tambah', findRichText: true).at(5);
    await t.longPress(satu);
    await t.pump(const Duration(milliseconds: 600));
    await t.enterText(find.byType(EditableText), 'pakai let');
    await t.pump(const Duration(milliseconds: 300));
    await t.testTextInput.receiveAction(TextInputAction.newline);
    await t.tap(find.bySemanticsLabel('Kirim'));
    await t.pump(const Duration(milliseconds: 100));
    expect(p.hub.terkirim.last['text'], matches(r'^besar\.ts:\d+\npakai let$'));
    await bongkar(t);
  });

  test('uraian yang mengalir sama dengan uraian sekali jadi, di potongan mana pun', () {
    const md = '# Judul\n\nSatu **tebal** dan `kode`.\n\n- a\n- b\n\n```ts\nconst x = `**`;\n\nlagi();\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAkhir *miring*.';
    final m = UraianMengalir();
    for (var i = 1; i <= md.length; i++) {
      m.isi(md.substring(0, i));
    }
    expect('${[...m.tetap, ...m.ekor]}', '${uraikan(md)}');
    expect(m.kunci, greaterThan(3));
  });
}
