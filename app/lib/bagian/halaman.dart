/// Layar yang isinya diambil sekali dari server: menunggu, gagal, disegarkan, lalu diubah lewat permintaan berikutnya.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/rupa.dart';
import 'kerangka.dart';
import 'memuat.dart';
import 'segarkan.dart';

/// [lakukan] menjalankan permintaan yang mengembalikan isi terbaru layar ini.
typedef Pengubah = Future<bool> Function(Future<Object?> Function() minta);

class HalamanServer extends StatefulWidget {
  const HalamanServer({super.key, required this.server, required this.judul, this.sub, required this.ambil, required this.isi, this.dok, this.perlu, this.kanan, this.subIsi, this.ulangi});
  final Server server;
  final String judul;
  final String? sub;
  final Future<Object?> Function() ambil;
  final List<Widget> Function(BuildContext context, Isi d, Pengubah lakukan) isi;
  final IsiDok? Function(BuildContext context, Isi d, Pengubah lakukan)? dok;

  /// Ujung kanan kepala, dan baris kecilnya, menurut isi yang sudah tiba.
  final Widget? Function(BuildContext context, Isi d, Pengubah lakukan)? kanan;
  final String? Function(BuildContext context, Isi d)? subIsi;

  /// Selagi benar, isinya diambil lagi setiap [_jeda].
  final bool Function(Isi d)? ulangi;

  /// Kemampuan yang harus dimiliki server, dan sebutannya di awal kalimat.
  final (String kuasa, String apa)? perlu;
  @override
  State<HalamanServer> createState() => _HalamanServerState();
}

class _HalamanServerState extends State<HalamanServer> {
  Isi? _isi;
  String? _galat;
  bool _sibuk = false;
  static const _jeda = Duration(seconds: 4);
  Timer? _lagi;
  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    if (widget.perlu case final p? when !s.bisa.contains(p.$1)) {
      _galat = s.teks.perluServer(p.$2);
    } else {
      unawaited(_ambil());
    }
  }

  @override
  void dispose() {
    _lagi?.cancel();
    super.dispose();
  }

  void _pasangUlang() {
    _lagi?.cancel();
    if (!mounted || _isi == null || !(widget.ulangi?.call(_isi!) ?? false)) return;
    _lagi = Timer(_jeda, () => unawaited(!s.tersambung || _sibuk ? Future.sync(_pasangUlang) : _ambil()));
  }

  static String _sebab(Object e, Teks t) => e is GalatServer ? e.teks : t.putusJudul;

  Future<void> _ambil() async {
    try {
      final d = await widget.ambil() as Isi;
      if (mounted) {
        setState(() {
          _isi = d;
          _galat = null;
        });
      }
    } catch (e) {
      if (e is! GalatServer && e is! Terputus) rethrow;
      if (mounted) setState(() => _galat = _sebab(e, s.teks));
    } finally {
      _pasangUlang();
    }
  }

  Future<bool> _lakukan(Future<Object?> Function() minta) async {
    if (_sibuk) return false;
    setState(() => _sibuk = true);
    try {
      final d = await minta();
      if (d is Isi) _isi = d;
      return true;
    } catch (e) {
      if (e is! GalatServer && e is! Terputus) rethrow;
      s.saatKabar?.call(_sebab(e, s.teks));
      // Isinya mungkin berubah dari tempat lain.
      if (e is GalatServer && e.kode == Kode.rencanaLama) await _ambil();
      return false;
    } finally {
      if (mounted) setState(() => _sibuk = false);
      _pasangUlang();
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, d = _isi;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: widget.judul, sub: (d == null ? null : widget.subIsi?.call(context, d)) ?? widget.sub, kanan: d == null ? null : widget.kanan?.call(context, d, _lakukan)),
      isi: d == null
          ? Center(child: Padding(padding: const EdgeInsets.all(24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
          : SegarkanTarik(
              onSegarkan: _ambil,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(20, 4, 20, Kerangka.balik + 24),
                children: [if (_galat != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_galat!, style: Huruf.kecil.w(w.tanya))), ...widget.isi(context, d, _lakukan)],
              ),
            ),
      dok: d == null ? null : widget.dok?.call(context, d, _lakukan),
    );
  }
}

/// Judul kecil di atas satu bagian.
class JudulBagian extends StatelessWidget {
  const JudulBagian(this.teks, {super.key, this.awal = false, this.warna});
  final String teks;
  final bool awal;
  final Color? warna;
  @override
  Widget build(BuildContext context) => Padding(padding: EdgeInsets.only(top: awal ? 8 : 26, bottom: 6), child: Semantics(header: true, child: Text(teks, style: Huruf.kecil.w(warna ?? context.w.redup))));
}

/// Nama di kiri, nilainya di kanan.
class BarisFakta extends StatelessWidget {
  const BarisFakta(this.nama, this.nilai, {super.key, this.sub, this.mono = false});
  final String nama, nilai;
  final String? sub;
  final bool mono;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              flex: 3,
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(nama, style: mono ? Huruf.mono.copyWith(color: w.teks, fontSize: 13) : Huruf.isi.w(w.teks)),
                if (sub != null) Text(sub!, style: Huruf.kecil.w(w.redup)),
              ]),
            ),
            const SizedBox(width: 12),
            Expanded(flex: 2, child: Text(nilai, textAlign: TextAlign.right, style: Huruf.monoKecil.copyWith(color: w.redup, height: 1.7))),
          ],
        ),
      ),
    );
  }
}
