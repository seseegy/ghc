import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/cadangan.dart';
import 'package:griphub_code/keadaan/suasana.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/layar/suasana.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/rupa/nempel_ikon.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
const jam = 3600000, hari = 24 * jam;

/// Pukul [j] WIB, [h] hari setelah 26 Desember 2026.
int pukul(int j, int m, [int h = 0]) => DateTime.utc(2026, 12, 26 + h, j - 7, m).millisecondsSinceEpoch;
int nomor([int h = 0]) => hariWib(pukul(12, 0, h));

void main() {
  test('nama suasana sama di Dart, gambar, dan Android', () {
    expect([for (final x in Suasana.values) x.name], rupaIkon.keys);
    final kt = File('android/app/src/main/kotlin/id/griphub/code/Ikon.kt').readAsStringSync();
    final daftar = RegExp(r'linkedMapOf\((.*)\)').firstMatch(kt)!.group(1)!;
    final pasangan = [for (final m in RegExp(r'"(\w+)" to "(\w+)"').allMatches(daftar)) (m.group(1)!, m.group(2)!)];
    expect([for (final (a, _) in pasangan) a], rupaIkon.keys);
    // Tepat satu yang aktif setelah dipasang, semuanya menuju layar yang sama, dan punya pintasannya.
    final m = File('android/app/src/main/AndroidManifest.xml').readAsStringSync();
    final alias = [for (final x in RegExp(r'<activity-alias(.*?)</activity-alias>', dotAll: true).allMatches(m)) x.group(1)!];
    expect(alias.length, pasangan.length);
    for (final (i, (nama, kelas)) in pasangan.indexed) {
      expect(alias[i], contains('android:name=".$kelas"'));
      expect(alias[i], contains('android:enabled="${i == 0}"'));
      expect(alias[i], contains('android:icon="@mipmap/ic_launcher${i == 0 ? '' : '_$nama'}"'));
      for (final x in ['android:targetActivity=".LayarUtama"', 'android:exported="true"', '@xml/pintasan', 'android.intent.category.LAUNCHER', 'NormalTheme" android:resource="@style/NormalTheme"', 'flutter_deeplinking_enabled" android:value="false"']) {
        expect(alias[i], contains(x));
      }
    }
    expect('android.intent.category.LAUNCHER'.allMatches(m).length, alias.length);
    // Nama ikon versi sebelumnya; kalau berubah, ikon di layar utama orang yang memperbarui bisa hilang.
    expect(pasangan.first, ('semangat', 'MainActivity'));
  });

  test('pintasan, widget, dan notifikasi tidak pernah menunjuk ke ikon yang bisa mati', () {
    final kotlin = [for (final f in Directory('android/app/src/main/kotlin').listSync(recursive: true).whereType<File>()) if (!f.path.endsWith('Ikon.kt')) f];
    for (final f in [...kotlin, File('android/app/src/main/res/xml/pintasan.xml')]) {
      expect(f.readAsStringSync(), isNot(matches(RegExp(r'\b(MainActivity|Ikon(Lesu|Ngantuk|Pingsan))\b'))), reason: f.path);
    }
  });

  group('suasana', () {
    Suasana satu(int? terakhir, int kini, {bool pasti = true}) => hitungSuasana([(hari: terakhir == null ? null : hariWib(terakhir), pasti: pasti)], kini);

    test('berganti tepat di tengah malam WIB', () {
      final x = pukul(23, 59);
      expect(satu(x, x), Suasana.semangat);
      expect(satu(x, pukul(0, 0, 1)), Suasana.lesu);
      expect(satu(pukul(0, 0), pukul(23, 59)), Suasana.semangat);
      expect(satu(pukul(0, 0), pukul(23, 59, 1)), Suasana.lesu);
      expect(satu(pukul(0, 0), pukul(0, 0, 2)), Suasana.ngantuk);
      expect(malamBerikut(pukul(23, 59)), pukul(0, 0, 1));
      expect(malamBerikut(pukul(0, 0)), pukul(0, 0, 1));
      expect(malamBerikut(pukul(6, 30)), pukul(0, 0, 1));
    });

    test('batas harinya', () {
      expect([for (var i = 0; i < 9; i++) satu(pukul(10, 0), pukul(9, 0, i)).name], ['semangat', 'lesu', ...List.filled(5, 'ngantuk'), 'pingsan', 'pingsan']);
      // Jam server yang sedikit di belakang.
      expect(satu(pukul(0, 1, 1), pukul(23, 59)), Suasana.semangat);
    });

    test('belum pernah bekerja: tidak ada yang dilesukan', () {
      expect(satu(null, pukul(9, 0)), Suasana.semangat);
      expect(hitungSuasana(const [], pukul(9, 0)), Suasana.semangat);
    });

    test('yang belum pasti dilonggarkan sehari, dan tidak pernah lebih buruk dari yang pasti', () {
      for (var i = 0; i < 10; i++) {
        final n = pukul(9, 0, i), a = satu(pukul(10, 0), n), b = satu(pukul(10, 0), n, pasti: false);
        expect(b.index, lessThanOrEqualTo(a.index));
      }
      expect(satu(pukul(10, 0), pukul(9, 0, 1), pasti: false), Suasana.semangat);
      expect(satu(pukul(10, 0), pukul(9, 0, 7), pasti: false), Suasana.ngantuk);
      expect(satu(pukul(10, 0), pukul(9, 0, 8), pasti: false), Suasana.pingsan);
    });

    test('beberapa server: yang paling baru yang dihitung', () {
      expect(hitungSuasana([(hari: nomor(-9), pasti: true), (hari: nomor(-1), pasti: true), (hari: null, pasti: true)], pukul(9, 0)), Suasana.lesu);
    });

    test('sehari paling banyak sekali memburuk dan sekali pulih', () {
      final n = pukul(20, 0), pagi = pukul(8, 0), kemarin = pukul(23, 59, -1);
      Suasana tukar(Suasana ke, Suasana dari, {int turun = 0, int naik = 0}) => bolehBerganti(ke, dari, n, turun: turun, naik: naik);
      expect(tukar(Suasana.lesu, Suasana.semangat), Suasana.lesu);
      expect(tukar(Suasana.lesu, Suasana.semangat, turun: pagi), Suasana.semangat);
      expect(tukar(Suasana.lesu, Suasana.semangat, turun: kemarin, naik: pagi), Suasana.lesu);
      expect(tukar(Suasana.semangat, Suasana.lesu, turun: pagi), Suasana.semangat);
      expect(tukar(Suasana.semangat, Suasana.lesu, turun: pagi, naik: pagi), Suasana.lesu);
      expect(tukar(Suasana.semangat, Suasana.semangat, turun: pagi, naik: pagi), Suasana.semangat);
    });
  });

  group('di app', () {
    late Panggung p;
    late Isi dari;
    int kini() => Berjalan.kiniServer.millisecondsSinceEpoch;
    Isi fakta(int? terakhir) => {'work': const <Isi>[], 'keys': const <Isi>[], 'stopped': const <Isi>[], 'deaths': const <int>[], if (terakhir != null) 'last': {'chat': chatA, 'folder': '/srv/toko-kopi', 'title': 'x', 'at': terakhir}};
    void pergi(WidgetTester t) => [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused].forEach(t.binding.handleAppLifecycleStateChanged);
    Future<void> tunggu(WidgetTester t, [int ms = 3000]) async {
      for (var i = 0; i < ms; i += 200) {
        await t.pump(const Duration(milliseconds: 200));
      }
    }

    Future<void> siap(WidgetTester t, {int? terakhir, Map<String, String> setelan = const {'ikon': 'ya'}, Iterable<String> bisa = const ['remind'], List<Isi> rows = const []}) async {
      p = Panggung(setelan: {'ingat:tenang': 'mati', 'ingat:pagi': 'mati', ...setelan});
      dari = fakta(terakhir);
      p.hub.jawab = (m) => m['t'] == 'reminders' ? dari : null;
      p.sapa(bisa);
      Berjalan.selisih = 0;
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await p.app.mulai();
      p.app.pengabar.pasang(p.server);
      p.server.addListener(p.app.ikon.berubah);
      p.pesan([{'t': 'chats', 'rows': rows, 'more': false}]);
      await p.server.ambilIngat();
      await tunggu(t);
    }

    Future<void> tutupApp(WidgetTester t) async {
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      WidgetsBinding.instance.removeObserver(p.app);
      await bongkar(t);
      p.app.dispose();
      await t.pump(const Duration(minutes: 20));
    }

    testWidgets('mati secara bawaan, dan Android tidak diminta apa-apa', (t) async {
      await siap(t, terakhir: kini() - 9 * hari, setelan: const {});
      pergi(t);
      await tunggu(t);
      p.app.ingat.dibangunkan(lalu: p.app.ikon.dibangunkan).ignore();
      await tunggu(t, 9000);
      expect(p.hp.ikonDiminta, isEmpty);
      await tutupApp(t);
    });

    testWidgets('meminta ikon menurut giliran terakhir, dan dihitung lagi setelah tengah malam', (t) async {
      await siap(t, terakhir: kini() - 3 * hari);
      final m = p.hp.ikonDiminta.last;
      expect((m.mau, m.segera), ('ngantuk', false));
      expect(m.cek, closeTo(malamBerikut(kini()) + 60000, 1000));
      // Yang sama tidak diminta berulang-ulang.
      final n = p.hp.ikonDiminta.length;
      p.server.notifyListeners();
      await tunggu(t);
      expect(p.hp.ikonDiminta.length, n);
      await tutupApp(t);
    });

    testWidgets('pulih setelah ada giliran, lalu tidak berganti lagi hari itu', (t) async {
      await siap(t, terakhir: kini() - 3 * hari);
      pergi(t);
      p.hp.tukarIkon();
      await tunggu(t);
      expect(p.hp.ikonKini.kini, 'ngantuk');
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      dari = fakta(kini());
      await p.server.ambilIngat();
      await tunggu(t);
      expect(p.hp.ikonDiminta.last.mau, 'semangat');
      pergi(t);
      p.hp.tukarIkon();
      await tunggu(t);
      expect(p.hp.ikonKini.kini, 'semangat');
      // Misalnya chatnya dihapus: ikon hari ini sudah pernah turun, jadi menunggu besok.
      dari = fakta(kini() - 3 * hari);
      await p.server.ambilIngat();
      await tunggu(t);
      expect(p.app.ikon.suasana, Suasana.ngantuk);
      expect(p.hp.ikonDiminta.last.mau, 'semangat');
      await tutupApp(t);
    });

    testWidgets('sebelum memburuk, servernya ditanya dulu', (t) async {
      await siap(t, terakhir: kini() - hari);
      pergi(t);
      p.hp.tukarIkon();
      await tunggu(t);
      expect(p.hp.ikonKini.kini, 'lesu');
      // Besoknya. Yang diketahui HP masih yang kemarin, padahal ada giliran dari terminal.
      final awal = kini();
      Berjalan.selisih = hari;
      dari = fakta(awal + hari - 60000);
      p.hp.ikonDiminta.clear();
      p.app.ingat.dibangunkan(lalu: p.app.ikon.dibangunkan).ignore();
      await tunggu(t, 12000);
      expect(p.hp.ikonDiminta.map((x) => x.mau).toSet(), {hariWib(awal + hari - 60000) == hariWib(awal + hari) ? 'semangat' : 'lesu'});
      expect(p.hp.ingatSelesai, greaterThan(0));
      Berjalan.selisih = 0;
      await tutupApp(t);
    });

    testWidgets('mematikannya mengembalikan Semangat, walau hari ini sudah pernah berganti', (t) async {
      await siap(t, terakhir: kini() - 9 * hari);
      p.hp.ikonKini = (kini: 'pingsan', turun: Berjalan.jam(), naik: Berjalan.jam());
      p.app.ikon.pilih(false);
      await tunggu(t);
      final m = p.hp.ikonDiminta.last;
      expect((m.mau, m.segera, m.cek), ('semangat', true, null));
      p.hp.tukarIkon();
      await tunggu(t);
      expect(p.app.baca('ikon:segera'), isNull);
      // Menyalakannya lagi juga langsung berlaku.
      p.app.ikon.pilih(true);
      await tunggu(t);
      expect((p.hp.ikonDiminta.last.mau, p.hp.ikonDiminta.last.segera), ('pingsan', true));
      await tutupApp(t);
    });

    testWidgets('server lama: memakai waktu chat yang terakhir', (t) async {
      await siap(t, bisa: const [], rows: [baris(chatA, 'A', 'toko-kopi', 'done', '', kini() - 8 * hari), baris(chatB, 'B', 'toko-kopi', 'done', '', kini() - 2 * hari)]);
      expect(p.app.ikon.suasana, Suasana.ngantuk);
      expect(p.hub.terkirim.where((m) => m['t'] == 'reminders' || m['t'] == 'activity'), isEmpty);
      await tutupApp(t);
    });

    testWidgets('pilihannya ikut dicadangkan, catatannya tidak', (t) async {
      await siap(t, setelan: const {'ikon': 'ya', 'ikon:segera': '1'});
      final c = uraiCadangan(await susunCadangan(p.app, DateTime(2026, 12, 29)))!;
      expect(c.setelan['ikon'], 'ya');
      expect(c.setelan.keys.where((k) => k.startsWith('ikon:')), isEmpty);
      await tutupApp(t);
    });
  });

  group('layarnya', () {
    late Panggung p;
    void buat({Map<String, String> setelan = const {}, required int hariLalu}) {
      p = Panggung(setelan: setelan);
      p.hub.jawab = (m) => m['t'] == 'reminders' ? {'work': const <Isi>[], 'keys': const <Isi>[], 'stopped': const <Isi>[], 'deaths': const <int>[], 'last': {'chat': chatA, 'folder': '/srv/toko-kopi', 'at': Berjalan.kiniServer.millisecondsSinceEpoch - hariLalu * hari}} : null;
      p.sapa(const ['remind', 'activity']);
      p.app.ikon.hp = (kini: Suasana.semangat, turun: 0, naik: 0);
    }

    Future<void> maju(WidgetTester t) async {
      for (var i = 0; i < 6; i++) {
        await t.pump(const Duration(milliseconds: 150));
      }
    }

    testWidgets('mengetuk satu rupa hanya menampilkan contohnya, dan sakelarnya menyalakan', (t) async {
      buat(hariLalu: 1);
      await pasang(t, p, const LayarSuasana());
      await maju(t);
      String contoh() => t.widget<GambarIkonApp>(find.byType(GambarIkonApp).first).nama;
      expect((contoh(), find.text(t0.suasanaKini).evaluate().length), ('semangat', 0));
      await t.tap(find.text('Pingsan'));
      await maju(t);
      expect(contoh(), 'pingsan');
      expect(p.app.ikon.nyala, isFalse);
      expect(p.hp.ikonDiminta, isEmpty);
      await t.tap(find.byType(Saklar));
      await maju(t);
      expect(p.app.ikon.nyala, isTrue);
      expect(contoh(), 'lesu');
      expect(find.text(t0.suasanaKini), findsOneWidget);
      expect((p.hp.ikonDiminta.last.mau, p.hp.ikonDiminta.last.segera), ('lesu', true));
      await t.tap(find.text(t0.suasanaIkuti));
      await maju(t);
      expect(p.hp.ikonDiminta.last.mau, 'semangat');
      await bongkar(t);
    });

    testWidgets('gambar', (t) async {
      buat(hariLalu: 1);
      await pasang(t, p, const LayarSuasana());
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/95-ikon-suasana-mati.png'));
      buat(hariLalu: 1, setelan: const {'ikon': 'ya'});
      await pasang(t, p, const LayarSuasana(), gelap: false);
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/96-ikon-suasana.png'));
      await pasang(t, p, LayarPengaturan(server: p.server, kini: kiniUji), ukuran: const Size(390, 1150));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/97-pengaturan-ikon.png'));
      await bongkar(t);
    });
  });
}
