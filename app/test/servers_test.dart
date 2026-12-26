// Lebih dari satu server: menambah, berpindah, simpanan yang terpisah, notifikasi dari semuanya, dan pencabutan salah satunya.
library;

import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/rilis.dart';
import 'package:griphub_code/keadaan/server.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/mulai.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/tautan.dart';
import 'package:griphub_code/sambungan/pairing.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:griphub_code/sambungan/server.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'alat/isi.dart' as isi;
import 'alat/isi.dart' show chatA;
import 'alat/panggung_layar.dart';

const t0 = Teks.indonesia;

HasilPairing pasangan(String nama, String host, {String akun = 'kamu', String alamat = ''}) =>
    HasilPairing(tujuan: Tujuan(alamat: alamat.isEmpty ? '$nama.contoh.id' : alamat, port: 22, akun: akun, host: 'ssh-ed25519 $host'), perangkat: 'd_$nama', namaServer: nama, namaHp: 'Pixel');

/// App dengan simpanan sungguhan di folder sementara, yang bisa ditutup dan dibuka lagi.
class Hidup {
  Hidup(this.folder);
  final Directory folder;
  late Simpanan utama;
  late Aplikasi app;
  late HpTiruan hp;
  final hub = <String, HubTiruan>{};

  Future<void> nyala() async {
    hub.clear();
    hp = HpTiruan();
    utama = await Simpanan.buka(databaseFactoryFfiNoIsolate, '${folder.path}/griphub.db');
    app = Aplikasi(
      hp: hp, simpanan: utama, setelan: {'bahasa': 'id', ...await utama.setelan()}, //
      penghubung: (s, _) => hub[s.nama] = HubTiruan(),
      bukaSimpanan: (id) => Simpanan.buka(databaseFactoryFfiNoIsolate, '${folder.path}/griphub-$id.db'),
      hapusSimpanan: (id) => databaseFactoryFfiNoIsolate.deleteDatabase('${folder.path}/griphub-$id.db'),
    );
    await app.mulai();
  }

  Future<void> mati() async {
    final d = [for (final s in app.servers) if (s.id.isNotEmpty) s.simpanan!];
    app.dispose();
    for (final x in [utama, ...d]) {
      await x.tutup();
    }
  }

  Server s(String nama) => app.servers.firstWhere((x) => x.kenal.nama == nama);
  List<String> get berkas => [for (final f in folder.listSync()) if (f.path.endsWith('.db')) f.uri.pathSegments.last]..sort();
}

Isi baris(String chat, String judul, String keadaan) => {'t': 'chat.meta', 'chat': chat, 'row': {'chat': chat, 'title': judul, 'folder': '/x', 'state': keadaan, 'at': 5}};
const chatX = 'c_xxxxxxxxxxxxxxxxxxxxxxxx';

void main() {
  late Directory folder;
  late Hidup h;
  setUp(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    PemeriksaRilis.ambil = (_) async => '[]';
    folder = Directory.systemTemp.createTempSync('servers-');
    h = Hidup(folder);
    await h.nyala();
  });
  tearDown(() async {
    await h.mati();
    folder.deleteSync(recursive: true);
  });

  test('yang pertama di simpanan utama, berikutnya punya berkas sendiri, dan semuanya kembali setelah app dibuka lagi', () async {
    expect(h.app.server, isNull);
    await h.app.dipasangkan(pasangan('rumah', 'AAA'));
    expect((h.app.server!.kenal.nama, h.app.server!.id), ('rumah', ''));
    h.app.tulis('baru:folder', '/rumah/app');
    await h.app.dipasangkan(pasangan('kantor', 'BBB'));
    expect(h.app.server!.kenal.nama, 'kantor', reason: 'yang baru langsung tampil');
    expect([for (final s in h.app.servers) s.kenal.nama], ['rumah', 'kantor']);
    expect(h.app.baca('baru:folder'), isNull, reason: 'folder terakhir milik server masing-masing');
    h.app
      ..tulis('baru:folder', '/kantor/web')
      ..tulis('tema', 'terang');
    h.hub['kantor']!.fase(FaseSambung.tersambung);
    h.hub['kantor']!.pesan([baris(chatX, 'Di kantor', 'done')]);
    expect(h.berkas.length, 2);
    await h.mati();

    await h.nyala();
    expect([for (final s in h.app.servers) s.kenal.nama], ['rumah', 'kantor']);
    expect(h.app.server!.kenal.nama, 'kantor');
    expect(h.s('kantor').baris.keys, [chatX]);
    expect(h.s('rumah').baris, isEmpty);
    expect((h.app.baca('baru:folder'), h.app.baca('tema')), ('/kantor/web', 'terang'));
    h.app.pindah(h.s('rumah'));
    expect((h.app.baca('baru:folder'), h.app.baca('tema')), ('/rumah/app', 'terang'));
  });

  test('server yang sama disambungkan lagi: diganti, bukan digandakan', () async {
    await h.app.dipasangkan(pasangan('rumah', 'AAA'));
    await h.app.dipasangkan(pasangan('kantor', 'BBB'));
    await h.app.dipasangkan(pasangan('rumah', 'AAA', alamat: '192.168.1.5'));
    await h.app.dipasangkan(pasangan('kantor', 'BBB', alamat: '10.0.0.9'));
    expect([for (final s in h.app.servers) '${s.kenal.nama} ${s.kenal.tujuan.alamat}'], ['rumah 192.168.1.5', 'kantor 10.0.0.9']);
    expect(h.berkas.length, 2);
  });

  test('salah satu dicabut: yang lain tetap, berkasnya hilang, dan kunci HP baru dihapus setelah yang terakhir', () async {
    await h.app.dipasangkan(pasangan('rumah', 'AAA'));
    await h.app.dipasangkan(pasangan('kantor', 'BBB'));
    await h.app.dipasangkan(pasangan('lab', 'CCC'));
    h.hub['kantor']!.fase(FaseSambung.dicabut);
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect([for (final s in h.app.servers) s.kenal.nama], ['rumah', 'lab']);
    expect((h.app.server!.kenal.nama, h.app.dicabut, h.app.kabar.value), ('lab', null, t0.serverTercabut('kantor')));
    expect(h.berkas.length, 2);
    expect(h.hp.kunciDihapus, 0);
    // Yang di simpanan utama dicabut: setelan app tetap, dan tempatnya bisa dipakai lagi.
    h.app.tulis('tema', 'gelap');
    h.app.pindah(h.s('rumah'));
    await h.app.putuskan();
    expect((h.app.server!.kenal.nama, h.app.baca('tema')), ('lab', 'gelap'));
    await h.app.dipasangkan(pasangan('baru', 'DDD'));
    expect(h.app.server!.id, '');
    await h.app.putuskan();
    await h.app.putuskan();
    expect((h.app.server, h.hp.kunciDihapus), (null, 1));
    expect(h.app.servers, isEmpty);
    expect(h.berkas, ['griphub.db']);
  });

  test('pesan yang belum terkirim ke server yang dicabut masih bisa disalin', () async {
    await h.app.dipasangkan(pasangan('rumah', 'AAA'));
    await h.app.dipasangkan(pasangan('kantor', 'BBB'));
    final s = h.s('kantor');
    await s.kirim(Pesanan(ref: Server.refBaru(), teks: 'jangan hilang', dibuat: 1, folder: '/x'));
    h.hub['kantor']!.fase(FaseSambung.dicabut);
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect((h.app.dicabut!.pesan.single, h.app.dicabut!.nama, h.app.server!.kenal.nama), ('jangan hilang', 'kantor', 'rumah'));
    h.app.tutupDicabut();
    expect(h.app.dicabut, isNull);
  });

  test('notifikasi datang dari semua server, dan sambungannya dijaga selama salah satunya bekerja', () async {
    await h.app.dipasangkan(pasangan('rumah', 'AAA'));
    await h.app.dipasangkan(pasangan('kantor', 'BBB'));
    for (final x in h.hub.values) {
      x.fase(FaseSambung.tersambung);
    }
    await Future<void>.delayed(Duration.zero);
    // Yang bekerja bukan server yang sedang tampil.
    h.hub['rumah']!.pesan([baris(chatA, 'Rapikan', 'running')]);
    h.app.didChangeAppLifecycleState(AppLifecycleState.paused);
    expect((h.hp.penjaga.last.$1, h.hp.penjaga.last.$3), (true, 'Rapikan'));
    h.hub['rumah']!.pesan([{'t': 'chat.meta', 'chat': chatA, 'row': {'chat': chatA, 'title': 'Rapikan', 'folder': '/x', 'state': 'done', 'at': 9, 'unread': true, 'over': 'ok'}}]);
    expect(h.hp.kabarTampil.keys, [chatA]);
    expect(h.hp.penjaga.last.$1, isFalse);
    expect(h.app.serverUntuk(chatA)!.kenal.nama, 'rumah');
    h.app.didChangeAppLifecycleState(AppLifecycleState.resumed);
  });

  testWidgets('berpindah dari beranda, dari notifikasi, dan tautan server asing', (t) async {
    final p = Panggung()..pesan(isi.beranda);
    final hub = HubTiruan(), lain = Server(kenal: const ServerKenal(nama: 'kantor', perangkat: 'd', namaHp: 'Pixel', tujuan: Tujuan(alamat: '10.0.0.9', port: 2222, akun: 'dev', host: 'ssh-ed25519 BBB')), id: 's1', hub: hub, simpanan: null, teks: t0, versiApp: '0.2.0');
    p.app.tambahUji([p.server, lain]);
    hub
      ..fase(FaseSambung.tersambung)
      ..pesan([baris(chatX, 'Deploy', 'waiting')]);
    await t.runAsync(siapkanHuruf);
    t.view
      ..physicalSize = const Size(780, 1688)
      ..devicePixelRatio = 2
      ..padding = const FakeViewPadding(top: 88, bottom: 60)
      ..viewPadding = const FakeViewPadding(top: 88, bottom: 60);
    addTearDown(t.view.reset);
    t.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(t.platformDispatcher.clearAllTestValues);
    await t.pumpWidget(AppGriphub(p.app));
    Future<void> maju() async {
      await t.pump();
      await t.pump(const Duration(milliseconds: 700));
      await t.pump(const Duration(milliseconds: 700));
    }

    await maju();
    expect(find.text(t0.diServerLain(1)), findsOneWidget);
    await t.tap(find.text('vps-utama'));
    await maju();
    await t.tap(find.text('kantor'));
    await maju();
    expect(p.app.server, same(lain));
    expect(find.text('Deploy'), findsOneWidget);
    // Notifikasi dari server yang tidak sedang tampil membuka chatnya di server yang benar.
    p.app.bukaChat.value = chatA;
    await maju();
    expect(p.app.server, same(p.server));
    expect(t.widget<LayarChat>(find.byType(LayarChat)).ruang.chat, chatA);
    // Tautan pairing saat sudah ada server: ditanya dulu, tidak langsung menghubungi alamat itu.
    p.hp.tautanMasuk.add(Tautan.susun(alamat: '203.0.113.7', port: 22, akun: 'dev', jenisHost: 'ssh-ed25519', sidikHost: 'A' * 43, nama: 'asing', sampai: DateTime.now().millisecondsSinceEpoch ~/ 1000 + 600, benih: '${'B' * 42}A'));
    await maju();
    expect(find.byType(LayarPairing), findsNothing);
    expect(find.text(t0.tambahServerTanya('asing')), findsOneWidget);
    await t.tap(find.text(t0.batal));
    await maju();
    await t.pump(const Duration(seconds: 5));
    await bongkar(t);
  });

  testWidgets('63-server', (t) async {
    final p = Panggung()..pesan(isi.beranda);
    final hub = HubTiruan(), lain = Server(kenal: const ServerKenal(nama: 'kantor', perangkat: 'd', namaHp: 'Pixel', tujuan: Tujuan(alamat: '10.0.0.9', port: 2222, akun: 'dev', host: 'ssh-ed25519 BBB')), id: 's1', hub: hub, simpanan: null, teks: t0, versiApp: '0.2.0');
    p.app.tambahUji([p.server, lain]);
    hub
      ..fase(FaseSambung.tersambung)
      ..pesan([baris(chatX, 'Deploy', 'waiting')]);
    await pasang(t, p, LayarBeranda(server: p.server, kini: kiniUji));
    await t.tap(find.text('vps-utama'));
    await t.pump();
    await t.pump(const Duration(seconds: 1));
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/63-server.png'));
    await bongkar(t);
  });

  testWidgets('dari pengaturan: berpindah server kembali ke beranda', (t) async {
    final p = Panggung()..pesan(isi.beranda);
    final lain = Server(kenal: const ServerKenal(nama: 'kantor', perangkat: 'd', namaHp: 'Pixel', tujuan: Tujuan(alamat: '10.0.0.9', port: 2222, akun: 'dev', host: 'ssh-ed25519 BBB')), id: 's1', hub: HubTiruan(), simpanan: null, teks: t0, versiApp: '0.2.0');
    p.app.tambahUji([p.server, lain]);
    await pasang(t, p, LayarPengaturan(server: p.server, kini: kiniUji));
    expect(find.text(t0.tambahServer), findsOneWidget);
    await t.tap(find.text('kantor'));
    await t.pump(const Duration(seconds: 1));
    expect(p.app.server, same(lain));
    await bongkar(t);
  });
}
