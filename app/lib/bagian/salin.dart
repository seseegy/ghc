/// Menyalin, dengan tanda yang terlihat tepat di tempat yang ditekan.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'isi_dok.dart';
import 'tekan.dart';
import 'tombol.dart';

Future<void> salinTeks(String s) => Clipboard.setData(ClipboardData(text: s));

/// Ikon 44 x 44 tanpa latar.
class TombolIkon extends StatelessWidget {
  const TombolIkon(this.ikon, {super.key, required this.label, required this.onTap, this.warna, this.ukuran = 18});
  final Ikon ikon;
  final String label;
  final VoidCallback? onTap;
  final Color? warna;
  final double ukuran;
  @override
  Widget build(BuildContext context) => Tekan(
        onTap: onTap,
        label: label,
        child: SizedBox.square(dimension: 44, child: Center(child: GambarIkon(ikon, ukuran: ukuran, warna: warna ?? context.w.redup, tebal: ikon == Ikon.titikTiga ? 2.6 : 2.2))),
      );
}

/// Menyalin sekali, lalu mengingatnya dua detik supaya tandanya bisa ditampilkan.
mixin BaruSalin<T extends StatefulWidget> on State<T> {
  bool tersalin = false;
  Timer? _jam;

  void salinkan(String s, {VoidCallback? sesudah, Duration lama = const Duration(seconds: 2)}) {
    unawaited(salinTeks(s));
    unawaited(HapticFeedback.lightImpact());
    setState(() => tersalin = true);
    _jam?.cancel();
    _jam = Timer(lama, () {
      if (!mounted) return;
      setState(() => tersalin = false);
      sesudah?.call();
    });
  }

  @override
  void dispose() {
    _jam?.cancel();
    super.dispose();
  }
}

/// Ikon salin yang menjadi centang selama dua detik.
class TombolSalin extends StatefulWidget {
  const TombolSalin(this.isi, {super.key, required this.label});
  final String Function() isi;
  final String label;
  @override
  State<TombolSalin> createState() => _TombolSalinState();
}

class _TombolSalinState extends State<TombolSalin> with BaruSalin {
  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: tersalin,
        child: TombolIkon(tersalin ? Ikon.centang : Ikon.salin, label: tersalin ? context.t.tersalin : widget.label, warna: tersalin ? context.w.berhasil : null, onTap: () => salinkan(widget.isi())),
      );
}

/// Baris menu yang menyalin: tandanya tampil di baris itu sebentar, lalu menunya menutup.
class BarisSalin extends StatefulWidget {
  const BarisSalin(this.judul, this.isi, {super.key, required this.tutup, this.sub});
  final String judul, isi;
  final String? sub;
  final VoidCallback tutup;
  @override
  State<BarisSalin> createState() => _BarisSalinState();
}

class _BarisSalinState extends State<BarisSalin> with BaruSalin {
  @override
  Widget build(BuildContext context) => Semantics(
        liveRegion: tersalin,
        child: BarisMenu(
          ikon: tersalin ? Ikon.centang : Ikon.salin,
          warnaIkon: tersalin ? context.w.berhasil : null,
          judul: tersalin ? context.t.tersalin : widget.judul,
          sub: widget.sub,
          onTap: () {
            if (!tersalin) salinkan(widget.isi, sesudah: widget.tutup, lama: const Duration(milliseconds: 650));
          },
        ),
      );
}

/// Tombol selebar dok yang menyalin.
class TombolSalinLebar extends StatefulWidget {
  const TombolSalinLebar(this.label, this.isi, {super.key});
  final String label, isi;
  @override
  State<TombolSalinLebar> createState() => _TombolSalinLebarState();
}

class _TombolSalinLebarState extends State<TombolSalinLebar> with BaruSalin {
  @override
  Widget build(BuildContext context) => Tombol(tersalin ? context.t.tersalin : widget.label, ikon: tersalin ? Ikon.centang : Ikon.salin, warnaIkon: tersalin ? context.w.berhasil : null, onTap: () => salinkan(widget.isi));
}
