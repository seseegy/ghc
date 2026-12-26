/// Saran nama berkas dan folder selama `@` diketik di kolom tulis.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

final _sebutan = RegExp(r'(?:^|\s)@([^\s@]*)$');

/// Kata sesudah `@` yang sedang diketik, tepat sebelum kursor. Alamat surel tidak dihitung.
({int dari, String kata})? sebutanDiketik(TextEditingValue v) {
  final k = v.selection.isValid && v.selection.isCollapsed ? v.selection.baseOffset : (v.selection.isValid ? -1 : v.text.length);
  if (k < 0 || k > v.text.length) return null;
  final m = _sebutan.firstMatch(v.text.substring(0, k));
  return m == null || m[1]!.length > 200 ? null : (dari: k - m[1]!.length, kata: m[1]!);
}

/// Mengganti kata yang diketik dengan [path]. Folder dibiarkan terbuka supaya isinya langsung disarankan.
TextEditingValue pilihSebutan(TextEditingValue v, String path) {
  final s = sebutanDiketik(v)!, ujung = s.dari + s.kata.length;
  final isi = path.endsWith('/') ? path : '$path ';
  final sisa = v.text.substring(ujung);
  return TextEditingValue(text: '${v.text.substring(0, s.dari)}$isi${isi.endsWith(' ') && sisa.startsWith(' ') ? sisa.substring(1) : sisa}', selection: TextSelection.collapsed(offset: s.dari + isi.length));
}

class SaranBerkas extends StatefulWidget {
  const SaranBerkas({super.key, required this.tulis, required this.server, this.chat, this.folder});
  final TextEditingController tulis;
  final Server server;

  /// Salah satunya: chat yang terbuka, atau folder untuk chat baru.
  final String? chat, folder;
  @override
  State<SaranBerkas> createState() => _SaranBerkasState();
}

class _SaranBerkasState extends State<SaranBerkas> {
  List<String> _ada = const [];
  String? _kata;
  Timer? _tunda;
  int _ke = 0;

  @override
  void initState() {
    super.initState();
    widget.tulis.addListener(_lihat);
  }

  @override
  void dispose() {
    _tunda?.cancel();
    widget.tulis.removeListener(_lihat);
    super.dispose();
  }

  void _lihat() {
    final s = widget.server;
    final kata = !s.bisa.contains('find') || !s.tersambung || (widget.chat == null && widget.folder == null) ? null : sebutanDiketik(widget.tulis.value)?.kata;
    if (kata == _kata) return;
    _kata = kata;
    _tunda?.cancel();
    final ke = ++_ke;
    if (kata == null) {
      if (_ada.isNotEmpty) setState(() => _ada = const []);
      return;
    }
    _tunda = Timer(const Duration(milliseconds: 140), () async {
      try {
        final d = await s.minta('files', {if (widget.chat != null) 'chat': widget.chat else 'folder': widget.folder, 'q': kata}) as Isi;
        if (mounted && ke == _ke) setState(() => _ada = (d['paths']! as List).cast());
      } catch (_) {
        // Saran saja: tanpa jawabannya nama berkas tetap bisa diketik sendiri.
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_ada.isEmpty) return const SizedBox.shrink();
    final w = context.w;
    final tinggi = MediaQuery.sizeOf(context).height - MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: (tinggi * .36).clamp(96, 264)),
        child: ListView(
          shrinkWrap: true,
          padding: EdgeInsets.zero,
          children: [
            for (final p in _ada)
              Tekan(
                skala: 1,
                onTap: () {
                  if (sebutanDiketik(widget.tulis.value) != null) widget.tulis.value = pilihSebutan(widget.tulis.value, p);
                },
                label: p,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 48),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                    child: Row(children: [GambarIkon(p.endsWith('/') ? Ikon.folder : Ikon.berkas, ukuran: 18), const SizedBox(width: 12), Expanded(child: _nama(p, w))]),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  static Widget _nama(String p, Warna w) {
    final polos = p.endsWith('/') ? p.substring(0, p.length - 1) : p, i = polos.lastIndexOf('/');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text(p.substring(i + 1), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.mono.copyWith(color: w.teks, fontSize: 13)),
      if (i > 0) Text(polos.substring(0, i), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
    ]);
  }
}
