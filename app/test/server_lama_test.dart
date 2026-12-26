// App ini melawan griphub yang lebih lama di server: yang dulu jalan tetap jalan, dan yang baru menjelaskan kenapa belum bisa.
// Jalankan dengan GRIPHUB_LAMA=<folder repo versi lama yang sudah berisi node_modules>.
@Timeout(Duration(minutes: 2))
library;

import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/protokol/kode.dart';

import 'alat/foto.dart';
import 'alat/hp_uji.dart';
import 'alat/panggung.dart';
import 'kerja_test.dart' show berkasUji;

final String? lama = Platform.environment['GRIPHUB_LAMA'];

void main() {
  final lewati = tanpaPanggung ?? (lama == null ? 'butuh GRIPHUB_LAMA' : null);
  if (lewati != null) return test('server lama', () {}, skip: lewati);
  late Panggung p;
  late KunciUji kunci;
  late HpUji hp;
  setUpAll(() async {
    p = await Panggung.buka(const {}, '$lama/test/fixtures/panggung-app.ts');
    kunci = KunciUji.buat();
    hp = await HpUji.buat(p, kunci);
    await hp.tersambung();
  });
  tearDownAll(() async {
    await hp.tutup();
    await p.tutup();
    kunci.buang();
  });

  test('chat, izin, tinjauan, ganti nama, dan hapus tetap jalan', () async {
    expect(hp.s.bisa.intersection(const {'bypass', 'shell', 'read', 'info', 'export', 'agent', 'undo.file', 'mark', 'find', 'file'}), isEmpty, reason: 'ini memang server lama');
    await p.naskah([
      ('buat berkas', [
        {'tool': {'name': 'write', 'arguments': {'path': 'baru.txt', 'content': 'halo\n'}}},
        {'tool': {'name': 'bash', 'arguments': {'command': 'node -e 1'}}},
        {'text': 'Selesai.'},
      ]),
    ]);
    final r = await hp.baru('buat berkas baru');
    final q = await r.ditanya('permission');
    await r.jawab(q, q.kartu.pilihan.firstWhere((x) => x.utama));
    await r.selesai();
    expect(r.terakhir, 'Selesai.');
    expect('${await hp.s.minta('diff', {'chat': r.chat})}', contains('baru.txt'));
    await hp.s.minta('chat.name', {'chat': r.chat, 'name': 'Nama baru'});
    await sampai('namanya berganti', () => r.baris?.judul == 'Nama baru');
    r.tulisan.text = 'lanjut';
    await r.kirim();
    await r.selesai(ke: 2);
    expect(r.galat, isNull);
    await r.muatUlang();
    expect([...r.tetap, ...r.hidup].whereType<BarangPesan>().map((b) => b.teks), ['buat berkas baru', 'lanjut']);
    await hp.s.minta('chat.delete', {'chat': r.chat});
    await sampai('hilang dari daftar', () => !hp.s.baris.containsKey(r.chat));
  });

  test('gambar tetap terkirim; berkas dan ! ditolak dengan alasan, dan tulisannya tidak hilang', () async {
    final r = await hp.baru('halo');
    await r.selesai();
    r
      ..foto = [fotoUji(40, 30)]
      ..tulisan.text = 'lihat gambar';
    await r.kirim();
    await r.selesai(ke: 2);
    expect(r.galat, isNull);
    r
      ..foto = [berkasUji('a.log', 'x'.codeUnits)]
      ..tulisan.text = 'periksa ini';
    await r.kirim();
    await sampai('ditolak', () => r.galat != null);
    expect(r.galat!.teks, contains('griphub update'));
    r.tutupGalat();
    await r.shell('!ls');
    expect(hp.kabar.last, contains('griphub update'));
  });

  test('permintaan yang tidak dikenal server tidak memutus sambungan', () async {
    final r = await hp.baru('halo lagi');
    await r.selesai();
    for (final (t, m) in [('chat.info', <String, Object?>{}), ('file.read', {'path': 'x'}), ('test', <String, Object?>{}), ('files', {'q': 'x'}), ('skills', <String, Object?>{}), ('mcp', <String, Object?>{}), ('chat.export', <String, Object?>{})]) {
      await expectLater(hp.s.minta(t, {'chat': r.chat, ...m}).timeout(const Duration(seconds: 5)), throwsA(isA<GalatServer>()), reason: t);
    }
    expect(hp.s.tersambung, isTrue);
  });
}
