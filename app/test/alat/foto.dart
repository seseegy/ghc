/// Gambar PNG sungguhan di folder sementara, seperti yang dikembalikan pemilih gambar Android.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:griphub_code/data/simpanan.dart';

int _crc(List<int> d) {
  var c = 0xffffffff;
  for (final b in d) {
    c ^= b;
    for (var i = 0; i < 8; i++) {
      c = c.isOdd ? (c >> 1) ^ 0xedb88320 : c >> 1;
    }
  }
  return c ^ 0xffffffff;
}

List<int> _angka(int n) => (ByteData(4)..setUint32(0, n)).buffer.asUint8List();
List<int> _bagian(String jenis, List<int> isi) {
  final d = [...ascii.encode(jenis), ...isi];
  return [..._angka(isi.length), ...d, ..._angka(_crc(d))];
}

/// Tanpa [warna] isinya acak, jadi ukuran berkasnya mendekati lebar x tinggi x 3.
Foto fotoUji(int lebar, int tinggi, {int benih = 1, (int, int, int)? warna}) {
  final a = Random(benih), b = BytesBuilder();
  for (var y = 0; y < tinggi; y++) {
    b.addByte(0);
    for (var x = 0; x < lebar; x++) {
      b.add(warna == null ? [a.nextInt(256), a.nextInt(256), a.nextInt(256)] : [warna.$1, warna.$2, (warna.$3 + y * 90 ~/ tinggi) % 256]);
    }
  }
  final isi = [137, 80, 78, 71, 13, 10, 26, 10, ..._bagian('IHDR', [..._angka(lebar), ..._angka(tinggi), 8, 2, 0, 0, 0]), ..._bagian('IDAT', zlib.encode(b.takeBytes())), ..._bagian('IEND', const [])];
  final sha = sha256.convert(isi).toString();
  final f = File('${Directory.systemTemp.createTempSync('foto-').path}/$sha')..writeAsBytesSync(isi);
  return Foto(sha: sha, mime: 'image/png', ukuran: isi.length, jalur: f.path);
}
