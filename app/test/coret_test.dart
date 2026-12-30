// Gambar di kolom tulis: dilihat, dihapus lewat tandanya sendiri, dan dicoret sebelum dikirim.
library;

import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/coret.dart';
import 'package:griphub_code/layar/gambar_draft.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/foto.dart';
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;

/// Membaca dan membuka gambar memakai waktu sungguhan, beberapa langkah bergantian.
Future<void> maju(WidgetTester t, [int n = 8]) async {
  for (var i = 0; i < n; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 15)));
    await t.pump(const Duration(milliseconds: 60));
  }
}

final abu = (90, 140, 60), jingga = (200, 120, 40), biru = (70, 90, 160);
List<Foto> tiga() => [fotoUji(120, 160, warna: abu), fotoUji(160, 120, warna: jingga), fotoUji(120, 120, warna: biru)];
Foto berkasUji(String nama) {
  final f = File('${Directory.systemTemp.createTempSync('berkas-').path}/x')..writeAsStringSync('isi');
  return Foto(sha: 'cd' * 32, mime: 'text/plain', ukuran: 3, jalur: f.path, nama: nama);
}

Future<RuangChat> siap(WidgetTester t, List<Foto> foto, {Size ukuran = const Size(390, 844), double huruf = 1, bool gelap = true}) async {
  p = Panggung();
  final n = selesai(), r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  r.foto = foto;
  await pasang(t, p, LayarChat(ruang: r), ukuran: ukuran, huruf: huruf, gelap: gelap);
  await maju(t);
  return r;
}

List<String> sha(RuangChat r) => [for (final f in r.foto) f.sha];
Finder tekan(String label) => find.bySemanticsLabel(label);
Finder get kanvas => find.byKey(const ValueKey('kanvas'));
LayarCoretState keadaan(WidgetTester t) => t.state<LayarCoretState>(find.byType(LayarCoret));

Future<void> bukaCoret(WidgetTester t, int ke, int dari) async {
  await t.tap(tekan(t0.bukaGambar(ke, dari)));
  await maju(t);
  await t.tap(find.text(t0.coret));
  await maju(t);
}

/// Letak satu titik gambar di layar, dengan gambar utuh.
Offset diLayar(WidgetTester t, Size gambar, Offset x) {
  final r = t.getRect(kanvas), k = (r.width / gambar.width) < (r.height / gambar.height) ? r.width / gambar.width : r.height / gambar.height;
  return r.center + (x - gambar.center(Offset.zero)) * k;
}

Future<void> goresan(WidgetTester t, Offset dari, Offset ke) async {
  final g = await t.startGesture(dari);
  for (var i = 1; i <= 6; i++) {
    await g.moveTo(Offset.lerp(dari, ke, i / 6)!);
  }
  await g.up();
  await t.pump();
}

/// Menyimpan yang diserahkan ke Android sebagai berkas sungguhan, dan mengingat isinya.
Uint8List? diserahkan;
void terima(Foto Function() jadi) => p.hp.dariIsi = (isi) {
      diserahkan = isi;
      return jadi();
    };

Future<({int lebar, int tinggi, Color Function(int x, int y) di})> baca(WidgetTester t, Uint8List png) async => (await t.runAsync(() async {
      final g = (await (await ui.instantiateImageCodec(png)).getNextFrame()).image, d = (await g.toByteData())!;
      return (lebar: g.width, tinggi: g.height, di: (int x, int y) {
        final i = (y * g.width + x) * 4;
        return Color.fromARGB(255, d.getUint8(i), d.getUint8(i + 1), d.getUint8(i + 2));
      });
    }))!;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => diserahkan = null);

  testWidgets('mengetuk gambar membukanya dan tidak menghapus; hanya tandanya yang menghapus', (t) async {
    final f = [...tiga(), berkasUji('galat.log')], r = await siap(t, f);
    await t.tap(tekan(t0.bukaGambar(2, 3)));
    await maju(t);
    expect(find.byType(LayarGambarDraft), findsOneWidget);
    expect(find.text(t0.keDari(2, 3)), findsOneWidget, reason: 'berkas tidak ikut dihitung');
    expect(r.foto.length, 4);
    await t.binding.handlePopRoute();
    await maju(t);
    expect(find.byType(LayarGambarDraft), findsNothing);
    await t.tap(find.text('galat.log'), warnIfMissed: false);
    await maju(t);
    expect(r.foto.length, 4, reason: 'mengetuk berkas tidak menghapusnya');
    // Sudut tandanya, 23 dari tengahnya, masih menghapus: area sentuhnya 48.
    expect(t.getSize(tekan(t0.hapusGambar(2))), const Size(48, 48));
    await t.tapAt(t.getCenter(tekan(t0.hapusGambar(2))) + const Offset(23, -23));
    await maju(t);
    expect(sha(r), [f[0].sha, f[2].sha, f[3].sha]);
    await t.tap(tekan(t0.hapusBerkas('galat.log')));
    await maju(t);
    expect(sha(r), [f[0].sha, f[2].sha]);
    await bongkar(t);
  });

  testWidgets('dihapus dari penampil: pindah ke gambar berikutnya, dan menutup setelah yang terakhir', (t) async {
    final f = tiga(), r = await siap(t, f);
    await t.tap(tekan(t0.bukaGambar(3, 3)));
    await maju(t);
    await t.tap(find.text(t0.hapus));
    await maju(t);
    expect(sha(r), [f[0].sha, f[1].sha]);
    expect(find.text(t0.keDari(2, 2)), findsOneWidget);
    await t.fling(find.byType(PageView), const Offset(300, 0), 1500);
    await maju(t);
    expect(find.text(t0.keDari(1, 2)), findsOneWidget);
    await t.tap(find.text(t0.hapus));
    await maju(t);
    expect(sha(r), [f[1].sha]);
    await t.tap(find.text(t0.hapus));
    await maju(t);
    expect(r.foto, isEmpty);
    expect(find.byType(LayarGambarDraft), findsNothing);
    await bongkar(t);
  });

  testWidgets('dicoret: menggantikan gambar di urutan yang sama, dengan letak dan ukuran yang benar', (t) async {
    final f = tiga(), r = await siap(t, f), baru = fotoUji(9, 9, benih: 9);
    await bukaCoret(t, 2, 3);
    const u = Size(160, 120);
    await t.tap(tekan(t0.warnaCoret(3)));
    await t.tap(tekan(t0.tebalCoret(2)));
    await t.pump();
    await goresan(t, diLayar(t, u, const Offset(20, 60)), diLayar(t, u, const Offset(140, 60)));
    terima(() => baru);
    await t.tap(find.text(t0.selesai));
    await maju(t, 14);
    expect(find.byType(LayarCoret), findsNothing);
    expect(find.byType(LayarGambarDraft), findsNothing);
    expect(sha(r), [f[0].sha, baru.sha, f[2].sha]);
    expect([for (final x in r.foto) x.dicoret], [false, true, false]);
    expect(File(f[1].jalur).existsSync(), isFalse, reason: 'gambar yang diganti tidak tertinggal di HP');
    expect(tekan('${t0.bukaGambar(2, 3)}, ${t0.dicoret}'), findsOneWidget);
    final g = await baca(t, diserahkan!);
    expect((g.lebar, g.tinggi), (160, 120));
    expect(g.di(80, 60), warnaCoret[3]);
    expect(g.di(20, 60), warnaCoret[3]);
    expect(g.di(80, 40).r, closeTo(jingga.$1 / 255, .02), reason: 'di luar goresan gambarnya tidak berubah');
    expect(g.di(5, 60).r, closeTo(jingga.$1 / 255, .02));
    await bongkar(t);
  });

  testWidgets('diperbesar dulu: goresannya jatuh tepat di bagian yang ditunjuk', (t) async {
    await siap(t, [fotoUji(200, 200, warna: abu)]);
    await bukaCoret(t, 1, 1);
    const u = Size(200, 200);
    final pusat = diLayar(t, u, const Offset(150, 50));
    // Dua jari dibuka di sekitar titik (150, 50), sampai dua kali lipat.
    final a = await t.startGesture(pusat - const Offset(30, 0)), b = await t.startGesture(pusat + const Offset(30, 0));
    await a.moveTo(pusat - const Offset(60, 0));
    await b.moveTo(pusat + const Offset(60, 0));
    await a.up();
    await b.up();
    await t.pump();
    expect(keadaan(t).besar, closeTo(2, .01));
    expect(keadaan(t).gores, isEmpty, reason: 'jari pertama tidak meninggalkan goresan');
    expect(find.text('200%'), findsOneWidget);
    // Titik di antara dua jari tetap di tempatnya.
    await t.tapAt(pusat);
    await t.pump();
    final c = keadaan(t).gores.single.batas.center;
    expect((c - const Offset(150, 50)).distance, lessThan(1.5));
    await t.tap(find.text('200%'));
    await t.pump();
    expect(keadaan(t).besar, 1);
    expect(find.text('200%'), findsNothing);
    expect(keadaan(t).gores.single.batas.center, c, reason: 'goresannya tidak ikut bergeser');
    await bongkar(t);
  });

  testWidgets('urungkan, ulangi, dan goresan yang tidak dihitung', (t) async {
    await siap(t, [fotoUji(100, 100, warna: abu)]);
    await bukaCoret(t, 1, 1);
    const u = Size(100, 100);
    final s = keadaan(t);
    Offset di(double x, double y) => diLayar(t, u, Offset(x, y));
    await goresan(t, di(10, 10), di(90, 10));
    await goresan(t, di(10, 50), di(90, 50));
    expect(s.gores.length, 2);
    await t.tap(tekan(t0.coretUrungkan));
    await t.pump();
    expect(s.gores.single.awal.dy, closeTo(10, .5), reason: 'yang terakhir yang diurungkan');
    await t.tap(tekan(t0.coretUlangi));
    await t.pump();
    expect(s.gores.length, 2);
    await t.tap(tekan(t0.coretUrungkan));
    await t.pump();
    await goresan(t, di(10, 90), di(90, 90));
    await t.tap(tekan(t0.coretUlangi));
    await t.pump();
    expect(s.gores.length, 2, reason: 'goresan baru menutup jalan ulang');
    // Seluruhnya di luar gambar, dan yang dibatalkan Android.
    final k = t.getRect(kanvas);
    await goresan(t, k.topLeft + const Offset(10, 4), k.topRight + const Offset(-10, 4));
    final g = await t.startGesture(di(20, 20));
    await g.moveTo(di(60, 60));
    await g.cancel();
    await t.pump();
    expect(s.gores.length, 2);
    await bongkar(t);
  });

  testWidgets('keluar sebelum disimpan ditanyakan, dan tanpa coretan tidak', (t) async {
    final f = [fotoUji(100, 100, warna: abu)], r = await siap(t, f);
    await bukaCoret(t, 1, 1);
    await t.tap(find.text(t0.batal));
    await maju(t);
    expect(find.byType(LayarCoret), findsNothing);
    await t.tap(find.text(t0.coret));
    await maju(t);
    const u = Size(100, 100);
    await goresan(t, diLayar(t, u, const Offset(10, 50)), diLayar(t, u, const Offset(90, 50)));
    await t.binding.handlePopRoute();
    await maju(t);
    expect(find.text(t0.coretBuang), findsOneWidget);
    await t.tapAt(t.getCenter(kanvas));
    await t.pump();
    expect(keadaan(t).gores.length, 1, reason: 'selagi ditanya tidak mencoret');
    await t.tap(find.text(t0.coretLanjut));
    await maju(t);
    expect(find.text(t0.coretBuang), findsNothing);
    expect(keadaan(t).gores.length, 1);
    await t.tap(find.text(t0.batal));
    await maju(t);
    await t.tap(find.text(t0.buang));
    await maju(t);
    expect(find.byType(LayarCoret), findsNothing);
    expect(sha(r), [f.single.sha]);
    expect(diserahkan, isNull);
    await bongkar(t);
  });

  testWidgets('gagal disimpan: dikatakan, coretannya tetap ada, dan bisa dicoba lagi', (t) async {
    final f = [fotoUji(100, 100, warna: abu)], r = await siap(t, f), baru = fotoUji(9, 9, benih: 4);
    await bukaCoret(t, 1, 1);
    const u = Size(100, 100);
    await goresan(t, diLayar(t, u, const Offset(10, 50)), diLayar(t, u, const Offset(90, 50)));
    p.hp.dariIsi = (_) => throw PlatformException(code: 'gagal');
    await t.tap(find.text(t0.selesai));
    await maju(t, 14);
    expect(p.app.kabar.value, t0.coretGagal);
    expect(keadaan(t).gores.length, 1);
    expect(sha(r), [f.single.sha]);
    terima(() => baru);
    await t.tap(find.text(t0.selesai));
    await maju(t, 14);
    expect(sha(r), [baru.sha]);
    await bongkar(t);
  });

  testWidgets('agent bertanya selagi gambarnya dibuka: kolomnya diganti kartu, tetapi setiap perubahan tetap masuk ke draft', (t) async {
    final f = [...tiga(), fotoUji(80, 80, warna: abu)], r = await siap(t, f), baru = fotoUji(9, 9, benih: 5);
    await t.tap(tekan(t0.bukaGambar(1, 4)));
    await maju(t);
    p.pesan([for (final m in izin().pesan) if (m['t'] == 'snapshot') {...m, 'chat': r.chat}]);
    await maju(t);
    expect(r.k.tanya, isNotNull);
    for (final sisa in [3, 2]) {
      await t.tap(find.text(t0.hapus));
      await maju(t);
      expect(r.foto.length, sisa, reason: 'yang sudah dihapus tidak kembali');
    }
    expect(sha(r), [f[2].sha, f[3].sha]);
    await t.tap(find.text(t0.coret));
    await maju(t);
    const u = Size(120, 120);
    await goresan(t, diLayar(t, u, const Offset(10, 60)), diLayar(t, u, const Offset(110, 60)));
    terima(() => baru);
    await t.tap(find.text(t0.selesai));
    await maju(t, 14);
    expect(sha(r), [baru.sha, f[3].sha]);
    expect(find.byType(DeretFoto), findsNothing, reason: 'yang tampil sekarang kartu pertanyaannya');
    await bongkar(t);
  });

  testWidgets('berkas gambarnya sudah tidak ada: dikatakan, bukan layar kosong', (t) async {
    final f = fotoUji(50, 50);
    await siap(t, [f]);
    File(f.jalur).deleteSync();
    await bukaCoret(t, 1, 1);
    expect(find.text(t0.gambarHilang), findsWidgets);
    expect(t.takeException(), isNull);
    await bongkar(t);
  });

  test('tanda dicoret ikut tersimpan di draft', () {
    final f = fotoUji(4, 4);
    expect(Foto.dari(f.toJson()).dicoret, isFalse);
    expect(Foto.dari(Foto(sha: f.sha, mime: f.mime, ukuran: f.ukuran, jalur: f.jalur, dicoret: true).toJson()).dicoret, isTrue);
  });

  for (final (ukuran, huruf) in [(const Size(320, 568), 1.0), (const Size(360, 640), 2.0), (const Size(844, 390), 1.0)]) {
    testWidgets('muat di ${ukuran.width.round()} x ${ukuran.height.round()}, huruf $huruf', (t) async {
      await siap(t, tiga(), ukuran: ukuran, huruf: huruf);
      expect(t.takeException(), isNull);
      await bukaCoret(t, 1, 3);
      expect(t.takeException(), isNull);
      expect(t.getSize(kanvas).height, greaterThan(100));
      await goresan(t, t.getCenter(kanvas), t.getCenter(kanvas) + const Offset(20, 0));
      await t.binding.handlePopRoute();
      await maju(t);
      expect(find.text(t0.coretBuang), findsOneWidget);
      expect(t.takeException(), isNull);
      await bongkar(t);
    });
  }

  for (final gelap in [true, false]) {
    final akhir = gelap ? '' : '-terang';
    testWidgets('gambar acuan ${gelap ? 'gelap' : 'terang'}', (t) async {
      final f = [fotoUji(300, 400, warna: abu), fotoUji(160, 120, warna: jingga)];
      f[1] = Foto(sha: f[1].sha, mime: f[1].mime, ukuran: f[1].ukuran, jalur: f[1].jalur, dicoret: true);
      await siap(t, f, gelap: gelap);
      await maju(t, 6);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/105-lampiran$akhir.png'));
      await t.tap(tekan(t0.bukaGambar(1, 2)));
      await maju(t, 12);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/106-gambar-draft$akhir.png'));
      await t.tap(find.text(t0.coret));
      await maju(t, 12);
      const u = Size(300, 400);
      final titik = [const Offset(180, 200), const Offset(230, 170), const Offset(270, 200), const Offset(230, 235), const Offset(182, 205)];
      final g = await t.startGesture(diLayar(t, u, titik.first));
      for (var i = 1; i < titik.length; i++) {
        for (var k = 1; k <= 4; k++) {
          await g.moveTo(diLayar(t, u, Offset.lerp(titik[i - 1], titik[i], k / 4)!));
        }
      }
      await g.up();
      await goresan(t, diLayar(t, u, const Offset(60, 320)), diLayar(t, u, const Offset(170, 230)));
      await t.pump(const Duration(milliseconds: 300));
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/107-coret$akhir.png'));
      await t.binding.handlePopRoute();
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/108-coret-buang$akhir.png'));
      await bongkar(t);
    });
  }
}
