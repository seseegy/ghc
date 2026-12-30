library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';

import '../bagian/kerangka.dart';
import '../bagian/penampil.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../data/simpanan.dart' show Foto;
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'coret.dart';
import 'rute.dart';

/// Gambar yang belum dikirim, sebesar layar: bisa dihapus dari pesan, atau dicoret dulu.
class LayarGambarDraft extends StatefulWidget {
  const LayarGambarDraft({super.key, required this.foto, this.awal = 0, required this.onHapus, required this.onGanti});
  final List<Foto> foto;
  final int awal;
  final ValueChanged<Foto> onHapus;
  final void Function(Foto lama, Foto baru) onGanti;
  @override
  State<LayarGambarDraft> createState() => _LayarGambarDraftState();
}

class _LayarGambarDraftState extends State<LayarGambarDraft> {
  late final _foto = [...widget.foto];
  late int _ke = widget.awal;

  void _hapus() {
    final f = _foto[_ke];
    widget.onHapus(f);
    if (_foto.length == 1) return Navigator.of(context).pop();
    setState(() {
      _foto.removeAt(_ke);
      if (_ke == _foto.length) _ke--;
    });
  }

  Future<void> _coret() async {
    final lama = _foto[_ke], n = Navigator.of(context);
    final baru = await buka<Foto>(context, LayarCoret(foto: lama, sub: _foto.length > 1 ? context.t.keDari(_ke + 1, _foto.length) : null));
    if (baru == null) return;
    // Berkas gambar lama ikut dibuang bersama draftnya, jadi layar ini tidak menampilkannya lagi.
    widget.onGanti(lama, baru);
    if (mounted) n.pop();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, n = _foto.length;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.gambarSatu, sub: n > 1 ? t.keDari(_ke + 1, n) : null),
      isi: PenampilGambar(
        // Setelah satu dihapus, penampilnya mulai lagi dari gambar yang menggantikan tempatnya.
        key: ValueKey(n),
        jumlah: n,
        awal: _ke,
        saatKe: (i) => setState(() => _ke = i),
        gambar: (context, i) => Image.file(
          File(_foto[i].jalur),
          fit: BoxFit.contain,
          gaplessPlayback: true,
          errorBuilder: (context, _, _) => Center(child: Text(t.gambarHilang, textAlign: TextAlign.center, style: Huruf.isi.w(context.w.redup))),
        ),
      ),
      dok: IsiDok(
        'gambar-draft',
        TombolBerdua(
          Tombol(t.hapus, jenis: JenisTombol.bahaya, ikon: Ikon.hapus, onTap: _hapus),
          Tombol(t.coret, jenis: JenisTombol.utama, tinggi: 48, ikon: Ikon.pensil, onTap: () => unawaited(_coret())),
        ),
      ),
    );
  }
}
