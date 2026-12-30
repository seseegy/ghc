/// Pemeriksaan "kalau ada masalah": sambungan, versi, dan layanan di server, lalu izin notifikasi dan baterai di HP.
/// Semuanya hanya membaca, dan laporannya tidak memuat alamat, nama, kunci, atau isi chat.
library;

import 'dart:async';

import '../aplikasi.dart';
import '../bahasa/teks.dart';
import '../laporan.dart';
import '../sambungan/penghubung.dart';
import 'bantuan.dart';
import 'rilis.dart';
import 'server.dart';

enum Cek { sambungan, versi, layanan, kabar, baterai }

enum Nilai { baik, perhatian, buruk, tertunda }

class HasilCek {
  const HasilCek(this.nilai, this.isi, {this.perintah, this.setelan});
  final Nilai nilai;
  final String isi;

  /// Dijalankan pemiliknya di terminal server.
  final String? perintah;

  /// Membuka setelan Android tempat memperbaikinya.
  final Future<void> Function()? setelan;
}

class Pemeriksa {
  Pemeriksa(this.app);
  final Aplikasi app;
  String android = '';

  /// Paling lama menunggu sambungan yang sedang dicoba.
  static Duration batas = const Duration(seconds: 15);

  Teks get _t => app.teks;

  Future<HasilCek> jalankan(Cek c) async {
    try {
      return await switch (c) {
        Cek.sambungan => _sambungan(),
        Cek.versi => _versi(),
        Cek.layanan => _layanan(),
        Cek.kabar => _kabar(),
        Cek.baterai => _baterai(),
      };
    } catch (_) {
      return HasilCek(Nilai.tertunda, _t.cekGagal);
    }
  }

  /// Selesai begitu tersambung, berhenti total, atau habis waktunya.
  Future<void> _tunggu(Server s) async {
    if (s.tersambung || s.berhentiTotal) return;
    final c = Completer<void>();
    void lihat() {
      if ((s.tersambung || s.berhentiTotal) && !c.isCompleted) c.complete();
    }

    s.addListener(lihat);
    s.hub.cobaSekarang();
    await c.future.timeout(batas, onTimeout: () {});
    s.removeListener(lihat);
  }

  Future<HasilCek> _sambungan() async {
    final s = app.server;
    if (s == null) return HasilCek(Nilai.buruk, _t.cekTanpaServer, perintah: 'griphub hp');
    await _tunggu(s);
    if (s.tersambung) {
      final ms = await s.ukurJawab().timeout(batas, onTimeout: () => null);
      return ms == null ? HasilCek(Nilai.buruk, _t.cekTakMenjawab) : HasilCek(ms > 1500 ? Nilai.perhatian : Nilai.baik, _t.cekTersambung(ms));
    }
    return switch (s.fase) {
      // Sampai di sini HP-nya sudah masuk ke server; yang mati hanya layanannya.
      FaseSambung.layananMati || FaseSambung.serverLama || FaseSambung.appLama || FaseSambung.memperbarui => HasilCek(Nilai.baik, _t.cekSampai),
      FaseSambung.identitasBeda => HasilCek(Nilai.buruk, _t.sidikJudul),
      FaseSambung.tanpaJaringan => HasilCek(Nilai.buruk, _t.cekTanpaInternet),
      _ => HasilCek(Nilai.buruk, _t.cekTakSampai, perintah: 'griphub hp --alamat …'),
    };
  }

  Future<HasilCek> _versi() async {
    final s = app.server, perlu = (await Panduan.muat(_t.id)).griphub;
    if (s?.fase == FaseSambung.appLama) return HasilCek(Nilai.buruk, _t.perbaruiApp);
    if (s?.fase == FaseSambung.serverLama) return HasilCek(Nilai.buruk, _t.serverLama, perintah: 'griphub update');
    if (s == null || s.versi.isEmpty) return HasilCek(Nilai.tertunda, _t.cekBelumSambung);
    if (bandingkanVersi(s.versi, perlu) < 0) return HasilCek(Nilai.perhatian, _t.cekVersiLama(s.versi, perlu), perintah: 'griphub update');
    return HasilCek(Nilai.baik, 'griphub ${s.versi}');
  }

  Future<HasilCek> _layanan() async {
    final s = app.server;
    if (s?.fase == FaseSambung.layananMati) return HasilCek(Nilai.buruk, _t.layananMati, perintah: 'griphub server');
    if (s == null || !s.tersambung) return HasilCek(Nilai.tertunda, _t.cekBelumSambung);
    return HasilCek(Nilai.baik, _t.cekLayanan(s.yangJalan));
  }

  Future<HasilCek> _kabar() async {
    final p = app.pengabar;
    p.boleh = await app.hp.kabarBoleh();
    if (!p.boleh) return HasilCek(Nilai.buruk, _t.kabarDilarang, setelan: app.hp.kabarSetelan);
    if (p.tingkat == 'mati') return HasilCek(Nilai.perhatian, _t.cekKabarMati);
    return HasilCek(Nilai.baik, _t.kabarNama(p.tingkat));
  }

  Future<HasilCek> _baterai() async {
    final h = await app.hp.keadaanHp();
    android = h.android;
    return switch (h.baterai) {
      'bebas' => HasilCek(Nilai.baik, _t.cekBateraiBebas),
      'dibatasi' => HasilCek(Nilai.buruk, _t.cekBateraiDibatasi, setelan: app.hp.setelanApp),
      _ => HasilCek(Nilai.perhatian, _t.cekBateraiBiasa, setelan: app.hp.setelanApp),
    };
  }

  /// Untuk dikirim ke pengembang. Nama server, alamat, akun, dan nama HP sengaja tidak ada.
  String laporan(Map<Cek, HasilCek> hasil) => [
        _t.cekLaporan,
        ['app $versiApp', if (app.server?.versi case final v? when v.isNotEmpty) 'griphub $v', if (android.isNotEmpty) 'Android $android', _t.kode].join(' · '),
        for (final c in Cek.values)
          if (hasil[c] case final h?) '${switch (h.nilai) { Nilai.baik => '✓', Nilai.perhatian => '!', Nilai.buruk => '✗', Nilai.tertunda => '-' }} ${_t.cekNama(c.name)}: ${h.isi}',
        if (app.server case final s?) '${_t.cekFase}: ${s.fase.name}',
        if (app.laporan.isNotEmpty) _t.catatanGalatSub(app.laporan.length),
      ].join('\n');
}
