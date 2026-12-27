// Kesalahan app sendiri: dicatat di HP, tidak mengosongkan layar, dan isi pesan tidak ikut tercatat.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart';
import 'package:griphub_code/bagian/kode.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/laporan.dart';
import 'package:griphub_code/layar/pengaturan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

void main() {
  final kini = DateTime(2026, 12, 24, 15);

  test('sepuluh yang terbaru, yang sama berturut-turut sekali, dan isi JSON tidak ikut', () {
    var l = <String>[];
    for (var i = 0; i < 14; i++) {
      l = tambahLaporan(l, StateError('ke-$i'), null, 'app', kini);
      l = tambahLaporan(l, StateError('ke-$i'), null, 'app', kini);
    }
    expect(l, hasLength(10));
    expect(l.last, contains('ke-13'));
    final j = tambahLaporan(const [], const FormatException('Unexpected character', '{"text":"rahasia"'), StackTrace.fromString('#0 a\n#1 b'), 'app', kini).single;
    expect(j, isNot(contains('rahasia')));
    expect(j, contains('#1 b'));
  });

  testWidgets('barang yang gagal digambar tampil polos, yang lain tetap ada, dan catatannya bisa dibuka', (t) async {
    final p = Panggung()..pesan(beranda);
    Widget satu(Barang b) => GambarBarang(b, sebelum: null, sesudah: null, aksi: const AksiChat(), samping: (_) => Samping(), buka: const {});
    // Kabar ringkas tanpa jumlah token tidak mungkin dari server, dan sengaja dipakai di sini.
    await pasang(t, p, Column(children: [satu(const BarangKabar('a', 'compact', teks: 'Chat diringkas')), satu(const BarangPesan('b', 'Halo'))]));
    expect(t.takeException(), isNull);
    expect(find.text('Chat diringkas'), findsOneWidget);
    expect(find.text('Halo'), findsOneWidget);
    await t.pump();
    expect(p.app.laporan, hasLength(1));
    await bongkar(t);
    await pasang(t, p, LayarPengaturan(server: p.server, kini: kiniUji));
    await t.scrollUntilVisible(find.text('Catatan galat'), 200, scrollable: find.byType(Scrollable).first);
    await t.drag(find.byType(Scrollable).first, const Offset(0, -140));
    await t.pumpAndSettle();
    await t.tap(find.text('Catatan galat'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 400));
    expect(find.textContaining('chat: '), findsOneWidget);
    await t.tap(find.text('Hapus'));
    await t.pump(const Duration(milliseconds: 400));
    expect(p.app.laporan, isEmpty);
    await bongkar(t);
  });
}
