// Draf 8 di app: pertanyaan agent dijawab dengan satu ketukan, dicentang, ditulis, dilewati, atau dari notifikasi.
import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/kartu_agent.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/pengabar.dart';
import 'package:griphub_code/keadaan/pulau.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/sidik.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

late Panggung p;
final t0 = Teks.indonesia;
Iterable<Isi> kirim(String t) => p.hub.terkirim.where((m) => m['t'] == t);

Future<RuangChat> chat(WidgetTester t, Naskah n) async {
  p = Panggung();
  p.hub.jawab = (m) => m['t'] == 'answer' ? <String, Object?>{} : null;
  final r = p.server.buka(n.chat);
  p
    ..pesan(beranda)
    ..pesan(n.pesan);
  await pasang(t, p, LayarChat(ruang: r));
  await maju(t);
  return r;
}

Future<void> maju(WidgetTester t, [int ms = 400]) async {
  // Gerak dok baru menghitung waktunya sejak gambar pertama.
  await t.pump();
  await t.pump(Duration(milliseconds: ms));
  await t.pump(Duration(milliseconds: ms));
}

Future<void> ketuk(WidgetTester t, String teks) async {
  await t.ensureVisible(find.text(teks).last);
  await t.pump();
  await t.tap(find.text(teks).last);
  await maju(t);
}

void main() {
  testWidgets('satu pertanyaan: satu ketukan menjawab dengan nomor pilihannya', (t) async {
    final q = tanyaAgent([soalKunci]);
    await chat(t, izin(q));
    expect(find.textContaining('disarankan', findRichText: true), findsOneWidget);
    expect(kirim('answer'), isEmpty, reason: 'yang disarankan tidak terpilih sendiri');
    await ketuk(t, 'Ikut, terenkripsi');
    final m = kirim('answer').single;
    expect((m['choice'], m['q'], m['seen'], m['answers']), ('o1', 'q_ask', sidikKartu(Tanya(q).kartu), null));
    await bongkar(t);
  });

  testWidgets('tulis sendiri dan jangan jawab', (t) async {
    await chat(t, izin(tanyaAgent([soalKunci])));
    await ketuk(t, t0.tulisSendiri);
    await ketuk(t, t0.kirimJawaban);
    expect(kirim('answer'), isEmpty, reason: 'tulisannya masih kosong');
    await t.enterText(find.descendant(of: find.byType(KartuAgent), matching: find.byType(TextField)), '  hanya kunci router ');
    await t.pump();
    await ketuk(t, t0.kirimJawaban);
    expect(kirim('answer').single, allOf(containsPair('choice', 'own'), containsPair('note', 'hanya kunci router')));
    await bongkar(t);

    await chat(t, izin(tanyaAgent([soalKunci])));
    await ketuk(t, t0.janganJawab);
    expect(kirim('answer').single['choice'], 'skip');
    await bongkar(t);
  });

  testWidgets('beberapa pertanyaan: centang, tulis, geser, lipat tanpa kehilangan jawaban, ringkasan, lalu kirim sekaligus', (t) async {
    await chat(t, izin(tanyaAgent(soalBeberapa)));
    expect(find.textContaining('1 dari 3'), findsOneWidget);
    await ketuk(t, 'Tidak pernah');
    expect(find.textContaining('2 dari 3'), findsOneWidget);
    expect(find.text(t0.bolehBeberapa), findsOneWidget);
    await ketuk(t, 'Setelan');
    await ketuk(t, 'Chat');
    await ketuk(t, 'Ingatan');
    await ketuk(t, 'Ingatan');
    await ketuk(t, t0.tulisSendiri);
    await t.enterText(find.descendant(of: find.byType(KartuAgent), matching: find.byType(TextField)), 'berkas skill');
    await t.pump();
    await ketuk(t, t0.pakaiJawaban);
    expect(find.text('berkas skill'), findsOneWidget);
    // Mundur dengan geser, lalu dilipat dan dibuka lagi.
    await t.fling(find.text(t0.bolehBeberapa), const Offset(260, 0), 900);
    await maju(t);
    expect(find.textContaining('1 dari 3'), findsOneWidget);
    await t.tap(find.bySemanticsLabel(t0.lipatKartu));
    await maju(t, 700);
    expect(find.byType(KartuAgent), findsNothing);
    await ketuk(t, t0.jawabKartu);
    await maju(t, 700);
    expect(find.textContaining('1 dari 3'), findsOneWidget);
    await ketuk(t, t0.lanjut);
    await ketuk(t, t0.lanjut);
    // Yang ketiga dilewati.
    await ketuk(t, t0.lewatiSoal);
    expect(find.text(t0.kirimJawabanIni), findsOneWidget);
    expect(find.text('Chat, Setelan, berkas skill'), findsOneWidget);
    expect(find.text(t0.dilewati), findsOneWidget);
    expect(kirim('answer'), isEmpty);
    await ketuk(t, t0.kirimJawaban);
    final m = kirim('answer').single;
    expect(m['choice'], 'send');
    expect(m['answers'], [{'picked': [0]}, {'picked': [0, 2], 'own': 'berkas skill'}, {'picked': <int>[]}]);
    await bongkar(t);
  });

  testWidgets('dari ringkasan bisa kembali ke satu pertanyaan, dan tanpa jawaban sama sekali tidak bisa dikirim', (t) async {
    await chat(t, izin(tanyaAgent(soalBeberapa)));
    for (var i = 0; i < 3; i++) {
      await ketuk(t, t0.lewatiSoal);
    }
    await ketuk(t, t0.kirimJawaban);
    expect(kirim('answer'), isEmpty);
    await ketuk(t, 'Simpan di mana?');
    expect(find.textContaining('3 dari 3'), findsOneWidget);
    await ketuk(t, 'GitHub');
    await ketuk(t, t0.kirimJawaban);
    expect(kirim('answer').single['answers'], [{'picked': <int>[]}, {'picked': <int>[]}, {'picked': [1]}]);
    await bongkar(t);
  });

  testWidgets('kartu yang baru muncul tidak bisa terjawab oleh jari yang kebetulan menekan', (t) async {
    p = Panggung();
    p.hub.jawab = (m) => m['t'] == 'answer' ? <String, Object?>{} : null;
    final n = izin(tanyaAgent([soalKunci])), r = p.server.buka(n.chat);
    p
      ..pesan(beranda)
      ..pesan((selesai()..hidup()).pesan)
      ..pesan((Naskah(chatB)..hidup(fase: 'tools')).pesan);
    await pasang(t, p, LayarChat(ruang: r));
    p.pesan(n.pesan);
    await t.pump();
    await t.pump(const Duration(milliseconds: 60));
    await t.tap(find.text('Tidak pernah'), warnIfMissed: false);
    await t.pump();
    expect(kirim('answer'), isEmpty);
    await maju(t);
    await bongkar(t);
  });

  testWidgets('riwayat memuat pertanyaan dan jawabannya', (t) async {
    await chat(t, izin()
      ..entri([{'k': 'note', 'text': 'x', 'ask': {'items': [{'q': 'Mana?', 'a': ['A', 'B'], 'own': 'dan C'}, {'q': 'Lalu?', 'a': <String>[]}]}}])
      ..entri([{'k': 'note', 'text': 'x', 'ask': {'items': [{'q': 'Yakin?', 'a': <String>[]}], 'none': true}}])
      ..hidup());
    for (final x in [t0.agentBertanya, 'Mana?', 'A, B, dan C', 'Lalu?', t0.dilewati, 'Yakin?', t0.tidakDijawab]) {
      expect(find.text(x), findsWidgets, reason: x);
    }
    await bongkar(t);
  });

  test('notifikasi: pilihan pertama jadi tombol hanya bila satu pertanyaan dan paling banyak tiga pilihan', () {
    List<Object?> tombol(List<Isi> s) => [for (final a in Pengabar.aksiKartuSaja(t0, Tanya(tanyaAgent(s)))) a['label']];
    final empat = {...soalKunci, 'options': [for (final x in 'abcd'.split('')) {'label': x}]};
    expect(tombol([soalKunci]), ['Tidak pernah']);
    expect(tombol([empat]), isEmpty);
    expect(tombol(soalBeberapa), isEmpty);
    expect(tombol([soalBeberapa[1]]), isEmpty, reason: 'yang boleh dicentang beberapa dibuka di app');
  });

  test('Hyper Island menyebut pertanyaannya, dan tidak menyebut apa pun saat kunci app menyala', () {
    final b = BarisChat(baris(chatA, 'Backup', 'pakar', 'waiting', 'x', jam(21, 3))), q = Tanya(tanyaAgent([soalKunci]));
    final terang = pulauTanya(t0, b, q: q, tutupi: false), gelap = pulauTanya(t0, b, q: q, tutupi: true);
    expect((terang['langkah'], terang['perintah']), ('Agent bertanya: Backup kunci API ikut atau tidak?', null));
    expect(gelap['langkah'], 'Agent bertanya');
    expect(gelap.toString(), isNot(contains('Backup')));
  });
}
