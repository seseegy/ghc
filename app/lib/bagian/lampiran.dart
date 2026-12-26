/// Gambar kecil dan nama berkas di dalam chat.
library;

import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/gambar.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

/// Deret gambar 72 x 72. Tingginya tetap, jadi isi chat tidak bergeser saat gambarnya tiba.
class DeretGambar extends StatelessWidget {
  const DeretGambar(this.asal, {super.key, required this.pemuat, required this.chat, required this.onBuka, this.kanan = false});
  final List<AsalGambar> asal;
  final PemuatGambar pemuat;
  final String chat;
  final ValueChanged<int> onBuka;
  final bool kanan;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        reverse: kanan,
        child: Row(
          children: [
            for (final (i, a) in asal.indexed)
              Padding(
                padding: EdgeInsets.only(left: i == 0 ? 0 : 8),
                child: Tekan(
                  onTap: () => onBuka(i),
                  label: context.t.bukaGambar(i + 1, asal.length),
                  child: ClipRRect(borderRadius: BorderRadius.circular(16), child: SizedBox.square(dimension: 72, child: IsiGambar(a, key: ValueKey(a.kunci), pemuat: pemuat, chat: chat, kecil: true))),
                ),
              ),
          ],
        ),
      );
}

/// Satu gambar yang diambil begitu widgetnya dibuat, dengan tanda selama menunggu dan sesudah gagal.
class IsiGambar extends StatefulWidget {
  const IsiGambar(this.asal, {super.key, required this.pemuat, required this.chat, this.kecil = false, this.onIsi});
  final AsalGambar asal;
  final PemuatGambar pemuat;
  final String chat;
  final bool kecil;
  final ValueChanged<Uint8List>? onIsi;
  @override
  State<IsiGambar> createState() => _IsiGambarState();
}

class _IsiGambarState extends State<IsiGambar> {
  Uint8List? _isi;
  bool _gagal = false;

  @override
  void initState() {
    super.initState();
    _isi = widget.pemuat.segera(widget.chat, widget.asal, kecil: widget.kecil);
    if (_isi == null || widget.onIsi != null) unawaited(_ambil());
  }

  Future<void> _ambil() async {
    try {
      final x = await widget.pemuat.ambil(widget.chat, widget.asal, kecil: widget.kecil);
      if (!mounted) return;
      if (!identical(x, _isi)) setState(() => _isi = x);
      if (widget.onIsi case final f?) WidgetsBinding.instance.addPostFrameCallback((_) => f(x));
    } catch (_) {
      if (mounted) setState(() => _gagal = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final isi = _isi;
    if (isi != null) return ColoredBox(color: widget.kecil ? w.tombol : const Color(0x00000000), child: Image.memory(isi, fit: widget.kecil ? BoxFit.cover : BoxFit.contain, cacheWidth: widget.kecil ? 216 : null, gaplessPlayback: true, errorBuilder: (_, _, _) => _tanda(w, true)));
    return _tanda(w, _gagal);
  }

  Widget _tanda(Warna w, bool gagal) => widget.kecil
      ? ColoredBox(color: w.garis, child: Center(child: Opacity(opacity: gagal ? 1 : .5, child: GambarIkon(gagal ? Ikon.silang : Ikon.gambar, ukuran: 22))))
      : Center(child: Text(gagal ? context.t.gambarTiada : context.t.memuat, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)));
}

/// Nama dan ukuran satu berkas kiriman.
class CipBerkas extends StatelessWidget {
  const CipBerkas(this.nama, this.ukuran, {super.key});
  final String nama;
  final int ukuran;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const GambarIkon(Ikon.berkas, ukuran: 16),
        const SizedBox(width: 8),
        Flexible(child: Text(nama, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600))),
        const SizedBox(width: 8),
        Text(context.t.ukuran(ukuran), style: Huruf.kecil.w(w.redup)),
      ],
    );
  }
}
