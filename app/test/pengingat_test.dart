/// Pengingat: apa yang muncul dan kapan, apa yang menahannya, dan layar untuk mengaturnya.
library;

import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/bagian/barang.dart' show Berjalan;
import 'package:griphub_code/bagian/tombol.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/keadaan/jadwal.dart';
import 'package:griphub_code/keadaan/pengatur_ingat.dart';
import 'package:griphub_code/keadaan/pengingat.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/ingat.dart';
import 'package:griphub_code/layar/jadwal.dart';
import 'package:griphub_code/layar/pengingat.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/protokol/pesan.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;
const menitan = 60000, jaman = 60 * menitan, harian = 24 * jaman;

/// Rabu 23 Desember 2026, pukul [j] WIB; [hari] dari hari itu.
int pukul(String j, [int hari = 0]) => saatWib(DateTime.utc(2026, 12, 23 + hari), j);

// --- bahan ---

/// Seandainya server keliru ikut mengirim isinya.
const kunciRahasia = 'isi-kunci-yang-tidak-boleh-tampil';
Isi fakta({List<Isi> work = const [], List<Isi> keys = const [], List<Isi> stopped = const [], Isi? last, Isi? session, num? average, Isi? disk, List<int> deaths = const [], Isi? backup, Isi? cost, String? latest, bool custom = false, List<Isi> items = const []}) =>
    {'work': work, 'keys': keys, 'stopped': stopped, 'last': last, 'session': session, 'average': average, 'disk': disk, 'deaths': deaths, 'backup': backup, 'cost': cost, 'custom': custom, 'latest': latest, 'items': items};
Isi chatIsi([String judul = 'Rapikan checkout']) => {'chat': 'c1', 'title': judul, 'folder': '/home/kamu/toko-kopi'};
Isi kerja(int sejak, {int files = 3}) => {...chatIsi(), 'since': sejak, 'files': files};
Isi kunciLama(int at) => {...chatIsi(), 'id': 'k1', 'kind': 'github', 'at': at, 'value': kunciRahasia};
Isi buatan(int at, {String teks = 'cek PR', String id = 'i_1', String? chat, String by = 'user'}) => {'id': id, 'text': teks, 'chat': chat, 'title': chat == null ? null : 'Rapikan checkout', 'when': {'kind': 'once', 'at': at}, 'by': by};

BarisChat chatDi(String keadaan, int at, {int? sejak}) => BarisChat({'chat': 'c1', 'title': 'Rapikan checkout', 'folder': '/home/kamu/toko-kopi', 'state': keadaan, 'at': at, 'since': ?sejak});

BahanServer server(int kini, {Isi? f, List<BarisChat> baris = const [], List<PesanTerjadwal> jadwal = const [], bool tersambung = true, int? sampai, int? putus}) =>
    BahanServer(id: 's1', nama: 'vps', fakta: f == null ? null : FaktaIngat(f, kini), baris: baris, jadwal: jadwal, tersambung: tersambung, sampai: sampai, putusSejak: putus);

final semuaNyala = AturanIngat(pilihan: {for (final j in JenisIngat.values) j: true});
const tanpaTenang = AturanIngat(tenang: null);

PutusanIngat putus(BahanServer s, int kini, {AturanIngat? aturan, CatatanIngat? c, int terbuka = 0}) => putuskanIngat(calonIngat([s], kini), aturan ?? semuaNyala, c ?? CatatanIngat(), kini, terbuka: terbuka);
List<JenisIngat> jenis(Iterable<Ingat> x) => [for (final i in x) i.jenis];

void main() {
  group('jam tenang', () {
    test('melewati tengah malam, dan ujungnya tepat', () {
      const x = JamTenang('22:00', '07:00');
      expect(x.setelah(pukul('21:59')), pukul('21:59'));
      expect(x.setelah(pukul('22:00')), pukul('07:00', 1));
      expect(x.setelah(pukul('03:00')), pukul('07:00'));
      expect(x.setelah(pukul('07:00')), pukul('07:00'));
      expect(const JamTenang('12:00', '13:00').setelah(pukul('12:30')), pukul('13:00'));
      expect(JamTenang.baca('mati'), isNull);
      expect('${JamTenang.baca('rusak')}', '22:00-07:00');
    });

    test('menahan semuanya kecuali izin dari kerjaan yang sedang jalan', () {
      final n = pukul('23:30');
      final s = server(n, //
          f: fakta(work: [kerja(n - 2 * harian)], keys: [kunciLama(n - 2 * harian)], stopped: [{...chatIsi(), 'at': n - jaman, 'until': n - menitan, 'ready': true}], disk: {'free': 1, 'total': 100}, deaths: [n - 4, n - 3, n - 2, n - 1], latest: '9.9.9', items: [buatan(n - menitan)], cost: {'model': 'a', 'share': .7, 'instead': 'b', 'times': 5}, backup: {'last': null, 'first': n - 60 * harian, 'since': 3}),
          baris: [chatDi('waiting', n - 40 * menitan)], putus: n - 2 * jaman);
      final x = putus(s, n);
      expect(jenis(x.kini), [JenisIngat.izin]);
      expect(x.nanti.length, greaterThan(6));
      for (final y in x.nanti) {
        expect(y.pada, greaterThanOrEqualTo(pukul('07:00', 1)), reason: y.ingat.kunci);
      }
      // Tanpa jam tenang, yang sama muncul sekarang.
      expect(putus(s, n, aturan: AturanIngat(pilihan: semuaNyala.pilihan, tenang: null)).kini.length, greaterThan(3));
    });
  });

  group('batas per hari', () {
    test('beberapa pemicu datang bersamaan: satu yang lunak, yang terpenting', () {
      final n = pukul('12:00');
      final s = server(n, f: fakta(work: [kerja(n - 2 * harian), {...kerja(n - 3 * harian), 'folder': '/lain'}], stopped: [{...chatIsi(), 'at': n - jaman, 'until': n - menitan, 'ready': true}], latest: '9.9.9', cost: {'model': 'a', 'share': .7, 'instead': 'b', 'times': 5}));
      final c = CatatanIngat(), x = putus(s, n, c: c);
      expect(jenis(x.kini), [JenisIngat.kuota]);
      for (final y in x.nanti) {
        expect(y.pada, greaterThanOrEqualTo(pukul('07:00', 1)));
      }
      c.kirim(x.kini.single.kunci, n);
      // Sepanjang hari itu tidak ada lagi, dan besoknya giliran yang berikut.
      for (var jam = n; jam < pukul('22:00'); jam += 10 * menitan) {
        expect(putus(s, jam, c: c).kini, isEmpty);
      }
      expect(jenis(putus(s, pukul('07:00', 1), c: c).kini), [JenisIngat.tinjau]);
    });

    test('jeda sehat paling banyak dua, terpisah dari yang lunak', () {
      final n = pukul('15:00');
      final s = server(n, f: fakta(work: [kerja(n - 2 * harian)], session: {'from': n - 2 * jaman, 'to': n}), baris: [chatDi('running', n, sejak: n - 20 * menitan)]);
      final c = CatatanIngat(), x = putus(s, n, c: c);
      expect(jenis(x.kini), [JenisIngat.tinjau, JenisIngat.sesi, JenisIngat.tunggu]);
      for (final i in x.kini) {
        c.kirim(i.kunci, n);
      }
      final lagi = server(n + jaman, f: fakta(session: {'from': n - 2 * jaman, 'to': n + jaman}), baris: [chatDi('running', n + jaman, sejak: n + 5 * menitan)]);
      expect(putus(lagi, n + jaman, c: c).kini, isEmpty);
    });

    test('yang lunak tidak muncul dalam 30 menit setelah app dipakai, yang penting tetap', () {
      final n = pukul('12:00'), s = server(n, f: fakta(work: [kerja(n - 2 * harian)], disk: {'free': 1, 'total': 100}));
      final x = putus(s, n, terbuka: n - 10 * menitan);
      expect(jenis(x.kini), [JenisIngat.server]);
      expect(x.nanti.firstWhere((y) => y.ingat.jenis == JenisIngat.tinjau).pada, n + 20 * menitan);
    });
  });

  test('bawaan: hanya izin, buatan sendiri, jadwal besar, kunci, dan server yang menyala', () {
    const a = AturanIngat();
    expect([for (final j in JenisIngat.values) if (a.nyala(j)) j], [JenisIngat.izin, JenisIngat.buatan, JenisIngat.jadwal, JenisIngat.kunci, JenisIngat.server]);
  });

  test('izin diingatkan sekali, 30 menit setelah menunggu', () {
    final n = pukul('12:00'), c = CatatanIngat();
    expect(putus(server(n, baris: [chatDi('waiting', n - 29 * menitan)]), n).kini, isEmpty);
    final s = server(n, baris: [chatDi('waiting', n - 30 * menitan)]), x = putus(s, n, c: c);
    expect((x.kini.single.jenis, x.kini.single.tujuan), (JenisIngat.izin, 'chat:c1'));
    c.kirim(x.kini.single.kunci, n);
    expect(putus(s, n + jaman, c: c).kini, isEmpty);
  });

  test('jeda sehat hanya kalau ada giliran 15 menit terakhir', () {
    final n = pukul('15:00');
    BahanServer sesi(int usai) => server(n, f: fakta(session: {'from': usai - 100 * menitan, 'to': usai}));
    expect(jenis(putus(sesi(n - 14 * menitan), n).kini), [JenisIngat.sesi]);
    expect(putus(sesi(n - 15 * menitan), n).kini, isEmpty);
    // 89 menit belum sesi panjang.
    expect(putus(server(n, f: fakta(session: {'from': n - 89 * menitan, 'to': n})), n).kini, isEmpty);
    // Lewat tengah malam: di app yang sedang dipakai, jam tenang tidak berlaku.
    final malam = pukul('00:20', 1), a = AturanIngat(pilihan: semuaNyala.pilihan, tenang: null);
    BahanServer larut(int usai) => server(malam, f: fakta(session: {'from': usai - 10 * menitan, 'to': usai}), baris: [chatDi('done', usai)]);
    final x = putus(larut(malam - 5 * menitan), malam, aturan: a).kini.single;
    expect((x.jenis, x.tujuan), (JenisIngat.malam, 'nanti:c1'));
    expect(putus(larut(malam - 16 * menitan), malam, aturan: a).kini, isEmpty);
    // Sebelum tengah malam pun tidak ada.
    expect(putus(server(pukul('23:50'), f: fakta(session: {'from': pukul('23:30'), 'to': pukul('23:49')}), baris: [chatDi('done', pukul('23:49'))]), pukul('23:50'), aturan: a).kini, isEmpty);
  });

  test('yang telat menyebut kapan kejadiannya, bukan seolah baru saja', () {
    final n = pukul('12:00');
    final s = server(n, f: fakta(work: [kerja(pukul('16:00', -2))], keys: [kunciLama(pukul('10:00', -2))], items: [buatan(pukul('09:00', -1))], deaths: [n - 5 * jaman, n - 4 * jaman, n - 3 * jaman, n - 2 * jaman]), baris: [chatDi('waiting', pukul('10:15'))], putus: pukul('08:40'));
    String isi(JenisIngat j, [bool judul = false]) => [for (final i in calonIngat([s], n)) if (i.jenis == j) (judul ? i.isi(t0, n).judul : i.isi(t0, n).isi)].join(' / ');
    expect(isi(JenisIngat.tinjau), contains(t0.sejakPukul(pukul('16:00', -2), n)));
    expect(isi(JenisIngat.kunci), contains(t0.saatWibLalu(pukul('10:00', -2), n)));
    expect(isi(JenisIngat.buatan), contains(t0.seharusnya(t0.saatWibLalu(pukul('09:00', -1), n))));
    expect(isi(JenisIngat.izin), contains(t0.sejakPukul(pukul('10:15'), n)));
    expect('${isi(JenisIngat.server, true)} ${isi(JenisIngat.server)}', allOf(contains(t0.saatWibLalu(pukul('08:40'), n)), contains(t0.saatWibLalu(n - 2 * jaman, n))));
    for (final i in calonIngat([s], n)) {
      final x = i.isi(t0, n);
      expect('${x.judul} ${x.isi}'.toLowerCase(), isNot(contains('baru saja')), reason: i.kunci);
    }
  });

  test('ganti kunci: besok paginya, sekali, menyebut jenis dan chatnya', () {
    final n = pukul('15:00'), s = server(n, f: fakta(keys: [kunciLama(n)]));
    final x = putus(s, n);
    expect(x.kini, isEmpty);
    expect(x.nanti.single.pada, pukul('09:00', 1));
    final isi = x.nanti.single.ingat.isi(t0, pukul('09:00', 1));
    expect(isi.judul, contains('GitHub'));
    expect(isi.isi, contains('Rapikan checkout'));
  });

  test('jadwal yang luput tanpa chat dikabarkan sekali; yang punya chat dikabarkan lewat chatnya', () {
    final n = pukul('12:00');
    PesanTerjadwal j(String hasil, {String? chat}) => PesanTerjadwal({'id': 'j_1', 'name': 'Tes malam', 'text': 'x', 'chat': null, 'folder': '/x/toko', 'when': {'kind': 'daily', 'time': '02:00'}, 'credits': 10, 'minutes': 30, 'perm': 'ask', 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false, 'on': true, 'next': pukul('02:00', 1), 'fails': 0, 'last': {'at': pukul('02:00'), 'over': hasil, 'chat': ?chat}});
    for (final hasil in ['skipped', 'failed']) {
      final x = putus(server(n, jadwal: [j(hasil)]), n).kini.single;
      expect(x.jenis, JenisIngat.jadwal);
      expect(x.tujuan, 'jadwal');
      expect(x.isi(t0, n).judul, t0.ingatJadwalLuput('Tes malam', dilewati: hasil == 'skipped'));
      final c = CatatanIngat()..kirim(x.kunci, n);
      expect(putus(server(n, jadwal: [j(hasil)]), n + jaman, c: c).kini, isEmpty);
    }
    expect(putus(server(n, jadwal: [j('failed', chat: 'c1')]), n).kini, isEmpty);
    expect(putus(server(n, jadwal: [j('ok')]), n).kini, isEmpty);
    expect(putus(server(n + 8 * harian, jadwal: [j('skipped')]), n + 8 * harian).kini, isEmpty);
  });

  test('server MCP yang tidak menjawab dikabarkan sekali, walaupun sudah ada jalan berikutnya', () {
    final n = pukul('12:00');
    final j = PesanTerjadwal({'id': 'j_1', 'name': 'Tes malam', 'text': 'x', 'chat': null, 'folder': '/x/toko', 'when': {'kind': 'daily', 'time': '02:00'}, 'credits': 10, 'minutes': 30, 'perm': 'ask', 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false, 'on': true, 'next': pukul('02:00', 1), 'fails': 0, 'last': {'at': pukul('11:30'), 'over': 'ok', 'chat': 'c1'}, 'stalled': {'at': pukul('10:30'), 'text': 'Server MCP cuaca tidak menjawab selama 1 jam, jadi langkahnya dilewati.'}});
    final x = putus(server(n, jadwal: [j]), n).kini.single, isi = x.isi(t0, n);
    expect((x.jenis, x.tujuan, isi.judul), (JenisIngat.jadwal, 'jadwal', t0.ingatMcpMacet('Tes malam')));
    expect(isi.isi, contains('cuaca'));
    final c = CatatanIngat()..kirim(x.kunci, n);
    expect(putus(server(n, jadwal: [j]), n + jaman, c: c).kini, isEmpty);
  });

  test('jadwal besar diberi tahu 10 menit sebelumnya, yang biasa tidak', () {
    final n = pukul('14:00');
    PesanTerjadwal j({num kredit = 10, String izin = 'ask'}) => PesanTerjadwal({'id': 'j_1', 'name': 'Tes malam', 'text': 'x', 'chat': null, 'folder': '/x', 'when': {'kind': 'daily', 'time': '14:20'}, 'credits': kredit, 'minutes': 30, 'perm': izin, 'allow': <String>[], 'answer': null, 'late': 'skip', 'branch': false, 'on': true, 'next': pukul('14:20'), 'fails': 0});
    expect(putus(server(n, jadwal: [j(), j(kredit: 19)]), n).nanti, isEmpty);
    expect(putus(server(n, jadwal: [j(kredit: 20)]), n).nanti.single.pada, pukul('14:10'));
    // Yang memakai selang akan mengingatkan berkali-kali sehari, dan perintah saja tidak memakai kredit.
    expect(putus(server(n, jadwal: [PesanTerjadwal({...j(kredit: 20).j, 'when': {'kind': 'every', 'every': 30}}), PesanTerjadwal({...j(kredit: 20).j, 'only': true, 'check': {'command': 'npm audit', 'on': 'failed'}})]), n).nanti, isEmpty);
    expect(putus(server(n, jadwal: [j(izin: 'bypass')]), n).nanti.single.pada, pukul('14:10'));
  });

  test('ditunda satu jam: muncul lagi tepat waktu tanpa memakai jatah harian', () {
    final n = pukul('12:00'), s = server(n, f: fakta(work: [kerja(n - 2 * harian)])), c = CatatanIngat();
    final k = putus(s, n, c: c).kini.single.kunci;
    c
      ..kirim(k, n)
      ..tunda[k] = n + jaman;
    expect(putus(s, n + 59 * menitan, c: c).kini, isEmpty);
    expect(putus(s, n + jaman, c: c).kini.single.kunci, k);
    final lagi = CatatanIngat.baca(c.tulis(n));
    expect([lagi.sudah, lagi.tunda], [c.sudah, c.tunda]);
  });

  test('mode rahasia: tidak ada judul, proyek, atau isi apa pun; dan isi kunci tidak pernah ada', () {
    final n = pukul('12:00');
    final s = server(n, f: fakta(work: [kerja(n - 2 * harian)], keys: [kunciLama(n - 2 * harian)], stopped: [{...chatIsi(), 'at': n - jaman, 'until': n - menitan, 'ready': true}], last: {...chatIsi(), 'at': n - 3 * harian}, disk: {'free': 1, 'total': 100}, latest: '9.9.9', items: [buatan(n, teks: 'telepon bank', chat: 'c1')], cost: {'model': 'model-mahal', 'share': .7, 'instead': 'b', 'times': 5}), baris: [chatDi('waiting', n - jaman)], putus: n - 2 * jaman);
    final semua = calonIngat([s], n);
    expect({...jenis(semua)}.length, greaterThan(7));
    for (final i in semua) {
      final x = isiIngat(i, t0, n, rahasia: true);
      expect((x.judul, x.isi), ('GripHub Code', t0.punyaPengingat));
      expect(x.aksi, anyOf(isNull, t0.ingatBuka));
      final y = i.isi(t0, n);
      expect('${y.judul}${y.isi}${y.aksi}${i.kunci}', isNot(contains(kunciRahasia)));
    }
  });

  // --- app-nya ---

  group('di app', () {
    late Panggung p;
    late Isi dari;
    int kini() => kiniUji.millisecondsSinceEpoch;
    Isi satu(String keadaan, int at, {int? sejak}) => baris(chatA, 'Rapikan checkout', 'toko-kopi', keadaan, '', at, sejak: sejak);

    void pergi(WidgetTester t) => [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused].forEach(t.binding.handleAppLifecycleStateChanged);

    Future<void> tunggu(WidgetTester t, [int ms = 3000]) async {
      for (var i = 0; i < ms; i += 200) {
        await t.pump(const Duration(milliseconds: 200));
      }
    }

    Future<void> siap(WidgetTester t, {Isi? f, List<Isi> rows = const [], Map<String, String> setelan = const {}, Iterable<String> bisa = const ['remind'], bool belakang = true, bool layar = false}) async {
      p = Panggung(setelan: {'ingat:tenang': 'mati', ...setelan});
      dari = f ?? fakta();
      p.hub.jawab = (m) => m['t'] == 'reminders' ? dari : null;
      p.sapa(bisa);
      Berjalan.selisih = 0;
      if (layar) {
        await t.runAsync(siapkanHuruf);
        t.view
          ..physicalSize = const Size(780, 1688)
          ..devicePixelRatio = 2;
        addTearDown(t.view.reset);
      }
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await p.app.mulai();
      p.app.pengabar.pasang(p.server);
      p.server.addListener(p.app.ingat.berubah);
      if (layar) await t.pumpWidget(AppGriphub(p.app));
      p.pesan([{'t': 'chats', 'rows': rows, 'more': false}]);
      await tunggu(t, 600);
      if (belakang) {
        pergi(t);
        await tunggu(t);
      }
    }

    Future<void> tutupApp(WidgetTester t) async {
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      WidgetsBinding.instance.removeObserver(p.app);
      await bongkar(t);
      p.app.dispose();
      await t.pump(const Duration(minutes: 20));
    }

    List<Object?> tampil() => [for (final x in p.hp.ingatTampil) x['jenis']];

    testWidgets('buatan sendiri dititipkan ke Android, tampil sekali, dan menyebut waktunya kalau telat', (t) async {
      final n = kini();
      await siap(t, f: fakta(items: [buatan(n + 5 * jaman, id: 'i_2', chat: chatA), buatan(n - 2 * jaman)]));
      expect(p.hp.ingatTampil.single['judul'], 'cek PR');
      expect(p.hp.ingatTampil.single['isi'], contains(t0.seharusnya(t0.saatWibLalu(n - 2 * jaman, n))));
      final nanti = p.hp.ingatSiap.single;
      expect((nanti['pada'], nanti['tujuan'], nanti['aksi']), (n + 5 * jaman, 'ingat:${p.server.id}|chat:$chatA', t0.ingatBukaChat));
      p.app.ingat.atur().ignore();
      await tunggu(t);
      expect(p.hp.ingatTampil.length, 1);
      await tutupApp(t);
    });

    testWidgets('yang dibuat agent dititipkan selagi app masih terbuka, juga kalau gilirannya tidak sempat terlihat bekerja', (t) async {
      final n = kini();
      await siap(t, belakang: false, rows: [satu('waiting', n)]);
      await tunggu(t, 4000);
      expect(p.hp.ingatSiap, isEmpty);
      final lama = p.hub.terkirim.where((m) => m['t'] == 'reminders').length;
      dari = fakta(items: [buatan(n + jaman, chat: chatA, by: 'agent')]);
      // Izinnya baru disetujui, dan agent langsung selesai.
      p.pesan([{'t': 'chats', 'rows': [satu('done', n + 1)], 'more': false}]);
      await tunggu(t, 6000);
      expect(p.hp.ingatSiap.single['pada'], n + jaman);
      expect(p.hub.terkirim.where((m) => m['t'] == 'reminders').length, lama + 1);
      // Tanpa giliran baru, server tidak ditanya lagi.
      p.pesan([{'t': 'chats', 'rows': [satu('done', n + 1)], 'more': false}]);
      await tunggu(t, 6000);
      expect(p.hub.terkirim.where((m) => m['t'] == 'reminders').length, lama + 1);
      await tutupApp(t);
    });

    testWidgets('selagi app dipakai tidak ada notifikasi', (t) async {
      final n = kini();
      await siap(t, belakang: false, f: fakta(disk: {'free': 1, 'total': 100}), rows: [satu('waiting', n - 2 * jaman)]);
      await tunggu(t);
      expect(p.hp.ingatTampil, isEmpty);
      pergi(t);
      // Kartu izinnya ditunggu dulu sebentar, lalu yang lain tetap muncul.
      await tunggu(t, 9000);
      expect(tampil(), contains('server'));
      await tutupApp(t);
    });

    testWidgets('"Jangan ingatkan ini lagi" mematikan jenis itu, juga setelah app diperbarui', (t) async {
      final n = kini(), f = fakta(disk: {'free': 1, 'total': 100});
      await siap(t, f: f, rows: [satu('done', n)]);
      expect(tampil(), ['server']);
      p.hp.ingatAksi.add('mati|server');
      p.app.ingat.terimaAksi().ignore();
      await tunggu(t);
      expect(p.app.ingat.aturan.nyala(JenisIngat.server), isFalse);
      // App versi baru membaca setelan yang tersimpan di HP.
      final simpan = {for (final k in [...kunciIngat, 'ingat:catatan']) k: ?p.app.baca(k)};
      await tutupApp(t);
      expect(simpan['ingat:server'], 'mati');
      await siap(t, f: fakta(disk: {'free': 1, 'total': 100}, deaths: [n - 4, n - 3, n - 2, n - 1]), setelan: simpan);
      expect(p.app.ingat.aturan.nyala(JenisIngat.kunci), isTrue);
      expect(p.hp.ingatTampil, isEmpty);
      await tutupApp(t);
    });

    testWidgets('dengan kunci app, yang dikirim ke Android tidak memuat judul, proyek, atau isi', (t) async {
      final n = kini();
      await siap(t, setelan: {'kunci': 'ya'}, f: fakta(items: [buatan(n - menitan, teks: 'telepon bank', chat: chatA), buatan(n + jaman, id: 'i_2', teks: 'telepon bank', chat: chatA)], keys: [kunciLama(n - 2 * harian)], disk: {'free': 1, 'total': 100}), rows: [satu('waiting', n - jaman)]);
      final kirim = jsonEncode([p.hp.ingatTampil, p.hp.ingatSiap]);
      expect(p.hp.ingatTampil.length, greaterThan(1));
      for (final x in ['telepon', 'bank', 'checkout', 'toko-kopi', 'vps', 'GitHub', 'tolak']) {
        expect(kirim, isNot(contains(x)), reason: x);
      }
      await tutupApp(t);
    });

    testWidgets('izin yang lama menunggu bisa ditolak dari pengingatnya, dan hilang setelah dijawab', (t) async {
      final n = kini();
      await siap(t, belakang: false, rows: [satu('waiting', n - jaman)]);
      final lama = p.hub.jawab!;
      p.hub.jawab = (m) {
        if (m['t'] != 'chat.open') return const {'chat.close', 'answer'}.contains(m['t']) ? <String, Object?>{} : lama(m);
        final n = selesai()..hidup(fase: 'tools');
        Future.microtask(() => p.pesan([...n.pesan, {'t': 'question', 'chat': chatA, 'q': 'q_1', 'kind': 'permission', 'card': tanya('permission', 'Jalankan perintah ini?', pilihan: [pilih('once', 'Izinkan sekali', utama: true), pilih('deny', 'Tolak')])['card']}]));
        return <String, Object?>{};
      };
      pergi(t);
      await tunggu(t);
      final x = p.hp.ingatTampil.where((x) => x['jenis'] == 'izin').single;
      expect(x['judul'], t0.ingatIzin);
      final tolak = x['tolak']! as Map;
      expect((tolak['chat'], tolak['tanya'], tolak['id']), (chatA, 'q_1', 'deny'));
      p.pesan([{'t': 'chat.meta', 'chat': chatA, 'row': satu('running', kini(), sejak: kini())}]);
      await tunggu(t);
      expect(p.hp.ingatDitutup, contains(x['kunci']));
      await tutupApp(t);
    });

    testWidgets('dibangunkan Android: selesai dilaporkan, dan server yang tidak kenal pengingat tidak ditanya', (t) async {
      await siap(t, bisa: const []);
      p.app.ingat.dibangunkan().ignore();
      await tunggu(t);
      expect(p.hp.ingatSelesai, 1);
      expect(p.hub.terkirim.where((m) => m['t'] == 'reminders'), isEmpty);
      expect(p.hp.ingatTampil, isEmpty);
      await tutupApp(t);
    });

    testWidgets('notifikasi yang dimatikan juga mematikan semua pengingat', (t) async {
      final n = kini();
      await siap(t, setelan: {'kabar': 'mati'}, f: fakta(items: [buatan(n - menitan), buatan(n + jaman, id: 'i_2')], disk: {'free': 1, 'total': 100}));
      expect([...p.hp.ingatTampil, ...p.hp.ingatSiap], isEmpty);
      await tutupApp(t);
    });

    testWidgets('menekannya membuka tempatnya; "Lanjutkan" hanya mengisi kolom tulis', (t) async {
      await siap(t, layar: true, belakang: false, rows: [satu('done', kini())]);
      Future<void> ke(String x) async {
        p.app.pintasan.value = 'ingat:${p.server.id}|$x';
        await tunggu(t, 3200);
      }

      await ke('lanjut:$chatA');
      final r = t.widget<LayarChat>(find.byType(LayarChat)).ruang;
      expect((r.chat, r.tulisan.text), (chatA, t0.ingatLanjutkan));
      expect(p.hub.terkirim.where((m) => m['t'] == 'send'), isEmpty);
      r.tulisan.text = 'yang sudah kutulis';
      await ke('lanjut:$chatA');
      expect(r.tulisan.text, 'yang sudah kutulis');
      await ke('tinjau:$chatA');
      expect(find.byType(LayarTinjau), findsOneWidget);
      await ke('jadwal');
      expect((find.byType(LayarJadwal).evaluate().length, find.byType(LayarTinjau).evaluate().length), (1, 0));
      await ke('dari-versi-lain:x');
      expect(find.byType(LayarJadwal), findsNothing);
      await tutupApp(t);
    });

    testWidgets('jeda sehat di app yang sedang dipakai: kartu kecil, bisa ditutup, dan hilang sendiri', (t) async {
      final n = kini(), f = fakta(session: {'from': n - 2 * jaman, 'to': n});
      await siap(t, layar: true, belakang: false, f: f, setelan: {'ingat:sesi': 'ya'}, rows: [satu('done', n)]);
      await tunggu(t);
      expect(find.byType(NempelJeda), findsOneWidget);
      expect(find.text(t0.ingatSesiIsi), findsOneWidget);
      expect(p.hp.ingatTampil, isEmpty);
      await t.pump(KartuJeda.lama);
      await tunggu(t, 600);
      expect(find.byType(NempelJeda), findsNothing);
      await tutupApp(t);
    });
  });

  // --- layarnya ---

  group('layar', () {
    final kiniMs = kiniUji.millisecondsSinceEpoch;
    late Panggung p;
    List<Isi> isi = [];
    void buat({Iterable<String> bisa = const ['remind'], Map<String, String> setelan = const {}, bool en = false}) {
      Berjalan.selisih = kiniMs - DateTime.now().millisecondsSinceEpoch;
      addTearDown(() => Berjalan.selisih = 0);
      p = Panggung(en: en, setelan: setelan)..sapa(bisa);
      isi = [buatan(kiniMs + 15 * jaman, teks: 'Cek PR yang menunggu review', chat: chatA, by: 'agent'), buatan(kiniMs + 3 * harian, id: 'i_2', teks: 'Perpanjang domain toko')];
      p.hub.jawab = (m) => switch (m['t']) { 'reminders' => fakta(items: isi), 'reminder.save' => {'remind': 'i_9'}, 'reminder.remove' => <String, Object?>{}, _ => null };
      p.pesan(beranda);
    }

    Future<void> maju(WidgetTester t) async {
      await t.pump();
      await t.pump(const Duration(milliseconds: 400));
      await t.pump(const Duration(milliseconds: 400));
    }

    Future<void> akhir(WidgetTester t) async {
      await t.pump(const Duration(seconds: 3));
      p.app.dispose();
      await bongkar(t);
    }

    testWidgets('sakelar per jenis, jam tenang, dan semuanya padam kalau notifikasi mati', (t) async {
      buat();
      await pasang(t, p, LayarNotifikasi(server: p.server), ukuran: const Size(390, 3400));
      await maju(t);
      expect(find.byType(Saklar), findsNWidgets(JenisIngat.values.length));
      await t.tap(find.text(t0.namaIngat(JenisIngat.kuota)));
      await maju(t);
      expect(p.app.baca('ingat:kuota'), 'ya');
      await t.tap(find.text(t0.namaIngat(JenisIngat.kunci)));
      await maju(t);
      expect(p.app.baca('ingat:kunci'), 'mati');
      await t.tap(find.text(t0.jamTenang));
      await maju(t);
      await t.enterText(find.byType(EditableText).last, '06.30');
      await maju(t);
      await t.tap(find.text(t0.simpan));
      await maju(t);
      expect(p.app.baca('ingat:tenang'), '22:00-06:30');
      await t.tap(find.text(t0.kabarNama('mati')).first);
      await maju(t);
      expect(t.widgetList<Saklar>(find.byType(Saklar)).every((x) => !x.nyala && x.onUbah == null), isTrue);
      await akhir(t);
    });

    testWidgets('membuat, mengubah, dan menghapus pengingat', (t) async {
      buat(setelan: {'ingat:tenang': '22:00-07:00'});
      await pasang(t, p, LayarPengingat(server: p.server, kini: kiniMs));
      await maju(t);
      expect(find.text('Cek PR yang menunggu review'), findsOneWidget);
      await t.tap(find.text(t0.pengingatBaru));
      await maju(t);
      await t.enterText(find.byType(EditableText).first, '  siram tanaman ');
      await t.enterText(find.byType(EditableText).last, '23.00');
      await maju(t);
      await t.tap(find.text(t0.pengingatPasang));
      await maju(t);
      final m = p.hub.terkirim.lastWhere((m) => m['t'] == 'reminder.save');
      expect((m['text'], m['remind']), ('siram tanaman', null));
      expect(m['when'], {'kind': 'once', 'at': pukul('23:00', 2)});
      await t.pump(const Duration(seconds: 4));
      await t.tap(find.text('Perpanjang domain toko'));
      await maju(t);
      await t.ensureVisible(find.text(t0.pengingatHapus));
      await t.tap(find.text(t0.pengingatHapus));
      await maju(t);
      expect(p.hub.terkirim.lastWhere((m) => m['t'] == 'reminder.remove')['remind'], 'i_2');
      await akhir(t);
    });

    testWidgets('server yang belum mengenal pengingat: disebut perlu diperbarui', (t) async {
      buat(bisa: const []);
      await pasang(t, p, LayarNotifikasi(server: p.server), ukuran: const Size(390, 3400));
      await maju(t);
      expect(find.text(t0.perluServer(t0.pengingat)), findsOneWidget);
      expect(p.hub.terkirim.where((m) => m['t'] == 'reminders'), isEmpty);
      await akhir(t);
    });

    testWidgets('gambar', (t) async {
      buat(setelan: {'ingat:kuota': 'ya', 'ingat:rekap': 'ya'});
      await pasang(t, p, LayarNotifikasi(server: p.server));
      await maju(t);
      await t.drag(find.byType(ListView), const Offset(0, -330));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/90-atur-pengingat.png'));
      await pasang(t, p, LayarPengingat(server: p.server, kini: kiniMs), gelap: false);
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/91-pengingatmu.png'));
      await pasang(t, p, LayarAturPengingat(server: p.server, kini: kiniMs, awal: PengingatBuatan(isi.first)));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/92-ubah-pengingat.png'));
      p.app.ingat.kartu.value = calonIngat([server(kiniMs, f: fakta(session: {'from': kiniMs - 95 * menitan, 'to': kiniMs}))], kiniMs).firstWhere((x) => x.jenis == JenisIngat.sesi);
      await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
      await maju(t);
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/93-jeda-sehat.png'));
      p.app.ingat.kartu.value = null;
      await akhir(t);
    });
  });
}
