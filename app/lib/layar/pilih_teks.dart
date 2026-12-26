library;

import 'package:material_ui/material_ui.dart';

import '../bagian/kerangka.dart';
import '../bagian/salin.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../rupa/rupa.dart';

/// Satu tulisan yang bisa dipilih sebagian. Di chat sendiri tidak bisa: geserannya dipakai untuk menggulir dan membuka menu.
class LayarPilihTeks extends StatefulWidget {
  const LayarPilihTeks(this.teks, {super.key, this.mono = false, this.onKutip});
  final String teks;
  final bool mono;

  /// Menaruh yang dipilih sebagai kutipan di kolom tulis. Null kalau tidak ada chat yang bisa ditulisi.
  final ValueChanged<String>? onKutip;
  @override
  State<LayarPilihTeks> createState() => _LayarPilihTeksState();
}

/// Tulisan yang dikutip, siap disambung dengan pesan baru.
String kutipan(String teks) => '${teks.trim().split('\n').map((b) => b.trim().isEmpty ? '>' : '> $b').join('\n')}\n\n';

class _LayarPilihTeksState extends State<LayarPilihTeks> {
  String _dipilih = '';
  String get teks => widget.teks;
  bool get mono => widget.mono;

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.pilihTeks),
      isi: SizedBox.expand(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, Kerangka.balik + 24),
          child: SelectableText(teks, onSelectionChanged: (s, _) => setState(() => _dipilih = s.isValid && s.end <= teks.length ? s.textInside(teks) : ''), style: (mono ? Huruf.mono : Huruf.isi).w(w.teks)),
        ),
      ),
      dok: IsiDok(
        'pilih-teks',
        widget.onKutip == null
            ? TombolSalinLebar(t.salinSemua, teks)
            : Row(children: [
                Expanded(child: TombolSalinLebar(t.salinSemua, teks)),
                const SizedBox(width: 10),
                Expanded(
                  child: Tombol(_dipilih.trim().isEmpty ? t.kutipSemua : t.kutip, onTap: () {
                    Navigator.of(context).pop();
                    widget.onKutip!(_dipilih.trim().isEmpty ? teks : _dipilih);
                  }),
                ),
              ]),
      ),
    );
  }
}
