/// Kembali ke sebelum satu pesan, atau membatalkan undo terakhir. Berkas yang akan berubah ditampilkan dulu.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

class LayarUrungkan extends StatefulWidget {
  const LayarUrungkan({super.key, required this.ruang, this.e, this.pesan});
  final RuangChat ruang;

  /// Pesan yang dituju. Kosong: membatalkan undo terakhir.
  final String? e;
  final String? pesan;
  @override
  State<LayarUrungkan> createState() => _LayarUrungkanState();
}

class _LayarUrungkanState extends State<LayarUrungkan> {
  Isi? _rencana;
  String? _galat, _jalan;
  RuangChat get r => widget.ruang;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  Future<void> _ambil() async {
    try {
      final d = await (widget.e == null ? r.server.minta('redo', {'chat': r.chat}) : r.server.minta('undo.plan', {'chat': r.chat, 'e': widget.e})) as Isi;
      if (mounted) setState(() => _rencana = d);
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  Future<void> _lakukan(String apa) async {
    final n = Navigator.of(context), t = context.t, id = _rencana!['plan'] as String?;
    setState(() => _jalan = apa);
    try {
      widget.e == null ? await r.batalUrungkan(id) : await r.urungkan(widget.e!, apa, id);
      r.server.saatKabar?.call(widget.e == null ? t.undoDibatalkan : (apa == 'chat' ? t.chatKembali : t.berkasKembali));
      if (n.mounted) n.pop();
      return;
    } on GalatServer catch (e) {
      r.server.saatKabar?.call(e.teks);
      // Berkasnya berubah sejak daftar ini dibuat, jadi daftarnya dimuat ulang untuk disetujui lagi.
      if (e.kode == Kode.rencanaLama) await _ambil();
    } on Terputus {
      r.server.saatKabar?.call(r.server.teks.putusJudul);
    }
    if (mounted) setState(() => _jalan = null);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = _rencana, ulang = widget.e == null;
    final berkas = (d?['items'] as List? ?? const []).cast<Isi>();
    final lewat = (d?['skipped'] as List? ?? const []).cast<String>();
    final label = widget.pesan ?? d?['label'] as String? ?? '';
    Tombol tombol(String apa, String teks, {JenisTombol jenis = JenisTombol.biasa}) => Tombol(teks, jenis: jenis, menunggu: _jalan == apa, onTap: _jalan != null || !r.server.tersambung ? null : () => unawaited(_lakukan(apa)));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: ulang ? t.batalkanUndo : t.urungkanSini, sub: r.judul),
      isi: d == null
          ? Center(child: Padding(padding: const EdgeInsets.all(24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
          : ListView(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, Kerangka.balik + 16),
              children: [
                if (label.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(ulang ? t.undoDari(label) : t.sebelumPesan(label), maxLines: 4, overflow: TextOverflow.ellipsis, style: Huruf.isi.w(w.teks))),
                if (berkas.isEmpty) Text(t.tanpaBerkasUndo, style: Huruf.isi.w(w.redup)),
                for (final f in berkas)
                  BarisMenu(
                    ikon: switch (f['action']) { 'delete' => Ikon.hapus, 'recreate' => Ikon.tambah, _ => Ikon.urungkan },
                    warnaIkon: f['action'] == 'delete' ? w.gagal : null,
                    judul: f['path']! as String,
                    sub: [t.aksiUndo(f['action']! as String), if (f['touched'] == true) t.berubahSetelahnya].join(' · '),
                    warnaSub: f['touched'] == true ? w.tanya : null,
                    onTap: null,
                    kanan: const SizedBox(),
                  ),
                if (berkas.any((f) => f['touched'] == true)) Padding(padding: const EdgeInsets.only(top: 12), child: Text(t.berubahIkutHilang, style: Huruf.kecil.w(w.tanya))),
                if (lewat.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(t.undoTidakIkut(lewat.take(8).join(', '), lewat.length), style: Huruf.kecil.w(w.redup))),
                if (berkas.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(t.undoTidakBisa, style: Huruf.kecil.w(w.redup))),
              ],
            ),
      dok: d == null
          ? null
          : IsiDok(
              'urungkan',
              ulang
                  ? tombol('redo', t.batalkanUndo, jenis: JenisTombol.utama)
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (berkas.isNotEmpty) ...[TombolBerdua(tombol('files', t.berkasSaja), tombol('chat', t.chatSaja)), jarakDok, tombol('both', t.berkasDanChat, jenis: JenisTombol.utama)] else tombol('chat', t.chatSaja, jenis: JenisTombol.utama),
                      ],
                    ),
            ),
    );
  }
}
