/// Kesalahan app sendiri: ditangkap di satu tempat, disimpan di HP saja, dan hanya keluar kalau pemiliknya menyalinnya.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:ui';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'aplikasi.dart';
import 'bagian/barang.dart';
import 'bagian/isi_dok.dart';
import 'bagian/kerangka.dart';
import 'bagian/tombol.dart';
import 'bahasa/teks.dart';
import 'rupa/ikon.dart';
import 'rupa/rupa.dart';

const _paling = 10;

/// Kesalahan yang sama berturut-turut cukup dicatat sekali.
List<String> tambahLaporan(List<String> lama, Object galat, StackTrace? jejak, String asal, DateTime kini) {
  // Isi pesan bisa ikut terbawa di FormatException, jadi hanya kalimatnya yang diambil.
  final sebab = (galat is FormatException ? galat.message : '$galat').split('\n').first;
  final judul = '$asal: ${galat.runtimeType}: ${sebab.length > 200 ? sebab.substring(0, 200) : sebab}';
  final baris = '$jejak'.split('\n').where((b) => b.isNotEmpty && !b.startsWith('***')).take(14).join('\n');
  if (lama.isNotEmpty && lama.last.split('\n').elementAtOrNull(1) == judul) return lama;
  final semua = [...lama, 'v$versiApp · ${kini.toIso8601String().substring(0, 16)}\n$judul${jejak == null ? '' : '\n$baris'}'];
  return semua.length > _paling ? semua.sublist(semua.length - _paling) : semua;
}

extension LaporanAplikasi on Aplikasi {
  List<String> get laporan {
    try {
      return (jsonDecode(baca('laporan') ?? '[]') as List).cast();
    } on FormatException {
      return const [];
    }
  }

  void catatGalat(Object galat, StackTrace? jejak, String asal) {
    final lama = laporan, kini = tambahLaporan(lama, galat, jejak, asal, DateTime.now());
    // Bisa dipanggil di tengah menggambar, jadi ditunda sebentar.
    if (!identical(kini, lama)) scheduleMicrotask(() => tulis('laporan', jsonEncode(kini)));
  }

  void pasangPenangkap() {
    final bawaan = FlutterError.onError;
    FlutterError.onError = (d) {
      bawaan?.call(d);
      if (!d.silent) catatGalat(d.exception, d.stack, 'layar');
    };
    PlatformDispatcher.instance.onError = (e, s) {
      catatGalat(e, s, 'app');
      return true;
    };
    // Bagian yang gagal digambar tidak mengosongkan layar.
    if (kReleaseMode) ErrorWidget.builder = (_) => const Bermasalah();
  }
}

/// Pengganti satu bagian yang gagal digambar. [teks] adalah tulisan polosnya kalau diketahui.
class Bermasalah extends StatelessWidget {
  const Bermasalah({super.key, this.teks});
  final String? teks;
  @override
  Widget build(BuildContext context) {
    final r = context.getInheritedWidgetOfExactType<Rupa>(), t = context.getInheritedWidgetOfExactType<Bahasa>()?.teks ?? Teks.indonesia;
    final w = r?.warna ?? Warna.malam;
    return Directionality(
      textDirection: TextDirection.ltr,
      child: Padding(padding: const EdgeInsets.fromLTRB(Letak.isi, 6, Letak.kanan, 6), child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (teks != null && teks!.isNotEmpty) Text(teks!, style: Huruf.isi.w(w.teks)),
              Text(teks == null || teks!.isEmpty ? t.gagalTampil : t.gagalGambar, style: Huruf.kecil.w(w.redup)),
            ],
          )),
    );
  }
}

class LayarLaporan extends StatelessWidget {
  const LayarLaporan({super.key});
  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w;
    final semua = a.laporan;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.catatanGalat),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, Kerangka.balik + 24),
        children: [
          Text(t.catatanGalatIsi, style: Huruf.isi.w(w.redup)),
          for (final x in semua.reversed) Padding(padding: const EdgeInsets.only(top: 14), child: KotakPerintah(x)),
        ],
      ),
      dok: IsiDok(
          'laporan',
          TombolBerdua(
            Tombol(t.hapus, onTap: () {
              a.tulis('laporan', null);
              Navigator.pop(context);
            }),
            Tombol(t.salin, jenis: JenisTombol.utama, ikon: Ikon.salin, tinggi: 48, onTap: () {
              unawaited(salinTeks(semua.join('\n\n')));
              a.beriTahu(t.tersalin);
            }),
          )),
    );
  }
}
