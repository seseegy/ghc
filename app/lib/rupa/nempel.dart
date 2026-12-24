/// Nempel duduk di ujung rel dan menunjukkan sambungan. Digambar langsung dari pikselnya.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import 'nempel_data.dart';
import 'rupa.dart';

enum SikapNempel { tenang, bekerja, bertanya, putus }

const _malam = {
  '1': 0xFF3E7BFF, '2': 0xFF4C76FF, '3': 0xFF5A72FF, '4': 0xFF686DFF, '5': 0xFF7867FF, '6': 0xFF8B5EFF, '7': 0xFF9E56FF, '8': 0xFFB14DFF, //
  'T': 0xFFE4EAFF, 'G': 0xFF9FE8FF, 'W': 0xFFFFFFFF, 'P': 0xFF17123A, 'F': 0xFF4B3BB8, 'c': 0xFFF0C2FF, 'S': 0xFFA9B8FF, 'Z': 0xFFFFFFFF,
};
const _siang = {
  '1': 0xFF2F63E6, '2': 0xFF3C5DE2, '3': 0xFF4858DE, '4': 0xFF5552DA, '5': 0xFF624AD7, '6': 0xFF7141D5, '7': 0xFF7F38D2, '8': 0xFF8E2FD0, //
  'T': 0xFFA9B6F2, 'G': 0xFF73D9FA, 'W': 0xFFFFFFFF, 'P': 0xFF17123A, 'F': 0xFF2F2385, 'c': 0xFFD65BE0, 'S': 0xFF8E9CFF, 'Z': 0xFFE08A00,
};

/// Badan sama di semua sikap yang duduk; hanya mata, mulut, dan kutubnya yang berganti.
const _duduk = ['..............', '..............', '..............', '..TTT....TTT..', '..TTT....TTT..', '..223....567..', '..2234455667..'];
const _kedip = [..._duduk, '..2234455667..', '..2PP4455PP7..', '..3344PP6778..', '...44556677...', '...FF...FF....'];
const _tanya = [..._duduk, '..2WW4455WW7..', '..2WP4556PW7..', '..3344556778..', '...44556677...', '...FF...FF....'];
const _tidur = [..._duduk, '..2234455667..', '..2PP4455PP7..', '..3344556778..', '...44556677...', '...FF...FF....'];
final List<String> _tenang = [..._duduk, ...gambarNempel[0].skip(7)];

/// Data masuk di antara kutub, dari urutan gerak Nempel di terminal.
const _kerja = [2, 3, 4, 5, 15, 16, 17, 18];
const _gantiKerja = Duration(milliseconds: 130);

class Nempel extends StatefulWidget {
  const Nempel({super.key, required this.sikap, this.besar = false});
  final SikapNempel sikap;
  final bool besar;

  Size get ukuran => besar ? const Size(168, 144) : const Size(56, 48);

  @override
  State<Nempel> createState() => _NempelState();
}

class _NempelState extends State<Nempel> with SingleTickerProviderStateMixin {
  late final _lompat = AnimationController(vsync: this);
  late double _tidurnya = widget.sikap == SikapNempel.putus ? 1 : 0;
  double _tinggi = 0;
  bool _keTidur = false;
  int _gambar = 0;
  bool _berkedip = false;
  Timer? _jam;
  final _acak = Random();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _putar();
  }

  @override
  void didUpdateWidget(Nempel lama) {
    super.didUpdateWidget(lama);
    if (lama.sikap == widget.sikap) return;
    final (dari, ke) = (lama.sikap, widget.sikap);
    _tidurnya = dari == SikapNempel.putus ? 1 : 0;
    _keTidur = ke == SikapNempel.putus;
    _tinggi = switch ((dari, ke)) {
      (_, SikapNempel.putus) => 0,
      (SikapNempel.putus, _) => 10,
      (_, SikapNempel.bertanya) => 7,
      (SikapNempel.bekerja, SikapNempel.tenang) => 12,
      _ => 5,
    };
    if (Rupa.baca(context).diam) {
      _lompat.value = 1;
      _tidurnya = _keTidur ? 1 : 0;
    } else {
      _lompat
        ..duration = Duration(milliseconds: _keTidur ? 180 : 260)
        ..forward(from: 0);
    }
    _putar();
  }

  void _putar() {
    _jam?.cancel();
    _berkedip = false;
    if (context.diam) return;
    if (widget.sikap == SikapNempel.bekerja) {
      _jam = Timer.periodic(_gantiKerja, (_) => setState(() => _gambar++));
    } else if (widget.sikap == SikapNempel.tenang) {
      _jam = Timer(Duration(milliseconds: 4000 + _acak.nextInt(3000)), () {
        setState(() => _berkedip = true);
        _jam = Timer(const Duration(milliseconds: 140), () {
          setState(() => _berkedip = false);
          _putar();
        });
      });
    }
  }

  @override
  void dispose() {
    _jam?.cancel();
    _lompat.dispose();
    super.dispose();
  }

  List<String> get _piksel => switch (widget.sikap) {
        SikapNempel.tenang => _berkedip ? _kedip : _tenang,
        SikapNempel.bekerja => gambarNempel[_kerja[_gambar % _kerja.length]],
        SikapNempel.bertanya => _tanya,
        SikapNempel.putus => _tidur,
      };

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return ExcludeSemantics(
      child: RepaintBoundary(
        child: AnimatedBuilder(
          animation: _lompat,
          builder: (_, _) {
            final t = _lompat.isAnimating ? Curves.easeOut.transform(_lompat.value) : 1.0;
            final padam = !_lompat.isAnimating ? (widget.sikap == SikapNempel.putus ? 1.0 : 0.0) : (_keTidur ? _tidurnya + (1 - _tidurnya) * t : _tidurnya * (1 - t));
            final naik = _lompat.isAnimating ? sin(pi * _lompat.value) * _tinggi : 0.0;
            return CustomPaint(size: widget.ukuran, painter: _PelukisNempel(_piksel, w.gelap, widget.sikap == SikapNempel.bertanya ? w.tanya : null, padam, naik * (widget.besar ? 2 : 1)));
          },
        ),
      ),
    );
  }
}

class _PelukisNempel extends CustomPainter {
  const _PelukisNempel(this.piksel, this.gelap, this.kutub, this.padam, this.naik);
  final List<String> piksel;
  final bool gelap;
  final Color? kutub;
  final double padam, naik;

  static Color _abu(String k, bool gelap) => switch (k) {
        'P' => gelap ? const Color(0xFF17123A) : const Color(0xFF5A5380),
        'T' || 'G' || 'c' || 'Z' || 'F' => gelap ? const Color(0xFF3F3A60) : const Color(0xFFC3BCDD),
        _ => gelap ? const Color(0xFF57517C) : const Color(0xFFA49CC6),
      };

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 14;
    final warna = gelap ? _malam : _siang;
    canvas.save();
    // Badan memendek 14% saat tidur, kakinya tetap menapak.
    final tegak = 1 - .14 * padam;
    canvas.translate(0, size.height * (1 - tegak) - naik);
    canvas.scale(1, tegak);
    final p = Paint()..isAntiAlias = tegak != 1 || naik != 0;
    for (var y = 0; y < piksel.length; y++) {
      final baris = piksel[y];
      for (var x = 0; x < baris.length;) {
        final k = baris[x];
        var n = 1;
        while (x + n < baris.length && baris[x + n] == k) {
          n++;
        }
        if (k != '.') {
          final asli = k == 'T' && kutub != null ? kutub! : Color(warna[k]!);
          p.color = padam == 0 ? asli : Color.lerp(asli, _abu(k, gelap), padam)!;
          // Sedikit bertumpuk supaya tidak ada celah di layar yang kerapatannya tidak bulat.
          canvas.drawRect(Rect.fromLTWH(x * s, y * s, n * s + .6, s + .6), p);
        }
        x += n;
      }
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_PelukisNempel l) => l.piksel != piksel || l.gelap != gelap || l.kutub != kutub || l.padam != padam || l.naik != naik;
}
