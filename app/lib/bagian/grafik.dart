/// Kotak per hari, satu kolom satu minggu, selalu berakhir di minggu ini.
library;

import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/aktivitas.dart';
import '../rupa/rupa.dart';
import 'tombol.dart';

/// Tingkatnya berbeda terang-gelapnya, bukan hanya warnanya, jadi tetap terbaca tanpa membedakan hijau.
Color warnaTingkat(Warna w, int n) => switch (n) { 0 => w.tombol, 1 => Color.lerp(w.tombol, w.berhasil, .30)!, 2 => Color.lerp(w.tombol, w.berhasil, .55)!, 3 => Color.lerp(w.tombol, w.berhasil, .80)!, _ => w.berhasil };

abstract final class UkuranGrafik {
  static const kotak = 11.0, jarak = 3.0, langkah = kotak + jarak, sudut = Radius.circular(3);

  /// Garis tepi hari ini dan hari terpilih keluar sedikit dari kotaknya.
  static const tepi = 2.0;
  static const tinggi = 7 * langkah - jarak + 2 * tepi;
  static double lebar(int minggu) => minggu * langkah - jarak + 2 * tepi;
  static int muat(double lebar) => max(1, ((lebar - 2 * tepi + jarak) / langkah).floor());
}

/// [geser]: setahun penuh yang bisa digeser, dibuka di minggu ini. Tanpa itu, sebanyak minggu yang muat.
class GrafikAktivitas extends StatelessWidget {
  const GrafikAktivitas(this.data, {super.key, this.ukuran = 'turns', this.geser = false, this.pilih, this.onPilih});
  final Aktivitas data;
  final String ukuran;
  final bool geser;
  final String? pilih;
  final ValueChanged<String>? onPilih;

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, skala = MediaQuery.textScalerOf(context);
    final gaya = Huruf.kecil.w(w.redup);
    final atas = skala.scale(gaya.fontSize! * gaya.height!) + 4;
    final kiri = [for (final i in const [0, 2, 4]) lebarTeks(t.hariPendek[i], gaya, skala)].reduce(max) + 6;
    return LayoutBuilder(builder: (context, c) {
      final minggu = geser ? data.minggu : min(data.minggu, UkuranGrafik.muat(c.maxWidth - kiri));
      final kotak = _Kotak(data: data, ukuran: ukuran, minggu: minggu, atas: atas, gaya: gaya, skala: skala, t: t, w: w, pilih: pilih, onPilih: onPilih);
      final lukisan = CustomPaint(size: Size(UkuranGrafik.lebar(minggu), atas + UkuranGrafik.tinggi), painter: kotak);
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ExcludeSemantics(
            child: SizedBox(
              width: kiri,
              height: atas + UkuranGrafik.tinggi,
              child: Stack(children: [
                for (final i in const [0, 2, 4])
                  Positioned(top: atas + UkuranGrafik.tepi + i * UkuranGrafik.langkah + UkuranGrafik.kotak / 2 - (atas - 4) / 2, child: Text(t.hariPendek[i], style: gaya)),
              ]),
            ),
          ),
          Expanded(
            child: !geser
                ? Align(alignment: Alignment.centerRight, child: lukisan)
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    reverse: true,
                    child: GestureDetector(
                      excludeFromSemantics: true,
                      behavior: HitTestBehavior.opaque,
                      onTapUp: onPilih == null
                          ? null
                          : (d) {
                              final h = kotak.hariDi(d.localPosition);
                              if (h != null) onPilih!(h);
                            },
                      child: lukisan,
                    ),
                  ),
          ),
        ],
      );
    });
  }
}

class _Kotak extends CustomPainter {
  _Kotak({required this.data, required this.ukuran, required this.minggu, required this.atas, required this.gaya, required this.skala, required this.t, required this.w, required this.pilih, required this.onPilih});
  final Aktivitas data;
  final String ukuran;
  final int minggu;
  final double atas;
  final TextStyle gaya;
  final TextScaler skala;
  final Teks t;
  final Warna w;
  final String? pilih;
  final ValueChanged<String>? onPilih;

  late final String _awal = geserHari(data.dari, (data.minggu - minggu) * 7);
  Rect _rect(int kolom, int baris) => Rect.fromLTWH(UkuranGrafik.tepi + kolom * UkuranGrafik.langkah, atas + UkuranGrafik.tepi + baris * UkuranGrafik.langkah, UkuranGrafik.kotak, UkuranGrafik.kotak);

  /// Hari yang belum lewat tidak ada kotaknya.
  Iterable<(String, Rect)> get _semua sync* {
    for (var k = 0; k < minggu; k++) {
      for (var b = 0; b < 7; b++) {
        final h = geserHari(_awal, k * 7 + b);
        if (h.compareTo(data.kini) > 0) return;
        yield (h, _rect(k, b));
      }
    }
  }

  /// Kotak yang paling dekat dengan jari; jarak antarkotak ikut milik kotaknya.
  String? hariDi(Offset p) {
    final k = ((p.dx - UkuranGrafik.tepi + UkuranGrafik.jarak / 2) / UkuranGrafik.langkah).floor().clamp(0, minggu - 1);
    final b = ((p.dy - atas - UkuranGrafik.tepi + UkuranGrafik.jarak / 2) / UkuranGrafik.langkah).floor();
    if (b < 0 || b > 6) return null;
    final h = geserHari(_awal, k * 7 + b);
    return h.compareTo(data.kini) > 0 ? null : h;
  }

  @override
  void paint(Canvas canvas, Size size) {
    final cat = Paint(), garis = Paint()..style = PaintingStyle.stroke..strokeWidth = 1.5;
    for (final (h, r) in _semua) {
      canvas.drawRRect(RRect.fromRectAndRadius(r, UkuranGrafik.sudut), cat..color = warnaTingkat(w, data.tingkat(h, ukuran)));
      if (h == pilih || h == data.kini) canvas.drawRRect(RRect.fromRectAndRadius(r.inflate(1), const Radius.circular(4)), garis..color = h == pilih ? w.teks : w.tautan);
    }
    // Nama bulan di atas minggu pertama yang dimulai di bulan itu, selama tidak menabrak yang sebelumnya.
    var sampai = 0.0;
    for (var k = 0; k < minggu; k++) {
      final h = geserHari(_awal, k * 7), bulan = h.substring(0, 7);
      final baru = k == 0 ? geserHari(h, 14).startsWith(bulan) : !geserHari(h, -7).startsWith(bulan);
      if (!baru) continue;
      final p = TextPainter(text: TextSpan(text: t.bulanPendek(uraiHari(h).month), style: gaya), textDirection: TextDirection.ltr, textScaler: skala)..layout();
      final x = UkuranGrafik.tepi + k * UkuranGrafik.langkah;
      if (x >= sampai && x + p.width <= size.width + 1) {
        p.paint(canvas, Offset(x, 0));
        sampai = x + p.width + 6;
      }
      p.dispose();
    }
  }

  @override
  SemanticsBuilderCallback? get semanticsBuilder => onPilih == null
      ? null
      : (_) => [
            for (final (h, r) in _semua)
              CustomPainterSemantics(
                rect: r,
                properties: SemanticsProperties(label: t.aHari(h, data.hari[h]?.nilai(ukuran) ?? 0, ukuran), button: true, selected: h == pilih, textDirection: TextDirection.ltr, onTap: () => onPilih!(h)),
              ),
          ];

  @override
  bool shouldRepaint(_Kotak l) => l.data != data || l.ukuran != ukuran || l.minggu != minggu || l.pilih != pilih || l.w != w || l.t != t || l.atas != atas;
  @override
  bool shouldRebuildSemantics(_Kotak l) => shouldRepaint(l);
}

/// `Sedikit ▢ ▢ ■ ■ ■ Banyak`.
class ArtiWarna extends StatelessWidget {
  const ArtiWarna({super.key});
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return ExcludeSemantics(
      child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
        Flexible(child: Text(t.sedikit, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup))),
        const SizedBox(width: 7),
        for (var i = 0; i < 5; i++) Padding(padding: const EdgeInsets.only(right: UkuranGrafik.jarak), child: SizedBox.square(dimension: UkuranGrafik.kotak, child: DecoratedBox(decoration: BoxDecoration(color: warnaTingkat(w, i), borderRadius: const BorderRadius.all(UkuranGrafik.sudut))))),
        const SizedBox(width: 4),
        Flexible(child: Text(t.banyak, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup))),
      ]),
    );
  }
}
