// Jalan di Android sungguhan (emulator): app yang sama dengan rilis, kunci di Keystore, dan server griphub di komputer.
// ci/pembantu.py menyalakan server itu, membuka tautan pairing, dan mengatur mode pesawat.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/main.dart';
import 'package:griphub_code/rupa/nempel.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:integration_test/integration_test.dart';

Future<Map<String, dynamic>> minta(String apa, [Map<String, Object?> m = const {}]) async {
  // Tepat setelah mode pesawat dimatikan, jaringannya bisa hilang sebentar lagi. Itu urusan uji ini, bukan app.
  late Socket s;
  for (final batas = DateTime.now().add(const Duration(seconds: 20));;) {
    try {
      s = await Socket.connect('10.0.2.2', 8099, timeout: const Duration(seconds: 5));
      break;
    } on SocketException {
      if (DateTime.now().isAfter(batas)) rethrow;
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
  }
  s.writeln(jsonEncode({'do': apa, ...m}));
  final jawab = jsonDecode(await utf8.decoder.bind(s).transform(const LineSplitter()).first) as Map<String, dynamic>;
  s.destroy();
  if (jawab['error'] != null) fail('$apa: ${jawab['error']}');
  return jawab;
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('pairing dari tautan, satu kerjaan sampai selesai, lalu 50 kali mode pesawat', (t) async {
    /// Layar terus digambar selama menunggu, seperti di tangan pengguna.
    Future<void> tunggu(String apa, FutureOr<bool> Function() ya, {int detik = 30}) async {
      final w = Stopwatch()..start();
      while (!await ya()) {
        if (w.elapsed.inSeconds > detik) {
          final teks = [for (final e in find.byType(Text).evaluate()) (e.widget as Text).data ?? (e.widget as Text).textSpan?.toPlainText()];
          fail('Tidak terjadi: $apa. Di layar: ${teks.join(' | ')}');
        }
        await t.pump(const Duration(milliseconds: 50));
      }
    }

    Future<void> tampil(String teks) => tunggu('tampil "$teks"', () => find.textContaining(teks, findRichText: true).evaluate().isNotEmpty);

    /// Letak [f] setelah dok dan papan ketik berhenti bergerak.
    Future<Offset> diam(Finder f) async {
      var letak = Offset.zero, sama = 0;
      await tunggu('letaknya diam: $f', () async {
        final kini = t.getCenter(f);
        sama = kini == letak ? sama + 1 : 0;
        letak = kini;
        await t.pump(const Duration(milliseconds: 100));
        return sama >= 4;
      });
      return letak;
    }

    Future<void> ketuk(String teks) async {
      await tampil(teks);
      await t.tapAt(await diam(find.textContaining(teks, findRichText: true).last));
      await t.pump(const Duration(milliseconds: 100));
    }

    // Kerja jalur utama per gambar. Jalur gambarnya tidak dicatat: emulator menggambar tanpa GPU.
    final bangun = <int>[];
    WidgetsBinding.instance.addTimingsCallback((x) => bangun.addAll([for (final g in x) g.buildDuration.inMicroseconds]));
    final semantik = t.ensureSemantics();
    final app = await siapkan();
    app
      ..tulis('bahasa', 'id')
      ..tulis('tema', 'gelap');
    await t.pumpWidget(AppGriphub(app));
    await tampil('Sambungkan server');

    // --- kamera: izin, gambar, dan kode QR yang dibuat HP ini ---
    await minta('izin', {'izin': 'android.permission.CAMERA'});
    final kamera = await app.hp.bukaKamera();
    expect(kamera, isNotNull);
    // ignore: avoid_print
    print('HASIL| kamera ${kamera!.lebar} x ${kamera.tinggi}, putar ${kamera.putar}');
    await app.hp.tutupKamera();
    final qr = await app.hp.qr('griphub-code://sambung?${'x' * 180}');
    expect(qr.length, qr.first.length);
    expect([for (var i = 0; i < 7; i++) qr[0][i]], everyElement(true));

    // --- pairing dari tautan, seperti dari Termux ---
    final link = (await minta('pair', {'address': '10.0.2.2'}))['link'] as String;
    await minta('tautan', {'link': link});
    await tampil('Empat kata ini harus sama');
    late List<String> kata;
    await tunggu('server menunggu jawaban', () async {
      final x = ((await minta('kabar'))['list'] as List).cast<Map<String, dynamic>>().where((k) => k['stage'] == 'ask').lastOrNull;
      if (x != null) kata = (x['words'] as List).cast();
      return x != null;
    });
    for (final k in kata) {
      await tampil(k);
    }
    await minta('approve', {'ok': true});
    await ketuk('Sama, sambungkan');
    await tunggu('tersambung', () => app.server?.tersambung ?? false);
    final s = app.server!;

    // --- satu kerjaan, dengan izin yang ditahan ---
    await minta('put', {'path': 'lama/a.txt', 'text': 'x'});
    await minta('scripts', {'list': [{'when': 'Hapus folder lama', 'steps': [{'tool': {'name': 'bash', 'arguments': {'command': 'rm -rf lama'}}}, {'text': 'Folder lama sudah dihapus.'}]}]});
    app.tulis('baru:folder', ((await minta('kabar'))['list'] as List).cast<Map<String, dynamic>>().first['project'] as String);
    await tampil('Mau mulai di folder mana');
    // enterText hanya diterima Flutter di mode debug.
    t.widget<EditableText>(find.byType(EditableText)).controller.text = 'Hapus folder lama';
    await t.pump(const Duration(milliseconds: 300));
    await t.tapAt(await diam(find.bySemanticsLabel('Kirim')));
    await tampil('Jalankan perintah ini?');
    // Papan ketik masih menutup saat kartunya naik, jadi tunggu tombolnya aktif dan letaknya diam.
    await tunggu('tombol tahan aktif', () => t.widget<TombolTahan>(find.byType(TombolTahan)).onTahan != null);
    final letak = await diam(find.byType(TombolTahan));
    final tahan = await t.startGesture(letak);
    for (var i = 0; i < 20; i++) {
      await t.pump(const Duration(milliseconds: 50));
    }
    await tahan.up();
    // ignore: avoid_print
    print('HASIL| tahan di $letak, layar ${t.view.physicalSize / t.view.devicePixelRatio}, menjawab ${s.ruang.values.map((r) => r.menjawab?.pilihan)}');
    await tunggu('izin terkirim', () async => (await minta('exists', {'path': 'lama'}))['ok'] == false);
    await tampil('Folder lama sudah dihapus.');
    await tunggu('selesai', () => s.baris.values.single.keadaan == 'done');

    // --- Nempel berubah bentuk: enam ketukan, masing-masing satu perpindahan penuh ---
    Future<List<int>> ukur(Future<void> Function() f) async {
      // Laporan waktunya datang berkelompok, paling lambat satu detik.
      await Future<void>.delayed(const Duration(milliseconds: 1200));
      final awal = bangun.length;
      await f();
      await Future<void>.delayed(const Duration(milliseconds: 1200));
      return bangun.sublist(awal)..sort();
    }

    final letakNempel = await diam(find.byType(Nempel));
    final bentuk = await ukur(() async {
      for (var i = 0; i < 6; i++) {
        await t.tapAt(letakNempel);
        for (var g = 0; g < 55; g++) {
          await t.pump(const Duration(milliseconds: 16));
        }
      }
    });
    expect(t.state<NempelState>(find.byType(Nempel)).pergantian, greaterThanOrEqualTo(6));
    expect(bentuk[bentuk.length ~/ 2], lessThan(8000));

    // --- mode pesawat ---
    final lama = <int>[];
    int? siap, ada;
    int jam() => DateTime.now().millisecondsSinceEpoch;
    final jaringan = app.hp.jaringan.listen((j) {
      ada = j.ada ? ada ?? jam() : null;
      siap = j.siap ? siap ?? jam() : null;
    });
    for (var i = 1; i <= 50; i++) {
      // Setelah mode pesawat dimatikan, Android masih bisa berganti jaringan sekali lagi. Putaran berikutnya menunggu itu
      // selesai, supaya yang diukur putusnya karena mode pesawat.
      var tenang = 0;
      await tunggu('tenang sebelum ke-$i', () async {
        await t.pump(const Duration(milliseconds: 100));
        tenang = s.tersambung ? tenang + 1 : 0;
        return tenang >= 20;
      }, detik: 60);
      await minta('pesawat', {'detik': 2});
      await tunggu('putus ke-$i', () => !s.tersambung);
      siap = ada = null;
      await tunggu('sambung lagi ke-$i', () => s.tersambung && siap != null, detik: 60);
      final kini = jam();
      lama.add(kini - siap!);
      // ignore: avoid_print
      print('HASIL| ke-$i: ${kini - siap!} ms sejak siap, ${kini - (ada ?? siap!)} ms sejak ada');
    }
    await jaringan.cancel();
    lama.sort();
    // ignore: avoid_print
    print('HASIL| mode pesawat 50 kali, sejak internet dinyatakan siap: tengah ${lama[25]} ms, p95 ${lama[47]} ms, paling lama ${lama.last} ms');
    bangun.sort();
    // ignore: avoid_print
    print('HASIL| ${bangun.length} gambar: tengah ${bangun[bangun.length ~/ 2] / 1000} ms, p99 ${bangun[bangun.length * 99 ~/ 100] / 1000} ms, di atas 8 ms ${bangun.where((x) => x > 8000).length}');
    // ignore: avoid_print
    print('HASIL| Nempel berubah bentuk, ${bentuk.length} gambar: tengah ${bentuk[bentuk.length ~/ 2] / 1000} ms, p99 ${bentuk[bentuk.length * 99 ~/ 100] / 1000} ms');
    expect(lama[25], lessThan(2000));

    // --- di belakang lebih dari 60 detik: diputus, lalu tersambung sendiri saat dibuka ---
    await minta('belakang', {'detik': 70});
    final w = Stopwatch()..start();
    while (w.elapsed < const Duration(seconds: 72)) {
      await Future<void>.delayed(const Duration(seconds: 1));
    }
    await tunggu('tersambung setelah dibuka lagi', () => s.fase == FaseSambung.tersambung, detik: 20);

    // --- dicabut dari server ---
    await minta('revoke', {'device': s.kenal.perangkat});
    await tampil('HP ini sudah dicabut');
    expect(await app.simpanan!.server(), isNull);
    semantik.dispose();
  }, timeout: const Timeout(Duration(minutes: 25)));
}
