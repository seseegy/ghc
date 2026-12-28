// Draf 11 di app: saran pesan berikutnya mengisi kolom tulis, tidak pernah mengirim, dan hilang pada waktunya.
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/saran_lanjutan.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/rupa/ikon.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const panjang = 'Tulis tes untuk ekspor dengan ribuan baris, termasuk angka negatif dan nama barang yang memakai titik koma';
const saran = <Isi>[
  {'label': 'Commit', 'text': 'Commit perubahan ini.'},
  {'label': 'Push draf ke main', 'text': 'Push draf ke main', 'ai': true},
  {'label': panjang, 'text': panjang, 'ai': true},
];

final t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Naskah usai([List<Isi>? x = saran]) => selesai()..hidup(lain: {'next': ?x});

Future<void> maju(WidgetTester t, [int ms = 400]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<RuangChat> chat(WidgetTester t, Naskah n, {bool gelap = true}) async {
  p = Panggung();

  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r), gelap: gelap);
  await maju(t);
  return r;
}

Finder cip(String x) => find.descendant(of: find.byType(SaranLanjutan), matching: find.text(x));
final semuaCip = find.descendant(of: find.byType(SaranLanjutan), matching: find.byType(Cip));

void main() {
  testWidgets('menekan saran mengisi kolomnya dengan teks utuh dan tidak mengirim apa pun', (t) async {
    final r = await chat(t, usai());
    expect(semuaCip, findsNWidgets(3));
    // Hanya yang ditulis model yang bertanda.
    expect(find.descendant(of: find.byType(SaranLanjutan), matching: find.byWidgetPredicate((w) => w is GambarIkon && w.ikon == Ikon.bintang)), findsNWidgets(2));
    await t.tap(cip('Commit'));
    await maju(t);
    expect((r.tulisan.text, r.tulisan.selection.baseOffset), ('Commit perubahan ini.', 21));
    expect(semuaCip, findsNothing);
    expect(kirim('message'), isEmpty);
    // Dikosongkan tanpa diubah: masih bisa memilih yang lain.
    r.tulisan.clear();
    await maju(t);
    await t.ensureVisible(cip(panjang));
    await maju(t);
    expect(t.getSize(find.ancestor(of: cip(panjang), matching: find.byType(Cip))).width, lessThan(300));
    await t.tap(cip(panjang));
    await maju(t);
    expect(r.tulisan.text, panjang);
    expect(p.hub.terkirim.where((m) => const {'message', 'send', 'chat.new'}.contains(m['t'])), isEmpty);
    await bongkar(t);
  });

  testWidgets('mengetik sendiri membuangnya sampai giliran berikutnya', (t) async {
    final r = await chat(t, usai());
    r.tulisan.text = 'h';
    await maju(t);
    r.tulisan.clear();
    await maju(t);
    expect(semuaCip, findsNothing);
    // Kabar keadaan yang sama tidak memunculkannya lagi.
    p.pesan([{'t': 'state', 'chat': chatA, 'phase': 'idle', 'next': saran}]);
    await maju(t);
    expect(semuaCip, findsNothing);
    p.pesan([{'t': 'state', 'chat': chatA, 'phase': 'thinking'}]);
    await maju(t);
    p.pesan([{'t': 'state', 'chat': chatA, 'phase': 'idle', 'next': [saran.first]}]);
    await maju(t);
    expect(semuaCip, findsOneWidget);
    await bongkar(t);
  });

  testWidgets('tidak tampil saat bekerja, saat agent bertanya, atau saat terputus', (t) async {
    final r = await chat(t, usai());
    p.pesan([{'t': 'state', 'chat': chatA, 'phase': 'thinking'}]);
    await maju(t);
    expect((semuaCip.evaluate().length, r.saran.length), (0, 0));
    p.pesan([{'t': 'state', 'chat': chatA, 'phase': 'idle', 'next': saran}]);
    await maju(t);
    expect(semuaCip, findsNWidgets(3));
    p.pesan([{'t': 'question', 'chat': chatA, ...tanyaAgent([soalKunci])}]);
    await maju(t);
    expect((semuaCip.evaluate().length, r.saran.length), (0, 0));
    p.pesan([{'t': 'question.closed', 'chat': chatA, 'q': 'q_ask'}]);
    await maju(t);
    expect(semuaCip, findsNWidgets(3));
    p.hub.fase(FaseSambung.menyambung);
    await maju(t, 6000);
    expect(semuaCip, findsNothing);
    await bongkar(t);
  });

  testWidgets('saran satu chat tidak terbawa ke chat lain, dan server lama tidak mengirimnya', (t) async {
    await chat(t, usai());
    final b = p.server.buka(chatB);
    p.pesan((izin()..hidup()).pesan);
    expect(b.saran, isEmpty);
    await bongkar(t);
    await chat(t, usai(null));
    expect(semuaCip, findsNothing);
    await bongkar(t);
  });

  group('setelannya', () {
    Future<void> buka(WidgetTester t, String kini, {bool lama = false}) async {
      var nilai = kini;
      p = Panggung();
      p.server.bisa = lama ? {'schedule'} : {'schedule', 'suggest'};
      p.hub.jawab = (m) => switch (m['t']) {
            'suggest' => {'now': nilai = m['to'] as String? ?? nilai},
            'models' => modelUji(),
            _ => null,
          };
      await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji), ukuran: const Size(390, 2400));
      await maju(t);
    }

    Future<void> ketuk(WidgetTester t, String x) async {
      await t.tap(find.text(x).last);
      await maju(t);
    }

    testWidgets('dibaca dari server dan disimpan di sana', (t) async {
      await buka(t, 'session');
      expect(find.text('Model sesi'), findsOneWidget);
      await ketuk(t, 'Saran lanjutan');
      expect(find.text('Ditulis di akhir jawaban, tanpa permintaan tambahan'), findsOneWidget);
      await ketuk(t, 'Mati');
      expect([for (final m in kirim('suggest')) m['to']], [null, 'off']);
      expect(find.descendant(of: find.byType(LayarPengaturan), matching: find.text('Mati')), findsWidgets);
      await bongkar(t);
    });

    testWidgets('model tertentu dipilih dari daftar model, tanpa Pintar dan tanpa tingkat berpikir', (t) async {
      await buka(t, 'cheapest');
      await ketuk(t, 'Saran lanjutan');
      await ketuk(t, 'Model tertentu');
      expect(find.text('Pintar'), findsNothing);
      expect(find.text(t0.seberapaDalam), findsNothing);
      await ketuk(t, 'deepseek-v4.1-flash');
      expect(kirim('suggest').last['to'], 'deepseek-v4.1-flash');
      expect(find.text('deepseek-v4.1-flash'), findsOneWidget, reason: 'kembali ke Pengaturan');
      expect(p.app.baca('baru:model'), null, reason: 'bawaan chat baru tidak ikut berubah');
      await bongkar(t);
    });

    testWidgets('server lama: barisnya tidak ada dan tidak ada yang ditanyakan', (t) async {
      await buka(t, 'session', lama: true);
      expect(find.text('Saran lanjutan'), findsNothing);
      expect(kirim('suggest'), isEmpty);
      await bongkar(t);
    });
  });

  for (final gelap in [true, false]) {
    testWidgets('gambar ${gelap ? 'gelap' : 'terang'}', (t) async {
      await chat(t, usai(), gelap: gelap);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/94-saran-lanjutan${gelap ? '' : '-terang'}.png'));
      await bongkar(t);
    });
  }
}
