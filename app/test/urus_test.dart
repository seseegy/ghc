// Menyalin, memilih teks, mengurus chat, mencari, dan memuat ulang: yang ditekan menjadi pesan yang benar ke server.
library;

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/cari.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/pilih_teks.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart' as isi;
import 'alat/isi.dart' show Naskah, chatA, chatB, selesai;
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
String? papan;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<RuangChat> chat(WidgetTester t, Naskah n) async {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..pesan(isi.beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r));
  return r;
}

Future<void> beranda(WidgetTester t) async {
  p = Panggung()..pesan(isi.beranda);
  await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
}

Future<void> tekan(WidgetTester t, String s) async {
  await t.ensureVisible(find.text(s).last);
  await t.pump();
  await t.tap(find.text(s).last);
  await maju(t);
}

Future<void> menu(WidgetTester t, String s) async {
  await t.tap(find.bySemanticsLabel(t0.menu));
  await maju(t);
  await tekan(t, s);
}

const jawaban = 'Ini **caranya**:\n\n```sh\nnpm ci && npm run bangun -- --semua --tanpa-tembolok --lapor=berkas.json\n```\n\nSelesai.';
Naskah berkode() => Naskah(chatA)
  ..user('Caranya?')
  ..teks('Saya lihat dulu.')
  ..langkah('c1', 'Membaca a.ts', 'read')
  ..teks(jawaban)
  ..usai()
  ..hidup();

void main() {
  setUp(() {
    papan = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async {
      if (m.method == 'Clipboard.setData') papan = (m.arguments as Map)['text'] as String;
      return null;
    });
  });

  testWidgets('tombol salin di blok kode: isinya kode saja, tandanya di tempat, lalu kembali', (t) async {
    await chat(t, berkode());
    await t.tap(find.bySemanticsLabel(t0.salinKode));
    await t.pump();
    expect(papan, 'npm ci && npm run bangun -- --semua --tanpa-tembolok --lapor=berkas.json');
    expect(find.bySemanticsLabel(t0.tersalin), findsOneWidget);
    expect(p.app.kabar.value, isNull);
    await t.pump(const Duration(milliseconds: 2100));
    expect(find.bySemanticsLabel(t0.salinKode), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('kode di dalam kutipan, peringatan, dan kutipan bertingkat juga punya tombol salin', (t) async {
    await chat(
      t,
      Naskah(chatA)
        ..user('Caranya?')
        ..teks('> ```sh\n> satu\n> ```\n\n> [!WARNING]\n> Awas:\n>\n> ```sh\n> echo .env >> .gitignore\n> git add .\n> ```\n\n> > ```\n> > tiga\n> > ```\n\n```sh\nempat\n```')
        ..usai()
        ..hidup(),
    );
    final tombol = find.bySemanticsLabel(t0.salinKode);
    expect(tombol, findsNWidgets(4));
    // Daftarnya disusun dari bawah.
    for (final (i, x) in ['empat', 'tiga', 'echo .env >> .gitignore\ngit add .', 'satu'].indexed) {
      await t.ensureVisible(tombol.at(i));
      await t.pump();
      await t.tap(tombol.at(i));
      await t.pump();
      expect(papan, x);
      expect(find.bySemanticsLabel(t0.tersalin), findsOneWidget);
      await t.pump(const Duration(milliseconds: 2100));
    }
    await bongkar(t);
  });

  testWidgets('kode di dalam pikiran bisa disalin tanpa menutup pikirannya', (t) async {
    await chat(t, Naskah(chatA)
      ..user('Caranya?')
      ..entri([{'k': 'thought', 'text': 'Coba ini:\n\n```sh\nls -la\n```', 'ms': 4000}])
      ..teks('Selesai.')
      ..usai()
      ..hidup());
    await t.tap(find.textContaining(t0.berpikir).first);
    await maju(t);
    await t.tap(find.bySemanticsLabel(t0.salinKode));
    await t.pump();
    expect(papan, 'ls -la');
    expect(find.bySemanticsLabel(t0.tersalin), findsOneWidget);
    await t.pump(const Duration(milliseconds: 2100));
    expect(find.bySemanticsLabel(t0.salinKode), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('baris kode yang panjang bisa dipatahkan dan dikembalikan', (t) async {
    await chat(t, berkode());
    final kode = find.textContaining('npm ci', findRichText: true);
    final satu = t.getSize(kode).height;
    await t.tap(find.bySemanticsLabel(t0.kodePatah));
    await maju(t);
    expect(t.getSize(kode).height, greaterThan(satu * 1.5));
    await t.tap(find.bySemanticsLabel(t0.kodeGeser));
    await maju(t);
    expect(t.getSize(kode).height, satu);
    await bongkar(t);
  });

  testWidgets('salin seluruh jawaban: Markdown utuh, tanpa tulisan sebelum langkahnya', (t) async {
    await chat(t, berkode());
    await t.tap(find.bySemanticsLabel(t0.salinJawaban));
    await t.pump();
    expect(papan, jawaban);
    await t.pump(const Duration(seconds: 3));
    await bongkar(t);
  });

  testWidgets('tekan lama paragraf: tidak langsung menyalin, tetapi membuka menu', (t) async {
    final r = await chat(t, berkode());
    await t.longPress(find.textContaining('Selesai.', findRichText: true));
    await maju(t);
    expect(papan, isNull);
    await t.tap(find.text(t0.salinBagian));
    await t.pump();
    expect(papan, 'Selesai.');
    expect(find.text(t0.tersalin), findsOneWidget);
    await maju(t, 800);
    expect(find.text(t0.pilihTeks), findsNothing, reason: 'menunya menutup sendiri');
    await t.longPress(find.textContaining('Selesai.', findRichText: true));
    await maju(t);
    await tekan(t, t0.pilihTeks);
    expect(find.byType(LayarPilihTeks), findsOneWidget);
    expect(t.widget<SelectableText>(find.byType(SelectableText)).data, contains('Ini caranya:'));
    // Sebagian dipilih, lalu dikutip ke kolom tulis tanpa menghapus yang sudah ditulis.
    r.tulisan.text = 'Sudah kutulis';
    t.widget<SelectableText>(find.byType(SelectableText)).onSelectionChanged!(const TextSelection(baseOffset: 0, extentOffset: 11), null);
    await t.pump();
    await tekan(t, t0.kutip);
    expect(find.byType(LayarPilihTeks), findsNothing);
    expect(r.tulisan.text, startsWith('Sudah kutulis\n\n> '));
    expect(r.tulisan.text, endsWith('\n\n'));
    expect(r.tulisan.text.split('\n').where((b) => b.startsWith('>')).join('').length, lessThan(20));
    await bongkar(t);
  });

  testWidgets('fork dari pesanmu: chat baru terbuka dengan pesannya siap diubah', (t) async {
    final r = await chat(t, selesai());
    p.hub.jawab = (m) => m['t'] == 'chat.fork' ? {'chat': 'baru-1', 'text': 'Tambahkan tombol'} : null;
    await t.longPress(find.textContaining('dibuka di Excel'));
    await maju(t);
    await tekan(t, t0.forkSini);
    expect(kirim('chat.fork').single, containsPair('e', r.k.entri.first.e));
    expect(t.widget<LayarChat>(find.byType(LayarChat)).ruang.chat, 'baru-1');
    expect(p.server.ruang['baru-1']!.tulisan.text, 'Tambahkan tombol');
    await bongkar(t);
  });

  testWidgets('fork dari pesan pertama: kembali ke beranda dengan tulisannya', (t) async {
    await beranda(t);
    await t.tap(find.text('Perbaiki tampilan struk'));
    await maju(t);
    p.pesan((Naskah('c4')..user('Struknya terpotong')..teks('Sudah.')..usai()..hidup()).pesan);
    await maju(t);
    p.hub.jawab = (m) => m['t'] == 'chat.fork' ? {'chat': null, 'text': 'Struknya terpotong'} : null;
    await t.longPress(find.text('Struknya terpotong'));
    await maju(t);
    await tekan(t, t0.forkSini);
    expect(find.byType(LayarChat), findsNothing);
    expect(t.widget<EditableText>(find.byType(EditableText)).controller.text, 'Struknya terpotong');
    expect(p.app.baca('baru:folder'), '/home/kamu/toko-kopi');
    await bongkar(t);
  });

  testWidgets('fork dari jawaban lama memakai entri terakhir gilirannya', (t) async {
    final r = await chat(t, Naskah(chatA)..user('a')..teks('Satu.')..usai()..user('b')..teks('Dua.')..usai()..hidup());
    p.hub.jawab = (m) => m['t'] == 'chat.fork' ? {'chat': 'baru-2', 'text': ''} : null;
    // Yang lebih atas di layar, yaitu jawaban pertama.
    final titik = find.bySemanticsLabel(t0.pilihanLain);
    final atas = t.getCenter(titik.first).dy < t.getCenter(titik.last).dy ? titik.first : titik.last;
    await t.tap(atas);
    await maju(t);
    await tekan(t, t0.forkSini);
    expect(kirim('chat.fork').single['e'], r.k.entri[2].e);
    await bongkar(t);
  });

  testWidgets('hapus: ditanya dulu, lalu kembali ke beranda', (t) async {
    await beranda(t);
    await t.tap(find.text('Perbaiki tampilan struk'));
    await maju(t);
    p.pesan((Naskah('c4')..user('x')..teks('Sudah.')..usai()..hidup()).pesan);
    await maju(t);
    await menu(t, t0.hapusChat);
    expect(kirim('chat.delete'), isEmpty);
    await tekan(t, t0.batal);
    expect(kirim('chat.delete'), isEmpty);
    p.hub.jawab = (m) => m['t'] == 'chat.delete' ? const <String, Object?>{} : null;
    await menu(t, t0.hapusChat);
    await tekan(t, t0.hapus);
    expect(kirim('chat.delete').single['chat'], 'c4');
    expect(find.byType(LayarChat), findsNothing);
    p.pesan([{'t': 'chat.gone', 'chat': 'c4'}]);
    await maju(t);
    expect(find.text('Perbaiki tampilan struk'), findsNothing);
    await bongkar(t);
  });

  testWidgets('hapus ditolak server: sebabnya tampil dan chatnya tetap terbuka', (t) async {
    await chat(t, selesai());
    p.hub.jawab = (m) => m['t'] == 'chat.delete' ? {'t': 'error', 're': m['id'], 'code': 'running', 'text': 'Agent masih bekerja', 'retry': true} : null;
    await menu(t, t0.hapusChat);
    await tekan(t, t0.hapus);
    expect(p.app.kabar.value, 'Agent masih bekerja');
    expect(find.byType(LayarChat), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('chat yang bekerja tidak bisa dihapus atau difork, dan sebabnya tertulis', (t) async {
    await beranda(t);
    await t.longPress(find.text('Tambah ekspor CSV'));
    await maju(t);
    expect(find.text(t0.hentikanDulu), findsOneWidget);
    await tekan(t, t0.hapusChat);
    expect(find.text(t0.hapusTanya), findsNothing);
    await tekan(t, t0.forkChat);
    expect(kirim('chat.fork'), isEmpty);
    await bongkar(t);
  });

  testWidgets('ganti nama dan arsip dari daftar', (t) async {
    await beranda(t);
    p.hub.jawab = (m) => const {'chat.name', 'chat.archive'}.contains(m['t']) ? const <String, Object?>{} : null;
    await t.longPress(find.text('Perbaiki tampilan struk'));
    await maju(t);
    await tekan(t, t0.gantiNama);
    await t.enterText(find.byType(EditableText).last, '  Struk kasir ');
    await maju(t);
    await tekan(t, t0.simpan);
    expect(kirim('chat.name').single, allOf(containsPair('chat', 'c4'), containsPair('name', 'Struk kasir')));
    await t.longPress(find.text('Naikkan versi Prisma'));
    await maju(t);
    await tekan(t, t0.arsipkan);
    expect(kirim('chat.archive').single, allOf(containsPair('chat', 'c5'), containsPair('on', true)));
    p.pesan([{'t': 'chat.meta', 'row': {...isi.baris('c5', 'Naikkan versi Prisma', 'pakar', 'done', '', jam(17, 12)), 'archived': true}}]);
    await maju(t);
    expect(find.text('Naikkan versi Prisma'), findsNothing);
    await bongkar(t);
  });

  testWidgets('cari: kata, folder, arsip, dan halaman berikutnya', (t) async {
    p = Panggung()..pesan(isi.beranda);
    p.hub.jawab = (m) => m['t'] != 'chats.list'
        ? null
        : (m['after'] != null ? {'rows': [isi.baris('t2', 'Halaman dua', 'pakar', 'done', '', jam(1, 0))], 'more': false} : {'rows': [isi.baris('t1', 'Ketemu', 'pakar', 'done', '', jam(2, 0))], 'more': true, 'next': '1:t1'});
    await pasang(t, p, LayarCari(server: p.server, kini: kiniUji));
    await t.enterText(find.byType(EditableText), 'ekspor csv');
    await maju(t);
    expect(kirim('chats.list').last, containsPair('q', 'ekspor csv'));
    await t.tap(find.text('pakar').last);
    await maju(t);
    expect(kirim('chats.list').last, containsPair('folder', '/home/kamu/pakar'));
    await t.tap(find.text(t0.arsip).last);
    await maju(t);
    expect(kirim('chats.list').last, containsPair('archived', true));
    await t.tap(find.text(t0.muatLagi));
    await maju(t);
    expect(kirim('chats.list').last, containsPair('after', '1:t1'));
    expect(find.text('Halaman dua'), findsOneWidget);
    expect(p.server.baris.containsKey('t1'), isFalse, reason: 'beranda tidak ikut terisi hasil pencarian');
    await t.tap(find.text('Ketemu'));
    await maju(t);
    expect(p.server.baris.containsKey('t1'), isTrue);
    await bongkar(t);
  });

  testWidgets('cari selagi putus: yang tersimpan di HP tetap bisa disaring', (t) async {
    p = Panggung()..pesan(isi.beranda);
    p.hub.fase(FaseSambung.jeda);
    await pasang(t, p, LayarCari(server: p.server, kini: kiniUji));
    await t.enterText(find.byType(EditableText), 'pakar LOGIN');
    await maju(t);
    expect(find.text('Cari sumber lambatnya login'), findsOneWidget);
    expect(find.text('Tambah ekspor CSV'), findsNothing);
    expect(find.text(t0.cariPutus), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('beranda ditarik ke bawah: daftar dan saldo diambil lagi, yang hilang di server ikut hilang', (t) async {
    await beranda(t);
    p.hub.jawab = (m) => switch (m['t']) { 'chats.list' => {'rows': [isi.baris('n1', 'Chat baru', 'pakar', 'done', '', jam(20, 0))], 'more': false}, 'account' => {'balance': 9.5, 'today': 1, 'daily': 0}, _ => null };
    await t.fling(find.text('Perbaiki tampilan struk'), const Offset(0, 400), 1200);
    await t.pump();
    for (var i = 0; i < 8; i++) {
      await t.pump(const Duration(milliseconds: 250));
    }
    expect(kirim('chats.list'), hasLength(1));
    expect(find.text('Chat baru'), findsOneWidget);
    expect(find.text('Perbaiki tampilan struk'), findsNothing);
    expect(p.server.akun!.saldo, 9.5);
    await bongkar(t);
  });

  testWidgets('muat ulang chat: isi lama tetap ada sampai yang baru datang', (t) async {
    final r = await chat(t, selesai());
    final n = r.k.entri.length;
    await menu(t, t0.muatUlang);
    final m = kirim('chat.open').last;
    expect(m['after'], isNot(r.k.ujung));
    expect(r.k.entri, hasLength(n));
    final baru = Naskah(chatA)..user('Isi dari server')..teks('Baru.')..hidup();
    p.pesan([{'t': 'reset', 'chat': chatA, 'tip': null}, ...baru.pesan, {'t': 'ok', 're': m['id']}]);
    await maju(t);
    expect(r.k.entri, hasLength(2));
    expect(r.k.lompat, 0);
    expect(find.text('Isi dari server'), findsOneWidget);
    expect(p.app.kabar.value, t0.dimuatUlang);
    await bongkar(t);
  });

  testWidgets('ringkas dari menu, dan tidak bisa selagi agent bekerja', (t) async {
    await chat(t, selesai());
    await menu(t, t0.ringkasChat);
    expect(kirim('chat.compact').single['chat'], chatA);
    await bongkar(t);
    await chat(t, isi.bekerja());
    await menu(t, t0.ringkasChat);
    expect(kirim('chat.compact'), isEmpty);
    await bongkar(t);
  });

  testWidgets('gambar dari internet tidak dimuat sebelum ditekan', (t) async {
    await chat(t, Naskah(chatB)..user('x')..teks('![Panel](https://contoh.id/p.png)\n\n![Lokal](./a.png)')..usai()..hidup());
    expect(find.byType(Image), findsNothing);
    expect(find.text(t0.gambarDari('contoh.id')), findsOneWidget);
    await t.tap(find.text('Lokal'));
    await maju(t);
    expect(find.byType(Image), findsNothing);
    await t.tap(find.text('Panel'));
    await t.pump();
    expect(find.byType(Image), findsOneWidget);
    await maju(t);
    // Server uji Flutter menjawab 400 untuk semua alamat.
    expect(find.text(t0.gambarGagal), findsOneWidget);
    await bongkar(t);
  });
}
