// Setiap jawaban dari 13 kartu, dikirim oleh app dan dijalankan layanan yang sungguhan.
@Timeout(Duration(minutes: 5))
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/hp_uji.dart';
import 'alat/panggung.dart';

late Panggung p;
late KunciUji kunci;
late HpUji hp;

Map<String, Object?> alat(String nama, Map<String, Object?> a) => {'tool': {'name': nama, 'arguments': a}};
const beres = {'text': 'beres'};
const rahasia = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
var _n = 0;

typedef Jawaban = (String pilihan, String? catatan, Future<void> Function(RuangChat r) sesudah);

Future<void> usai(RuangChat r) async {
  await r.selesai();
  expect(r.terakhir, 'beres');
}

Future<void> berhenti(RuangChat r) async {
  await r.selesai();
  expect(r.isi.lastWhere((b) => b.k == 'turn').j['aborted'], true);
}

void kasus(String jenis, {required List<Map<String, Object?>> langkah, required List<Jawaban> jawaban, Map<String, Object?> setelan = const {}, String? mode, String? model, bool tiap = false, Future<void> Function()? siapkan, List<String> awal = const [], Map<String, String>? folder}) {
  for (final (pilihan, catatan, sesudah) in jawaban) {
    test('$jenis: $pilihan${catatan == null ? '' : ' dengan tulisan'}', () async {
      final kata = 'tugas-${++_n}-$jenis';
      await p.minta('setting', {'set': setelan});
      await p.naskah([('image(s)', [{'text': 'Kotak hitam.'}]), (kata, langkah)], tiap: tiap);
      await siapkan?.call();
      // Pilihan yang diingat per folder memakai folder baru setiap kali.
      for (final MapEntry(:key, :value) in (folder ?? const <String, String>{}).entries) {
        await p.minta('put', {'path': 'f$_n/$key', 'text': value});
      }
      final di = folder == null ? null : '${p.proyek}/f$_n';
      final RuangChat r;
      if (awal.isEmpty) {
        r = await hp.baru('$kata mulai', mode: mode, model: model, folder: di);
      } else {
        // Giliran murah lebih dulu, supaya ada rata-rata untuk dibandingkan.
        r = await hp.baru(awal.first, mode: mode, model: model);
        await r.selesai();
        for (final (i, x) in awal.skip(1).indexed) {
          await r.kirim(x);
          await r.selesai(ke: i + 2);
        }
        await r.kirim('$kata mulai');
      }
      final t = await r.ditanya(jenis);
      final x = t.kartu.pilihan.firstWhere((x) => x.id == pilihan);
      await r.jawab(t, x, catatan: catatan);
      expect(r.galatJawab, isNull);
      await sampai('kartunya tertutup', () => r.k.tanya?.q != t.q);
      await sesudah(r);
      expect(r.k.lompat, 0);
      r.tinggalkan();
    });
  }
}

void main() {
  if (tanpaPanggung != null) return test('pertanyaan', () {}, skip: tanpaPanggung);
  setUpAll(() async {
    // Banyak chat dibuka berurutan, jadi batas jumlahnya dilonggarkan.
    p = await Panggung.buka({'limits': {'turns': 8, 'chats': 60}});
    kunci = KunciUji.buat();
    hp = await HpUji.buat(p, kunci);
    await hp.tersambung();
    // Daftar model router sudah terbaca setelah giliran pertama.
    await (await hp.baru('pemanasan')).selesai();
  });
  tearDownAll(() async {
    await hp.tutup();
    await p.tutup();
    kunci.buang();
  });

  final sentuh = [alat('bash', {'command': 'touch jadi.txt'}), beres];
  kasus('permission', langkah: sentuh, mode: 'ask_all', jawaban: [
    ('deny', null, (r) async {
      await usai(r);
      expect((await p.minta('exists', {'path': 'jadi.txt'}))['ok'], false);
    }),
    ('deny', 'pakai berkas lain', usai),
    ('stop', null, berhenti),
    ('once', null, (r) async {
      await usai(r);
      expect((await p.minta('exists', {'path': 'jadi.txt'}))['ok'], true);
    }),
  ]);
  kasus('permission', langkah: [alat('bash', {'command': 'node skrip.js'}), beres], siapkan: () => p.minta('put', {'path': 'skrip.js', 'text': 'console.log(7)'}), jawaban: [('always', null, usai)]);
  // Kartu hemat: batas chat ini sangat kecil.
  for (final x in ['raise', 'cheaper', 'stop']) {
    kasus('budget', langkah: [beres], setelan: {'sessionLimit': 0.000001, 'model': 'claude-sonnet-5'}, jawaban: [
      (x, null, (r) async {
        await sampai('selesai', () => r.diam);
        if (x == 'cheaper') expect(r.k.setelan!.model, isNot('claude-sonnet-5'));
        if (x == 'raise') await usai(r);
      }),
    ]);
  }
  kasus('loop', langkah: [for (var i = 0; i < 5; i++) alat('bash', {'command': 'ls'}), beres], jawaban: [('direct', 'baca README saja', usai), ('continue', null, usai), ('stop', null, berhenti)]);
  kasus('plan', mode: 'plan', langkah: [alat('present_plan', {'plan': '1. Ubah **berkas**'}), beres], jawaban: [
    ('run', null, (r) async {
      await usai(r);
      expect(r.k.setelan!.mode, 'ask_risky');
    }),
    ('change', 'tambah tes', (r) async {
      await usai(r);
      expect(r.k.setelan!.mode, 'plan');
    }),
    ('exit', null, usai),
  ]);
  kasus('site', langkah: [alat('web_fetch', {'url': 'https://baru.example.com/a'}), beres], jawaban: [('allow', null, usai), ('deny', null, usai), ('stop', null, berhenti)]);
  kasus('secret', langkah: [alat('bash', {'command': 'cat catatan.txt'}), beres], siapkan: () => p.minta('put', {'path': 'catatan.txt', 'text': 'token $rahasia\n'}), jawaban: [('mask', null, usai), ('send', null, usai)]);
  kasus('vision', model: 'deepseek-v4-pro', langkah: [alat('read', {'path': 'a.png'}), beres], siapkan: () => p.minta('png', {'path': 'a.png'}), jawaban: [('yes', null, usai), ('no', null, usai)]);
  kasus('brake', model: 'claude-sonnet-5', awal: ['halo satu', 'halo dua', 'halo tiga'], langkah: [{...alat('bash', {'command': 'ls'}), 'usage': {'input': 5000000, 'output': 1000}}, beres], jawaban: [
    ('continue', null, (r) => r.selesai(ke: 4)),
    ('stop', null, (r) => r.selesai(ke: 4)),
  ]);
  kasus('remember', langkah: [alat('remember', {'fact': 'Pakai pnpm', 'scope': 'user'}), beres], jawaban: [('no', null, usai), ('edit', 'Pakai pnpm, bukan npm', usai), ('save', null, usai)]);
  kasus('automation', langkah: [alat('automation', {'name': 'Tes malam', 'task': 'jalankan tes', 'repeat': 'daily', 'at': '02:00'}), beres], jawaban: [
    ('no', null, usai),
    ('edit', 'jam 7 pagi saja', usai),
    ('yes', null, (r) async {
      await usai(r);
      await r.server.ambilJadwal();
      expect(r.server.jadwal.where((x) => x.nama == 'Tes malam' && x.nyala), isNotEmpty);
    }),
  ]);
  kasus('tests', setelan: {'verify': true}, langkah: [alat('write', {'path': 'a.js', 'content': 'module.exports = 1\n'}), beres], folder: {'package.json': '{"scripts":{"test":"node -e 0"}}'}, jawaban: [
    ('once', null, (r) async {
      await r.selesai();
      expect(HasilTes(r.isi.lastWhere((b) => b.k == 'tests').j).bersih, true);
    }),
    ('never', null, (r) => r.selesai()),
    ('always', null, (r) => r.selesai()),
  ]);
  kasus('empty', model: 'claude-sonnet-5', tiap: true, langkah: [{'error': {'status': 402, 'body': {'error': {'message': 'Insufficient credits', 'type': 'insufficient_quota', 'code': 'insufficient_credits'}}}}, beres], jawaban: [
    ('stop', null, (r) => sampai('diam', () => r.diam)),
    ('cheaper', null, (r) => sampai('model berganti', () => r.diam && r.k.setelan!.model != 'claude-sonnet-5')),
  ]);

  final soal = [
    {'question': 'Mana?', 'options': [{'label': 'A', 'description': 'satu'}, {'label': 'B', 'description': 'dua'}]},
    {'question': 'Apa saja?', 'multiple': true, 'options': [{'label': 'x', 'description': ''}, {'label': 'y', 'description': ''}]},
  ];
  kasus('ask', langkah: [alat('ask', {'questions': [soal.first]}), beres], jawaban: [('o1', null, usai), ('own', 'yang lain', usai), ('skip', null, usai)]);

  test('beberapa pertanyaan agent dijawab sekaligus, dan tercatat di riwayat', () async {
    await p.minta('setting', {'set': <String, Object?>{}});
    await p.naskah([('tanya-banyak', [alat('ask', {'questions': soal}), beres])]);
    final r = await hp.baru('tanya-banyak');
    final t = await r.ditanya('ask');
    expect(t.kartu.soal.map((s) => s.tanya), ['Mana?', 'Apa saja?']);
    await r.jawab(t, t.kartu.pilihan.firstWhere((x) => x.id == 'send'), jawaban: [{'picked': [0]}, {'picked': [0, 1], 'own': 'dan z'}]);
    expect(r.galatJawab, isNull);
    await usai(r);
    final n = r.isi.firstWhere((b) => b.k == 'note' && b.j['ask'] != null);
    expect((n.j['ask']! as Map)['items'], [{'q': 'Mana?', 'a': ['A']}, {'q': 'Apa saja?', 'a': ['x', 'y'], 'own': 'dan z'}]);
    r.tinggalkan();
  });

  test('ingatan yang ditolak penyaring: kartunya tetap terbuka dengan alasannya', () async {
    await p.minta('setting', {'set': <String, Object?>{}});
    await p.naskah([('ingat-rahasia', [alat('remember', {'fact': 'Pakai yarn', 'scope': 'user'}), beres])]);
    final r = await hp.baru('ingat-rahasia');
    final t = await r.ditanya('remember');
    await r.jawab(t, t.kartu.pilihan.firstWhere((x) => x.id == 'edit'), catatan: 'kuncinya $rahasia');
    expect(r.galatJawab, contains('Rahasia'));
    expect(r.k.tanya!.q, t.q);
    await r.jawab(t, t.kartu.pilihan.firstWhere((x) => x.id == 'no'));
    await usai(r);
  });

  test('percaya folder dan alat MCP', () async {
    addTearDown(() async => printOnFailure((await p.minta('log'))['text'] as String));
    await p.naskah([('pakai-mcp', [alat('mcp__uji__catat', {'isi': 'x'}), beres])]);
    await p.minta('mcp', {'env': 'a'});
    for (final (percaya, pilihan) in [('no', null), ('yes', 'once'), (null, 'deny'), (null, 'stop'), (null, 'always')]) {
      if (percaya == 'yes') await p.minta('mcp', {'env': 'b'});
      final r = await hp.baru('pakai-mcp $percaya $pilihan');
      if (percaya != null) {
        // Penolakan juga diingat; ditanya lagi hanya karena isinya berubah.
        if (percaya == 'yes') expect((await r.ditanya('trust')).kartu.judul, isNotEmpty);
        final t = await r.ditanya('trust');
        await r.jawab(t, t.kartu.pilihan.firstWhere((x) => x.id == percaya));
        expect(r.galatJawab, isNull);
      }
      if (pilihan != null) {
        final t = await r.ditanya('mcp');
        await r.jawab(t, t.kartu.pilihan.firstWhere((x) => x.id == pilihan));
        expect(r.galatJawab, isNull);
      }
      pilihan == 'stop' ? await berhenti(r) : await usai(r);
      r.tinggalkan();
    }
  });
}
