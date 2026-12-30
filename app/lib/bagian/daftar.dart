/// Isi chat yang digulir. Digambar dari bawah, dan hanya yang terlihat yang dibuat.
///
/// Semua barang dibagi di satu jangkar: yang lebih lama tumbuh ke atas, yang lebih baru tumbuh ke bawah. Karena itu
/// tulisan yang mengalir, langkah yang tiba, dan lipatan yang dibuka tidak pernah menggeser yang sedang dibaca.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/susunan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kerangka.dart';
import 'luncur.dart';
import 'rel.dart';
import 'tekan.dart';

typedef PembuatBarang = Widget Function(Barang b, Barang? sebelum, Barang? sesudah, bool baru);

class DaftarChat extends StatefulWidget {
  const DaftarChat({super.key, required this.tetap, required this.hidup, required this.gambar, this.saatAtas, this.kepala, this.garisBawah = Garis.biasa});
  final List<Barang> tetap, hidup;
  final PembuatBarang gambar;

  /// Dipanggil saat hampir sampai ke yang paling lama.
  final VoidCallback? saatAtas;

  /// Di atas barang yang paling lama.
  final Widget? kepala;

  /// Garis rel dari barang terakhir sampai ke dok.
  final Garis garisBawah;

  @override
  State<DaftarChat> createState() => DaftarChatState();
}

class DaftarChatState extends State<DaftarChat> with TickerProviderStateMixin {
  late final _luncuran = Luncuran(this);
  final _pergi = <(Widget, Rect, double)>[];
  Timer? _pergiJam;
  final _gulir = _Pengendali();
  late final _susul = _Susul(this);
  final _kunciB = GlobalKey(), _kunciAtas = GlobalKey();
  _Semua _semua = const _Semua([], []);
  Map<String, int> _letakTetap = const {};
  int _jangkar = -1;
  final _pernah = <String>{};
  final _baru = <String>{};
  final _lahir = <String, Duration>{};
  Timer? _tua;
  final _jadi = <String, (Barang, Barang?, Barang?, bool, Widget)>{};
  final jauh = ValueNotifier(false);

  bool get ikut => _gulir.ikut;

  @override
  void initState() {
    super.initState();
    _gulir
      ..tinggiLama = _tinggiLama
      ..saatTumbuh = _susul.tambah
      ..saatIkut = _digulir
      ..addListener(_digulir);
    _susun(awal: true);
  }

  @override
  void didUpdateWidget(DaftarChat lama) {
    super.didUpdateWidget(lama);
    if (!identical(lama.tetap, widget.tetap) || !identical(lama.hidup, widget.hidup)) {
      if (!Rupa.baca(context).diam && _tuju == null) _gerakkan(lama);
      _susun();
      _keTujuan();
    }
    if (lama.gambar != widget.gambar) _jadi.clear();
  }

  static bool _tulisan(Barang b) => b is BarangBlok || b is BarangKode;

  /// Tulisan yang mengalir tidak digerakkan. Yang lain meluncur ke tempat barunya, dan yang hilang memudar di tempatnya.
  void _gerakkan(DaftarChat lama) {
    final samaTetap = identical(lama.tetap, widget.tetap);
    final kini = {for (final b in widget.hidup) b.kunci, if (!samaTetap) for (final b in widget.tetap) b.kunci};
    final dulu = {for (final b in lama.hidup) b.kunci, if (!samaTetap) for (final b in lama.tetap) b.kunci};
    final masuk = [...widget.hidup, if (!samaTetap) ...widget.tetap.skip(max(0, widget.tetap.length - 40))].any((b) => !_tulisan(b) && !dulu.contains(b.kunci));
    final hilang = dulu.difference(kini);
    if (!masuk && hilang.isEmpty) {
      if (samaTetap && _gulir.ikut) _susul.tumbuh = true;
      return;
    }
    if (hilang.isNotEmpty) {
      _pergi.clear();
      for (var i = 0; i < _semua.length; i++) {
        final b = _semua[i];
        if (!hilang.contains(b.kunci) || _tulisan(b)) continue;
        final di = _luncuran.tempat(b.kunci);
        if (di == null) continue;
        final atas = _pergi.isEmpty ? di.top : _pergi.first.$2.top;
        _pergi.add((widget.gambar(b, i > 0 ? _semua[i - 1] : null, i + 1 < _semua.length ? _semua[i + 1] : null, false), di, (di.top - atas) * .6));
      }
      _pergiJam?.cancel();
      _pergiJam = Timer(Gerak.biasa, () => setState(_pergi.clear));
    }
    _luncuran.catat(lipat: _pergi.isNotEmpty);
  }

  void _susun({bool awal = false}) {
    final dulu = _semua, kunciDulu = _jangkar >= 0 && _jangkar < dulu.length ? dulu[_jangkar].kunci : null;
    final kini = _semua = _Semua(widget.tetap, widget.hidup);
    final pertama = _pernah.isEmpty;
    void kenali(List<Barang> x) {
      for (final b in x) {
        if (_pernah.add(b.kunci) && !awal && !pertama) {
          _baru.add(b.kunci);
          _lahir[b.kunci] = Lahir.kini;
        }
      }
    }

    // Selama tulisan mengalir hanya bagian hidupnya yang berganti, jadi riwayatnya tidak dijalani lagi.
    if (awal || !identical(dulu.tetap, kini.tetap)) {
      _letakTetap = {for (final (i, b) in kini.tetap.indexed) b.kunci: i};
      kenali(kini.tetap);
      _jadi.removeWhere((k, _) => !_letakTetap.containsKey(k) && !kini.hidup.any((b) => b.kunci == k));
    }
    kenali(kini.hidup);
    if (_baru.isNotEmpty) {
      _tua ??= Timer(const Duration(milliseconds: 600), () {
        _tua = null;
        _baru.clear();
      });
    }
    if (_gulir.ikut || kunciDulu == null) {
      _jangkar = widget.tetap.length - 1;
    } else {
      // Jangkarnya bisa hilang, misalnya ikut terlipat. Pakai yang terdekat di atasnya yang masih ada.
      var i = _jangkar;
      int? j;
      while (i >= 0 && (j = _letak(dulu[i].kunci)) == null) {
        i--;
      }
      _jangkar = j ?? widget.tetap.length - 1;
    }
  }

  int? _letak(String kunci) {
    final i = _letakTetap[kunci];
    if (i != null) return i;
    final n = _semua.hidup.indexWhere((b) => b.kunci == kunci);
    return n < 0 ? null : _semua.tetap.length + n;
  }

  double _tinggiLama() {
    double t(GlobalKey k) => (k.currentContext?.findRenderObject() as RenderSliver?)?.geometry?.scrollExtent ?? 0;
    return t(_kunciB) + t(_kunciAtas);
  }

  void _digulir() {
    if (!_gulir.hasClients) return;
    final p = _gulir.position;
    jauh.value = !_gulir.ikut && p.pixels - p.minScrollExtent > 160;
    if (p.maxScrollExtent - p.pixels < 900) widget.saatAtas?.call();
  }

  /// Dipanggil tepat sebelum lipatan [kunci] dibuka atau ditutup, supaya kepalanya tetap di tempat.
  void tahanDi(String kunci) {
    final i = _letak(kunci);
    final kotak = _cari(kunci);
    final layar = context.findRenderObject() as RenderBox?;
    if (i == null || kotak == null || layar == null) return;
    final bawah = kotak.localToGlobal(Offset(0, kotak.size.height), ancestor: layar).dy;
    setState(() {
      _jangkar = i;
      _gulir
        ..ikut = false
        ..ke = -(layar.size.height - bawah);
    });
  }

  RenderBox? _cari(String kunci) {
    RenderBox? hasil;
    void jalan(Element e) {
      if (hasil != null) return;
      if (e.widget.key == ValueKey(kunci)) {
        hasil = e.findRenderObject() as RenderBox?;
      } else {
        e.visitChildren(jalan);
      }
    }

    context.visitChildElements(jalan);
    return hasil;
  }

  /// Baris di layar tempat bagian bawah pesan yang dituju diletakkan.
  static const _garisLompat = 150.0;

  /// Ke pesanmu yang terdekat di atas yang sedang dibaca. Tidak ada lagi: ke yang paling atas, sekaligus memuat yang lama.
  void kePesanLalu() {
    final layar = context.findRenderObject() as RenderBox?;
    if (layar == null || !_gulir.hasClients || _semua.isEmpty) return;
    var i = _semua.length;
    void jalan(Element e) {
      if (e.widget.key case ValueKey(value: final String k)) {
        final n = _letak(k), kotak = e.findRenderObject();
        if (n != null && kotak is RenderBox && kotak.hasSize) {
          if (n < i && kotak.localToGlobal(Offset(0, kotak.size.height), ancestor: layar).dy > _garisLompat - 10) i = n;
          return;
        }
      }
      e.visitChildren(jalan);
    }

    context.visitChildElements(jalan);
    do {
      i--;
    } while (i >= 0 && _semua[i] is! BarangPesan);
    setState(() {
      _jangkar = max(i, 0);
      _gulir
        ..ikut = false
        ..ke = _garisLompat - layar.size.height;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _digulir();
    });
  }

  /// Yang akan dituju begitu barangnya ada di daftar ini.
  String? _tuju;

  /// Meletakkan bagian bawah barang [kunci] sedikit di atas tengah layar. Selagi tertutup layar lain daftar ini tidak dibangun
  /// ulang, jadi riwayat yang baru dimuat bisa belum dikenalnya; tujuannya lalu menunggu sampai daftarnya menyusul.
  void keBarang(String kunci) {
    _tuju = kunci;
    setState(_keTujuan);
  }

  void _keTujuan() {
    final kunci = _tuju, i = kunci == null ? null : _letak(kunci), layar = context.findRenderObject() as RenderBox?;
    if (i == null || layar == null || !layar.hasSize || !_gulir.hasClients) return;
    _tuju = null;
    _jangkar = i;
    _gulir
      ..ikut = false
      ..ke = -layar.size.height * .6;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _digulir();
    });
  }

  void keBawah() {
    final p = _gulir.position;
    if (!context.diam && p.pixels - p.minScrollExtent < 1500) {
      unawaited(p.animateTo(p.minScrollExtent, duration: Gerak.dok, curve: Gerak.geser).then((_) {
        if (mounted) _ikutLagi();
      }));
    } else {
      _ikutLagi();
    }
  }

  void _ikutLagi() => setState(() {
        _gulir.ikut = true;
        _jangkar = widget.tetap.length - 1;
        jauh.value = false;
      });

  @override
  void dispose() {
    _tua?.cancel();
    _pergiJam?.cancel();
    _luncuran.dispose();
    _susul.dispose();
    _gulir.dispose();
    jauh.dispose();
    super.dispose();
  }

  Widget _satu(int i) {
    final b = _semua[i], a = i > 0 ? _semua[i - 1] : null, z = i + 1 < _semua.length ? _semua[i + 1] : null;
    final baru = _baru.contains(b.kunci);
    final ada = _jadi[b.kunci];
    // Barang yang sama dengan tetangga yang sama tidak dibangun ulang.
    if (ada != null && identical(ada.$1, b) && identical(ada.$2, a) && identical(ada.$3, z)) return ada.$5;
    final w = Luncur(b.kunci, _luncuran,
        key: ValueKey(b.kunci), garis: a == null || a.lepas || b.lepas ? Garis.tiada : Garis.biasa, child: Lahir(_lahir[b.kunci] ?? Duration.zero, child: RepaintBoundary(child: widget.gambar(b, a, z, baru || (ada?.$4 ?? false)))));
    _jadi[b.kunci] = (b, a, z, baru || (ada?.$4 ?? false), w);
    return w;
  }

  @override
  Widget build(BuildContext context) {
    final j = _jangkar;
    int? cari(Key k, int Function(int) ubah) {
      final i = _letak((k as ValueKey<String>).value);
      if (i == null) return null;
      final n = ubah(i);
      return n < 0 ? null : n;
    }

    return ScrollConfiguration(
      behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false, overscroll: false),
      child: Stack(
        children: [
          Positioned.fill(
            child: _Menyusul(_susul, child: RepaintBoundary(child: CustomScrollView(
              controller: _gulir,
              reverse: true,
              center: _kunciB,
              scrollCacheExtent: const ScrollCacheExtent.pixels(400),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.manual,
              slivers: [
                SliverToBoxAdapter(
                  child: SizedBox(
                    height: Kerangka.balik + Kerangka.ruangNempel,
                    child: CustomPaint(painter: PelukisRel(atas: _semua.isEmpty || _semua.last.lepas ? Garis.tiada : widget.garisBawah, bawah: _semua.isEmpty || _semua.last.lepas ? Garis.tiada : widget.garisBawah, pusat: 0, celah: 0, w: context.w)),
                  ),
                ),
                SliverList(
                  delegate: SliverChildBuilderDelegate((_, i) => _satu(j + 1 + i), childCount: _semua.length - j - 1, addRepaintBoundaries: false, addAutomaticKeepAlives: false, findChildIndexCallback: (k) => cari(k, (i) => i - j - 1)),
                ),
                SliverList(
                  key: _kunciB,
                  delegate: SliverChildBuilderDelegate((_, i) => _satu(j - i), childCount: j + 1, addRepaintBoundaries: false, addAutomaticKeepAlives: false, findChildIndexCallback: (k) => cari(k, (i) => j - i)),
                ),
                SliverToBoxAdapter(key: _kunciAtas, child: widget.kepala ?? const SizedBox(height: 12)),
              ],
            ))),
          ),
          for (final (i, (w, di, naik)) in _pergi.indexed) Positioned(key: ValueKey(('pergi', i)), left: 0, right: 0, top: di.top, child: _Memudar(naik: naik, child: w)),
          Positioned(
            right: 16,
            bottom: Kerangka.balik + 14,
            child: ValueListenableBuilder(
              valueListenable: jauh,
              builder: (context, x, _) => IgnorePointer(
                ignoring: !x,
                child: AnimatedOpacity(
                  duration: Gerak.cepat,
                  opacity: x ? 1 : 0,
                  child: ExcludeSemantics(
                    excluding: !x,
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Tekan(
                      onTap: kePesanLalu,
                      label: context.t.kePesanLalu,
                      sentuh: const Size(48, 48),
                      child: Container(
                        height: 40,
                        width: 44,
                        decoration: BoxDecoration(color: context.w.tombol, borderRadius: BorderRadius.circular(14), border: Border.all(color: context.w.garis)),
                        child: Center(child: GambarIkon(Ikon.panahAtas, ukuran: 16, warna: context.w.teks, tebal: 2.4)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Tekan(
                      onTap: keBawah,
                      label: context.t.keBawah,
                      child: Container(
                        height: 40,
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        decoration: BoxDecoration(color: context.w.tombol, borderRadius: BorderRadius.circular(14), border: Border.all(color: context.w.garis)),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [GambarIkon(Ikon.panahBawah, ukuran: 16, warna: context.w.teks, tebal: 2.4), const SizedBox(width: 8), Text(context.t.keBawah, style: Huruf.kecil.copyWith(color: context.w.teks, fontWeight: FontWeight.w600))]),
                      ),
                    ),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Selama tulisan mengalir, baris baru mendorong isi chat ke atas dengan halus, bukan melompat satu baris penuh.
/// Yang digeser hanya lapisan gambarnya; tata letaknya sudah di keadaan akhir.
class _Susul extends ChangeNotifier {
  _Susul(TickerProvider v) {
    _detak = v.createTicker(_maju);
  }
  late final Ticker _detak;

  /// Hanya tulisan yang bertambah pada penyusunan berikutnya.
  bool tumbuh = false;
  double sisa = 0;
  Duration _lalu = Duration.zero;

  void tambah(double x) {
    if (!tumbuh) return;
    tumbuh = false;
    if (x <= 0) return;
    // Tidak pernah lebih dari ruang kosong di atas dok, supaya tulisan terbaru selalu terlihat.
    sisa = min(sisa + x, Kerangka.ruangNempel - 14);
    if (!_detak.isActive) {
      _lalu = Duration.zero;
      unawaited(_detak.start());
    }
  }

  void _maju(Duration kini) {
    final dt = (kini - _lalu).inMicroseconds / 1000;
    _lalu = kini;
    sisa *= exp(-dt / 70);
    if (sisa < .3) {
      sisa = 0;
      _detak.stop();
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _detak.dispose();
    super.dispose();
  }
}

class _Menyusul extends SingleChildRenderObjectWidget {
  const _Menyusul(this.s, {required super.child});
  final _Susul s;
  @override
  RenderObject createRenderObject(BuildContext context) => _RenderMenyusul(s);
}

class _RenderMenyusul extends RenderProxyBox {
  _RenderMenyusul(this.s);
  final _Susul s;
  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    s.addListener(markNeedsPaint);
  }

  @override
  void detach() {
    s.removeListener(markNeedsPaint);
    super.detach();
  }

  @override
  void paint(PaintingContext context, Offset offset) => super.paint(context, offset + Offset(0, s.sisa));
}

/// Barang yang sudah tidak ada: merapat ke lipatannya sambil memudar.
class _Memudar extends StatelessWidget {
  const _Memudar({required this.naik, required this.child});
  final double naik;
  final Widget child;
  @override
  Widget build(BuildContext context) => IgnorePointer(
        child: ExcludeSemantics(
          child: TweenAnimationBuilder(
            tween: Tween(begin: 0.0, end: 1.0),
            duration: const Duration(milliseconds: 160),
            child: RepaintBoundary(child: child),
            builder: (_, x, anak) => Transform.translate(offset: Offset(0, -naik * x), child: Opacity(opacity: (1 - x).clamp(0.0, 1.0), child: anak)),
          ),
        ),
      );
}

/// Yang tetap disusul yang hidup, tanpa menyalin keduanya.
class _Semua {
  const _Semua(this.tetap, this.hidup);
  final List<Barang> tetap, hidup;
  int get length => tetap.length + hidup.length;
  bool get isEmpty => length == 0;
  Barang get last => this[length - 1];
  Barang operator [](int i) => i < tetap.length ? tetap[i] : hidup[i - tetap.length];
}

class _Pengendali extends ScrollController {
  /// Gulir sedang di bawah, jadi yang baru langsung terlihat.
  bool ikut = true;

  /// Letak yang harus dituju pada penyusunan berikutnya.
  double? ke;
  double Function() tinggiLama = () => 0;

  /// Isinya bertambah tinggi sebanyak ini selagi gulir di bawah.
  void Function(double) saatTumbuh = (_) {};

  /// [ikut] berubah karena digulir.
  VoidCallback saatIkut = () {};

  @override
  ScrollPosition createScrollPosition(ScrollPhysics physics, ScrollContext context, ScrollPosition? oldPosition) => _Posisi(this, physics: physics, context: context, oldPosition: oldPosition);
}

class _Posisi extends ScrollPositionWithSingleContext {
  _Posisi(this.p, {required super.physics, required super.context, super.oldPosition});
  final _Pengendali p;

  @override
  bool applyContentDimensions(double minScrollExtent, double maxScrollExtent) {
    // Viewport tidak pernah menyebut batas atas di bawah nol, padahal isi yang pendek berhenti sebelum itu.
    final maks = maxScrollExtent > 0 ? maxScrollExtent : max(minScrollExtent, p.tinggiLama() - viewportDimension);
    final ke = p.ke;
    if (ke != null) {
      p.ke = null;
      correctPixels(ke.clamp(minScrollExtent, maks));
      p.ikut = pixels <= minScrollExtent + 1;
      super.applyContentDimensions(minScrollExtent, maks);
      return false;
    }
    if (p.ikut && !_disentuh && (pixels - minScrollExtent).abs() > .01) {
      p.saatTumbuh(pixels - minScrollExtent);
      correctPixels(minScrollExtent);
      super.applyContentDimensions(minScrollExtent, maks);
      return false;
    }
    return super.applyContentDimensions(minScrollExtent, maks);
  }

  bool get _disentuh => userScrollDirection != ScrollDirection.idle;

  @override
  void didUpdateScrollPositionBy(double delta) {
    super.didUpdateScrollPositionBy(delta);
    if (!_disentuh) return;
    p.ikut = pixels - minScrollExtent < 12;
    p.saatIkut();
  }
}
