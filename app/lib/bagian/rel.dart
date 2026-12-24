/// Rel di sisi kiri: satu garis dari atas sampai ke Nempel, dengan satu butir untuk setiap kejadian.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

enum Butir { tiada, selesai, jalan, izin, gagal, subagent, latar, diam, putus }

enum Garis { tiada, biasa, jalan, putus }

/// Satu baris di samping rel. [pusat] adalah tinggi titik tengah butir dari atas baris.
class BarisRel extends StatelessWidget {
  const BarisRel({super.key, this.butir = Butir.tiada, this.atas = Garis.biasa, this.bawah = Garis.biasa, this.pusat = 18.5, this.masuk = false, this.pudar = true, required this.child, this.tepi = const EdgeInsets.only(left: Letak.isi, right: Letak.kanan)});
  final Butir butir;
  final Garis atas, bawah;
  final double pusat;

  /// Baris yang baru tiba: butirnya jatuh lalu menempel, tulisannya pudar masuk.
  final bool masuk;

  /// Isinya ikut pudar masuk; kartu hasil punya geraknya sendiri.
  final bool pudar;
  final Widget child;
  final EdgeInsets tepi;

  @override
  Widget build(BuildContext context) => Stack(
        children: [
          Positioned.fill(child: CustomPaint(painter: PelukisRel(atas: atas, bawah: bawah, pusat: pusat, celah: butir == Butir.tiada ? 0 : 11, w: context.w))),
          if (butir != Butir.tiada) Positioned(left: Letak.rel - 11, top: pusat - 11, child: ButirRel(butir, masuk: masuk)),
          Padding(padding: tepi, child: masuk && pudar ? PudarMasuk(child: child) : child),
        ],
      );
}

class PelukisRel extends CustomPainter {
  const PelukisRel({required this.atas, required this.bawah, required this.pusat, required this.celah, required this.w});
  final Garis atas, bawah;
  final double pusat, celah;
  final Warna w;

  void _garis(Canvas c, Garis g, double dari, double ke) {
    if (g == Garis.tiada || ke <= dari) return;
    final p = Paint()
      ..color = g == Garis.jalan ? w.aksi : w.garis
      ..strokeWidth = g == Garis.jalan ? 4 : 2;
    if (g == Garis.putus) {
      for (var y = dari + 2; y < ke; y += 8) {
        c.drawLine(Offset(Letak.rel, y), Offset(Letak.rel, min(y + 4, ke)), p);
      }
    } else {
      c.drawLine(Offset(Letak.rel, dari), Offset(Letak.rel, ke), p);
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (celah == 0 && atas == bawah) return _garis(canvas, atas, 0, size.height);
    _garis(canvas, atas, 0, pusat - celah);
    _garis(canvas, bawah, pusat + celah, size.height);
  }

  @override
  bool shouldRepaint(PelukisRel l) => l.atas != atas || l.bawah != bawah || l.pusat != pusat || l.celah != celah || l.w != w;
}

/// Kapan barang ini pertama terlihat. Barang yang berpindah bagian, misalnya langkah yang entrinya baru tiba, dibuat
/// ulang; gerak masuknya diteruskan dari sini, bukan diulang dari awal.
class Lahir extends InheritedWidget {
  const Lahir(this.sejak, {super.key, required super.child});
  final Duration sejak;
  static Duration get kini => SchedulerBinding.instance.currentSystemFrameTimeStamp;
  static Duration umur(BuildContext c) {
    final l = c.getInheritedWidgetOfExactType<Lahir>();
    return l == null ? Duration.zero : kini - l.sejak;
  }

  static void mulai(BuildContext c, AnimationController g) {
    final x = umur(c).inMicroseconds / g.duration!.inMicroseconds;
    x >= 1 ? g.value = 1 : g.forward(from: x.clamp(0.0, 1.0));
  }

  @override
  bool updateShouldNotify(Lahir lama) => false;
}

class PudarMasuk extends StatefulWidget {
  const PudarMasuk({super.key, required this.child, this.geser = 0, this.lama = Gerak.biasa, this.tunda = Duration.zero, this.kurva = Gerak.geser});
  final Widget child;
  final double geser;
  final Duration lama, tunda;

  /// Lengkung perpindahannya. Pudarnya selalu biasa, karena pegas boleh lewat dari 1.
  final Curve kurva;
  @override
  State<PudarMasuk> createState() => _PudarMasukState();
}

class _PudarMasukState extends State<PudarMasuk> with SingleTickerProviderStateMixin {
  late final _g = AnimationController(vsync: this, duration: widget.lama + widget.tunda);
  late final double _dari = widget.tunda.inMicroseconds / (widget.lama + widget.tunda).inMicroseconds;
  late final _k = CurvedAnimation(parent: _g, curve: Interval(_dari, min(1, _dari + (1 - _dari) * .7), curve: Gerak.geser));
  late final _p = CurvedAnimation(parent: _g, curve: Interval(_dari, 1, curve: widget.kurva));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Saat gerak dikurangi, cukup pudar paling lama 120 milidetik tanpa menunggu giliran.
    if (_g.isDismissed) {
      _g.duration = context.diam ? Gerak.cepat : widget.lama + widget.tunda;
      Lahir.mulai(context, _g);
    }
  }

  @override
  void dispose() {
    _k.dispose();
    _p.dispose();
    _g.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pudar = FadeTransition(opacity: _k, child: widget.child);
    if (widget.geser == 0 || context.diam) return pudar;
    return AnimatedBuilder(animation: _p, child: pudar, builder: (_, c) => Transform.translate(offset: Offset(0, widget.geser * (1 - _p.value)), child: c));
  }
}

class ButirRel extends StatefulWidget {
  const ButirRel(this.butir, {super.key, this.masuk = false});
  final Butir butir;
  final bool masuk;
  @override
  State<ButirRel> createState() => _ButirRelState();
}

class _ButirRelState extends State<ButirRel> with TickerProviderStateMixin {
  AnimationController? _jatuh, _ganti;
  Butir? _lama;
  Timer? _denyut;
  final _fase = ValueNotifier(0.0);

  @override
  void initState() {
    super.initState();
    if (widget.masuk) Lahir.mulai(context, _jatuh = AnimationController(vsync: this, duration: Gerak.menempel));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _atur();
  }

  @override
  void didUpdateWidget(ButirRel lama) {
    super.didUpdateWidget(lama);
    if (lama.butir == widget.butir) return;
    if (!Rupa.baca(context).diam && lama.butir == Butir.jalan) {
      _lama = lama.butir;
      (_ganti ??= AnimationController(vsync: this, duration: const Duration(milliseconds: 160))).forward(from: 0);
    }
    _atur();
  }

  void _atur() {
    final perlu = widget.butir == Butir.jalan && !context.diam;
    if (perlu && _denyut == null) {
      // Denyutnya pelan, jadi 20 gambar per detik cukup dan HP tidak digambar ulang terus.
      _denyut = Timer.periodic(const Duration(milliseconds: 50), (t) => _fase.value = sin(t.tick * 50 / 1250 * 2 * pi));
    } else if (!perlu) {
      _denyut?.cancel();
      _denyut = null;
      _fase.value = 0;
    }
  }

  @override
  void dispose() {
    _denyut?.cancel();
    _jatuh?.dispose();
    _ganti?.dispose();
    _fase.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final gerak = Listenable.merge([_fase, _jatuh, _ganti]);
    return Semantics(
      label: switch (widget.butir) {
        Butir.selesai => t.aSelesai,
        Butir.jalan => t.aJalan,
        Butir.izin => t.aTanya,
        Butir.gagal => t.aGagal,
        Butir.subagent => t.subagent,
        Butir.latar => t.kerjaLatar,
        _ => null,
      },
      child: RepaintBoundary(child: CustomPaint(size: const Size(22, 22), painter: _PelukisButir(this, widget.butir, w, context.diam, gerak))),
    );
  }
}

class _PelukisButir extends CustomPainter {
  _PelukisButir(this.s, this.butir, this.w, this.diam, Listenable gerak) : super(repaint: gerak);
  final _ButirRelState s;
  final Butir butir;
  final Warna w;
  final bool diam;

  static final _kotak = RRect.fromRectAndRadius(const Rect.fromLTWH(-11, -11, 22, 22), const Radius.circular(8));

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.translate(11, 11);
    final j = s._jatuh;
    if (j != null && j.isAnimating) {
      final x = diam ? 1.0 : Gerak.pegasButir.transform(j.value);
      canvas.translate(0, -14 * (1 - x));
      final alfa = (j.value * 3).clamp(0.0, 1.0);
      if (alfa < 1) canvas.saveLayer(const Rect.fromLTWH(-16, -16, 32, 32), Paint()..color = Color.fromRGBO(0, 0, 0, alfa));
      _isi(canvas);
      if (alfa < 1) canvas.restore();
    } else {
      _isi(canvas);
    }
    canvas.restore();
  }

  void _isi(Canvas c) {
    final g = s._ganti;
    if (g != null && g.isAnimating && s._lama != null) {
      final v = g.value;
      if (v < .6) {
        c.save();
        c.scale(1 - v / .6);
        _butir(c, s._lama!, 1);
        c.restore();
      }
      if (v > .3) _butir(c, butir, (v - .3) / .7);
    } else {
      _butir(c, butir, 1);
    }
  }

  void _butir(Canvas c, Butir b, double maju) {
    switch (b) {
      case Butir.selesai:
        final p = Path()
          ..moveTo(-5.4, .4)
          ..lineTo(-1.8, 4)
          ..lineTo(5.4, -3.8);
        final cat = Paint()
          ..color = w.berhasil
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.6
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round;
        if (maju >= 1) {
          c.drawPath(p, cat);
        } else {
          final m = p.computeMetrics().first;
          c.drawPath(m.extractPath(0, m.length * maju), cat);
        }
      case Butir.jalan:
        c.drawRRect(_kotak, Paint()..color = w.aksi);
        c.drawCircle(Offset.zero, 4 + .8 * s._fase.value, Paint()..color = w.inti);
      case Butir.izin:
        c.drawRRect(_kotak, Paint()..color = w.tanya);
        final p = Path()
          ..moveTo(-2.9, -2.6)
          ..cubicTo(-2.7, -5.6, 3, -5.7, 3, -2.4)
          ..cubicTo(3, -.4, 0, -.3, 0, 1.6);
        c.drawPath(
            p,
            Paint()
              ..color = w.diTanya
              ..style = PaintingStyle.stroke
              ..strokeWidth = 2.1
              ..strokeCap = StrokeCap.round);
        c.drawCircle(const Offset(0, 4.7), 1.35, Paint()..color = w.diTanya);
      case Butir.gagal:
        final cat = Paint()
          ..color = w.gagal
          ..strokeWidth = 2.6
          ..strokeCap = StrokeCap.round;
        final r = 4.2 * maju;
        c.drawLine(Offset(-r, -r), Offset(r, r), cat);
        c.drawLine(Offset(r, -r), Offset(-r, r), cat);
      case Butir.subagent:
        lukisIkon(c, Ikon.subagent, Offset.zero, 18, w.tautan, tebal: 2.4);
      case Butir.latar:
        lukisIkon(c, Ikon.jam, Offset.zero, 17, w.tautan, tebal: 2.4);
      case Butir.diam:
        c.drawCircle(Offset.zero, 4, Paint()..color = w.garis);
      case Butir.putus:
        c.drawCircle(
            Offset.zero,
            5,
            Paint()
              ..color = w.redup
              ..style = PaintingStyle.stroke
              ..strokeWidth = 2);
      case Butir.tiada:
        break;
    }
  }

  @override
  bool shouldRepaint(_PelukisButir l) => l.butir != butir || l.w != w || l.diam != diam;
}
