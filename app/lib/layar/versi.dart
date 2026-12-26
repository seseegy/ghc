/// Versi app: apa yang baru, dan apakah ada yang lebih baru.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../bahasa/yang_baru.dart';
import '../keadaan/uraian.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

class LayarVersi extends StatelessWidget {
  const LayarVersi({super.key});

  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w, r = a.rilis, ada = r.tersedia;
    Widget judul(String x) => Padding(padding: const EdgeInsets.only(top: 22, bottom: 4), child: Semantics(header: true, child: Text(x, style: Huruf.subjudul.w(w.teks))));
    // Catatan rilis ditulis orang di GitHub; tautannya tidak dibuat bisa ditekan dari sini.
    Iterable<Widget> tulisan(String md) => [for (final x in uraikan(md)) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: BlokTulisan(x, aksi: const AksiChat()))];
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.yangBaru, sub: t.versiApp(versiApp)),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 24),
        children: [
          BarisMenu(ikon: Ikon.ulangi, judul: t.periksaVersi, sub: t.periksaVersiIsi, onTap: () => a.tulis('rilis:periksa', r.otomatis ? 'mati' : null), kanan: ExcludeSemantics(child: Saklar(nyala: r.otomatis, onUbah: (x) => a.tulis('rilis:periksa', x ? null : 'mati')))),
          if (ada != null) ...[judul(t.versiTersedia(ada.versi)), ...tulisan(ada.catatan.isEmpty ? t.tanpaCatatan : ada.catatan)],
          for (final v in yangBaru) ...[
            judul(v.versi == versiApp ? '${v.versi} · ${t.terpasang}' : v.versi),
            ...tulisan([for (final x in t.id ? v.id : v.en) '- $x'].join('\n')),
          ],
        ],
      ),
      dok: IsiDok(
        'versi',
        r.memeriksa
            ? const SizedBox(height: 54, child: Center(child: Memuat()))
            : ada != null
                ? Tombol(t.bukaUnduhan, jenis: JenisTombol.utama, ikon: Ikon.keluar, onTap: () => unawaited(a.hp.bukaAlamat(ada.alamat)))
                : Tombol(t.periksaSekarang, ikon: Ikon.ulangi, onTap: () async {
                    final ya = await r.periksa();
                    if (!ya) return a.beriTahu(a.teks.periksaGagal);
                    if (r.tersedia == null) a.beriTahu(a.teks.sudahTerbaru);
                  }),
      ),
    );
  }
}
