library;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

/// Kolom tulis di dok, tinggi 54 sampai 160.
class KolomTulis extends StatelessWidget {
  const KolomTulis({super.key, required this.isi, required this.petunjuk, required this.onKirim, this.fokus, this.mati = false, this.onUbah});
  final TextEditingController isi;
  final FocusNode? fokus;
  final String petunjuk;

  /// Dipanggil hanya kalau ada isinya.
  final VoidCallback? onKirim;
  final VoidCallback? onUbah;
  final bool mati;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return _BerbingkaiFokus(
      fokus: fokus,
      batas: const BoxConstraints(minHeight: 54, maxHeight: 160),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              controller: isi,
              focusNode: fokus,
              enabled: !mati,
              minLines: 1,
              maxLines: null,
              onChanged: onUbah == null ? null : (_) => onUbah!(),
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              style: Huruf.isi.w(w.teks),
              cursorColor: w.tautan,
              decoration: InputDecoration(
                border: InputBorder.none,
                isCollapsed: true,
                contentPadding: const EdgeInsets.fromLTRB(19, 14.5, 8, 14.5),
                hintText: petunjuk,
                hintStyle: Huruf.isi.w(w.redup),
                hintMaxLines: 1,
              ),
            ),
          ),
          ValueListenableBuilder(
            valueListenable: isi,
            builder: (context, v, _) => TombolKirim(onTap: mati || onKirim == null || v.text.trim().isEmpty ? null : onKirim),
          ),
        ],
      ),
    );
  }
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
  const TombolKirim({super.key, required this.onTap, this.ikon = Ikon.panahAtas, this.label});
  final VoidCallback? onTap;
  final Ikon ikon;
  final String? label;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Tekan(
      onTap: onTap,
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
