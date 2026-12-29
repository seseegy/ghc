import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/rupa/nempel_ikon.dart';

const _res = 'android/app/src/main/res';

String _angka(double n) => n == n.roundToDouble() ? '${n.round()}' : '$n';
String _kotak(({String huruf, double x, double y, double lebar}) d) => 'M${_angka(d.x)},${_angka(d.y)}h${_angka(d.lebar)}v5h-${_angka(d.lebar)}z';

String _gambar(List<(int, String)> lapis, {bool tengah = false}) => [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<!-- Nempel, dari rupaIkon di lib/rupa/nempel_ikon.dart. -->',
      if (tengah) ...[
        '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="72" android:viewportHeight="72">',
        '  <group android:translateX="-18" android:translateY="-18">',
      ] else
        '<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">',
      for (final (w, p) in lapis) '    <path android:fillColor="#${(w & 0xFFFFFF).toRadixString(16).toUpperCase().padLeft(6, '0')}" android:pathData="$p"/>',
      if (tengah) '  </group>',
      '</vector>',
      '',
    ].join('\n');

Map<String, String> _berkas() {
  final o = <String, String>{};
  for (final n in rupaIkon.keys) {
    final akhir = n == 'semangat' ? '' : '_$n';
    final warna = <int, StringBuffer>{}, satu = StringBuffer();
    for (final d in deretIkon(n)) {
      (warna[warnaIkon(d.huruf)] ??= StringBuffer()).write(_kotak(d));
      if (!'WP'.contains(d.huruf)) satu.write(_kotak(d));
    }
    o['drawable/ic_depan$akhir.xml'] = _gambar([for (final e in warna.entries) (e.key, '${e.value}')]);
    o['drawable/ic_satu_warna$akhir.xml'] = _gambar([(0xFFFFFFFF, '$satu')]);
    // Android 7 belum mengenal ikon berlapis: gambar utuh dengan latar bersudut bulat, bagian tengah yang selalu tampil saja.
    if (akhir.isNotEmpty) {
      o['mipmap-anydpi/ic_launcher$akhir.xml'] = _gambar([(0xFF1D1938, 'M30,18h48a12,12 0 0 1 12,12v48a12,12 0 0 1 -12,12h-48a12,12 0 0 1 -12,-12v-48a12,12 0 0 1 12,-12z'), for (final e in warna.entries) (e.key, '${e.value}')], tengah: true);
    }
    o['mipmap-anydpi-v26/ic_launcher$akhir.xml'] = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
      '    <background android:drawable="@color/ikon"/>',
      '    <foreground android:drawable="@drawable/ic_depan$akhir"/>',
      '    <monochrome android:drawable="@drawable/ic_satu_warna$akhir"/>',
      '</adaptive-icon>',
      '',
    ].join('\n');
  }
  return o;
}

void main() {
  test('gambar ikon di Android sama dengan data pikselnya', () {
    for (final MapEntry(key: b, value: isi) in _berkas().entries) {
      final f = File('$_res/$b');
      if (const bool.fromEnvironment('TULIS')) {
        f
          ..createSync(recursive: true)
          ..writeAsStringSync(isi);
      }
      expect(f.existsSync() ? f.readAsStringSync() : '', isi, reason: b);
    }
  });

  test('setiap rupa muat di lingkaran yang selalu tampil di peluncur mana pun', () {
    for (final n in rupaIkon.keys) {
      for (final d in deretIkon(n)) {
        for (final (x, y) in [(d.x, d.y), (d.x + d.lebar, d.y), (d.x, d.y + 5), (d.x + d.lebar, d.y + 5)]) {
          expect((x - 54) * (x - 54) + (y - 54) * (y - 54), lessThan(34 * 34), reason: '$n $x,$y');
        }
      }
    }
  });
}
