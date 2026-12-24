/// Isi chat yang digulir. Digambar dari bawah, dan hanya yang terlihat yang dibuat.
///
/// Semua barang dibagi di satu jangkar: yang lebih lama tumbuh ke atas, yang lebih baru tumbuh ke bawah. Karena itu
/// tulisan yang mengalir, langkah yang tiba, dan lipatan yang dibuka tidak pernah menggeser yang sedang dibaca.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/susunan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kerangka.dart';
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

class DaftarChatState extends State<DaftarChat> {
  final _gulir = _Pengendali();
  final _kunciB = GlobalKey(), _kunciAtas = GlobalKey();
  List<Barang> _semua = const [];
  Map<String, int> _letak = const {};
  int _jangkar = -1;
  final _pernah = <String>{};
  final _baru = <String>{};
  Timer? _tua;
  final _jadi = <String, (Barang, Barang?, Barang?, bool, Widget)>{};
  final jauh = ValueNotifier(false);

  bool get ikut => _gulir.ikut;

  @override
  void initState() {
    super.initState();
    _gulir
      ..tinggiLama = _tinggiLama
      ..addListener(_digulir);
    _susun(awal: true);
  }

  @override
  void didUpdateWidget(DaftarChat lama) {
    super.didUpdateWidget(lama);
    if (!identical(lama.tetap, widget.tetap) || !identical(lama.hidup, widget.hidup)) _susun();
    if (lama.gambar != widget.gambar) _jadi.clear();
  }

  void _susun({bool awal = false}) {
    final dulu = _semua, kunciDulu = _jangkar >= 0 && _jangkar < dulu.length ? dulu[_jangkar].kunci : null;
    _semua = [...widget.tetap, ...widget.hidup];
    _letak = {for (final (i, b) in _semua.indexed) b.kunci: i};
    final pertama = _pernah.isEmpty;
    for (final b in _semua) {
      if (_pernah.add(b.kunci) && !awal && !pertama) _baru.add(b.kunci);
    }
    if (_baru.isNotEmpty) {
      _tua ??= Timer(const Duration(milliseconds: 600), () {
        _tua = null;
        _baru.clear();
      });
    }
    _jadi.removeWhere((k, _) => !_letak.containsKey(k));
    if (_gulir.ikut || kunciDulu == null) {
      _jangkar = widget.tetap.length - 1;
    } else {
      // Jangkarnya bisa hilang, misalnya ikut terlipat. Pakai yang terdekat di atasnya yang masih ada.
      var i = _jangkar;
      int? j;
      while (i >= 0 && (j = _letak[dulu[i].kunci]) == null) {
        i--;
      }
      _jangkar = j ?? widget.tetap.length - 1;
    }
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
    final i = _letak[kunci];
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
    final w = KeyedSubtree(key: ValueKey(b.kunci), child: widget.gambar(b, a, z, baru || (ada?.$4 ?? false)));
    _jadi[b.kunci] = (b, a, z, baru || (ada?.$4 ?? false), w);
    return w;
  }

  @override
  Widget build(BuildContext context) {
    final j = _jangkar;
    int? cari(Key k, int Function(int) ubah) {
      final i = _letak[(k as ValueKey<String>).value];
      if (i == null) return null;
      final n = ubah(i);
      return n < 0 ? null : n;
    }

    return ScrollConfiguration(
      behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false, overscroll: false),
      child: Stack(
        children: [
          Positioned.fill(
            child: CustomScrollView(
              controller: _gulir,
              reverse: true,
              center: _kunciB,
              scrollCacheExtent: const ScrollCacheExtent.pixels(400),
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.manual,
              slivers: [
                SliverToBoxAdapter(
                  child: SizedBox(
                    height: Kerangka.balik + Kerangka.ruangNempel,
                    child: CustomPaint(painter: PelukisRel(atas: _semua.isEmpty || _semua.last is BarangPesan ? Garis.tiada : widget.garisBawah, bawah: _semua.isEmpty || _semua.last is BarangPesan ? Garis.tiada : widget.garisBawah, pusat: 0, celah: 0, w: context.w)),
                  ),
                ),
                SliverList(
                  delegate: SliverChildBuilderDelegate((_, i) => _satu(j + 1 + i), childCount: _semua.length - j - 1, findChildIndexCallback: (k) => cari(k, (i) => i - j - 1)),
                ),
                SliverList(
                  key: _kunciB,
                  delegate: SliverChildBuilderDelegate((_, i) => _satu(j - i), childCount: j + 1, findChildIndexCallback: (k) => cari(k, (i) => j - i)),
                ),
                SliverToBoxAdapter(key: _kunciAtas, child: widget.kepala ?? const SizedBox(height: 12)),
              ],
            ),
          ),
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
                    child: Tekan(
                      onTap: keBawah,
                      label: context.t.keBawah,
                      child: Container(
                        height: 40,
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        decoration: BoxDecoration(color: context.w.tombol, borderRadius: BorderRadius.circular(14), border: Border.all(color: context.w.garis)),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [GambarIkon(Ikon.panahBawah, ukuran: 16, warna: context.w.teks, tebal: 2.4), const SizedBox(width: 8), Text(context.t.keBawah, style: Huruf.kecil.copyWith(color: context.w.teks, fontWeight: FontWeight.w600))]),
                      ),
                    ),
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

class _Pengendali extends ScrollController {
  /// Gulir sedang di bawah, jadi yang baru langsung terlihat.
  bool ikut = true;

  /// Letak yang harus dituju pada penyusunan berikutnya.
  double? ke;
  double Function() tinggiLama = () => 0;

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
    if (_disentuh) p.ikut = pixels - minScrollExtent < 12;
  }
}
