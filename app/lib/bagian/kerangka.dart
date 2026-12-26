/// Tiga lapis setiap layar: kepala, isi di samping rel, dan dok. Nempel duduk di tepi atas dok.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import 'geser_turun.dart';
import 'tekan.dart';

enum TepiDok { biasa, tanya, gagal }

/// Isi dok. Dok berganti isi dengan gerak hanya kalau [kunci]-nya berubah.
class IsiDok {
  const IsiDok(this.kunci, this.isi, {this.tepi = TepiDok.biasa, this.sikap = SikapNempel.tenang, this.redup = false, this.onTurun});
  final String kunci;
  final Widget isi;
  final TepiDok tepi;
  final SikapNempel sikap;

  /// Isi chat diredupkan selama dok ini tampil.
  final bool redup;

  /// Digeser turun dengan jari. Null kalau tidak bisa. Benar kalau panelnya pergi. Yang bisa digeser punya pegangan.
  final FutureOr<bool> Function()? onTurun;
}

class Kerangka extends StatefulWidget {
  const Kerangka({super.key, required this.kepala, required this.isi, required this.dok, this.nempel = true});
  final Widget kepala, isi;
  final IsiDok? dok;
  final bool nempel;

  /// Bagian isi yang berada di balik sudut dok.
  static const balik = 30.0;

  /// Ruang di bawah isi supaya tidak tertutup Nempel.
  static const ruangNempel = 62.0;

  @override
  State<Kerangka> createState() => _KerangkaState();
}

/// Tinggi dok terakhir, supaya dok layar berikutnya mulai dari sana dan tampak tidak berpindah.
double? _tinggiDok;

class _KerangkaState extends State<Kerangka> {
  final double? _awal = _tinggiDok;
  final _turun = ValueNotifier(0.0);

  @override
  void dispose() {
    _turun.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final mq = MediaQuery.of(context);
    final rute = ModalRoute.of(context);
    final masuk = rute?.animation ?? kAlwaysCompleteAnimation, keluar = rute?.secondaryAnimation ?? kAlwaysDismissedAnimation;
    final dok = widget.dok;
    final papan = mq.viewInsets.bottom;
    final bawah = papan > 0 ? papan : mq.viewPadding.bottom;
    final mendatar = mq.size.width >= 700 && mq.size.height < mq.size.width;
    Widget geser(Widget anak) => AnimatedBuilder(
          animation: Listenable.merge([masuk, keluar]),
          // Lapisannya sendiri: selama bergeser isinya cukup dipindah dan dipudarkan, tidak dilukis ulang.
          child: RepaintBoundary(child: anak),
          builder: (context, anak) {
            final a = Gerak.geser.transform(masuk.value), b = Gerak.geser.transform(keluar.value);
            final x = context.diam ? 0.0 : 24 * (1 - a) - 24 * b;
            return Opacity(opacity: (a * (1 - b)).clamp(0.0, 1.0), child: Transform.translate(offset: Offset(x, 0), child: anak));
          },
        );
    final isi = geser(
      SafeArea(
        bottom: false,
        child: Column(
          children: [
            widget.kepala,
            Expanded(
              child: AnimatedOpacity(
                duration: context.lama(Gerak.dok),
                opacity: dok?.redup ?? false ? .55 : 1,
                child: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 560), child: widget.isi)),
              ),
            ),
          ],
        ),
      ),
    );
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (w.gelap ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: const Color(0x00000000), systemNavigationBarColor: const Color(0x00000000), systemNavigationBarContrastEnforced: false),
      child: CustomMultiChildLayout(
        delegate: _Tata(mendatar: mendatar, papan: papan),
        children: [
          LayoutId(id: _Lapis.isi, child: isi),
          if (dok != null)
            LayoutId(
              id: _Lapis.dok,
              child: GeserTurun(
                onTurun: dok.onTurun,
                posisi: _turun,
                child: RepaintBoundary(child: Dok(
                  dok,
                  awal: _awal,
                  bawah: mendatar ? mq.viewPadding.bottom : bawah,
                  tutup: masuk,
                  saatTinggi: (h) {
                    if (rute?.isCurrent ?? true) _tinggiDok = h;
                  },
                )),
              ),
            ),
          if (dok != null && widget.nempel)
            LayoutId(
              id: _Lapis.nempel,
              child: ValueListenableBuilder(valueListenable: _turun, builder: (_, y, anak) => Transform.translate(offset: Offset(0, y), child: anak), child: Nempel(sikap: dok.sikap)),
            ),
        ],
      ),
    );
  }
}

enum _Lapis { isi, dok, nempel }

class _Tata extends MultiChildLayoutDelegate {
  _Tata({required this.mendatar, required this.papan});
  final bool mendatar;
  final double papan;
  static const lebarSamping = 360.0;

  @override
  void performLayout(Size size) {
    if (!hasChild(_Lapis.dok)) {
      layoutChild(_Lapis.isi, BoxConstraints.tight(size));
      positionChild(_Lapis.isi, Offset.zero);
      return;
    }
    if (mendatar) {
      final d = layoutChild(_Lapis.dok, BoxConstraints(minWidth: lebarSamping, maxWidth: lebarSamping, maxHeight: size.height - papan));
      layoutChild(_Lapis.isi, BoxConstraints.tight(Size(size.width - lebarSamping, size.height - papan)));
      positionChild(_Lapis.isi, Offset.zero);
      positionChild(_Lapis.dok, Offset(size.width - lebarSamping, size.height - papan - d.height));
      if (hasChild(_Lapis.nempel)) {
        final n = layoutChild(_Lapis.nempel, const BoxConstraints());
        positionChild(_Lapis.nempel, Offset(size.width - lebarSamping + 2, size.height - papan - d.height - n.height));
      }
      return;
    }
    final d = layoutChild(_Lapis.dok, BoxConstraints(minWidth: size.width, maxWidth: size.width, maxHeight: size.height));
    final atas = size.height - d.height;
    layoutChild(_Lapis.isi, BoxConstraints.tight(Size(size.width, max(0, atas + Kerangka.balik))));
    positionChild(_Lapis.isi, Offset.zero);
    positionChild(_Lapis.dok, Offset(0, atas));
    if (hasChild(_Lapis.nempel)) {
      final n = layoutChild(_Lapis.nempel, const BoxConstraints());
      positionChild(_Lapis.nempel, Offset(Letak.rel - n.width / 2, atas - n.height));
    }
  }

  @override
  bool shouldRelayout(_Tata l) => l.mendatar != mendatar || l.papan != papan;
}

class Dok extends StatelessWidget {
  const Dok(this.dok, {super.key, required this.bawah, this.awal, this.tutup = kAlwaysCompleteAnimation, this.saatTinggi});
  final IsiDok dok;
  final double bawah;
  final double? awal;
  final Animation<double> tutup;
  final ValueChanged<double>? saatTinggi;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final tinggi = MediaQuery.sizeOf(context).height;
    final papan = MediaQuery.viewInsetsOf(context).bottom;
    // Paling tinggi 70% layar; saat papan ketik terbuka, 70% dari yang tersisa di atasnya.
    // Garis gestur HP menempati jarak bawah dok; tombol navigasi yang lebih tinggi mendorongnya ke atas.
    final ruang = papan > 0 ? bawah + 14 : (bawah <= 34 ? max(17.0, bawah + 1) : bawah + 12);
    final batas = max(180.0, (tinggi - papan) * .7);
    final (warna, tebal) = switch (dok.tepi) { TepiDok.biasa => (w.garis, 1.0), TepiDok.tanya => (w.tanya, 1.5), TepiDok.gagal => (w.gagal, 1.5) };
    return FadeTransition(
      opacity: tutup.drive(CurveTween(curve: const Interval(0, .5))),
      child: TweenAnimationBuilder(
        tween: _TepiTween(end: (warna, tebal)),
        duration: context.lama(Gerak.dok),
        curve: Gerak.geser,
        builder: (context, (Color, double) tepi, anak) => CustomPaint(painter: _PelukisDok(w.dok, tepi.$1, tepi.$2, dok.onTurun == null ? null : w.redup.withValues(alpha: .5)), child: anak),
        child: Padding(
          padding: EdgeInsets.only(bottom: ruang),
          child: DokGerak(
            awal: awal == null ? null : max(0, awal! - ruang),
            lama: context.lama(Gerak.dok),
            saatTinggi: saatTinggi == null ? null : (h) => saatTinggi!(h + ruang),
            child: AnimatedSwitcher(
              duration: context.diam ? Gerak.cepat : const Duration(milliseconds: 260),
              transitionBuilder: (anak, a) => FadeTransition(opacity: a.drive(CurveTween(curve: context.diam ? Curves.linear : _Bergantian(a))), child: anak),
              layoutBuilder: (kini, lama) => Stack(
                clipBehavior: Clip.none,
                children: [for (final x in lama) Positioned(left: 0, right: 0, top: 0, child: IgnorePointer(child: ExcludeSemantics(child: ExcludeFocus(child: x)))), ?kini],
              ),
              child: KeyedSubtree(
                key: ValueKey(dok.kunci),
                child: BatasTinggi(batas, child: Padding(padding: const EdgeInsets.fromLTRB(17, 17, 17, 0), child: RepaintBoundary(child: dok.isi))),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Isi lama hilang di 100 milidetik pertama, isi baru muncul mulai di 120.
class _Bergantian extends Curve {
  const _Bergantian(this.a);
  final Animation<double> a;
  @override
  double transformInternal(double t) {
    final keluar = a.status == AnimationStatus.reverse;
    return keluar ? ((t - 160 / 260) / (100 / 260)).clamp(0.0, 1.0) : ((t - 120 / 260) / (140 / 260)).clamp(0.0, 1.0);
  }
}

class _TepiTween extends Tween<(Color, double)> {
  _TepiTween({super.end});
  @override
  (Color, double) lerp(double t) => (Color.lerp(begin!.$1, end!.$1, t)!, begin!.$2 + (end!.$2 - begin!.$2) * t);
}

class _PelukisDok extends CustomPainter {
  const _PelukisDok(this.isi, this.tepi, this.tebal, this.pegangan);
  final Color isi, tepi;

  /// Garis kecil di tengah atas: panel ini bisa ditarik turun.
  final Color? pegangan;
  final double tebal;
  @override
  void paint(Canvas canvas, Size s) {
    // Sisi bawah garisnya berada di luar layar.
    final r = RRect.fromLTRBAndCorners(tebal / 2, tebal / 2, s.width - tebal / 2, s.height + 40, topLeft: Sudut.dok, topRight: Sudut.dok);
    canvas
      ..save()
      ..clipRect(Offset.zero & s)
      ..drawRRect(r, Paint()..color = isi)
      ..drawRRect(
          r,
          Paint()
            ..color = tepi
            ..style = PaintingStyle.stroke
            ..strokeWidth = tebal);
    if (pegangan case final c?) canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(s.width / 2, 9), width: 36, height: 4), const Radius.circular(2)), Paint()..color = c);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_PelukisDok l) => l.isi != isi || l.tepi != tepi || l.tebal != tebal || l.pegangan != pegangan;
}

/// Tinggi yang mengikuti isinya dengan gerak. Gerak baru mulai dari tinggi sekarang.
class DokGerak extends SingleChildRenderObjectWidget {
  const DokGerak({super.key, required this.lama, this.awal, this.saatTinggi, super.child});
  final Duration lama;
  final double? awal;
  final ValueChanged<double>? saatTinggi;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderDok(awal, lama, saatTinggi);
  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) => (renderObject as _RenderDok)
    ..lama = lama
    ..saatTinggi = saatTinggi;
}

class _RenderDok extends RenderProxyBox {
  _RenderDok(this._dari, this.lama, this.saatTinggi);
  double? _dari;
  Duration lama;
  ValueChanged<double>? saatTinggi;
  double? _ke;
  double _kini = 0;
  Duration? _mulai;
  int? _gambar;

  void _detak(Duration t) {
    _gambar = null;
    if (!attached) return;
    _mulai ??= t;
    final x = lama == Duration.zero ? 1.0 : ((t - _mulai!).inMicroseconds / lama.inMicroseconds).clamp(0.0, 1.0);
    _kini = _dari! + (_ke! - _dari!) * Gerak.geser.transform(x);
    if (x < 1) _gambar = SchedulerBinding.instance.scheduleFrameCallback(_detak);
    markNeedsLayout();
  }

  @override
  void performLayout() {
    final anak = child!;
    anak.layout(constraints.copyWith(minHeight: 0), parentUsesSize: true);
    final h = anak.size.height;
    if (_ke == null) {
      _ke = h;
      _kini = _dari ?? h;
      if (_dari != null && _dari != h) _gambar = SchedulerBinding.instance.scheduleFrameCallback(_detak);
    } else if ((h - _ke!).abs() > .01) {
      _dari = _kini;
      _ke = h;
      _mulai = null;
      _gambar ??= SchedulerBinding.instance.scheduleFrameCallback(_detak);
    }
    size = constraints.constrain(Size(anak.size.width, _kini));
    saatTinggi?.call(_ke!);
  }

  @override
  double computeDryBaseline(BoxConstraints c, TextBaseline b) => 0;

  @override
  void detach() {
    if (_gambar != null) SchedulerBinding.instance.cancelFrameCallbackWithId(_gambar!);
    _gambar = null;
    super.detach();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    if (_ke != null && _kini != _ke) {
      _dari = _kini;
      _mulai = null;
      _gambar = SchedulerBinding.instance.scheduleFrameCallback(_detak);
    }
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (child!.size.height > size.height + .5) {
      context.pushClipRect(needsCompositing, offset, Offset.zero & size, super.paint);
    } else {
      super.paint(context, offset);
    }
  }
}

/// Kepala setinggi 56: kembali di kiri, judul dan keterangan satu baris, menu di kanan.
class Kepala extends StatelessWidget {
  const Kepala({super.key, required this.judul, this.sub, this.onKembali, this.onMenu, this.kanan});
  final String judul;
  final String? sub;
  final VoidCallback? onKembali, onMenu;
  final Widget? kanan;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 56),
      child: Row(
        children: [
          const SizedBox(width: 6),
          Tekan(
            onTap: onKembali ?? () => Navigator.maybePop(context),
            label: t.kembali,
            child: SizedBox.square(dimension: 44, child: Center(child: GambarIkon(Ikon.kiri, ukuran: 24, warna: w.teks))),
          ),
          const SizedBox(width: 2),
          Expanded(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(header: true, child: Text(judul, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.subjudul.w(w.teks))),
                if (sub != null && sub!.isNotEmpty) Text(sub!, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
              ],
            ),
          ),
          ?kanan,
          if (onMenu != null) Tekan(onTap: onMenu, label: t.menu, child: SizedBox.square(dimension: 44, child: Center(child: GambarIkon(Ikon.titikTiga, ukuran: 24, warna: w.teks, tebal: 2.6)))),
          const SizedBox(width: 10),
        ],
      ),
    );
  }
}

/// Membatasi tinggi isi dok. Batasnya berubah di setiap gambar selama papan ketik naik, padahal isinya hampir selalu
/// muat; selama masih muat isinya tidak disusun dan dilukis ulang.
class BatasTinggi extends SingleChildRenderObjectWidget {
  const BatasTinggi(this.batas, {super.key, required super.child});
  final double batas;
  @override
  RenderObject createRenderObject(BuildContext context) => _RenderBatasTinggi(batas);
  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) => (renderObject as _RenderBatasTinggi).batas = batas;
}

class _RenderBatasTinggi extends RenderProxyBox {
  _RenderBatasTinggi(this._batas);
  double _batas;
  set batas(double x) {
    if (x == _batas) return;
    _batas = x;
    markNeedsLayout();
  }

  double? _pakai;
  double _tinggi = 0;

  void _susun(double batas) {
    _pakai = batas;
    child!.layout(BoxConstraints(minWidth: constraints.minWidth, maxWidth: constraints.maxWidth, maxHeight: batas), parentUsesSize: true);
    _tinggi = child!.size.height;
  }

  @override
  double computeMaxIntrinsicHeight(double width) => min(_batas, super.computeMaxIntrinsicHeight(width));
  @override
  double computeMinIntrinsicHeight(double width) => min(_batas, super.computeMinIntrinsicHeight(width));
  @override
  Size computeDryLayout(BoxConstraints constraints) => constraints.constrain(child!.getDryLayout(BoxConstraints(minWidth: constraints.minWidth, maxWidth: constraints.maxWidth, maxHeight: min(_batas, constraints.maxHeight))));

  @override
  void performLayout() {
    final batas = min(_batas, constraints.maxHeight);
    final lama = _pakai;
    _susun(lama != null && _tinggi < lama && _tinggi <= batas ? lama : batas);
    if (_tinggi > batas) _susun(batas);
    size = constraints.constrain(child!.size);
  }
}
