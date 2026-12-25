/// Hitungan gerak Nempel, tanpa widget: letak, ukuran, dan warna setiap piksel di setiap saat.
///
/// Tidak ada bentuk yang mengenal bentuk lain. Semuanya berangkat ke tempat yang sama (genangan atau cincin) dan tumbuh
/// dari sana, jadi piksel ke-n selalu punya satu tujuan dan bentuk baru cukup digambar di `nempel/bentuk.json`.
library;

import 'dart:math';
import 'dart:typed_data';
import 'dart:ui';

import 'nempel_bentuk.dart';

const _malam = {
  '1': 0xFF3E7BFF, '2': 0xFF4C76FF, '3': 0xFF5A72FF, '4': 0xFF686DFF, '5': 0xFF7867FF, '6': 0xFF8B5EFF, '7': 0xFF9E56FF, '8': 0xFFB14DFF, //
  'T': 0xFFE4EAFF, 'G': 0xFF9FE8FF, 'W': 0xFFFFFFFF, 'P': 0xFF17123A, 'F': 0xFF4B3BB8, 'c': 0xFFF0C2FF, 'S': 0xFFA9B8FF, 'Z': 0xFFFFFFFF,
};
const _siang = {
  '1': 0xFF2F63E6, '2': 0xFF3C5DE2, '3': 0xFF4858DE, '4': 0xFF5552DA, '5': 0xFF624AD7, '6': 0xFF7141D5, '7': 0xFF7F38D2, '8': 0xFF8E2FD0, //
  'T': 0xFFA9B6F2, 'G': 0xFF73D9FA, 'W': 0xFFFFFFFF, 'P': 0xFF17123A, 'F': 0xFF2F2385, 'c': 0xFFD65BE0, 'S': 0xFF8E9CFF, 'Z': 0xFFE08A00,
};

/// Biasa, kutubnya memakai warna pertanyaan, atau padam karena sambungannya putus.
enum CatNempel { biasa, tanya, padam }

int warnaNempel(String k, bool gelap, CatNempel cat, [int? tanya]) {
  if (cat == CatNempel.padam) {
    return switch (k) {
      'P' => gelap ? 0xFF17123A : 0xFF5A5380,
      'T' || 'G' || 'c' || 'Z' || 'F' => gelap ? 0xFF3F3A60 : 0xFFC3BCDD,
      _ => gelap ? 0xFF57517C : 0xFFA49CC6,
    };
  }
  if (cat == CatNempel.tanya && k == 'T' && tanya != null) return tanya;
  return (gelap ? _malam : _siang)[k]!;
}

/// Jumlah piksel yang bergerak, sama untuk semua bentuk. Bentuk yang lebih kecil menumpuk sebagian pikselnya.
const pikselNempel = 124;
const _badan = 116;

/// Satu bentuk dengan satu cat, siap digerakkan. Indeks 0 sampai 115 badan, sisanya mata, jadi mata selalu di atas.
class BentukSiap {
  BentukSiap(this.nama, bool gelap, CatNempel cat, [int? tanya]) {
    final rows = bentukNempel[nama]!, m = mataNempel[nama]!;
    final badan = <(int, int, int)>[];
    final diMata = <int>{};
    for (var i = 0; i < 2; i++) {
      for (var n = 0; n < 4; n++) {
        final x = m[i * 2] + (n & 1);
        var y = m[i * 2 + 1] + (n >> 1);
        // Mata terpejam hanya satu baris: baris keduanya ikut di sana.
        if (!'WP'.contains(rows[y][x])) y = m[i * 2 + 1];
        diMata.add(y * 14 + x);
        _isi(_badan + i * 4 + n, x, y, warnaNempel(rows[y][x], gelap, cat, tanya));
      }
    }
    for (var y = 0; y < 12; y++) {
      for (var x = 0; x < 14; x++) {
        if (rows[y][x] != '.' && !diMata.contains(y * 14 + x)) badan.add((x, y, warnaNempel(rows[y][x], gelap, cat, tanya)));
      }
    }
    // Ke genangan menurut kolom, ke cincin menurut arah: tidak ada piksel yang menyeberangi badan.
    badan.sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
    for (var i = 0; i < _badan; i++) {
      final (x, y, c) = badan[i * badan.length ~/ _badan];
      _isi(i, x, y, c);
    }
    double arah((int, int, int) p) => atan2(p.$2 - 5.8, p.$1 - 6.5);
    badan.sort((a, b) => arah(a).compareTo(arah(b)));
    for (var i = 0; i < _badan; i++) {
      final (x, y, c) = badan[i * badan.length ~/ _badan];
      cx[i] = x.toDouble();
      cy[i] = y.toDouble();
      cw[i] = c;
    }
  }
  final String nama;
  final x = Float32List(pikselNempel), y = Float32List(pikselNempel);
  final warna = Int32List(pikselNempel);

  /// Badan yang sama, diurutkan menurut arah dari tengah.
  final cx = Float32List(_badan), cy = Float32List(_badan);
  final cw = Int32List(_badan);

  void _isi(int i, int px, int py, int c) {
    x[i] = px.toDouble();
    y[i] = py.toDouble();
    warna[i] = c;
  }
}

/// Tempat berkumpul di lantai: gundukan rendah, urut dari kiri.
final (Float32List, Float32List) _genangan = () {
  final x = Float32List(_badan), y = Float32List(_badan);
  for (var i = 0; i < _badan; i++) {
    final t = (i + .5) / _badan * 2 - 1;
    x[i] = 6.5 + t * 6;
    y[i] = 11 - (i * 53 % _badan) / _badan * 1.9 * sqrt(1 - t * t);
  }
  return (x, y);
}();

double _jepit(double t) => t < 0 ? 0 : (t > 1 ? 1 : t);
double _halus(double t) {
  t = _jepit(t);
  if (t < .5) return 4 * t * t * t;
  final u = 2 - 2 * t;
  return 1 - u * u * u / 2;
}

double _lepas(double t) {
  final u = 1 - _jepit(t);
  return 1 - u * u * u;
}

/// Tiba dengan sedikit lewat, lalu kembali.
double _pegas(double t, double s) {
  t = _jepit(t) - 1;
  return t * t * ((s + 1) * t + s) + 1;
}

double _antara(double a, double b, double t) => a + (b - a) * t;
int _campur(int a, int b, int m) {
  int c(int s) => ((a >> s & 255) * (256 - m) + (b >> s & 255) * m) >> 8;
  return 0xFF000000 | c(16) << 16 | c(8) << 8 | c(0);
}

abstract final class LamaNempel {
  static const cair = Duration(milliseconds: 800), masuk = Duration(milliseconds: 360), keluar = Duration(milliseconds: 440), lahir = Duration(milliseconds: 620);

  /// Sampai sini semuanya masih genangan, jadi tujuannya masih bisa diganti tanpa terlihat.
  static const genangan = .46;
}

/// Satu gambar gerak: diisi oleh salah satu hitungan di bawah, lalu dilukis dalam satu panggilan.
class GambarNempel {
  final x = Float32List(pikselNempel), y = Float32List(pikselNempel);

  /// Sisi piksel (1 = penuh) dan bulatnya (0 = persegi, 1 = lingkaran).
  final besar = Float32List(pikselNempel), bulat = Float32List(pikselNempel);
  final warna = Int32List(pikselNempel);

  void _mata(int i, double tx, double ty, BentukSiap a, BentukSiap b, double geser, int campur) {
    final d = _badan + i * 4;
    double tengah(Float32List v) => (v[d] + v[d + 1] + v[d + 2] + v[d + 3]) / 4;
    final ax = tengah(a.x), ay = tengah(a.y), bx = tengah(b.x), by = tengah(b.y);
    for (var n = d; n < d + 4; n++) {
      x[n] = tx + _antara(a.x[n] - ax, b.x[n] - bx, geser);
      y[n] = ty + _antara(a.y[n] - ay, b.y[n] - by, geser);
      besar[n] = 1;
      bulat[n] = 0;
      warna[n] = _campur(a.warna[n], b.warna[n], campur);
    }
  }

  static double _tengahX(BentukSiap b, int i) => b.x[_badan + i * 4] + .5;
  static double _tengahY(BentukSiap b, int i) => (b.y[_badan + i * 4] + b.y[_badan + i * 4 + 2]) / 2;

  /// Meleleh jadi genangan, matanya mengambang, lalu tumbuh jadi [b].
  void cair(BentukSiap a, BentukSiap b, double t) {
    final (gx, gy) = _genangan;
    final campur = (_jepit((t - .25) / .5) * 256).toInt();
    final turun = t < LamaNempel.genangan;
    for (var i = 0; i < _badan; i++) {
      final double e, lunak;
      if (turun) {
        e = _halus((t - (11 - a.y[i]) / 110) / .36);
        x[i] = _antara(a.x[i], gx[i], e);
        y[i] = _antara(a.y[i], gy[i], e);
        lunak = e;
      } else {
        e = _pegas((t - .44 - (11 - b.y[i]) / 11 * .16) / .4, 1.9);
        x[i] = _antara(gx[i], b.x[i], e);
        y[i] = _antara(gy[i], b.y[i], e);
        lunak = 1 - _jepit(e);
      }
      besar[i] = 1 + .45 * lunak;
      bulat[i] = _jepit(lunak * 1.4);
      warna[i] = _campur(a.warna[i], b.warna[i], campur);
    }
    for (var i = 0; i < 2; i++) {
      final mx = 4.6 + i * 3.8, my = 9.1;
      final (dx, dy, e) = t < .47 ? (_tengahX(a, i), _tengahY(a, i), 1 - _halus((t - .03) / .34)) : (_tengahX(b, i), _tengahY(b, i), _pegas((t - .47) / .4, 1.9));
      _mata(i, _antara(mx, dx, e), _antara(my, dy, e), a, b, _halus(t), campur);
    }
  }

  /// Cincin bergerigi yang berputar; [putar] dalam putaran penuh. [t] 0 masih [a], 1 sudah cincin.
  void keCincin(BentukSiap a, Int32List pita, double t, double putar) => _cincin(a, pita, putar, (_) => _halus(t), _lepas(t));

  /// Kebalikannya: cincinnya terurai berurutan jadi [b].
  void dariCincin(BentukSiap b, Int32List pita, double t, double putar) =>
      _cincin(b, pita, putar, (i) => 1 - _pegas((t - i / _badan * .28) / .72, 1.3), 1 - _pegas(t / .8, 1.2));

  void _cincin(BentukSiap b, Int32List pita, double putar, double Function(int) seberapa, double mata) {
    for (var i = 0; i < _badan; i++) {
      final e = seberapa(i), s = i / _badan * 2 * pi - pi, w = s + putar * 2 * pi;
      final r = 5.2 + .45 * cos(s * 9);
      x[i] = _antara(b.cx[i], 6.5 + cos(w) * r, e);
      y[i] = _antara(b.cy[i], 5.8 + sin(w) * r, e);
      final k = _jepit(e);
      besar[i] = 1 - .12 * k;
      bulat[i] = k;
      warna[i] = _campur(b.cw[i], pita[i], (k * 256).toInt());
    }
    for (var i = 0; i < 2; i++) {
      _mata(i, _antara(_tengahX(b, i), 5.0 + i * 3, mata), _antara(_tengahY(b, i), 5.8, mata), b, b, 0, 0);
    }
  }

  /// Pertama kali muncul: matanya sudah di tempat, pikselnya beterbangan lalu menempel.
  void lahir(BentukSiap b, double t) {
    for (var i = 0; i < pikselNempel; i++) {
      final badan = i < _badan;
      final u = badan ? 1 - _jepit((t - (i * 37 % 100) / 350) / .72) : 0.0;
      final jauh = 7 * u * u, a = i * 2.39996;
      x[i] = b.x[i] + cos(a) * jauh;
      y[i] = b.y[i] + sin(a) * jauh;
      besar[i] = badan ? 1 - .4 * _jepit(u * 1.5) : _lepas(t * 4);
      bulat[i] = badan ? _jepit(u * 2) : 0;
      warna[i] = b.warna[i];
    }
  }
}

/// Warna cincin di setiap tempatnya: biru, ungu, lalu cyan dan putih seperti kutubnya.
Int32List pitaCincin(bool gelap) {
  final w = [for (final k in '13578GTG'.split('')) warnaNempel(k, gelap, CatNempel.biasa)];
  return Int32List.fromList([
    for (var i = 0; i < _badan; i++)
      () {
        final p = i / _badan * w.length;
        return _campur(w[p.floor()], w[(p.floor() + 1) % w.length], ((p - p.floor()) * 256).toInt());
      }(),
  ]);
}

/// Piksel putih dari persegi sampai lingkaran, berjajar. Diwarnai saat dilukis, jadi satu gambar cukup untuk semuanya.
class CapNempel {
  static const _sisi = 32.0, _jarak = 36.0, _tingkat = 5;
  static final Image _gambar = () {
    final r = PictureRecorder(), c = Canvas(r), p = Paint()..color = const Color(0xFFFFFFFF);
    for (var i = 0; i < _tingkat; i++) {
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(i * _jarak + 2, 2, _sisi, _sisi), Radius.circular(_sisi / 2 * i / (_tingkat - 1))), p);
    }
    final g = r.endRecording(), i = g.toImageSync((_jarak * _tingkat).toInt(), 36);
    g.dispose();
    return i;
  }();
  static final _cat = Paint()..filterQuality = FilterQuality.low;
  final _letak = Float32List(pikselNempel * 4), _potong = Float32List(pikselNempel * 4);

  /// Semua piksel dalam satu panggilan. [s] sisi satu piksel di layar.
  void lukis(Canvas c, GambarNempel g, double s) {
    for (var i = 0; i < pikselNempel; i++) {
      // Persegi sedikit bertumpuk supaya tidak ada celah di antaranya.
      final w = s * g.besar[i] * (1.1 - .1 * g.bulat[i]), k = i * 4;
      _letak[k] = w / _sisi;
      _letak[k + 1] = 0;
      _letak[k + 2] = (g.x[i] + .5) * s - w / 2;
      _letak[k + 3] = (g.y[i] + .5) * s - w / 2;
      final x = (g.bulat[i] * (_tingkat - 1)).round() * _jarak + 2;
      _potong[k] = x;
      _potong[k + 1] = 2;
      _potong[k + 2] = x + _sisi;
      _potong[k + 3] = 2 + _sisi;
    }
    c.drawRawAtlas(_gambar, _letak, _potong, g.warna, BlendMode.modulate, null, _cat);
  }
}
