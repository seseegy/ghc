// Pairing dan sambungan melawan layanan, sshd, dan router tiruan yang sungguhan berjalan.
@Timeout(Duration(minutes: 4))
library;


import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/protokol/tautan.dart';
import 'package:griphub_code/sambungan/pairing.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:griphub_code/sambungan/server.dart';

import 'alat/panggung.dart';

late Panggung p;
late KunciUji kunci;

Future<HasilPairing> pasangkan(int port, {String nama = 'Pixel uji'}) async {
  p.kabar.clear();
  final link = (await p.minta('pair', {'port': port}))['link'] as String;
  return Pairing(Tautan.baca(link)!, kunci: kunciPublik(kunci.titik), namaHp: nama, bahasa: 'id', versiApp: '0.1.0').jalankan(cocok: (kata, server) async {
    await sampai('kata di server', () => p.kabar.any((k) => k['stage'] == 'ask'));
    expect(p.kabar.firstWhere((k) => k['stage'] == 'ask')['words'], kata);
    await p.minta('approve', {'ok': true});
    return true;
  });
}

class Hp {
  Hp(Tujuan t) : h = PenghubungIsolate(tujuan: t, titik: kunci.titik, tanda: kunci.tanda, setelan: const SetelanKerja(versiApp: '0.1.0', bahasa: 'id')) {
    h.saatKabar = (k) {
      switch (k) {
        case KabarSambung():
          fase = k.fase;
          urut.add(k.fase);
        case KabarPesan():
          pesan.addAll(k.pesan);
      }
    };
  }
  final PenghubungIsolate h;
  FaseSambung fase = FaseSambung.mati;
  final urut = <FaseSambung>[];
  final pesan = <Map<String, Object?>>[];
  Future<void> tersambung() => sampai('tersambung, sekarang $fase', () => fase == FaseSambung.tersambung);
}

void main() {
  if (tanpaPanggung != null) return test('sambungan', () {}, skip: tanpaPanggung);
  setUpAll(() async {
    p = await Panggung.buka();
    kunci = KunciUji.buat();
  });
  tearDownAll(() async {
    await p.tutup();
    kunci.buang();
  });

  test('pairing, tersambung, dan pulih 50 kali setelah jaringan mati', () async {
    final jalan = await Penerus.buka(p.portSshd);
    addTearDown(jalan.tutup);
    final hasil = await pasangkan(jalan.port);
    expect(hasil.namaHp, 'Pixel uji');
    expect(((await p.minta('devices'))['list'] as List).single['id'], hasil.perangkat);
    final hp = Hp(hasil.tujuan)..h.mulai();
    addTearDown(hp.h.tutup);
    await hp.tersambung();
    await sampai('daftar chat', () => hp.pesan.any((m) => m['t'] == 'account'));
    expect(hp.pesan.map((m) => m['t']).take(3), ['welcome', 'chats', 'account']);
    jalan.jeda = const Duration(milliseconds: 20);
    final lama = <int>[];
    for (var i = 0; i < 50; i++) {
      // Mode pesawat: paket hilang, lalu sistem mengabarkan jaringannya pergi.
      jalan.beku = true;
      hp.h.jaringan(ada: false);
      await sampai('tanpa jaringan', () => hp.fase == FaseSambung.tanpaJaringan);
      jalan
        ..putus()
        ..beku = false
        // Percobaan pertama sering masih hilang.
        ..diam = i % 3;
      final jam = Stopwatch()..start();
      hp.h.jaringan(ada: true, berganti: true);
      if (i.isEven) hp.h.jaringan(ada: true, siap: true);
      await hp.tersambung();
      lama.add(jam.elapsedMilliseconds);
    }
    lama.sort();
    // ignore: avoid_print
    print('pulih 50 kali: tengah ${lama[25]} ms, p95 ${lama[47]} ms, paling lama ${lama.last} ms');
    expect(lama[25], lessThan(2000));
    expect(lama.last, lessThan(8000));
  });

  test('app dibangunkan di atas sambungan yang sudah mati: ketahuan saat itu juga', () async {
    final jalan = await Penerus.buka(p.portSshd);
    addTearDown(jalan.tutup);
    final hp = Hp((await pasangkan(jalan.port)).tujuan)..h.mulai();
    addTearDown(hp.h.tutup);
    await hp.tersambung();
    // Masih hidup: dibangunkan tidak memutus apa pun.
    final n = hp.urut.length;
    hp.h.bangun();
    await Future<void>.delayed(const Duration(seconds: 3));
    expect(hp.urut.sublist(n), isEmpty);
    // Mati diam-diam selama HP tidur: tidak ada kabar jaringan sama sekali.
    jalan.beku = true;
    await Future<void>.delayed(const Duration(milliseconds: 300));
    hp.h.bangun();
    final jam = Stopwatch()..start();
    await sampai('ketahuan', () => hp.fase != FaseSambung.tersambung);
    expect(jam.elapsedMilliseconds, lessThan(2800));
    jalan
      ..putus()
      ..beku = false;
    await hp.tersambung();
    expect(jam.elapsedMilliseconds, lessThan(6000));
  });

  test('layanan memperbarui, mati, lalu perangkat dicabut', () async {
    final hasil = await pasangkan(p.portSshd);
    final hp = Hp(hasil.tujuan)..h.mulai();
    addTearDown(hp.h.tutup);
    await hp.tersambung();
    await p.minta('down', {'signal': 'SIGKILL'});
    await sampai('putus', () => hp.fase != FaseSambung.tersambung);
    await p.minta('up');
    await hp.tersambung();
    await p.minta('revoke', {'device': hasil.perangkat});
    await sampai('dicabut', () => hp.fase == FaseSambung.dicabut);
    // Dibuka lagi setelah barisnya hilang: sshd sendiri yang menolak.
    hp.h.cobaSekarang();
    await Future<void>.delayed(const Duration(milliseconds: 100));
    await sampai('ditolak sshd', () => hp.fase == FaseSambung.dicabut);
  });

  test('server lain di alamat yang sama tidak pernah dipercaya', () async {
    final hp = Hp(Tujuan(alamat: '127.0.0.1', port: p.portSshd, akun: p.info['user'] as String, host: 'ssh-ed25519 ${'A' * 43}'))..h.mulai();
    addTearDown(hp.h.tutup);
    await sampai('berhenti', () => hp.fase == FaseSambung.identitasBeda);
  });

  test('pairing gagal dengan sebab yang jelas', () async {
    final link = Tautan.baca((await p.minta('pair', {'port': p.portSshd}))['link'] as String)!;
    Pairing buat(Tautan t) => Pairing(t, kunci: kunciPublik(kunci.titik), namaHp: 'x', bahasa: 'id', versiApp: '0.1.0');
    Future<GagalPairing> gagal(Tautan t, {bool jawab = true}) async {
      try {
        await buat(t).jalankan(cocok: (_, _) async => jawab);
      } on PairingGagal catch (e) {
        return e.sebab;
      }
      fail('seharusnya gagal');
    }

    final kosong = await Penerus.buka(1);
    final mati = kosong.port;
    await kosong.tutup();
    expect(await gagal(link.ke('127.0.0.1', mati)), GagalPairing.alamat);
    // Kode yang sama masih berlaku untuk alamat lain, lalu habis setelah kata-katanya dinyatakan berbeda.
    expect(await gagal(link, jawab: false), GagalPairing.beda);
    expect(await gagal(link), GagalPairing.basi);
  });
}
