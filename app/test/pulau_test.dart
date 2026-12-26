// Hyper Island: isi setiap keadaan, apa yang boleh disetujui dari sana, dan kapan dikirim.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/pengabar.dart';
import 'package:griphub_code/keadaan/pulau.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

Kartu kartu(List<Isi> isi, {String judul = 'Jalankan perintah ini?'}) => Kartu({'title': judul, 'body': isi, 'options': <Object>[]});

void main() {
  test('bentuk Nempel mengikuti baris kegiatan, dalam dua bahasa', () {
    for (final (baris, bentuk) in [('Membaca a.ts', 'kertas'), ('Read a.ts', 'kertas'), ('Mengubah a.ts', 'pensil'), ('Write a.ts', 'pensil'), ('Mencari "x"', 'pembesar'), ('List src', 'pembesar'), ('Menjalankan npm test', 'gir'), ('Run npm test', 'gir'), ('', 'kerja'), ('Menambah validasi', 'kerja')]) {
      expect(bentukBaris(baris), bentuk, reason: baris);
    }
  });

  test('menyetujui dari island hanya bila perintahnya terlihat utuh', () {
    expect(perintahUtuh(kartu([{'code': 'docker compose up -d'}])), 'docker compose up -d');
    // Terlalu panjang, terlalu banyak baris, huruf yang menipu, isi yang tidak bisa digambar, dan kartu tanpa isi.
    expect(perintahUtuh(kartu([{'code': 'x' * 200}])), isNull);
    expect(perintahUtuh(kartu([{'code': 'a\nb\nc\nd'}])), isNull);
    expect(perintahUtuh(kartu([{'code': 'ls \u202e'}])), isNull);
    expect(perintahUtuh(kartu([{'code': 'ls'}, {'diff': <Object>[]}])), isNull);
    expect(perintahUtuh(kartu([])), isNull);
    expect(perintahUtuh(kartu([{'code': 'ls'}], judul: 'x' * 60)), isNull);
  });

  testWidgets('pengaturan: hanya muncul di HP yang punya island, bisa dicoba dan dimatikan', (t) async {
    for (final hp in ['tidak', 'boleh']) {
      // Layarnya dibuat baru, seperti dibuka lagi.
      await t.pumpWidget(const SizedBox());
      final p = Panggung()..pesan(beranda);
      p.hp.keadaanPulau = hp;
      await pasang(t, p, LayarPengaturan(server: p.server, awal: const [], kini: kiniUji));
      await t.pumpAndSettle();
      // Barisnya di bawah lipatan.
      for (var i = 0; i < 20 && find.text(hp == 'tidak' ? t0.pasangWidget : t0.pulauNama).evaluate().isEmpty; i++) {
        await t.drag(find.byType(Scrollable).first, const Offset(0, -200));
        await t.pumpAndSettle();
      }
      await t.ensureVisible(find.text(t0.pasangWidget));
      await t.pumpAndSettle();
      expect(find.text(t0.pulauNama), hp == 'tidak' ? findsNothing : findsOneWidget);
      if (hp == 'tidak') continue;
      await t.tap(find.text(t0.pulauNama));
      await t.pumpAndSettle();
      await t.tap(find.text(t0.pulauCoba));
      await t.pumpAndSettle();
      expect(p.hp.pulauDicoba.single.map((x) => x['bentuk']), ['kerja', 'kertas', 'pensil', 'gir', 'tanya', 'centang']);
      await t.tap(find.text(t0.pulauNama));
      await t.pumpAndSettle();
      await t.tap(find.text(t0.pulauNyala).last);
      await t.pumpAndSettle();
      expect(p.app.pengabar.pulauNyala, isFalse);
    }
  });

  group('lewat Pengabar', () {
    late Panggung p;

    Future<void> siap(WidgetTester t, {Map<String, String> setelan = const {}, String hp = 'boleh', String perintah = 'docker compose up -d'}) async {
      p = Panggung(setelan: setelan)..pesan(beranda);
      for (final b in p.server.baris.values.toList()) {
        if (b.chat != chatA) p.server.baris.remove(b.chat);
      }
      ubah('running', 'Berpikir', p: p);
      p.hp.keadaanPulau = hp;
      p.hub.jawab = (m) {
        if (m['t'] != 'chat.open') return const {'chat.close'}.contains(m['t']) ? <String, Object?>{} : null;
        Future.microtask(() => p.pesan([
              ...(selesai()..hidup(fase: 'tools')).pesan,
              {
                't': 'question', 'chat': chatA, 'q': 'q_1', 'kind': 'permission',
                'card': {'title': 'Jalankan perintah ini?', 'body': [{'code': perintah}], 'options': [{'id': 'once', 'label': 'Izinkan sekali', 'main': true}, {'id': 'deny', 'label': 'Tolak'}]},
              },
            ]));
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

    Map<String, Object?> pulau() => p.hp.kabarTampil[chatA]!['pulau']! as Map<String, Object?>;
    List<Object?> tombol() => [for (final a in pulau()['tombol']! as List) (a as Map)['label']];

    testWidgets('bekerja, lalu menunggu izin, lalu selesai', (t) async {
      await siap(t);
      expect((p.hp.pulauJaga!['bentuk'], p.hp.pulauJaga!['langkah'], p.hp.pulauJaga!['chat']), ('kerja', 'Berpikir', chatA));

      // Langkah yang berganti cepat ditahan, lalu yang terakhir yang sampai.
      final dikirim = p.hp.penjaga.length;
      ubah('running', 'Membaca a.ts', p: p);
      ubah('running', 'Menjalankan npm test', p: p);
      await t.pump(const Duration(milliseconds: 100));
      expect(p.hp.penjaga.length, dikirim);
      await t.pump(Pengabar.jedaPulau);
      expect(p.hp.pulauJaga!['bentuk'], 'gir');

      ubah('waiting', 'Jalankan perintah ini?', p: p);
      await t.pump(const Duration(seconds: 4));
      expect((pulau()['bentuk'], pulau()['pil'], pulau()['perintah']), ('tanya', t0.pulauIzin, 'docker compose up -d'));
      expect(tombol(), ['Tolak', 'Izinkan sekali']);
      // Tombol yang menjawab membawa sidik kartunya, sama seperti tombol notifikasi.
      expect((pulau()['tombol']! as List).every((a) => (a as Map)['sidik'] != null), isTrue);

      ubah('done', '3 berkas, tes lulus', p: p, baru: true);
      await t.pump(const Duration(seconds: 2));
      expect((pulau()['bentuk'], pulau()['langkah']), ('centang', '3 berkas, tes lulus'));
      await usai(t);
    });

    testWidgets('perintah yang tidak muat hanya bisa ditolak atau dibuka', (t) async {
      await siap(t, perintah: 'rm -rf ${'folder/' * 30}');
      ubah('waiting', 'Jalankan perintah ini?', p: p);
      await t.pump(const Duration(seconds: 4));
      expect(pulau()['perintah'], isNull);
      expect(tombol(), ['Tolak', t0.pulauBuka]);
      await usai(t);
    });

    testWidgets('kunci app: island tidak menyebut isi chat dan tidak bisa menjawab', (t) async {
      await siap(t, setelan: {'kunci': 'ya'});
      final judul = p.server.baris[chatA]!.judul;
      expect('${p.hp.pulauJaga}', isNot(contains(judul)));
      ubah('waiting', 'Jalankan perintah ini?', p: p);
      await t.pump(const Duration(seconds: 4));
      expect('${pulau()}', isNot(anyOf(contains(judul), contains('docker'))));
      expect(tombol(), [t0.pulauBuka]);
      await usai(t);
    });

    testWidgets('dimatikan, atau HP tanpa island: notifikasinya seperti biasa', (t) async {
      for (final (setelan, hp) in [({'pulau': 'mati'}, 'boleh'), (<String, String>{}, 'tidak')]) {
        await siap(t, setelan: setelan, hp: hp);
        expect(p.hp.pulauJaga, isNull);
        ubah('done', 'selesai', p: p, baru: true);
        await t.pump(const Duration(seconds: 2));
        expect(p.hp.kabarTampil[chatA]!.containsKey('pulau'), isFalse);
        await usai(t);
      }
    });
  });
}

void ubah(String keadaan, String isi, {required Panggung p, bool baru = false}) {
  final b = p.server.baris[chatA]!;
  p.pesan([
    {'t': 'chat.meta', 'chat': chatA, 'row': {...b.j, 'state': keadaan, 'line': isi, 'unread': baru, 'over': 'ok'}..removeWhere((k, v) => k == 'over' && keadaan != 'done')},
  ]);
}
