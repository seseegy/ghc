// Subagent yang bertahan: daftar menurut keadaannya, pesan di tengah kerja, tugas susulan, yang terputus, dan laporannya.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/latar.dart';
import 'package:griphub_code/layar/subagent.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
const kuasa = ['agent', 'log', 'read', 'agent.send'];

Isi satu(String keadaan, {List<Isi> tambahan = const [], String laporan = '', bool nomor = true}) => {
      'id': 'a1', 'title': 'Tulis tes ekspor', 'profile': 'read', 'state': keadaan, 'model': 'gpt-5.6-luna', 'ms': 180000, 'credits': 0.4, 'calls': 3,
      if (nomor) 'no': 1,
      'task': 'Periksa eksporCsv, termasuk tanggal dan koma di nama barang.',
      'report': laporan,
      'steps': [
        {'title': 'Membaca src/ekspor.ts', 'tool': 'read', 'state': 'done', 'side': '120 baris'},
        {'title': 'Menjalankan npm test', 'tool': 'bash', 'state': 'done', 'side': '2 gagal', 'out': 'gagal: zona waktu'},
        {'text': 'Tes tanggal gagal karena zona waktu.'},
        ...tambahan,
      ],
    };

final putus = {'id': 'a3', 'title': 'Periksa format tanggal', 'state': 'cut', 'ms': 61000, 'credits': 0.05, 'calls': 9, 'no': 3};
final daftar = [putus, {'id': 'a0', 'title': 'Cari pemakaian ekspor', 'state': 'done', 'ms': 41000, 'credits': 0.03, 'calls': 3, 'no': 2}];
Isi hidupnya(String id, String judul, int no, {bool latar = false}) => {'id': id, 'title': judul, 'profile': 'read', 'state': 'running', 'ms': 42000, 'credits': .03, 'calls': 14, 'no': no, if (latar) 'back': true};

RuangChat siap(Isi Function() isi, {Naskah? n, Iterable<String> bisa = kuasa, Object? Function(Isi)? kirim, List<Isi> agent = const []}) {
  p = Panggung();
  final x = n ?? (bekerja()..hidup(fase: 'tools', agent: agent));
  final r = p.server.buka(x.chat);
  p
    ..sapa(bisa)
    ..pesan(beranda)
    ..pesan(x.pesan)
    ..hub.jawab = (m) => switch (m['t']) {
          'agents' => m['which'] == null ? {'agents': daftar} : isi(),
          'agent.send' => kirim == null ? {'state': 'sent'} : kirim(m),
          _ => null,
        };
  return r;
}

late Panggung p;
Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> usai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 8));
  await bongkar(t);
}

List<Isi> dikirim() => [for (final m in p.hub.terkirim) if (m['t'] == 'agent.send') m];
Finder get kolom => find.byType(EditableText);

/// Laporan yang digabung, lalu tanggapan agent utama.
Naskah melapor() => Naskah(chatA)
  ..user('Tambah ekspor CSV, lengkap dengan tes')
  ..teks('Sambil menunggu, saya siapkan ekspornya.')
  ..entri([
    {'k': 'note', 'text': '3 subagent melapor', 'agents': [
      {'id': 'a1', 'title': 'Cari tabel lain yang serupa', 'state': 'done', 'ms': 42000, 'credits': .03, 'line': 'Dua tabel, polanya sama'},
      {'id': 'a2', 'title': 'Periksa tes ekspor', 'state': 'partial', 'ms': 90000, 'credits': .4, 'line': '6 tes, koma di nama barang belum dicoba'},
      {'id': 'a3', 'title': 'Baca log lama', 'state': 'failed', 'ms': 900, 'credits': 0},
    ]}
  ])
  ..teks('Nama barang yang memuat koma akan memecah kolomnya. Saya betulkan.')
  ..usai()
  ..hidup();

void main() {
  final susulan = [
    {'text': 'Dipanggil di dua tempat.', 'report': true},
    {'text': 'Cari juga yang memanggil eksporPdf', 'by': 'user', 'follow': true},
    {'title': 'Mencari "eksporPdf"', 'tool': 'grep', 'state': 'done', 'side': '1 hasil'},
  ];
  final layar = <(String, Widget Function())>[
    ('116-subagent-daftar', () => LayarLatar(ruang: siap(() => satu('running'), agent: [hidupnya('a1', 'Cari tabel lain yang serupa', 1), hidupnya('a4', 'Baca riwayat rilis', 4, latar: true)]))),
    ('117-subagent-disela', () => LayarSubagent(ruang: siap(() => satu('running', tambahan: [
          {'text': 'Jangan ubah ekspornya. Pakai WIB di tesnya saja.', 'by': 'user', 'read': true},
          {'text': 'Baik, tesnya saja.'},
          {'text': 'Cek juga nama yang memuat koma.', 'by': 'user', 'read': false},
        ])), id: 'a1')),
    ('118-subagent-susulan', () => LayarSubagent(ruang: siap(() => satu('done', tambahan: susulan, laporan: 'Satu tempat: `src/laporan.ts:140`. Berkasnya sudah dibaca, jadi tidak dibuka lagi.')), id: 'a1')),
    ('119-subagent-terputus', () => LayarSubagent(ruang: siap(() => satu('cut')), id: 'a1')),
    ('120-subagent-melapor', () => LayarChat(ruang: siap(() => satu('done'), n: melapor()))),
  ];
  for (final (nama, buat) in layar) {
    testWidgets(nama, (t) async {
      final l = buat();
      await pasang(t, p, l);
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama.png'));
      await usai(t);
    });
    testWidgets('$nama terang, muat di layar kecil dengan huruf besar', (t) async {
      final l = buat();
      await pasang(t, p, l, ukuran: const Size(320, 568), huruf: 1.6, gelap: false);
      await maju(t);
      expect(t.takeException(), isNull);
      await usai(t);
    });
  }

  testWidgets('pesan ke yang sedang jalan: terkirim sekali, dan tulisannya tetap ada kalau ditolak', (t) async {
    var tolak = true;
    final r = siap(() => satu('running'), kirim: (m) => tolak ? {'t': 'error', 're': m['id'], 'code': 'closed', 'text': 'Sedang menulis laporan.', 'retry': false} : {'state': 'sent'});
    await pasang(t, p, LayarSubagent(ruang: r, id: 'a1'));
    await maju(t);
    await t.enterText(kolom, '  pakai WIB saja ');
    await maju(t);
    await t.tap(find.bySemanticsLabel(t0.kirim));
    await maju(t);
    expect(find.text('  pakai WIB saja '), findsOneWidget);
    tolak = false;
    await t.tap(find.bySemanticsLabel(t0.kirim));
    await maju(t);
    expect([for (final m in dikirim()) (m['which'], m['text'])], [('a1', 'pakai WIB saja'), ('a1', 'pakai WIB saja')]);
    expect(t.widget<EditableText>(kolom).controller.text, isEmpty);
    await usai(t);
  });

  testWidgets('yang terputus dilanjutkan dari daftar dan dari layarnya, tanpa menulis apa pun', (t) async {
    final r = siap(() => satu('cut'));
    await pasang(t, p, LayarLatar(ruang: r));
    await maju(t);
    expect(find.text(t0.terputusMati), findsOneWidget);
    expect(find.text(t0.terputusDi(9)), findsOneWidget);
    await t.tap(find.text(t0.lanjutkanSubagent));
    await maju(t);
    expect([for (final m in dikirim()) (m['which'], m.containsKey('text'))], [('a3', false)]);
    await t.tap(find.text('Periksa format tanggal'));
    await maju(t);
    await t.tap(find.text(t0.lanjutkanSubagent));
    await maju(t);
    expect(dikirim().length, 2);
    await usai(t);
  });

  testWidgets('server lama dan subagent dari versi lama: tanpa kolom tulis, tombol lamanya tetap ada', (t) async {
    await pasang(t, p = Panggung(), const SizedBox());
    for (final (isi, bisa) in [(satu('running'), ['agent', 'log']), (satu('running', nomor: false), kuasa)]) {
      final r = siap(() => isi, bisa: bisa);
      await pasang(t, p, LayarSubagent(ruang: r, id: 'a1'));
      await maju(t);
      expect(kolom, findsNothing);
      expect(find.text(t0.mintaLaporan), findsOneWidget);
      expect(find.text(t0.hentikan), findsOneWidget);
      await usai(t);
    }
    final r = siap(() => satu('running'), bisa: ['agent', 'log']);
    await pasang(t, p, LayarLatar(ruang: r));
    await maju(t);
    expect(find.text(t0.lanjutkanSubagent), findsNothing);
    await usai(t);
  });

  testWidgets('laporan yang digabung: tiap barisnya membuka subagent-nya', (t) async {
    final r = siap(() => satu('done', laporan: 'Isi laporannya.'), n: melapor());
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    expect(find.text(t0.subagentMelapor(3)), findsOneWidget);
    await t.tap(find.text('Periksa tes ekspor'));
    await maju(t);
    expect([for (final m in p.hub.terkirim) if (m['t'] == 'agents') m['which']], ['a2']);
    expect(find.textContaining('Isi laporannya.'), findsOneWidget);
    await usai(t);
  });

  testWidgets('tugas yang diberikan langsung: tekan lama membuka urungkan untuk tugas itu', (t) async {
    final n = Naskah(chatA)
      ..entri([
        {'k': 'note', 'text': 'Subagent melapor', 'agents': [
          {'id': 'u1', 'title': 'Rapikan impor', 'state': 'done', 'ms': 42000, 'credits': .03, 'line': 'Sudah rapi', 'by': 'user', 'undo': 'tugas1'},
        ]},
      ])
      ..hidup(fase: 'idle');
    final r = siap(() => satu('done'), n: n);
    final lama = p.hub.jawab!;
    p.hub.jawab = (m) => m['t'] == 'undo.plan' ? {'plan': 'u_1', 'items': [{'path': 'src/a.ts', 'action': 'restore', 'touched': false}], 'skipped': <String>[]} : lama(m);
    await pasang(t, p, LayarChat(ruang: r));
    await maju(t);
    await t.longPress(find.text('Rapikan impor'));
    await maju(t);
    await t.tap(find.text(t0.urungkanTugas));
    await maju(t);
    expect(find.text('src/a.ts'), findsOneWidget);
    expect([for (final m in p.hub.terkirim) if (m['t'] == 'undo.plan') m['e']], ['tugas1']);
    await usai(t);
  });
}
