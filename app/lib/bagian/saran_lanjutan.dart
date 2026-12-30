/// Saran pesan berikutnya di atas kolom tulis. Menekannya hanya mengisi kolomnya; mengirim tetap lewat tombol.
library;

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'rel.dart';
import 'tombol.dart';

class SaranLanjutan extends StatelessWidget {
  const SaranLanjutan(this.r, {super.key});
  final RuangChat r;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: r.tulisan,
        builder: (context, v, _) {
          final saran = v.text.isEmpty && r.foto.isEmpty && r.tempelan.isEmpty ? r.saran : const <Saran>[];
          if (saran.isEmpty) return const SizedBox.shrink();
          final paling = MediaQuery.sizeOf(context).width * .68;
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: DeretCip([
              for (final (i, x) in saran.indexed)
                PudarMasuk(
                  key: ValueKey(x.teks),
                  geser: 14,
                  lama: const Duration(milliseconds: 320),
                  tunda: Duration(milliseconds: 40 * i),
                  kurva: Gerak.pegasButir,
                  child: ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: paling),
                    child: Cip(x.label, label: context.t.saranIsi(x.teks), ikon: x.model ? Ikon.bintang : null, warnaIkon: context.w.kunci, onTap: () {
                      r.tulisan.value = TextEditingValue(text: x.teks, selection: TextSelection.collapsed(offset: x.teks.length));
                      r.fokus.requestFocus();
                    }),
                  ),
                ),
            ]),
          );
        },
      );
}
