/// Menjalankan ikon yang ikut suasana: mengumpulkan yang diketahui app, memutuskan lewat `suasana.dart`, lalu menitipkannya ke
/// Android (`Ikon.kt`), yang menukarnya setelah app ditinggalkan.
library;

import 'dart:async';
import 'dart:math';

import '../aplikasi.dart';
import '../bagian/barang.dart' show Berjalan;
import 'aktivitas.dart';
import 'pengatur_ingat.dart';
import 'server.dart';
import 'suasana.dart';

class PengaturSuasana {
  PengaturSuasana(this.app);
  final Aplikasi app;

  /// Ikon yang aktif di HP. Null: belum ditanyakan.
  ({Suasana kini, int turun, int naik})? hp;
  Timer? _tunda;
  String? _lama;
  bool _berhenti = false;
  static int _kini() => PengaturIngat.kini();

  bool get nyala => app.baca(kunciSuasana) == 'ya';

  /// Menurut yang diketahui HP ini sekarang.
  Suasana get suasana => hitungSuasana(_bahan(), _kini());

  void pilih(bool ya) {
    // Yang menekan sakelar menunggu hasilnya, jadi tidak terikat jatah harian.
    app.catat('ikon:segera', '1');
    app.tulis(kunciSuasana, ya ? 'ya' : null);
    unawaited(mulai());
  }

  List<BahanSuasana> _bahan() => [for (final s in app.servers) bahanServer(s, _kini())];

  /// Memakai hitungan per hari yang sama dengan grafik aktivitas.
  static BahanSuasana bahanServer(Server s, int kini) {
    final a = s.aktivitas, i = s.ingat, ini = hariWib(kini);
    int ke(String h) => uraiHari(h).millisecondsSinceEpoch ~/ Duration.millisecondsPerDay;
    final hari = [
      if (a != null) for (final h in a.hari.values) if (h.giliran > 0) ke(h.hari),
      if (i?.terakhir case final x?) hariWib(x.angka('at')),
    ];
    if (a == null && i == null) {
      // Server lama tidak punya hitungannya; waktu chat yang terakhir berubah paling mendekati.
      hari.addAll([for (final b in s.baris.values) hariWib(b.waktu)]);
      return (hari: hari.isEmpty ? null : hari.reduce(max), pasti: s.tersambung && s.dimuat);
    }
    // Bahan pengingat hanya mencakup dua minggu. Yang lebih lama diketahui dari grafiknya; lihat [segarkan].
    return (hari: hari.isEmpty ? null : hari.reduce(max), pasti: (a != null && ke(a.kini) == ini) || (i != null && hariWib(i.pada) == ini));
  }

  Future<void> mulai() async {
    await _tanyaHp();
    await atur();
  }

  void keDepan() => unawaited(mulai());
  void keBelakang() => unawaited(mulai());

  /// Android baru saja menukar ikonnya.
  Future<void> berganti() => mulai();

  /// Keadaan server berubah; yang datang beruntun dihitung sekali.
  void berubah() {
    if (!nyala) return;
    _tunda ??= Timer(const Duration(seconds: 2), () {
      _tunda = null;
      unawaited(atur());
    });
  }

  void lepas() {
    _berhenti = true;
    _tunda?.cancel();
  }

  Future<void> _tanyaHp() async {
    try {
      final x = await app.hp.ikon();
      hp = (kini: Suasana.values.asNameMap()[x.kini] ?? Suasana.semangat, turun: x.turun, naik: x.naik);
    } on Object {
      // Tanpa jawaban dari Android tidak ada yang diubah.
    }
  }

  Future<void> atur() async {
    final h = hp;
    if (_berhenti || h == null) return;
    final n = _kini(), selisih = Berjalan.selisih, segera = app.baca('ikon:segera') != null;
    final ingin = nyala ? suasana : Suasana.semangat;
    if (segera && ingin == h.kini) app.catat('ikon:segera', null);
    int waktu(int x) => x == 0 ? 0 : x + selisih;
    final mau = nyala && !segera ? bolehBerganti(ingin, h.kini, n, turun: waktu(h.turun), naik: waktu(h.naik)) : ingin;
    final cek = nyala ? malamBerikut(n) + 60000 - selisih : null, isi = '${mau.name}|$segera|${h.kini.name}|${cek == null ? null : cek ~/ 60000}';
    // Selama tidak pernah dinyalakan, Android tidak perlu tahu apa-apa.
    if (isi == _lama || (!nyala && _lama == null && mau == h.kini)) return;
    _lama = isi;
    try {
      await app.hp.aturIkon(mau.name, segera: segera, cek: cek);
    } on Object {
      _lama = null;
    }
  }

  /// Hari sudah berganti dan app dibangunkan Android. Server hanya ditanya kalau ikonnya akan memburuk.
  Future<void> dibangunkan() async {
    await _tanyaHp();
    _lama = null;
    if (nyala && !app.diDepan && hp != null) {
      final n = _kini(), x = _bahan();
      final terburuk = hitungSuasana([for (final b in x) (hari: b.hari, pasti: true)], n);
      if (terburuk.index > hp!.kini.index && x.any((b) => !b.pasti)) {
        await app.pengabar.sebentar(segarkan);
        await atur();
        app.pengabar.lepaskan();
        return;
      }
    }
    await atur();
  }

  static Future<void> segarkan(Server s) async {
    await s.ambilIngat();
    if (s.ingat?.terakhir == null) await s.ambilAktivitas();
  }
}
