// Setiap jenis notifikasi di setiap tampilannya: ikon, warna, judul, isi, dan teks umumnya harus menyebut hal yang sama.
// Teks umum adalah yang tampil di layar kunci, layar yang selalu menyala, dan saat kunci app nyala.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/barang.dart' show Berjalan;
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/pulau.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

late Panggung p;

void baris(String keadaan, {String isi = '', String? akhir, bool baru = false, int? waktu}) {
  final b = p.server.baris[chatA]!;
  p.pesan([
    {'t': 'chat.meta', 'chat': chatA, 'row': {...b.j, 'state': keadaan, 'line': isi, 'unread': baru, 'over': akhir, 'at': waktu ?? b.waktu}..removeWhere((k, v) => k == 'over' && v == null)},
  ]);
}

const izin = {'title': 'Jalankan perintah ini?', 'body': [{'code': 'rahasia-perintah'}], 'options': [{'id': 'once', 'label': 'Izinkan sekali', 'main': true}, {'id': 'deny', 'label': 'Tolak'}]};
const soal = {
  'title': 'Agent bertanya', 'ask': [{'question': 'rahasia-soal?', 'options': [{'label': 'A'}, {'label': 'B'}]}],
  'options': [{'id': 'o0', 'label': 'A', 'main': true}, {'id': 'o1', 'label': 'B'}],
};

Future<void> siap(WidgetTester t, {bool en = false, bool kunci = false, String hp = 'boleh', Isi kartu = izin}) async {
  p = Panggung(en: en, setelan: {if (kunci) 'kunci': 'ya'})..pesan(beranda);
  p.server.baris.removeWhere((k, _) => k != chatA);
  baris('running', isi: 'Berpikir');
  p.hp.keadaanPulau = hp;
  p.hub.jawab = (m) {
    if (m['t'] != 'chat.open') return const {'chat.close', 'prompt'}.contains(m['t']) ? <String, Object?>{} : null;
    Future.microtask(() => p.pesan([...(selesai()..hidup(fase: 'tools')).pesan, {'t': 'question', 'chat': chatA, 'q': 'q_1', 'kind': 'permission', 'card': kartu}]));
    return <String, Object?>{};
  };
  p.app.pengabar.pasang(p.server);
  await t.pump(const Duration(milliseconds: 10));
  p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
  await t.pump(const Duration(milliseconds: 10));
}

Future<void> usai(WidgetTester t) async {
  p.app.pengabar.lepas();
  p.app.didChangeAppLifecycleState(AppLifecycleState.resumed);
  await t.pump(const Duration(minutes: 20));
}

Map<String, Object?> get tampil => p.hp.kabarTampil[chatA]!;
Map<String, Object?> get pulau => tampil['pulau']! as Map<String, Object?>;

void main() {
  for (final en in [false, true]) {
    final s = en ? Teks.untuk('en') : Teks.indonesia, nama = en ? 'Inggris' : 'Indonesia';
    // keadaan, akhir, kartu, isi server, teks umum, bentuk, warna, pil
    final semua = <(String, String, String?, Isi, String, String, String, String)>[
      ('selesai', 'done', 'ok', izin, s.kerjaanSelesai, 'centang', 'berhasil', s.kerjaanSelesai),
      ('selesai, server lama tanpa keterangan akhir', 'done', null, izin, s.kerjaanSelesai, 'centang', 'berhasil', s.kerjaanSelesai),
      ('gagal', 'done', 'failed', izin, s.kerjaanGagal, 'colokan', 'gagal', s.pulauGagal),
      ('terputus', 'cut', null, izin, s.kerjaanGagal, 'colokan', 'gagal', s.pulauGagal),
      ('minta izin', 'waiting', null, izin, s.agentMenunggu, 'tanya', 'tanya', s.pulauIzin),
      ('agent bertanya', 'waiting', null, soal, s.agentBertanya, 'tanya', 'tanya', s.pulauJawab),
    ];
    for (final (apa, keadaan, akhir, kartu, umum, bentuk, warna, pil) in semua) {
      testWidgets('$nama, $apa: gambar dan teksnya sama di layar kunci, kunci app, dan island', (t) async {
        for (final kunci in [false, true]) {
          await siap(t, en: en, kunci: kunci, kartu: kartu);
          final judul = p.server.baris[chatA]!.judul;
          baris(keadaan, akhir: akhir, baru: true, isi: 'rahasia-hasil');
          await t.pump(const Duration(seconds: 4));
          expect((tampil['publik'], pulau['publik']), (umum, umum));
          expect((pulau['bentuk'], pulau['warna'], pulau['pil']), (bentuk, warna, pil));
          expect('${tampil['publik']}${pulau['publik']}${pulau['pil']}', isNot(anyOf(contains('rahasia'), contains(judul))));
          if (kunci) {
            expect((tampil['judul'], tampil['isi'], tampil['panjang'], pulau['judul'], pulau['langkah']), ('GripHub Code', umum, umum, 'GripHub Code', umum));
            expect('$tampil', isNot(anyOf(contains('rahasia'), contains(judul))));
          } else {
            expect((tampil['judul'], pulau['judul']), (judul, judul));
            // Yang gagal disebut gagal juga di dalam kartunya, bukan hanya lewat warna.
            if (keadaan != 'waiting') expect(tampil['isi'], '$umum: rahasia-hasil');
            if (warna == 'gagal') expect(pulau['langkah'], '$umum: rahasia-hasil');
          }
          await usai(t);
        }
      });
    }

    testWidgets('$nama, dihentikan sendiri: tidak ada notifikasi', (t) async {
      await siap(t, en: en);
      baris('done', akhir: 'stopped', baru: true);
      await t.pump(const Duration(seconds: 1));
      expect(p.hp.kabarSemua, isEmpty);
      await usai(t);
    });

    testWidgets('$nama, menunggu giliran: tidak disebut sedang bekerja', (t) async {
      await siap(t, en: en);
      baris('queued');
      await t.pump(const Duration(seconds: 3));
      expect(p.hp.penjaga.last.$2, s.chatAntre(1));
      final x = p.hp.pulauJaga!;
      expect((x['bentuk'], x['langkah'], x['publik'], x['pil']), ('jam', s.pulauAntre, s.chatAntre(1), s.antre));
      baris('running', isi: 'x');
      await t.pump(const Duration(seconds: 3));
      expect((p.hp.penjaga.last.$2, p.hp.pulauJaga!['publik']), (s.chatBekerja(1), s.chatBekerja(1)));
      await usai(t);
    });

    test('$nama, contoh di Pengaturan sama dengan yang asli, termasuk yang gagal', () {
      final x = pulauContoh(s, 1);
      expect([for (final c in x) (c['bentuk'], c['publik'])], [
        for (final b in ['kerja', 'kertas', 'pensil', 'gir']) (b, s.chatBekerja(1)),
        ('tanya', s.agentMenunggu), ('centang', s.kerjaanSelesai), ('colokan', s.kerjaanGagal),
      ]);
    });
  }

  const t0 = Teks.indonesia;

  testWidgets('jadwal yang gagal tetap disebut gagal setelah server lupa cara berakhirnya', (t) async {
    for (final (hasil, sebab, gagal) in [('failed', 'Kredit habis', true), ('limit', 'Batas 10 kredit tercapai', true), ('cut', null, true), ('ok', null, false)]) {
      await siap(t);
      p.app.pengabar.keDepan();
      baris('done', isi: 'jawaban terakhir', baru: true, waktu: kiniUji.millisecondsSinceEpoch);
      final kini = kiniUji.millisecondsSinceEpoch;
      final lama = p.hub.jawab!;
      p.hub.jawab = (m) => m['t'] != 'schedules'
          ? lama(m)
          : {
              'items': [
                {
                  'id': 'j_1', 'name': 'Tes malam', 'text': 'x', 'chat': null, 'folder': '/x', 'when': {'kind': 'daily', 'time': '02:00'}, 'credits': 10, 'minutes': 30, 'perm': 'ask', 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false, 'on': true, 'next': kini + 3600000, 'fails': 0,
                  'last': {'at': kini - 60000, 'over': hasil, 'chat': chatA, 'text': ?sebab},
                },
              ],
              'custom': false, 'bypass': false, 'credits': 10, 'minutes': 30,
            };
      p.sapa(['schedule']);
      Berjalan.selisih = 0;
      await t.pump();
      expect(p.hp.kabarSemua, isEmpty);
      p.app.didChangeAppLifecycleState(AppLifecycleState.paused);
      p.app.pengabar.periksaJadwal().ignore();
      for (var i = 0; i < 40; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
      final umum = gagal ? t0.kerjaanGagal : t0.kerjaanSelesai;
      expect((tampil['publik'], tampil['isi'], pulau['bentuk']), (umum, '$umum: ${sebab ?? 'jawaban terakhir'}', gagal ? 'colokan' : 'centang'), reason: hasil);
      await usai(t);
    }
  });

  testWidgets('balasan yang tidak sampai: disebut belum terkirim, tidak hilang sendiri, dan tulisannya ada di chat', (t) async {
    for (final kunci in [false, true]) {
      await siap(t, kunci: kunci);
      baris('done', akhir: 'ok', baru: true);
      await t.pump(const Duration(milliseconds: 100));
      p.hub.fase(FaseSambung.menyambung);
      p.app.pengabar.aksi({'chat': chatA, 'aksi': 'balas', 'teks': 'lanjutkan tesnya'}).ignore();
      baris('done', akhir: 'ok', baru: true, isi: 'x');
      await t.pump(const Duration(seconds: 1));
      expect(p.hp.penjaga.last.$2, t0.pesanKirim, reason: 'bukan "Agent menunggu jawabanmu"');
      await t.pump(const Duration(seconds: 40));
      expect((tampil['isi'], tampil['publik']), (t0.belumTerkirimBuka, t0.belumTerkirimBuka));
      expect(p.server.buka(chatA).tulisan.text, contains('lanjutkan tesnya'));
      p.hub.fase(FaseSambung.tersambung);
      baris('done', akhir: 'ok', baru: false);
      await t.pump(const Duration(seconds: 1));
      expect(p.hp.kabarTampil, contains(chatA), reason: 'tetap ada sampai chatnya dibuka');
      p.app.pengabar.lihat(chatA);
      expect(p.hp.kabarTampil, isEmpty);
      await usai(t);
    }
  });

  testWidgets('menyegarkan widget: penjaganya tidak mengaku ada agent yang menunggu', (t) async {
    await siap(t);
    baris('done', akhir: 'ok');
    await t.pump(const Duration(seconds: 1));
    p.app.pengabar.segarkanPapan().ignore();
    baris('done', akhir: 'ok', isi: 'baru');
    await t.pump(const Duration(milliseconds: 100));
    expect((p.hp.penjaga.last.$1, p.hp.penjaga.last.$2), (true, t0.memperbarui));
    await t.pump(const Duration(seconds: 3));
    await usai(t);
  });
}
