/// Blok kode dan keluaran: warna ringan per baris, dan geser ke samping yang sama untuk semua potongan satu blok.
library;

import 'dart:math';

import 'package:flutter/physics.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

final _baik = RegExp(r'^\s*(?:✓|✔|√|ok\b|PASS\b|lulus\b|passed\b)', caseSensitive: false);
final _buruk = RegExp(r'^\s*(?:✗|✘|✖|×|not ok\b|FAIL|gagal\b|error\b|ERR!|npm ERR!|fatal:)', caseSensitive: false);

/// Keluaran perintah: hanya kata pertama yang diberi warna, dan hanya kalau artinya jelas.
TextSpan warnaiKeluaran(List<String> baris, Warna w, {bool akhirTerang = false, bool penuh = false}) => TextSpan(
      children: [
        for (var i = 0; i < baris.length; i++) ...[
          if (i > 0) const TextSpan(text: '\n'),
          ...switch ((_baik.firstMatch(baris[i]), _buruk.firstMatch(baris[i]))) {
            (Match _, _) when penuh => [TextSpan(text: baris[i], style: TextStyle(color: w.berhasil))],
            (_, Match _) when penuh => [TextSpan(text: baris[i], style: TextStyle(color: w.gagal))],
            (final Match m, _) => [TextSpan(text: m[0], style: TextStyle(color: w.berhasil)), TextSpan(text: baris[i].substring(m.end))],
            (_, final Match m) => [TextSpan(text: m[0], style: TextStyle(color: w.gagal)), TextSpan(text: baris[i].substring(m.end))],
            _ => [TextSpan(text: baris[i], style: akhirTerang && i == baris.length - 1 ? TextStyle(color: w.teks) : null)],
          },
        ],
      ],
      style: TextStyle(color: penuh ? w.teks : w.redup),
    );

/// Letak geser ke samping, dipakai bersama semua potongan dari satu blok.
class Samping extends ChangeNotifier {
  double _x = 0;
  double get x => _x;
  set x(double v) {
    if (v == _x) return;
    _x = v;
    notifyListeners();
  }
}

/// Isi yang lebih lebar dari tempatnya dan bisa digeser ke samping, tanpa gulir bersarang.
class GeserSamping extends StatefulWidget {
  const GeserSamping({super.key, required this.samping, required this.lebar, required this.child});
  final Samping samping;

  /// Lebar isi sebenarnya.
  final double lebar;
  final Widget child;
  @override
  State<GeserSamping> createState() => _GeserSampingState();
}

class _GeserSampingState extends State<GeserSamping> with SingleTickerProviderStateMixin {
  late final AnimationController _luncur;
  double _maks = 0;

  @override
  void initState() {
    super.initState();
    _luncur = AnimationController.unbounded(vsync: this)..addListener(() => widget.samping.x = _luncur.value.clamp(0, _maks));
  }

  @override
  void dispose() {
    _luncur.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, c) {
          _maks = max(0, widget.lebar - c.maxWidth);
          if (_maks < 1) return SizedBox(width: c.maxWidth, child: widget.child);
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onHorizontalDragDown: (_) => _luncur.stop(),
            onHorizontalDragUpdate: (d) => widget.samping.x = (widget.samping.x - d.delta.dx).clamp(0, _maks),
            onHorizontalDragEnd: (d) => _luncur.animateWith(ClampedSimulation(FrictionSimulation(.05, widget.samping.x, -d.velocity.pixelsPerSecond.dx), xMin: 0, xMax: _maks)),
            child: ClipRect(
              child: ListenableBuilder(
                listenable: widget.samping,
                child: _Selebar(lebar: widget.lebar, child: widget.child),
                builder: (_, anak) => Transform.translate(offset: Offset(-min(widget.samping.x, _maks), 0), child: anak),
              ),
            ),
          );
        },
      );
}

/// Memberi anaknya lebar penuh isi, sambil tetap seukuran tempatnya sendiri.
class _Selebar extends SingleChildRenderObjectWidget {
  const _Selebar({required this.lebar, super.child});
  final double lebar;
  @override
  RenderObject createRenderObject(BuildContext context) => _RenderSelebar(lebar);
  @override
  void updateRenderObject(BuildContext context, _RenderSelebar r) => r.lebar = lebar;
}

class _RenderSelebar extends RenderShiftedBox {
  _RenderSelebar(this._lebar) : super(null);
  double _lebar;
  set lebar(double v) {
    if (v == _lebar) return;
    _lebar = v;
    markNeedsLayout();
  }

  @override
  void performLayout() {
    // Tingginya diteruskan: daftar yang bergulir di dalamnya tidak bisa digambar di tinggi yang tidak terbatas.
    child!.layout(BoxConstraints(minWidth: _lebar, maxWidth: _lebar, minHeight: constraints.minHeight, maxHeight: constraints.maxHeight), parentUsesSize: true);
    size = constraints.constrain(Size(constraints.maxWidth, child!.size.height));
  }
}

/// Lebar satu huruf mono di ukuran [gaya], setelah huruf HP dibesarkan.
double lebarHuruf(TextStyle gaya, TextScaler s) => s.scale(gaya.fontSize!) * .6;
