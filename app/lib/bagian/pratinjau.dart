/// Tautan di bawah jawaban: judul dan statusnya dalam satu baris. Tingginya tetap, jadi isi chat tidak bergeser saat judulnya
/// tiba.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/tautan.dart';
import '../keadaan/uraian.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

/// Yang dibutuhkan barisnya. Null di [AksiChat]: servernya belum bisa, atau pengguna mematikannya.
class AksiTautan {
  const AksiTautan({required this.pemuat, required this.chat, required this.buka, required this.pilihan});
  final PemuatTautan pemuat;
  final String Function() chat;
  final ValueChanged<String> buka;
  final void Function(String url, String judul) pilihan;
}

class DeretTautan extends StatefulWidget {
  const DeretTautan(this.jawaban, {super.key, required this.aksi});
  final String jawaban;
  final AksiTautan aksi;
  @override
  State<DeretTautan> createState() => _DeretTautanState();
}

class _DeretTautanState extends State<DeretTautan> {
  static const _sekaligus = 3;
  late List<String> _semua = tautanDi(uraikan(widget.jawaban));
  bool _terbuka = false;

  @override
  void didUpdateWidget(DeretTautan lama) {
    super.didUpdateWidget(lama);
    if (lama.jawaban != widget.jawaban) _semua = tautanDi(uraikan(widget.jawaban));
  }

  @override
  Widget build(BuildContext context) {
    if (_semua.isEmpty) return const SizedBox();
    // Satu tautan tersisa tidak disembunyikan: tombolnya memakan tempat yang sama.
    final tampil = _terbuka || _semua.length <= _sekaligus + 1 ? _semua : _semua.take(_sekaligus).toList(), sisa = _semua.length - tampil.length;
    return Padding(
      padding: const EdgeInsets.only(top: 6, bottom: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (i, x) in tampil.indexed) Padding(padding: EdgeInsets.only(top: i == 0 ? 0 : 6), child: BarisTautan(x, key: ValueKey(x), aksi: widget.aksi)),
          if (sisa > 0)
            Tekan(
              onTap: () => setState(() => _terbuka = true),
              child: Container(
                constraints: const BoxConstraints(minHeight: 44),
                alignment: Alignment.centerLeft,
                child: Text(context.t.tautanLainnya(sisa), style: Huruf.kecil.copyWith(color: context.w.tautan, fontWeight: FontWeight.w600)),
              ),
            ),
        ],
      ),
    );
  }
}

/// Ikon dan warna menurut jenis dan statusnya.
(Ikon, Color) rupaTautan(PratinjauTautan? x, Warna w) => switch ((x?.jenis, x?.keadaan)) {
      ('pr', 'merged') => (Ikon.gabung, w.kunci),
      ('pr', 'closed') => (Ikon.pr, w.gagal),
      ('pr', 'draft') => (Ikon.pr, w.redup),
      ('pr', _) => (Ikon.pr, w.berhasil),
      ('issue', 'closed') => (Ikon.masalah, w.gagal),
      ('issue', _) => (Ikon.masalah, w.berhasil),
      ('commit', _) => (Ikon.simpul, w.redup),
      ('repo', _) => (Ikon.cabang, w.redup),
      _ => (Ikon.situs, w.redup),
    };

String ketTautan(PratinjauTautan x, String url, Teks t) => [x.sebutan ?? situsTautan(url), if (x.keadaan case final k?) t.tautanStatus(k)].join(' · ');

class BarisTautan extends StatefulWidget {
  const BarisTautan(this.url, {super.key, required this.aksi});
  final String url;
  final AksiTautan aksi;
  @override
  State<BarisTautan> createState() => _BarisTautanState();
}

class _BarisTautanState extends State<BarisTautan> {
  late PratinjauTautan? _isi = widget.aksi.pemuat.segera(widget.url);
  bool _jalan = false, _gagal = false;
  bool get _github => tautanGithub(widget.url);

  @override
  void initState() {
    super.initState();
    if (_isi == null && _github) unawaited(_ambil(false));
  }

  Future<void> _ambil(bool ketuk) async {
    _jalan = true;
    final x = await widget.aksi.pemuat.ambil(widget.aksi.chat(), widget.url, ketuk: ketuk);
    if (!mounted) return;
    setState(() {
      _isi = x;
      _jalan = false;
      _gagal = x == null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t, x = _isi, url = widget.url;
    final (ikon, warna) = rupaTautan(x, w);
    final judul = x?.judul ?? alamatPendek(url);
    final ket = x != null ? ketTautan(x, url, t) : (_jalan ? t.tautanMemuat : (_gagal ? t.tautanGagal : t.tautanKetuk));
    final menunggu = x == null && !_jalan && !_gagal;
    Widget baris(String s, TextStyle gaya) => Text(s, maxLines: 1, overflow: TextOverflow.ellipsis, style: gaya);
    return Tekan(
      onTap: _jalan && !_github
          ? null
          : menunggu
              ? () => setState(() => unawaited(_ambil(true)))
              : () => widget.aksi.buka(url),
      onLongPress: () => widget.aksi.pilihan(url, judul),
      label: '$judul. $ket',
      skala: .985,
      child: Container(
        constraints: const BoxConstraints(minHeight: 56),
        padding: const EdgeInsets.fromLTRB(16, 9, 14, 9),
        decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.only(topLeft: Sudut.kecil, topRight: Radius.circular(16), bottomLeft: Radius.circular(16), bottomRight: Radius.circular(16))),
        child: Row(children: [
          GambarIkon(ikon, ukuran: 18, warna: _jalan ? w.tautan : warna),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              baris(judul, Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
              baris(ket, Huruf.kecil.w(x?.keadaan == null ? w.redup : warna)),
            ]),
          ),
        ]),
      ),
    );
  }
}
