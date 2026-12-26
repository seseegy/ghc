/// Panel yang ikut jari ke bawah. Dilepas cukup jauh atau cukup cepat berarti ditutup, selain itu kembali ke tempatnya.
/// Menutup dengan cara ini sama dengan membatalkan: tidak pernah memilih atau menyetujui apa pun.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/gestures.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

class GeserTurun extends StatefulWidget {
  const GeserTurun({super.key, required this.onTurun, this.posisi, required this.child});

  /// Null kalau sekarang tidak bisa digeser. Benar kalau panelnya memang pergi, jadi tidak perlu dikembalikan.
  final FutureOr<bool> Function()? onTurun;

  /// Jaraknya dari tempat semula, untuk yang harus ikut bergerak.
  final ValueNotifier<double>? posisi;
  final Widget child;

  @override
  State<GeserTurun> createState() => _GeserTurunState();
}

class _GeserTurunState extends State<GeserTurun> with SingleTickerProviderStateMixin {
  late final _c = AnimationController.unbounded(vsync: this)..addListener(() => widget.posisi?.value = turun);

  /// Isi yang bisa digulir hanya ikut menarik panelnya kalau jarinya mulai saat isinya sudah di paling atas. Menggulir
  /// cepat ke atas jadi tidak menutup panel tanpa sengaja.
  bool _dariAtas = false, _pergi = false;

  double get turun => max(0, _c.value);
  bool get aktif => widget.onTurun != null && !_pergi;

  @override
  void didUpdateWidget(GeserTurun lama) {
    super.didUpdateWidget(lama);
    if (widget.onTurun == null && lama.onTurun != null && !_pergi) _kembali(0);
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void geser(double d) => _c.value = max(0, turun + d);

  Future<void> lepas(double laju) async {
    if (!aktif || turun == 0) return;
    final tinggi = context.size?.height ?? 0;
    final jauh = turun > max(56, min(tinggi * .35, 160)) && laju > -200, cepat = laju > 700 && turun > 8;
    if (!jauh && !cepat) return _kembali(laju);
    _pergi = true;
    final pergi = await widget.onTurun!();
    if (!mounted || pergi) return;
    _pergi = false;
    _kembali(0);
  }

  void _kembali(double laju) {
    if (turun == 0) return;
    if (context.diam) {
      _c.value = 0;
      return;
    }
    unawaited(_c.animateWith(SpringSimulation(SpringDescription.withDampingRatio(mass: 1, stiffness: 700, ratio: 1), turun, 0, min(0, laju), snapToEnd: true, tolerance: const Tolerance(distance: .5, velocity: 20))));
  }

  bool _gulir(ScrollNotification n) {
    if (n.metrics.axis != Axis.vertical) return false;
    if (n is ScrollStartNotification && n.dragDetails != null) {
      _dariAtas = n.metrics.pixels <= n.metrics.minScrollExtent + .5;
      if (aktif) _c.stop();
    } else if (n is ScrollEndNotification && _dariAtas) {
      _dariAtas = false;
      unawaited(lepas(n.dragDetails?.primaryVelocity ?? 0));
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final gulir = ScrollConfiguration.of(context);
    return AnimatedBuilder(
      animation: _c,
      builder: (context, anak) => Transform.translate(offset: Offset(0, turun), child: anak),
      child: RawGestureDetector(
        gestures: {
          if (aktif)
            _TarikSatuJari: GestureRecognizerFactoryWithHandlers<_TarikSatuJari>(
              () => _TarikSatuJari(debugOwner: this),
              (r) => r
                ..onStart = ((_) => _c.stop())
                ..onUpdate = ((d) => aktif ? geser(d.delta.dy) : null)
                ..onEnd = ((d) => unawaited(lepas(d.primaryVelocity ?? 0)))
                ..onCancel = (() => unawaited(lepas(0))),
            ),
        },
        child: NotificationListener<ScrollNotification>(
          onNotification: _gulir,
          child: ScrollConfiguration(
            behavior: gulir.copyWith(physics: _FisikaGeser(this, parent: gulir.getScrollPhysics(context))),
            child: widget.child,
          ),
        ),
      ),
    );
  }
}

/// Dua jari berarti memperbesar gambar, bukan menarik panel.
class _TarikSatuJari extends VerticalDragGestureRecognizer {
  _TarikSatuJari({super.debugOwner});
  final _jari = <int>{};

  @override
  void addAllowedPointer(PointerDownEvent event) {
    super.addAllowedPointer(event);
    _jari.add(event.pointer);
    if (_jari.length > 1) resolve(GestureDisposition.rejected);
  }

  @override
  void didStopTrackingLastPointer(int pointer) {
    _jari.clear();
    super.didStopTrackingLastPointer(pointer);
  }
}

/// Di paling atas, tarikan ke bawah menggerakkan panelnya. Selama panelnya turun, tarikan ke atas mengembalikannya dulu
/// sebelum isinya bergulir.
class _FisikaGeser extends ScrollPhysics {
  const _FisikaGeser(this.g, {super.parent});
  final _GeserTurunState g;

  @override
  _FisikaGeser applyTo(ScrollPhysics? ancestor) => _FisikaGeser(g, parent: buildParent(ancestor));

  @override
  double applyPhysicsToUserOffset(ScrollMetrics position, double offset) {
    if (position.axis != Axis.vertical || !g.aktif || !g._dariAtas) return super.applyPhysicsToUserOffset(position, offset);
    if (offset < 0 && g.turun > 0) {
      final pakai = max(offset, -g.turun);
      g.geser(pakai);
      offset -= pakai;
    } else if (offset > 0) {
      final sisa = max(0.0, position.pixels - position.minScrollExtent), lebih = max(0.0, offset - sisa);
      if (lebih > 0) g.geser(lebih);
      offset -= lebih;
    }
    return offset == 0 ? 0 : super.applyPhysicsToUserOffset(position, offset);
  }

  @override
  Simulation? createBallisticSimulation(ScrollMetrics position, double velocity) =>
      position.axis == Axis.vertical && g._dariAtas && g.turun > 0 ? null : super.createBallisticSimulation(position, velocity);
}
