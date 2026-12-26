/// Menggambar rumus dari `keadaan/rumus.dart`. Setiap bagian menjadi kotak dengan garis dasar, seperti huruf, jadi rumus
/// pendek duduk rata dengan kalimat di sekitarnya.
library;

import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../keadaan/rumus.dart';

/// Lebar, tinggi di atas garis dasar, dan tinggi di bawahnya. [lukis] menerima ujung kiri garis dasarnya.
class KotakRumus {
  const KotakRumus(this.lebar, this.naik, this.turun, this.lukis);
  final double lebar, naik, turun;
  final void Function(Canvas c, Offset o) lukis;
  double get tinggi => naik + turun;
}

class PenataRumus {
  PenataRumus(this.gaya, {this.tampil = false}) : _warna = gaya.color ?? const Color(0xFF000000);
  final TextStyle gaya;

  /// Rumus yang berdiri sendiri: tanda jumlahnya lebih besar.
  final bool tampil;
  final Color _warna;

  KotakRumus tata(SimpulRumus x, [double? ukuran]) {
    final u = ukuran ?? gaya.fontSize ?? 16;
    return switch (x) {
      TeksRumus() => _teks(x, u),
      BarisRumus(:final anak) => _baris([for (final (i, a) in anak.indexed) _bukanAwal(a, i, anak) ? tata(a, u) : tata(_rapat(a), u)]),
      JarakRumus(:final em) => KotakRumus(em * u, 0, 0, (_, _) {}),
      PecahanRumus() => _pecahan(x, u),
      AkarRumus() => _akar(x, u),
      NaskahRumus() => _naskah(x, u),
      KurungRumus() => _kurung(x, u),
      MatriksRumus() => _matriks(x, u),
      TopiRumus() => _topi(x, u),
    };
  }

  /// `-x` di awal bukan pengurangan, jadi tandanya merapat ke angkanya.
  static bool _bukanAwal(SimpulRumus a, int i, List<SimpulRumus> anak) {
    if (a is! TeksRumus || !const {'−', '+', '±'}.contains(a.teks)) return true;
    if (i == 0) return false;
    final p = anak[i - 1];
    return !(p is TeksRumus && (p.jarak > .2 || const {'(', '[', '|', '{'}.contains(p.teks)));
  }

  static SimpulRumus _rapat(SimpulRumus a) => a is TeksRumus ? TeksRumus(a.teks, gaya: a.gaya) : a;

  TextPainter _tp(String s, double u, {GayaRumus g = GayaRumus.tegak}) => TextPainter(
        text: TextSpan(text: s, style: gaya.copyWith(fontSize: u, height: 1, fontStyle: g == GayaRumus.miring ? FontStyle.italic : FontStyle.normal, fontWeight: g == GayaRumus.tebal ? FontWeight.w700 : gaya.fontWeight, fontFamilyFallback: const ['JetBrains'])),
        textDirection: TextDirection.ltr,
      )..layout();

  KotakRumus _teks(TeksRumus x, double u) {
    if (x.teks.isEmpty) return KotakRumus(0, 0, 0, (_, _) {});
    final p = _tp(x.teks, x.besar ? u * (tampil ? 1.6 : 1.2) : u, g: x.gaya);
    final d = p.computeDistanceToActualBaseline(TextBaseline.alphabetic), j = x.jarak * u;
    // Tanda besar diturunkan supaya tengahnya sejajar dengan tengah barisnya.
    final geser = x.besar ? u * (tampil ? .22 : .06) : 0.0;
    return KotakRumus(p.width + 2 * j, d - geser, p.height - d + geser, (c, o) => p.paint(c, o + Offset(j, -d + geser)));
  }

  KotakRumus _baris(List<KotakRumus> l) {
    if (l.isEmpty) return KotakRumus(0, 0, 0, (_, _) {});
    return KotakRumus(l.fold(0, (a, k) => a + k.lebar), l.map((k) => k.naik).reduce(max), l.map((k) => k.turun).reduce(max), (c, o) {
      var x = o.dx;
      for (final k in l) {
        k.lukis(c, Offset(x, o.dy));
        x += k.lebar;
      }
    });
  }

  double _poros(double u) => u * .3;
  Paint _garis(double u) => Paint()
    ..color = _warna
    ..strokeWidth = max(1, u * .07)
    ..style = PaintingStyle.stroke
    ..strokeCap = StrokeCap.round
    ..strokeJoin = StrokeJoin.round;

  KotakRumus _pecahan(PecahanRumus x, double u) {
    final k = tampil && u >= (gaya.fontSize ?? 16) ? u * .95 : u * .8, a = tata(x.atas, k), b = tata(x.bawah, k), p = _poros(u), sela = u * .16;
    final l = max(a.lebar, b.lebar) + u * .3;
    return KotakRumus(l + u * .12, p + sela + a.tinggi, max(0, b.tinggi + sela - p), (c, o) {
      final x0 = o.dx + u * .06;
      a.lukis(c, Offset(x0 + (l - a.lebar) / 2, o.dy - p - sela - a.turun));
      b.lukis(c, Offset(x0 + (l - b.lebar) / 2, o.dy - p + sela + b.naik));
      if (x.garis) c.drawLine(Offset(x0, o.dy - p), Offset(x0 + l, o.dy - p), _garis(u));
    });
  }

  KotakRumus _akar(AkarRumus x, double u) {
    final a = tata(x.isi, u), n = x.indeks == null ? null : tata(x.indeks!, u * .6), kail = u * .55, sela = u * .14;
    final geser = n == null ? 0.0 : max(0.0, n.lebar - kail * .45), naik = a.naik + sela + u * .07;
    return KotakRumus(geser + kail + a.lebar + u * .14, max(naik, n == null ? 0 : a.tinggi * .5 - a.turun + n.tinggi), a.turun + u * .05, (c, o) {
      final x0 = o.dx + geser, bawah = o.dy + a.turun, atas = o.dy - naik;
      c.drawPath(
        Path()
          ..moveTo(x0 + u * .04, bawah - a.tinggi * .42)
          ..lineTo(x0 + u * .16, bawah - a.tinggi * .48)
          ..lineTo(x0 + kail * .6, bawah)
          ..lineTo(x0 + kail, atas)
          ..lineTo(x0 + kail + a.lebar + u * .1, atas),
        _garis(u),
      );
      n?.lukis(c, Offset(o.dx, bawah - a.tinggi * .5 - n.turun));
      a.lukis(c, Offset(x0 + kail + u * .04, o.dy));
    });
  }

  KotakRumus _naskah(NaskahRumus x, double u) {
    final d = tata(x.dasar, u), k = max(u * .7, 8.0), a = x.atas == null ? null : tata(x.atas!, k), b = x.bawah == null ? null : tata(x.bawah!, k);
    if (x.tumpuk && tampil) {
      final l = [d.lebar, a?.lebar ?? 0.0, b?.lebar ?? 0.0].reduce(max), sela = u * .1;
      return KotakRumus(l, d.naik + (a == null ? 0 : a.tinggi + sela), d.turun + (b == null ? 0 : b.tinggi + sela), (c, o) {
        d.lukis(c, Offset(o.dx + (l - d.lebar) / 2, o.dy));
        a?.lukis(c, Offset(o.dx + (l - a.lebar) / 2, o.dy - d.naik - sela - a.turun));
        b?.lukis(c, Offset(o.dx + (l - b.lebar) / 2, o.dy + d.turun + sela + b.naik));
      });
    }
    // Dasar yang tinggi, misalnya kurung berisi pecahan, membawa pangkatnya naik.
    final naik = max(u * .4, d.naik - u * .55), turun = max(u * .18, d.turun - u * .05);
    return KotakRumus(d.lebar + max(a?.lebar ?? 0, b?.lebar ?? 0) + u * .1, max(d.naik, a == null ? 0 : naik + a.naik), max(d.turun, b == null ? 0 : turun + b.turun), (c, o) {
      d.lukis(c, o);
      a?.lukis(c, o + Offset(d.lebar + u * .03, -naik));
      b?.lukis(c, o + Offset(d.lebar + u * .03, turun));
    });
  }

  KotakRumus _kurung(KurungRumus x, double u) {
    final a = tata(x.isi, u), naik = max(a.naik, u * .8) + u * .06, turun = max(a.turun, u * .2) + u * .06, t = naik + turun, l = min(u * .42, u * .26 + t * .03);
    void satu(Canvas c, String s, double x0, double atas, bool kiri) {
      final p = _garis(u);
      // Digambar menghadap kiri; yang kanan dicerminkan.
      double px(double f) => kiri ? x0 + l * f : x0 + l * (1 - f);
      switch (s) {
        case '(' || ')':
          c.drawPath(Path()..moveTo(px(.85), atas)..quadraticBezierTo(px(-.1), atas + t / 2, px(.85), atas + t), p);
        case '[' || ']' || '⌊' || '⌋' || '⌈' || '⌉':
          final q = Path()..moveTo(px(s == '⌊' || s == '⌋' ? .3 : .85), atas);
          if (s != '⌊' && s != '⌋') q.lineTo(px(.3), atas);
          q.lineTo(px(.3), atas + t);
          if (s != '⌈' && s != '⌉') q.lineTo(px(.85), atas + t);
          c.drawPath(q, p);
        case '{' || '}':
          c.drawPath(
            Path()
              ..moveTo(px(.95), atas)
              ..quadraticBezierTo(px(.5), atas, px(.5), atas + min(u * .3, t * .2))
              ..lineTo(px(.5), atas + t / 2 - min(u * .2, t * .15))
              ..quadraticBezierTo(px(.5), atas + t / 2, px(.1), atas + t / 2)
              ..quadraticBezierTo(px(.5), atas + t / 2, px(.5), atas + t / 2 + min(u * .2, t * .15))
              ..lineTo(px(.5), atas + t - min(u * .3, t * .2))
              ..quadraticBezierTo(px(.5), atas + t, px(.95), atas + t),
            p,
          );
        case '|':
          c.drawLine(Offset(px(.5), atas), Offset(px(.5), atas + t), p);
        case '‖':
          c
            ..drawLine(Offset(px(.3), atas), Offset(px(.3), atas + t), p)
            ..drawLine(Offset(px(.7), atas), Offset(px(.7), atas + t), p);
        case '⟨' || '⟩':
          c.drawPath(Path()..moveTo(px(.8), atas)..lineTo(px(.2), atas + t / 2)..lineTo(px(.8), atas + t), p);
        default:
          final q = _tp(s, u);
          q.paint(c, Offset(x0, atas + (t - q.height) / 2));
      }
    }

    final kiri = x.kiri.isEmpty ? u * .06 : l, kanan = x.kanan.isEmpty ? u * .06 : l;
    return KotakRumus(kiri + a.lebar + kanan, naik, turun, (c, o) {
      if (x.kiri.isNotEmpty) satu(c, x.kiri, o.dx, o.dy - naik, true);
      a.lukis(c, o + Offset(kiri, 0));
      if (x.kanan.isNotEmpty) satu(c, x.kanan, o.dx + kiri + a.lebar, o.dy - naik, false);
    });
  }

  KotakRumus _matriks(MatriksRumus x, double u) {
    final sel = [for (final b in x.baris) [for (final s in b) tata(s, u)]];
    final kolom = sel.map((b) => b.length).reduce(max);
    final lebar = [for (var k = 0; k < kolom; k++) sel.map((b) => k < b.length ? b[k].lebar : 0.0).reduce(max)];
    double sela(int k) => k == 0 ? 0 : (x.rata == 2 ? (k.isOdd ? 0 : u * 1.4) : u * (x.rata == 1 ? 1.0 : .8));
    final naik = [for (final b in sel) max(u * .75, b.isEmpty ? 0.0 : b.map((s) => s.naik).reduce(max))], turun = [for (final b in sel) max(u * .25, b.isEmpty ? 0.0 : b.map((s) => s.turun).reduce(max))];
    final jarak = u * .35;
    var total = -jarak;
    for (var i = 0; i < sel.length; i++) {
      total += naik[i] + turun[i] + jarak;
    }
    var l = 0.0;
    for (var k = 0; k < kolom; k++) {
      l += lebar[k] + sela(k);
    }
    final atas = total / 2 + _poros(u);
    return KotakRumus(l + u * .1, atas, total - atas, (c, o) {
      var y = o.dy - atas;
      for (var i = 0; i < sel.length; i++) {
        y += naik[i];
        var x0 = o.dx + u * .05;
        for (var k = 0; k < sel[i].length; k++) {
          x0 += sela(k);
          final s = sel[i][k], sisa = lebar[k] - s.lebar;
          s.lukis(c, Offset(x0 + switch (x.rata) { 1 => 0.0, 2 => k.isEven ? sisa : 0.0, _ => sisa / 2 }, y));
          x0 += lebar[k];
        }
        y += turun[i] + jarak;
      }
    });
  }

  KotakRumus _topi(TopiRumus x, double u) {
    final a = tata(x.isi, u), bawah = x.jenis == 'bawah';
    // Kotak huruf memuat ruang untuk huruf tinggi; topinya diletakkan tepat di atas bentuk hurufnya.
    final rendah = x.isi is TeksRumus && RegExp(r'^[acemnorsuvwxzα-ω]$').hasMatch((x.isi as TeksRumus).teks) || x.isi is BarisRumus && (x.isi as BarisRumus).anak.length == 1 && (x.isi as BarisRumus).anak.first is TeksRumus && RegExp(r'^[acemnorsuvwxzα-ω]$').hasMatch(((x.isi as BarisRumus).anak.first as TeksRumus).teks);
    final y = min(a.naik, rendah ? u * .62 : u * .82) + (a.naik > u * 1.1 ? a.naik - u * .82 : 0);
    return KotakRumus(a.lebar, bawah ? a.naik : max(a.naik, y + u * .2), bawah ? a.turun + u * .1 : a.turun, (c, o) {
      a.lukis(c, o);
      final p = _garis(u), l = o.dx + u * .04, r = o.dx + a.lebar - u * .04, m = (l + r) / 2, t = o.dy - y;
      switch (x.jenis) {
        case 'garis':
          c.drawLine(Offset(l, t), Offset(r, t), p);
        case 'bawah':
          c.drawLine(Offset(l, o.dy + u * .18), Offset(r, o.dy + u * .18), p);
        case 'panah':
          c.drawPath(Path()..moveTo(l, t)..lineTo(r, t)..moveTo(r - u * .14, t - u * .1)..lineTo(r, t)..lineTo(r - u * .14, t + u * .1), p);
        case 'topi':
          c.drawPath(Path()..moveTo(m - u * .18, t + u * .04)..lineTo(m, t - u * .1)..lineTo(m + u * .18, t + u * .04), p);
        case 'gelombang':
          c.drawPath(Path()..moveTo(m - u * .2, t)..quadraticBezierTo(m - u * .1, t - u * .14, m, t - u * .04)..quadraticBezierTo(m + u * .1, t + u * .06, m + u * .2, t - u * .08), p);
        default:
          final isi = Paint()..color = _warna, g = x.jenis == 'titik' ? const [0.0] : const [-.13, .13];
          for (final dx in g) {
            c.drawCircle(Offset(m + dx * u, t - u * .02), u * .06, isi);
          }
      }
    });
  }
}

/// Satu rumus sebagai satu huruf besar: punya garis dasar, jadi bisa di tengah kalimat.
class GambarRumus extends LeafRenderObjectWidget {
  const GambarRumus(this.teks, {super.key, required this.gaya, this.tampil = false});
  final String teks;
  final TextStyle gaya;
  final bool tampil;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderRumus(_tata());
  @override
  void updateRenderObject(BuildContext context, RenderObject r) => (r as _RenderRumus).ganti(_tata());
  (KotakRumus, String) _tata() => (PenataRumus(gaya, tampil: tampil).tata(uraikanRumus(teks) ?? TeksRumus(teks)), teks);
}

class _RenderRumus extends RenderBox {
  _RenderRumus((KotakRumus, String) isi) : _k = isi.$1, _label = isi.$2;
  KotakRumus _k;
  String _label;
  void ganti((KotakRumus, String) x) {
    _k = x.$1;
    _label = x.$2;
    markNeedsLayout();
    markNeedsSemanticsUpdate();
  }

  Size get _ukuran => Size(_k.lebar, _k.tinggi);
  @override
  Size computeDryLayout(BoxConstraints c) => c.constrain(_ukuran);
  @override
  double? computeDryBaseline(BoxConstraints c, TextBaseline b) => _k.naik;
  @override
  double computeMinIntrinsicWidth(double h) => _k.lebar;
  @override
  double computeMaxIntrinsicWidth(double h) => _k.lebar;
  @override
  double computeMinIntrinsicHeight(double w) => _k.tinggi;
  @override
  double computeMaxIntrinsicHeight(double w) => _k.tinggi;
  @override
  double computeDistanceToActualBaseline(TextBaseline b) => _k.naik;
  @override
  void performLayout() => size = constraints.constrain(_ukuran);
  @override
  bool hitTestSelf(Offset p) => true;
  @override
  void paint(PaintingContext context, Offset o) {
    // Rumus yang lebih lebar dari layarnya diperkecil, bukan dipotong.
    final f = _k.lebar > size.width && size.width > 0 ? size.width / _k.lebar : 1.0;
    final c = context.canvas;
    if (f == 1) return _k.lukis(c, o + Offset(0, _k.naik));
    c
      ..save()
      ..translate(o.dx, o.dy + _k.naik * (1 - f))
      ..scale(f);
    _k.lukis(c, Offset(0, _k.naik));
    c.restore();
  }

  @override
  void describeSemanticsConfiguration(SemanticsConfiguration s) {
    super.describeSemanticsConfiguration(s);
    s
      ..isSemanticBoundary = true
      ..label = _label
      ..textDirection = TextDirection.ltr;
  }
}
