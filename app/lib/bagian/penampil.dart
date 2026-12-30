/// Gambar sebesar layar: digeser ke gambar berikutnya, dicubit atau ditekan dua kali untuk memperbesar, dan ditarik turun
/// untuk menutup.
library;

import 'package:flutter/widgets.dart';

import 'geser_turun.dart';

class PenampilGambar extends StatefulWidget {
  const PenampilGambar({super.key, required this.jumlah, required this.gambar, this.awal = 0, this.saatKe});
  final int jumlah, awal;
  final Widget Function(BuildContext context, int i) gambar;

  /// Gambar yang sekarang terlihat.
  final ValueChanged<int>? saatKe;
  @override
  State<PenampilGambar> createState() => _PenampilGambarState();
}

class _PenampilGambarState extends State<PenampilGambar> {
  late final _halaman = PageController(initialPage: widget.awal);
  late int _ke = widget.awal;
  final _besar = TransformationController();
  bool _dibesarkan = false;
  Offset _titik = Offset.zero;

  @override
  void initState() {
    super.initState();
    _besar.addListener(() {
      final x = _besar.value.getMaxScaleOnAxis() > 1.01;
      if (x != _dibesarkan) setState(() => _dibesarkan = x);
    });
  }

  @override
  void dispose() {
    _halaman.dispose();
    _besar.dispose();
    super.dispose();
  }

  void _duaKali() => _besar.value = _dibesarkan ? Matrix4.identity() : (Matrix4.identity()..translateByDouble(-_titik.dx * 1.5, -_titik.dy * 1.5, 0, 1)..scaleByDouble(2.5, 2.5, 1, 1));

  @override
  Widget build(BuildContext context) => GeserTurun(
        // Yang sedang dibesarkan digeser untuk melihat bagian lainnya, bukan untuk ditutup.
        onTurun: _dibesarkan ? null : () async => !(ModalRoute.of(context)?.isCurrent ?? false) || await Navigator.of(context).maybePop(),
        child: PageView.builder(
          controller: _halaman,
          physics: _dibesarkan ? const NeverScrollableScrollPhysics() : null,
          itemCount: widget.jumlah,
          onPageChanged: (i) {
            _besar.value = Matrix4.identity();
            setState(() => _ke = i);
            widget.saatKe?.call(i);
          },
          itemBuilder: (context, i) => GestureDetector(
            onDoubleTapDown: (d) => _titik = d.localPosition,
            onDoubleTap: _duaKali,
            child: InteractiveViewer(
              transformationController: i == _ke ? _besar : null,
              maxScale: 8,
              child: Padding(padding: const EdgeInsets.all(8), child: SizedBox.expand(child: widget.gambar(context, i))),
            ),
          ),
        ),
      );
}
