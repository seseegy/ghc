library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../aplikasi.dart';
import '../bahasa/teks.dart';
import '../data/simpanan.dart' show Foto;
import '../keadaan/chat.dart' show gabungTempelan, tempelanPanjang;
import '../layar/dok_sambungan.dart' show bukaPilihan;
import '../layar/pilih_teks.dart';
import '../layar/rute.dart';
import '../protokol/pesan.dart' show Batas;
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'isi_dok.dart';
import 'salin.dart';
import 'tekan.dart';

/// Kolom tulis di dok, tinggi 54 sampai 160.
class KolomTulis extends StatelessWidget {
  const KolomTulis({super.key, required this.isi, required this.petunjuk, required this.onKirim, this.onTahanKirim, this.saran = const [], this.fokus, this.mati = false, this.onUbah, this.foto = const [], this.onFoto, this.berkas = false, this.tempelan = const [], this.onTempelan});

  /// Teks panjang yang ditempel. [onTempelan] null berarti semuanya tetap masuk kolom.
  final List<String> tempelan;
  final ValueChanged<List<String>>? onTempelan;

  /// Server ini juga menerima berkas selain gambar.
  final bool berkas;
  final TextEditingController isi;

  /// Gambar yang ikut dikirim. [onFoto] null berarti kolom ini tidak menerima gambar.
  final List<Foto> foto;
  final ValueChanged<List<Foto>>? onFoto;
  final FocusNode? fokus;
  final String petunjuk;

  /// Dipanggil hanya kalau ada isinya.
  final VoidCallback? onKirim;

  /// Tekan lama tombol kirim (mis. untuk "Kirim nanti…" / jadwal).
  final VoidCallback? onTahanKirim;

  /// Saran prompt lanjutan (Draft 11); mengetuk hanya mengisi kolom, tidak langsung mengirim.
  final List<({String text, String from})> saran;
  final VoidCallback? onUbah;
  final bool mati;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final baris = Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (onFoto != null) Padding(padding: const EdgeInsets.only(left: 5, bottom: 5), child: TombolIkon(berkas ? Ikon.klip : Ikon.gambar, label: berkas ? context.t.lampirkan : context.t.lampirkanGambar, ukuran: 21, onTap: mati || foto.length >= Batas.gambarSekali ? null : () => unawaited(_pilih(context)))),
          Expanded(
            child: TextField(
              controller: isi,
              focusNode: fokus,
              enabled: !mati,
              minLines: 1,
              maxLines: null,
              onChanged: onUbah == null ? null : (_) => onUbah!(),
              inputFormatters: onTempelan == null ? null : [_PenangkapTempelan((x) => onTempelan!([...tempelan, x]))],
              contentInsertionConfiguration: (onFoto == null || mati)
                  ? null
                  : ContentInsertionConfiguration(
                      allowedMimeTypes: const ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
                      onContentInserted: (isi) => unawaited(_sisipKeyboard(context, isi)),
                    ),
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              style: Huruf.isi.w(w.teks),
              cursorColor: w.tautan,
              decoration: InputDecoration(
                border: InputBorder.none,
                isCollapsed: true,
                contentPadding: EdgeInsets.fromLTRB(onFoto == null ? 19 : 6, 14.5, 8, 14.5),
                hintText: petunjuk,
                hintStyle: Huruf.isi.w(w.redup),
                hintMaxLines: 1,
              ),
            ),
          ),
          ValueListenableBuilder(
            valueListenable: isi,
            builder: (context, v, _) {
              final boleh = !mati && onKirim != null && (v.text.trim().isNotEmpty || foto.isNotEmpty || tempelan.isEmpty == false);
              return TombolKirim(
                onTap: boleh ? onKirim : null,
                onLongPress: !mati && onTahanKirim != null && v.text.trim().isNotEmpty ? onTahanKirim : null,
              );
            },
          ),
        ],
      );
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (saran.isNotEmpty)
          ValueListenableBuilder(
            valueListenable: isi,
            builder: (context, v, _) {
              if (v.text.isNotEmpty || mati) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final (i, x) in saran.indexed)
                        Padding(
                          padding: EdgeInsets.only(left: i == 0 ? 0 : 6),
                          child: Tekan(
                            onTap: () {
                              isi.value = TextEditingValue(text: x.text, selection: TextSelection.collapsed(offset: x.text.length));
                              fokus?.requestFocus();
                            },
                            label: x.text,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                              decoration: BoxDecoration(color: w.tombol, borderRadius: BorderRadius.circular(14), border: Border.all(color: w.garis)),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (x.from == 'model') Padding(padding: const EdgeInsets.only(right: 5), child: Text('✦', style: Huruf.kecil.w(w.tautan))),
                                  ConstrainedBox(
                                    constraints: const BoxConstraints(maxWidth: 240),
                                    child: Text(x.text, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.teks)),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              );
            },
          ),
        if (foto.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: DeretFoto(foto, onHapus: (f) => onFoto!([for (final x in foto) if (x.sha != f.sha) x]))),
        for (final (i, x) in tempelan.indexed) Padding(padding: const EdgeInsets.only(bottom: 8), child: _KartuTempelan(x, onHapus: () => _hapusTempelan(i), onTap: () => _bukaTempelan(context, i))),
        _BerbingkaiFokus(fokus: fokus, batas: const BoxConstraints(minHeight: 54, maxHeight: 160), child: baris),
      ],
    );
  }

  void _hapusTempelan(int i) => onTempelan!([for (final (n, x) in tempelan.indexed) if (n != i) x]);

  void _bukaTempelan(BuildContext context, int i) {
    final t = context.t, x = tempelan[i];
    unawaited(bukaPilihan(context, judul: t.tempelan('\n'.allMatches(x).length + 1), isi: (tutup) => [
          BarisMenu(ikon: Ikon.berkas, judul: t.lihatIsi, onTap: () {
            tutup();
            unawaited(buka(context, LayarPilihTeks(x, mono: true)));
          }),
          BarisMenu(ikon: Ikon.pensil, judul: t.tempelanKolom, sub: t.tempelanKolomIsi, onTap: () {
            tutup();
            final teks = gabungTempelan(isi.text, [x]);
            _hapusTempelan(i);
            isi.value = TextEditingValue(text: teks, selection: TextSelection.collapsed(offset: teks.length));
          }),
          BarisMenu(ikon: Ikon.hapus, warnaIkon: context.w.gagal, judul: t.hapus, onTap: () {
            tutup();
            _hapusTempelan(i);
          }),
        ]));
  }

  Future<void> _pilih(BuildContext context) async {
    final app = Lingkup.baca(context), t = context.t;
    var tempel = false;
    try {
      tempel = await app.hp.adaGambarTempelan();
    } catch (_) {
      // Tanpa itu, pilihannya saja yang tidak ditawarkan.
    }
    if (!context.mounted) return;
    await bukaPilihan(context, judul: t.lampirkan, isi: (tutup) => [
          BarisMenu(ikon: Ikon.gambar, judul: t.gambarSatu, sub: t.lampirkanGambarIsi, onTap: () {
            tutup();
            unawaited(_ambil(app, app.hp.pilihGambar));
          }),
          BarisMenu(ikon: Ikon.kamera, judul: t.potret, sub: t.potretIsi, onTap: () {
            tutup();
            unawaited(_ambil(app, (_) async {
              final x = await app.hp.potret();
              if (x == null) app.beriTahu(t.potretDitolak);
              return x ?? const [];
            }));
          }),
          if (tempel) BarisMenu(ikon: Ikon.papanKlip, judul: t.tempelGambar, sub: t.tempelGambarIsi, onTap: () {
            tutup();
            unawaited(_ambil(app, app.hp.gambarTempelan));
          }),
          if (berkas) BarisMenu(ikon: Ikon.berkas, judul: t.lampirkanBerkas, sub: t.lampirkanBerkasIsi, onTap: () {
            tutup();
            unawaited(_ambil(app, app.hp.pilihBerkas, berkas: true));
          }),
        ]);
  }

  Future<void> _ambil(Aplikasi app, Future<List<Foto?>> Function(int paling) dari, {bool berkas = false}) async {
    final n = Batas.gambarSekali - foto.length;
    try {
      final semua = app.tambahFoto(foto, await dari(n), berkas: berkas);
      if (semua.length != foto.length) onFoto!(semua);
    } on PlatformException {
      app.beriTahu(berkas ? app.teks.berkasTakTerbaca : app.teks.gambarTakTerbaca);
    }
  }

  Future<void> _sisipKeyboard(BuildContext context, KeyboardInsertedContent isi) async {
    final app = Lingkup.baca(context);
    if (isi.uri.isEmpty && (isi.data == null || isi.data!.isEmpty)) {
      app.beriTahu(app.teks.gambarTakTerbaca);
      return;
    }
    await _ambil(app, (_) async {
      Foto? hasil;
      if (isi.data != null && isi.data!.isNotEmpty) {
        hasil = await app.hp.gambarDariBytes(isi.data!);
      }
      if (hasil == null && isi.uri.isNotEmpty) {
        hasil = await app.hp.gambarDariUri(isi.uri);
      }
      return [hasil];
    });
  }
}

/// Satu sisipan yang panjang tidak masuk kolom, melainkan menjadi kartu. Yang diisi program tidak lewat sini.
class _PenangkapTempelan extends TextInputFormatter {
  _PenangkapTempelan(this.tangkap);
  final ValueChanged<String> tangkap;
  @override
  TextEditingValue formatEditUpdate(TextEditingValue lama, TextEditingValue baru) {
    final a = lama.text, b = baru.text;
    final pilih = lama.selection.isValid ? lama.selection : TextSelection.collapsed(offset: a.length);
    if (b.length - (a.length - (pilih.end - pilih.start)) < tempelanPanjang) return baru;
    final depan = a.substring(0, pilih.start), belakang = a.substring(pilih.end);
    if (!b.startsWith(depan) || !b.endsWith(belakang)) return baru;
    tangkap(b.substring(depan.length, b.length - belakang.length));
    return TextEditingValue(text: '$depan$belakang', selection: TextSelection.collapsed(offset: depan.length));
  }
}

class _KartuTempelan extends StatelessWidget {
  const _KartuTempelan(this.teks, {required this.onTap, required this.onHapus});
  final String teks;
  final VoidCallback onTap, onHapus;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final awal = teks.trimLeft(), judul = t.tempelan('\n'.allMatches(teks).length + 1);
    return Container(
      decoration: BoxDecoration(color: w.tombol, borderRadius: BorderRadius.circular(16)),
      child: Row(children: [
        Expanded(
          child: Tekan(
            onTap: onTap,
            skala: .985,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 9, 4, 9),
              child: Row(children: [
                const GambarIkon(Ikon.papanKlip, ukuran: 18),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(judul, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
                    Text(awal.substring(0, awal.length.clamp(0, 120)).split('\n').first, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.monoKecil.w(w.redup)),
                  ]),
                ),
              ]),
            ),
          ),
        ),
        TombolIkon(Ikon.silang, label: t.hapusBerkas(judul), ukuran: 16, onTap: onHapus),
      ]),
    );
  }
}

/// Gambar kecil yang akan dikirim, masing-masing dengan tombol hapus.
class DeretFoto extends StatelessWidget {
  const DeretFoto(this.foto, {super.key, required this.onHapus});
  final List<Foto> foto;
  final ValueChanged<Foto> onHapus;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final (i, f) in foto.indexed)
            Padding(
              padding: EdgeInsets.only(left: i == 0 ? 0 : 8),
              child: Tekan(
                onTap: () => onHapus(f),
                label: f.nama == null ? t.hapusGambar(foto.take(i + 1).where((x) => !x.berkas).length) : t.hapusBerkas(f.nama!),
                child: SizedBox(
                  width: f.berkas ? 168 : 72,
                  height: 72,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(16),
                        child: f.nama != null ? _berkas(context, f) : ColoredBox(color: w.tombol, child: Image.file(File(f.jalur), fit: BoxFit.cover, cacheWidth: 216, errorBuilder: (_, _, _) => const Center(child: GambarIkon(Ikon.gambar, ukuran: 22)))),
                      ),
                      Positioned(right: 5, top: 5, child: Container(width: 24, height: 24, decoration: BoxDecoration(color: w.latar.withValues(alpha: .8), shape: BoxShape.circle), child: Center(child: GambarIkon(Ikon.silang, ukuran: 13, warna: w.teks, tebal: 2.6)))),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

Widget _berkas(BuildContext context, Foto f) {
  final w = context.w;
  return Container(
    color: w.tombol,
    padding: const EdgeInsets.fromLTRB(14, 10, 32, 10),
    child: Column(
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(f.nama!, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
        Text(context.t.ukuran(f.ukuran), maxLines: 1, style: Huruf.kecil.w(w.redup)),
      ],
    ),
  );
}

/// Kolom arahan di dalam kartu pertanyaan, tanpa tombol kirim sendiri.
class KolomCatatan extends StatelessWidget {
  const KolomCatatan({super.key, required this.isi, required this.petunjuk, this.fokus});
  final TextEditingController isi;
  final FocusNode? fokus;
  final String petunjuk;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Container(
      constraints: const BoxConstraints(minHeight: 84, maxHeight: 180),
      decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(20), border: Border.all(color: w.tanya)),
      child: TextField(
        controller: isi,
        focusNode: fokus,
        minLines: 2,
        maxLines: null,
        keyboardType: TextInputType.multiline,
        textCapitalization: TextCapitalization.sentences,
        style: Huruf.isi.w(w.teks),
        cursorColor: w.tautan,
        decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, contentPadding: const EdgeInsets.fromLTRB(18, 14, 18, 14), hintText: petunjuk, hintStyle: Huruf.isi.w(w.redup), hintMaxLines: 3),
      ),
    );
  }
}

class TombolKirim extends StatelessWidget {
  const TombolKirim({super.key, required this.onTap, this.onLongPress, this.ikon = Ikon.panahAtas, this.label});
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final Ikon ikon;
  final String? label;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Tekan(
      onTap: onTap,
      onLongPress: onLongPress,
      label: label ?? context.t.kirim,
      sentuh: const Size(52, 52),
      child: AnimatedOpacity(
        duration: Gerak.cepat,
        opacity: onTap == null ? .45 : 1,
        child: Container(width: 40, height: 40, decoration: BoxDecoration(color: w.aksi, borderRadius: BorderRadius.circular(14)), child: Center(child: GambarIkon(ikon, ukuran: 20, warna: w.diAksi, tebal: 2.4))),
      ),
    );
  }
}

/// Kolom satu baris, misalnya untuk mencari folder atau menulis alamat.
class KolomSatu extends StatelessWidget {
  const KolomSatu({super.key, required this.isi, required this.petunjuk, this.fokus, this.ikon, this.onUbah, this.onSelesai, this.mono = false, this.angka = false});
  final TextEditingController isi;
  final FocusNode? fokus;
  final String petunjuk;
  final Ikon? ikon;
  final ValueChanged<String>? onUbah, onSelesai;
  final bool mono, angka;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final gaya = mono ? Huruf.mono : Huruf.isi;
    return _BerbingkaiFokus(
      fokus: fokus,
      batas: const BoxConstraints(minHeight: 54),
      tepi: const EdgeInsets.symmetric(horizontal: 18),
      child: Row(
        children: [
          if (ikon != null) ...[GambarIkon(ikon!, ukuran: 18), const SizedBox(width: 12)],
          Expanded(
            child: TextField(
              controller: isi,
              focusNode: fokus,
              maxLines: 1,
              autocorrect: false,
              enableSuggestions: false,
              onChanged: onUbah,
              onSubmitted: onSelesai,
              textInputAction: onSelesai == null ? TextInputAction.search : TextInputAction.go,
              keyboardType: angka ? const TextInputType.numberWithOptions(decimal: true) : (mono ? TextInputType.url : TextInputType.text),
              inputFormatters: [FilteringTextInputFormatter.singleLineFormatter],
              style: gaya.w(w.teks),
              cursorColor: w.tautan,
              decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, contentPadding: const EdgeInsets.symmetric(vertical: 14), hintText: petunjuk, hintStyle: gaya.w(w.redup), hintMaxLines: 1),
            ),
          ),
        ],
      ),
    );
  }
}

/// Bingkai kolom; warnanya berganti selama kolomnya dipakai.
class _BerbingkaiFokus extends StatelessWidget {
  const _BerbingkaiFokus({required this.fokus, required this.batas, required this.child, this.tepi});
  final FocusNode? fokus;
  final BoxConstraints batas;
  final EdgeInsets? tepi;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return ListenableBuilder(
      listenable: fokus ?? const AlwaysStoppedAnimation(0),
      child: child,
      builder: (context, anak) => Container(
        constraints: batas,
        padding: tepi,
        decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(20), border: Border.all(color: fokus?.hasFocus ?? false ? w.aksi : w.garis)),
        child: anak,
      ),
    );
  }
}
