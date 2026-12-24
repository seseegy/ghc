/// Barang di chat yang berpindah tempat meluncur dari letak lamanya, bukan melompat. Yang bergerak hanya posisinya:
/// tata letaknya langsung di keadaan akhir, jadi tidak ada data yang menunggu gerak.
library;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';
import 'rel.dart';

class Luncuran extends ChangeNotifier {
  Luncuran(TickerProvider vsync) {
    _jam = AnimationController(vsync: vsync, duration: Gerak.lipat)..addListener(_detak);
  }
  late final AnimationController _jam;
  final _ada = <_RenderLuncur>{};
  bool _hitung = false, _lipat = false;

  double get _sisa => _jam.isAnimating ? 1 - Gerak.geser.transform(_jam.value) : 0;

  void _detak() {
    for (final r in _ada) {
      if (r._dari != 0 || r._celah != 0 || r._baru) r.markNeedsPaint();
    }
  }

  /// Dipanggil tepat sebelum isinya berganti: letak yang sekarang terlihat dicatat.
  /// Dengan [lipat], yang baru menunggu sampai yang hilang selesai memudar.
  void catat({bool lipat = false}) {
    final layar = _layar();
    if (layar == null) return;
    for (final r in _ada) {
      r._dulu = r._letak(layar) + r._dari * _sisa;
    }
    _hitung = true;
    _lipat = lipat;
    _jam.forward(from: 0);
    for (final r in _ada) {
      r.markNeedsPaint();
    }
  }

  RenderObject? _layar() => _ada.isEmpty ? null : RenderAbstractViewport.maybeOf(_ada.first);

  /// Letak barang [kunci] yang terlihat, dari tepi atas daftar.
  Rect? tempat(String kunci) {
    final layar = _layar();
    if (layar == null) return null;
    for (final r in _ada) {
      if (r.kunci == kunci) return Rect.fromLTWH(0, r._letak(layar) + r._dari * _sisa, r.size.width, r.size.height);
    }
    return null;
  }

  /// Sekali per pergantian, pada gambar pertama setelah semua letak baru diketahui.
  void _siapkan() {
    if (!_hitung) return;
    _hitung = false;
    final layar = _layar();
    if (layar == null) return;
    final urut = [for (final r in _ada) (r, r._letak(layar))]..sort((a, b) => a.$2.compareTo(b.$2));
    final jauh = layar.paintBounds.height;
    double? sebelum;
    for (final (r, y) in urut) {
      // Yang baru ikut meluncur bersama barang di atasnya, jadi tampak keluar dari balik dok.
      var g = r._dulu == null ? (sebelum ?? 0) : r._dulu! - y;
      if (g.abs() > jauh) g = 0;
      r
        .._dari = g
        .._baru = _lipat && r._dulu == null
        .._celah = sebelum == null || g <= sebelum ? 0 : g - sebelum
        .._dulu = null;
      sebelum = g;
    }
  }

  @override
  void dispose() {
    _jam.dispose();
    super.dispose();
  }
}

class Luncur extends SingleChildRenderObjectWidget {
  const Luncur(this.kunci, this.luncuran, {super.key, required this.garis, super.child});
  final String kunci;
  final Luncuran luncuran;

  /// Garis rel di atas barang ini, untuk menutup celah selama tetangganya masih menjauh.
  final Garis garis;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderLuncur(kunci, luncuran, garis, context.w.garis);
  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) => (renderObject as _RenderLuncur)
    ..kunci = kunci
    ..garis = garis
    ..warna = context.w.garis;
}

class _RenderLuncur extends RenderProxyBox {
  _RenderLuncur(this.kunci, this.luncuran, this.garis, this.warna);
  String kunci;
  final Luncuran luncuran;
  Garis garis;
  Color warna;
  double _dari = 0, _celah = 0;
  bool _baru = false;
  double? _dulu;

  double _letak(RenderObject layar) => hasSize ? MatrixUtils.transformPoint(getTransformTo(layar), Offset.zero).dy : 0;

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    luncuran._ada.add(this);
  }

  @override
  void detach() {
    luncuran._ada.remove(this);
    super.detach();
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    luncuran._siapkan();
    final sisa = luncuran._sisa;
    if (sisa == 0) {
      _dari = _celah = 0;
      _baru = false;
    }
    if (_dari == 0 && _celah == 0 && !_baru) return super.paint(context, offset);
    final di = offset.translate(0, _dari * sisa);
    if (_celah > 0 && garis != Garis.tiada) {
      context.canvas.drawLine(
          di.translate(Letak.rel, -_celah * sisa),
          di.translate(Letak.rel, 0),
          Paint()
            ..color = warna
            ..strokeWidth = 2);
    }
    if (_baru) {
      final ms = luncuran._jam.value * Gerak.lipat.inMilliseconds;
      final x = ((ms - 90) / 140).clamp(0.0, 1.0);
      if (x < 1) {
        context.pushOpacity(di, (x * 255).round(), super.paint);
        return;
      }
    }
    super.paint(context, di);
  }
}
