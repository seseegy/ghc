/// Pekerjaan satu subagent: tugasnya, langkahnya, dan laporannya. Ia bisa disela, diberi tugas susulan, atau dilanjutkan.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/kode.dart';
import '../bagian/kolom.dart';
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

  Future<bool> _kirim([String? teks]) async {
    final jadi = await r.kirimAgent(widget.id, teks);
    if (jadi) {
      _ulang?.cancel();
      if (mounted) await _ambil();
    }
    return jadi;
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = _isi;
    if (d == null) return Kerangka(nempel: false, kepala: Kepala(judul: widget.judul.isEmpty ? t.subagent : widget.judul), isi: Center(child: Padding(padding: const EdgeInsets.all(24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))), dok: null);
    final jalan = hidup(d['state']), langkah = (d['steps']! as List).cast<Isi>(), laporan = d['report'] as String? ?? '', tugas = d['task'] as String? ?? '';
    final biaya = d['credits']! as num;
    return Kerangka(
      kepala: Kepala(judul: d['title']! as String, sub: [?d['as'], t.keadaanAgent(d['state']! as String), t.lama(d['ms']! as int), if (biaya > 0) t.biaya(t.angka(biaya), true)].join(' · ')),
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
          for (final (i, x) in langkah.indexed)
            if (x['by'] != null)
              _untuknya(context, x)
            else
              _langkah(context, i, x, lepas: i > 0 && langkah[i - 1]['by'] != null, akhir: i == langkah.length - 1 ? laporan.isEmpty : langkah[i + 1]['by'] != null),
          if (laporan.isNotEmpty) ...[
            BarisRel(butir: d['state'] == 'done' || d['state'] == 'partial' ? Butir.selesai : Butir.gagal, atas: langkah.lastOrNull?['by'] != null ? Garis.tiada : Garis.biasa, bawah: Garis.biasa, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(t.laporannya, style: Huruf.isi.w(w.redup)))),
            BarisRel(
              atas: Garis.biasa,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                for (final b in uraikan(laporan)) Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: BlokTulisan(b, aksi: widget.aksi)),
                Align(alignment: Alignment.centerLeft, child: Transform.translate(offset: const Offset(-13, 0), child: TombolSalin(() => laporan, label: t.salinJawaban))),
              ]),
            ),
          ] else if (!jalan) BarisRel(butir: d['state'] == 'cut' ? Butir.putus : Butir.gagal, atas: Garis.biasa, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Text(d['state'] == 'cut' ? t.terputusTersimpan : t.tanpaLaporan, style: Huruf.isi.w(w.redup)))),
        ],
      ),
      dok: _dok(context, d),
    );
  }

  IsiDok? _dok(BuildContext context, Isi d) {
    final t = context.t, keadaan = d['state']! as String, jalan = hidup(keadaan), bisa = r.server.tersambung;
    final henti = bisa ? () => unawaited(_henti('agent')) : null, lapor = bisa ? () => unawaited(_henti('wrap')) : null;
    // Subagent dari versi lama tidak punya nomor, jadi percakapannya tidak tersimpan.
    final lanjut = r.server.bisa.contains('agent.send') && d['no'] != null;
    if (!lanjut) {
      if (!jalan) return null;
      final tombol = Tombol(t.hentikan, onTap: henti);
      return IsiDok('subagent', sikap: SikapNempel.bekerja, keadaan == 'running' ? TombolBerdua(Tombol(t.mintaLaporan, onTap: lapor), tombol) : tombol);
    }
    final cip = [
      if (const {'cut', 'stopped', 'partial'}.contains(keadaan)) Cip(t.lanjutkanSubagent, ikon: Ikon.ulangi, onTap: bisa ? () => unawaited(_kirim()) : null),
      if (keadaan == 'running') Cip(t.mintaLaporanSingkat, onTap: lapor),
      if (jalan) Cip(t.hentikan, onTap: henti),
    ];
    return IsiDok(
      jalan ? 'subagent' : 'susulan',
      sikap: jalan ? SikapNempel.bekerja : SikapNempel.tenang,
      Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (keadaan != 'closing') KolomKirim(key: const ValueKey('kirim'), petunjuk: jalan ? t.kirimKeSubagent : t.tugasSusulan, onKirim: bisa ? _kirim : null),
          if (keadaan != 'closing' && cip.isNotEmpty) const SizedBox(height: 10),
          if (cip.isNotEmpty) DeretCip(cip),
        ],
      ),
    );
  }

  /// Pesan untuk subagent, dari pengguna atau agent utama.
  Widget _untuknya(BuildContext context, Isi x) {
    final t = context.t, w = context.w, susulan = x['follow'] == true, dibaca = x['read'] != false;
    final (ikon, ket) = x['by'] == 'main' ? (Ikon.subagent, t.dariAgentUtama) : susulan ? (Ikon.subagent, t.tugasSusulan) : dibaca ? (Ikon.centang, t.sampaiSubagent) : (Ikon.jam, t.belumDibacaSubagent);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Container(
            constraints: BoxConstraints(minWidth: 64, maxWidth: min(MediaQuery.sizeOf(context).width - 60, 300)),
            padding: const EdgeInsets.fromLTRB(18, 12, Letak.kanan, 12),
            decoration: BoxDecoration(color: w.tombol, borderRadius: const BorderRadius.horizontal(left: Sudut.kartu)),
            child: Text(x['text']! as String, style: Huruf.isi.w(w.teks)),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 6, right: Letak.kanan),
            child: Row(mainAxisSize: MainAxisSize.min, children: [GambarIkon(ikon, ukuran: 13, tebal: 2.4), const SizedBox(width: 7), Text(ket, style: Huruf.kecil.w(w.redup))]),
          ),
        ],
      ),
    );
  }

  Widget _langkah(BuildContext context, int i, Isi x, {required bool lepas, required bool akhir}) {
    final w = context.w, atas = lepas ? Garis.tiada : Garis.biasa, bawah = akhir ? Garis.tiada : Garis.biasa;
    if (x['text'] case final String s) {
      return BarisRel(atas: atas, bawah: bawah, child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final b in uraikan(s)) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: BlokTulisan(b, aksi: widget.aksi))])));
    }
    final keluaran = x['out'] as String? ?? '', buka = _buka.contains(i), samping = x['side'] as String? ?? '';
    return BarisRel(
      butir: switch (x['state']) { 'ok' || 'done' => Butir.selesai, 'running' => Butir.jalan, 'failed' => Butir.gagal, _ => Butir.putus },
      atas: atas,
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
