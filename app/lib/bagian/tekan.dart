/// Sentuhan: mengecil sedikit saat ditekan, dan terbaca sebagai tombol oleh pembaca layar.
library;

import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

class Tekan extends StatefulWidget {
  const Tekan({super.key, required this.onTap, required this.child, this.onLongPress, this.label, this.petunjuk, this.terpilih, this.nyala, this.sentuh = Size.zero, this.tombol = true, this.skala = .97});
  final VoidCallback? onTap, onLongPress;
  final Widget child;
  final String? label, petunjuk;
  final bool? terpilih;

  /// Untuk baris bersakelar: dibacakan pembaca layar sebagai nyala atau mati.
  final bool? nyala;
  final bool tombol;
  final double skala;

  /// Ukuran sentuh paling kecil. Gambarnya tetap sebesar isinya, di tengah.
  final Size sentuh;

  @override
  State<Tekan> createState() => _TekanState();
}

class _TekanState extends State<Tekan> {
  bool _tekan = false;
  void _ubah(bool x) {
    if (_tekan != x) setState(() => _tekan = x);
  }

  @override
  Widget build(BuildContext context) {
    final aktif = widget.onTap != null || widget.onLongPress != null;
    return Semantics(
      button: widget.tombol,
      enabled: aktif,
      label: widget.label,
      hint: widget.petunjuk,
      selected: widget.terpilih,
      toggled: widget.nyala,
      container: true,
      onTap: widget.onTap,
      onLongPress: widget.onLongPress,
      excludeSemantics: widget.label != null,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        onTapDown: aktif ? (_) => _ubah(true) : null,
        onTapUp: aktif ? (_) => _ubah(false) : null,
        onTapCancel: aktif ? () => _ubah(false) : null,
        onTap: widget.onTap,
        onLongPress: widget.onLongPress == null
            ? null
            : () {
                _ubah(false);
                widget.onLongPress!();
              },
        child: ConstrainedBox(
          constraints: BoxConstraints(minWidth: widget.sentuh.width, minHeight: widget.sentuh.height),
          child: AnimatedScale(
            scale: _tekan && !context.diam ? widget.skala : 1,
            duration: Gerak.tekan,
            curve: Curves.easeOut,
            child: widget.sentuh == Size.zero ? widget.child : Center(widthFactor: 1, heightFactor: 1, child: widget.child),
          ),
        ),
      ),
    );
  }
}
