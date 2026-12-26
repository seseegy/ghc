library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

enum JenisTombol { biasa, utama, tanya, bahaya }

class Tombol extends StatelessWidget {
  const Tombol(this.label, {super.key, required this.onTap, this.jenis = JenisTombol.biasa, this.ikon, this.tinggi, this.menunggu = false, this.warnaIkon, this.rincian});
  final String label;

  /// Baris kecil di bawah tulisannya.
  final String? rincian;
  final VoidCallback? onTap;
  final JenisTombol jenis;
  final Ikon? ikon;
  final Color? warnaIkon;
  final double? tinggi;

  /// Sudah ditekan dan jawabannya belum tiba.
  final bool menunggu;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final (latar, depan) = switch (jenis) {
      JenisTombol.biasa => (w.tombol, w.teks),
      JenisTombol.utama => (w.aksi, w.diAksi),
      JenisTombol.tanya => (w.tanya, w.diTanya),
      JenisTombol.bahaya => (w.tombol, w.gagal),
    };
    final h = tinggi ?? (jenis == JenisTombol.utama ? 52.0 : 48.0);
    return Tekan(
      onTap: menunggu ? null : onTap,
      label: rincian == null ? label : '$label. $rincian',
      child: AnimatedOpacity(
        opacity: onTap == null && !menunggu ? .4 : 1,
        duration: Gerak.cepat,
        child: Container(
          constraints: BoxConstraints(minHeight: h),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: BoxDecoration(color: latar, borderRadius: BorderRadius.circular(h >= 52 ? 20 : 18)),
          child: Center(
            heightFactor: 1,
            child: menunggu
                ? TigaTitik(warna: depan)
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (ikon != null) ...[GambarIkon(ikon!, ukuran: 18, warna: warnaIkon ?? depan), const SizedBox(width: 10)],
                      Flexible(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(label, textAlign: TextAlign.center, style: Huruf.tombol.w(depan)),
                            if (rincian != null) Text(rincian!, textAlign: TextAlign.center, style: Huruf.kecil.w(depan.withValues(alpha: .75))),
                          ],
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}

/// Dua tombol berdampingan, atau bertumpuk kalau layarnya sempit, hurufnya besar, atau tulisannya tidak muat.
class TombolBerdua extends StatelessWidget {
  const TombolBerdua(this.kiri, this.kanan, {super.key});
  final Tombol kiri, kanan;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, c) {
          final tepi = MediaQuery.textScalerOf(context);
          double perlu(Tombol t) => lebarTeks(t.label, Huruf.tombol, tepi) + 32 + (t.ikon == null ? 0 : 28);
          final (a, b) = (perlu(kiri), perlu(kanan));
          final ruang = c.maxWidth - 10;
          if (tepi.scale(10) >= 13 || a + b > ruang) {
            return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [kiri, const SizedBox(height: 10), kanan]);
          }
          // Sama lebar kalau muat, kalau tidak dibagi menurut tulisannya.
          final rata = a <= ruang / 2 && b <= ruang / 2;
          final sisa = ruang - a - b;
          return IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [SizedBox(width: rata ? ruang / 2 : a + sisa / 2, child: kiri), const SizedBox(width: 10), Expanded(child: kanan)],
            ),
          );
        },
      );
}

double lebarTeks(String s, TextStyle gaya, TextScaler skala) {
  final p = TextPainter(text: TextSpan(text: s, style: gaya), textDirection: TextDirection.ltr, textScaler: skala, maxLines: 1)..layout();
  final l = p.width;
  p.dispose();
  return l.ceilToDouble() + 1;
}

/// Tiga titik yang bergantian terang selama menunggu. Saat gerak dikurangi, titiknya diam.
class TigaTitik extends StatefulWidget {
  const TigaTitik({super.key, required this.warna, this.ukuran = 6});
  final Color warna;
  final double ukuran;
  @override
  State<TigaTitik> createState() => _TigaTitikState();
}

class _TigaTitikState extends State<TigaTitik> {
  Timer? _jam;
  int _n = 0;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _jam?.cancel();
    if (!context.diam) _jam = Timer.periodic(const Duration(milliseconds: 260), (_) => setState(() => _n = (_n + 1) % 3));
  }

  @override
  void dispose() {
    _jam?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
        height: 20,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (var i = 0; i < 3; i++)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 3),
                child: SizedBox.square(dimension: widget.ukuran, child: DecoratedBox(decoration: ShapeDecoration(shape: const CircleBorder(), color: widget.warna.withValues(alpha: i == _n ? 1 : .4)))),
              ),
          ],
        ),
      );
}

/// Pilihan berisiko harus ditahan 0,6 detik. Pembaca layar mendapat konfirmasi Ya dan Tidak sebagai gantinya.
class TombolTahan extends StatefulWidget {
  const TombolTahan(this.label, {super.key, required this.onTahan, this.selesai, this.awal = 0});
  final String label;
  final VoidCallback? onTahan;

  /// Tulisan setelah penuh, misalnya "Diizinkan".
  final String? selesai;

  /// Isi garis saat pertama digambar; hanya untuk gambar acuan.
  final double awal;
  @override
  State<TombolTahan> createState() => _TombolTahanState();
}

class _TombolTahanState extends State<TombolTahan> with SingleTickerProviderStateMixin {
  late final _isi = AnimationController(vsync: this, duration: Gerak.tahan, reverseDuration: Gerak.lepas, value: widget.awal, animationBehavior: AnimationBehavior.preserve)..addStatusListener(_status);
  bool _tekan = false, _penuh = false, _tanya = false;

  void _status(AnimationStatus s) {
    if (s == AnimationStatus.completed && _tekan && !_penuh) _jadi();
  }

  void _jadi() {
    if (widget.onTahan == null) return;
    setState(() {
      _penuh = true;
      _tekan = false;
      _tanya = false;
    });
    unawaited(HapticFeedback.heavyImpact());
    widget.onTahan!();
  }

  void _mulai() {
    if (_penuh || widget.onTahan == null) return;
    setState(() => _tekan = true);
    unawaited(_isi.forward());
  }

  void _lepas() {
    if (!_tekan) return;
    setState(() => _tekan = false);
    if (!_penuh) unawaited(_isi.reverse());
  }

  @override
  void didUpdateWidget(TombolTahan lama) {
    super.didUpdateWidget(lama);
    // Jawabannya tidak diterima server, jadi tombolnya bisa dicoba lagi.
    if (_penuh && lama.onTahan == null && widget.onTahan != null) {
      _penuh = false;
      _isi.value = 0;
    }
  }

  @override
  void dispose() {
    _isi.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    if (_tanya) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(liveRegion: true, child: Text('${widget.label}. ${t.izinYakin}', textAlign: TextAlign.center, style: Huruf.isi.w(w.teks))),
          const SizedBox(height: 10),
          TombolBerdua(Tombol(t.tidak, onTap: () => setState(() => _tanya = false)), Tombol(t.ya, jenis: JenisTombol.tanya, onTap: widget.onTahan == null ? null : _jadi)),
        ],
      );
    }
    final pembaca = MediaQuery.accessibleNavigationOf(context);
    final label = _penuh ? (widget.selesai ?? widget.label) : (_tekan ? t.izinLepas : t.tahanUntuk(widget.label));
    return Semantics(
      button: true,
      container: true,
      enabled: widget.onTahan != null,
      label: widget.label,
      onTap: widget.onTahan == null ? null : () => setState(() => _tanya = true),
      excludeSemantics: true,
      child: Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: pembaca ? null : (_) => _mulai(),
        onPointerUp: (_) => _lepas(),
        onPointerCancel: (_) => _lepas(),
        // Jari yang bergeser sedikit tidak boleh dianggap menggulir.
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          excludeFromSemantics: true,
          onVerticalDragStart: (_) {},
          onHorizontalDragStart: (_) {},
          onTap: pembaca && widget.onTahan != null ? () => setState(() => _tanya = true) : null,
          child: AnimatedScale(
            scale: _tekan && !context.diam ? .97 : 1,
            duration: Gerak.tekan,
            child: AnimatedOpacity(
              opacity: widget.onTahan == null && !_penuh ? .4 : 1,
              duration: Gerak.cepat,
              child: Container(
                constraints: const BoxConstraints(minHeight: 62),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                decoration: BoxDecoration(color: w.tanya, borderRadius: BorderRadius.circular(20)),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AnimatedSwitcher(duration: Gerak.cepat, child: Text(label, key: ValueKey(label), textAlign: TextAlign.center, style: Huruf.tombol.w(w.diTanya))),
                    const SizedBox(height: 7),
                    AnimatedBuilder(animation: _isi, builder: (_, _) => CustomPaint(size: const Size(150, 4), painter: _GarisTahan(_isi.value, w.diTanya))),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _GarisTahan extends CustomPainter {
  const _GarisTahan(this.isi, this.warna);
  final double isi;
  final Color warna;
  @override
  void paint(Canvas canvas, Size s) {
    final r = RRect.fromRectAndRadius(Offset.zero & s, const Radius.circular(2));
    canvas.drawRRect(r, Paint()..color = warna.withValues(alpha: .3));
    if (isi > 0) canvas.drawRRect(RRect.fromRectAndRadius(Offset.zero & Size(s.width * isi, s.height), const Radius.circular(2)), Paint()..color = warna);
  }

  @override
  bool shouldRepaint(_GarisTahan l) => l.isi != isi || l.warna != warna;
}

class Cip extends StatelessWidget {
  const Cip(this.teks, {super.key, required this.onTap, this.ikon, this.aktif = false, this.warnaIkon, this.label});
  final String teks;

  /// Untuk pembaca layar, kalau tulisannya sendiri tidak menjelaskan apa-apa.
  final String? label;
  final VoidCallback? onTap;
  final Ikon? ikon;
  final Color? warnaIkon;
  final bool aktif;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Tekan(
      onTap: onTap,
      label: label ?? teks,
      terpilih: aktif ? true : null,
      sentuh: const Size(44, 44),
      child: Opacity(
        opacity: onTap == null ? .4 : 1,
        child: Container(
          constraints: const BoxConstraints(minHeight: 36),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(color: aktif ? w.aksi : w.tombol, borderRadius: BorderRadius.circular(14)),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (ikon != null) ...[GambarIkon(ikon!, ukuran: 14, tebal: 2.4, warna: aktif ? w.diAksi : (warnaIkon ?? w.redup)), const SizedBox(width: 7)],
              Flexible(child: Text(teks, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: aktif ? w.diAksi : w.teks, fontWeight: aktif ? FontWeight.w600 : FontWeight.w500))),
            ],
          ),
        ),
      ),
    );
  }
}

/// Deretan cip yang bisa digeser ke samping. Area sentuhnya 44, tetapi jaraknya tetap seperti cip setinggi 36.
class DeretCip extends StatelessWidget {
  const DeretCip(this.cip, {super.key});
  final List<Widget> cip;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        child: Row(children: [for (var i = 0; i < cip.length; i++) ...[if (i > 0) const SizedBox(width: 8), cip[i]]]),
      );
}

class Saklar extends StatelessWidget {
  const Saklar({super.key, required this.nyala, required this.onUbah, this.label});
  final bool nyala;
  final ValueChanged<bool>? onUbah;
  final String? label;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Semantics(
      toggled: nyala,
      label: label,
      enabled: onUbah != null,
      onTap: onUbah == null ? null : () => onUbah!(!nyala),
      child: GestureDetector(
        excludeFromSemantics: true,
        behavior: HitTestBehavior.opaque,
        onTap: onUbah == null ? null : () => onUbah!(!nyala),
        child: Opacity(
          opacity: onUbah == null ? .4 : 1,
          child: AnimatedContainer(
            duration: Gerak.cepat,
            width: 46,
            height: 28,
            padding: const EdgeInsets.all(3),
            alignment: nyala ? Alignment.centerRight : Alignment.centerLeft,
            decoration: BoxDecoration(color: nyala ? w.aksi : w.garis, borderRadius: BorderRadius.circular(14)),
            child: SizedBox.square(dimension: 22, child: DecoratedBox(decoration: ShapeDecoration(shape: const CircleBorder(), color: w.gelap || nyala ? const Color(0xFFFFFFFF) : w.kartu))),
          ),
        ),
      ),
    );
  }
}
