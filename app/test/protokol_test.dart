// Berkas contoh yang sama dibaca oleh TypeScript (packages/link/test/hp.test.ts) dan oleh app.
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/reduksi.dart';
import 'package:griphub_code/protokol/kata.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/sidik.dart';
import 'package:griphub_code/protokol/tautan.dart';

String contoh(String nama) => File('../test/fixtures/hp/$nama').readAsStringSync();
List<String> baris(String nama) => const LineSplitter().convert(contoh('$nama.jsonl')).where((l) => l.isNotEmpty).toList();

void main() {
  test('semua contoh lolos pemeriksa dan tidak ada kolom yang hilang', () {
    for (final l in baris('app')) {
      expect(dariHp(jsonDecode(l), ''), jsonDecode(l));
    }
    for (final l in baris('server')) {
      expect(bacaServer(l), jsonDecode(l));
    }
  });

  test('app mengenal setiap jenis pesan dan isi entri yang ada di contoh, dan sebaliknya', () {
    Set<Object?> jenis(String n) => {for (final l in baris(n)) (jsonDecode(l) as Map)['t']};
    expect(dariHp.nama.toSet(), jenis('app'));
    expect(dariServer.nama.toSet(), jenis('server'));
    expect(jenisIsi.toSet(), {
      for (final l in baris('server'))
        if (jsonDecode(l) case {'t': 'entry', 'v': final List v})
          for (final b in v) (b as Map)['k'],
    });
  });

  test('kolom wajib yang hilang atau salah ditolak dengan BentukSalah, bukan galat lain', () {
    var ditolak = 0;
    for (final (baca, semua) in [(dariHp.call, baris('app')), (dariServer.call, baris('server'))]) {
      for (final l in semua) {
        final utuh = jsonDecode(l) as Map<String, Object?>;
        for (final k in utuh.keys) {
          for (final rusak in [
            {...utuh}..remove(k),
            {...utuh, k: {'aneh': true}},
            {...utuh, k: null},
          ]) {
            try {
              baca(rusak, '');
            } on BentukSalah {
              ditolak++;
            }
          }
        }
      }
    }
    expect(ditolak, greaterThan(400));
  });

  test('yang belum dikenal app tidak merusak apa pun', () {
    final m = bacaServer('{"t":"entry","chat":"c1","e":"a","at":1,"baru":1,"v":[{"k":"grafik","text":"Kalimatnya"},{"k":"text","md":"x"}]}');
    expect(m.containsKey('baru'), isFalse);
    expect(Entri(m).isi.first.j, {'k': 'note', 'text': 'Kalimatnya'});
    expect(() => bacaServer('{"t":"baru"}'), throwsA(isA<BentukSalah>().having((e) => e.letak, 'letak', 't')));
    expect(bacaServer('{"t":"error","code":"kode_baru","text":"x","retry":false}')['code'], 'kode_baru');
  });

  group('reduksi sama dengan Cermin di TypeScript:', () {
    for (final x in (jsonDecode(contoh('cermin.json')) as List).cast<Map<String, Object?>>()) {
      test(x['name']!, () {
        final k = KeadaanChat('c1');
        for (final m in (x['messages']! as List)) {
          k.terapkan(bacaServer(jsonEncode(m)));
        }
        final jadi = {
          'entries': [for (final e in k.entri) {'e': e.e, 'up': e.induk, 'at': e.waktu, 'v': e.j['v']}],
          'view': [for (final e in k.tampak()) [e.e, e.j['v']]],
          'state': k.hidup.j,
          'set': k.setelan?.j,
          'open': [for (final MapEntry(key: c, value: o) in k.buka.entries) {'call': c, 'title': o.judul, 'tool': o.alat, 'at': o.waktu, 'out': o.keluaran}],
          'text': k.tulisan,
          'thought': k.pikiran,
          'question': k.tanya == null ? null : {for (final n in ['q', 'kind', 'at', 'until', 'card']) if (n != 'until' || k.tanya!.sampai != null) n: k.tanya!.j[n]},
          'closed': k.tertutup?['q'],
          'queue': [for (final a in k.antrean) a.j],
          'jobs': [for (final j in k.latar.values) j.j],
          'agents': [for (final a in k.subagent.values) a.j],
          'tests': k.tes == null ? null : {'command': k.tes!.perintah, 'tail': k.tes!.ekor},
          'stages': {for (final MapEntry(:key, :value) in k.tahap.entries) key: [value.tahap, value.e]},
          'notices': [for (final n in k.kabar) {'code': n.kode, 'text': n.teks}],
          'terminal': k.terminal,
          'older': k.adaLama,
          'ready': k.siap,
          'gaps': k.lompat,
          'tip': k.ujung,
        };
        expect(jadi, x['after']);
      });
    }
  });

  test('sidik kartu sama', () {
    for (final x in (jsonDecode(contoh('sidik.json')) as List).cast<Map<String, Object?>>()) {
      final k = Kartu(x['card']! as Isi);
      expect(teksKartu(k), x['text']);
      expect(sidikKartu(k), x['seen']);
    }
  });

  test('empat kata, ikatan, dan tautan sama', () {
    final x = jsonDecode(contoh('pasangan.json')) as Map<String, Object?>;
    expect(kataPasangan.length, 2048);
    expect(sha256.convert(utf8.encode(kataPasangan.join(' '))).toString(), x['words']);
    for (final p in (x['pairs']! as List).cast<Map<String, dynamic>>()) {
      expect(ikatan(p['noncePhone'] as String, p['phone'] as String), p['commit']);
      expect(empatKata(host: p['host'] as String, sekali: p['once'] as String, hp: p['phone'] as String, acakHp: p['noncePhone'] as String, acakServer: p['nonceServer'] as String), p['words']);
    }
    for (final l in (x['links']! as List).cast<Map<String, dynamic>>()) {
      final t = Tautan.baca(l['text'] as String);
      final jadi = t == null
          ? null
          : {'address': t.alamat, 'port': t.port, 'user': t.akun, 'hostType': t.jenisHost, 'hostPrint': t.sidikHost, 'name': t.nama, 'until': t.sampai, 'seed': heksa(t.benih)};
      expect(jadi, l['read'], reason: l['text'] as String);
    }
  });
}
