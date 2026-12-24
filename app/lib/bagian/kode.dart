/// Blok kode dan keluaran: warna ringan per baris, dan geser ke samping yang sama untuk semua potongan satu blok.
library;

import 'dart:math';

import 'package:flutter/physics.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

const _kata = {
  'abstract', 'and', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'defer', 'delete', 'do', 'elif', 'else', 'end', 'enum', 'except', //
  'export', 'extends', 'false', 'final', 'finally', 'fn', 'for', 'from', 'func', 'function', 'go', 'if', 'impl', 'implements', 'import', 'in', 'instanceof', 'interface', 'is', 'lambda', //
  'let', 'match', 'mod', 'mut', 'new', 'nil', 'None', 'not', 'null', 'of', 'or', 'package', 'pass', 'private', 'protected', 'pub', 'public', 'raise', 'return', 'select', 'self', 'static', //
  'struct', 'super', 'switch', 'then', 'this', 'throw', 'trait', 'true', 'True', 'False', 'try', 'type', 'typeof', 'undefined', 'use', 'val', 'var', 'void', 'where', 'while', 'with', 'yield', //
  'fi', 'done', 'esac', 'local', 'echo', 'SELECT', 'FROM', 'WHERE', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'TABLE', 'JOIN', 'ON', 'AND', 'OR', 'NOT', 'NULL', 'ORDER', 'BY', 'GROUP', 'LIMIT', 'INTO', 'VALUES', 'SET',
};
const _pagarKomentar = {'py', 'python', 'sh', 'bash', 'shell', 'zsh', 'rb', 'ruby', 'yaml', 'yml', 'toml', 'dockerfile', 'makefile', 'ini', 'conf', 'env', 'console'};
const _polos = {'', 'text', 'txt', 'plain', 'md', 'markdown', 'output', 'log'};
final _token = RegExp(r'''("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\w.]*\b)|([A-Za-z_$][\w$]*)''');

/// Satu baris kode berwarna. Baris yang sangat panjang tidak diwarnai supaya tetap ringan.
TextSpan warnaiKode(String baris, String bahasa, Warna w, {Color? dasar}) {
  final polos = TextStyle(color: dasar ?? w.teks);
  if (bahasa == 'diff') {
    return TextSpan(text: baris, style: TextStyle(color: baris.startsWith('+') ? w.berhasil : (baris.startsWith('-') ? w.gagal : (baris.startsWith('@') ? w.tautan : w.redup))));
  }
  if (_polos.contains(bahasa) || baris.length > 400) return TextSpan(text: baris, style: polos);
  final tanda = _pagarKomentar.contains(bahasa) ? '#' : (bahasa == 'sql' || bahasa == 'lua' ? '--' : '//');
  final out = <TextSpan>[];
  var i = 0;
  void biasa(int sampai) {
    if (sampai <= i) return;
    final s = baris.substring(i, sampai);
    final k = s.indexOf(tanda);
    if (k >= 0 && (k == 0 && (i == 0 || baris[i - 1].trim().isEmpty) || k > 0 && s[k - 1].trim().isEmpty)) {
      if (k > 0) out.add(TextSpan(text: s.substring(0, k), style: polos));
      out.add(TextSpan(text: baris.substring(i + k), style: TextStyle(color: w.redup)));
      i = baris.length;
    } else {
      out.add(TextSpan(text: s, style: polos));
      i = sampai;
    }
  }

  if (tanda == '//' && (baris.trimLeft().startsWith('* ') || baris.trimLeft().startsWith('/*'))) return TextSpan(text: baris, style: TextStyle(color: w.redup));
  for (final m in _token.allMatches(baris)) {
    if (m.start < i) continue;
    biasa(m.start);
    if (i >= baris.length) break;
    final warna = m[1] != null ? w.berhasil : (m[2] != null ? w.inti : (_kata.contains(m[3]) ? w.kunci : null));
    if (warna == null) continue;
    // Di tema terang warna inti terlalu muda untuk dibaca, jadi angka memakai warna tautan.
    out.add(TextSpan(text: m[0], style: TextStyle(color: warna == w.inti && !w.gelap ? w.tautan : warna)));
    i = m.end;
  }
  biasa(baris.length);
  return TextSpan(children: out, style: polos);
}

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
