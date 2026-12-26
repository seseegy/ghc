/// Gambar dari internet yang disebut di dalam jawaban. Alamatnya ditulis agent, dan membukanya memberi tahu situs itu
/// bahwa ada yang membaca. Karena itu gambarnya baru dimuat setelah ditekan, dan situsnya disebut lebih dulu.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/uraian.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'barang.dart';
import 'memuat.dart';
import 'tekan.dart';

class GambarJauh extends StatefulWidget {
  const GambarJauh(this.b, {super.key, required this.aksi});
  final BlokGambar b;
  final AksiChat aksi;

  /// Yang sudah ditekan selama app terbuka, supaya tidak perlu ditekan lagi setelah digulir.
  static final dibuka = <String>{};
  @override
  State<GambarJauh> createState() => _GambarJauhState();
}

class _GambarJauhState extends State<GambarJauh> {
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t, b = widget.b;
    final situs = Uri.tryParse(b.alamat)?.host ?? '';
    // Hanya https, dan tidak ke alamat yang tidak terbaca sebagai situs.
    final bisa = b.alamat.startsWith('https://') && situs.isNotEmpty;
    if (bisa && GambarJauh.dibuka.contains(b.alamat)) {
      final gambar = ResizeImage(NetworkImage(b.alamat), width: 1080);
      return Semantics(
        image: true,
        label: b.nama.isEmpty ? t.gambarSatu : b.nama,
        child: GestureDetector(
          onTap: widget.aksi.tautan == null ? null : () => widget.aksi.tautan!(b.alamat),
          child: ClipRRect(
            borderRadius: Sudut.diRel,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 360, minHeight: 48),
              child: Image(
                image: gambar,
                fit: BoxFit.contain,
                alignment: Alignment.centerLeft,
                loadingBuilder: (_, anak, x) => x == null ? anak : const SizedBox(height: 96, child: Center(child: Memuat())),
                errorBuilder: (context, _, _) => _kartu(context, t.gambarGagal, () {
                  unawaited(gambar.evict());
                  setState(() => GambarJauh.dibuka.remove(b.alamat));
                }),
              ),
            ),
          ),
        ),
      );
    }
    return _kartu(context, bisa ? t.gambarDari(situs) : (b.web ? b.alamat : t.gambarServer(b.alamat)), bisa ? () => setState(() => GambarJauh.dibuka.add(b.alamat)) : null, warna: w.redup);
  }

  Widget _kartu(BuildContext context, String sub, VoidCallback? onTap, {Color? warna}) {
    final w = context.w;
    final nama = widget.b.nama.isEmpty ? context.t.gambarSatu : widget.b.nama;
    return Tekan(
      onTap: onTap,
      tombol: onTap != null,
      skala: .985,
      child: Container(
        constraints: const BoxConstraints(minHeight: 48),
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 11),
        decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
        child: Row(
          children: [
            const GambarIkon(Ikon.gambar, ukuran: 20),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [Text(nama, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.isi.w(w.teks)), Text(sub, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(warna ?? w.gagal))],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
