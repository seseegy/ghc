/// Menjalankan pengingat: mengumpulkan yang diketahui app, memutuskan lewat `pengingat.dart`, lalu menampilkannya. Selagi app
/// di depan tidak ada notifikasi; yang muncul hanya jeda sehat, sebagai kartu kecil di atas layar.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart' show Berjalan;
import 'pengabar.dart';
import 'pengingat.dart';
import 'server.dart';

/// Kunci setelan satu jenis pengingat: `ya`, `mati`, atau kosong untuk bawaannya.
String kunciSetelan(JenisIngat j) => 'ingat:${j.name}';
final kunciIngat = [for (final j in JenisIngat.values) kunciSetelan(j)];

class PengaturIngat {
  PengaturIngat(this.app);
  final Aplikasi app;

  /// Jeda sehat yang sedang ditawarkan di layar.
  final kartu = ValueNotifier<Ingat?>(null);
  late final CatatanIngat _catatan = CatatanIngat.baca(app.baca('ingat:catatan'));
  Timer? _tunda, _detak;
  bool _mengatur = false, _lagi = false, _berhenti = false;

  /// Pengingat izin yang masih tampil, supaya ditutup begitu chatnya dijawab dari tempat lain.
  final _izinTampil = <String>{};

  static int kini() => Berjalan.kiniServer.millisecondsSinceEpoch;

  // --- pilihan pengguna ---

  AturanIngat get aturan => AturanIngat(
        pilihan: {for (final j in JenisIngat.values) if (app.baca(kunciSetelan(j)) case final x?) j: x == 'ya'},
        tenang: JamTenang.baca(app.baca('ingat:tenang')),
      );

  void pilih(JenisIngat j, bool nyala) {
    app.tulis(kunciSetelan(j), nyala == j.nyala ? null : (nyala ? 'ya' : 'mati'));
    if (!nyala && kartu.value?.jenis == j) kartu.value = null;
    unawaited(atur());
  }

  void aturTenang(JamTenang? x) {
    app.tulis('ingat:tenang', x == null ? 'mati' : (x.toString() == tenangBawaan.toString() ? null : '$x'));
    unawaited(atur());
  }

  // --- depan dan belakang ---

  Future<void> mulai() => terimaAksi();

  void keDepan() => unawaited(terimaAksi());

  void keBelakang() {
    kartu.value = null;
    app.catat('ingat:terbuka', '${kini()}');
    unawaited(atur());
  }

  void lepas() {
    _berhenti = true;
    _tunda?.cancel();
    _detak?.cancel();
    for (final x in _ambil.values) {
      x.cancel();
    }
    kartu.dispose();
  }

  /// Keadaan server berubah. Yang datang beruntun cukup dihitung sekali.
  void berubah() {
    for (final s in app.servers) {
      if (s.tersambung) app.catat(_kunciPutus(s), null);
      // Giliran yang baru selesai mengubah hampir semua bahannya, juga yang tadi menunggu jawaban atau selesai terlalu cepat
      // untuk sempat terlihat bekerja.
      final diam = {for (final b in s.baris.values) if (!const {'waiting', 'running', 'queued'}.contains(b.keadaan)) b.chat: (b.waktu, b.ujung)}, lama = _diam[s];
      _diam[s] = diam;
      if (lama == null || !s.tersambung || diam.entries.every((x) => lama[x.key] == x.value)) continue;
      _ambil[s] ??= Timer(const Duration(seconds: 3), () {
        _ambil.remove(s);
        unawaited(s.ambilIngat());
      });
    }
    _tunda ??= Timer(const Duration(seconds: 2), () {
      _tunda = null;
      unawaited(atur());
    });
  }

  /// Chat yang sedang tidak bekerja, dan kapan terakhir berubah.
  final _diam = <Server, Map<String, (int, String?)>>{};
  final _ambil = <Server, Timer>{};
  static String _kunciPutus(Server s) => 'ingat:putus:${s.id}';

  /// Server ini tidak menjawab padahal ada yang ditunggu darinya. HP yang sedang tanpa jaringan bukan salah servernya.
  void takMenjawab(Server s) {
    if (!app.adaJaringan || app.baca(_kunciPutus(s)) != null) return;
    final n = kini(), t = s.terakhir;
    app.catat(_kunciPutus(s), '${t != null && n - t < 24 * 3600000 ? t : n}');
  }

  // --- menghitung ---

  List<BahanServer> _bahan() => [
        for (final s in app.servers)
          BahanServer(
            id: s.id, nama: s.kenal.nama, fakta: s.ingat, baris: s.baris.values, akun: s.akun, jadwal: s.jadwal, aktivitas: s.aktivitas, //
            tersambung: s.tersambung, sampai: s.terakhir, putusSejak: int.tryParse(app.baca(_kunciPutus(s)) ?? ''),
          ),
      ];

  PutusanIngat putuskan(int kini, {bool layar = false}) {
    final a = aturan;
    return putuskanIngat(
      calonIngat(_bahan(), kini, versiApp: app.rilis.tersedia?.versi, dikabari: app.pengabar.tingkat == 'semua').where((x) => !layar || x.jenis.jeda),
      // Jam tenang menahan notifikasi, bukan yang tampil di app yang sedang dipakai.
      layar ? AturanIngat(pilihan: a.pilihan, tenang: null) : a, _catatan, kini, terbuka: int.tryParse(app.baca('ingat:terbuka') ?? '') ?? 0,
    );
  }

  /// Yang isinya sudah pasti dan harus tepat waktu dititipkan ke Android; ia yang menampilkannya, juga selagi app mati.
  static bool _titip(Ingat x) => x.jenis == JenisIngat.buatan || x.jenis == JenisIngat.jadwal;

  void _simpan(int kini) => app.catat('ingat:catatan', _catatan.tulis(kini));

  /// Menampilkan yang sudah waktunya dan memasang yang berikutnya. [segar]: server sudah dicoba dihubungi barusan.
  Future<void> atur({bool segar = false}) async {
    if (_berhenti) return;
    if (_mengatur) {
      _lagi = true;
      return;
    }
    _mengatur = true;
    try {
      await _atur(segar);
    } on Object {
      // Android menolak satu notifikasi; yang lain dicoba lagi pada hitungan berikutnya.
    } finally {
      _mengatur = false;
      if (_lagi && !_berhenti) {
        _lagi = false;
        unawaited(atur());
      }
    }
  }

  Future<void> _atur(bool segar) async {
    final n = kini(), selisih = Berjalan.selisih, p = app.pengabar, boleh = p.boleh && p.tingkat != 'mati';
    final x = boleh ? putuskan(n) : (kini: <Ingat>[], nanti: <({Ingat ingat, int pada})>[]);
    final siap = [
      for (final i in x.kini) if (_titip(i)) _isi(i, n)..['pada'] = n - selisih,
      for (final (:ingat, :pada) in x.nanti) if (_titip(ingat)) _isi(ingat, pada)..['pada'] = pada - selisih,
    ];
    int? cek;
    void bangun(int pada) => cek = cek == null ? pada : min(cek!, pada);
    for (final (:ingat, :pada) in x.nanti) {
      if (!_titip(ingat)) bangun(pada);
    }
    // Yang berulang setiap hari dihitung lagi setelah yang ini muncul.
    for (final s in siap) {
      bangun((s['pada']! as int) + selisih + 60000);
    }
    if (app.diDepan) {
      _tawarkan(n);
    } else {
      for (final i in x.kini) {
        if (_titip(i)) continue;
        final s = app.servers.where((s) => s.id == i.server).firstOrNull, ada = s?.tersambung ?? false;
        final tahu = ada && (s!.ingat == null || n - s.ingat!.pada < 10 * 60000);
        if ((i.wajib && !ada) || (i.coba && !tahu && !segar)) {
          // Dipastikan dulu ke server. Yang wajib dan tidak bisa dipastikan dicoba lagi nanti.
          bangun(segar ? n + 30 * 60000 : n);
          continue;
        }
        try {
          await _tampilkan(i, n);
        } on Object {
          // Satu yang gagal tidak menahan yang lain, dan dicoba lagi pada hitungan berikutnya.
        }
      }
      for (final k in _izinTampil.toList()) {
        if (calonIngat(_bahan(), n).any((i) => i.kunci == k)) continue;
        _izinTampil.remove(k);
        await app.hp.tutupIngat(k);
      }
    }
    if (_berhenti) return;
    // Selagi app hidup, yang berikutnya tidak perlu menunggu alarm Android.
    _detak?.cancel();
    final dekat = [?cek, if (app.diDepan) ...[for (final y in putuskan(n, layar: true).nanti) y.pada]];
    if (dekat.isNotEmpty && (app.diDepan || p.menjaga)) _detak = Timer(Duration(milliseconds: max(60000, dekat.reduce(min) - n)), () => unawaited(atur()));
    await app.hp.aturIngat(cek == null ? null : cek! - selisih, jsonEncode(siap));
    if (siap.any((s) => (s['pada']! as int) <= n - selisih)) await terimaAksi(hitung: false);
  }

  /// Yang dikirim ke Android. Dengan kunci app, tidak ada judul chat, nama proyek, atau isi apa pun di dalamnya.
  Map<String, Object?> _isi(Ingat i, int pada) {
    final t = app.teks, d = isiIngat(i, t, pada, rahasia: app.kunciApp), tunda = _catatan.tunda[i.kunci];
    return {
      'kunci': i.kunci, 'nomor': tunda == null ? i.kunci : '${i.kunci}@$tunda', 'jenis': i.jenis.name, 'kelompok': i.jenis.kelompok.name, //
      'judul': d.judul, 'isi': d.isi, 'publik': t.punyaPengingat, 'waktu': i.kejadian - Berjalan.selisih, 'aksi': d.aksi, 'tujuan': 'ingat:${i.server}|${i.tujuan}', 'tunda': t.tundaSejam, 'mati': t.janganIngatkan,
    };
  }

  Future<void> _tampilkan(Ingat i, int n) async {
    final isi = _isi(i, n);
    if (i.jenis == JenisIngat.izin && !app.kunciApp) {
      // Menolak selalu boleh dari notifikasi; menyetujui hanya di app. Kartunya diambil dulu supaya yang ditolak memang yang ini.
      final q = await app.pengabar.ambilTanya(i.chat!).timeout(const Duration(seconds: 6), onTimeout: () => null).catchError((Object _) => null);
      if (q == null && !calonIngat(_bahan(), n).any((x) => x.kunci == i.kunci)) return;
      final tidak = q == null ? null : Pengabar.aksiKartuSaja(app.teks, q).where((a) => a['id'] == 'deny' || a['id'] == 'no').firstOrNull;
      if (tidak != null) isi['tolak'] = {...tidak, 'chat': i.chat};
    }
    await app.hp.ingat(jsonEncode(isi));
    _catatan.kirim(i.kunci, n);
    _simpan(n);
    if (i.jenis == JenisIngat.izin) _izinTampil.add(i.kunci);
  }

  void _tawarkan(int n) {
    final x = putuskan(n, layar: true).kini.where((i) => i.jenis != JenisIngat.tunggu).firstOrNull;
    if (x == null || kartu.value != null || app.terkunci) return;
    _catatan.kirim(x.kunci, n);
    _simpan(n);
    kartu.value = x;
  }

  // --- dari Android ---

  /// Tombol dan notifikasi yang terjadi selagi app mati dicatat Android, lalu diambil di sini.
  Future<void> terimaAksi({bool hitung = true}) async {
    final semua = await app.hp.aksiIngat().catchError((Object _) => <String>[]);
    if (_berhenti) return;
    for (final x in semua) {
      switch (x.split('|')) {
        case ['tampil', final k, final pada]:
          _catatan.kirim(k, (int.tryParse(pada) ?? 0) + Berjalan.selisih);
        case ['tunda', final k, final sampai]:
          _catatan.tunda[k] = (int.tryParse(sampai) ?? 0) + Berjalan.selisih;
        case ['mati', final j]:
          if (JenisIngat.values.asNameMap()[j] case final j?) app.tulis(kunciSetelan(j), j.nyala ? 'mati' : null);
      }
    }
    if (semua.isNotEmpty) _simpan(kini());
    if (hitung) await atur();
  }

  /// Waktunya menghitung lagi. Server hanya dihubungi kalau ada yang isinya perlu dipastikan.
  /// [lalu]: yang ikut dihitung selagi Android memberi waktu.
  Future<void> dibangunkan({Future<void> Function()? lalu}) async {
    try {
      await terimaAksi(hitung: false);
      if (app.diDepan) return await atur();
      final p = app.pengabar;
      await p.segarkanIzin();
      final perlu = p.boleh && p.tingkat != 'mati' ? putuskan(kini()).kini.where((i) => i.wajib || i.coba) : const <Ingat>[];
      if (perlu.isNotEmpty) {
        final rekap = perlu.any((i) => i.jenis == JenisIngat.rekap);
        await p.sebentar((s) async {
          await s.ambilIngat();
          if (rekap) await s.ambilAktivitas();
        });
      }
      await atur(segar: true);
      if (perlu.isNotEmpty) p.lepaskan();
    } finally {
      await lalu?.call().catchError((Object _) {});
      await app.hp.ingatUsai().catchError((Object _) {});
    }
  }
}
