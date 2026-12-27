import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/papan.dart';
import 'package:griphub_code/layar/aktivitas.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/panggung_layar.dart';

BarisChat _chat(String id, String state, int at, {String? title, bool arsip = false}) => BarisChat({
      'chat': id,
      'title': title ?? 'Chat $id',
      'folder': '/tmp/proyek-$id',
      'state': state,
      'at': at,
      'unread': false,
      'archived': arsip,
      'pinned': false,
      'muted': false,
    });

void main() {
  test('#18: isiPapan mengirim hitungan menunggu dan jalan penuh walau kunci app menyala dan lebih dari 3 chat', () {
    final p = Panggung();
    final chats = [
      _chat('a', 'waiting', 10, title: 'Rahasia A'),
      _chat('b', 'waiting', 9, title: 'Rahasia B'),
      _chat('c', 'running', 8, title: 'Rahasia C'),
      _chat('d', 'queued', 7, title: 'Rahasia D'),
      _chat('e', 'running', 6, title: 'Rahasia E'),
      _chat('f', 'done', 5, title: 'Rahasia F'),
      _chat('g', 'waiting', 4, title: 'Arsip G', arsip: true),
    ];

    final terbuka = isiPapan(p.app.teks, chats, nama: 'vps-utama', rahasia: false);
    expect(terbuka['menunggu'], 2);
    expect(terbuka['jalan'], 3);
    expect((terbuka['baris']! as List).length, 3);

    final terkunci = isiPapan(p.app.teks, chats, nama: 'vps-utama', rahasia: true);
    expect(terkunci['menunggu'], 2);
    expect(terkunci['jalan'], 3);
    expect(terkunci['judul'], '');
    expect(terkunci['baris'], isEmpty);
    expect(terkunci.toString(), isNot(contains('Rahasia')));

    final kosong = isiPapan(p.app.teks, null);
    expect(kosong['menunggu'], 0);
    expect(kosong['jalan'], 0);
  });

  testWidgets('#16: setelan Ikon ikut suasana disembunyikan selama alias belum siap', (t) async {
    final p = Panggung();
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const []));
    expect(find.text('Ikon ikut suasana'), findsNothing);
    expect(find.text('Mood-based app icon'), findsNothing);
    await bongkar(t);
  });

  testWidgets('#16: menyalakan kategori pengingat meminta izin notifikasi dan menyimpan ke Android', (t) async {
    final p = Panggung(setelan: {'pengingat:jeda_sehat': 'mati'});
    p.hp.izinKabar = false;
    await pasang(t, p, LayarPengaturan(server: p.server, awal: const []));
    await t.scrollUntilVisible(find.text('Notifikasi pengingat'), 200);
    await t.tap(find.text('Notifikasi pengingat'));
    await t.pumpAndSettle();
    await t.tap(find.text('Jeda sehat'));
    await t.pumpAndSettle();
    expect(p.hp.dimintaKabar, 1);
    expect(p.hp.pengingatDiatur['jeda_sehat'], isTrue);
    await bongkar(t);
  });

  test('#16: periksaPengingat meneruskan usulan aktif, menghormati sakelar mati, dan mode rahasia', () async {
    final p = Panggung(setelan: {
      'kunci': 'ya',
      'pengingat:pengingat_kerja': 'mati',
    });
    // Jadikan chat terakhir 2 hari lalu agar memicu pengingat_kerja, tetapi dimatikan.
    final duaHariLalu = DateTime.utc(2026, 12, 21, 5, 0).millisecondsSinceEpoch;
    p.server.baris['c1'] = _chat('c1', 'done', duaHariLalu, title: 'Proyek Rahasia');
    // Simulasikan versi baru tersedia agar memicu keamanan_perawatan.
    await p.app.periksaPengingat(
      kini: DateTime.utc(2026, 12, 23, 5, 0),
      versiBaruLabel: '0.9.0',
    );
    expect(p.hp.pengingatTerkirim.any((x) => x['jenis'] == 'lanjutkan'), isFalse);
    final v = p.hp.pengingatTerkirim.where((x) => x['jenis'] == 'versi_baru').toList();
    expect(v.length, 1);
    expect(v.single['rahasia'], isTrue);
  });

  testWidgets('#17: LayarBeranda dan LayarKredit mengirim data ke widget Aktivitas dan Kredit', (t) async {
    final p = Panggung();
    p.hub.jawab = (m) => switch (m['t']) {
          'activity' => {
              'by': 'turns',
              'today': '2026-12-23',
              'total': 12,
              'thisWeek': 5,
              'weekDelta': 1,
              'custom': false,
              'days': [
                for (var i = 0; i < 10; i++)
                  {'date': '2026-12-${(14 + i).toString().padLeft(2, '0')}', 'turns': i, 'chats': 1, 'filesChanged': 0, 'commits': 0, 'credits': 0, 'ms': 1000, 'level': i % 5},
              ],
            },
          'account' => {'balance': 42.5, 'today': 1.2, 'daily': 10, 'batches': const []},
          _ => null,
        };
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await t.pumpAndSettle();
    expect(p.hp.widgetAktivitasData, isNotNull);
    expect(p.hp.widgetAktivitasData!['thisWeek'], 5);
    expect((p.hp.widgetAktivitasData!['levels']! as List).length, 140);

    await pasang(t, p, LayarKredit(server: p.server, kini: kiniUji));
    await t.pumpAndSettle();
    expect(p.hp.widgetKreditData, isNotNull);
    expect(p.hp.widgetKreditData!['saldo'], isNotNull);
    expect(p.hp.widgetKreditData!['hariIni'], isNotNull);

    // Saat kunci app menyala, saldo tidak boleh dikirim ke widget.
    p.app.tulis('kunci', 'ya');
    p.app.kirimWidgetKredit(p.server);
    expect(p.hp.widgetKreditData!['saldo'], isNull);

    // Saat endpoint khusus (saldo null), saldo juga dikosongkan.
    p.app.tulis('kunci', null);
    p.server.akun = Akun({'balance': null, 'today': 0, 'daily': 0});
    p.app.kirimWidgetKredit(p.server);
    expect(p.hp.widgetKreditData!['saldo'], isNull);
    await bongkar(t);
  });

  test('kirimWidgetAktivitas mengabaikan laporan null dan mengisi 140 sel', () {
    final p = Panggung();
    final laporan = LaporanAktivitas.dari({
      'by': 'turns',
      'today': '2026-12-23',
      'total': 3,
      'thisWeek': 3,
      'weekDelta': 0,
      'custom': false,
      'days': [
        {'date': '2026-12-23', 'turns': 3, 'chats': 1, 'filesChanged': 0, 'commits': 0, 'credits': 0, 'ms': 1000, 'level': 4},
      ],
    });
    p.app.kirimWidgetAktivitas(laporan);
    final levels = (p.hp.widgetAktivitasData!['levels']! as List).cast<int>();
    expect(levels.length, 140);
    expect(levels.last, 4);
  });
}
