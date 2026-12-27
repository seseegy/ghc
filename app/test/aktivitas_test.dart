/// Grafik aktivitas: kartu di beranda, layar setahun, rincian satu hari, dan server yang belum mengenalnya.
library;

import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/grafik.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/aktivitas.dart';
import 'package:griphub_code/layar/aktivitas.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/rupa/rupa.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

/// Rabu, sama dengan [kiniUji].
const hariIni = '2026-12-23';

/// Bentuk yang dikirim server; tingkatnya dihitung di sana dan dites di `test/aktivitas.test.ts`.
Isi contohAktif({bool kosong = false, bool khusus = false, int naik = 12}) {
  final dari = geserHari(hariIni, -hariKe(hariIni) - 52 * 7);
  final hari = <Isi>[];
  for (var i = 0; !kosong; i++) {
    final h = geserHari(dari, i);
    if (h.compareTo(hariIni) > 0) break;
    final n = (i * 7919 + i * i * 31) % 17, akhirPekan = hariKe(h) > 4;
    final giliran = h == hariIni ? 6 : i < 120 ? (n > 12 ? 1 : 0) : (akhirPekan ? (n > 11 ? 2 : 0) : (n < 3 ? 0 : n));
    if (giliran == 0) continue;
    int tingkat(int x) => x > 11 ? 4 : (x > 7 ? 3 : (x > 3 ? 2 : 1));
    hari.add({'d': h, 'turns': giliran, 'chats': 1 + giliran ~/ 5, 'files': giliran ~/ 2, 'commits': giliran ~/ 6, if (!khusus) 'credits': giliran * 1.84, 'ms': giliran * 310000, 'model': 'deepseek-v4.1-flash-abliterated', 'l': [tingkat(giliran), giliran < 2 ? 0 : tingkat(giliran ~/ 2 + 3), if (!khusus) tingkat(giliran)]});
  }
  Isi jumlah(num n) => {'total': kosong ? 0 : n, 'week': kosong ? 0 : 38, 'before': kosong ? 0 : 38 - naik, 'top': kosong ? null : {'day': '2026-12-17', 'value': 15}};
  return {
    'today': hariIni, 'from': dari, 'by': ['turns', 'output', if (!khusus) 'credits'], 'days': hari,
    'sum': {'turns': jumlah(1412), 'output': jumlah(903), if (!khusus) 'credits': jumlah(2598.1)},
    'folders': kosong ? <String>[] : ['/home/kamu/toko-kopi', '/home/kamu/pakar'],
  };
}

Panggung panggung({Isi? isi, Iterable<String> bisa = const ['activity'], bool en = false, Map<String, String> setelan = const {}}) {
  final p = Panggung(en: en, setelan: setelan)..sapa(bisa);
  p.hub.jawab = (m) => switch (m['t']) {
        'activity' => isi ?? contohAktif(),
        'activity.day' => {'rows': [baris('c4', 'Perbaiki tampilan struk', 'toko-kopi', 'done', '3 berkas, tes lulus', jam(19, 40))]},
        _ => null,
      };
  p.pesan(beranda);
  return p;
}

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Finder teksKaya(String x) => find.byWidgetPredicate((w) => w is Text && (w.data ?? w.textSpan?.toPlainText() ?? '').contains(x));
List<Isi> diminta(Panggung p, String t) => [for (final m in p.hub.terkirim) if (m['t'] == t) m];

/// Pusat kotak [hari] di grafik yang sedang tampil.
Offset titik(WidgetTester t, String hari) {
  final g = find.descendant(of: find.byType(GrafikAktivitas), matching: find.byType(CustomPaint)).last;
  final kotak = t.getRect(g);
  final kolom = uraiHari(hariIni).add(Duration(days: 6 - hariKe(hariIni))).difference(uraiHari(hari)).inDays ~/ 7;
  return Offset(kotak.right - UkuranGrafik.tepi - UkuranGrafik.kotak / 2 - kolom * UkuranGrafik.langkah, kotak.bottom - UkuranGrafik.tepi - UkuranGrafik.kotak / 2 - (6 - hariKe(hari)) * UkuranGrafik.langkah);
}

void main() {
  test('uraian dari server: nilai, tingkat, dan simpanan yang rusak', () {
    final a = Aktivitas(contohAktif());
    expect((a.minggu, a.kini), (53, hariIni));
    expect(a.ukuran, ['turns', 'output', 'credits']);
    final h = a.hari[hariIni]!;
    expect(h.nilai('output'), h.berkas + h.commit);
    expect(a.tingkat(hariIni, 'turns'), h.tingkat[0]);
    expect((a.tingkat('2020-01-01', 'turns'), a.tingkat(hariIni, 'lain')), (0, 0));
    expect(Aktivitas.baca(jsonEncode(contohAktif()))!.hari.length, a.hari.length);
    for (final x in [null, '', '{}', '{"today":1}', '[]']) {
      expect(Aktivitas.baca(x), isNull);
    }
    expect((hariKe('2026-12-21'), hariKe('2026-12-27'), geserHari('2026-12-31', 1)), (0, 6, '2027-01-01'));
  });

  for (final (nama, w) in [('gelap', Warna.malam), ('terang', Warna.siang)]) {
    test('kelima tingkat berbeda terang-gelapnya, juga tanpa membedakan warna: $nama', () {
      final l = [for (var i = 0; i < 5; i++) warnaTingkat(w, i).computeLuminance()];
      for (var i = 1; i < 5; i++) {
        final (a, b) = l[i] > l[i - 1] ? (l[i], l[i - 1]) : (l[i - 1], l[i]);
        expect((a + .05) / (b + .05), greaterThan(1.15), reason: '$i');
        expect((l[i] - l[i - 1]).sign, (l[4] - l[0]).sign, reason: 'searah');
      }
    });
  }

  group('kartu di beranda', () {
    testWidgets('tampil di bawah yang menunggu dan bekerja, lalu membuka layarnya', (t) async {
      final p = panggung();
      await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji), ukuran: const Size(390, 1400));
      await maju(t);
      expect(find.byType(KartuAktivitas), findsOneWidget);
      expect(teksKaya('minggu ini 38 ↑12'), findsOneWidget);
      expect(t.getTopLeft(find.byType(KartuAktivitas)).dy, greaterThan(t.getTopLeft(find.text('Cari sumber lambatnya login')).dy));
      expect(t.getTopLeft(find.byType(KartuAktivitas)).dy, lessThan(t.getTopLeft(find.text('Perbaiki tampilan struk')).dy));
      await t.tap(find.text('Aktivitas'));
      await maju(t);
      expect(find.byType(LayarAktivitas), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('server lama atau dimatikan: tidak tampil dan tidak ada yang diminta', (t) async {
      for (final p in [panggung(bisa: ['guide']), panggung(setelan: {kunciKartuAktivitas: 'mati'})]) {
        await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
        await maju(t);
        expect(find.byType(KartuAktivitas), findsNothing);
        expect(diminta(p, 'activity'), isEmpty);
        await bongkar(t);
      }
    });

    testWidgets('diambil lagi setelah kerjaan selesai dan setelah tersambung lagi', (t) async {
      final p = panggung();
      await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
      expect(diminta(p, 'activity').length, 1);
      p.pesan([{'t': 'chat.meta', 'row': baris(chatA, 'Tambah ekspor CSV', 'pakar', 'done', 'Beres', jam(21, 4))}]);
      await t.pump();
      await t.pump(const Duration(seconds: 2));
      expect(diminta(p, 'activity').length, 2);
      p.hub.fase(FaseSambung.menyambung);
      p.hub.fase(FaseSambung.tersambung);
      await t.pump();
      await t.pump(const Duration(seconds: 2));
      expect(diminta(p, 'activity').length, 3);
      await bongkar(t);
    });

    testWidgets('selalu berakhir di minggu ini dan muat di layar sempit dengan huruf besar', (t) async {
      for (final (lebar, huruf) in [(360.0, 1.0), (320.0, 2.0), (700.0, 1.0)]) {
        final p = panggung();
        await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji), ukuran: Size(lebar, 1600), huruf: huruf);
        await maju(t);
        expect(t.takeException(), isNull);
        final kartu = t.getRect(find.byType(GrafikAktivitas)), g = t.getRect(find.descendant(of: find.byType(GrafikAktivitas), matching: find.byType(CustomPaint)).last);
        expect(g.right, lessThanOrEqualTo(kartu.right + .5));
        expect(g.left, greaterThanOrEqualTo(kartu.left));
        if (lebar == 360) expect(((g.width - 4 + 3) / UkuranGrafik.langkah).round(), inInclusiveRange(18, 21));
        await bongkar(t);
      }
    });

    testWidgets('bisa dimatikan dan dinyalakan lagi di Pengaturan', (t) async {
      final p = panggung();
      await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji), ukuran: const Size(390, 1600));
      await t.ensureVisible(find.text(t0.kartuAktivitas));
      await maju(t);
      await t.tap(find.text(t0.kartuAktivitas));
      await maju(t);
      expect(p.app.baca(kunciKartuAktivitas), 'mati');
      await t.tap(find.text(t0.kartuAktivitas));
      await maju(t);
      expect(p.app.baca(kunciKartuAktivitas), isNull);
      await bongkar(t);
    });
  });

  group('layar aktivitas', () {
    testWidgets('dibuka di minggu ini; satu kotak membuka rincian, lalu daftar chat hari itu', (t) async {
      final p = panggung();
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      expect(find.text('1.412'), findsOneWidget);
      expect(teksKaya('paling sibuk Kam 17 Des (15)'), findsOneWidget);
      expect(find.text(t0.ketukKotak), findsOneWidget);
      final geser = t.state<ScrollableState>(find.descendant(of: find.byType(GrafikAktivitas), matching: find.byType(Scrollable)));
      expect(geser.position.pixels, 0);
      expect(geser.position.maxScrollExtent, greaterThan(300));

      const h = '2026-12-17';
      await t.tapAt(titik(t, h));
      await maju(t);
      final x = p.server.aktivitas!.hari[h]!;
      expect(find.text('Kamis, 17 Desember 2026'), findsOneWidget);
      expect(find.text('${x.giliran} giliran · ${x.chat} chat · ${x.berkas} berkas diubah · ${x.commit} commit'), findsOneWidget);
      expect(teksKaya('kredit · ${t0.lama(x.ms)} agent bekerja'), findsOneWidget);
      expect(teksKaya('Paling sering: ${x.model}'), findsOneWidget);
      await t.tap(find.text(t0.lihatChat(x.chat)));
      await maju(t);
      expect(diminta(p, 'activity.day').single['day'], h);
      expect(find.text('Perbaiki tampilan struk'), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('kotak yang jauh dicapai dengan menggeser; hari yang belum lewat tidak bisa diketuk', (t) async {
      final p = panggung();
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      final besok = titik(t, hariIni) + const Offset(0, UkuranGrafik.langkah);
      await t.tapAt(besok);
      await maju(t);
      expect(find.text(t0.ketukKotak), findsOneWidget);
      await t.drag(find.byType(GrafikAktivitas), const Offset(2000, 0));
      await t.pumpAndSettle();
      await t.tapAt(titik(t, p.server.aktivitas!.dari));
      await maju(t);
      expect(find.text(t0.tanggalPanjang(p.server.aktivitas!.dari)), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('ukuran dan proyek bisa diganti; kartu beranda tetap semua proyek', (t) async {
      final p = panggung();
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      await t.tap(find.widgetWithText(Cip, 'Hasil'));
      await maju(t);
      expect(find.text('903'), findsOneWidget);
      await t.tap(find.widgetWithText(Cip, 'Kredit'));
      await maju(t);
      expect(teksKaya('kredit dalam setahun'), findsOneWidget);
      final semua = p.server.aktivitas;
      await t.ensureVisible(find.widgetWithText(Cip, 'Semua proyek'));
      await maju(t);
      await t.tap(find.widgetWithText(Cip, 'Semua proyek'));
      await maju(t);
      await t.tap(find.text('toko-kopi'));
      await maju(t);
      expect(diminta(p, 'activity').last['folder'], '/home/kamu/toko-kopi');
      expect(find.widgetWithText(Cip, 'toko-kopi'), findsOneWidget);
      expect(identical(p.server.aktivitas, semua), isTrue);
      await bongkar(t);
    });

    testWidgets('endpoint khusus: tanpa pilihan kredit, dan rinciannya tidak menyebut kredit', (t) async {
      final p = panggung(isi: contohAktif(khusus: true));
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      expect([for (final c in t.widgetList<Cip>(find.byType(Cip))) c.teks], ['Giliran', 'Hasil', 'Semua proyek']);
      await t.tapAt(titik(t, '2026-12-17'));
      await maju(t);
      expect(teksKaya('agent bekerja'), findsOneWidget);
      expect(teksKaya('kredit'), findsNothing);
      await bongkar(t);
    });

    testWidgets('pembaca layar: setiap kotak punya tanggal dan nilainya, dan bisa ditekan', (t) async {
      final pegang = t.ensureSemantics();
      final p = panggung();
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      final n = p.server.aktivitas!.hari[hariIni]!.giliran;
      final kotak = find.semantics.byLabel('23 Desember, $n giliran');
      expect(kotak, findsOne);
      t.semantics.tap(kotak);
      await maju(t);
      expect(find.text('Rabu, 23 Desember 2026'), findsOneWidget);
      pegang.dispose();
      await bongkar(t);
    });

    testWidgets('terputus: grafik terakhir tetap tampil dengan sebabnya', (t) async {
      final p = panggung();
      p.server.aktivitas = Aktivitas(contohAktif());
      p.hub.fase(FaseSambung.menyambung);
      await pasang(t, p, LayarAktivitas(server: p.server));
      await maju(t);
      expect(find.byType(GrafikAktivitas), findsOneWidget);
      expect(find.text(t0.putusJudul), findsWidgets);
      await bongkar(t);
    });
  });

  group('gambar acuan', () {
    for (final gelap in [true, false]) {
      final n = gelap ? '' : '-terang';
      testWidgets('kartu beranda$n', (t) async {
        final p = panggung();
        await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji), gelap: gelap);
        await maju(t);
        await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/74-aktivitas-beranda$n.png'));
        await bongkar(t);
      });
      testWidgets('layar dengan rincian$n', (t) async {
        final p = panggung();
        await pasang(t, p, LayarAktivitas(server: p.server), gelap: gelap);
        await maju(t);
        await t.tapAt(titik(t, '2026-12-17'));
        await maju(t);
        await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/75-aktivitas$n.png'));
        await bongkar(t);
      });
      testWidgets('kosong$n', (t) async {
        final p = panggung(isi: contohAktif(kosong: true));
        await pasang(t, p, LayarAktivitas(server: p.server), gelap: gelap);
        await maju(t);
        await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/76-aktivitas-kosong$n.png'));
        await bongkar(t);
      });
    }
  });
}
