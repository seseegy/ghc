/// Warna, huruf, jarak, dan gerak. Semua ukuran dari tab "Layar dan komponen" dan "Animasi" di rencana app.
library;

import 'dart:ui' show lerpDouble;

import 'package:flutter/physics.dart';
import 'package:flutter/widgets.dart';

class Warna {
  const Warna({
    required this.gelap, required this.latar, required this.kartu, required this.dok, required this.tombol, required this.garis, //
    required this.teks, required this.redup, required this.aksi, required this.diAksi, required this.inti, required this.tautan, //
    required this.tanya, required this.diTanya, required this.kartuTanya, required this.berhasil, required this.gagal, //
    required this.tambah, required this.kurang, required this.kunci,
  });
  final bool gelap;
  final Color latar, kartu, dok, tombol, garis, teks, redup, aksi, diAksi, inti, tautan, tanya, diTanya, kartuTanya, berhasil, gagal;

  /// Latar baris yang ditambah dan dihapus.
  final Color tambah, kurang;

  /// Kata kunci di blok kode.
  final Color kunci;

  static const malam = Warna(
    gelap: true, latar: Color(0xFF0F0D1C), kartu: Color(0xFF191630), dok: Color(0xFF1D1938), tombol: Color(0xFF262147), garis: Color(0xFF342E5C), //
    teks: Color(0xFFF2F0FD), redup: Color(0xFFA9A3CC), aksi: Color(0xFF5F5CF5), diAksi: Color(0xFFFFFFFF), inti: Color(0xFF9FE8FF), tautan: Color(0xFF7A9DFF), //
    tanya: Color(0xFFFFB14A), diTanya: Color(0xFF0F0D1C), kartuTanya: Color(0xFF33261F), berhasil: Color(0xFF4ADE9C), gagal: Color(0xFFFF7A85), //
    tambah: Color(0xFF14342D), kurang: Color(0xFF3B1B30), kunci: Color(0xFFB79CFF),
  );
  static const siang = Warna(
    gelap: false, latar: Color(0xFFF4F2FB), kartu: Color(0xFFFFFFFF), dok: Color(0xFFFFFFFF), tombol: Color(0xFFE6E2F5), garis: Color(0xFFD3CDEA), //
    teks: Color(0xFF17123A), redup: Color(0xFF5A5380), aksi: Color(0xFF5546DB), diAksi: Color(0xFFFFFFFF), inti: Color(0xFF73D9FA), tautan: Color(0xFF2F63E6), //
    tanya: Color(0xFF9A4D00), diTanya: Color(0xFFFFFFFF), kartuTanya: Color(0xFFFFEFD8), berhasil: Color(0xFF137347), gagal: Color(0xFFC02638), //
    tambah: Color(0xFFDDF3E7), kurang: Color(0xFFFBE1E6), kunci: Color(0xFF7F38D2),
  );

  /// Latar kode di dalam dok; di dalam chat kode memakai [kartu].
  Color get kodeDok => latar;
}

abstract final class Sudut {
  static const kecil = Radius.circular(4), kartu = Radius.circular(20), dok = Radius.circular(30);
  static const tombol = Radius.circular(18);

  /// Sisi yang menghadap rel hampir siku.
  static const diRel = BorderRadius.only(topLeft: kecil, topRight: kartu, bottomLeft: kartu, bottomRight: kartu);
}

/// Letak rel dan isi, dihitung dari tepi kiri layar.
abstract final class Letak {
  static const rel = 30.0, isi = 60.0, kanan = 20.0, tepi = 16.0;
}

abstract final class Gerak {
  static const tekan = Duration(milliseconds: 90), cepat = Duration(milliseconds: 120), biasa = Duration(milliseconds: 220);
  static const dok = Duration(milliseconds: 280), lipat = Duration(milliseconds: 340), tahan = Duration(milliseconds: 600), lepas = Duration(milliseconds: 150);
  static const jedaTombol = Duration(milliseconds: 300), menempel = Duration(milliseconds: 320), kirim = Duration(milliseconds: 260);
  static const geser = Cubic(0.2, 0, 0, 1);

  /// Pegas dengan lama tanggap dalam detik dan redaman, seperti di tabel rencana.
  static const Curve pegasButir = _Pegas(0.32, 0.72, 0.32), pegasKartu = _Pegas(0.38, 0.85, 0.4);
}

class _Pegas extends Curve {
  const _Pegas(this.tanggap, this.redaman, this.lama);
  final double tanggap, redaman, lama;
  static final _jadi = <_Pegas, SpringSimulation>{};

  @override
  double transformInternal(double t) {
    final k = 4 * 3.141592653589793 * 3.141592653589793 / (tanggap * tanggap);
    final s = _jadi[this] ??= SpringSimulation(SpringDescription.withDampingRatio(mass: 1, stiffness: k, ratio: redaman), 0, 1, 0);
    final x = s.x(t * lama);
    // Sisa ayunan di ujung lengkung dihaluskan ke 1 supaya tidak melompat.
    return t > 0.85 ? lerpDouble(x, 1, (t - 0.85) / 0.15)! : x;
  }
}

/// Tema yang sedang dipakai, dan apakah gerak dikurangi. Yang meminta gerak dikurangi bisa HP atau setelan app.
class Rupa extends InheritedWidget {
  const Rupa({super.key, required this.warna, required this.diam, required super.child});
  final Warna warna;
  final bool diam;

  static Rupa of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<Rupa>()!;
  static Rupa baca(BuildContext c) => c.getInheritedWidgetOfExactType<Rupa>()!;

  @override
  bool updateShouldNotify(Rupa lama) => warna != lama.warna || diam != lama.diam;
}

extension RupaContext on BuildContext {
  Warna get w => Rupa.of(this).warna;
  bool get diam => Rupa.of(this).diam;

  /// Lama gerak perpindahan; saat gerak dikurangi hanya pudar singkat.
  Duration lama(Duration d) => diam && d > Gerak.cepat ? Gerak.cepat : d;
}

abstract final class Huruf {
  static const _j = 'Jakarta', _m = 'JetBrains';
  static const _rata = TextLeadingDistribution.even;
  static const angka = TextStyle(fontFamily: _j, fontSize: 44, height: 48 / 44, fontWeight: FontWeight.w800, leadingDistribution: _rata, letterSpacing: -1);
  static const judul = TextStyle(fontFamily: _j, fontSize: 22, height: 28 / 22, fontWeight: FontWeight.w700, leadingDistribution: _rata, letterSpacing: -.2);
  static const subjudul = TextStyle(fontFamily: _j, fontSize: 16, height: 22 / 16, fontWeight: FontWeight.w600, leadingDistribution: _rata);
  static const isi = TextStyle(fontFamily: _j, fontSize: 15, height: 23 / 15, fontWeight: FontWeight.w500, leadingDistribution: _rata);
  static const kecil = TextStyle(fontFamily: _j, fontSize: 13, height: 18 / 13, fontWeight: FontWeight.w500, leadingDistribution: _rata);
  static const tombol = TextStyle(fontFamily: _j, fontSize: 15, height: 20 / 15, fontWeight: FontWeight.w700, leadingDistribution: _rata);
  static const mono = TextStyle(fontFamily: _m, fontSize: 13, height: 20 / 13, fontWeight: FontWeight.w500, leadingDistribution: _rata, fontFeatures: [FontFeature.disable('liga'), FontFeature.disable('calt')]);
  static const monoKecil = TextStyle(fontFamily: _m, fontSize: 12, height: 17 / 12, fontWeight: FontWeight.w500, leadingDistribution: _rata, fontFeatures: [FontFeature.disable('liga'), FontFeature.disable('calt')]);
}

extension Warnai on TextStyle {
  TextStyle w(Color c) => copyWith(color: c);
}
