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

  Future<void> _keluarkan(Future<void> Function(String nama, String mime, Uint8List isi) apa) async {
    final isi = _isi[_ke];
    if (isi == null || _sibuk) return;
    final app = Lingkup.baca(context), t = context.t;
    final (mime, akhiran) = jenisGambar(isi);
    final kini = DateTime.now();
    String dua(int n) => '$n'.padLeft(2, '0');
    setState(() => _sibuk = true);
    try {
      await apa('griphub-${kini.year}${dua(kini.month)}${dua(kini.day)}-${dua(kini.hour)}${dua(kini.minute)}${dua(kini.second)}.$akhiran', mime, isi);
    } on PlatformException {
      app.beriTahu(t.gambarGagalSimpan);
    }
    if (mounted) setState(() => _sibuk = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, app = Lingkup.baca(context), n = widget.asal.length;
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
          Tombol(t.simpan, ikon: Ikon.unduh, onTap: !ada ? null : () => unawaited(_keluarkan((nama, mime, isi) async {
                if (await app.hp.simpanBerkas(nama, mime, isi)) app.beriTahu(t.gambarTersimpan);
              }))),
          Tombol(t.bagikan, ikon: Ikon.bagikan, onTap: !ada ? null : () => unawaited(_keluarkan(app.hp.bagikanBerkas))),
        ),
      ),
    );
  }
}
