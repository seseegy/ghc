library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/rel.dart';
import '../bagian/segarkan.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'beranda.dart';
import 'chat.dart';
import 'rute.dart';
import 'urus_chat.dart';

/// Semua chat di server, disaring menurut judul, folder, atau arsip.
class LayarCari extends StatefulWidget {
  const LayarCari({super.key, required this.server, this.kini, this.arsip = false});
  final Server server;

  /// Jam tetap, untuk gambar acuan.
  final DateTime? kini;
  final bool arsip;
  @override
  State<LayarCari> createState() => _LayarCariState();
}

class _LayarCariState extends State<LayarCari> {
  final _tulis = TextEditingController();
  late bool _arsip = widget.arsip;
  String? _folder;
  List<BarisChat>? _baris;
  String? _berikut, _galat;
  int _minta = 0;
  bool _lagi = false;
  Timer? _tunda;
  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  @override
  void dispose() {
    _tunda?.cancel();
    _tulis.dispose();
    super.dispose();
  }

  Future<void> _ambil() async {
    final n = ++_minta;
    final q = _tulis.text.trim();
    try {
      final d = await s.cariChat(cari: q, folder: _folder, arsip: _arsip);
      if (!mounted || n != _minta) return;
      setState(() {
        _baris = d.baris;
        _berikut = d.berikut;
        _galat = null;
      });
    } on GalatServer catch (e) {
      if (mounted && n == _minta) setState(() => _galat = e.teks);
    } on Terputus {
      if (!mounted || n != _minta) return;
      // Yang tersimpan di HP masih bisa disaring, dengan aturan yang sama seperti di server.
      final kata = q.toLowerCase().split(RegExp(r'\s+')).where((x) => x.isNotEmpty);
      setState(() {
        _baris = [
          for (final b in s.baris.values)
            if (b.arsip == _arsip && (_folder == null || b.folder == _folder) && kata.every((k) => b.judul.toLowerCase().contains(k) || b.folder.toLowerCase().contains(k))) b,
        ]..sort((a, b) => b.waktu.compareTo(a.waktu));
        _berikut = null;
        _galat = context.t.cariPutus;
      });
    }
  }

  Future<void> _tambah() async {
    if (_lagi || _berikut == null) return;
    setState(() => _lagi = true);
    final n = _minta;
    try {
      final d = await s.cariChat(cari: _tulis.text.trim(), folder: _folder, arsip: _arsip, sesudah: _berikut);
      if (mounted && n == _minta) {
        setState(() {
          _baris = [...?_baris, ...d.baris];
          _berikut = d.berikut;
        });
      }
    } catch (_) {
      // Tombolnya masih ada untuk dicoba lagi.
    }
    if (mounted) setState(() => _lagi = false);
  }

  void _saring(VoidCallback f) {
    setState(f);
    unawaited(_ambil());
  }

  void _buka(BarisChat b) {
    s.kenali(b);
    unawaited(buka<void>(context, LayarChat(ruang: s.buka(b.chat))).then((_) {
      if (mounted) unawaited(_ambil());
    }));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, baris = _baris;
    final kini = widget.kini ?? DateTime.now();
    // Folder dari chat yang dikenal, yang terbaru dipakai lebih dulu.
    final folder = <String>{for (final b in [...s.baris.values]..sort((a, b) => b.waktu.compareTo(a.waktu))) b.folder, ?_folder};
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: _arsip ? t.arsip : t.cariChat, sub: _folder == null ? s.kenal.nama : namaTerakhir(_folder!)),
      isi: baris == null
          ? Center(child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))
          : SegarkanTarik(
              onSegarkan: _ambil,
              child: ListView.builder(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.only(top: 8, bottom: Kerangka.balik + 16),
                itemCount: baris.isEmpty ? 1 : baris.length + (_berikut == null ? 0 : 1),
                itemBuilder: (_, i) {
                  if (baris.isEmpty) return Padding(padding: const EdgeInsets.fromLTRB(Letak.isi, 12, 20, 12), child: Text(_arsip && _tulis.text.trim().isEmpty ? t.arsipKosong : t.tidakKetemu, style: Huruf.isi.w(w.redup)));
                  if (i == baris.length) {
                    return BarisRel(child: Align(alignment: Alignment.centerLeft, child: Tekan(onTap: _lagi ? null : () => unawaited(_tambah()), child: Padding(padding: const EdgeInsets.symmetric(vertical: 14), child: Text(_lagi ? t.memuat : t.muatLagi, style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600))))));
                  }
                  final b = baris[i];
                  return BarisSelesai(b, kini: kini, onTap: () => _buka(b), onLongPress: () => bukaMenuChat(context, s, b, sesudah: () => unawaited(_ambil())));
                },
              ),
            ),
      dok: IsiDok(
        'cari',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_galat != null && baris != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_galat!, style: Huruf.kecil.w(w.redup))),
            KolomSatu(
              isi: _tulis,
              petunjuk: t.cariChatIsi,
              ikon: Ikon.cari,
              onUbah: (_) {
                _tunda?.cancel();
                _tunda = Timer(const Duration(milliseconds: 250), () => unawaited(_ambil()));
              },
            ),
            const SizedBox(height: 8),
            DeretCip([
              Cip(t.arsip, ikon: Ikon.arsip, aktif: _arsip, onTap: () => _saring(() => _arsip = !_arsip)),
              for (final f in folder) Cip(namaTerakhir(f), ikon: Ikon.folder, aktif: f == _folder, onTap: () => _saring(() => _folder = f == _folder ? null : f)),
            ]),
          ],
        ),
      ),
    );
  }
}
