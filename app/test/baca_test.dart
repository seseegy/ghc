// Pemisah hari dan yang baru, lompat ke pesan sendiri, detail langkah, kartu tempelan, dan memilih banyak chat.
library;

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/daftar.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/reduksi.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/pilih_teks.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/keadaan/server.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart' as isi;
import 'alat/isi.dart' show chatA, chatB;
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<void> tekan(WidgetTester t, String s) async {
  await t.ensureVisible(find.text(s).last);
  await t.pump();
  await t.tap(find.text(s).last);
  await maju(t);
}

final awal = DateTime(2026, 12, 20, 9).millisecondsSinceEpoch;
const jam = 3600 * 1000;
int nomor = 0;
String? induk;
Entri entri(int waktu, List<Isi> v) {
  final e = 'e${'${nomor++}'.padLeft(7, '0')}';
  final x = Entri({'t': 'entry', 'chat': chatA, 'e': e, 'up': induk, 'at': waktu, 'v': v});
  induk = e;
  return x;
}

/// Satu giliran utuh: pesan, [n] langkah, jawaban, ringkasannya.
List<Entri> giliran(int waktu, String pesan, {int n = 3, bool usai = true, bool pikir = false}) => [
      entri(waktu, [{'k': 'user', 'text': pesan}]),
      for (var i = 0; i < n; i++) ...[
        entri(waktu + i * 10 + 1, [if (pikir) {'k': 'thought', 'text': 'Pikiran $i', 'ms': 2000}, {'k': 'call', 'call': 'c$nomor', 'title': 'npm run langkah-$i', 'tool': 'bash'}]),
        entri(waktu + i * 10 + 2, [{'k': 'result', 'call': 'c${nomor - 1}', 'ok': true}]),
      ],
      entri(waktu + 900, [{'k': 'text', 'md': 'Jawaban untuk $pesan'}]),
      if (usai) entri(waktu + 1000, [{'k': 'turn', 'ms': 1000, 'at': waktu + 1000, 'models': ['m'], 'auto': true, 'requests': 1, 'tokens': 90, 'credits': 1, 'agents': 0, 'settled': true, 'aborted': false, 'changed': false}]),
    ];

KeadaanChat isiChat(List<Entri> e) => KeadaanChat(chatA)..entri = e;
List<String> bentuk(Iterable<Barang> l) => [
      for (final b in l)
        switch (b) {
          BarangPesan() => 'pesan:${b.teks}',
          BarangTanda() => b.hari == null ? 'baru' : 'hari:${DateTime.fromMillisecondsSinceEpoch(b.hari!).day}',
          BarangLipat() => 'lipat:${b.jumlah}',
          BarangLangkah() => b.jumlah > 1 ? 'baca:${b.jumlah}' : 'langkah',
          BarangPikiran() => 'pikir',
          BarangBlok() || BarangKode() => 'tulisan',
          BarangKabar() => 'kabar',
          BarangHasil() => 'hasil',
        },
    ];

Isi soal(String s) => {'text': s, 'selection': s.length};

void main() {
  setUp(() {
    nomor = 0;
    induk = null;
  });

  group('pemisah', () {
    test('hari berganti di antara dua giliran, bukan di dalamnya', () {
      final s = Susunan();
      final k = isiChat([...giliran(awal, 'a'), ...giliran(awal + 2 * jam, 'b'), ...giliran(awal + 24 * jam, 'c')]);
      expect(bentuk(s.susun(k)), ['pesan:a', 'lipat:3', 'tulisan', 'hasil', 'pesan:b', 'lipat:3', 'tulisan', 'hasil', 'hari:21', 'pesan:c', 'lipat:3', 'tulisan', 'hasil']);
    });

    test('yang belum dilihat: sebelum giliran baru, atau di bawah pesanmu kalau tinggal jawabannya', () {
      final e = [...giliran(awal, 'a'), ...giliran(awal + jam, 'b'), ...giliran(awal + 2 * jam, 'c')];
      List<String> dari(int lihat, [int sampai = 1 << 50]) => bentuk((Susunan()..baru = (lihat, sampai)).susun(isiChat(e)));
      expect(dari(awal + 1000).indexOf('baru'), 4);
      expect(dari(awal + jam).sublist(4, 7), ['pesan:b', 'baru', 'lipat:3']);
      expect(dari(awal + 2 * jam + 1000), isNot(contains('baru')));
      // Yang tiba setelah chatnya dibuka tidak dianggap terlewat.
      expect(dari(awal + jam + 1000, awal + jam + 2000), isNot(contains('baru')));
      expect(dari(0).where((x) => x == 'baru').length, 1);
    });

    test('penandanya tetap satu saat disusun ulang dari simpanan', () {
      final e = [...giliran(awal, 'a'), ...giliran(awal + jam, 'b'), ...giliran(awal + 2 * jam, 'c')];
      final s = Susunan()..baru = (awal + jam, 1 << 50);
      final satu = bentuk(s.susun(isiChat(e)));
      expect(bentuk(s.susun(isiChat(e))), satu);
      s.baru = null;
      expect(bentuk(s.susun(isiChat(e))), isNot(contains('baru')));
    });
  });

  group('detail langkah', () {
    test('ringkas, sedang, dan lengkap', () {
      List<String> cara(String x, List<Entri> e) => bentuk((Susunan()..rincian = x).susun(isiChat(e)));
      final usai = giliran(awal, 'a', n: 2, pikir: true);
      expect(cara('sedang', usai), ['pesan:a', 'lipat:2', 'tulisan', 'hasil']);
      expect(cara('ringkas', usai), ['pesan:a', 'lipat:2', 'tulisan', 'hasil']);
      expect(cara('lengkap', usai), ['pesan:a', 'pikir', 'langkah', 'pikir', 'langkah', 'tulisan', 'hasil']);
      final satu = giliran(awal, 'a', n: 1);
      expect(cara('sedang', satu), ['pesan:a', 'langkah', 'tulisan', 'hasil']);
      expect(cara('ringkas', satu), ['pesan:a', 'lipat:1', 'tulisan', 'hasil']);
    });

    test('ringkas selagi bekerja: yang sedang dikerjakan tetap tampil', () {
      final e = [...giliran(awal, 'a', n: 3, usai: false)]..removeLast();
      e.add(entri(awal + 500, [{'k': 'call', 'call': 'z', 'title': 'npm test', 'tool': 'bash'}]));
      final k = isiChat(e)..terapkan({'t': 'state', 'chat': chatA, 'phase': 'tools'});
      expect(bentuk((Susunan()..rincian = 'ringkas').susun(k)), ['pesan:a', 'lipat:3', 'langkah']);
      expect(bentuk(Susunan().susun(k)), ['pesan:a', 'langkah', 'langkah', 'langkah', 'langkah']);
    });

    test('berganti pilihan langsung menyusun ulang giliran lama', () {
      final k = isiChat([...giliran(awal, 'a'), ...giliran(awal + jam, 'b')]), s = Susunan();
      expect(bentuk(s.susun(k)).where((x) => x == 'langkah'), isEmpty);
      s.rincian = 'lengkap';
      expect(bentuk(s.susun(k)).where((x) => x == 'langkah').length, 6);
    });
  });

  Future<RuangChat> buka(WidgetTester t, List<Entri> e, {int? lihat, Map<String, String> setelan = const {}}) async {
    p = Panggung(setelan: setelan)..pesan(isi.beranda);
    final r = p.server.buka(chatA);
    if (lihat != null) p.server.terlihat[chatA] = lihat;
    r.k.entri = e;
    p.hub.jawab = (m) => const {'chat.open', 'chat.close', 'prompt', 'chat.archive', 'chat.delete'}.contains(m['t']) ? <String, Object?>{} : null;
    await pasang(t, p, LayarChat(ruang: r));
    return r;
  }

  testWidgets('58-hari-dan-baru', (t) async {
    final kini = kiniUji.subtract(const Duration(minutes: 5)).millisecondsSinceEpoch;
    final r = await buka(t, [...giliran(kini - 30 * jam, 'Rapikan modul bayar'), ...giliran(kini, 'Sekarang tesnya')], lihat: kini - 29 * jam);
    expect(find.text(t0.baruSejak), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/58-hari-dan-baru.png'));
    // Mengirim pesan berarti yang di atasnya sudah dibaca.
    r.tulisan.text = 'lanjut';
    await r.kirim();
    await maju(t);
    expect(find.text(t0.baruSejak), findsNothing);
    await bongkar(t);
    expect(p.server.terlihat[chatA], kini + 1000);
  });

  testWidgets('app ditinggalkan dan kembali: yang tiba di antaranya ditandai baru', (t) async {
    final kini = kiniUji.millisecondsSinceEpoch;
    final r = await buka(t, giliran(kini - jam, 'a'));
    expect(find.text(t0.baruSejak), findsNothing);
    p.server.istirahat = true;
    expect(kirim('chat.close').length, 1);
    r.k.entri = [...r.k.entri, ...giliran(kini - 60000, 'b')];
    p.server.istirahat = false;
    await maju(t);
    expect(find.text(t0.baruSejak), findsOneWidget);
    await bongkar(t);
  });

  testWidgets('melompat ke pesan sendiri satu demi satu', (t) async {
    final e = [for (var i = 0; i < 12; i++) ...giliran(awal + i * 60000, 'pesan-$i', n: 1)];
    final r = await buka(t, e);
    final d = t.state<DaftarChatState>(find.byType(DaftarChat));
    double y(String s) => t.getBottomLeft(find.text(s)).dy;
    d.kePesanLalu();
    await maju(t);
    final terlihat = [for (var i = 0; i < 12; i++) if (find.text('pesan-$i').evaluate().isNotEmpty && y('pesan-$i') > 100 && y('pesan-$i') < 260) i];
    expect(terlihat, isNotEmpty);
    final n = terlihat.first;
    for (var i = 1; i <= 3; i++) {
      d.kePesanLalu();
      await maju(t);
      expect(y('pesan-${n - i}'), inInclusiveRange(120, 260), reason: 'lompatan ke-$i');
    }
    expect(find.bySemanticsLabel(t0.kePesanLalu), findsOneWidget);
    for (var i = 0; i < 14; i++) {
      d.kePesanLalu();
      await maju(t);
    }
    expect(find.text('pesan-0'), findsOneWidget);
    d.keBawah();
    await maju(t);
    expect(d.ikut, isTrue);
    expect(r.dilihat, isTrue);
    await bongkar(t);
  });

  testWidgets('jam pesan ada di menu tekan lama', (t) async {
    final kemarin = kiniUji.subtract(const Duration(days: 1));
    await buka(t, giliran(DateTime(kemarin.year, kemarin.month, kemarin.day, 9, 5).millisecondsSinceEpoch, 'halo'));
    await t.longPress(find.text('halo'));
    await maju(t);
    expect(find.text('${t0.aPesanmu} · kemarin, 09.05'), findsOneWidget);
    await bongkar(t);
  });

  group('tempelan', () {
    final log = [for (var i = 0; i < 120; i++) 'baris log ke-$i dengan isi yang cukup panjang'].join('\n');
    Future<void> tempel(WidgetTester t, String x) async {
      t.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (m) async => m.method == 'Clipboard.getData' ? {'text': x} : (m.method == 'Clipboard.hasStrings' ? {'value': true} : null));
      final s = t.state<EditableTextState>(find.byType(EditableText));
      s.widget.focusNode.requestFocus();
      await t.pump();
      await s.pasteText(SelectionChangedCause.toolbar);
      await maju(t);
    }

    testWidgets('59-tempelan', (t) async {
      final r = await buka(t, giliran(awal, 'a'));
      r.tulisan.value = const TextEditingValue(text: 'Kenapa gagal?', selection: TextSelection.collapsed(offset: 13));
      await t.pump();
      await tempel(t, log);
      expect((r.tulisan.text, r.tempelan.length), ('Kenapa gagal?', 1));
      expect(find.text(t0.tempelan(120)), findsOneWidget);
      r.fokus.unfocus();
      await maju(t, 700);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/59-tempelan.png'));
      await t.tap(find.text(t0.tempelan(120)));
      await maju(t);
      await tekan(t, t0.lihatIsi);
      expect(t.widget<LayarPilihTeks>(find.byType(LayarPilihTeks)).teks, log);
      await t.tap(find.bySemanticsLabel(t0.kembali).last);
      await maju(t);
      await t.tap(find.bySemanticsLabel(t0.kirim));
      await maju(t);
      expect(kirim('prompt').single['text'], 'Kenapa gagal?\n\n$log');
      expect(r.tempelan, isEmpty);
      await bongkar(t);
    });

    testWidgets('yang pendek masuk kolom, kartunya bisa dikembalikan atau dihapus, dan bisa dikirim sendirian', (t) async {
      final r = await buka(t, giliran(awal, 'a'));
      await tempel(t, 'pendek');
      expect((r.tulisan.text, r.tempelan.length), ('pendek', 0));
      r.tulisan.clear();
      await tempel(t, log);
      await t.tap(find.text(t0.tempelan(120)));
      await maju(t);
      await tekan(t, t0.tempelanKolom);
      expect((r.tulisan.text, r.tempelan.length), (log, 0));
      r.tulisan.clear();
      await tempel(t, log);
      await t.tap(find.bySemanticsLabel(t0.hapusBerkas(t0.tempelan(120))));
      await maju(t);
      expect(r.tempelan, isEmpty);
      await tempel(t, log);
      await t.tap(find.bySemanticsLabel(t0.kirim));
      await maju(t);
      expect(kirim('prompt').single['text'], log);
      await bongkar(t);
    });
  });

  group('memilih banyak chat', () {
    Future<void> beranda(WidgetTester t) async {
      p = Panggung()..pesan(isi.beranda);
      p.hub.jawab = (m) => const {'chat.archive', 'chat.delete'}.contains(m['t']) ? <String, Object?>{} : null;
      await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    }

    List<BarisChat> selesai() => p.server.kelompok(const {'done', 'cut'}).toList();

    testWidgets('60-pilih-banyak', (t) async {
      await beranda(t);
      final s = selesai();
      expect(s.length, greaterThanOrEqualTo(2));
      await t.longPress(find.text(s[0].judul));
      await maju(t);
      await tekan(t, t0.pilihBeberapa);
      expect(find.text(t0.dipilih(1)), findsOneWidget);
      await tekan(t, s[1].judul);
      expect(find.text(t0.dipilih(2)), findsOneWidget);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/60-pilih-banyak.png'));
      await tekan(t, t0.arsipkan);
      expect({for (final m in kirim('chat.archive')) m['chat']}, {s[0].chat, s[1].chat});
      expect(find.text(t0.dipilih(2)), findsNothing, reason: 'kembali ke daftar biasa');
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });

    testWidgets('hapus ditanya dulu, dan yang gagal tetap tercentang', (t) async {
      await beranda(t);
      final s = selesai();
      p.hub.jawab = (m) {
        if (m['t'] != 'chat.delete') return null;
        if (m['chat'] == s[1].chat) throw const Terputus();
        return <String, Object?>{};
      };
      await t.longPress(find.text(s[0].judul));
      await maju(t);
      await tekan(t, t0.pilihBeberapa);
      await tekan(t, s[1].judul);
      await tekan(t, t0.hapus);
      expect(kirim('chat.delete'), isEmpty);
      await tekan(t, t0.hapus);
      await maju(t);
      expect(kirim('chat.delete').length, 2);
      expect(find.text(t0.dipilih(1)), findsOneWidget);
      // Tombol kembali HP keluar dari memilih, bukan dari app.
      await t.binding.handlePopRoute();
      await maju(t);
      expect(find.text(t0.dipilih(1)), findsNothing);
      await t.pump(const Duration(seconds: 5));
      await bongkar(t);
    });
  });

  test('chatB dikenal', () => expect(chatB, isNot(chatA)));
}
