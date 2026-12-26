/// HP tanpa layar: kunci, simpanan SQLite sungguhan, dan [Server] yang menyambung ke [Panggung].
library;

import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bahasa/teks.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/chat.dart';
import 'package:griphub_code/keadaan/server.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/tautan.dart';
import 'package:griphub_code/sambungan/pairing.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:griphub_code/sambungan/server.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'panggung.dart';

/// Menyela di antara app dan penjaga sambungan, untuk mematikan app tepat di satu titik.
class HubSela extends Penghubung {
  HubSela(this.dalam) {
    dalam.saatKabar = (k) {
      if (mati) return;
      if (saatTiba?.call(k) ?? true) saatKabar(k);
    };
  }
  final Penghubung dalam;
  bool mati = false;

  /// Mengembalikan false: pesannya tidak sampai ke app.
  bool Function(Kabar)? saatTiba;

  /// Mengembalikan false: pesannya tidak sampai ke server.
  bool Function(Isi)? saatKirim;
  @override
  void kirim(Isi p) {
    if (saatKirim?.call(p) ?? true) dalam.kirim(p);
  }

  @override
  void mulai() => dalam.mulai();
  @override
  void berhenti() => dalam.berhenti();
  @override
  void cobaSekarang() => dalam.cobaSekarang();
  @override
  void bangun() => dalam.bangun();
  @override
  void jaringan({required bool ada, bool berganti = false, bool siap = false}) => dalam.jaringan(ada: ada, berganti: berganti, siap: siap);
  @override
  void setelan(SetelanKerja s) => dalam.setelan(s);
  @override
  Future<void> tutup() => dalam.tutup();
}

class HpUji {
  HpUji._(this.p, this.kunci, this.hasil, this.berkas);
  final Panggung p;
  final KunciUji kunci;
  final HasilPairing hasil;
  final String berkas;
  late Simpanan simpanan;
  late HubSela hub;
  late Server s;
  final kabar = <String>[];
  List<String>? tertahan;

  static Future<HpUji> buat(Panggung p, KunciUji kunci, {int? port}) async {
    final hasil = await pasangkan(p, kunci, port: port);
    final d = Directory.systemTemp.createTempSync('hp-');
    final h = HpUji._(p, kunci, hasil, '${d.path}/griphub.db');
    await h.nyala();
    return h;
  }

  static Future<HasilPairing> pasangkan(Panggung p, KunciUji kunci, {int? port}) async {
    p.kabar.clear();
    final link = (await p.minta('pair', {'port': port ?? p.portSshd}))['link'] as String;
    return Pairing(Tautan.baca(link)!, kunci: kunciPublik(kunci.titik), namaHp: 'Pixel uji', bahasa: 'id', versiApp: '0.1.0').jalankan(cocok: (_, _) async {
      await sampai('kata di server', () => p.kabar.any((k) => k['stage'] == 'ask'));
      await p.minta('approve', {'ok': true});
      return true;
    });
  }

  Future<void> nyala({bool sambung = true}) async {
    simpanan = await Simpanan.buka(databaseFactoryFfiNoIsolate, berkas);
    hub = HubSela(PenghubungIsolate(tujuan: hasil.tujuan, titik: kunci.titik, tanda: kunci.tanda, setelan: const SetelanKerja(versiApp: '0.1.0', bahasa: 'id')));
    s = Server(kenal: ServerKenal(nama: hasil.namaServer, tujuan: hasil.tujuan, perangkat: hasil.perangkat, namaHp: hasil.namaHp), hub: hub, simpanan: simpanan, teks: Teks.indonesia, versiApp: '0.1.0', saatKabar: kabar.add, saatDicabut: (t, _) => tertahan = [for (final p in t) p.teks]);
    if (sambung) await s.mulai();
  }

  /// Seperti dimatikan Android: tidak ada yang sempat dirapikan.
  Future<void> matikan() async {
    hub.mati = true;
    await hub.tutup();
    await simpanan.matikan();
  }

  Future<void> tersambung() => sampai(() => 'tersambung, sekarang ${s.fase}', () => s.tersambung);

  Future<void> tutup() async {
    hub.mati = true;
    s.dispose();
    await simpanan.tutup();
    File(berkas).parent.deleteSync(recursive: true);
  }

  /// Seperti `Aplikasi.chatBaru`.
  Future<RuangChat> baru(String teks, {String? model, String? mode, String? folder, bool tunggu = true}) async {
    // Layanan menahan chat kedua di folder yang sama selama yang pertama masih merapikan gilirannya.
    // Keadaannya dikabarkan tiap 80 ms, jadi giliran yang singkat bisa belum terlihat jalan. Karena itu ditunggu tenang sebentar.
    final tenang = Stopwatch()..start();
    if (tunggu) {
      await sampai('folder tidak dipakai', () {
        if (s.yangJalan > 0) tenang.reset();
        return tenang.elapsedMilliseconds > 200;
      });
    }
    final x = Pesanan(ref: Server.refBaru(), teks: teks, dibuat: DateTime.now().millisecondsSinceEpoch, folder: folder ?? p.proyek, model: model, mode: mode);
    final r = s.ruang[x.kunciChat] = RuangChat(s, pertama: x)
      ..dimuat = true
      ..dilihat = true;
    await s.kirim(x);
    return r;
  }
}

extension UjiRuang on RuangChat {
  List<Balok> get isi => [for (final e in k.entri) ...e.isi];
  int jumlah(String k) => isi.where((b) => b.k == k).length;
  /// Rincian giliran yang sama datang lagi setelah biayanya pasti.
  int get giliran => {for (final b in isi) if (b.k == 'turn') b.j['at']}.length;
  String get terakhir => [for (final b in isi) if (b.k == 'text') b.md].lastOrNull ?? '';
  bool get diam => k.hidup.fase == 'idle' && k.tanya == null;
  Future<void> selesai({int ke = 1}) => sampai(() => 'giliran $ke selesai; fase ${k.hidup.fase}, tanya ${k.tanya?.jenis}, ${isi.map((b) => b.k)}', () => diam && giliran >= ke, batas: const Duration(seconds: 12));
  Future<Tanya> ditanya(String jenis) async {
    addTearDown(() => printOnFailure('$judul: ${isi.map((b) => b.j)}'));
    await sampai(() => 'ditanya $jenis; fase ${k.hidup.fase}, tanya ${k.tanya?.jenis}, galat ${galat?.teks}', () => k.tanya?.jenis == jenis, batas: const Duration(seconds: 12));
    return k.tanya!;
  }
}
