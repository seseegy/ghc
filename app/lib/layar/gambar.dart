library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/kerangka.dart';
import '../bagian/lampiran.dart';
import '../bagian/penampil.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/gambar.dart';
import '../rupa/ikon.dart';

/// Menyimpan ke tempat yang dipilih pengguna, atau membuka menu bagikan Android.
Future<void> keluarkanGambar(Aplikasi app, Uint8List isi, {required bool simpan}) async {
  final (mime, akhiran) = jenisGambar(isi);
  final kini = DateTime.now();
  String dua(int n) => '$n'.padLeft(2, '0');
  final nama = 'griphub-${kini.year}${dua(kini.month)}${dua(kini.day)}-${dua(kini.hour)}${dua(kini.minute)}${dua(kini.second)}.$akhiran';
  try {
    if (!simpan) return await app.hp.bagikanBerkas(nama, mime, isi);
    if (await app.hp.simpanBerkas(nama, mime, isi)) app.beriTahu(app.teks.gambarTersimpan);
  } on PlatformException {
    app.beriTahu(app.teks.gambarGagalSimpan);
  }
}

/// Gambar di dalam chat, sebesar layar, dengan tombol untuk mengeluarkannya dari app.
class LayarGambar extends StatefulWidget {
  const LayarGambar({super.key, required this.pemuat, required this.chat, required this.asal, this.awal = 0, this.judul});
  final PemuatGambar pemuat;
  final String chat;
  final List<AsalGambar> asal;
  final int awal;
  final String? judul;
  @override
  State<LayarGambar> createState() => _LayarGambarState();
}

class _LayarGambarState extends State<LayarGambar> {
  late int _ke = widget.awal;
  final _isi = <int, Uint8List>{};
  bool _sibuk = false;

  Future<void> _keluarkan({required bool simpan}) async {
    final isi = _isi[_ke];
    if (isi == null || _sibuk) return;
    setState(() => _sibuk = true);
    await keluarkanGambar(Lingkup.baca(context), isi, simpan: simpan);
    if (mounted) setState(() => _sibuk = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, n = widget.asal.length;
    final ada = _isi[_ke] != null && !_sibuk;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: widget.judul ?? t.gambarSatu, sub: n > 1 ? t.keDari(_ke + 1, n) : null),
      isi: PenampilGambar(
        jumlah: n,
        awal: widget.awal,
        saatKe: (i) => setState(() => _ke = i),
        gambar: (context, i) => IsiGambar(widget.asal[i], pemuat: widget.pemuat, chat: widget.chat, onIsi: (x) {
          if (mounted && !identical(_isi[i], x)) setState(() => _isi[i] = x);
        }),
      ),
      dok: IsiDok(
        'gambar',
        TombolBerdua(
          Tombol(t.simpan, ikon: Ikon.unduh, onTap: !ada ? null : () => unawaited(_keluarkan(simpan: true))),
          Tombol(t.bagikan, ikon: Ikon.bagikan, onTap: !ada ? null : () => unawaited(_keluarkan(simpan: false))),
        ),
      ),
    );
  }
}
