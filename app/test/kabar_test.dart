// Notifikasi: kapan muncul dan hilang, tombol apa yang ada, dan kapan sambungannya dijaga di belakang.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/bagian/barang.dart' show Berjalan;
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/pengabar.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/sidik.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Isi izin({bool berat = false}) => {
      't': 'question', 'chat': chatA, 'q': 'q_1', 'kind': 'permission',
      'card': {
        'title': 'Jalankan perintah ini?', 'tone': 'warn', 'body': [{'code': 'docker compose up -d'}, {'text': 'Menyalakan tiga layanan.'}],
        'options': [
          {'id': 'once', 'label': 'Izinkan sekali', 'main': true, if (berat) 'hold': true},
          {'id': 'always', 'label': 'Selalu'},
          {'id': 'deny', 'label': 'Tolak', 'note': {'title': 'Beri arahan', 'hint': 'Misalnya: pakai pnpm'}},
          {'id': 'stop', 'label': 'Hentikan', 'stop': true},
        ],
      },
    };

void baris(String keadaan, {String isi = '', bool baru = false, String? akhir, bool bisu = false, int waktu = 0}) {
  final b = p.server.baris[chatA]!;
  p.pesan([
    {'t': 'chat.meta', 'chat': chatA, 'row': {...b.j, 'state': keadaan, 'line': isi, 'unread': baru, 'over': ?akhir, if (bisu) 'muted': true, 'time': b.waktu + waktu}..removeWhere((k, v) => k == 'over' && akhir == null)},
  ]);
}

/// Satu chat yang bekerja, dan app yang baru saja ditinggalkan.
Future<void> siap(WidgetTester t, {Map<String, String> setelan = const {}, bool izinAndroid = true, bool berat = false, bool belakang = true}) async {
  p = Panggung(setelan: setelan)..pesan(beranda);
  for (final b in p.server.baris.values.toList()) {
    if (b.chat != chatA) p.server.baris.remove(b.chat);
  }
  baris('running', isi: 'Berpikir');
  p.hp.izinKabar = izinAndroid;
  p.hub.jawab = (m) {
    if (m['t'] == 'chat.open') {
      final n = selesai()..hidup(fase: 'tools');
      Future.microtask(() => p.pesan([...n.pesan, izin(berat: berat)]));
      return <String, Object?>{};
    }
    return const {'chat.close', 'answer', 'prompt'}.contains(m['t']) ? <String, Object?>{} : null;
  };
  p.app.pengabar.pasang(p.server);
  await t.pump(const Duration(milliseconds: 10));
  if (belakang) {
    p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
    await t.pump(const Duration(milliseconds: 10));
  }
}

Future<void> usai(WidgetTester t) async {
  p.app.pengabar.lepas();
  p.app.didChangeAppLifecycleState(AppLifecycleState.resumed);
  await t.pump(const Duration(minutes: 20));
}

Map<String, Object?>? get tampil => p.hp.kabarTampil[chatA];
List<Object?> get tombol => [for (final a in tampil!['aksi']! as List) (a as Map)['label']];

void main() {
  testWidgets('selama ada yang bekerja sambungannya dijaga, sesudahnya dilepas lalu diputus', (t) async {
    await siap(t);
    expect(p.hp.penjaga.single, (true, t0.chatBekerja(1), p.server.baris[chatA]!.judul));
    await t.pump(const Duration(minutes: 4));
    expect(p.server.tersambung, isTrue);
    baris('done', isi: '3 berkas, tes lulus', baru: true, akhir: 'ok');
    await t.pump();
    expect(p.hp.penjaga.last.$1, isFalse);
    expect((tampil!['saluran'], tampil!['isi']), ('selesai', '${t0.kerjaanSelesai}: 3 berkas, tes lulus'));
    expect(tombol, [t0.balas]);
    // Dibaca dari perangkat lain.
    baris('done', isi: '3 berkas, tes lulus', akhir: 'ok');
    await t.pump();
    expect(tampil, isNull);
    await usai(t);
  });

  testWidgets('chat baru yang belum sampai ke server sudah dijaga', (t) async {
    await siap(t, belakang: false);
    baris('done');
    p.server.keluar.add(Pesanan(ref: 'r1', teks: 'kerja baru', dibuat: 1, folder: '/x'));
    p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
    await t.pump();
    expect((p.hp.penjaga.single.$1, p.hp.penjaga.single.$2), (true, t0.pesanKirim));
    p.server.keluar.clear();
    baris('running');
    await t.pump();
    expect(p.hp.penjaga.last.$2, t0.chatBekerja(1));
    await usai(t);
  });

  testWidgets('pesan yatim tidak menahan penjaga', (t) async {
    await siap(t, belakang: false);
    baris('done');
    p.server.keluar.add(Pesanan(ref: 'r2', chat: 'baru:hilang', teks: 'nyangkut', dibuat: 1));
    p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
    await t.pump();
    expect(p.hp.penjaga.where((x) => x.$1), isEmpty);
    await usai(t);
  });

  testWidgets('pesan tersangkut kembali ke kolom tulis beranda, di belakang yang sudah ditulis', (t) async {
    final p = Panggung()..sapa(const []);
    p.pesan(beranda);
    await pasang(t, p, LayarBeranda(server: p.server));
    await t.enterText(find.byType(EditableText).first, 'sedang ditulis');
    p.server.tersangkut.add(Pesanan(ref: 'r3', chat: 'baru:hilang', teks: 'nyangkut', dibuat: 1));
    p.app.didChangeAppLifecycleState(AppLifecycleState.resumed);
    p.pesan(beranda);
    await t.pump(const Duration(milliseconds: 50));
    expect(t.widget<EditableText>(find.byType(EditableText).first).controller.text, 'sedang ditulis\nnyangkut');
    expect(p.server.tersangkut, isEmpty);
    expect(p.app.kabar.value, t0.pesanTersangkut);
    await bongkar(t);
  });

  testWidgets('di depan tidak ada notifikasi', (t) async {
    await siap(t, belakang: false);
    baris('waiting', isi: 'docker compose up -d');
    await t.pump(const Duration(seconds: 5));
    baris('done', baru: true, akhir: 'ok');
    await t.pump();
    expect(p.hp.kabarSemua, isEmpty);
    expect(p.hp.penjaga, isEmpty);
    await usai(t);
  });

  testWidgets('izin ringan bisa dijawab dari notifikasi, dengan kartu yang sama persis', (t) async {
    await siap(t);
    baris('waiting', isi: 'docker compose up -d');
    await t.pump(const Duration(seconds: 1));
    expect((tampil!['saluran'], tampil!['isi']), ('tanya', 'Jalankan perintah ini?'));
    expect(tampil!['panjang'], contains('docker compose up -d'));
    expect(tombol, ['Izinkan sekali', 'Tolak', t0.arahkan]);
    expect(kirim('chat.close'), isNotEmpty, reason: 'isinya tidak terus dialirkan');
    final a = (tampil!['aksi']! as List).first as Map;
    expect((a['aman'], (tampil!['aksi']! as List)[1]['aman']), (false, true), reason: 'yang mengizinkan perlu kunci layar HP');
    await p.app.pengabar.aksi({'chat': chatA, 'aksi': 'once', 'tanya': a['tanya'] as String, 'sidik': a['sidik'] as String});
    expect(kirim('answer').single, allOf(containsPair('choice', 'once'), containsPair('q', 'q_1'), containsPair('seen', sidikKartu(Tanya(izin()).kartu))));
    expect(tampil, isNull);
    await usai(t);
  });

  testWidgets('pertanyaan agent: isinya terbaca dan pilihan pertama bisa dijawab; dengan kunci app tidak ada isinya', (t) async {
    final q = {...tanyaAgent([soalKunci]), 't': 'question', 'chat': chatA};
    Future<void> buka({Map<String, String> setelan = const {}}) async {
      await siap(t, setelan: setelan);
      final lama = p.hub.jawab!;
      p.hub.jawab = (m) {
        if (m['t'] != 'chat.open') return lama(m);
        Future.microtask(() => p.pesan([...(selesai()..hidup(fase: 'tools')).pesan, q]));
        return <String, Object?>{};
      };
      baris('waiting', isi: 'Agent bertanya: Backup kunci API ikut atau tidak?');
      await t.pump(const Duration(seconds: 1));
    }

    await buka();
    expect(tampil!['isi'], 'Agent bertanya: Backup kunci API ikut atau tidak?');
    expect(tampil!['panjang'], contains('• Ikut, terenkripsi'));
    expect(tombol, ['Tidak pernah']);
    final a = (tampil!['aksi']! as List).single as Map;
    expect(a['aman'], isFalse, reason: 'menjawab perlu kunci layar HP');
    await p.app.pengabar.aksi({'chat': chatA, 'aksi': 'o0', 'tanya': a['tanya'] as String, 'sidik': a['sidik'] as String});
    expect(kirim('answer').single, allOf(containsPair('choice', 'o0'), containsPair('q', 'q_ask')));
    await usai(t);

    await buka(setelan: {'kunci': 'ya'});
    expect(p.app.kunciApp, isTrue);
    expect((tampil!['isi'], tampil!['panjang']), ('Agent bertanya', 'Agent bertanya'));
    expect(tampil!['aksi'], isEmpty);
    expect(p.hp.kabarSemua.toString(), isNot(contains('Backup')));
    await usai(t);
  });

  testWidgets('arahan ikut terkirim, dan kartu yang sudah berbeda tidak dijawab', (t) async {
    await siap(t);
    baris('waiting', isi: 'x');
    await t.pump(const Duration(seconds: 1));
    final a = (tampil!['aksi']! as List).last as Map;
    await t.runAsync(() => p.app.pengabar.aksi({'chat': chatA, 'aksi': a['id'] as String, 'tanya': 'q_1', 'sidik': 'beda'}));
    expect(kirim('answer'), isEmpty);
    expect(tampil, isNotNull);
    await t.runAsync(() => p.app.pengabar.aksi({'chat': chatA, 'aksi': a['id'] as String, 'tanya': 'q_1', 'sidik': a['sidik'] as String, 'teks': ' pakai podman '}));
    expect(kirim('answer').single, allOf(containsPair('choice', 'deny'), containsPair('note', 'pakai podman')));
    await usai(t);
  });

  testWidgets('yang harus ditahan tidak punya tombol setuju, dan tidak bisa dijawab diam-diam', (t) async {
    await siap(t, berat: true);
    baris('waiting', isi: 'x');
    await t.pump(const Duration(seconds: 1));
    expect(tombol, ['Tolak', t0.arahkan]);
    final sidik = (tampil!['aksi']! as List).first['sidik'] as String;
    await t.runAsync(() => p.app.pengabar.aksi({'chat': chatA, 'aksi': 'once', 'tanya': 'q_1', 'sidik': sidik}));
    expect(kirim('answer'), isEmpty);
    await usai(t);
  });

  testWidgets('dijawab dari tempat lain: notifikasinya hilang', (t) async {
    await siap(t);
    baris('waiting', isi: 'x');
    await t.pump(const Duration(seconds: 1));
    expect(tampil, isNotNull);
    baris('running');
    await t.pump();
    expect(tampil, isNull);
    await usai(t);
  });

  testWidgets('tingkat, bisu, dan dihentikan sendiri', (t) async {
    await siap(t, setelan: {'kabar': 'perlu'});
    baris('done', baru: true, akhir: 'ok');
    await t.pump();
    expect(tampil, isNull, reason: 'selesai tidak dikabarkan di tingkat ini');
    baris('running');
    baris('done', baru: true, akhir: 'failed', isi: 'Kredit habis');
    await t.pump();
    expect(tampil!['isi'], startsWith(t0.kerjaanGagal));
    await usai(t);

    await siap(t);
    baris('done', baru: true, akhir: 'stopped');
    await t.pump();
    expect(tampil, isNull);
    await usai(t);

    await siap(t);
    baris('running', bisu: true);
    await t.pump();
    expect(p.hp.penjaga.last.$1, isFalse, reason: 'chat yang dibisukan tidak menahan sambungan');
    baris('done', baru: true, akhir: 'ok', bisu: true);
    await t.pump();
    expect(tampil, isNull);
    await usai(t);

    for (final (s, izinAndroid) in [({'kabar': 'mati'}, true), (const <String, String>{}, false)]) {
      await siap(t, setelan: s, izinAndroid: izinAndroid);
      expect(p.hp.penjaga, isEmpty);
      baris('done', baru: true, akhir: 'ok');
      await t.pump();
      expect(p.hp.kabarSemua, isEmpty);
      await usai(t);
    }
  });

  testWidgets('menunggu terlalu lama atau server hilang: tidak dijaga selamanya', (t) async {
    await siap(t);
    baris('waiting', isi: 'x');
    await t.pump(const Duration(minutes: 9));
    expect(p.hp.penjaga.last.$1, isTrue);
    await t.pump(const Duration(minutes: 2));
    expect(p.hp.penjaga.last.$1, isFalse);
    expect(tampil, isNotNull, reason: 'notifikasinya tetap ada');
    await usai(t);

    await siap(t);
    p.hub.fase(FaseSambung.menyambung);
    await t.pump(const Duration(minutes: 14));
    expect(p.hp.penjaga.last.$1, isTrue);
    await t.pump(const Duration(minutes: 2));
    expect(p.hp.penjaga.last.$1, isFalse);
    await usai(t);
  });

  testWidgets('balasan dari notifikasi menjadi pesan berikutnya', (t) async {
    await siap(t);
    baris('done', baru: true, akhir: 'ok');
    await t.pump();
    await p.app.pengabar.aksi({'chat': chatA, 'aksi': 'balas', 'teks': 'sekarang rapikan tesnya'});
    await t.pump();
    expect(kirim('prompt').single, allOf(containsPair('chat', chatA), containsPair('text', 'sekarang rapikan tesnya')));
    expect(tampil, isNull);
    await usai(t);
  });

  testWidgets('kunci app: isinya tidak tampil dan tidak ada tombolnya', (t) async {
    await siap(t, setelan: {'kunci': 'ya'});
    expect(p.hp.penjaga.single.$3, '');
    baris('waiting', isi: 'docker compose up -d');
    await t.pump(const Duration(seconds: 1));
    expect('${p.hp.kabarSemua}', isNot(contains('docker')));
    expect('${p.hp.kabarSemua}', isNot(contains(p.server.baris[chatA]!.judul)));
    expect(tampil!['aksi'], isEmpty);
    await usai(t);
  });

  testWidgets('menekan notifikasi membuka chatnya di atas beranda', (t) async {
    p = Panggung()..pesan(beranda);
    await t.runAsync(siapkanHuruf);
    await t.pumpWidget(AppGriphub(p.app));
    await t.pump(const Duration(seconds: 1));
    p.app.pengabar.pasang(p.server);
    p.hp.kabarTampil[chatA] = {};
    p.app.bukaChat.value = await p.app.pengabar.aksi({'chat': chatA});
    await t.pump();
    await t.pump(const Duration(seconds: 1));
    expect(t.widget<LayarChat>(find.byType(LayarChat)).ruang.chat, chatA);
    await t.pump(const Duration(seconds: 2));
    p.app.pengabar.lepas();
    await bongkar(t);
  });

  testWidgets('57-notifikasi', (t) async {
    p = Panggung()..pesan(beranda);
    p.hp.izinKabar = false;
    await pasang(t, p, LayarPengaturan(server: p.server, kini: kiniUji));
    expect(find.text(t0.kabarDilarang), findsOneWidget);
    await t.tap(find.text(t0.notifikasi));
    await t.pump();
    await t.pump(const Duration(seconds: 1));
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/57-notifikasi.png'));
    p.hp.izinKabar = true;
    await t.tap(find.text(t0.kabarNama('perlu')));
    await t.pump(const Duration(seconds: 1));
    expect(p.app.pengabar.tingkat, 'perlu');
    expect(p.hp.dimintaKabar, 1);
    await t.pump(const Duration(seconds: 1));
    await bongkar(t);
  });

  test('tingkatnya tiga', () => expect(tingkatKabar, ['semua', 'perlu', 'mati']));

  group('pesan terjadwal, selagi app tertutup', () {
    int kini() => kiniUji.millisecondsSinceEpoch;
    late List<Isi> jadwal;
    Isi satu({bool nyala = true, int? berikut, String? hasil, String? di}) => {
          'id': 'j_1', 'name': 'Tes malam', 'text': 'x', 'chat': null, 'folder': '/x', 'when': {'kind': 'daily', 'time': '02:00'}, 'credits': 10, 'minutes': 30, 'perm': 'ask', 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false, 'on': nyala, 'next': berikut, 'fails': 0,
          if (hasil != null) 'last': {'at': kini() - 60000, 'over': hasil, 'chat': di ?? chatA},
        };
    Future<void> siapJadwal(WidgetTester t, List<Isi> isi, {Map<String, String> setelan = const {}, bool izinAndroid = true}) async {
      jadwal = isi;
      await siap(t, setelan: setelan, izinAndroid: izinAndroid, belakang: false);
      baris('done');
      final lama = p.hub.jawab!;
      p.hub.jawab = (m) => m['t'] == 'schedules' ? {'items': jadwal, 'custom': false, 'bypass': false, 'credits': 10, 'minutes': 30} : lama(m);
      p.sapa(['schedule']);
      Berjalan.selisih = 0;
      await t.pump();
      p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
      await t.pump();
    }

    Future<void> bangunkan(WidgetTester t) async {
      p.app.pengabar.periksaJadwal().ignore();
      for (var i = 0; i < 40; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
    }

    testWidgets('yang dilewati sudah dititipkan ke Android sebelum app dilepas lagi', (t) async {
      await siapJadwal(t, []);
      jadwal = [satu(hasil: 'skipped')..['last'] = {'at': kini() - 60000, 'over': 'skipped'}];
      p.app.pengabar.periksaJadwal().ignore();
      // Android boleh mematikan app begitu dikabari selesai, jadi dilihat tepat saat itu.
      final usainya = p.hp.usaiPeriksa;
      for (var i = 0; i < 100 && p.hp.usaiPeriksa == usainya; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
      expect(p.hp.usaiPeriksa, greaterThan(usainya));
      expect(p.hp.ingatSiap.map((x) => x['jenis']), contains('jadwal'));
      await usai(t);
    });

    testWidgets('app dibangunkan setelah yang terdekat, dan tidak sama sekali kalau tidak ada', (t) async {
      final jam2 = kini() + 5 * 3600000;
      await siapJadwal(t, [satu(berikut: jam2 + 3600000), satu(berikut: jam2)..['id'] = 'j_2', satu(nyala: false, berikut: kini() + 1000)..['id'] = 'j_3']);
      expect(p.hp.periksa, [jam2 + 60000]);
      await usai(t);
      await siapJadwal(t, []);
      expect(p.hp.periksa, isEmpty);
      await usai(t);
      // Tanpa izin notifikasi tidak ada gunanya bertanya.
      await siapJadwal(t, [satu(berikut: jam2)], izinAndroid: false);
      expect(p.hp.periksa, isEmpty);
      await usai(t);
      await siapJadwal(t, [satu(berikut: jam2)], setelan: {'kabar': 'mati'});
      expect(p.hp.periksa, isEmpty);
      await usai(t);
    });

    testWidgets('hasilnya dikabarkan sekali, lalu app dilepas sampai jadwal berikutnya', (t) async {
      await siapJadwal(t, [satu(berikut: kini() + 60000)]);
      p.pesan([{'t': 'chat.meta', 'chat': 'c_malam', 'row': {...p.server.baris[chatA]!.j, 'chat': 'c_malam', 'title': 'Jalankan tes', 'state': 'done', 'line': 'tes lulus', 'unread': true, 'over': 'ok', 'at': kini()}}]);
      jadwal = [satu(berikut: kini() + 24 * 3600000, hasil: 'ok', di: 'c_malam')];
      expect(p.hp.kabarSemua, isEmpty, reason: 'chat yang baru dikenal dalam keadaan selesai');
      await bangunkan(t);
      expect(p.hp.kabarTampil['c_malam']!['isi'], '${t0.kerjaanSelesai}: tes lulus');
      expect(p.hp.usaiPeriksa, greaterThan(0));
      expect(p.hp.periksa.last, kini() + 24 * 3600000 + 60000);
      expect(p.hp.penjaga.where((x) => x.$1), isEmpty);
      // Notifikasinya sudah digeser, tetapi chatnya belum dibuka: tidak dikabarkan lagi.
      await p.app.pengabar.aksi({'chat': 'c_malam'});
      final n = p.hp.kabarSemua.length;
      await bangunkan(t);
      expect(p.hp.kabarSemua.length, n);
      await usai(t);
    });

    testWidgets('masih jalan dan Android melarang dijaga: ditanyakan lagi, lalu izinnya sampai', (t) async {
      await siapJadwal(t, [satu(berikut: kini() + 60000)]);
      jadwal = [satu(berikut: kini() + 24 * 3600000, hasil: 'running')];
      p.hp.tolakJaga = true;
      baris('running');
      await bangunkan(t);
      expect(p.hp.kabarSemua, isEmpty);
      expect(p.hp.periksa.last, kini() + 10 * 60000);
      baris('waiting', isi: 'docker compose up -d');
      await bangunkan(t);
      expect(p.hp.kabarTampil[chatA]!['saluran'], 'tanya');
      await usai(t);
    });

    testWidgets('selang: HP tidak dibangunkan tiap lima menit, dan agent yang bekerja di antaranya tetap dikabarkan', (t) async {
      Isi selang({int? berikut, Isi lain = const {}}) => {...satu(berikut: berikut), 'when': {'kind': 'every', 'every': 5}, 'perDay': 30, 'check': {'command': 'npm test', 'on': 'failed'}, ...lain};
      await siapJadwal(t, [selang(berikut: kini() + 5 * 60000)]);
      expect(p.hp.periksa, [kini() + 30 * 60000]);
      p.pesan([{'t': 'chat.meta', 'chat': 'c_tes', 'row': {...p.server.baris[chatA]!.j, 'chat': 'c_tes', 'title': 'Perbaiki tes', 'state': 'done', 'line': 'sudah lulus', 'unread': true, 'over': 'ok', 'at': kini()}}]);
      // Sesudahnya sudah dicek beberapa kali, jadi yang terakhir bukan lagi yang membangunkan agent.
      jadwal = [selang(berikut: kini() + 5 * 60000, lain: {'last': {'at': kini() - 60000, 'over': 'quiet', 'code': 0}, 'work': {'at': kini() - 900000, 'over': 'ok', 'chat': 'c_tes'}})];
      await bangunkan(t);
      expect(p.hp.kabarTampil['c_tes']!['isi'], '${t0.kerjaanSelesai}: sudah lulus');
      expect(p.hp.periksa.last, kini() + 30 * 60000);
      await usai(t);
    });

    testWidgets('perintah tanpa agent: hasilnya dikabarkan sekali, dan yang ditekan membuka riwayatnya', (t) async {
      Isi audit({required bool gagal, int lalu = 60000}) => {...satu(berikut: kini() + 24 * 3600000), 'only': true, 'check': {'command': 'npm audit', 'on': 'failed'}, 'alert': {'at': kini() - lalu, 'over': gagal ? 'failed' : 'ok', 'text': gagal ? 'Gagal, kode 1: 3 vulnerabilities' : 'Berhasil.'}};
      await siapJadwal(t, [satu(berikut: kini() + 60000)]);
      jadwal = [audit(gagal: true)];
      await bangunkan(t);
      expect([p.hp.kabarTampil['otomasi:j_1']!['judul'], p.hp.kabarTampil['otomasi:j_1']!['isi']], ['Tes malam', 'Gagal, kode 1: 3 vulnerabilities']);
      final n = p.hp.kabarSemua.length;
      await bangunkan(t);
      expect(p.hp.kabarSemua.length, n);
      expect(await p.app.pengabar.aksi({'chat': 'otomasi:j_1'}), isNull);
      expect(p.app.pintasan.value, 'ingat:${p.server.id}|jadwal:j_1');
      await usai(t);
      // Yang sudah terlihat selagi app dibuka tidak dikabarkan lagi, dan `perlu` hanya menyebut yang gagal.
      await siapJadwal(t, [audit(gagal: true)]);
      expect(p.hp.kabarSemua, isEmpty);
      await usai(t);
      await siapJadwal(t, [satu(berikut: kini() + 60000)], setelan: {'kabar': 'perlu'});
      jadwal = [audit(gagal: false)];
      await bangunkan(t);
      expect(p.hp.kabarSemua, isEmpty);
      await usai(t);
    });

    testWidgets('server tidak menjawab: dicoba lagi lebih jarang', (t) async {
      await siapJadwal(t, [satu(berikut: kini() + 60000)]);
      p.hub.fase(FaseSambung.menyambung);
      p.app.pengabar.periksaJadwal().ignore();
      await t.pump(const Duration(seconds: 40));
      await t.pump(const Duration(seconds: 1));
      expect(p.hp.periksa.last, kini() + 30 * 60000);
      expect(p.hp.usaiPeriksa, 1);
      await usai(t);
    });
  });
}
