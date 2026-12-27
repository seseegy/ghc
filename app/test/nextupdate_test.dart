import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/keadaan/pengingat.dart';
import 'package:griphub_code/keadaan/reduksi.dart';
import 'package:griphub_code/layar/aktivitas.dart';
import 'package:griphub_code/layar/bantuan.dart';
import 'package:griphub_code/rupa/rupa.dart';

import 'alat/panggung_layar.dart';

void main() {
  test('uraiPanduan & jangkarJudul memecah judul ## dengan benar', () {
    final bagian = uraiPanduan('# Judul\n\n## Menyambungkan\nHalo\n\n## Meninjau, undo, dan git\nIsi');
    expect(bagian.length, 2);
    expect(bagian[0].jangkar, 'menyambungkan');
    expect(bagian[0].isi, 'Halo');
    expect(bagian[1].jangkar, 'meninjau-undo-dan-git');
    expect(bagian[1].isi, 'Isi');
  });

  test('LaporanAktivitas membaca data server dan tingkat warna berbeda', () {
    final l = LaporanAktivitas.dari({
      'by': 'turns',
      'today': '2026-12-27',
      'total': 10,
      'thisWeek': 4,
      'weekDelta': 2,
      'custom': false,
      'days': [
        {'date': '2026-12-27', 'turns': 4, 'chats': 1, 'filesChanged': 2, 'commits': 1, 'credits': 1.5, 'ms': 1000, 'level': 3},
      ],
    });
    expect(l.total, 10);
    expect(l.days.single.tingkat, 3);
    expect(warnaTingkat(Warna.malam, 0), isNot(equals(warnaTingkat(Warna.malam, 4))));
  });

  test('evaluasiPengingat menjaga keamanan tanpa membocorkan isi kunci', () {
    final usulan = evaluasiPengingat(
      kini: DateTime.utc(2026, 12, 27, 18, 0), // 01:00 WIB
      id: true,
      menitSesiAktif: 95,
      menitSejakGiliranTerakhir: 5,
      jenisKunciBocoran: 'openai',
      berkasBelumCommit: 3,
      proyekTerakhir: 'ghc',
      hariKosong: 2,
      judulTerakhir: 'grafik aktivitas',
    );
    final jenis = usulan.map((u) => u.jenis).toSet();
    expect(jenis, containsAll(['rotasi_kunci', 'sesi_panjang', 'tengah_malam', 'belum_commit', 'lanjutkan']));
    expect(usulan.firstWhere((u) => u.jenis == 'rotasi_kunci').genting, isTrue);
    expect(usulan.firstWhere((u) => u.jenis == 'rotasi_kunci').kePeta(rahasia: true)['rahasia'], isTrue);
  });

  test('KeadaanChat menyimpan saran dan menghapusnya saat pesan pengguna masuk', () {
    final k = KeadaanChat('c1');
    k.terapkan({
      't': 'suggestions',
      'chat': 'c1',
      'items': [
        {'text': 'Jalankan tes', 'from': 'rule'},
        {'text': 'Ringkas perubahan', 'from': 'model'},
      ],
    });
    expect(k.saran.length, 2);
    expect(k.saran[1].from, 'model');
    k.terapkan({
      't': 'entry',
      'chat': 'c1',
      'e': 'e1',
      'up': null,
      'at': 1,
      'v': [
        {'k': 'user', 'text': 'Lanjut'},
      ],
    });
    expect(k.saran, isEmpty);
  });

  testWidgets('LayarBantuan tampil offline tanpa sambungan server', (t) async {
    final p = Panggung();
    await pasang(t, p, const LayarBantuan(teksAwal: '## Menyambungkan\nCara menyambungkan.'));
    expect(find.text('Menyambungkan'), findsWidgets);
    await t.tap(find.text('Menyambungkan').first);
    await t.pumpAndSettle();
    expect(find.textContaining('Cara menyambungkan.', findRichText: true), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('cip saran hanya mengisi kolom tulis dan tidak langsung mengirim', (t) async {
    final p = Panggung();
    final ctrl = TextEditingController();
    var terkirim = 0;
    await pasang(
      t,
      p,
      KolomTulis(
        isi: ctrl,
        petunjuk: 'Tulis',
        onKirim: () => terkirim++,
        saran: const [(text: 'Jalankan tes', from: 'model')],
      ),
    );
    expect(find.text('Jalankan tes'), findsOneWidget);
    expect(find.text('✦'), findsOneWidget);
    await t.tap(find.text('Jalankan tes'));
    await t.pump();
    expect(ctrl.text, 'Jalankan tes');
    expect(terkirim, 0);
    // Setelah kolom terisi, cip saran otomatis disembunyikan.
    expect(find.text('✦'), findsNothing);
    ctrl.dispose();
    await bongkar(t);
  });
}
