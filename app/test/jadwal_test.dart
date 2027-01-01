/// Pesan terjadwal di HP: hitungan waktu WIB, kirim nanti dari kolom tulis, daftar, pengaturannya, dan server lama.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart';
import 'package:griphub_code/bagian/isi_dok.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/jadwal.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/info_chat.dart';
import 'package:griphub_code/layar/jadwal.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

int pada(String s) => DateTime.parse('$s:00+07:00').millisecondsSinceEpoch;

/// Rabu, 23 Desember 2026, 14.04 WIB.
final kini = pada('2026-12-23T14:04');

Isi jadwal(String id, String teks, {String? nama, Isi? waktu, String? chat, String izin = 'ask', bool nyala = true, Object? berikut = 0, Isi lain = const {}}) => {
      'id': id, 'name': nama ?? teks, 'text': teks, 'chat': chat, 'title': ?(chat == null ? null : 'Tambah ekspor CSV'), 'folder': '/home/kamu/toko-kopi',
      'when': waktu ?? {'kind': 'daily', 'time': '02:00'}, 'credits': 10, 'minutes': 30, 'perm': izin, 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false,
      'on': nyala, 'next': berikut == 0 ? pada('2026-12-24T02:00') : berikut, 'fails': 0, ...lain,
    };

final contoh = [
  jadwal('j_1', 'Jalankan semua tes dan perbaiki yang gagal', nama: 'Tes malam', lain: {'last': {'at': pada('2026-12-23T02:00'), 'over': 'ok', 'chat': chatA}}),
  jadwal('j_2', 'Lanjutkan setelah batas harian pulih', chat: chatA, waktu: {'kind': 'once', 'at': pada('2026-12-24T00:05')}, berikut: pada('2026-12-24T00:05')),
  jadwal('j_3', 'Cek dependency yang usang', waktu: {'kind': 'weekly', 'time': '07:00', 'day': 1}, izin: 'read', nyala: false, berikut: pada('2026-12-28T07:00'), lain: {'why': 'failed', 'last': {'at': pada('2026-12-21T07:00'), 'over': 'failed', 'text': 'Saldo kredit habis'}}),
];

Isi _jenis(String id, String dari, String nama, String guna, {bool ubah = false, bool kalah = false}) => {'id': id, 'from': dari, 'name': nama, 'about': guna, 'profile': ubah ? 'full' : 'read', 'model': 'auto', 'commands': <String>[], 'paths': <String>[], if (kalah) 'hidden': true};
final jenisAgent = [
  _jenis('reader', 'builtin', 'Pembaca', 'Mencari dan membaca, tanpa mengubah apa pun'),
  _jenis('worker', 'builtin', 'Pekerja', 'Mengerjakan bagian yang bisa dipisah', ubah: true),
  _jenis('reviewer', 'builtin', 'Peninjau', 'Memeriksa perubahan sebelum di-commit'),
  _jenis('penulis-panduan', 'mine', 'Penulis panduan', 'Memperbarui panduan setelah fiturnya berubah', ubah: true),
  _jenis('tertutup', 'mine', 'Tertutup', 'Kalah dari milik folder', kalah: true),
];
const kuasaAgent = ['schedule', 'automation', 'check', 'info', 'bypass', 'agent.kinds', 'automation.agent'];

class Meja {
  Meja({List<Isi>? isi, this.khusus = false, this.bypass = true, Iterable<String> bisa = const ['schedule', 'info', 'bypass'], bool en = false, Map<String, String> setelan = const {'baru:folder': '/home/kamu/pakar'}}) {
    this.isi = [...isi ?? contoh];
    p = Panggung(en: en, setelan: setelan);
    Berjalan.jam = () => kini;
    p.sapa(bisa);
    Berjalan.selisih = 0;
    p.hub.jawab = jawab;
    p.pesan(beranda);
  }
  late final Panggung p;
  late List<Isi> isi;
  final bool khusus, bypass;
  String? tolak;
  List<Isi> riwayat = const [];
  Object? jawab(Isi m) {
    if (m['t'] == 'schedules') return {'items': [for (final x in isi) if (m['chat'] == null || x['chat'] == m['chat']) x], 'custom': khusus, 'bypass': bypass, 'credits': 10, 'minutes': 30};
    if (m['t'] == 'schedule.save') {
      if (tolak case final x?) return {'t': 'error', 're': m['id'], 'code': 'choice', 'text': x};
      final w = WaktuJadwal.dari((m['when']! as Map).cast());
      final x = jadwal(m['sched'] as String? ?? 'j_9', m['text']! as String, waktu: w.isi, chat: m['chat'] as String?, izin: m['perm']! as String, berikut: w.berikut(kini));
      isi = [...isi.where((y) => y['id'] != x['id']), x];
      return {'item': x};
    }
    if (m['t'] == 'agent.kinds') return {'folder': m['folder'], 'state': 'trusted', 'kinds': jenisAgent, 'bad': <Isi>[]};
    if (m['t'] == 'schedule.history') return {'items': riwayat};
    if (m['t'] == 'schedule.allow') {
      isi = [for (final x in isi) if (x['id'] != m['sched']) x else {...x, 'allow': [...x['allow']! as List, m['rule']]}];
      return <String, Object?>{};
    }
    if (m['t'] == 'schedule.do' && m['do'] == 'run') {
      final x = {'at': kini, 'over': 'running', 'chat': chatA, 'manual': true};
      riwayat = [x, ...riwayat];
      isi = [for (final y in isi) if (y['id'] != m['sched']) y else {...y, 'last': x}];
      return <String, Object?>{};
    }
    if (m['t'] == 'schedule.do') {
      isi = [for (final x in isi) if (x['id'] != m['sched']) x else if (m['do'] != 'remove') {...x, 'on': m['do'] != 'pause'}..remove('why')];
      return <String, Object?>{};
    }
    return null;
  }

  List<Isi> minta(String t) => [for (final m in p.hub.terkirim) if (m['t'] == t) m];
}

Future<void> maju(WidgetTester t, [int ms = 350]) async {
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<void> ketuk(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pump();
  await t.tap(f);
  await maju(t);
}

LayarChat chat(Meja m, Naskah n) {
  final r = m.p.server.buka(n.chat);
  m.p.pesan(n.pesan);
  return LayarChat(ruang: r);
}

void main() {
  group('waktu', () {
    test('jam yang ditulis orang', () {
      for (final (s, h) in [('7', '07:00'), ('07.00', '07:00'), ('7:30', '07:30'), ('0730', '07:30'), ('730', '07:30'), (' 23.59 ', '23:59'), ('24.00', null), ('7.60', null), ('', null), ('pagi', null), ('7.5', null)]) {
        expect(bacaJam(s), h, reason: s);
      }
    });

    test('berikutnya menurut WIB, juga saat tanggal UTC-nya masih kemarin', () {
      expect(const WaktuJadwal.rutin('daily', '02:00').berikut(pada('2026-12-31T23:00')), pada('2027-01-01T02:00'));
      expect(const WaktuJadwal.rutin('daily', '02:00').berikut(pada('2026-12-24T02:00')), pada('2026-12-25T02:00'));
      expect(const WaktuJadwal.rutin('workdays', '07:00').berikut(pada('2026-12-25T07:00')), pada('2026-12-28T07:00'));
      expect(const WaktuJadwal.rutin('weekly', '02:00', 1).berikut(pada('2026-12-27T12:00')), pada('2026-12-28T02:00'));
      expect(const WaktuJadwal.rutin('weekly', '07:00', 1).berikut(pada('2026-12-28T07:00')), pada('2027-01-04T07:00'));
      expect(WaktuJadwal.sekali(kini).berikut(kini), isNull);
    });

    test('pilihan cepat: nanti malam hilang setelah lewat, dan batas harian hanya kalau dipakai', () {
      expect(waktuCepat(kini, batasHarian: true), [('sejam', kini + 3600000), ('malam', pada('2026-12-23T22:00')), ('pagi', pada('2026-12-24T07:00')), ('pulih', pada('2026-12-24T00:05'))]);
      expect([for (final (x, _) in waktuCepat(pada('2026-12-23T22:00'), batasHarian: false)) x], ['sejam', 'pagi']);
    });

    test('kalimatnya', () {
      expect(t0.padaJadwal(pada('2026-12-23T22:00'), kini), 'hari ini 22.00');
      expect(t0.padaJadwal(pada('2026-12-24T07:00'), kini), 'besok 07.00');
      expect(t0.padaJadwal(pada('2027-01-04T02:00'), kini), 'Sen 4 Jan 2027 02.00');
      expect(t0.waktuJadwal(const WaktuJadwal.rutin('weekly', '07:00', 1), kini), 'Setiap Senin 07.00');
      expect(Teks.inggris.waktuJadwal(const WaktuJadwal.rutin('workdays', '07:00'), kini), 'Workdays 07:00');
      expect(t0.waktuJadwal(const WaktuJadwal.selang(30, mulai: '08:00', sampai: '22:00', banyakHari: [1, 5]), kini), 'Setiap 30 menit dari 08.00 sampai 22.00, hanya Sen, Jum');
      expect(t0.waktuJadwal(const WaktuJadwal.selang(90), kini), 'Setiap 1 jam 30 menit');
      expect(t0.waktuJadwal(const WaktuJadwal.banyak([0, 1], ['08:00', '20:00']), kini), 'Setiap Sen, Min 08.00, 20.00');
    });

    test('selang dan beberapa jam: sama dengan hitungan server, juga yang melewati tengah malam', () {
      const siang = WaktuJadwal.selang(30, mulai: '08:00', sampai: '22:00'), malam = WaktuJadwal.selang(60, mulai: '22:00', sampai: '02:00', banyakHari: [5]);
      expect(siang.berikut(kini), pada('2026-12-23T14:30'));
      expect(siang.berikut(pada('2026-12-23T22:00')), pada('2026-12-24T08:00'));
      expect(siang.kaliSehari, 29);
      // Putaran Jumat malam masih berjalan Sabtu dini hari.
      expect(malam.berikut(pada('2026-12-26T01:00')), pada('2026-12-26T02:00'));
      expect(malam.berikut(pada('2026-12-26T02:00')), pada('2027-01-01T22:00'));
      expect(const WaktuJadwal.selang(5).kaliSehari, 288);
      expect(const WaktuJadwal.banyak([3], ['20:00', '08:00']).berikut(kini), pada('2026-12-23T20:00'));
      for (final w in const [siang, malam, WaktuJadwal.banyak([0], ['08:00'])]) {
        expect(WaktuJadwal.dari(w.isi).isi, w.isi);
      }
    });
  });

  test('bentuk pesannya sama dengan protokol: yang salah tidak pernah dikirim', () {
    const benar = {'t': 'schedule.save', 'id': 1, 'text': 'x', 'folder': '/x', 'when': {'kind': 'weekly', 'time': '02:00', 'day': 0}, 'credits': 10, 'minutes': 30, 'perm': 'ask', 'allow': ['npm test'], 'late': 'run', 'branch': true, 'model': 'auto', 'thinking': 'high'};
    expect(() => dariHp(benar, ''), returnsNormally);
    expect(() => dariHp({...benar, 'perm': 'semua'}, ''), throwsA(isA<BentukSalah>()));
    expect(() => dariHp({...benar, 'when': {'kind': 'cron'}}, ''), throwsA(isA<BentukSalah>()));
  });

  group('kirim nanti', () {
    testWidgets('tombol kirim ditahan di chat: disimpan server dengan batasnya, lalu kolomnya kosong', (t) async {
      final m = Meja();
      await pasang(t, m.p, chat(m, selesai()));
      await t.enterText(find.byType(TextField), 'lanjutkan besok');
      await maju(t);
      await t.longPress(find.byType(TombolKirim));
      await maju(t);
      expect(find.text('besok 07.00'), findsOneWidget);
      expect(find.text('Setelah batas harian pulih'), findsOneWidget);
      expect(find.textContaining('setelah 10 kredit'), findsOneWidget);
      await t.tap(find.text('Besok pagi'));
      await maju(t);
      final x = m.minta('schedule.save').single;
      expect([x['text'], x['chat'], x['folder'], x['when'], x['credits'], x['minutes'], x['perm']], ['lanjutkan besok', chatA, null, {'kind': 'once', 'at': pada('2026-12-24T07:00')}, 10, 30, 'ask']);
      expect(m.minta('prompt'), isEmpty);
      expect(t.widget<TextField>(find.byType(TextField)).controller!.text, '');
      expect(find.text('Dijadwalkan besok 07.00'), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('ditolak server: tulisannya tetap ada, dan sebabnya tampil', (t) async {
      final m = Meja()..tolak = 'Sudah ada 50 jadwal.';
      await pasang(t, m.p, chat(m, selesai()));
      await t.enterText(find.byType(TextField), 'lanjutkan besok');
      await maju(t);
      await t.longPress(find.byType(TombolKirim));
      await maju(t);
      await t.tap(find.text('Besok pagi'));
      await maju(t);
      expect(find.text('Sudah ada 50 jadwal.'), findsOneWidget);
      expect(t.widget<TextField>(find.byType(TextField)).controller!.text, 'lanjutkan besok');
      await bongkar(t);
    });

    testWidgets('di beranda: menjadi chat baru di folder itu, dengan model pilihan chat baru', (t) async {
      final m = Meja(setelan: {'baru:folder': '/home/kamu/pakar', 'baru:model': 'glm-5.2', 'baru:berpikir': 'high'});
      await pasang(t, m.p, LayarBeranda(server: m.p.server, kini: kiniUji));
      await t.enterText(find.byType(TextField), 'ringkas commit kemarin');
      await maju(t);
      await t.longPress(find.byType(TombolKirim));
      await maju(t);
      await t.tap(find.text('Nanti malam'));
      await maju(t);
      final x = m.minta('schedule.save').single;
      expect([x['chat'], x['folder'], x['model'], x['thinking'], (x['when']! as Map)['at']], [null, '/home/kamu/pakar', 'glm-5.2', 'high', pada('2026-12-23T22:00')]);
      expect(m.minta('chat.new'), isEmpty);
      await bongkar(t);
    });

    testWidgets('endpoint khusus dibatasi waktunya, tanpa batas harian', (t) async {
      final m = Meja(khusus: true);
      await pasang(t, m.p, chat(m, selesai()));
      await t.enterText(find.byType(TextField), 'x');
      await maju(t);
      await t.longPress(find.byType(TombolKirim));
      await maju(t);
      expect(find.textContaining('setelah 30 menit'), findsOneWidget);
      expect(find.text('Setelah batas harian pulih'), findsNothing);
      await bongkar(t);
    });

    testWidgets('server lama: menahan tombol kirim tidak menawarkan apa pun', (t) async {
      final m = Meja(bisa: const ['info']);
      await pasang(t, m.p, chat(m, selesai()));
      await t.enterText(find.byType(TextField), 'x');
      await maju(t);
      expect(t.widget<TombolKirim>(find.byType(TombolKirim)).onTahan, isNull);
      await bongkar(t);
    });
  });

  group('daftar', () {
    testWidgets('menurut chat dan seluruh server; sakelarnya menjeda dan melanjutkan', (t) async {
      final m = Meja();
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini));
      await maju(t);
      expect(find.textContaining('Setiap hari 02.00 · Berikutnya besok 02.00'), findsOneWidget);
      expect(find.textContaining('Chat baru di toko-kopi · 10 kredit · Tanya'), findsOneWidget);
      expect(find.textContaining('Dijeda setelah 3 kali gagal'), findsOneWidget);
      await t.tap(find.byType(Saklar).first);
      await maju(t);
      expect([m.minta('schedule.do').single['sched'], m.minta('schedule.do').single['do']], ['j_1', 'pause']);
      expect(find.textContaining('Setiap hari 02.00 · Dijeda'), findsOneWidget);
      await t.tap(find.byType(Saklar).last);
      await maju(t);
      expect([m.minta('schedule.do').last['sched'], m.minta('schedule.do').last['do']], ['j_3', 'resume']);
      await bongkar(t);

      final n = Meja();
      await pasang(t, n.p, LayarJadwal(server: n.p.server, chat: chatA, kini: kini));
      await maju(t);
      expect(n.minta('schedules').last['chat'], chatA);
      expect(find.byType(Saklar), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('dibuka dari Info chat dan Pengaturan, dan tidak ada di server lama', (t) async {
      for (final ada in [true, false]) {
        final m = Meja(bisa: [if (ada) 'schedule', 'info']);
        await pasang(t, m.p, LayarPengaturan(server: m.p.server), ukuran: const Size(390, 3000));
        await maju(t);
        expect(find.text('Otomasi'), ada ? findsOneWidget : findsNothing);
        await bongkar(t);
      }
      final m = Meja();
      final lama = m.p.hub.jawab;
      m.p.hub.jawab = (x) => x['t'] == 'chat.info' ? {'context': null, 'cost': {'rows': <Object?>[], 'purposes': <Object?>[], 'total': 0, 'estimated': false}, 'folder': '/x', 'messages': 1, 'prompt': ''} : lama!(x);
      final r = m.p.server.buka(chatA);
      m.p.pesan(selesai().pesan);
      await pasang(t, m.p, LayarInfo(ruang: r, kini: kiniUji), ukuran: const Size(390, 2000));
      await maju(t);
      await ketuk(t, find.text('Otomasi'));
      expect(find.text('Lanjutkan setelah batas harian pulih'), findsOneWidget);
      expect(find.text('Tes malam'), findsNothing);
      await bongkar(t);
    });
  });

  group('mengatur', () {
    const tinggi = Size(390, 2200);
    testWidgets('jadwal baru yang rutin, dengan semua pilihannya', (t) async {
      final m = Meja();
      await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), folder: '/home/kamu/pakar', kini: kini), ukuran: tinggi);
      Tombol simpan() => t.widget<Tombol>(find.widgetWithText(Tombol, 'Jadwalkan'));
      expect(simpan().onTap, isNull, reason: 'pesannya masih kosong');
      final kolom = find.byType(TextField);
      await t.enterText(kolom.at(0), 'cek dependency');
      await ketuk(t, find.text('Setiap minggu'));
      await ketuk(t, find.widgetWithText(Cip, 'Senin'));
      await t.enterText(kolom.at(1), '25');
      await maju(t);
      expect(find.text(t0.jadwalJamSalah), findsOneWidget);
      expect(simpan().onTap, isNull);
      await t.enterText(kolom.at(1), '7');
      await maju(t);
      expect(find.text('Berikutnya Sen 28 Des 07.00'), findsOneWidget);
      await t.enterText(kolom.at(2), '0');
      await maju(t);
      expect(find.text(t0.jadwalBatasSalah), findsOneWidget);
      expect(simpan().onTap, isNull);
      await t.enterText(kolom.at(2), '2,5');
      await maju(t);
      await ketuk(t, find.text('Hanya baca dan tes'));
      await ketuk(t, find.text('Perintah yang diizinkan'));
      await t.enterText(find.byType(TextField).last, 'npm outdated\n\n npm test ');
      await maju(t);
      await ketuk(t, find.text('Simpan'));
      expect(find.text('npm outdated, npm test'), findsOneWidget);
      await ketuk(t, find.text('Cabang sendiri'));
      await ketuk(t, find.text('Kalau agent bertanya'));
      await ketuk(t, find.text('Pakai yang disarankan setelah 15 menit'));
      await ketuk(t, find.text('Kalau server mati saat waktunya tiba'));
      await ketuk(t, find.text('Jalankan sekali begitu server hidup'));
      await ketuk(t, find.text('Jadwalkan'));
      final x = {...m.minta('schedule.save').single}..remove('t')..remove('id');
      expect(x, {
        'text': 'cek dependency', 'folder': '/home/kamu/pakar', 'when': {'kind': 'weekly', 'time': '07:00', 'day': 1}, 'credits': 2.5, 'minutes': 30, 'perm': 'read', 'allow': ['npm outdated', 'npm test'], //
        'answer': 15, 'late': 'run', 'branch': true,
      });
      await bongkar(t);
    });

    testWidgets('Bypass: harus diizinkan server, dibenarkan, dan dibuka dengan kunci HP', (t) async {
      for (final (boleh, kunci, jadi) in [(false, true, false), (true, false, false), (true, true, true)]) {
        final m = Meja(bypass: boleh);
        m.p.hp.kunci = kunci;
        await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), folder: '/x', teks: 'x', kini: kini), ukuran: tinggi);
        await ketuk(t, find.text('Bypass'));
        if (boleh) {
          expect(find.textContaining('tidak ada yang menungguinya'), findsOneWidget);
          await ketuk(t, find.text(t0.bypassYa));
        } else {
          expect(find.text(t0.bypassCaraJudul), findsOneWidget);
          await ketuk(t, find.text(t0.aTutup));
        }
        await ketuk(t, find.text('Jadwalkan'));
        expect(m.minta('schedule.save').single['perm'], jadi ? 'bypass' : 'ask');
        await bongkar(t);
      }
    });

    testWidgets('mengubah yang ada: hanya yang disentuh yang berubah, lalu dihapus', (t) async {
      final m = Meja();
      m.isi = [{...m.isi[0], 'answer': 45, 'allow': ['npm test'], 'late': 'run', 'credits': 4, 'model': 'glm-5.2'}];
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.text('Tes malam'));
      expect(find.text('Pakai yang disarankan setelah 45 menit'), findsOneWidget);
      expect(find.text('glm-5.2'), findsOneWidget);
      await t.enterText(find.byType(TextField).at(1), '03.30');
      await maju(t);
      await ketuk(t, find.text('Simpan'));
      final x = {...m.minta('schedule.save').single}..remove('t')..remove('id');
      expect(x, {
        'sched': 'j_1', 'name': 'Tes malam', 'text': contoh[0]['text'], 'folder': '/home/kamu/toko-kopi', 'when': {'kind': 'daily', 'time': '03:30'}, 'credits': 4, 'minutes': 30, 'perm': 'ask', 'allow': ['npm test'], //
        'answer': 45, 'late': 'run', 'branch': false, 'model': 'glm-5.2',
      });
      expect(find.textContaining('Setiap hari 03.30'), findsWidgets, reason: 'daftarnya langsung diperbarui');
      await t.pump(const Duration(seconds: 5));
      await ketuk(t, find.byType(Saklar).first);
      await ketuk(t, find.textContaining('Jalankan semua tes'));
      await ketuk(t, find.text('Hapus otomasi'));
      await ketuk(t, find.text('Hapus'));
      expect(m.minta('schedule.do').last['do'], 'remove');
      expect(find.text(t0.jadwalKosong), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('yang sekali dan sudah lewat harus diberi waktu baru', (t) async {
      final m = Meja();
      final x = jadwal('j_4', 'lanjut', waktu: {'kind': 'once', 'at': pada('2026-12-23T09:00')}, nyala: false, berikut: null);
      m.isi = [x];
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini));
      await maju(t);
      expect(find.byType(Saklar), findsNothing);
      expect(find.textContaining('Selesai'), findsOneWidget);
      await ketuk(t, find.text('lanjut'));
      expect(find.text('Berikutnya besok 09.00'), findsOneWidget);
      await ketuk(t, find.widgetWithText(Cip, 'Hari ini'));
      expect(find.text(t0.jadwalLewat), findsOneWidget);
      await bongkar(t);
    });
  });

  const baru = ['schedule', 'automation', 'info', 'bypass'];
  final jalan = <Isi>[
    {'at': pada('2026-12-23T02:00'), 'over': 'ok', 'chat': chatA, 'credits': 0.9, 'ms': 240000, 'refused': [{'what': 'git push origin main', 'rule': 'git push origin main'}, {'what': 'contoh.com'}]},
    {'at': pada('2026-12-22T14:10'), 'over': 'ok', 'chat': chatA, 'credits': 1.2, 'ms': 190000, 'manual': true},
    {'at': pada('2026-12-22T02:00'), 'over': 'failed', 'chat': chatA, 'credits': 0.1, 'ms': 4000, 'text': 'Saldo kredit habis'},
    {'at': pada('2026-12-21T02:00'), 'over': 'skipped'},
  ];
  final otomasi = [
    {...contoh[0], 'need': 'deny', 'perDay': 30, 'today': {'credits': 2.1, 'runs': 2}, 'last': jalan.first},
    {...jadwal('j_5', 'Perbarui dependency yang usang', nama: 'Dependency'), 'need': 'wait', 'today': {'credits': 0.4, 'runs': 1}, 'last': {'at': pada('2026-12-23T14:00'), 'over': 'running', 'chat': chatA}, 'asks': {'chat': chatA, 'at': pada('2026-12-23T14:02'), 'line': 'Perintah: npm install express@5'}},
    contoh[2],
  ];

  group('otomasi', () {
    const tinggi = Size(390, 2400);
    testWidgets('daftar: yang perlu kamu di atas, lalu yang aktif dan yang berhenti, dengan kredit hari ini', (t) async {
      final m = Meja(bisa: baru, isi: otomasi);
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini), ukuran: tinggi);
      await maju(t);
      expect(find.text('2,5 kredit hari ini'), findsOneWidget);
      expect(find.text('3 kali bekerja'), findsOneWidget);
      double y(String x) => t.getTopLeft(find.text(x)).dy;
      expect(y('Perlu kamu') < y('Dependency') && y('Dependency') < y('Aktif') && y('Aktif') < y('Tes malam') && y('Tes malam') < y('Berhenti'), isTrue);
      expect(find.textContaining('Menunggu jawabanmu sejak hari ini 14.02'), findsOneWidget);
      expect(find.textContaining('2,1 dari 30 kredit hari ini'), findsOneWidget);
      expect(find.textContaining('2 langkah ditolak'), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('rincian: riwayatnya, mengizinkan yang ditolak, dan menjalankannya sekarang', (t) async {
      final m = Meja(bisa: baru, isi: otomasi)..riwayat = jalan;
      await pasang(t, m.p, LayarOtomasi(server: m.p.server, id: 'j_1', nama: 'Tes malam', kini: kini), ukuran: tinggi);
      await maju(t);
      expect(find.text('10 kredit sekali jalan, 30 sehari'), findsOneWidget);
      expect(find.textContaining('Bila butuh izin: tolak dan lanjutkan'), findsOneWidget);
      expect(find.textContaining('0,9 kredit'), findsOneWidget);
      expect(find.textContaining('dijalankan sendiri'), findsOneWidget);
      expect(find.text('Dilewati'), findsOneWidget);
      // Yang tidak punya aturan tidak ditawarkan.
      expect(find.textContaining('Izinkan '), findsOneWidget);
      await ketuk(t, find.text('Izinkan git push origin main'));
      expect([m.minta('schedule.allow').single['sched'], m.minta('schedule.allow').single['rule']], ['j_1', 'git push origin main']);
      expect(find.textContaining('Izinkan '), findsNothing);
      await ketuk(t, find.text('Jalankan sekarang'));
      expect([m.minta('schedule.do').single['sched'], m.minta('schedule.do').single['do']], ['j_1', 'run']);
      expect(t.widget<Tombol>(find.widgetWithText(Tombol, 'Sedang jalan')).onTap, isNull);
      // Selagi jalan, isinya diambil lagi sendiri sampai selesai.
      m.riwayat = [{...m.riwayat.first, 'over': 'ok', 'credits': 0.3, 'ms': 5000}, ...jalan];
      await t.pump(const Duration(seconds: 5));
      await maju(t);
      expect(find.widgetWithText(Tombol, 'Jalankan sekarang'), findsOneWidget);
      final n = m.minta('schedule.history').length;
      await t.pump(const Duration(seconds: 20));
      expect(m.minta('schedule.history').length, n);
      await bongkar(t);
    });

    testWidgets('mengatur: batas sehari dan yang dilakukan bila butuh izin, hanya untuk yang mengenalnya', (t) async {
      final m = Meja(bisa: baru);
      await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), folder: '/home/kamu/pakar', teks: 'cek', kini: kini), ukuran: const Size(390, 2600));
      bool dipilih(String x) => t.widget<BarisMenu>(find.widgetWithText(BarisMenu, x).first).terpilih;
      expect(find.text(t0.batasSehari), findsNothing);
      expect(dipilih('Tunggu jawabanku'), isTrue);
      await ketuk(t, find.text('Setiap hari'));
      expect(dipilih('Tolak langkah itu dan lanjutkan'), isTrue);
      await t.enterText(find.byType(TextField).at(1), '02.00');
      await t.enterText(find.byType(TextField).at(3), 'x');
      await maju(t);
      expect(t.widget<Tombol>(find.widgetWithText(Tombol, 'Jadwalkan')).onTap, isNull);
      await t.enterText(find.byType(TextField).at(3), '30');
      await maju(t);
      await ketuk(t, find.text('Tunggu jawabanku').first);
      await ketuk(t, find.text('Jadwalkan'));
      final x = m.minta('schedule.save').single;
      expect([x['perDay'], x['need']], [30, 'wait']);
      await bongkar(t);
    });

    testWidgets('di chat: langkah yang dilewati disebut, dan bisa diizinkan dari sana', (t) async {
      final m = Meja(bisa: baru, isi: otomasi);
      final n = Naskah(chatA)
        ..entri([{'k': 'user', 'text': 'Jalankan semua tes', 'ref': 'j_1_mk3f', 'job': {'name': 'Tes malam', 'at': pada('2026-12-23T02:00')}}])
        ..entri([{'k': 'call', 'call': 'c1', 'title': r'$ git push origin main', 'tool': 'bash'}])
        ..entri([{'k': 'result', 'call': 'c1', 'ok': false, 'state': 'denied', 'auto': true}])
        ..teks('Semua tes lulus. Belum dikirim ke GitHub.')
        ..usai(lain: {'job': 'Tes malam', 'refused': [{'what': 'git push origin main', 'rule': 'git push origin main'}]})
        ..hidup();
      await pasang(t, m.p, chat(m, n));
      await maju(t);
      expect(find.text('Izinkan git push origin main'), findsOneWidget);
      await ketuk(t, find.text('Izinkan git push origin main'));
      expect(m.minta('schedule.allow').single['sched'], 'j_1');
      expect(find.text('Izinkan git push origin main'), findsNothing);
      await bongkar(t);
    });
  });

  // --- perintah yang dijalankan server sendiri ---
  const periksa = [...baru, 'check'];
  final jalanPeriksa = <Isi>[
    {'at': pada('2026-12-23T14:00'), 'over': 'quiet', 'code': 0, 'ms': 2100, 'out': '312 tes lulus'},
    {'at': pada('2026-12-23T13:30'), 'over': 'ok', 'chat': chatA, 'credits': 1.2, 'ms': 190000, 'code': 1, 'out': '2 gagal'},
    {'at': pada('2026-12-23T13:00'), 'over': 'quiet', 'code': 0, 'n': 11, 'since': pada('2026-12-23T08:00')},
  ];
  final perintah = [
    {...jadwal('j_6', 'Cari sebab tes gagal dan perbaiki', nama: 'Tes toko-kopi', waktu: {'kind': 'every', 'every': 30, 'from': '08:00', 'to': '22:00'}, berikut: pada('2026-12-23T14:30')), 'need': 'deny', 'perDay': 30, 'check': {'command': 'npm test', 'on': 'failed'}, 'today': {'credits': 1.2, 'runs': 1, 'checks': 12}, 'last': jalanPeriksa.first, 'work': jalanPeriksa[1]},
    {...jadwal('j_7', 'npm audit', nama: 'Audit keamanan', waktu: {'kind': 'days', 'days': [1, 4], 'times': ['08:00', '20:00']}, berikut: pada('2026-12-24T08:00')), 'only': true, 'check': {'command': 'npm audit', 'on': 'failed'}, 'today': {'credits': 0, 'runs': 1}, 'last': {'at': pada('2026-12-21T20:00'), 'over': 'failed', 'code': 1, 'ms': 1800, 'out': '3 vulnerabilities'}},
    {...jadwal('j_8', 'Rapikan hasil lint', waktu: {'kind': 'every', 'every': 60}, nyala: false, berikut: null), 'need': 'deny', 'perDay': 30, 'why': 'changed', 'check': {'command': './cek.sh', 'on': 'changed'}, 'today': {'credits': 0, 'runs': 0}},
  ];

  group('perintah tanpa agent', () {
    const tinggi = Size(390, 3200);
    LayarAturJadwal atur(Meja m, {Isi? awal}) => LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), awal: awal == null ? null : PesanTerjadwal(awal), folder: '/home/kamu/toko-kopi', kini: kini);
    Finder kolom(String petunjuk) => find.descendant(of: find.widgetWithText(KolomSatu, petunjuk), matching: find.byType(TextField));

    testWidgets('daftar: syaratnya disebut, yang dicek tanpa agent dihitung, dan yang skripnya berubah perlu kamu', (t) async {
      final m = Meja(bisa: periksa, isi: perintah);
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini), ukuran: tinggi);
      await maju(t);
      expect(find.text('1,2 kredit hari ini'), findsOneWidget);
      expect(find.text('1 kali bekerja. 12 kali dicek tanpa membangunkan agent. 1 kali menjalankan perintah saja'), findsOneWidget);
      expect(find.textContaining('Setiap 30 menit dari 08.00 sampai 22.00\nHanya bila npm test gagal\nBerikutnya hari ini 14.30\n1,2 dari 30 kredit hari ini\nTerakhir berhasil, hari ini 13.30'), findsOneWidget);
      expect(find.textContaining('Setiap Sen, Kam 08.00, 20.00\nPerintah saja\n'), findsOneWidget);
      expect(t.getTopLeft(find.text('Rapikan hasil lint')).dy, lessThan(t.getTopLeft(find.text('Aktif')).dy));
      expect(find.byType(Saklar), findsNWidgets(2), reason: 'yang harus disetujui lagi tidak cukup dinyalakan');
      await bongkar(t);
    });

    testWidgets('rincian: yang sepi disatukan, dan keluaran perintahnya bisa dibuka', (t) async {
      final m = Meja(bisa: periksa, isi: perintah)..riwayat = jalanPeriksa;
      await pasang(t, m.p, LayarOtomasi(server: m.p.server, id: 'j_6', nama: 'Tes toko-kopi', kini: kini), ukuran: tinggi);
      await maju(t);
      expect(find.text('Setiap 30 menit'), findsOneWidget);
      expect(find.text('Dari 08.00 sampai 22.00 WIB'), findsOneWidget);
      expect(find.text('Hanya bila perintah ini gagal'), findsOneWidget);
      expect(find.text('Perintahnya berhasil'), findsOneWidget);
      expect(find.text('11 kali perintahnya berhasil'), findsOneWidget);
      expect(find.text('08.00 - 13.00'), findsOneWidget);
      expect(find.text('Agent tidak dibangunkan'), findsNWidgets(2));
      await ketuk(t, find.text('Perintahnya berhasil'));
      expect(find.textContaining('312 tes lulus', findRichText: true), findsWidgets);
      await bongkar(t);
    });

    testWidgets('skripnya berubah: dibaca dan disetujui lagi dari rinciannya', (t) async {
      final m = Meja(bisa: periksa, isi: perintah);
      await pasang(t, m.p, LayarOtomasi(server: m.p.server, id: 'j_8', nama: 'Rapikan hasil lint', kini: kini), ukuran: const Size(390, 900));
      await maju(t);
      expect(find.byType(Saklar), findsNothing);
      await ketuk(t, find.text('Setujui lagi'));
      expect(find.text('./cek.sh'), findsWidgets);
      expect(m.minta('schedule.do'), isEmpty);
      await ketuk(t, find.widgetWithText(Tombol, 'Setujui'));
      expect(m.minta('schedule.do').single['do'], 'approve');
      expect(find.text('Jalankan sekarang'), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('perintah saja: hanya perintah, waktu, kabar, dan foldernya, lalu disetujui dulu', (t) async {
      final m = Meja(bisa: periksa);
      await pasang(t, m.p, atur(m), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.widgetWithText(Cip, 'Perintah saja'));
      for (final x in [t0.hanyaBila, t0.jadwalBatas(false), t0.jadwalIzin, t0.jadwalCabang, t0.jadwalJawab]) {
        expect(find.text(x), findsNothing, reason: x);
      }
      await t.enterText(kolom(t0.perintahPetunjuk), ' npm audit ');
      await ketuk(t, find.widgetWithText(Cip, 'Pilih hari'));
      await ketuk(t, find.widgetWithText(Cip, 'Senin'));
      await t.enterText(kolom(t0.jadwalJamBanyak), '8, 20.00');
      await maju(t);
      await ketuk(t, find.text(t0.kabariBila('changed')));
      await ketuk(t, find.widgetWithText(Tombol, 'Jadwalkan'));
      expect(m.minta('schedule.save'), isEmpty, reason: 'belum disetujui');
      expect(find.text('Izinkan jalan otomatis?'), findsOneWidget);
      expect(find.text('Di folder toko-kopi, setiap Sen, Rab 08.00, 20.00, paling lama 1 jam sekali jalan.'), findsOneWidget);
      await ketuk(t, find.widgetWithText(Tombol, 'Kembali'));
      expect(m.minta('schedule.save'), isEmpty);
      await ketuk(t, find.widgetWithText(Tombol, 'Jadwalkan'));
      await ketuk(t, find.widgetWithText(Tombol, 'Setujui'));
      final x = m.minta('schedule.save').single;
      expect(x['when'], {'kind': 'days', 'days': [1, 3], 'times': ['08:00', '20:00']});
      expect(x['check'], {'command': 'npm audit', 'on': 'changed', 'approved': true});
      expect([x['only'], x['text'], x['folder'], x['perm'], x.containsKey('perDay'), x.containsKey('model')], [true, 'npm audit', '/home/kamu/toko-kopi', 'ask', false, false]);
      await bongkar(t);
    });

    testWidgets('selang dengan syarat: batas sehari diusulkan dan wajib, dan perintah yang sama tidak ditanyakan lagi', (t) async {
      final m = Meja(bisa: periksa, isi: perintah);
      await pasang(t, m.p, atur(m), ukuran: tinggi);
      await maju(t);
      await t.enterText(find.byType(TextField).first, 'Perbaiki tesnya');
      await ketuk(t, find.widgetWithText(Cip, 'Selang'));
      expect(find.textContaining('48 kali sehari'), findsOneWidget);
      final sehari = kolom('30');
      expect(t.widget<TextField>(sehari).controller!.text, '30', reason: 'tiga kali batas sekali jalan');
      await ketuk(t, find.widgetWithText(Cip, t0.antaraJam));
      expect(find.textContaining('29 kali sehari'), findsOneWidget);
      await ketuk(t, find.text(t0.syarat('failed')));
      expect(t.widget<Tombol>(find.widgetWithText(Tombol, 'Jadwalkan')).onTap, isNull, reason: 'perintahnya belum ditulis');
      await t.enterText(kolom(t0.syaratPetunjuk), 'npm test');
      await t.enterText(sehari, '');
      await maju(t);
      expect(t.widget<Tombol>(find.widgetWithText(Tombol, 'Jadwalkan')).onTap, isNull, reason: 'selang tanpa batas sehari');
      await t.enterText(sehari, '20');
      await maju(t);
      await ketuk(t, find.widgetWithText(Tombol, 'Jadwalkan'));
      await ketuk(t, find.widgetWithText(Tombol, 'Setujui'));
      final x = m.minta('schedule.save').single;
      expect(x['when'], {'kind': 'every', 'every': 30, 'from': '08:00', 'to': '22:00'});
      expect([x['check'], x['perDay'], x.containsKey('only')], [{'command': 'npm test', 'on': 'failed', 'approved': true}, 20, false]);
      await bongkar(t);

      await pasang(t, m.p, atur(m, awal: perintah[0]), ukuran: tinggi);
      await maju(t);
      await t.enterText(find.byType(TextField).first, 'Perbaiki tesnya sekarang');
      await maju(t);
      await ketuk(t, find.widgetWithText(Tombol, 'Simpan'));
      expect(m.minta('schedule.save').last['check'], {'command': 'npm test', 'on': 'failed'});
      await bongkar(t);
    });

    testWidgets('dikerjakan subagent: dipilih dari yang ada di folder itu, tersimpan, dan bisa dikembalikan ke agent utama', (t) async {
      final m = Meja(bisa: kuasaAgent);
      await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), folder: '/home/kamu/pakar', teks: 'Perbarui panduan', kini: kini), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.widgetWithText(Cip, 'Setiap hari'));
      await ketuk(t, find.text('Dikerjakan oleh: Agent utama'));
      expect(m.minta('agent.kinds').single['folder'], '/home/kamu/pakar');
      expect(find.text('Tertutup'), findsNothing, reason: 'yang kalah nama tidak dipakai');
      await ketuk(t, find.text('Penulis panduan'));
      expect(find.text('Dikerjakan Penulis panduan'), findsOneWidget);
      expect(find.text(t0.olehSubagentIsi), findsOneWidget);
      await ketuk(t, find.widgetWithText(Tombol, 'Jadwalkan'));
      expect(m.minta('schedule.save').single['agent'], 'penulis-panduan');
      await bongkar(t);

      final ada = {...contoh[0], 'agent': 'penulis-panduan', 'agentName': 'Penulis panduan'};
      await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), awal: PesanTerjadwal(ada), folder: '/home/kamu/pakar', kini: kini), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.widgetWithText(Tombol, 'Simpan'));
      expect(m.minta('schedule.save').last['agent'], 'penulis-panduan');
      await bongkar(t);
      await pasang(t, m.p, LayarAturJadwal(server: m.p.server, daftar: DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi), awal: PesanTerjadwal(ada), folder: '/home/kamu/pakar', kini: kini), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.text('Dikerjakan Penulis panduan'));
      await ketuk(t, find.text('Agent utama'));
      await ketuk(t, find.widgetWithText(Tombol, 'Simpan'));
      expect(m.minta('schedule.save').last['agent'], '');
      await bongkar(t);
    });

    testWidgets('subagent yang sudah tidak ada disebut di daftar, rincian, dan pengaturannya; server lama tidak menawarkannya', (t) async {
      final hilang = {...contoh[0], 'agent': 'ahli', 'agentName': null}, m = Meja(bisa: kuasaAgent, isi: [hilang]);
      await pasang(t, m.p, LayarJadwal(server: m.p.server, kini: kini), ukuran: tinggi);
      await maju(t);
      expect(find.textContaining('Subagent ahli sudah tidak ada'), findsOneWidget);
      await ketuk(t, find.text('Tes malam'));
      expect(find.text(t0.agentTiadaIsi), findsOneWidget);
      await ketuk(t, find.widgetWithText(Tombol, 'Ubah'));
      expect(find.text(t0.agentTiadaIsi), findsWidgets);
      await bongkar(t);
      final lama = Meja(bisa: periksa);
      await pasang(t, lama.p, atur(lama), ukuran: tinggi);
      await maju(t);
      expect(find.textContaining('Dikerjakan oleh'), findsNothing);
      await bongkar(t);
    });

    testWidgets('server yang belum mengenalnya tetap memakai pilihan lama', (t) async {
      final m = Meja(bisa: baru);
      await pasang(t, m.p, atur(m), ukuran: tinggi);
      await maju(t);
      for (final x in ['Perintah saja', 'Selang', 'Pilih hari', 'Hanya bila']) {
        expect(find.text(x), findsNothing);
      }
      expect(find.text('Setiap minggu'), findsOneWidget);
      await bongkar(t);
    });

    testWidgets('satu hari dan satu jam tetap ditulis sebagai mingguan', (t) async {
      final m = Meja(bisa: periksa);
      await pasang(t, m.p, atur(m, awal: contoh[2]), ukuran: tinggi);
      await maju(t);
      await ketuk(t, find.widgetWithText(Tombol, 'Simpan'));
      expect(m.minta('schedule.save').single['when'], {'kind': 'weekly', 'time': '07:00', 'day': 1});
      await bongkar(t);
    });
  });

  Naskah malam() => Naskah(chatA)
    ..entri([{'k': 'user', 'text': 'Jalankan semua tes dan perbaiki yang gagal', 'job': {'name': 'Tes malam', 'at': pada('2026-12-23T02:00')}}])
    ..entri([{'k': 'note', 'text': 'Pertanyaan agent dijawab', 'ask': {'items': [{'q': 'Pakai snapshot baru?', 'a': ['Ya']}], 'auto': true}}])
    ..teks('Semua tes lulus.')
    ..usai()
    ..hidup();

  testWidgets('di chat: pesannya bertanda terjadwal, dan jawaban otomatis disebut', (t) async {
    final m = Meja();
    await pasang(t, m.p, chat(m, malam()));
    await maju(t);
    expect(find.text('Otomasi · 02.00'), findsOneWidget);
    expect(find.text(t0.dijawabOtomatis), findsOneWidget);
    await bongkar(t);
  });

  group('gambar acuan', () {
    Future<void> foto(WidgetTester t, String nama) => expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama.png'));
    DaftarJadwal daftar(Meja m) => DaftarJadwal(m.jawab({'t': 'schedules'})! as Isi);
    for (final gelap in [true, false]) {
      final n = gelap ? '' : '-terang';
      testWidgets('semuanya$n', (t) async {
        final a = Meja();
        await pasang(t, a.p, chat(a, selesai()), gelap: gelap);
        await t.enterText(find.byType(TextField), 'Lanjutkan ke halaman laporan bulanan');
        await maju(t);
        await t.longPress(find.byType(TombolKirim));
        await maju(t);
        await foto(t, '88-kirim-nanti$n');
        await bongkar(t);

        final b = Meja();
        await pasang(t, b.p, LayarJadwal(server: b.p.server, kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '89-jadwal$n');
        await bongkar(t);

        final c = Meja();
        await pasang(t, c.p, LayarAturJadwal(server: c.p.server, daftar: daftar(c), awal: PesanTerjadwal(contoh[0]), kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '90-atur-jadwal$n');
        await bongkar(t);

        final e = Meja(bisa: baru, isi: otomasi);
        await pasang(t, e.p, LayarJadwal(server: e.p.server, kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '98-otomasi$n');
        await bongkar(t);

        final f = Meja(bisa: baru, isi: otomasi)..riwayat = jalan;
        await pasang(t, f.p, LayarOtomasi(server: f.p.server, id: 'j_1', nama: 'Tes malam', kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '99-rincian-otomasi$n');
        await bongkar(t);

        final g = Meja(bisa: baru, isi: otomasi);
        await pasang(t, g.p, LayarAturJadwal(server: g.p.server, daftar: daftar(g), awal: PesanTerjadwal(otomasi[0]), kini: kini), ukuran: const Size(390, 1700), gelap: gelap);
        await maju(t);
        await foto(t, '99-atur-otomasi$n');
        await bongkar(t);

        final h = Meja(bisa: periksa, isi: perintah);
        await pasang(t, h.p, LayarJadwal(server: h.p.server, kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '100-otomasi-perintah$n');
        await bongkar(t);

        final i = Meja(bisa: periksa, isi: perintah)..riwayat = jalanPeriksa;
        await pasang(t, i.p, LayarOtomasi(server: i.p.server, id: 'j_6', nama: 'Tes toko-kopi', kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '101-rincian-perintah$n');
        await bongkar(t);

        final j = Meja(bisa: periksa, isi: perintah);
        await pasang(t, j.p, LayarAturJadwal(server: j.p.server, daftar: daftar(j), awal: PesanTerjadwal(perintah[0]), kini: kini), ukuran: const Size(390, 2100), gelap: gelap);
        await maju(t);
        await foto(t, '102-atur-selang$n');
        await bongkar(t);

        final k = Meja(bisa: periksa, isi: perintah);
        await pasang(t, k.p, LayarAturJadwal(server: k.p.server, daftar: daftar(k), folder: '/home/kamu/toko-kopi', kini: kini), ukuran: const Size(390, 1150), gelap: gelap);
        await maju(t);
        await ketuk(t, find.widgetWithText(Cip, 'Perintah saja'));
        await t.enterText(find.byType(TextField).first, 'npm audit');
        await ketuk(t, find.widgetWithText(Cip, 'Setiap hari'));
        await foto(t, '103-perintah-saja$n');
        await ketuk(t, find.widgetWithText(Tombol, 'Jadwalkan'));
        await foto(t, '104-setujui-perintah$n');
        await bongkar(t);

        final agen = {...contoh[0], 'text': 'Perbarui panduan menurut perubahan hari ini', 'name': 'Panduan harian', 'perDay': 30, 'need': 'deny', 'today': {'credits': 2.1, 'runs': 1}, 'agent': 'penulis-panduan', 'agentName': 'Penulis panduan'};
        final l = Meja(bisa: kuasaAgent, isi: [agen, {...otomasi[2], 'agent': 'ahli', 'agentName': null}])..riwayat = jalan.sublist(1, 3);
        await pasang(t, l.p, LayarJadwal(server: l.p.server, kini: kini), gelap: gelap);
        await maju(t);
        await foto(t, '125-otomasi-subagent$n');
        await ketuk(t, find.text('Panduan harian'));
        await foto(t, '126-rincian-otomasi-subagent$n');
        await ketuk(t, find.widgetWithText(Tombol, 'Ubah'));
        await ketuk(t, find.text('Dikerjakan Penulis panduan'));
        await foto(t, '127-pilih-subagent$n');
        await bongkar(t);

        final d = Meja();
        await pasang(t, d.p, chat(d, malam()), gelap: gelap);
        await maju(t);
        await foto(t, '91-dikirim-terjadwal$n');
        await bongkar(t);
      });
    }

    testWidgets('huruf besar di layar kecil', (t) async {
      final c = Meja(en: true);
      await pasang(t, c.p, LayarJadwal(server: c.p.server, kini: kini), ukuran: const Size(360, 640), huruf: 1.5);
      await maju(t);
      await foto(t, 'u8-jadwal-besar');
      await bongkar(t);
      final d = Meja();
      await pasang(t, d.p, LayarAturJadwal(server: d.p.server, daftar: daftar(d), awal: PesanTerjadwal(contoh[2]), kini: kini), ukuran: const Size(360, 1700), huruf: 1.5);
      await maju(t);
      await foto(t, 'u9-atur-jadwal-besar');
      await bongkar(t);
    });
  });
}
