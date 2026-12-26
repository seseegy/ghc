/// Beberapa server di satu app: statusnya, berpindah, dan menambah.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/tautan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import '../sambungan/penghubung.dart';
import 'dok_sambungan.dart';
import 'mulai.dart';
import 'pengaturan.dart';
import 'rute.dart';

/// Warna titik dan keadaannya dalam beberapa kata.
(Color, String) statusServer(Teks t, Warna w, Server s) {
  if (s.tersambung) {
    final menunggu = s.kelompok(const {'waiting'}).length;
    return (menunggu > 0 ? w.tanya : w.berhasil, [t.tersambung, if (menunggu > 0) t.papanMenunggu(menunggu), if (s.yangJalan > 0) t.jalan(s.yangJalan)].join(' · '));
  }
  return (
    s.berhentiTotal ? w.gagal : w.redup,
    switch (s.fase) {
      FaseSambung.memperbarui => t.perbaruiServer,
      FaseSambung.layananMati => t.layananMati,
      FaseSambung.identitasBeda => t.sidikJudul,
      FaseSambung.appLama => t.perbaruiApp,
      FaseSambung.serverLama => t.serverLama,
      _ => s.putusTampak ? t.putusJudul : t.mencari,
    },
  );
}

/// Satu baris per server. Yang tampil bercentang.
class DaftarServer extends StatelessWidget {
  const DaftarServer({super.key, required this.onPilih});
  final ValueChanged<Server> onPilih;
  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w;
    return ListenableBuilder(
      listenable: Listenable.merge(a.servers),
      builder: (context, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final s in a.servers)
            () {
              final (warna, status) = statusServer(t, w, s);
              return BarisMenu(ikon: Ikon.server, warnaIkon: warna, judul: s.kenal.nama, sub: '$status\n${s.kenal.tujuan.alamatPort}', warnaSub: s.berhentiTotal ? w.gagal : null, terpilih: identical(s, a.server), onTap: () => onPilih(s));
            }(),
        ],
      ),
    );
  }
}

/// Dibuka dari nama server di beranda, kalau servernya lebih dari satu.
Future<void> gantiServer(BuildContext context) {
  final a = Lingkup.baca(context), t = context.t;
  return bukaPilihan(context, judul: t.server, isi: (tutup) => [
        DaftarServer(onPilih: (s) {
          tutup();
          a.pindah(s);
        }),
        const GarisMenu(),
        BarisMenu(ikon: Ikon.tambah, judul: t.tambahServer, onTap: () {
          tutup();
          unawaited(buka(context, const LayarPindai()));
        }),
        BarisMenu(ikon: Ikon.info, judul: t.pengaturan, onTap: () {
          tutup();
          unawaited(buka(context, LayarPengaturan(server: a.server!)));
        }),
      ]);
}

Future<void> tanyaServerBaru(BuildContext context, Tautan x) => bukaPilihan(context, judul: context.t.tambahServerTanya(x.nama), isi: (tutup) => [
      Text(context.t.tambahServerIsi(x.alamat), style: Huruf.isi.w(context.w.redup)),
      jarakDok,
      TombolBerdua(
        Tombol(context.t.batal, onTap: tutup),
        Tombol(context.t.lanjut, jenis: JenisTombol.utama, tinggi: 48, onTap: () {
          tutup();
          unawaited(buka(context, LayarPairing(x)));
        }),
      ),
    ]);
