/// Pekerjaan satu subagent, hanya baca: tugasnya, langkahnya, dan laporannya.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/kode.dart';
import '../bagian/rel.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../keadaan/uraian.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';

class LayarSubagent extends StatefulWidget {
  const LayarSubagent({super.key, required this.ruang, required this.id, this.judul = '', this.aksi = const AksiChat()});
  final RuangChat ruang;
  final String id, judul;
  final AksiChat aksi;
  @override
  State<LayarSubagent> createState() => _LayarSubagentState();
}

class _LayarSubagentState extends State<LayarSubagent> {
  Isi? _isi;
  String? _galat;
  Timer? _ulang;
  final _buka = <int>{};
  bool _tugas = false;
  RuangChat get r => widget.ruang;
  static bool hidup(Object? keadaan) => const {'waiting', 'running', 'closing'}.contains(keadaan);

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  @override
  void dispose() {
    _ulang?.cancel();
    super.dispose();
  }

  Future<void> _ambil() async {
    String? galat;
    try {
      _isi = await r.server.minta('agents', {'chat': r.chat, 'which': widget.id}) as Isi;
    } on GalatServer catch (e) {
      galat = e.teks;
    } on Terputus {
      galat = r.server.teks.putusJudul;
    }
    if (!mounted) return;
    setState(() => _galat = _isi == null ? galat : null);
    // Yang masih bekerja dibaca lagi tiap dua detik.
    if (hidup(_isi?['state'])) _ulang = Timer(const Duration(seconds: 2), () => unawaited(_ambil()));
  }

  Future<void> _henti(String apa) async {
    r.henti(apa, widget.id);
    await Future<void>.delayed(const Duration(milliseconds: 400));
    _ulang?.cancel();
    if (mounted) await _ambil();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = _isi;
    if (d == null) return Kerangka(nempel: false, kepala: Kepala(judul: widget.judul.isEmpty ? t.subagent : widget.judul), isi: Center(child: Padding(padding: const EdgeInsets.all(24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))), dok: null);
    final jalan = hidup(d['state']), langkah = (d['steps']! as List).cast<Isi>(), laporan = d['report'] as String? ?? '', tugas = d['task'] as String? ?? '';
    final biaya = d['credits']! as num;
    final bisa = r.server.tersambung;
    return Kerangka(
      kepala: Kepala(judul: d['title']! as String, sub: [t.keadaanAgent(d['state']! as String), t.lama(d['ms']! as int), if (biaya > 0) t.biaya(t.angka(biaya), true)].join(' · ')),
      isi: ListView(
        padding: const EdgeInsets.only(top: 8, bottom: Kerangka.balik + Kerangka.ruangNempel),
        children: [
          if (tugas.isNotEmpty)
            BarisRel(
              butir: Butir.diam,
              bawah: Garis.biasa,
              child: Tekan(
                onTap: () => setState(() => _tugas = !_tugas),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 7),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(t.tugasnya, style: Huruf.isi.w(w.redup)),
                    Text(tugas, maxLines: _tugas ? null : 4, overflow: _tugas ? null : TextOverflow.ellipsis, style: Huruf.kecil.w(w.teks)),
                  ]),
                ),
              ),
            ),
          for (final (i, x) in langkah.indexed) _langkah(context, i, x, akhir: i == langkah.length - 1 && laporan.isEmpty),
          if (laporan.isNotEmpty) ...[
            BarisRel(butir: d['state'] == 'done' || d['state'] == 'partial' ? Butir.selesai : Butir.gagal, atas: Garis.biasa, bawah: Garis.biasa, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(t.laporannya, style: Huruf.isi.w(w.redup)))),
            BarisRel(
              atas: Garis.biasa,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (final b in uraikan(laporan)) Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: BlokTulisan(b, aksi: widget.aksi)),
                Align(alignment: Alignment.centerLeft, child: Transform.translate(offset: const Offset(-13, 0), child: TombolSalin(() => laporan, label: t.salinJawaban))),
              ]),
            ),
          ] else if (!jalan) BarisRel(butir: Butir.gagal, atas: Garis.biasa, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(t.tanpaLaporan, style: Huruf.isi.w(w.redup)))),
        ],
      ),
      dok: !jalan
          ? null
          : IsiDok(
              'subagent',
              sikap: SikapNempel.bekerja,
              d['state'] == 'running'
                  ? TombolBerdua(Tombol(t.mintaLaporan, onTap: bisa ? () => unawaited(_henti('wrap')) : null), Tombol(t.hentikan, onTap: bisa ? () => unawaited(_henti('agent')) : null))
                  : Tombol(t.hentikan, onTap: bisa ? () => unawaited(_henti('agent')) : null),
            ),
    );
  }

  Widget _langkah(BuildContext context, int i, Isi x, {required bool akhir}) {
    final w = context.w, bawah = akhir ? Garis.tiada : Garis.biasa;
    if (x['text'] case final String s) {
      return BarisRel(atas: Garis.biasa, bawah: bawah, child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final b in uraikan(s)) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: BlokTulisan(b, aksi: widget.aksi))])));
    }
    final keluaran = x['out'] as String? ?? '', buka = _buka.contains(i), samping = x['side'] as String? ?? '';
    return BarisRel(
      butir: switch (x['state']) { 'ok' || 'done' => Butir.selesai, 'running' => Butir.jalan, 'failed' => Butir.gagal, _ => Butir.putus },
      atas: Garis.biasa,
      bawah: bawah,
      child: Tekan(
        onTap: keluaran.isEmpty ? null : () => setState(() => buka ? _buka.remove(i) : _buka.add(i)),
        tombol: keluaran.isNotEmpty,
        skala: .985,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Text(x['title'] as String? ?? '', maxLines: buka ? null : 2, overflow: buka ? null : TextOverflow.ellipsis, style: Huruf.isi.w(w.redup))),
                if (samping.isNotEmpty) Padding(padding: const EdgeInsets.only(left: 12, top: 3), child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 130), child: Text(samping, textAlign: TextAlign.right, style: Huruf.monoKecil.w(x['state'] == 'failed' ? w.gagal : w.redup)))),
                if (keluaran.isNotEmpty) Padding(padding: const EdgeInsets.only(left: 8, top: 4), child: RotatedBox(quarterTurns: buka ? 2 : 0, child: const GambarIkon(Ikon.bawah, ukuran: 14))),
              ]),
              if (buka)
                Container(
                  margin: const EdgeInsets.only(top: 7.5, bottom: 4),
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                  decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
                  child: Text.rich(warnaiKeluaran(keluaran.split('\n'), w, penuh: true), style: Huruf.monoKecil),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
