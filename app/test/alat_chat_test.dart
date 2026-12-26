// Info chat, ingatan, skill, MCP, ekspor, subagent, log, berkas, `@`, `!`, sematan, dan undo satu berkas.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/saran_berkas.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/alat_chat.dart';
import 'package:griphub_code/layar/berkas.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/info_chat.dart';
import 'package:griphub_code/layar/langkah.dart';
import 'package:griphub_code/layar/latar.dart';
import 'package:griphub_code/layar/subagent.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
const semua = ['image', 'file', 'find', 'read', 'info', 'prompt', 'export', 'agent', 'log', 'undo.file', 'test', 'memory', 'skills', 'mcp', 'mark', 'shell'];
late Panggung p;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Isi infoUji() => {
      'folder': '/home/kamu/pakar', 'name': 'Tambah ekspor CSV', 'prompt': 'Jawab singkat, pakai pnpm.', 'limit': 2, 'messages': 14, 'started': jam(9, 12),
      'cost': {
        'total': 0.62, 'estimated': false,
        'rows': [{'model': 'deepseek-v4.1-flash', 'requests': 41, 'floored': 3, 'tokens': 1204000, 'credits': 0.49}, {'model': 'gpt-5.6-luna', 'requests': 6, 'floored': 0, 'tokens': 90200, 'credits': 0.13}],
        'purposes': [{'name': 'Mengerjakan', 'credits': 0.55}, {'name': 'Meringkas', 'credits': 0.07}],
      },
      'context': {
        'total': 84200, 'measured': true, 'window': 400000, 'compactAt': 320000, 'model': 'deepseek-v4.1-flash',
        'parts': [{'name': 'Pesan dan jawaban', 'tokens': 21000}, {'name': 'Hasil tool', 'tokens': 52000}, {'name': 'Instruksi', 'tokens': 11200}],
        'largest': [{'tool': 'read', 'what': 'src/laporan.ts', 'tokens': 9100}, {'tool': 'bash', 'what': 'npm test', 'tokens': 7400}],
      },
    };

Isi agentUji({String keadaan = 'done'}) => {
      'id': 'a1', 'title': 'Cari pemakaian ekspor', 'profile': 'explore', 'state': keadaan, 'model': 'gpt-5.6-luna', 'ms': 41000, 'credits': 0.03, 'calls': 3,
      'task': 'Cari semua tempat yang memanggil eksporCsv dan sebutkan path:baris. Jangan ubah apa pun.',
      'report': keadaan == 'done' ? 'Dipanggil di **dua** tempat:\n\n- `src/laporan.ts:88`\n- `src/menu.ts:12`' : '',
      'steps': [
        {'title': 'Mencari "eksporCsv"', 'tool': 'grep', 'state': 'done', 'side': '2 hasil', 'out': 'src/laporan.ts:88: eksporCsv(baris)\nsrc/menu.ts:12: eksporCsv(menu)'},
        {'text': 'Dua tempat, saya baca keduanya.'},
        {'title': 'Membaca src/laporan.ts', 'tool': 'read', 'state': keadaan == 'done' ? 'done' : 'running', 'side': '120 baris'},
      ],
    };

final catatan = <String, List<Isi>>{};
Object? jawab(Isi m) => switch (m['t']) {
      'chat.info' => infoUji(),
      'memory' => {'on': true, 'max': 300, 'facts': [if (m['do'] == 'add') {'scope': m['scope'], 'text': m['text']}, {'scope': 'project', 'text': 'Proyek ini memakai pnpm, bukan npm.'}, {'scope': 'user', 'text': 'Balas dalam bahasa Indonesia.'}]},
      'skills' => {'skills': [{'name': 'rilis', 'about': 'Langkah merilis versi baru.'}]},
      'mcp' => {'servers': [{'name': 'github', 'state': m['do'] == 'off' ? 'off' : 'ready', 'line': m['do'] == 'off' ? 'dimatikan' : '12 alat', 'project': true, 'tools': [{'name': 'create_issue', 'about': 'Membuat issue baru.'}]}, {'name': 'basis-data', 'state': 'failed', 'line': 'gagal tersambung', 'project': false, 'problem': 'Perintah tidak ditemukan', 'tools': <Isi>[]}]},
      'chat.export' => {'name': 'tambah-ekspor-csv.md', 'text': '# Tambah ekspor CSV\n\nisi', 'hidden': 1},
      'agents' => m['which'] == null ? {'agents': [{'id': 'a1', 'title': 'Cari pemakaian ekspor', 'state': 'done', 'ms': 41000, 'credits': 0.03, 'calls': 3}]} : agentUji(),
      'files' => {'paths': m['q'] == 'src/' ? ['src/laporan.ts'] : ['src/', 'src/csv.ts', 'test/csv.test.ts']},
      'chat.mark' || 'chat.prompt' || 'limits.set' || 'shell' => <String, Object?>{},
      'file.read' when m['path'] == 'csv.ts' => {'t': 'error', 're': m['id'], 'code': 'no_folder', 'text': 'Ada dua.', 'retry': false, 'data': {'paths': ['src/csv.ts', 'test/csv.ts']}},
      'file.read' when m['path'] == 'data.bin' => {'path': 'data.bin', 'bytes': 2048, 'binary': true},
      'file.read' => {'path': m['path'], 'bytes': 60, 'text': m['from'] == 30 ? 'const b = 2;\n' : "import { x } from './x';\nconst a = 1;\n", 'from': m['from'] ?? 0, 'next': m['from'] == 30 ? 60 : 30},
      _ => null,
    };

RuangChat siap({Iterable<String> kuasa = semua, Object? Function(Isi)? balas}) {
  p = Panggung();
  final n = selesai();
  final r = p.server.buka(n.chat);
  p
    ..sapa(kuasa)
    ..pesan(beranda)
    ..pesan(n.pesan)
    ..hub.jawab = balas ?? jawab;
  return r;
}

Future<void> maju(WidgetTester t) async {
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> tulis(WidgetTester t, String x) async {
  await t.enterText(find.byType(EditableText), x);
  await maju(t);
}

Future<void> tekanKirim(WidgetTester t) async {
  await t.tap(find.bySemanticsLabel(t0.kirim));
  await maju(t);
}

Future<void> usai(WidgetTester t) async {
  await t.pump(const Duration(seconds: 8));
  await bongkar(t);
}

void main() {
  for (final (nama, layar) in <(String, Widget Function(RuangChat))>[
    ('50-info-chat', (r) => LayarInfo(ruang: r, kini: kiniUji)),
    ('51-ingatan', (r) => LayarIngatan(ruang: r)),
    ('52-mcp', (r) => LayarMcp(ruang: r)),
    ('53-subagent', (r) => LayarSubagent(ruang: r, id: 'a1')),
    ('54-latar', (r) => LayarLatar(ruang: r)),
  ]) {
    testWidgets(nama, (t) async {
      final r = siap();
      await pasang(t, p, layar(r));
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama.png'));
      await usai(t);
    });
    testWidgets('$nama muat di layar kecil dengan huruf besar', (t) async {
      final r = siap();
      await pasang(t, p, layar(r), ukuran: const Size(320, 568), huruf: 1.6, gelap: false);
      expect(t.takeException(), isNull);
      await usai(t);
    });
  }

  testWidgets('batas chat: menaikkannya perlu kunci layar, dan yang ditolak server dijelaskan', (t) async {
    final r = siap();
    await pasang(t, p, LayarInfo(ruang: r));
    await maju(t);
    await t.scrollUntilVisible(find.text(t0.batasChatJudul), 200, scrollable: find.byType(Scrollable).first);
    p.hp.kunci = false;
    Future<void> isi(String x) async {
      await t.tap(find.text(t0.batasChatJudul));
      await maju(t);
      await t.enterText(find.byType(EditableText), x);
      await maju(t);
      await t.tap(find.text(t0.simpan));
      await maju(t);
    }

    await isi('900');
    expect(kirim('limits.set'), isEmpty);
    p.hp.kunci = true;
    await isi('900');
    expect(kirim('limits.set').single, allOf(containsPair('session', 900), containsPair('chat', r.chat)));
    await isi('1');
    expect(kirim('limits.set').length, 2);
    await usai(t);
  });

  testWidgets('server lama: layarnya mengatakan perlu griphub baru, dan tidak meminta apa pun', (t) async {
    final r = siap(kuasa: const ['pair']);
    await pasang(t, p, LayarInfo(ruang: r));
    expect(find.text(t0.perluServer(t0.infoChat)), findsOneWidget);
    expect(kirim('chat.info'), isEmpty);
    await usai(t);
  });

  testWidgets('perintah server baru ditolak dengan sebab yang jelas di server lama', (t) async {
    final r = siap(kuasa: const ['pair']);
    await pasang(t, p, LayarChat(ruang: r));
    for (final (x, apa) in [('/memory', t0.ingatan), ('/export', t0.ekspor), ('/test', '/test'), ('/pin', t0.menandaiChat)]) {
      await tulis(t, x);
      await tekanKirim(t);
      expect(p.app.kabar.value, t0.perluServer(apa), reason: x);
      expect(r.tulisan.text, x, reason: 'tulisannya tidak hilang');
    }
    await tulis(t, '!ls');
    expect(find.text(t0.seruBelum), findsOneWidget);
    await tekanKirim(t);
    expect(kirim('prompt'), isEmpty, reason: 'tidak diam-diam menjadi pesan');
    expect(r.tulisan.text, '!ls');
    await usai(t);
  });

  testWidgets('/memory menambah, /cost membuka info, /pin menyematkan', (t) async {
    final r = siap();
    await pasang(t, p, LayarChat(ruang: r));
    await tulis(t, '/memory pakai pnpm');
    await tekanKirim(t);
    expect(kirim('memory').single, allOf(containsPair('do', 'add'), containsPair('text', 'pakai pnpm'), containsPair('scope', 'project')));
    expect(p.app.kabar.value, t0.ingatanTersimpan);
    await tulis(t, '/pin');
    await tekanKirim(t);
    expect(kirim('chat.mark').single['pin'], isTrue);
    await tulis(t, '/cost');
    await tekanKirim(t);
    expect(find.byType(LayarInfo), findsOneWidget);
    await usai(t);
  });

  testWidgets('ingatan ditambah, diubah, dan dihapus', (t) async {
    final r = siap();
    await pasang(t, p, LayarIngatan(ruang: r));
    await t.tap(find.text(t0.untukProyek));
    await maju(t);
    await tulis(t, 'tes dengan vitest');
    await t.tap(find.text(t0.simpan));
    await maju(t);
    expect(find.text('tes dengan vitest'), findsOneWidget);
    await t.tap(find.text('Proyek ini memakai pnpm, bukan npm.'));
    await maju(t);
    await t.tap(find.text(t0.hapus));
    await maju(t);
    expect(kirim('memory').last, allOf(containsPair('do', 'remove'), containsPair('old', 'Proyek ini memakai pnpm, bukan npm.')));
    await usai(t);
  });

  testWidgets('ekspor dibagikan dan disimpan', (t) async {
    final r = siap();
    await pasang(t, p, LayarChat(ruang: r));
    for (final x in [t0.bagikan, t0.simpanKeHp]) {
      await tulis(t, '/export');
      await tekanKirim(t);
      expect(find.text(t0.eksporSamar(1)), findsOneWidget);
      await t.tap(find.text(x));
      await maju(t);
    }
    expect([for (final x in p.hp.keluar) (x.$1, x.$2, x.$3)], [('bagikan', 'tambah-ekspor-csv.md', 'text/markdown'), ('simpan', 'tambah-ekspor-csv.md', 'text/markdown')]);
    await usai(t);
  });

  testWidgets('@ menyarankan berkas, folder dilanjutkan, dan nama yang dipilih masuk ke tulisan', (t) async {
    final r = siap();
    await pasang(t, p, LayarChat(ruang: r));
    await tulis(t, 'cek @c');
    expect(kirim('files').single, allOf(containsPair('chat', chatA), containsPair('q', 'c')));
    await maju(t);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/55-saran-berkas.png'));
    await t.tap(find.bySemanticsLabel('src/'));
    await maju(t);
    expect(r.tulisan.text, 'cek @src/');
    expect(kirim('files').last['q'], 'src/');
    await t.tap(find.bySemanticsLabel('src/laporan.ts'));
    await maju(t);
    expect(r.tulisan.text, 'cek @src/laporan.ts ');
    expect(find.bySemanticsLabel('src/csv.ts'), findsNothing);
    await usai(t);
  });

  test('sebutan yang diketik', () {
    String? k(String s, [int? n]) => sebutanDiketik(TextEditingValue(text: s, selection: TextSelection.collapsed(offset: n ?? s.length)))?.kata;
    expect([k('@'), k('lihat @src/a'), k('surel kamu@example.com'), k('@a b'), k('@ab cd', 2)], ['', 'src/a', null, null, 'a']);
    final v = pilihSebutan(const TextEditingValue(text: 'cek @sr lalu', selection: TextSelection.collapsed(offset: 7)), 'src/a.ts');
    expect((v.text, v.selection.baseOffset), ('cek @src/a.ts lalu', 14));
  });

  testWidgets('! meminta server menjalankannya; galatnya mengembalikan tulisan', (t) async {
    final r = siap(balas: (m) => m['t'] == 'shell' && m['command'] == 'rm x' ? {'t': 'error', 're': m['id'], 'code': 'not_allowed', 'text': 'Belum dinyalakan.', 'retry': false} : jawab(m));
    await pasang(t, p, LayarChat(ruang: r));
    await tulis(t, '!npm test');
    expect(find.text(t0.seruIsi), findsOneWidget);
    await tekanKirim(t);
    await tulis(t, '!! git status');
    expect(find.text(t0.seruDiam), findsOneWidget);
    await tekanKirim(t);
    expect([for (final x in kirim('shell')) (x['command'], x['silent'])], [('npm test', null), ('git status', true)]);
    expect(kirim('prompt'), isEmpty);
    await tulis(t, '!rm x');
    await tekanKirim(t);
    expect(r.galat?.teks, 'Belum dinyalakan.');
    expect(r.tulisan.text, '!rm x');
    p.hub.fase(FaseSambung.mati);
    r.tutupGalat();
    await maju(t);
    await r.shell('!ls');
    expect(kirim('shell').length, 3, reason: 'selagi putus tidak diantrekan');
    await usai(t);
  });

  test('sebutan berkas dibedakan dari kode', () {
    for (final x in ['src/bayar.ts', 'src/bayar.ts:12', 'README.md', './a/b.py:3-9', 'app/lib/main.dart', 'Dockerfile', '.env', 'main.go', 'app/(web)/[id]/page.tsx']) {
      expect(sebutanBerkas(x), isTrue, reason: x);
    }
    for (final x in ['console.log', 'npm test', 'foo.bar', 'a/b', 'https://x.com/a.ts', 'x.m', 'process.env', 'v1.2.3', 'User.find']) {
      expect(sebutanBerkas(x), isFalse, reason: x);
    }
  });

  testWidgets('berkas dibuka: dari awal, ke barisnya, dan pilihan kalau namanya sama', (t) async {
    final r = siap();
    late BuildContext c;
    await pasang(t, p, Builder(builder: (x) {
      c = x;
      return const SizedBox();
    }));
    Future<void> buka(String x) async {
      bukaBerkas(c, r, x).ignore();
      await maju(t);
    }

    await buka('data.bin');
    expect(p.app.kabar.value, t0.berkasBinerIsi('data.bin', '2 KB'));
    await buka('csv.ts');
    expect(find.text(t0.beberapaBerkas), findsOneWidget);
    await t.tap(find.text('src/csv.ts'));
    await maju(t);
    expect(find.byType(LayarKeluaran), findsOneWidget);
    expect(kirim('file.read').last['from'], 30, reason: 'dilanjutkan sampai habis');
    expect(find.textContaining('const b = 2;', findRichText: true), findsOneWidget);
    await usai(t);
  });

  testWidgets('disematkan tampil paling atas dari yang selesai, dan yang dibisukan bertanda', (t) async {
    siap();
    final b = p.server.baris.values.firstWhere((b) => b.keadaan == 'done' || b.keadaan == 'cut');
    p.pesan([{'t': 'chat.meta', 'chat': b.chat, 'row': {...b.j, 'pinned': true, 'muted': true}}]);
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await t.drag(find.byType(CustomScrollView), const Offset(0, -200));
    await maju(t);
    expect(find.text(t0.disematkan), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/56-disematkan.png'));
    await t.longPress(find.text(b.judul));
    await maju(t);
    await t.tap(find.text(t0.lepasSemat));
    await maju(t);
    expect(kirim('chat.mark').single['pin'], isFalse);
    await usai(t);
  });

  testWidgets('undo satu berkas: rencananya tampil dulu, lalu ditahan', (t) async {
    final r = siap(balas: (m) => switch (m['t']) {
          'diff' when m['path'] == null => {'items': [if (!kirim('undo.file').any((x) => x['plan'] != null)) {'id': 'd1', 'path': 'src/csv.ts', 'plus': 3, 'minus': 1, 'reviewed': false, 'touched': false}, {'id': 'd2', 'path': 'src/b.ts', 'plus': 1, 'minus': 0, 'reviewed': false, 'touched': false}]},
          'diff' => {'patch': ['@@ -1,1 +1,2 @@', ' a', '+b']},
          'undo.file' => m['plan'] == null ? {'plan': 'u_9', 'items': [{'path': 'src/csv.ts', 'action': 'restore', 'touched': true}], 'skipped': <String>[]} : <String, Object?>{},
          _ => null,
        });
    await pasang(t, p, LayarTinjau(ruang: r));
    await t.tap(find.bySemanticsLabel(t0.menu));
    await maju(t);
    await t.tap(find.text(t0.urungkanBerkas));
    await maju(t);
    expect(find.textContaining(t0.berubahSetelahnya), findsOneWidget);
    expect(kirim('undo.file').length, 1);
    final g = await t.startGesture(t.getCenter(find.byType(TombolTahan)));
    for (var i = 0; i < 12; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    await g.up();
    await maju(t);
    expect(kirim('undo.file').last, allOf(containsPair('plan', 'u_9'), containsPair('path', 'src/csv.ts')));
    expect(find.text('csv.ts'), findsNothing);
    await usai(t);
  });
}
