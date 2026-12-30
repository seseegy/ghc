library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../aplikasi.dart';
import '../bahasa/teks.dart';
import '../data/simpanan.dart' show Foto;
import '../hp.dart' show Hp;
import '../keadaan/chat.dart' show gabungTempelan, tempelanPanjang;
import '../layar/dok_sambungan.dart' show bukaPilihan;
import '../layar/gambar_draft.dart';
import '../layar/pilih_teks.dart';
import '../layar/rute.dart';
import '../protokol/pesan.dart' show Batas;
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'isi_dok.dart';
import 'salin.dart';
import 'tekan.dart';

/// Kolom tulis di dok, tinggi 54 sampai 160.
class KolomTulis extends StatefulWidget {
  const KolomTulis({super.key, required this.isi, required this.petunjuk, required this.onKirim, this.onNanti, this.fokus, this.mati = false, this.onUbah, this.foto = const [], this.onFoto, this.berkas = false, this.tempelan = const [], this.onTempelan});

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

  /// Tombol kirim ditahan. Null: server ini tidak mengenal jadwal.
  final VoidCallback? onNanti;
  final VoidCallback? onUbah;
  final bool mati;

  @override
  State<KolomTulis> createState() => KolomTulisState();
}

class KolomTulisState extends State<KolomTulis> {
  List<Foto> get foto => widget.foto;
  List<String> get tempelan => widget.tempelan;
  TextEditingController get isi => widget.isi;

  /// Gambar dari Papan klip, stiker, atau GIF di keyboard. Tanpa ini keyboard menganggap kolomnya hanya menerima teks.
  late final _dariKeyboard = ContentInsertionConfiguration(
    allowedMimeTypes: const ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    onContentInserted: (x) => unawaited(_sisipkan(x)),
  );

  /// Gambar dari keyboard masuk satu per satu: stiker yang ditekan cepat beruntun tidak boleh saling menimpa.
  Future<void> _antre = Future.value();

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final baris = Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          if (widget.onFoto != null) Padding(padding: const EdgeInsets.only(left: 5, bottom: 5), child: TombolIkon(widget.berkas ? Ikon.klip : Ikon.gambar, label: widget.berkas ? context.t.lampirkan : context.t.lampirkanGambar, ukuran: 21, onTap: widget.mati || foto.length >= Batas.gambarSekali ? null : () => unawaited(pilihLampiran(context)))),
          Expanded(
            child: TextField(
              controller: isi,
              focusNode: widget.fokus,
              enabled: !widget.mati,
              minLines: 1,
              maxLines: null,
              onChanged: widget.onUbah == null ? null : (_) => widget.onUbah!(),
              inputFormatters: widget.onTempelan == null ? null : [_PenangkapTempelan((x) => widget.onTempelan!([...tempelan, x]))],
              contentInsertionConfiguration: widget.onFoto == null ? null : _dariKeyboard,
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              style: Huruf.isi.w(w.teks),
              cursorColor: w.tautan,
              decoration: InputDecoration(
                border: InputBorder.none,
                isCollapsed: true,
                contentPadding: EdgeInsets.fromLTRB(widget.onFoto == null ? 19 : 6, 14.5, 8, 14.5),
                hintText: widget.petunjuk,
                hintStyle: Huruf.isi.w(w.redup),
                hintMaxLines: 1,
              ),
            ),
          ),
          ValueListenableBuilder(
            valueListenable: isi,
            builder: (context, v, _) {
              final kosong = widget.mati || widget.onKirim == null || (v.text.trim().isEmpty && foto.isEmpty && tempelan.isEmpty);
              return TombolKirim(onTap: kosong ? null : widget.onKirim, onTahan: kosong ? null : widget.onNanti);
            },
          ),
        ],
      );
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (foto.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: DeretFoto(foto, onHapus: _tanpa, onBuka: (f) => _lihat(context, f))),
        for (final (i, x) in tempelan.indexed) Padding(padding: const EdgeInsets.only(bottom: 8), child: _KartuTempelan(x, onHapus: () => _hapusTempelan(i), onTap: () => _bukaTempelan(context, i))),
        _BerbingkaiFokus(fokus: widget.fokus, batas: const BoxConstraints(minHeight: 54, maxHeight: 160), child: baris),
      ],
    );
  }

  void _tanpa(Foto f) => widget.onFoto!([for (final x in foto) if (x.sha != f.sha) x]);

  /// Kolom ini bisa hilang selagi gambarnya dilihat atau dicoret, misalnya karena agent bertanya. Perubahannya tetap masuk
  /// ke draft yang sama, dihitung dari keadaan terakhir yang diketahui.
  void _lihat(BuildContext context, Foto f) {
    final onFoto = widget.onFoto!;
    var kini = foto;
    void ubah(List<Foto> Function(List<Foto> semula) jadi) => onFoto(kini = jadi(mounted ? foto : kini));

    final gambar = [for (final x in foto) if (!x.berkas) x];
    unawaited(buka(context, LayarGambarDraft(
      foto: gambar,
      awal: gambar.indexWhere((x) => x.sha == f.sha),
      onHapus: (x) => ubah((l) => [for (final y in l) if (y.sha != x.sha) y]),
      // Kalau yang lama sudah tidak ada di draft, coretannya tetap dilampirkan, bukan hilang.
      onGanti: (lama, baru) => ubah((l) => l.any((y) => y.sha == lama.sha) ? [for (final y in l) y.sha == lama.sha ? baru : y] : [...l, baru].take(Batas.gambarSekali).toList()),
    )));
  }

  void _hapusTempelan(int i) => widget.onTempelan!([for (final (n, x) in tempelan.indexed) if (n != i) x]);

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

  Future<void> pilihLampiran(BuildContext context) async {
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
          if (widget.berkas) BarisMenu(ikon: Ikon.berkas, judul: t.lampirkanBerkas, sub: t.lampirkanBerkasIsi, onTap: () {
            tutup();
            unawaited(_ambil(app, app.hp.pilihBerkas, berkas: true));
          }),
        ]);
  }

  Future<void> _ambil(Aplikasi app, Future<List<Foto?>> Function(int paling) dari, {bool berkas = false}) async {
    final semula = widget;
    try {
      final baru = await dari(Batas.gambarSekali - foto.length);
      // Lampirannya bisa sudah berubah selagi menunggu, dan layarnya bisa sudah ditinggalkan.
      final kini = mounted ? widget : semula;
      final semua = app.tambahFoto(kini.foto, baru, berkas: berkas);
      if (semua.length != kini.foto.length) kini.onFoto!(semua);
    } on PlatformException {
      app.beriTahu(berkas ? app.teks.berkasTakTerbaca : app.teks.gambarTakTerbaca);
    }
  }

  Future<void> _sisipkan(KeyboardInsertedContent x) async {
    final app = Lingkup.baca(context), sebelum = _antre, selesai = Completer<void>();
    _antre = selesai.future;
    await sebelum;
    try {
      if (mounted && foto.length >= Batas.gambarSekali) return app.beriTahu(app.teks.lampiranPaling(Batas.gambarSekali));
      final f = await _baca(app.hp, x);
      if (f == null) return app.beriTahu(app.teks.gambarKeyboardTakTerbaca);
      await _ambil(app, (_) async => [f]);
      // Yang berikutnya melihat daftar yang sudah memuat gambar ini.
      await WidgetsBinding.instance.endOfFrame;
    } finally {
      selesai.complete();
    }
  }

  /// Izin membaca alamatnya sering sudah dicabut keyboard begitu isinya diserahkan. Isi yang ikut diserahkan lalu dipakai.
  static Future<Foto?> _baca(Hp hp, KeyboardInsertedContent x) async {
    for (final cara in [if (x.uri.isNotEmpty) () => hp.gambarDariUri(x.uri), if (x.hasData) () => hp.gambarDariIsi(x.data!)]) {
      try {
        if (await cara() case final f?) return f;
      } on PlatformException {
        // Dicoba cara berikutnya; kalau habis, pengguna diberi tahu.
      }
    }
    return null;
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

/// Lampiran yang akan dikirim. Gambarnya ditekan untuk dilihat; menghapus hanya lewat tandanya sendiri di sudut.
class DeretFoto extends StatelessWidget {
  const DeretFoto(this.foto, {super.key, required this.onHapus, required this.onBuka});
  final List<Foto> foto;
  final ValueChanged<Foto> onHapus, onBuka;

  /// Tombol hapusnya menjorok sejauh ini ke luar sudut, supaya area sentuhnya 48 dan gambarnya tetap mudah ditekan.
  static const _sisi = 84.0, _jorok = 8.0, _sentuh = 48.0;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t, banyak = foto.where((x) => !x.berkas).length;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final (i, f) in foto.indexed)
            SizedBox(
              key: ValueKey(f.sha),
              width: (f.berkas ? 168 : _sisi) + _jorok,
              height: _sisi + _jorok,
              child: Stack(
                children: [
                  Positioned(left: 0, right: _jorok, top: _jorok, bottom: 0, child: _isi(context, f, foto.take(i + 1).where((x) => !x.berkas).length, banyak)),
                  Positioned(
                    right: 0,
                    top: 0,
                    child: Tekan(
                      onTap: () => onHapus(f),
                      label: f.nama == null ? t.hapusGambar(foto.take(i + 1).where((x) => !x.berkas).length) : t.hapusBerkas(f.nama!),
                      child: SizedBox.square(
                        dimension: _sentuh,
                        child: Center(child: Container(width: 26, height: 26, decoration: BoxDecoration(color: w.latar.withValues(alpha: .88), shape: BoxShape.circle), child: Center(child: GambarIkon(Ikon.silang, ukuran: 14, warna: w.teks, tebal: 2.6)))),
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _isi(BuildContext context, Foto f, int ke, int banyak) {
    final w = context.w, t = context.t;
    final isi = ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: f.berkas ? _berkas(context, f) : ColoredBox(color: w.tombol, child: Image.file(File(f.jalur), fit: BoxFit.cover, cacheWidth: 252, errorBuilder: (_, _, _) => const Center(child: GambarIkon(Ikon.gambar, ukuran: 22)))),
    );
    if (f.berkas) return isi;
    return Tekan(
      onTap: () => onBuka(f),
      label: [t.bukaGambar(ke, banyak), if (f.dicoret) t.dicoret].join(', '),
      child: Stack(
        fit: StackFit.expand,
        children: [
          isi,
          if (f.dicoret) Positioned(left: 5, bottom: 5, child: Container(width: 22, height: 22, decoration: BoxDecoration(color: w.aksi, shape: BoxShape.circle), child: Center(child: GambarIkon(Ikon.pensil, ukuran: 12, warna: w.diAksi, tebal: 2.4)))),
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
  const KolomCatatan({super.key, required this.isi, required this.petunjuk, this.fokus, this.biasa = false});

  /// Bukan jawaban atas pertanyaan agent, jadi tepinya tidak kuning.
  final bool biasa;
  final TextEditingController isi;
  final FocusNode? fokus;
  final String petunjuk;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Container(
      constraints: const BoxConstraints(minHeight: 84, maxHeight: 180),
      decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(20), border: Border.all(color: biasa ? w.garis : w.tanya)),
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
  const TombolKirim({super.key, required this.onTap, this.onTahan, this.ikon = Ikon.panahAtas, this.label});
  final VoidCallback? onTap, onTahan;
  final Ikon ikon;
  final String? label;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Tekan(
      onTap: onTap,
      onLongPress: onTahan,
      label: label ?? context.t.kirim,
      petunjuk: onTahan == null ? null : context.t.kirimNantiPetunjuk,
      sentuh: const Size(52, 52),
      child: AnimatedOpacity(
        duration: Gerak.cepat,
        opacity: onTap == null ? .45 : 1,
        child: Container(width: 40, height: 40, decoration: BoxDecoration(color: w.aksi, borderRadius: BorderRadius.circular(14)), child: Center(child: GambarIkon(ikon, ukuran: 20, warna: w.diAksi, tebal: 2.4))),
      ),
    );
  }
}

/// Kolom tulis sederhana dengan tombol kirim, tanpa lampiran dan saran. [onKirim] mengembalikan salah bila gagal, dan
/// tulisannya tetap ada.
class KolomKirim extends StatefulWidget {
  const KolomKirim({super.key, required this.petunjuk, required this.onKirim});
  final String petunjuk;

  /// Null: sedang tidak bisa mengirim.
  final Future<bool> Function(String teks)? onKirim;
  @override
  State<KolomKirim> createState() => _KolomKirimState();
}

class _KolomKirimState extends State<KolomKirim> {
  final _isi = TextEditingController(), _fokus = FocusNode();
  bool _sibuk = false;

  @override
  void dispose() {
    _isi.dispose();
    _fokus.dispose();
    super.dispose();
  }

  Future<void> _kirim() async {
    final teks = _isi.text.trim();
    if (teks.isEmpty || _sibuk) return;
    setState(() => _sibuk = true);
    final jadi = await widget.onKirim!(teks);
    if (!mounted) return;
    if (jadi) {
      _isi.clear();
      _fokus.unfocus();
    }
    setState(() => _sibuk = false);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return _BerbingkaiFokus(
      fokus: _fokus,
      batas: const BoxConstraints(minHeight: 54, maxHeight: 160),
      tepi: const EdgeInsets.fromLTRB(18, 0, 4, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              controller: _isi,
              focusNode: _fokus,
              minLines: 1,
              maxLines: null,
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              inputFormatters: [LengthLimitingTextInputFormatter(20000)],
              style: Huruf.isi.w(w.teks),
              cursorColor: w.tautan,
              decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, contentPadding: const EdgeInsets.symmetric(vertical: 14), hintText: widget.petunjuk, hintStyle: Huruf.isi.w(w.redup), hintMaxLines: 1),
            ),
          ),
          Padding(padding: const EdgeInsets.only(left: 2, bottom: 3), child: ListenableBuilder(listenable: _isi, builder: (_, _) => TombolKirim(onTap: widget.onKirim == null || _sibuk || _isi.text.trim().isEmpty ? null : () => unawaited(_kirim())))),
        ],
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
