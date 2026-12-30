/// Kapan agent bertanya. Bypass ada di daftar yang sama, tetapi hanya jalan kalau pemilik server sudah mengizinkannya.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart' show Topik;
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';

const perintahBypass = 'griphub server atur bypass nyala';

/// [chatBaru]: untuk pekerjaan yang belum dikirim, bukan chat yang sedang terbuka.
Future<void> pilihMode(BuildContext context, Server s, {required String kini, required void Function(String) pilih, bool chatBaru = false}) {
  final t = context.t;
  return bukaPilihan(context, judul: t.modeJudul, bantuan: Topik.izin, isi: (tutup) => [
        for (final m in const ['ask_risky', 'ask_all', 'plan'])
          BarisMenu(ikon: m == 'plan' ? Ikon.papanKlip : Ikon.perisai, judul: t.mode(m), sub: t.modeIsi(m), terpilih: kini == m, onTap: () {
            tutup();
            pilih(m);
          }),
        _BarisBypass(
          s: s,
          terpilih: kini == 'bypass',
          onTap: (boleh) {
            tutup();
            if (kini == 'bypass') return;
            unawaited(boleh ? yakinBypass(context, chatBaru ? t.bypassSekali : t.bypassChatIni, () => pilih('bypass')) : caraBypass(context));
          },
        ),
      ]);
}

class _BarisBypass extends StatefulWidget {
  const _BarisBypass({required this.s, required this.terpilih, required this.onTap});
  final Server s;
  final bool terpilih;
  final void Function(bool boleh) onTap;
  @override
  State<_BarisBypass> createState() => _BarisBypassState();
}

class _BarisBypassState extends State<_BarisBypass> {
  /// Null selama belum dijawab server.
  bool? _boleh;
  String? _galat;

  @override
  void initState() {
    super.initState();
    if (widget.s.tersambung && widget.s.bisa.contains('bypass')) unawaited(_tanya());
  }

  Future<void> _tanya() async {
    try {
      final d = await widget.s.minta('modes');
      if (mounted) setState(() => _boleh = d is Map && d['bypass'] == true);
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, s = widget.s, boleh = _boleh;
    final sebab = !s.tersambung ? t.putusJudul : (!s.bisa.contains('bypass') ? t.perluServer(t.bypassMode) : _galat);
    return BarisMenu(
      ikon: Ikon.perisai,
      warnaIkon: context.w.gagal,
      judul: t.mode('bypass'),
      sub: sebab ?? (boleh == false ? t.bypassMati : t.modeIsi('bypass')),
      terpilih: widget.terpilih,
      onTap: sebab != null || boleh == null ? null : () => widget.onTap(boleh),
    );
  }
}

/// Cara mengizinkannya di server.
Future<void> caraBypass(BuildContext context) {
  final t = context.t;
  return bukaPilihan(context, judul: t.bypassCaraJudul, bantuan: Topik.server, isi: (tutup) => [
        Text(t.bypassCara, style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        const KotakPerintah(perintahBypass),
        jarakDok,
        Tombol(t.aTutup, onTap: tutup),
      ]);
}

/// [berlaku]: untuk apa saja Bypass ini dipakai. Setelah ditekan, kunci HP masih harus dibuka.
Future<void> yakinBypass(BuildContext context, String berlaku, VoidCallback jadi) {
  final t = context.t, app = Lingkup.baca(context);
  return bukaPilihan(context, judul: t.bypassJudul, isi: (tutup) => [
        Text(t.bypassIsi, style: Huruf.isi.w(context.w.redup)),
        const SizedBox(height: 8),
        Text(berlaku, style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        TombolBerdua(
          Tombol(t.bypassTidak, onTap: tutup),
          Tombol(t.bypassYa, jenis: JenisTombol.bahaya, onTap: () {
            tutup();
            unawaited(() async {
              final ya = await app.periksaKunci(app.teks.bypassAlasan);
              if (ya == null) app.beriTahu(app.teks.bypassTanpaKunci);
              if (ya == true) jadi();
            }());
          }),
        ),
      ]);
}

/// Selalu tampil di atas kolom tulis selama chatnya memakai Bypass, juga saat agent bekerja.
class KepalaBypass extends StatelessWidget {
  const KepalaBypass({super.key, required this.onTanya});
  final VoidCallback? onTanya;
  @override
  Widget build(BuildContext context) => KepalaDok(judul: context.t.bypassNyala, sub: Text(context.t.modeIsi('bypass')), ikon: Ikon.perisai, warnaIkon: context.w.gagal, kanan: Tombol(context.t.bypassBertanya, onTap: onTanya));
}
