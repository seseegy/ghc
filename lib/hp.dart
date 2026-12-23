/// Bagian yang hanya bisa dikerjakan Android: kunci di chip, layanan latar, jaringan, memori.
library;

import 'package:flutter/services.dart';

class Hp {
  static const _c = MethodChannel('uji');
  static const _jaringan = EventChannel('uji/jaringan');

  /// Kunci publik 65 byte dan tempatnya (`StrongBox`, `TEE`, `perangkat lunak`).
  static Future<({Uint8List titik, String tempat})> kunci() async {
    final m = (await _c.invokeMapMethod<String, Object>('kunci'))!;
    return (titik: m['titik']! as Uint8List, tempat: m['tempat']! as String);
  }

  static Future<Uint8List> tandaTangan(Uint8List data) async => (await _c.invokeMethod<Uint8List>('tandaTangan', data))!;

  /// Lama satu tanda tangan di tiap tempat yang ada, milidetik.
  static Future<Map<String, int>> ukurTanda() async => (await _c.invokeMapMethod<String, int>('ukurTanda'))!;

  static Future<Map<String, Object?>> info() async => (await _c.invokeMapMethod<String, Object?>('info'))!;
  static Future<int> memoriMb() async => (await _c.invokeMethod<int>('memori'))!;
  static Future<int?> lamaBuka() => _c.invokeMethod<int>('lamaBuka');
  static Future<String?> sebabMati() => _c.invokeMethod<String>('sebabMati');
  static Future<void> izinNotifikasi() => _c.invokeMethod('izinNotifikasi');
  static Future<void> layanan(String teks) => _c.invokeMethod('layanan', teks);
  static Future<void> layananBerhenti() => _c.invokeMethod('layananBerhenti');
  static Future<void> setelanBaterai() => _c.invokeMethod('setelanBaterai');

  /// Jenis jaringan yang dipakai sekarang (`Wi-Fi`, `data seluler`, `lainnya`), atau null saat tidak ada.
  static Stream<({String? jenis, String? id, bool siap})> jaringan() => _jaringan.receiveBroadcastStream().map((e) {
        final m = e as Map;
        return (jenis: m['jenis'] as String?, id: m['id'] as String?, siap: m['siap'] == true);
      });
}
