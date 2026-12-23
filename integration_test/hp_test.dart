// Jalan di Android sungguhan (emulator): kunci di Keystore, sshd asli di komputer, mode pesawat, dan layar mati.
// ci/pembantu.py di komputer memasang kunci, menyalakan mode pesawat, dan mematikan layar saat diminta.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:tahap0/kunci.dart';
import 'package:tahap0/main.dart';
import 'package:tahap0/sambungan.dart';
import 'package:tahap0/uji.dart';

const menit = int.fromEnvironment('MENIT', defaultValue: 3);

Future<String> minta(String apa) async {
  final s = await Socket.connect('10.0.2.2', 8099, timeout: const Duration(seconds: 10));
  s.write('$apa\n');
  final jawab = await utf8.decodeStream(s);
  s.destroy();
  return jawab;
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('kunci chip, mode pesawat, dan layar mati', (t) async {
    Future<void> tunggu(String apa, bool Function() ya, Duration batas) async {
      final w = Stopwatch()..start();
      while (!ya()) {
        if (w.elapsed > batas) fail('Tidak terjadi: $apa');
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
    }

    final u = Uji(lama: const Duration(minutes: menit), maks: const Duration(minutes: menit));
    await t.pumpWidget(AppUji(uji: u));
    await u.buka();
    expect(u.galatHp, isNull);
    final jawab = await minta('pasang ${base64.encode(utf8.encode(perintahPasang(u.titik!, DateTime.now())))}');
    final s = Server.dariTempelan(jawab);
    expect(s, isNotNull, reason: jawab);
    u.pakaiServer(Server(alamat: '10.0.2.2', port: s!.port, akun: s.akun, sidik: s.sidik));
    u.sambungkan();
    await tunggu('tersambung', () => u.sambungan!.keadaan == Keadaan.tersambung, const Duration(seconds: 30));

    await u.mulaiPesawat();
    await tunggu('pembanding', () => u.ulang.length >= targetUlang, const Duration(seconds: 60));
    for (var i = 1; i <= targetPesawat; i++) {
      await minta('pesawat');
      await tunggu('sambung ulang ke-$i', () => u.pesawat.length >= i, const Duration(seconds: 60));
      await Future<void>.delayed(const Duration(seconds: 1));
    }

    await minta('pasang charger');
    await Future<void>.delayed(const Duration(seconds: 2));
    await u.mulaiLatar();
    expect(u.latarJalan, isFalse, reason: 'charger masih terpasang');
    await minta('cabut charger');
    await Future<void>.delayed(const Duration(seconds: 2));
    await u.mulaiLatar();
    expect(u.latarJalan, isTrue);
    // Layar dinyalakan komputer 20 detik sebelum uji selesai. Kalau tidak, layanan latar berhenti saat layar masih mati,
    // Android membekukan app, dan `flutter test` kehilangan sambungannya sebelum hasil tercetak.
    await minta('layar mati ${menit * 60 - 20}');
    await tunggu('uji layar mati selesai', () => !u.latarJalan, const Duration(minutes: menit + 3));
    for (final b in u.hasil().split('\n')) {
      // ignore: avoid_print
      print('HASIL| $b');
    }
    final l = u.latar.values.single as Map<String, dynamic>;
    expect(l['selesai'], isTrue);
    expect(l['dicolok'], isFalse);
    expect(l['putus'], 0);
    expect(l['celah'] as int, lessThan(30000));
    expect(l['doze'] as int, greaterThan(menit * 3));
    expect(l['layarMati'] as int, greaterThan(menit * 3));
    u.putuskan();
  }, timeout: const Timeout(Duration(minutes: menit + 12)));
}
