/// Sidik kartu dan hitungan pairing, pasangan dari `sidik.ts` dan `pasangan.ts`.
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';

import 'kata.dart';
import 'pesan.dart';

String teksKartu(Kartu k) {
  String tanda(Object? nyala, String huruf) => nyala == true ? huruf : '';
  final j = k.j;
  return [
    ['title', j['title'], j['tone'] ?? ''],
    for (final l in k.isi)
      for (final n in kolomBarisKartu)
        if (l[n] != null) [n, l[n]],
    for (final f in k.fakta) ['fact', f[0], f[1], f.length > 2 ? f[2] : ''],
    for (final o in k.pilihan)
      [
        'option', o.id, o.label, o.rincian ?? '', //
        tanda(o.j['main'], 'm') + tanda(o.j['hold'], 'h') + tanda(o.j['unlock'], 'u') + tanda(o.j['stop'], 's'),
        o.catatan?.judul ?? '', o.catatan?.teks ?? '',
      ],
  ].map((x) => x.join('\x1f')).join('\x1e');
}

/// Dihitung dari kartu yang benar-benar digambar dan dikirim bersama jawabannya.
String sidikKartu(Kartu k) => sha256.convert(utf8.encode(teksKartu(k))).toString().substring(0, 16);

List<int> _sha(List<String> bagian) => sha256.convert(utf8.encode(bagian.join('\n'))).bytes;

String heksa(List<int> b) => [for (final x in b) x.toRadixString(16).padLeft(2, '0')].join();

/// Mengikat angka acak dan kunci publik HP sebelum angka acak server terlihat.
String ikatan(String acak, String kunci) => heksa(_sha(['griphub-ikat-1', acak, kunci]));

/// Empat kata dari 44 bit pertama. [host]: jenis dan sidik kunci server yang benar-benar dilihat saat menyambung.
List<String> empatKata({required String host, required String sekali, required String hp, required String acakHp, required String acakServer}) {
  final h = ByteData.sublistView(Uint8List.fromList(_sha(['griphub-kata-1', host, sekali, hp, acakHp, acakServer])));
  // 44 bit pertama: 32 dari kata pertama, 12 dari kata kedua.
  final bit = h.getUint32(0) * 4096 + (h.getUint32(4) >> 20);
  return [for (final geser in [33, 22, 11, 0]) kataPasangan[(bit >> geser) & 2047]];
}
