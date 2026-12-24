/// Isi pikiran di jendela tiga baris yang terus bergulir. Sebagian model mengirim seluruh pikirannya dalam sekejap; isinya
/// tetap digulirkan sampai habis, lalu jendelanya menutup dan tinggal baris lamanya.
library;

import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../keadaan/susunan.dart';
import '../rupa/rupa.dart';

class JendelaPikiran extends StatefulWidget {
  const JendelaPikiran(this.g, this.teks, {super.key, required this.jalan});
  final Gulungan g;
  final String teks;

  /// Modelnya masih berpikir.
  final bool jalan;
  @override
  State<JendelaPikiran> createState() => _JendelaPikiranState();
}

class _JendelaPikiranState extends State<JendelaPikiran> with SingleTickerProviderStateMixin {
  static const _baris = 3;

  /// Huruf per detik, paling lama sekian detik setelah modelnya selesai, lalu jeda supaya baris terakhir sempat dibaca.
  static const _laju = 260.0, _palingLama = 4.0, _jeda = .7;
  late final Ticker _detak = createTicker(_maju);
  final _geser = _Geser();
  Duration _lalu = Duration.zero;
  double _sejakGanti = 0;
  Gulungan get g => widget.g;

  @override
  void initState() {
    super.initState();
    _siap();
  }

  @override
  void didUpdateWidget(JendelaPikiran lama) {
    super.didUpdateWidget(lama);
    _siap();
  }

  void _siap() {
    if (!widget.jalan && g.sisa == null) g.sisa = min(_palingLama, max(0, widget.teks.length - g.tampak) / _laju);
    if (g.selesai || _detak.isActive || (widget.jalan && g.tampak >= widget.teks.length)) return;
    _lalu = Duration.zero;
    _detak.start();
  }

  void _maju(Duration kini) {
    final dt = (kini - _lalu).inMicroseconds / 1e6;
    _lalu = kini;
    final n = widget.teks.length, kurang = n - g.tampak;
    final sisa = g.sisa;
    if (Rupa.baca(context).diam || (sisa != null && sisa <= dt)) {
      g.tampak = n.toDouble();
    } else if (kurang > 0) {
      g.tampak = min(n.toDouble(), g.tampak + dt * (sisa == null ? max(_laju, kurang) : kurang / sisa));
    }
    if (sisa != null) {
      g.sisa = sisa - dt;
      if (g.sisa! < -_jeda) g.selesai = true;
    }
    _geser.maju(dt);
    _sejakGanti += dt;
    if (_sejakGanti >= .03 || g.tampak >= n || g.selesai) {
      _sejakGanti = 0;
      setState(() {});
    }
    if (g.selesai || (g.sisa == null && g.tampak >= n && _geser.nilai == 0)) _detak.stop();
  }

  @override
  void dispose() {
    _detak.dispose();
    _geser.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final n = min(widget.teks.length, g.tampak.ceil());
    // Yang sudah jauh tergulir tidak ikut disusun.
    var dari = n > 1800 ? ((n - 900) ~/ 900) * 900 : 0;
    if (dari > 0) dari = widget.teks.lastIndexOf(RegExp(r'\s'), dari) + 1;
    var isi = widget.teks.substring(dari, n);
    if (isi.isNotEmpty && (isi.codeUnitAt(isi.length - 1) & 0xFC00) == 0xD800) isi = isi.substring(0, isi.length - 1);
    final gaya = Huruf.kecil.w(w.redup);
    final satu = MediaQuery.textScalerOf(context).scale(gaya.fontSize!) * (gaya.height ?? 1.2);
    return AnimatedSize(
      duration: context.lama(Gerak.biasa),
      curve: Gerak.geser,
      alignment: Alignment.topLeft,
      child: g.selesai
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.only(top: 4),
              child: RepaintBoundary(child: _Jendela(geser: _geser, diam: context.diam, tetap: widget.jalan ? satu * _baris : 0, paling: satu * _baris, child: Text(isi, style: gaya))),
            ),
    );
  }
}

/// Sisa perjalanan baris yang baru muncul, dalam titik.
class _Geser extends ChangeNotifier {
  double nilai = 0;
  void tambah(double x, double paling) => nilai = min(nilai + x, paling);
  void maju(double dt) {
    if (nilai == 0) return;
    nilai *= exp(-dt / .09);
    if (nilai < .3) nilai = 0;
    notifyListeners();
  }
}

class _Jendela extends SingleChildRenderObjectWidget {
  const _Jendela({required this.geser, required this.diam, required this.tetap, required this.paling, required super.child});
  final _Geser geser;
  final bool diam;
  final double tetap, paling;
  @override
  RenderObject createRenderObject(BuildContext context) => _RenderJendela(geser, diam, tetap, paling);
  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) => (renderObject as _RenderJendela).atur(diam, tetap, paling);
}

class _RenderJendela extends RenderProxyBox {
  _RenderJendela(this._geser, this._diam, this._tetap, this._paling);
  final _Geser _geser;
  bool _diam;
  double _tetap, _paling;
  double? _tinggi;

  void atur(bool diam, double tetap, double paling) {
    if (_diam == diam && _tetap == tetap && _paling == paling) return;
    _diam = diam;
    _tetap = tetap;
    _paling = paling;
    markNeedsLayout();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _geser.addListener(markNeedsPaint);
  }

  @override
  void detach() {
    _geser.removeListener(markNeedsPaint);
    super.detach();
  }

  @override
  double computeMinIntrinsicHeight(double width) => max(_tetap, min(_paling, super.computeMinIntrinsicHeight(width)));
  @override
  double computeMaxIntrinsicHeight(double width) => max(_tetap, min(_paling, super.computeMaxIntrinsicHeight(width)));

  @override
  void performLayout() {
    child!.layout(BoxConstraints(minWidth: constraints.maxWidth, maxWidth: constraints.maxWidth), parentUsesSize: true);
    final h = child!.size.height;
    final lama = _tinggi;
    // Hanya baris yang benar-benar menggulung isinya yang digerakkan.
    if (lama != null && h > lama && h > _paling && !_diam) _geser.tambah(h - max(lama, _paling), _paling);
    _tinggi = h;
    size = constraints.constrain(Size(constraints.maxWidth, max(_tetap, min(_paling, h))));
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) => false;

  @override
  void paint(PaintingContext context, Offset offset) {
    final y = min(0.0, size.height - child!.size.height) + _geser.nilai;
    context.pushClipRect(needsCompositing, offset, Offset.zero & size, (c, o) => c.paintChild(child!, o + Offset(0, y)));
  }
}
