/// Ikon app yang ikut suasana: Nempel di ikon berubah menurut hari terakhir pengguna bekerja dengan agent. Di sini
/// diputuskan rupanya dan kapan boleh berganti, tanpa jaringan dan tanpa Android; yang menjalankannya `pengatur_suasana.dart`.
library;

import 'dart:math';

import 'jadwal.dart' show wib;

const kunciSuasana = 'ikon';

/// Dari yang paling segar. Namanya sama dengan di `rupaIkon` dan `Ikon.kt`.
enum Suasana {
  semangat,
  lesu,
  ngantuk,
  pingsan;

  /// [hari] sejak hari terakhir ada giliran.
  static Suasana dari(int hari) => hari <= 0 ? semangat : (hari == 1 ? lesu : (hari < 7 ? ngantuk : pingsan));
}

/// Nomor hari WIB, untuk menghitung jaraknya.
int hariWib(int ms) {
  final d = wib(ms);
  return DateTime.utc(d.year, d.month, d.day).millisecondsSinceEpoch ~/ Duration.millisecondsPerDay;
}

/// Tengah malam WIB berikutnya.
int malamBerikut(int ms) => ms - (ms + 7 * Duration.millisecondsPerHour) % Duration.millisecondsPerDay + Duration.millisecondsPerDay;

/// Hari terakhir ada giliran di satu server. [pasti]: sudah ditanyakan ke servernya hari ini.
typedef BahanSuasana = ({int? hari, bool pasti});

/// Yang belum pasti dilonggarkan sehari: giliran dari terminal mungkin belum diketahui HP ini, dan ikonnya tidak boleh
/// memburuk lebih cepat dari kenyataan. Belum pernah ada giliran sama sekali: tidak ada yang perlu dilesukan.
Suasana hitungSuasana(Iterable<BahanSuasana> semua, int kini) {
  final hari = [for (final x in semua) ?x.hari];
  if (hari.isEmpty) return Suasana.semangat;
  return Suasana.dari(hariWib(kini) - hari.reduce(max) - (semua.every((x) => x.pasti) ? 0 : 1));
}

/// Ikon yang diminta ke Android. Sehari paling banyak sekali memburuk dan sekali pulih, menurut hari WIB; selebihnya
/// yang sekarang dipertahankan.
Suasana bolehBerganti(Suasana mau, Suasana sekarang, int kini, {int turun = 0, int naik = 0}) {
  if (mau == sekarang) return mau;
  final terakhir = mau.index > sekarang.index ? turun : naik;
  return terakhir != 0 && hariWib(terakhir) == hariWib(kini) ? sekarang : mau;
}
