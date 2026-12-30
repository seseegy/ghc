// Yang ditekan di layar menjadi pesan yang benar ke server: semua kartu, tombol tahan, menulis, model, dan pairing.
library;

import 'dart:async';
import 'dart:ui' show SemanticsAction, SemanticsActionEvent;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/langkah.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/layar/rute.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/sidik.dart';
import 'package:griphub_code/protokol/tautan.dart';
import 'package:griphub_code/rupa/rupa.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

late Panggung p;
Future<RuangChat> chat(WidgetTester t, Naskah n, {bool diam = true}) async {
  p = Panggung();
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r), diam: diam);
  return r;
}

Future<void> maju(WidgetTester t, [int ms = 300]) async {
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

void main() {
  for (final MapEntry(key: nama, value: q) in {...pertanyaan, '03-tahan': izinTahan}.entries) {
    final kartu = Tanya(q).kartu;
    for (final x in kartu.pilihan) {
      testWidgets('$nama: ${x.id}', (t) async {
        final r = await chat(t, izin(q));
        if (x.tahan) {
          // Disentuh sebentar tidak cukup.
          final g = await t.startGesture(t.getCenter(find.byType(TombolTahan)));
          await t.pump(const Duration(milliseconds: 300));
          await g.up();
          await maju(t);
          expect(kirim('answer'), isEmpty);
          final h = await t.startGesture(t.getCenter(find.byType(TombolTahan)));
          await t.pump();
          await t.pump(Gerak.tahan + const Duration(milliseconds: 40));
          await h.up();
          await t.pump();
        } else {
          await t.ensureVisible(find.text(x.label));
          await t.tap(find.text(x.label));
          await maju(t);
          if (x.catatan case final c?) {
            expect(kirim('answer'), isEmpty);
            expect(find.text(c.judul), findsWidgets);
            final tombol = c.teks == null ? Teks.indonesia.kirimArahan : x.label;
            if (c.wajib && c.teks == null) {
              await t.tap(find.text(tombol).last, warnIfMissed: false);
              await maju(t);
              expect(kirim('answer'), isEmpty, reason: 'tulisannya wajib');
            }
            await t.enterText(find.byType(EditableText), 'pakai pnpm');
            await maju(t);
            await t.tap(find.text(tombol).last);
            await maju(t);
          }
        }
        final [m] = kirim('answer').toList();
        expect(m, {'t': 'answer', 'id': m['id'], 'chat': chatB, 'q': q['q'], 'choice': x.id, 'seen': sidikKartu(kartu), if (x.catatan != null) 'note': 'pakai pnpm'});
        // Tekanan kedua sebelum server menjawab tidak mengirim apa pun.
        await t.tapAt(t.getCenter(find.byType(LayarChat)) + const Offset(0, 340));
        await maju(t);
        expect(kirim('answer'), hasLength(1));
        expect(r.menjawab?.pilihan, x.id);
        await bongkar(t);
      });
    }
  }

  testWidgets('sidik jari ditolak: batas tidak naik', (t) async {
    await chat(t, izin(pertanyaan['p04-kredit']));
    p.hp.kunci = false;
    await t.tap(find.text('Tambah 2 kredit'));
    await maju(t);
    expect(kirim('answer'), isEmpty);
    p.hp.kunci = null;
    await t.tap(find.text('Tambah 2 kredit'));
    await maju(t);
    expect(kirim('answer'), isEmpty);
    expect(p.app.kabar.value, Teks.indonesia.sidikTakAda);
    await bongkar(t);
  });

  testWidgets('kartu yang baru muncul belum bisa ditekan', (t) async {
    final n = izin()..hidup(fase: 'tools');
    await chat(t, n);
    p.pesan([{'t': 'question', 'chat': chatB, ...pertanyaan['p01-perintah']!}]);
    await t.pump();
    await t.pump(const Duration(milliseconds: 60));
    await t.tap(find.text('Izinkan sekali'), warnIfMissed: false);
    await t.pump();
    expect(kirim('answer'), isEmpty);
    await maju(t, 500);
    await t.tap(find.text('Izinkan sekali'));
    await maju(t);
    expect(kirim('answer'), hasLength(1));
    await bongkar(t);
  });

  testWidgets('pembaca layar: tombol tahan menjadi dua langkah', (t) async {
    final s = t.ensureSemantics();
    await chat(t, izin());
    final simpul = t.getSemantics(find.bySemanticsLabel(RegExp('Izinkan sekali')));
    t.binding.performSemanticsAction(SemanticsActionEvent(type: SemanticsAction.tap, nodeId: simpul.id, viewId: t.view.viewId));
    await maju(t);
    expect(kirim('answer'), isEmpty);
    await t.tap(find.text(Teks.indonesia.ya));
    await maju(t);
    expect(kirim('answer'), hasLength(1));
    s.dispose();
    await bongkar(t);
  });

  testWidgets('menulis: menyusul, antre, berhenti, dan ganti mode', (t) async {
    await chat(t, bekerja());
    await t.enterText(find.byType(EditableText), 'Judulnya Indonesia');
    await maju(t);
    await t.tap(find.bySemanticsLabel('Kirim'));
    await maju(t);
    expect(kirim('prompt').last, containsPair('how', 'steer'));
    expect(kirim('prompt').last['text'], 'Judulnya Indonesia');
    await t.tap(find.text(Teks.indonesia.cipArahkan));
    await maju(t);
    await t.enterText(find.byType(EditableText), 'Lalu README');
    await maju(t);
    await t.tap(find.bySemanticsLabel('Kirim'));
    await maju(t);
    expect(kirim('prompt').last, containsPair('how', 'queue'));
    await t.tap(find.text('Hentikan'));
    await maju(t);
    expect(kirim('stop').single, containsPair('what', 'turn'));
    await bongkar(t);
  });

  testWidgets('beranda: kerjaan baru dikirim sekali dan layar chatnya langsung terbuka', (t) async {
    p = Panggung();
    p.pesan(beranda);
    p.app.tulis('baru:folder', '/home/kamu/pakar');
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await t.enterText(find.byType(EditableText), 'Perbaiki login');
    await maju(t);
    await t.tap(find.bySemanticsLabel('Kirim'));
    await maju(t);
    expect(find.byType(LayarChat), findsOneWidget);
    final m = kirim('chat.new').single;
    expect((m['folder'], m['text']), ('/home/kamu/pakar', 'Perbaiki login'));
    expect(find.text('Perbaiki login'), findsWidgets);
    p.pesan([{'t': 'prompt.ack', 're': m['id'], 'chat': chatA, 'ref': m['ref'], 'stage': 'saved'}]);
    await maju(t);
    expect(kirim('chat.open').last['chat'], chatA);
    await bongkar(t);
  });

  testWidgets('model dan dalamnya berpikir disimpan untuk chat ini', (t) async {
    p = Panggung();
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan(selesai().pesan);
    await pasang(t, p, LayarModel(server: p.server, ruang: r, awal: {
      'auto': {'id': 'auto', 'name': 'Pintar', 'about': 'x'}, 'chosen': 'auto', 'thinking': 'medium', 'mode': 'ask_risky',
      'models': [{'id': 'gpt-5.6-luna', 'credits': .01, 'health': '', 'down': false, 'thinking': ['off', 'low', 'medium', 'high'], 'vision': true}],
    }));
    await t.tap(find.text('gpt-5.6-luna'));
    await maju(t);
    expect(kirim('set').last, containsPair('model', 'gpt-5.6-luna'));
    await t.tap(find.text('Tinggi'));
    await maju(t);
    expect(kirim('set').last, containsPair('thinking', 'high'));
    await bongkar(t);
  });

  testWidgets('putus: kartu tidak bisa dijawab, dan bisa lagi setelah tersambung', (t) async {
    await chat(t, izin(pertanyaan['p01-perintah']));
    p.hub.fase(FaseSambung.menyambung);
    await maju(t, 1000);
    await t.tap(find.text('Izinkan sekali'), warnIfMissed: false);
    await maju(t);
    expect(kirim('answer'), isEmpty);
    p.hub.fase(FaseSambung.tersambung);
    await maju(t);
    await t.tap(find.text('Izinkan sekali'));
    await maju(t);
    expect(kirim('answer'), hasLength(1));
    await bongkar(t);
  });

  testWidgets('semua tombol punya nama untuk pembaca layar dan cukup besar untuk jari (langkah di rel 37, sisanya 44)', (t) async {
    final s = t.ensureSemantics();
    for (final n in [bekerja(), izin(), selesai(), selesai(gagal: true)]) {
      await chat(t, n);
      await expectLater(t, meetsGuideline(labeledTapTargetGuideline));
      await expectLater(t, meetsGuideline(const MinimumTapTargetGuideline(size: Size(44, 36), link: 'Layar dan komponen')));
      await bongkar(t);
    }
    s.dispose();
  });

  testWidgets('lembar naik di atas chat: chatnya tidak bergeser dan tidak memudar', (t) async {
    p = Panggung();
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan(selesai().pesan);
    // Lewat navigasi app sendiri, karena yang salah dulu adalah hubungan dua rutenya.
    await pasang(t, p, Builder(builder: (c) => GestureDetector(onTap: () => unawaited(buka(c, LayarChat(ruang: r))), child: const Text('buka'))), diam: false);
    await t.tap(find.text('buka'));
    for (var i = 0; i < 20; i++) {
      await t.pump(const Duration(milliseconds: 30));
    }
    final isi = find.text('Tambah ekspor CSV').first;
    final dulu = t.getTopLeft(isi);
    for (final (tombol, judul) in [(find.bySemanticsLabel(Teks.indonesia.menu), 'Kapan agent bertanya'), (find.text('Kapan agent bertanya'), Teks.indonesia.modeJudul)]) {
      await t.tap(tombol.last);
      for (var i = 0; i < 20; i++) {
        await t.pump(const Duration(milliseconds: 30));
        expect(t.getTopLeft(isi), dulu);
        expect(t.widgetList<Opacity>(find.ancestor(of: isi, matching: find.byType(Opacity))).every((o) => o.opacity == 1), isTrue);
      }
      expect(find.text(judul), findsWidgets);
    }
    await bongkar(t);
  });

  testWidgets('lembar di Pengaturan naik tanpa menggeser layarnya: Tema, Bahasa, dan Cabut', (t) async {
    p = Panggung();
    p.pesan(beranda);
    final id = Teks.indonesia;
    await pasang(t, p, Builder(builder: (c) => GestureDetector(onTap: () => unawaited(buka(c, LayarPengaturan(server: p.server))), child: const Text('buka'))), diam: false, ukuran: const Size(390, 1000));
    await t.tap(find.text('buka'));
    for (var i = 0; i < 20; i++) {
      await t.pump(const Duration(milliseconds: 30));
    }
    final isi = find.text(id.app).first;
    for (final (tombol, tampak) in [(id.tema, id.temaNama('gelap')), (id.bahasa, 'English'), (id.hpIni, id.cabutIniIsi)]) {
      await t.ensureVisible(find.text(tombol).first);
      await t.pump();
      final tempat = t.getTopLeft(isi);
      await t.tap(find.text(tombol).first);
      for (var i = 0; i < 20; i++) {
        await t.pump(const Duration(milliseconds: 30));
        expect(t.getTopLeft(isi), tempat);
        expect(t.widgetList<Opacity>(find.ancestor(of: isi, matching: find.byType(Opacity))).every((o) => o.opacity == 1), isTrue);
      }
      expect(find.text(tampak), findsWidgets);
      if (tampak == id.cabutIniIsi) expect(t.getTopLeft(find.text(tampak)).dx, t.getTopLeft(find.text(id.cabutTanya(id.hpIni))).dx);
      await t.tapAt(const Offset(20, 40));
      for (var i = 0; i < 20; i++) {
        await t.pump(const Duration(milliseconds: 30));
      }
    }
    await bongkar(t);
  });

  testWidgets('isi langkah yang barisnya lebih lebar dari layar tetap tampil', (t) async {
    p = Panggung();
    p.hub.jawab = (m) => m['t'] == 'output' ? {'text': '=== PROCESSES ===\nroot 1 0.0 /sbin/init ${'panjang ' * 60}\nselesai', 'from': 0, 'size': 520} : null;
    final r = p.server.buka(chatA);
    p
      ..pesan(beranda)
      ..pesan(selesai().pesan);
    await pasang(t, p, LayarLangkah(ruang: r, langkah: const BarangLangkah('call:c6', call: 'c6', judul: 'Menjalankan ps', alat: 'bash', keadaan: KeadaanLangkah.selesai)), diam: false);
    await maju(t);
    expect(t.takeException(), isNull);
    final teks = find.textContaining('=== PROCESSES ===', findRichText: true);
    expect(teks, findsOneWidget);
    expect(t.getSize(teks).height, greaterThan(40));
    await bongkar(t);
  });

  test('tautan yang dibuat HP dibaca kembali utuh', () {
    const benih = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
    final x = Tautan.susun(alamat: '2001:db8::1', port: 2222, akun: 'budi', jenisHost: 'ssh-ed25519', sidikHost: 'A' * 43, nama: 'vps rumah & kantor', sampai: 1798098847, benih: benih);
    final t = Tautan.baca(x)!;
    expect((t.alamat, t.port, t.akun, t.jenisHost, t.sidikHost, t.nama, t.sampai), ('2001:db8::1', 2222, 'budi', 'ssh-ed25519', 'A' * 43, 'vps rumah & kantor', 1798098847));
    expect(t.benih, [for (var i = 1; i <= 32; i++) i]);
  });
}
