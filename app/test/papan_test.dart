/// Widget layar utama: isi tiap widget, yang tidak boleh terlihat saat app dikunci, menolak dari widget, dan memasangnya dari dalam app.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/hp.dart';
import 'package:griphub_code/keadaan/papan.dart';
import 'package:griphub_code/layar/aktivitas.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/layar/widget.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/rupa/rupa.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'aktivitas_test.dart' show contohAktif;
import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
final semuaJenis = [for (final j in jenisPapan) PapanTerpasang(1, j, null)];

Map<String, Object?> isi(Panggung p, {List<PapanTerpasang> terpasang = const [], Map<String, Tanya> tanya = const {}}) => isiPapan(p.app, kini: kiniUji, terpasang: terpasang, tanya: tanya);
Isi izin(String chat) => {
      't': 'question', 'chat': chat, 'q': 'q_1', 'kind': 'permission',
      'card': {
        'title': 'Jalankan perintah ini?', 'tone': 'warn', 'body': [{'code': 'docker compose up -d'}, {'text': 'Menyalakan tiga layanan.'}],
        'options': [{'id': 'once', 'label': 'Izinkan sekali', 'main': true}, {'id': 'always', 'label': 'Selalu'}, {'id': 'deny', 'label': 'Tolak'}, {'id': 'stop', 'label': 'Hentikan', 'stop': true}],
      },
    };
Isi? jawabBiasa(Panggung p, Isi m, {List<Isi> Function()? naskah}) {
  if (m['t'] == 'chat.open') Future.microtask(() => p.pesan([...(naskah?.call() ?? (selesai()..hidup()).pesan), if (m['chat'] == chatB) izin(chatB)]));
  if (m['t'] == 'activity') return contohAktif();
  return const {'chat.open', 'chat.close', 'answer', 'prompt'}.contains(m['t']) ? {} : null;
}

Future<void> maju(WidgetTester t, [int ms = 400]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

void main() {
  group('isi', () {
    test('Chat aktif: yang menunggu di atas, lalu yang jalan, lalu yang terakhir', () {
      final p = Panggung()..pesan(beranda);
      final x = isi(p);
      expect((x['menunggu'], x['jalan'], x['judul'], x['rahasia']), (1, 2, 'vps-utama', false));
      final c = (x['chat']! as List).cast<Map<Object?, Object?>>();
      expect([for (final b in c) b['k']], ['tanya', 'jalan', 'jalan', 'selesai', 'gagal']);
      expect((c.first['judul'], c.first['proyek'], c.first['ket']), ('Rapikan retur pesanan', 'toko-kopi', 'docker compose up -d'));
      expect(c[1]['sejak'], jam(21, 2), reason: 'bekerja dihitung sejak gilirannya mulai');
      expect(c[3]['kanan'], t0.kapan(jam(19, 40), kiniUji));
    });

    test('belum ada server, lalu putus: isinya yang terakhir diketahui, dengan waktunya', () {
      final kosong = Panggung();
      kosong.app.server = null;
      expect(isi(kosong)['belum'], isTrue);
      final p = Panggung()..pesan(beranda);
      p.app.catatPapan(jam(20, 30));
      p.hub.fase(FaseSambung.mati);
      final x = isi(p);
      expect(x['pada'], jam(20, 30));
      expect((x['chat']! as List).length, 5);
      expect(x.containsKey('putus'), isFalse, reason: 'diputus sendiri di latar belakang bukan server yang hilang');
    });

    testWidgets('server hilang ditulis putus hanya selama sambungannya dibutuhkan', (t) async {
      for (final (bekerja, putus) in [(true, true), (false, false)]) {
        final p = Panggung()..pesan(beranda);
        if (!bekerja) p.pesan([{'t': 'chats', 'more': false, 'rows': [baris(chatA, 'Tambah ekspor CSV', 'pakar', 'done', 'Beres', jam(20, 40))]}]);
        p.app.pengabar.pasang(p.server);
        await t.pump(const Duration(milliseconds: 10));
        for (final s in const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]) {
          t.binding.handleAppLifecycleStateChanged(s);
          p.app.didChangeAppLifecycleState(s);
        }
        p.hub.fase(FaseSambung.jeda);
        await t.pump(const Duration(seconds: 2));
        expect(isi(p).containsKey('putus'), putus, reason: 'bekerja: $bekerja');
        for (final s in const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
          t.binding.handleAppLifecycleStateChanged(s);
          p.app.didChangeAppLifecycleState(s);
        }
        expect(isi(p).containsKey('putus'), isTrue, reason: 'app di depan');
        p.app.pengabar.lepas();
        p.app.papan.lepas();
        p.app.ingat.lepas();
        await t.pump(const Duration(minutes: 20));
      }
    });

    test('izin: yang paling lama menunggu, isinya, dan Tolak yang aman', () {
      final p = Panggung()..pesan(beranda);
      expect((isi(p)['izin']! as Map)['tolak'], isNull, reason: 'kartunya belum diambil, jadi belum bisa ditolak');
      final x = isi(p, tanya: {chatB: Tanya(izin(chatB))})['izin']! as Map;
      expect((x['jumlah'], x['judul'], x['proyek']), (1, 'Jalankan perintah ini?', 'toko-kopi'));
      expect(x['kode'], contains('docker compose up -d'));
      expect(x['di'], t0.papanDi('~/toko-kopi'));
      expect((x['tolak']! as Map)['id'], 'deny');
      expect('$x', isNot(contains('once')), reason: 'Izinkan hanya dari dalam app');
    });

    test('kunci app: judul, nama proyek, perintah, dan folder tidak keluar dari app', () {
      final p = Panggung(setelan: {'kunci': 'ya'})..pesan(beranda);
      expect(p.app.kunciApp, isTrue);
      final x = isi(p, tanya: {chatB: Tanya(izin(chatB))}, terpasang: [...semuaJenis, const PapanTerpasang(2, 'pantau', {'chat': chatA})]);
      final s = jsonEncode(x);
      for (final rahasia in ['Rapikan retur', 'Tambah ekspor', 'toko-kopi', 'pakar', 'docker', 'npm test', '/home/', 'tolak"']) {
        expect(s.replaceAll(jsonEncode(x['kata']), ''), isNot(contains(rahasia)), reason: rahasia);
      }
      expect((x['menunggu'], x['jalan'], (x['izin']! as Map)['jumlah']), (1, 2, 1));
      expect((x['pantau']! as Map)[chatA], {'k': 'jalan', 'sejak': jam(21, 2)});
    });

    test('kredit: biasa, hampir habis, habis, tanpa batas, dan endpoint khusus', () {
      Map<Object?, Object?> k(Isi akun) => isi(Panggung()..pesan([{'t': 'account', ...akun}]))['kredit']! as Map;
      final biasa = k({'balance': 5.1, 'today': .9, 'daily': 2});
      expect((biasa['sisa'], biasa['nada'], biasa['bagian']), (t0.angka(5.1, 1), 'aksi', 450));
      expect(k({'balance': 5.1, 'today': 1.8, 'daily': 2})['nada'], 'tanya');
      final habis = k({'balance': 5.1, 'today': 2.4, 'daily': 2});
      expect((habis['nada'], habis['hari'], habis['bagian']), ('gagal', t0.papanBatasHabis, 1000));
      expect(k({'balance': 5.1, 'today': 2, 'daily': 0}).containsKey('bagian'), isFalse);
      expect(k({'balance': null, 'today': 0, 'daily': 0}), {'khusus': true});
    });

    test('dua server: yang putus disebut, dan chat di sana tidak dihitung bekerja', () {
      final p = Panggung()..pesan(beranda), q = Panggung()..pesan(beranda);
      p.app.tambahUji([p.server, q.server]);
      q.hub.fase(FaseSambung.menyambung);
      final x = isi(p);
      expect((x['menunggu'], x['jalan'], x['judul']), (1, 2, 'GripHub Code'));
      expect(x['server_ket'], t0.papanTersambung(1, 2));
      final s = (x['server']! as List).cast<Map<Object?, Object?>>();
      expect([for (final a in s) a['k']], ['sambung', 'putus']);
      expect([for (final a in x['chat']! as List) (a as Map)['k']].where((k) => k == 'lama').length, 3);
    });

    test('aktivitas: satu tingkat per hari, dan hari yang belum lewat kosong', () {
      final p = Panggung()..sapa(['activity']);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      expect(isi(p).containsKey('aktivitas'), isFalse);
      return p.server.ambilAktivitas().then((_) {
        final a = isi(p)['aktivitas']! as Map;
        final s = a['tingkat']! as String;
        expect(s.length, 53 * 7);
        expect(s.substring((a['kini']! as int) + 1).trim(), isEmpty);
        expect(s[a['kini']! as int], isNot(' '));
        expect(a['minggu'], contains('38'));
        expect(a['naik'], startsWith('↑'));
      });
    });

    test('pantau: chat yang sudah dihapus dikatakan dihapus', () {
      final p = Panggung()..pesan(beranda);
      final x = isi(p, terpasang: const [PapanTerpasang(3, 'pantau', {'chat': 'tidak-ada'})]);
      expect(((x['pantau']! as Map)['tidak-ada'] as Map)['hilang'], isTrue);
    });

    test('proyek yang paling sering dipakai lebih dulu', () {
      final p = Panggung()..pesan(beranda);
      expect([for (final x in isi(p)['proyek']! as List) (x as Map)['nama']], ['pakar', 'toko-kopi']);
      expect(folderPendek('/home/kamu/toko'), '~/toko');
      expect(folderPendek('/srv/toko'), '/srv/toko');
    });

    test('setiap kata yang dipakai Android dikirim, dalam dua bahasa', () {
      final kt = File('android/app/src/main/kotlin/id/griphub/code/PapanLukis.kt').readAsStringSync();
      final dipakai = {for (final m in RegExp(r'\bk\("([a-z_]+)"').allMatches(kt)) m[1]!};
      expect(dipakai, isNotEmpty);
      for (final t in [Teks.indonesia, Teks.inggris]) {
        final k = kataPapan(t);
        expect(dipakai.difference(k.keys.toSet()), isEmpty);
        expect(k.values.where((x) => x.trim().isEmpty), isEmpty);
      }
    });
  });

  test('warna widget sama dengan warna app, di kedua tema', () {
    String baca(String f) => File('android/app/src/main/res/$f/papan_warna.xml').readAsStringSync();
    for (final (berkas, w) in [('values', Warna.siang), ('values-night', Warna.malam)]) {
      final x = {for (final m in RegExp(r'<color name="(\w+)">#([0-9A-Fa-f]{6,8})</color>').allMatches(baca(berkas))) m[1]!: m[2]!.toUpperCase()};
      String hex(Color c) => c.toARGB32().toRadixString(16).padLeft(8, '0').toUpperCase().substring(2);
      for (final (nama, c) in [('papan_latar', w.latar), ('papan_kartu', w.kartu), ('papan_teks', w.teks), ('papan_redup', w.redup), ('papan_aksi', w.aksi), ('papan_diaksi', w.diAksi), ('papan_tanya', w.tanya), ('papan_berhasil', w.berhasil), ('papan_gagal', w.gagal)]) {
        expect(x[nama]?.substring(x[nama]!.length - 6), hex(c), reason: '$berkas $nama');
      }
    }
  });

  group('menulis', () {
    testWidgets('kartu izin hanya diambil kalau widget Izin terpasang', (t) async {
      for (final ada in [false, true]) {
        final p = Panggung()..pesan(beranda);
        p.hub.jawab = (m) => jawabBiasa(p, m);
        p.hp.papanAda = [if (ada) const PapanTerpasang(5, 'izin', null)];
        p.app.pengabar.pasang(p.server);
        await p.app.papan.segarkanTerpasang();
        await t.pump(const Duration(seconds: 3));
        final x = p.hp.papanKini!['izin']! as Map;
        expect(p.hub.terkirim.any((m) => m['t'] == 'chat.open'), ada);
        expect(x.containsKey('tolak'), ada);
        p.app.pengabar.lepas();
        p.app.papan.lepas();
        p.app.ingat.lepas();
        await t.pump(const Duration(minutes: 20));
      }
    });

    testWidgets('Tolak dari widget sampai ke server, dan widgetnya mengatakan sudah ditolak', (t) async {
      final p = Panggung()..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp.papanAda = const [PapanTerpasang(5, 'izin', null)];
      p.app.pengabar.pasang(p.server);
      await p.app.papan.segarkanTerpasang();
      await t.pump(const Duration(seconds: 3));
      final tolak = (p.hp.papanKini!['izin']! as Map)['tolak']! as Map;
      await t.runAsync(() => p.app.pengabar.aksi({'chat': chatB, 'aksi': tolak['id'] as String, 'tanya': tolak['tanya'] as String, 'sidik': tolak['sidik'] as String, 'asal': 'papan'}));
      await t.pump(const Duration(seconds: 1));
      final jawab = p.hub.terkirim.where((m) => m['t'] == 'answer').toList();
      expect(jawab.length, 1);
      expect('${jawab.single}', allOf(contains('deny'), contains('q_1')));
      expect((p.hp.papanKini!['ditolak']! as Map)['kode'], contains('docker compose up -d'));
      p.app.pengabar.lepas();
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await t.pump(const Duration(minutes: 20));
    });

    testWidgets('dengan kunci app menyala, Tolak dari widget tidak dikerjakan', (t) async {
      final p = Panggung()..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp.papanAda = const [PapanTerpasang(5, 'izin', null)];
      p.app.pengabar.pasang(p.server);
      await p.app.papan.segarkanTerpasang();
      await t.pump(const Duration(seconds: 3));
      final tolak = (p.hp.papanKini!['izin']! as Map)['tolak']! as Map;
      p.app.tulis('kunci', 'ya');
      await t.runAsync(() => p.app.pengabar.aksi({'chat': chatB, 'aksi': tolak['id'] as String, 'tanya': tolak['tanya'] as String, 'sidik': tolak['sidik'] as String, 'asal': 'papan'}));
      await t.pump(const Duration(seconds: 1));
      expect(p.hub.terkirim.where((m) => m['t'] == 'answer'), isEmpty);
      p.app.papan.tulis(paksa: true);
      expect((p.hp.papanKini!['izin']! as Map).containsKey('tolak'), isFalse);
      p.app.pengabar.lepas();
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await t.pump(const Duration(minutes: 20));
    });

    testWidgets('widget tidak membuat chat dianggap sudah dibaca, dan kartu yang ditolak tidak diambil lagi', (t) async {
      final p = Panggung()..sapa(['peek'])..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp.papanAda = const [PapanTerpasang(5, 'izin', null), PapanTerpasang(7, 'pantau', {'chat': chatA})];
      p.app.pengabar.pasang(p.server);
      await p.app.papan.segarkanTerpasang();
      await t.pump(const Duration(seconds: 3));
      List<Isi> buka(String c) => [for (final m in p.hub.terkirim) if (m['t'] == 'chat.open' && m['chat'] == c) m];
      expect([for (final m in [...buka(chatA), ...buka(chatB)]) m['peek']], [true, true]);
      final tolak = (p.hp.papanKini!['izin']! as Map)['tolak']! as Map;
      await t.runAsync(() => p.app.pengabar.aksi({'chat': chatB, 'aksi': tolak['id'] as String, 'tanya': tolak['tanya'] as String, 'sidik': tolak['sidik'] as String, 'asal': 'papan'}));
      final n = buka(chatB).length;
      await t.pump(const Duration(seconds: 5));
      p.app.papan.tulis(paksa: true);
      await t.pump(const Duration(seconds: 5));
      expect(buka(chatB).length, n);
      // Dibuka orang: barulah dianggap dibaca.
      p.server.buka(chatA).lihat();
      await t.pump(const Duration(seconds: 1));
      expect(buka(chatA).last.containsKey('peek'), isFalse);
      p.server.buka(chatA).tinggalkan();
      p.app.pengabar.lepas();
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await t.pump(const Duration(minutes: 20));
    });

    testWidgets('server lama: Pantau tidak membuka chatnya, supaya kabar selesainya tidak hilang', (t) async {
      final p = Panggung()..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp.papanAda = const [PapanTerpasang(7, 'pantau', {'chat': chatA})];
      await p.app.papan.segarkanTerpasang();
      await t.pump(const Duration(seconds: 3));
      expect(p.hub.terkirim.where((m) => m['t'] == 'chat.open'), isEmpty);
      final x = (p.hp.papanKini!['pantau']! as Map)[chatA] as Map;
      expect((x['judul'], ((x['langkah']! as List).last as Map)['t']), ('Tambah ekspor CSV', 'Menjalankan npm test'));
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await t.pump(const Duration(minutes: 20));
    });

    testWidgets('Pantau: langkah chat itu, dan berhenti mengalir setelah widgetnya dilepas', (t) async {
      final p = Panggung()..sapa(['peek'])..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m, naskah: () => bekerja().pesan);
      p.hp.papanAda = const [PapanTerpasang(7, 'pantau', {'chat': chatA, 'judul': 'x'})];
      await p.app.papan.segarkanTerpasang();
      await t.pump(const Duration(seconds: 3));
      final x = (p.hp.papanKini!['pantau']! as Map)[chatA] as Map;
      expect((x['judul'], x['k'], x['tempat']), ('Tambah ekspor CSV', 'jalan', 'pakar · vps-utama'));
      expect((x['langkah']! as List).length, greaterThan(1));
      expect(((x['langkah']! as List).last as Map)['k'], 'jalan');
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await bongkar(t);
      await t.pump(const Duration(minutes: 20));
    });
  });

  group('layar Widget', () {
    Future<Panggung> buka(WidgetTester t, {bool mau = true, bool gelap = true, bool en = false, double huruf = 1, Size ukuran = const Size(390, 844), Map<String, String> setelan = const {}, List<PapanTerpasang> ada = const [], Widget layar = const LayarWidget()}) async {
      final p = Panggung(en: en, setelan: setelan)..sapa(['activity'])..pesan(beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp
        ..papanMau = mau
        ..papanAda = ada;
      await p.app.papan.segarkanTerpasang();
      await pasang(t, p, layar, gelap: gelap, huruf: huruf, ukuran: ukuran);
      await maju(t);
      return p;
    }

    Future<void> tutup(WidgetTester t, Panggung p) async {
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await bongkar(t);
    }

    Finder tombolPasang(String jenis) => find.byWidgetPredicate((w) => w is Cip && w.label == t0.pasangNama(t0.papanNama(jenis)));

    testWidgets('sembilan widget, jumlah yang terpasang, dan warna', (t) async {
      final p = await buka(t, ukuran: const Size(390, 1400), ada: const [PapanTerpasang(1, 'chat', null), PapanTerpasang(2, 'chat', null)]);
      for (final j in jenisPapan) {
        expect(find.text(t0.papanNama(j)), findsOneWidget, reason: j);
      }
      expect(find.textContaining(t0.terpasangN(2)), findsOneWidget);
      await t.tap(find.text(t0.warnaHp));
      await maju(t);
      expect(p.app.baca(kunciWarnaPapan), 'hp');
      expect(p.hp.papanKini!['hp'], isTrue);
      await t.tap(find.text('GripHub'));
      await maju(t);
      expect(p.hp.papanKini!['hp'], isFalse);
      await tutup(t, p);
    });

    testWidgets('Pasang meminta HP memasangnya; kalau HP menolak, caranya ditulis', (t) async {
      var p = await buka(t, ukuran: const Size(390, 1400));
      await t.tap(tombolPasang('nempel'));
      await maju(t);
      expect(p.hp.papanDiminta, [('nempel', null)]);
      expect(find.text(t0.widgetDariHp), findsNothing);
      await tutup(t, p);
      p = await buka(t, mau: false, ukuran: const Size(390, 1400));
      await t.tap(tombolPasang('server'));
      await maju(t);
      expect(find.text(t0.widgetDariHp), findsOneWidget);
      await tutup(t, p);
    });

    testWidgets('endpoint khusus: Kredit tidak ditawarkan', (t) async {
      final p = await buka(t, ukuran: const Size(390, 1400));
      expect(find.text(t0.papanNama('kredit')), findsOneWidget);
      p.pesan([{'t': 'account', 'balance': null, 'today': 0, 'daily': 0}]);
      await maju(t);
      expect(find.text(t0.papanNama('kredit')), findsNothing);
      await tutup(t, p);
    });

    testWidgets('Tulis cepat: proyek dipilih dulu, lalu dipasang bersama pilihannya', (t) async {
      final p = await buka(t, ukuran: const Size(390, 1400));
      await t.tap(tombolPasang('tulis'));
      await maju(t);
      expect(find.byType(LayarAturWidget), findsOneWidget);
      await t.tap(find.text('toko-kopi'));
      await maju(t);
      await t.tap(find.text(t0.pasang).last);
      await maju(t);
      expect(p.hp.papanDiminta, hasLength(1));
      expect(p.hp.papanDiminta.single.$2, {'server': p.server.id, 'folder': '/home/kamu/toko-kopi', 'nama': 'toko-kopi', 'tempat': 'vps-utama'});
      expect(find.byType(LayarAturWidget), findsNothing);
      await tutup(t, p);
    });

    testWidgets('Pantau: tombolnya mati sampai chatnya dipilih', (t) async {
      final p = await buka(t, layar: const LayarAturWidget(jenis: 'pantau'));
      await t.tap(find.text(t0.pasang).last, warnIfMissed: false);
      await maju(t);
      expect(p.hp.papanDiminta, isEmpty);
      await t.tap(find.text('Tambah ekspor CSV'));
      await maju(t);
      await t.tap(find.text(t0.pasang).last);
      await maju(t);
      expect(p.hp.papanDiminta.single.$2, {'chat': chatA, 'judul': 'Tambah ekspor CSV'});
      await tutup(t, p);
    });

    testWidgets('mengatur widget yang sudah ada: pilihan lamanya tampil, lalu kembali ke layar utama', (t) async {
      final lama = {'pilih': [{'server': '', 'folder': '/home/kamu/pakar'}]};
      final p = await buka(t, layar: const LayarAturWidget(jenis: 'proyek', id: 9), ada: [PapanTerpasang(9, 'proyek', lama)]);
      await t.tap(find.text('toko-kopi'));
      await maju(t);
      await t.tap(find.text(t0.simpan));
      await maju(t);
      expect(p.hp.papanDiatur.single.$1, 9);
      expect([for (final x in p.hp.papanDiatur.single.$2['pilih']! as List) (x as Map)['nama']], ['pakar', 'toko-kopi'], reason: 'pilihan lama tetap ikut');
      expect(p.hp.keLuar, 1);
      await tutup(t, p);
    });

    for (final (nama, layar) in [('widget', const LayarWidget()), ('atur-tulis', LayarAturWidget(jenis: 'tulis', kini: kiniUji)), ('atur-proyek', LayarAturWidget(jenis: 'proyek', kini: kiniUji))]) {
      for (final gelap in [true, false]) {
        testWidgets('$nama ${gelap ? 'malam' : 'siang'}', (t) async {
          final p = await buka(t, gelap: gelap, layar: layar, ada: const [PapanTerpasang(1, 'chat', null)]);
          await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/${nama == 'widget' ? 80 : nama == 'atur-tulis' ? 81 : 82}-$nama${gelap ? '' : '-siang'}.png'));
          await tutup(t, p);
        });
      }
    }

    testWidgets('huruf besar di layar sempit, dua bahasa', (t) async {
      for (final en in [false, true]) {
        for (final layar in const [LayarWidget(), LayarAturWidget(jenis: 'tulis'), LayarAturWidget(jenis: 'pantau'), LayarAturWidget(jenis: 'proyek')]) {
          final p = await buka(t, en: en, huruf: 2, ukuran: const Size(320, 640), layar: layar);
          expect(t.takeException(), isNull);
          await tutup(t, p);
        }
      }
    });
  });

  group('tawaran', () {
    Future<Panggung> buka(WidgetTester t, {bool mau = true, List<Isi>? isi, List<PapanTerpasang> ada = const [], Map<String, String> setelan = const {}}) async {
      final p = Panggung(setelan: setelan)..pesan(isi ?? beranda);
      p.hub.jawab = (m) => jawabBiasa(p, m);
      p.hp
        ..papanMau = mau
        ..papanAda = ada;
      await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
      await maju(t);
      return p;
    }

    Future<void> tutup(WidgetTester t, Panggung p) async {
      p.app.papan.lepas();
      p.app.ingat.lepas();
      await bongkar(t);
    }

    testWidgets('sekali, setelah ada chat yang selesai', (t) async {
      final belum = [{'t': 'chats', 'more': false, 'rows': [baris(chatA, 'Tambah ekspor CSV', 'pakar', 'running', 'x', jam(21, 3))]}];
      final p = await buka(t, isi: belum);
      expect(find.text(t0.tawarWidget), findsNothing);
      p.pesan(beranda);
      await maju(t);
      expect(find.text(t0.tawarWidget), findsOneWidget);
      await t.runAsync(() => precacheImage(const AssetImage('gambar/papan-malam.webp'), t.element(find.byType(Image).last)));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/83-tawar-widget.png'));
      await t.tap(find.text(t0.pasang));
      await maju(t);
      expect(p.hp.papanDiminta, [('chat', null)]);
      expect(p.app.baca('papan:tawar'), 'ya');
      p.pesan(beranda);
      await maju(t);
      expect(find.text(t0.tawarWidget), findsNothing);
      await tutup(t, p);
    });

    testWidgets('tidak kalau HP tidak bisa, sudah terpasang, atau sudah pernah', (t) async {
      for (final (mau, ada, setelan) in [(false, const <PapanTerpasang>[], const <String, String>{}), (true, const [PapanTerpasang(1, 'chat', null)], const <String, String>{}), (true, const <PapanTerpasang>[], const {'papan:tawar': 'ya'})]) {
        final p = await buka(t, mau: mau, ada: ada, setelan: setelan);
        expect(find.text(t0.tawarWidget), findsNothing);
        await tutup(t, p);
      }
    });
  });

  /// Isi untuk uji emulator (`ci/widget.py`), dibuat dari kode yang sama dengan di HP. Waktunya relatif terhadap sekarang.
  test('contoh isi untuk uji emulator sama dengan yang ditulis app', () async {
    Object? geser(Object? x, [String? k]) => switch (x) {
          Map() => {for (final MapEntry(:key, :value) in x.entries) '$key': geser(value, '$key')},
          List() => [for (final y in x) geser(y)],
          int() when const {'pada', 'sejak', 'putus'}.contains(k) && x > 1000000000000 => x - kiniUji.millisecondsSinceEpoch,
          _ => x,
        };
    final panjang = [
      {'t': 'chats', 'more': false, 'rows': [
        baris(chatB, 'Rapikan retur pesanan yang masuk setelah stok opname bulan Desember', 'toko-kopi-cabang-bandung', 'waiting', 'docker compose up -d', jam(21, 3)),
        baris(chatA, 'Tambah ekspor CSV', 'pakar', 'running', 'Menjalankan npm test', jam(21, 3), sejak: jam(21, 2)),
        baris('c3', 'Cari sumber lambatnya login', 'pakar', 'running', 'Berpikir', jam(21, 2), sejak: jam(20, 3)),
        baris('c4', 'Perbaiki tampilan struk', 'toko-kopi', 'done', '3 berkas, tes lulus', jam(19, 40)),
        baris('c5', 'Naikkan versi Prisma', 'pakar', 'cut', '', jam(17, 12)),
        baris('c6', 'Rapikan README', 'kasir', 'done', 'README lebih pendek', jam(16, 12)),
        baris('c7', 'Ganti ikon', 'kasir', 'done', 'Selesai', jam(15, 12)),
      ]},
    ];
    const terpasang = [PapanTerpasang(1, 'pantau', {'chat': chatA}), PapanTerpasang(2, 'aktivitas', null)];
    Future<Panggung> siap({bool en = false, List<Isi>? chat, Isi akun = const {'balance': 5.1, 'today': .9, 'daily': 2}, Map<String, String> setelan = const {}, bool kosong = false, Naskah Function()? naskah}) async {
      final p = Panggung(en: en, setelan: setelan)..sapa(['activity'])..pesan(chat ?? panjang)..pesan([{'t': 'account', ...akun}]);
      p.hub.jawab = (m) => m['t'] == 'activity' ? contohAktif(kosong: kosong) : const <String, Object?>{};
      await p.server.ambilAktivitas();
      final r = p.server.buka(chatA);
      unawaited(r.tonton());
      await Future<void>.delayed(const Duration(milliseconds: 20));
      p.pesan((naskah ?? bekerja)().pesan);
      final q = Panggung()..pesan(const [{'t': 'chats', 'more': false, 'rows': <Isi>[]}]);
      q.hub.fase(FaseSambung.jeda);
      q.server.terakhir = jam(18, 41);
      p.app.tambahUji([p.server, q.server]);
      return p;
    }

    Map<String, Object?> tulis(Panggung p) => isi(p, terpasang: terpasang, tanya: {chatB: Tanya(izin(chatB))});
    List<Isi> selesaiSemua() => [{'t': 'chats', 'more': false, 'rows': [baris(chatA, 'Tambah ekspor CSV', 'pakar', 'done', 'Beres', jam(20, 40))]}];
    final penuh = tulis(await siap());
    final contoh = {
      'penuh': penuh,
      'inggris': tulis(await siap(en: true)),
      'rahasia': tulis(await siap(setelan: {'kunci': 'ya'})),
      'tenang': tulis(await siap(chat: selesaiSemua(), akun: const {'balance': 1234.5, 'today': 2.4, 'daily': 2}, naskah: selesai)),
      'kosong': tulis(await siap(chat: const [{'t': 'chats', 'more': false, 'rows': <Isi>[]}], akun: const {'balance': null, 'today': 0, 'daily': 0}, kosong: true)),
      'tanpa-batas': tulis(await siap(akun: const {'balance': 5.1, 'today': 1.8, 'daily': 0})),
      'hampir': tulis(await siap(akun: const {'balance': 5.1, 'today': 1.8, 'daily': 2})),
      'ditolak': {...penuh, 'ditolak': {'q': 'q_0', 'chat': chatB, 'kode': 'docker compose up -d', 'pada': kiniUji.millisecondsSinceEpoch}},
      'basi': {...penuh, 'pada': kiniUji.subtract(const Duration(minutes: 42)).millisecondsSinceEpoch},
      'putus': {...penuh, 'pada': jam(18, 41), 'putus': jam(18, 41)},
      'putus-rahasia': {...tulis(await siap(setelan: {'kunci': 'ya'})), 'pada': jam(18, 41), 'putus': jam(18, 41)},
      'belum': {for (final k in ['pada', 'rahasia', 'hp', 'kata']) k: penuh[k], 'belum': true},
    };
    final f = File('ci/widget-contoh.json'), kini = '${const JsonEncoder.withIndent(' ').convert(geser({
      'kata': {'id': penuh['kata'], 'en': contoh['inggris']!['kata']},
      'isi': {for (final MapEntry(:key, :value) in contoh.entries) key: {...value}..remove('kata')},
    }))}\n';
    if (autoUpdateGoldenFiles) f.writeAsStringSync(kini);
    expect(f.readAsStringSync() == kini, isTrue, reason: 'jalankan lagi dengan --update-goldens');
  });

  testWidgets('ketukan di widget membuka tempat yang dipilih', (t) async {
    final p = Panggung(setelan: {'papan:tawar': 'ya'})..sapa(['activity'])..pesan(beranda);
    p.hub.jawab = (m) => jawabBiasa(p, m);
    await t.runAsync(siapkanHuruf);
    await t.pumpWidget(AppGriphub(p.app));
    await maju(t);
    Future<void> tekan(String x) async {
      p.app.pintasan.value = x;
      await maju(t);
      expect(p.app.pintasan.value, isNull, reason: x);
      expect(t.takeException(), isNull);
    }

    await tekan('aktivitas');
    expect(find.byType(LayarAktivitas), findsOneWidget);
    await tekan('kredit');
    expect((find.byType(LayarKredit).evaluate().length, find.byType(LayarAktivitas).evaluate().length), (1, 0));
    await tekan('atur:9:tulis');
    expect(find.byType(LayarAturWidget), findsOneWidget);
    await tekan('server:${p.server.id}');
    expect(find.byType(LayarBeranda), findsOneWidget);
    await tekan('folder:${p.server.id}|/home/kamu/toko-kopi');
    expect(p.app.baca('baru:folder'), '/home/kamu/toko-kopi');
    expect(t.testTextInput.isVisible, isTrue);
    await tekan('lampir:${p.server.id}|/home/kamu/pakar');
    expect(p.app.baca('baru:folder'), '/home/kamu/pakar');
    expect(find.text(t0.potret), findsOneWidget);
    // Server yang sudah dihapus dari HP: tidak ke mana-mana, dan tidak merusak apa pun.
    await tekan('folder:hilang|/x');
    expect(p.app.baca('baru:folder'), '/home/kamu/pakar');
    p.app.papan.lepas();
    p.app.ingat.lepas();
    await bongkar(t);
  });

  testWidgets('ditekan selagi app di belakang: keyboard baru diminta setelah app di depan', (t) async {
    final p = Panggung(setelan: {'papan:tawar': 'ya'})..pesan(beranda);
    p.hub.jawab = (m) => jawabBiasa(p, m);
    await t.runAsync(siapkanHuruf);
    await t.pumpWidget(AppGriphub(p.app));
    await maju(t);
    for (final s in const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden, AppLifecycleState.inactive]) {
      t.binding.handleAppLifecycleStateChanged(s);
    }
    p.app.pintasan.value = 'folder:${p.server.id}|/home/kamu/toko-kopi';
    await maju(t);
    expect((p.app.pintasan.value, t.testTextInput.isVisible), ('baru', false));
    t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await maju(t);
    expect((p.app.pintasan.value, t.testTextInput.isVisible), (null, true));
    // Keyboard ditutup dengan tombol kembali: kolomnya masih terpilih, tetapi tekanan berikutnya tetap harus membukanya.
    t.testTextInput.hide();
    p.app.pintasan.value = 'folder:${p.server.id}|/home/kamu/pakar';
    await maju(t);
    expect((p.app.pintasan.value, t.testTextInput.isVisible), (null, true));
    p.app.pengabar.lepas();
    p.app.papan.lepas();
    p.app.ingat.lepas();
    await bongkar(t);
    await t.pump(const Duration(minutes: 20));
  });

  testWidgets('Pengaturan punya baris Widget', (t) async {
    final p = Panggung()..pesan(beranda);
    p.hub.jawab = (m) => jawabBiasa(p, m);
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji), ukuran: const Size(390, 4000));
    await t.ensureVisible(find.text(t0.widget));
    await t.tap(find.text(t0.widget));
    await maju(t);
    expect(find.byType(LayarWidget), findsOneWidget);
    p.app.papan.lepas();
    p.app.ingat.lepas();
    await bongkar(t);
  });
}
