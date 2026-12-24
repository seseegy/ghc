library;

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';

/// Kode QR di atas putih, supaya kamera mana pun bisa membacanya di kedua tema.
class GambarQr extends StatefulWidget {
  const GambarQr(this.teks, {super.key});
  final String teks;
  @override
  State<GambarQr> createState() => _GambarQrState();
}

class _GambarQrState extends State<GambarQr> {
  late final _isi = Lingkup.baca(context).hp.qr(widget.teks);
  @override
  Widget build(BuildContext context) => AspectRatio(
        aspectRatio: 1,
        child: Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: const Color(0xFFFFFFFF), borderRadius: BorderRadius.circular(20)),
          child: FutureBuilder(future: _isi, builder: (_, x) => x.hasData ? CustomPaint(painter: _PelukisQr(x.data!)) : const SizedBox()),
        ),
      );
}

class _PelukisQr extends CustomPainter {
  const _PelukisQr(this.isi);
  final List<List<bool>> isi;
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / isi.length, p = Paint()..color = const Color(0xFF17123A)..isAntiAlias = false;
    for (final (y, b) in isi.indexed) {
      for (var x = 0; x < b.length;) {
        var n = 0;
        while (x + n < b.length && b[x + n]) {
          n++;
        }
        if (n > 0) canvas.drawRect(Rect.fromLTWH(x * s, y * s, n * s, s + .3), p);
        x += n + 1;
      }
    }
  }

  @override
  bool shouldRepaint(_PelukisQr l) => l.isi != isi;
}
