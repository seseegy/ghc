library;

import 'package:flutter/widgets.dart';

import 'ikon_data.dart';
import 'rupa.dart';

export 'ikon_data.dart' show Ikon;

class GambarIkon extends StatelessWidget {
  const GambarIkon(this.ikon, {super.key, this.ukuran = 20, this.warna, this.tebal = 2});
  final Ikon ikon;
  final double ukuran, tebal;
  final Color? warna;

  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(ukuran), painter: _PelukisIkon(ikon, warna ?? context.w.redup, tebal));
}

/// [tebal] dihitung di bidang 24 x 24. Dipakai juga oleh rel, yang melukis tanpa widget sendiri.
void lukisIkon(Canvas c, Ikon ikon, Offset pusat, double ukuran, Color warna, {double tebal = 2}) {
  c.save();
  c.translate(pusat.dx - ukuran / 2, pusat.dy - ukuran / 2);
  c.scale(ukuran / 24);
  final p = Paint()..color = warna;
  if (!ikon.isi) {
    p
      ..style = PaintingStyle.stroke
      ..strokeWidth = tebal
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
  }
  c.drawPath(ikon.bentuk, p);
  c.restore();
}

class _PelukisIkon extends CustomPainter {
  const _PelukisIkon(this.ikon, this.warna, this.tebal);
  final Ikon ikon;
  final Color warna;
  final double tebal;
  @override
  void paint(Canvas canvas, Size size) => lukisIkon(canvas, ikon, size.center(Offset.zero), size.width, warna, tebal: tebal);
  @override
  bool shouldRepaint(_PelukisIkon l) => l.ikon != ikon || l.warna != warna || l.tebal != tebal;
}
