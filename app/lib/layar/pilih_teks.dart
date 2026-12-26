library;

import 'package:material_ui/material_ui.dart';

import '../bagian/kerangka.dart';
import '../bagian/salin.dart';
import '../bahasa/teks.dart';
import '../rupa/rupa.dart';

/// Satu tulisan yang bisa dipilih sebagian. Di chat sendiri tidak bisa: geserannya dipakai untuk menggulir dan membuka menu.
class LayarPilihTeks extends StatelessWidget {
  const LayarPilihTeks(this.teks, {super.key, this.mono = false});
  final String teks;
  final bool mono;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.pilihTeks),
      isi: SizedBox.expand(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, Kerangka.balik + 24),
          child: SelectableText(teks, style: (mono ? Huruf.mono : Huruf.isi).w(w.teks)),
        ),
      ),
      dok: IsiDok('pilih-teks', TombolSalinLebar(t.salinSemua, teks)),
    );
  }
}
