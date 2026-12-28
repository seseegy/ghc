// Yang dibuka dari chat, melawan layanan sungguhan: perubahan berkas, isi langkah, folder, model, saldo, dan perangkat.
@Timeout(Duration(minutes: 3))
library;

import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/beda.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/gambar.dart';
import 'package:griphub_code/keadaan/jadwal.dart';
import 'package:griphub_code/keadaan/rilis.dart';
import 'package:griphub_code/keadaan/server.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/protokol/kode.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'alat/panggung_layar.dart' show HpTiruan;
import 'alat/foto.dart';
import 'alat/hp_uji.dart';
import 'alat/panggung.dart';

late Panggung p;
late KunciUji kunci;
late HpUji hp;
Map<String, Object?> alat(String nama, Map<String, Object?> a) => {'tool': {'name': nama, 'arguments': a}};
Future<Isi> minta(String t, [Isi m = const {}]) async => await hp.s.minta(t, m) as Isi? ?? const {};

Foto berkasUji(String nama, List<int> isi) {
  final f = File('${Directory.systemTemp.createTempSync('berkas-').path}/x')..writeAsBytesSync(isi);
  return Foto(sha: '${sha256.convert(isi)}', mime: 'application/octet-stream', ukuran: isi.length, jalur: f.path, nama: nama);
}

void main() {
  if (tanpaPanggung != null) return test('kerja', () {}, skip: tanpaPanggung);
  setUpAll(() async {
    p = await Panggung.buka();
    kunci = KunciUji.buat();
    hp = await HpUji.buat(p, kunci);
    await hp.tersambung();
  });
  tearDownAll(() async {
    await hp.tutup();
    await p.tutup();
    kunci.buang();
  });

  test('gambar yang dibaca agent dan berkas dari HP', () async {
    await p.minta('png', {'path': 'desain.png'});
    await p.naskah([
      ('samakan', [alat('read', {'path': 'desain.png'}), {'text': 'Sudah sama.'}]),
      ('periksa log', [{'text': 'Ada galat.'}]),
    ]);
    final r = await hp.baru('samakan dengan desain.png');
    await r.selesai();
    final b = [...r.tetap, ...r.hidup].whereType<BarangLangkah>().firstWhere((x) => x.alat == 'read');
    expect(b.gambar.length, 1);
    final dari = PemuatGambar(hp.s, folder: Directory.systemTemp.createTempSync('gambar-'));
    final utuh = await dari.ambil(r.chat!, b.gambar.single);
    expect(jenisGambar(utuh).$1, 'image/png');

    r
      ..foto = [berkasUji('galat produksi.log', 'TypeError: x is undefined'.codeUnits), berkasUji('data.zip', List.generate(900000, (i) => i * 7 % 251))]
      ..tulisan.text = 'periksa log ini';
    await r.kirim();
    await r.selesai(ke: 2);
    expect(r.galat, isNull);
    expect([for (final x in [...r.tetap, ...r.hidup].whereType<BarangPesan>().last.berkas) x.nama], ['galat-produksi.log', 'data.zip']);
    expect([...r.tetap, ...r.hidup].whereType<BarangPesan>().last.teks, 'periksa log ini');
    final c = await p.minta('calls');
    expect((c['users']! as List).last, contains('TypeError: x is undefined'), reason: 'isinya sampai ke model');
    expect((c['users']! as List).last, contains('data.zip'));
  });

  test('info, ingatan, instruksi, ekspor, tandai, saran, dan baca berkas', () async {
    await p.minta('put', {'path': 'src/a/ekspor.ts', 'text': 'satu\ndua\n'});
    final r = await hp.baru('halo info');
    await r.selesai();
    final chat = {'chat': r.chat};
    final d = await minta('chat.info', chat);
    expect((d['context']! as Map)['window'], greaterThan(0));
    expect(((d['cost']! as Map)['rows']! as List), isNotEmpty);
    await minta('chat.prompt', {...chat, 'text': 'jawab singkat'});
    expect((await minta('chat.info', chat))['prompt'], 'jawab singkat');
    expect(((await minta('memory', {...chat, 'do': 'add', 'scope': 'project', 'text': 'pakai pnpm'}))['facts']! as List).length, 1);
    expect((await minta('skills', chat))['skills'], isA<List<Object?>>());
    expect((await minta('mcp', chat))['servers'], isA<List<Object?>>());
    expect((await minta('chat.export', chat))['text'], contains('halo info'));
    expect((await minta('test', chat))['status'], 'none');
    await minta('chat.mark', {...chat, 'pin': true, 'mute': true});
    await sampai('sematan sampai di daftar', () => (r.baris?.disematkan ?? false) && r.baris!.bisu);
    expect((await minta('files', {...chat, 'q': 'ekspor'}))['paths'], contains('src/a/ekspor.ts'));
    expect((await minta('files', {'folder': p.proyek, 'q': 'ekspor'}))['paths'], contains('src/a/ekspor.ts'));
    final f = await minta('file.read', {...chat, 'path': 'ekspor.ts'});
    expect((f['path'], f['text']), ('src/a/ekspor.ts', 'satu\ndua\n'));
    await expectLater(hp.s.minta('file.read', {...chat, 'path': '../../etc/passwd'}), throwsA(isA<GalatServer>()));
  });

  test('! ditolak selama mati, lalu menunggu setuju setelah dinyalakan di server', () async {
    final r = await hp.baru('buka chat shell');
    await r.selesai();
    r.tulisan.text = '!touch bukti-hp';
    await r.shell('!touch bukti-hp');
    expect(r.galat?.kode, Kode.tidakBoleh);
    expect(r.tulisan.text, '!touch bukti-hp', reason: 'tulisannya kembali');
    expect((await p.minta('exists', {'path': 'bukti-hp'}))['ok'], isFalse);
    r
      ..tutupGalat()
      ..tulisan.clear();
    await p.minta('shell', {'on': true});
    final f = r.shell('!touch bukti-hp');
    await sampai('kartunya tiba', () => r.k.tanya != null);
    expect(r.k.tanya!.jenis, 'shell');
    expect((await p.minta('exists', {'path': 'bukti-hp'}))['ok'], isFalse, reason: 'belum dijalankan sebelum disetujui');
    await r.jawab(r.k.tanya!, r.k.tanya!.kartu.pilihan.first);
    await f;
    expect(r.galat, isNull);
    expect((await p.minta('exists', {'path': 'bukti-hp'}))['ok'], isTrue);
    await sampai('hasilnya tampil sebagai langkah', () => [...r.tetap, ...r.hidup].whereType<BarangLangkah>().any((b) => b.judul.contains('touch bukti-hp')));
    await p.minta('shell', {'on': false});
    await r.shell('!touch lagi');
    expect(r.galat?.kode, Kode.tidakBoleh, reason: 'dimatikan lagi langsung berlaku');
  });

  test('Bypass ditolak selama mati, jalan tanpa bertanya setelah diizinkan, dan kembali bertanya begitu dimatikan di server', () async {
    await p.naskah([
      for (final x in ['satu', 'dua', 'tiga'])
        ('hapus $x', [
          {'tool': {'name': 'bash', 'arguments': {'command': 'rm -rf $x'}}},
          {'text': 'Beres $x.'},
        ]),
    ]);
    for (final x in ['satu', 'dua', 'tiga']) {
      await p.minta('put', {'path': '$x/a.txt', 'text': 'isi'});
    }
    Future<bool> ada(String x) async => (await p.minta('exists', {'path': '$x/a.txt'}))['ok'] as bool;
    final r = await hp.baru('buka chat bypass');
    await r.selesai();
    expect(await hp.s.minta('modes'), {'bypass': false});
    await r.atur(mode: 'bypass');
    expect(r.k.setelan!.mode, 'ask_risky');
    await p.minta('bypass', {'on': true});
    expect(await hp.s.minta('modes'), {'bypass': true});
    await r.atur(mode: 'bypass');
    await sampai('modenya tiba', () => r.k.setelan!.mode == 'bypass');
    r.tulisan.text = 'hapus satu';
    await r.kirim();
    await r.selesai(ke: 2);
    expect(await ada('satu'), isFalse, reason: 'tanpa bertanya');

    final b = await hp.baru('hapus dua', mode: 'bypass');
    await b.selesai();
    expect((await ada('dua'), b.k.setelan!.mode), (false, 'bypass'));

    await p.minta('bypass', {'on': false});
    await sampai('keduanya kembali bertanya', () => r.k.setelan!.mode == 'ask_risky' && b.k.setelan!.mode == 'ask_risky');
    r.tulisan.text = 'hapus tiga';
    await r.kirim();
    final q = await r.ditanya('permission');
    expect(await ada('tiga'), isTrue);
    await r.jawab(q, q.kartu.pilihan.firstWhere((x) => x.id == 'deny'));
    await r.selesai(ke: 3);
  });

  test('gambar dari HP sampai ke model, juga yang lebih besar dari satu potong', () async {
    final besar = fotoUji(700, 500), kecil = fotoUji(40, 30);
    expect(besar.ukuran, greaterThan(Batas.potongGambar), reason: 'harus lebih dari satu potong');
    await p.naskah([('apa isi gambar', [{'text': 'Dua gambar.'}])]);
    final r = await hp.baru('buka chat gambar');
    await r.selesai();
    r
      ..foto = [besar, kecil]
      ..tulisan.text = 'apa isi gambar ini';
    await r.kirim();
    expect(r.foto, isEmpty);
    await r.selesai(ke: 2);
    expect(r.galat, isNull);
    expect([...r.tetap, ...r.hidup].whereType<BarangPesan>().last.gambar, 2);
    final c = await p.minta('calls');
    expect((c['images']! as List).last, 2, reason: 'router menerima dua gambar');
    await sampai('salinan di HP dihapus', () => !File(besar.jalur).existsSync() && !File(kecil.jalur).existsSync());

    // Yang tersimpan di server bisa dilihat lagi dari HP, juga setelah berkasnya di sini hilang.
    final e = [for (final x in r.k.entri) if (x.isi.any((b) => b.k == 'user' && b.jumlahGambar > 0)) x.e].last;
    final dari = PemuatGambar(hp.s, folder: Directory.systemTemp.createTempSync('gambar-'));
    expect(dari.bisa, isTrue);
    expect(jenisGambar(await dari.ambil(r.chat!, AsalGambar(e: e, i: 1), kecil: true)).$1, anyOf('image/png', 'image/jpeg', 'image/webp'));
    await expectLater(dari.ambil(r.chat!, AsalGambar(e: e, i: 7)), throwsA(isA<GalatServer>()));

    // Tanpa tulisan, sebagai pesan pertama chat baru, dan gambar yang sudah ada di server.
    final lagi = fotoUji(40, 30);
    final x = Pesanan(ref: Server.refBaru(), teks: '', dibuat: DateTime.now().millisecondsSinceEpoch, folder: p.proyek, foto: [lagi]);
    final q = hp.s.ruang[x.kunciChat] = RuangChat(hp.s, pertama: x)
      ..dimuat = true
      ..dilihat = true;
    await hp.s.kirim(x);
    await q.selesai();
    expect(q.galat, isNull);
    expect([...q.tetap, ...q.hidup].whereType<BarangPesan>().single.gambar, 1);
    expect(((await p.minta('calls'))['images']! as List).last, 1);
  });

  test('kecepatan jawab terukur, dan salinan yang dikosongkan diambil lagi utuh dari server', () async {
    expect(await hp.s.ukurJawab(), isNotNull);
    final r = await hp.baru('isi yang disalin');
    await r.selesai();
    final id = r.chat!, isi = [for (final b in r.isi) if (b.k == 'user' || b.k == 'text') b.j.toString()];
    expect(isi, isNotEmpty);
    r.tinggalkan();
    await hp.s.kosongkanSalinan();
    expect(hp.s.ruang.containsKey(id), isFalse);
    expect((await hp.simpanan.entri(id)).entri, isEmpty);
    expect(hp.s.baris.containsKey(id), isTrue);
    final q = hp.s.buka(id)..lihat();
    await sampai('isinya kembali', () => q.isi.where((b) => b.k == 'user' || b.k == 'text').length == isi.length);
    expect([for (final b in q.isi) if (b.k == 'user' || b.k == 'text') b.j.toString()], isi);
  });

  test('perubahan ditinjau sampai selesai, dan yang diubah lagi perlu ditinjau ulang', () async {
    await p.minta('put', {'path': 'src/a.ts', 'text': 'satu\ndua\ntiga\n'});
    await p.naskah([
      ('ubah dua', [alat('edit', {'path': 'src/a.ts', 'oldText': 'dua', 'newText': 'DUA'}), alat('write', {'path': 'baru.txt', 'content': 'isi\n'}), {'text': 'Sudah.'}]),
      ('ubah lagi', [alat('edit', {'path': 'src/a.ts', 'oldText': 'tiga', 'newText': 'TIGA'}), {'text': 'Sudah lagi.'}]),
    ]);
    final r = await hp.baru('ubah dua');
    await r.selesai();
    var d = (await minta('diff', {'chat': r.chat}))['items']! as List;
    expect({for (final x in d.cast<Isi>()) x['path']: (x['plus'], x['minus'], x['reviewed'])}, {'src/a.ts': (1, 1, false), 'baru.txt': (1, 0, false)});
    final f = await minta('diff', {'chat': r.chat, 'path': 'src/a.ts'});
    final b = Beda.dari((f['patch']! as List).cast());
    expect([for (final x in b.baris) if (x.jenis == JenisBaris.tambah) (x.baru, x.teks)], [(2, 'DUA')]);
    expect([for (final x in b.baris) if (x.jenis == JenisBaris.kurang) (x.lama, x.teks)], [(2, 'dua')]);
    await minta('diff.mark', {'chat': r.chat, 'ids': [for (final x in d.cast<Isi>()) x['id']], 'on': true});
    d = (await minta('diff', {'chat': r.chat}))['items']! as List;
    expect(d.cast<Isi>().map((x) => x['reviewed']), everyElement(true));
    await r.kirim('ubah lagi');
    await r.selesai(ke: 2);
    d = (await minta('diff', {'chat': r.chat}))['items']! as List;
    expect({for (final x in d.cast<Isi>()) x['path']: x['reviewed']}, {'src/a.ts': false, 'baru.txt': true});
  });

  test('isi langkah yang panjang: potongannya menyambung utuh', () async {
    await p.minta('put', {'path': 'banyak.js', 'text': 'for (let i = 0; i < 9000; i++) console.log("baris ke " + i + " é")'});
    await p.naskah([('cetak banyak', [alat('bash', {'command': 'node banyak.js'}), {'text': 'Selesai.'}])]);
    final r = await hp.baru('cetak banyak', mode: 'ask_risky');
    await r.ditanya('permission');
    await r.jawab(r.k.tanya!, r.k.tanya!.kartu.pilihan.firstWhere((x) => x.id == 'once'));
    await r.selesai();
    final call = r.isi.firstWhere((b) => b.k == 'call').call;
    final isi = StringBuffer();
    var dari = 0, ukuran = 1;
    while (dari < ukuran) {
      final d = await minta('output', {'chat': r.chat, 'call': call, 'from': dari});
      isi.write(d['text']);
      dari += (d['text']! as String).length;
      ukuran = d['size']! as int;
    }
    expect('$isi', contains('baris ke 0 é'));
    expect('$isi', contains('baris ke 8999 é'));
    expect(isi.length, ukuran);
  });

  test('folder: yang terakhir dipakai, isinya, dan pencarian', () async {
    await p.minta('put', {'path': 'dalam/sekali/x', 'text': ''});
    final awal = await minta('folders');
    expect((awal['recent']! as List).cast<Isi>().map((x) => x['path']), contains(p.proyek));
    final isi = await minta('folders', {'path': p.proyek});
    expect((isi['dirs']! as List).cast<Isi>().map((x) => x['name']), containsAll(['dalam', 'src']));
    final cari = await minta('folders', {'path': p.proyek, 'q': 'dal'});
    expect((cari['dirs']! as List).cast<Isi>().map((x) => x['name']), ['dalam']);
  });

  test('model dan dalamnya berpikir berlaku di giliran berikutnya, dan saldo ikut berkurang', () async {
    await p.naskah([]);
    final r = await hp.baru('halo model');
    await r.selesai();
    final m = await minta('models');
    final ids = (m['models']! as List).cast<Isi>().map((x) => x['id']).toList();
    expect(ids, contains('claude-sonnet-5'));
    // Yang ditampilkan di rincian model, dalam bentuk yang dikirim server sekarang.
    final sonnet = (m['models']! as List).cast<Isi>().firstWhere((x) => x['id'] == 'claude-sonnet-5');
    expect((sonnet['facts']! as Map).keys, containsAll(['context', 'output', 'vision', 'thinking', 'tools', 'pdf', 'search', 'measured']));
    expect(panjangKonteks(sonnet), greaterThan(0));
    expect(biayaMinimum(sonnet), isNotNull);
    await r.atur(model: 'claude-sonnet-5', berpikir: 'high');
    await sampai('setelannya kembali dari server', () => r.k.setelan!.model == 'claude-sonnet-5' && r.k.setelan!.berpikir == 'high');
    final sebelum = hp.s.akun!.hariIni;
    await r.kirim('sekali lagi');
    await r.selesai(ke: 2);
    final giliran = r.isi.lastWhere((b) => b.k == 'turn');
    expect(giliran.j['models'], ['claude-sonnet-5']);
    await sampai('biaya hari ini naik', () => hp.s.akun!.hariIni > sebelum);
  });

  test('kecepatan menulis sampai ke HP, dan giliran yang hanya memanggil tool tidak punya', () async {
    const pakai = {'input': 5000, 'output': 120};
    await p.naskah([
      ('tulis panjang', [alat('bash', {'command': 'sleep 1'}), {'text': 'Jawaban yang cukup panjang supaya bisa diukur. ' * 10, 'paceMs': 15, 'usage': pakai}]),
      ('hapus saja', [alat('bash', {'command': 'rm -rf dalam'})]),
    ]);
    final r = await hp.baru('tulis panjang');
    await r.selesai();
    final x = Ringkasan(r.isi.lastWhere((b) => b.k == 'turn').j), w = x.tulis!;
    expect(w.token, 120);
    // Seluruh giliran memuat tool satu detik; fase menulisnya tidak.
    expect(w.ms, inInclusiveRange(300, x.ms - 1000));
    await r.kirim('hapus saja');
    final q = await r.ditanya('permission');
    await r.jawab(q, q.kartu.pilihan.firstWhere((x) => x.henti));
    await r.selesai(ke: 2);
    expect(Ringkasan(r.isi.lastWhere((b) => b.k == 'turn').j).tulis, isNull);
  });

  test('rincian kredit dari server, dan batas harian yang diganti dari HP', () async {
    final d = await hp.s.ambilKredit();
    expect(d['batches'], isA<List<Object?>>());
    final lama = hp.s.akun!.batas;
    expect(await hp.s.coba('limits.set', {'daily': 7.5}), isNotNull);
    await sampai('batasnya dikabarkan', () => hp.s.akun!.batas == 7.5);
    expect((await hp.s.ambilKredit())['daily'], 7.5);
    await hp.s.coba('limits.set', {'daily': lama});
    await sampai('batasnya kembali', () => hp.s.akun!.batas == lama);
  });

  test('batas satu chat diganti dari HP, dan urutan model punya angkanya', () async {
    final r = await hp.baru('halo batas');
    await r.selesai();
    await minta('limits.set', {'chat': r.chat, 'session': 7.5});
    expect((await minta('chat.info', {'chat': r.chat}))['limit'], 7.5);
    await minta('limits.set', {'chat': r.chat, 'session': 0});
    expect((await minta('chat.info', {'chat': r.chat}))['limit'], anyOf(0, isNull));
    final m = ((await minta('models'))['models']! as List).cast<Map<String, dynamic>>();
    expect(m.every((x) => x.containsKey('wait') && x.containsKey('used')), isTrue);
  });

  test('undo dari HP: berkas dan chat kembali, pesannya siap diubah, lalu undonya dibatalkan', () async {
    final f = File('${p.proyek}/undo.txt')..writeAsStringSync('awal\n');
    await p.naskah([
      ('ubah undo', [alat('edit', {'path': 'undo.txt', 'oldText': 'awal', 'newText': 'akhir'}), alat('write', {'path': 'undo-baru.txt', 'content': 'x\n'}), {'text': 'Sudah.'}]),
    ]);
    final r = await hp.baru('halo undo');
    await r.selesai();
    await r.kirim('ubah undo');
    await r.selesai(ke: 2);
    expect(f.readAsStringSync(), 'akhir\n');
    final e = r.k.entri.lastWhere((x) => x.isi.any((b) => b.k == 'user')).e;
    var d = await minta('undo.plan', {'chat': r.chat, 'e': e});
    expect({for (final x in (d['items']! as List).cast<Isi>()) x['path']: (x['action'], x['touched'])}, {'undo.txt': ('restore', false), 'undo-baru.txt': ('delete', false)});
    // Berkas yang berubah setelah daftarnya dibuat: ditolak, dan tidak ada yang ditimpa.
    f.writeAsStringSync('diubah orang\n');
    await expectLater(r.urungkan(e, 'both', d['plan']! as String), throwsA(isA<GalatServer>().having((x) => x.kode, 'kode', Kode.rencanaLama)));
    expect(f.readAsStringSync(), 'diubah orang\n');
    d = await minta('undo.plan', {'chat': r.chat, 'e': e});
    expect((d['items']! as List).cast<Isi>().firstWhere((x) => x['path'] == 'undo.txt')['touched'], isTrue);
    await r.urungkan(e, 'both', d['plan']! as String);
    expect(f.readAsStringSync(), 'awal\n');
    expect(File('${p.proyek}/undo-baru.txt').existsSync(), isFalse);
    expect(r.tulisan.text, 'ubah undo');
    await sampai('pesannya hilang dari chat', () => !r.isi.any((b) => b.k == 'user' && b.teks == 'ubah undo'));
    expect(r.k.lompat, 0);
    BarangKabar? undo() => r.tetap.whereType<BarangKabar>().where((x) => x.jenis == 'undo').lastOrNull;
    await sampai('undo bisa dibatalkan', () => undo()?.sebab == 'undo');
    final ulang = await minta('redo', {'chat': r.chat});
    expect((ulang['items']! as List), isNotEmpty);
    await r.batalUrungkan(ulang['plan']! as String);
    expect(f.readAsStringSync(), 'diubah orang\n');
    await sampai('pesannya kembali', () => r.isi.any((b) => b.k == 'user' && b.teks == 'ubah undo'));
    expect(r.k.lompat, 0);
  });

  test('simpan ke git dari HP: hanya berkas yang dipilih yang tersimpan', () async {
    String git(List<String> a) {
      final x = Process.runSync('git', ['-c', 'user.name=Uji', '-c', 'user.email=uji@example.com', ...a], workingDirectory: p.proyek);
      expect(x.exitCode, 0, reason: '${x.stderr}');
      return '${x.stdout}'.trim();
    }

    final baru = !Directory('${p.proyek}/.git').existsSync();
    if (baru) git(['init', '-q', '-b', 'utama']);
    git(['config', 'user.name', 'Uji']);
    git(['config', 'user.email', 'uji@example.com']);
    git(['add', '-A']);
    git(['commit', '-q', '--allow-empty', '-m', 'awal']);
    await p.naskah([('tulis dua', [alat('write', {'path': 'git-a.txt', 'content': 'a\n'}), {'text': 'Sudah.'}])]);
    final r = await hp.baru('tulis dua');
    await r.selesai();
    File('${p.proyek}/git-b.txt').writeAsStringSync('b\n');
    final d = await minta('commit.plan', {'chat': r.chat});
    final f = {for (final x in (d['files']! as List).cast<Isi>()) x['path']: x};
    expect(f.keys, containsAll(['git-a.txt', 'git-b.txt']));
    expect((f['git-a.txt']!['chosen'], f['git-a.txt']!['kind']), (true, 'new'));
    final judul = await minta('commit.title', {'chat': r.chat, 'paths': ['git-a.txt']});
    expect(judul.keys, containsAll(['message', 'risky']));
    final x = await minta('commit', {'chat': r.chat, 'paths': ['git-a.txt'], 'message': 'Tambah a dari HP'});
    expect(x['title'], 'Tambah a dari HP');
    expect(git(['log', '-1', '--format=%s']), 'Tambah a dari HP');
    expect(git(['show', '--name-only', '--format=', 'HEAD']), 'git-a.txt');
    expect(git(['status', '--short']), contains('?? git-b.txt'));
    await expectLater(minta('commit', {'chat': r.chat, 'paths': ['git-a.txt'], 'message': 'lagi'}), throwsA(isA<GalatServer>().having((x) => x.kode, 'kode', Kode.rencanaLama)));
    if (baru) Directory('${p.proyek}/.git').deleteSync(recursive: true);
  });

  test('pesan terjadwal dari HP: dijalankan server di chat baru, bertanda, dan hasilnya belum dibaca', () async {
    await sampai('kemampuan server diketahui', () => hp.s.bisa.contains('schedule'));
    await p.naskah([('kerja malam', [{'text': 'Semua tes lulus.'}])]);
    // Server membulatkannya ke detik.
    final waktu = (DateTime.now().millisecondsSinceEpoch ~/ 1000 + 3) * 1000;
    final item = PesanTerjadwal((await minta('schedule.save', {'text': 'kerja malam', 'folder': p.proyek, 'when': WaktuJadwal.sekali(waktu).isi, 'credits': 5, 'minutes': 30, 'perm': 'ask', 'allow': <String>[], 'model': 'gpt-5.6-luna', 'thinking': 'low'}))['item']! as Isi);
    expect((item.nama, item.chat, item.nyala, item.berikut, item.susulkan), ('kerja malam', null, true, waktu, true));
    expect(await hp.s.ambilJadwal(), isTrue);
    expect(hp.s.jadwal.single.id, item.id);
    await sampai('jadwalnya selesai', () => hp.s.baris.values.any((b) => b.judul.contains('kerja malam') && b.akhir == 'ok' && b.belumDibaca));
    await hp.s.ambilJadwal();
    final x = hp.s.jadwal.single, b = hp.s.baris[x.terakhir!.chat]!;
    expect((x.terakhir!.hasil, x.nyala, b.belumDibaca, b.akhir), ('ok', false, true, 'ok'));
    final r = hp.s.buka(b.chat)..lihat();
    await sampai('isinya sampai', () => r.k.siap && r.isi.any((y) => y.k == 'turn'));
    expect(r.isi.firstWhere((y) => y.k == 'user').jadwal, (nama: 'kerja malam', pada: waktu));
    expect(r.k.setelan!.model, 'gpt-5.6-luna');
    r.tinggalkan();
    // Yang salah ditolak dengan kalimat dari server.
    await expectLater(minta('schedule.save', {'text': 'x', 'folder': p.proyek, 'when': WaktuJadwal.sekali(waktu).isi, 'credits': 5, 'perm': 'ask'}), throwsA(isA<GalatServer>()));
    await minta('schedule.do', {'sched': item.id, 'do': 'remove'});
    await hp.s.ambilJadwal();
    expect(hp.s.jadwal, isEmpty);
  });

  test('chat disalin ke chat baru', () async {
    final r = await hp.baru('asal');
    await r.selesai();
    final d = await minta('chat.fork', {'chat': r.chat, 'e': r.k.ujung});
    final b = hp.s.buka(d['chat']! as String)..lihat();
    await sampai('isinya sama', () => b.isi.any((x) => x.k == 'user' && x.teks == 'asal') && b.isi.any((x) => x.k == 'turn'));
    expect(b.chat, isNot(r.chat));
  });

  test('fork dari pesan kedua: isinya sampai sebelum pesan itu, dan pesannya kembali untuk diubah', () async {
    final r = await hp.baru('pertama');
    await r.selesai();
    await r.kirim('kedua');
    await r.selesai(ke: 2);
    final e = r.k.entri.firstWhere((x) => x.isi.any((b) => b.k == 'user' && b.teks == 'kedua')).e;
    final d = await minta('chat.fork', {'chat': r.chat, 'e': e});
    expect(d['text'], 'kedua');
    final b = hp.s.buka(d['chat']! as String)..lihat();
    await sampai('isi pertamanya ada', () => b.isi.any((x) => x.k == 'user' && x.teks == 'pertama') && b.k.siap);
    expect(b.isi.where((x) => x.k == 'user').map((x) => x.teks), ['pertama']);
    // Pesan pertama tidak punya isi sebelumnya.
    final p1 = r.k.entri.firstWhere((x) => x.isi.any((b) => b.k == 'user')).e;
    expect(await minta('chat.fork', {'chat': r.chat, 'e': p1}), {'chat': null, 'text': 'pertama'});
    // Dari daftar chat, tempat forknya adalah ujung yang disebut barisnya.
    final f = await minta('chat.fork', {'chat': r.chat, 'e': hp.s.baris[r.chat]!.ujung});
    expect(f['chat'], isNotNull);
  });

  test('fork dari jawaban lama', () async {
    final r = await hp.baru('jawab satu');
    await r.selesai();
    await r.kirim('jawab dua');
    await r.selesai(ke: 2);
    final h = r.tetap.whereType<BarangHasil>().first;
    expect(h.jawaban, isNotEmpty);
    final d = await minta('chat.fork', {'chat': r.chat, 'e': h.e});
    final b = hp.s.buka(d['chat']! as String)..lihat();
    await sampai('terbuka', () => b.k.siap);
    expect(b.isi.where((x) => x.k == 'user').map((x) => x.teks), ['jawab satu']);
  });

  test('ganti nama, cari, arsip, dan hapus sampai hilang dari server', () async {
    final r = await hp.baru('cari aku nanti');
    await r.selesai();
    final id = r.chat!;
    await minta('chat.name', {'chat': id, 'name': 'Zebra kasir'});
    await sampai('namanya berganti', () => hp.s.baris[id]!.judul == 'Zebra kasir');
    expect((await hp.s.cariChat(cari: 'ZEBRA kas')).baris.map((b) => b.chat), [id]);
    expect((await hp.s.cariChat(cari: 'zebra', folder: '/tidak/ada')).baris, isEmpty);
    expect((await hp.s.cariChat(arsip: true)).baris, isEmpty);
    await minta('chat.archive', {'chat': id, 'on': true});
    await sampai('diarsipkan', () => hp.s.baris[id]!.arsip);
    expect((await hp.s.cariChat(cari: 'zebra')).baris, isEmpty);
    expect((await hp.s.cariChat(arsip: true)).baris.map((b) => b.chat), [id]);
    // Daftar yang disegarkan tidak menyebut yang diarsipkan, tetapi juga tidak menghapusnya dari HP.
    await hp.s.segarkan();
    expect(hp.s.baris[id]!.arsip, isTrue);
    await minta('chat.archive', {'chat': id, 'on': false});
    await sampai('kembali', () => !hp.s.baris[id]!.arsip);
    await minta('chat.delete', {'chat': id});
    await sampai('hilang dari HP', () => !hp.s.baris.containsKey(id) && r.hilang);
    expect((await hp.s.cariChat(cari: 'zebra')).baris, isEmpty);
    await expectLater(hp.s.minta('chat.open', {'chat': id}), throwsA(isA<GalatServer>()));
  });

  test('muat ulang: isinya kembali utuh dan berurutan, di layar maupun di simpanan', () async {
    final r = await hp.baru('satu');
    await r.selesai();
    await r.kirim('dua');
    await r.selesai(ke: 2);
    List<String> urut() => [for (final e in r.k.entri) e.e];
    final asal = urut();
    // Salinan yang rusak: satu entri hilang dan satu berisi tulisan lain.
    r.k.entri = [r.k.entri.last];
    expect(await r.muatUlang(), isTrue);
    // Catatan kredit giliran bisa menyusul sesudah gilirannya selesai, jadi isinya boleh bertambah satu di ujung.
    await sampai(() => 'utuh lagi: $asal lalu ${urut()}', () => '${urut().take(asal.length).toList()}' == '$asal');
    expect(r.k.lompat, 0);
    final (:entri, uraian: _) = await hp.simpanan.entri(r.chat!);
    expect([for (final e in entri) e.e].take(asal.length), asal);
    await r.kirim('tiga');
    await r.selesai(ke: 3);
    expect(r.k.lompat, 0);
  });

  test('ringkas dari HP: chat pendek ditolak dengan alasan, chat panjang diringkas dan tetap bisa dilanjutkan', () async {
    final r = await hp.baru('chat yang diringkas');
    await r.selesai();
    hp.kabar.clear();
    await r.ringkas();
    expect(hp.kabar, [hp.s.teks.belumRingkas]);
    expect(r.jumlah('compact'), 0);
    for (var i = 2; i <= 4; i++) {
      await r.kirim('bagian $i ${'kata yang banyak ' * 5000}');
      await r.selesai(ke: i);
    }
    hp.kabar.clear();
    await r.ringkas();
    printOnFailure('kabar: ${hp.kabar}');
    await sampai('diringkas', () => r.jumlah('compact') == 1 && r.diam);
    expect(hp.kabar, isEmpty);
    expect(r.k.lompat, 0);
    await r.kirim('sesudah');
    await r.selesai(ke: 5);
  });

  test('perangkat lain: tampak di daftar, lalu dicabut dari HP ini dan langsung keluar', () async {
    final lain = await HpUji.buat(p, KunciUji.buat());
    await lain.tersambung();
    await sampai('keduanya terdaftar', () async => ((await minta('devices'))['devices']! as List).length == 2);
    final d = ((await minta('devices'))['devices']! as List).cast<Isi>();
    expect(d.singleWhere((x) => x['here'] == true)['id'], hp.hasil.perangkat);
    await minta('device.remove', {'device': lain.hasil.perangkat});
    await sampai('dicabut', () => lain.s.fase == FaseSambung.dicabut);
    await lain.tutup();
  });

  test('dua server sungguhan dalam satu app: keduanya tersambung, dan chatnya tidak tercampur', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    PemeriksaRilis.ambil = (_) async => '[]';
    final q = await Panggung.buka(), folder = Directory.systemTemp.createTempSync('dua-');
    final satu = KunciUji.buat();
    Future<Simpanan> simpan(String n) => Simpanan.buka(databaseFactoryFfiNoIsolate, '${folder.path}/griphub$n.db');
    final utama = await simpan('');
    final app = Aplikasi(
      hp: HpTiruan(), simpanan: utama, setelan: const {'bahasa': 'id'}, bukaSimpanan: (id) => simpan('-$id'), hapusSimpanan: (id) async {}, //
      penghubung: (s, x) => PenghubungIsolate(tujuan: s.tujuan, titik: satu.titik, tanda: satu.tanda, setelan: x),
    );
    await app.mulai();
    await app.dipasangkan(await HpUji.pasangkan(p, satu));
    await app.dipasangkan(await HpUji.pasangkan(q, satu));
    final [a, b] = app.servers;
    await sampai('keduanya tersambung', () => a.tersambung && b.tersambung);
    await p.naskah([('dari a', [{'text': 'Jawaban server A.'}])]);
    await q.naskah([('dari b', [{'text': 'Jawaban server B.'}])]);
    app.pindah(a);
    final ra = app.chatBaru('dari a', p.proyek);
    app.pindah(b);
    final rb = app.chatBaru('dari b', q.proyek);
    String jawaban(RuangChat r) => r.tetap.whereType<BarangHasil>().map((x) => x.jawaban).join();
    await sampai('keduanya menjawab', () => jawaban(ra).isNotEmpty && jawaban(rb).isNotEmpty);
    expect((jawaban(ra), jawaban(rb)), ('Jawaban server A.', 'Jawaban server B.'));
    expect((a.baris.containsKey(rb.chat), b.baris.containsKey(ra.chat)), (false, false));
    expect((app.serverUntuk(ra.chat!), app.serverUntuk(rb.chat!)), (a, b));
    // Satu diputus; yang lain tetap bekerja.
    await app.putuskan();
    expect(app.servers, [a]);
    expect(app.server, a);
    await a.minta('ping');
    app.dispose();
    await utama.tutup();
    await q.tutup();
    satu.buang();
  });
}
