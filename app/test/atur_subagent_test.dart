// Subagent bernama: daftarnya, isinya, dan memberi tugas langsung.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/atur_subagent.dart';
import 'package:griphub_code/layar/latar.dart';
import 'package:griphub_code/layar/subagent.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
const kuasa = ['agent', 'log', 'read', 'agent.send', 'agent.kinds'];

Isi jenis(String id, String dari, String nama, String guna, {bool ubah = false, String model = 'hemat', List<String> perintah = const [], List<String> berkas = const [], num? kredit, int? menit, String arahan = '', bool kalah = false}) => {
      'id': id, 'from': dari, 'name': nama, 'about': guna, 'profile': ubah ? 'full' : 'read', 'model': model, 'commands': perintah, 'paths': berkas, 'credits': kredit, 'minutes': menit, 'text': arahan, if (kalah) 'hidden': true,
    };
final bawaan = [
  jenis('reader', 'builtin', 'Pembaca', 'Mencari dan membaca banyak berkas, lalu melaporkan yang ditemukan'),
  jenis('worker', 'builtin', 'Pekerja', 'Mengerjakan satu tugas sendiri, termasuk mengubah berkas', ubah: true, model: 'chat'),
  jenis('reviewer', 'builtin', 'Peninjau', 'Memeriksa perubahan sebelum dianggap selesai, bila diminta', model: 'chat'),
];
final penerjemah = jenis('penerjemah', 'folder', 'Penerjemah', 'Menerjemahkan teks menu dan pesan ke bahasa Inggris', ubah: true, perintah: ['npm run cek-bahasa'], berkas: ['src/bahasa'], kredit: 5, menit: 15, arahan: 'Pakai kalimat pendek. Jangan ubah nama menu yang sudah dikenal, seperti Es Kopi Susu.');
Isi daftarnya({String keadaan = 'trusted', bool folder = true}) => {
      'state': folder ? keadaan : 'none',
      if (folder) 'folder': '/home/kamu/toko-kopi',
      'kinds': [...bawaan, jenis('penulis-panduan', 'mine', 'Penulis panduan', 'Memperbarui panduan setelah fiturnya berubah', ubah: true, model: 'chat', berkas: ['docs']), if (folder && keadaan == 'trusted') penerjemah],
      'bad': [if (folder && keadaan == 'trusted') {'id': 'penguji', 'from': 'folder', 'why': '"comands" tidak dikenal'}],
    };

late Panggung p;
RuangChat siap({Isi Function()? isi, Object? Function(Isi)? simpan}) {
  p = Panggung();
  final x = bekerja()..hidup();
  final r = p.server.buka(x.chat);
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan(x.pesan)
    ..hub.jawab = (m) => switch (m['t']) {
          'agent.kinds' => (isi ?? daftarnya)(),
          'agents' => m['which'] == null ? {'agents': <Isi>[]} : {'id': 'u1', 'title': 'Periksa', 'as': 'Peninjau', 'profile': 'read', 'state': 'done', 'ms': 9000, 'credits': .02, 'calls': 2, 'no': 1, 'task': 'Tinjau', 'report': 'Tidak ada masalah.', 'steps': <Isi>[]},
          'agent.start' => {'which': 'u1'},
          'agent.save' => simpan?.call(m) ?? {...daftarnya(), 'saved': m['old'] ?? 'baru'},
          'agent.erase' => daftarnya(),
          _ => null,
        };
  return r;
}

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> usai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 8));
  await bongkar(t);
}

List<Isi> dikirim(String jenis) => [for (final m in p.hub.terkirim) if (m['t'] == jenis) m];

void main() {
  final layar = <(String, Widget Function())>[
    ('121-atur-subagent', () {
      final r = siap();
      return LayarAturSubagent(server: r.server, ruang: r);
    }),
    ('122-isi-subagent', () {
      final r = siap();
      return LayarIsiSubagent(server: r.server, ruang: r, folder: '/home/kamu/toko-kopi', awal: JenisSubagent(penerjemah));
    }),
    ('123-subagent-belum-disetujui', () {
      final r = siap(isi: () => daftarnya(keadaan: 'ask'));
      return LayarAturSubagent(server: r.server, ruang: r);
    }),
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

  testWidgets('peninjau dijalankan dari daftar tanpa menulis apa pun, lalu pekerjaannya terbuka', (t) async {
    final r = siap();
    await pasang(t, p, LayarLatar(ruang: r));
    await maju(t);
    await t.tap(find.text(t0.aturSubagent));
    await maju(t);
    await t.tap(find.text('Peninjau'));
    await maju(t);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/124-beri-tugas.png'));
    await t.tap(find.text(t0.periksaPerubahan));
    await maju(t);
    expect([for (final m in dikirim('agent.start')) (m['kind'], m.containsKey('task'))], [('reviewer', false)]);
    expect(find.byType(LayarSubagent), findsOneWidget);
    expect(find.textContaining('Peninjau'), findsWidgets);
    await usai(t);
  });

  testWidgets('yang baru disimpan dengan batasnya; yang ditolak server tidak menutup layar', (t) async {
    var tolak = true;
    final r = siap(simpan: (m) => tolak ? {'t': 'error', 're': m['id'], 'code': 'choice', 'text': 'Subagent belum disimpan: nama ahli sudah dipakai.', 'retry': false} : {'state': 'trusted', 'kinds': [jenis('ahli', 'folder', 'Ahli', 'Kalau sulit')], 'bad': <Isi>[], 'saved': 'ahli'});
    await pasang(t, p, LayarIsiSubagent(server: r.server, ruang: r, folder: '/home/kamu/toko-kopi'), ukuran: const Size(400, 1800));
    await maju(t);
    final kolom = find.byType(EditableText);
    await t.enterText(kolom.at(0), 'Ahli');
    await t.enterText(kolom.at(1), 'Kalau sulit');
    await t.enterText(kolom.at(3), '0');
    await maju(t);
    expect(find.text(t0.jadwalBatasSalah), findsOneWidget);
    await t.tap(find.text(t0.simpan));
    await maju(t);
    expect(dikirim('agent.save'), isEmpty);
    await t.enterText(kolom.at(3), '2,5');
    await t.tap(find.text(t0.modelSubagent('pintar')));
    await t.tap(find.text(t0.folderIniSaja));
    await maju(t);
    await t.tap(find.text(t0.simpan));
    await maju(t);
    expect(find.byType(LayarIsiSubagent), findsOneWidget);
    tolak = false;
    await t.tap(find.text(t0.beriTugas));
    await maju(t);
    final m = dikirim('agent.save').last;
    expect([m['folder'], m['old'], m['name'], m['about'], m['profile'], m['model'], m['commands'], m['paths'], m['credits'], m['minutes']], ['/home/kamu/toko-kopi', null, 'Ahli', 'Kalau sulit', 'read', 'pintar', <String>[], <String>[], 2.5, null]);
    expect(find.text(t0.tugasUntuk('Ahli')), findsOneWidget);
    await usai(t);
  });

  testWidgets('mengubah tetap memakai id yang sama, dan menghapus ditanyakan dulu', (t) async {
    final r = siap();
    await pasang(t, p, LayarAturSubagent(server: r.server, ruang: r), ukuran: const Size(400, 1900));
    await maju(t);
    await t.tap(find.text('Penerjemah'));
    await maju(t);
    await t.tap(find.text(t0.bolehSubagent(false)));
    await maju(t);
    expect(find.text(t0.berkasSubagent), findsNothing);
    await t.tap(find.text(t0.hapusSubagent));
    await maju(t);
    expect(dikirim('agent.erase'), isEmpty);
    await t.tap(find.text(t0.hapus));
    await maju(t);
    expect([for (final m in dikirim('agent.erase')) (m['kind'], m['folder'])], [('penerjemah', '/home/kamu/toko-kopi')]);
    expect(find.byType(LayarIsiSubagent), findsNothing);
    await usai(t);
  });
}
