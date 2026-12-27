/// Pusat bantuan offline di dalam app, dari `docs/app.md` yang dibundel sebagai aset (`bantuan/app.md`).
library;

import 'dart:async';

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bahasa/teks.dart';
import '../keadaan/uraian.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import '../keadaan/server.dart';
import 'dok_sambungan.dart' show bukaPilihan;
import 'rute.dart';

class BagianPanduan {
  const BagianPanduan({required this.jangkar, required this.judul, required this.isi});
  final String jangkar;
  final String judul;
  final String isi;
}

String jangkarJudul(String judul) => judul.toLowerCase().replaceAll(RegExp(r'[^a-z0-9\s-]'), '').trim().replaceAll(RegExp(r'\s+'), '-');

/// Memecah Markdown berdasarkan judul `##` menjadi daftar bagian yang bisa dicari dan dirujuk lewat jangkar.
List<BagianPanduan> uraiPanduan(String md) {
  final hasil = <BagianPanduan>[];
  final baris = md.split('\n');
  String? judul;
  final isi = <String>[];
  void simpan() {
    if (judul != null) hasil.add(BagianPanduan(jangkar: jangkarJudul(judul), judul: judul, isi: isi.join('\n').trim()));
    isi.clear();
  }

  for (final b in baris) {
    if (b.startsWith('## ')) {
      simpan();
      judul = b.substring(3).trim();
    } else if (judul != null) {
      isi.add(b);
    }
  }
  simpan();
  return hasil;
}

/// Tombol `?` kecil untuk membuka langsung bagian panduan yang relevan.
class TombolBantuan extends StatelessWidget {
  const TombolBantuan({super.key, required this.jangkar, this.server});
  final String jangkar;
  final Server? server;

  @override
  Widget build(BuildContext context) {
    return TombolIkon(
      Ikon.info,
      label: context.t.id ? 'Bantuan' : 'Help',
      ukuran: 18,
      onTap: () => unawaited(buka(context, LayarBantuan(jangkar: jangkar, server: server))),
    );
  }
}

class LayarBantuan extends StatefulWidget {
  const LayarBantuan({super.key, this.jangkar, this.server, this.teksAwal});
  final String? jangkar;
  final Server? server;

  /// Isi panduan yang diberikan langsung untuk tes tanpa memuat aset.
  final String? teksAwal;

  @override
  State<LayarBantuan> createState() => _LayarBantuanState();
}

class _LayarBantuanState extends State<LayarBantuan> {
  final _cari = TextEditingController();
  final _cariFokus = FocusNode();
  List<BagianPanduan> _bagian = const [];
  String? _aktif;
  bool _memuat = true;
  bool _cekTampil = false;
  List<({String label, String status, bool ok})>? _hasilCek;
  bool _sedangCek = false;

  @override
  void initState() {
    super.initState();
    _aktif = widget.jangkar;
    if (widget.teksAwal != null) {
      _bagian = uraiPanduan(widget.teksAwal!);
      _memuat = false;
    } else {
      unawaited(_muat());
    }
  }

  @override
  void dispose() {
    _cari.dispose();
    _cariFokus.dispose();
    super.dispose();
  }

  Future<void> _muat() async {
    try {
      final md = await rootBundle.loadString('bantuan/app.md');
      if (!mounted) return;
      setState(() {
        _bagian = uraiPanduan(md);
        _memuat = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _memuat = false);
    }
  }

  Future<void> _periksaMasalah() async {
    final a = Lingkup.baca(context), s = widget.server, t = context.t;
    setState(() {
      _cekTampil = true;
      _sedangCek = true;
      _hasilCek = null;
    });
    final cek = <({String label, String status, bool ok})>[];
    if (s != null) {
      final sambung = s.tersambung;
      cek.add((label: t.id ? 'Sambungan ke server' : 'Server connection', status: sambung ? (t.id ? 'Tersambung' : 'Connected') : (t.id ? 'Terputus' : 'Disconnected'), ok: sambung));
      final versi = s.versi;
      cek.add((label: t.id ? 'Versi griphub di server' : 'Server griphub version', status: versi.isNotEmpty ? versi : (t.id ? 'Belum terbaca' : 'Unknown'), ok: versi.isNotEmpty));
    }
    final kabar = await a.hp.kabarBoleh().catchError((Object _) => false);
    cek.add((label: t.id ? 'Izin notifikasi' : 'Notification permission', status: kabar ? (t.id ? 'Diizinkan' : 'Allowed') : (t.id ? 'Ditolak' : 'Denied'), ok: kabar));
    final pulau = await a.hp.pulau().catchError((Object _) => 'tidak');
    cek.add((label: 'Hyper Island', status: pulau == 'boleh' ? (t.id ? 'Siap' : 'Ready') : pulau, ok: pulau != 'dilarang'));
    if (!mounted) return;
    setState(() {
      _hasilCek = cek;
      _sedangCek = false;
    });
  }

  String _ringkasanCek() {
    final h = _hasilCek ?? const [];
    return [
      'GripHub Code $versiApp',
      for (final x in h) '- ${x.label}: ${x.status}',
    ].join('\n');
  }

  void _bukaReferensi() {
    final t = context.t, w = context.w;
    final daftar = <(Ikon, String, String)>[
      (Ikon.panahAtas, t.id ? 'Tahan tombol kirim' : 'Hold send button', t.id ? 'Kirim nanti (terjadwal)' : 'Schedule send'),
      (Ikon.klip, t.id ? 'Tempel dari keyboard' : 'Paste from keyboard', t.id ? 'Sisipkan gambar dari clipboard/stiker keyboard' : 'Insert images from keyboard clipboard'),
      (Ikon.cari, t.id ? 'Perintah /' : 'Slash commands', '/model, /plan, /diff, /undo, /stats, /schedule, /help'),
      (Ikon.centang, t.id ? 'Tarik ke bawah' : 'Pull down', t.id ? 'Segarkan daftar chat dan keadaan server' : 'Refresh chat list and server state'),
      (Ikon.gembok, t.id ? 'Mode Bypass' : 'Bypass mode', t.id ? 'Harus dinyalakan di server dulu' : 'Must be enabled on the server first'),
    ];
    unawaited(bukaPilihan(context, judul: t.id ? 'Gestur, ikon, dan perintah' : 'Gestures, icons, and commands', isi: (_) => [
          for (final (ikon, judul, sub) in daftar)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Padding(padding: const EdgeInsets.only(top: 2, right: 12), child: GambarIkon(ikon, ukuran: 18, warna: w.tautan)),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(judul, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
                  Text(sub, style: Huruf.kecil.w(w.redup)),
                ])),
              ]),
            ),
        ]));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final q = _cari.text.trim().toLowerCase();
    final pilihan = _aktif == null ? null : _bagian.where((b) => b.jangkar == _aktif).firstOrNull;
    final hasil = q.isEmpty
        ? _bagian
        : _bagian.where((b) => b.judul.toLowerCase().contains(q) || b.isi.toLowerCase().contains(q)).toList();

    return PopScope(
      canPop: pilihan == null,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && pilihan != null) setState(() => _aktif = null);
      },
      child: Kerangka(
        nempel: false,
        dok: null,
        kepala: Kepala(
          judul: pilihan?.judul ?? (t.id ? 'Bantuan' : 'Help'),
          sub: pilihan != null ? (t.id ? 'Panduan app · offline' : 'App guide · offline') : (t.id ? 'Panduan lengkap tanpa internet' : 'Offline app guide'),
          onKembali: pilihan != null ? () => setState(() => _aktif = null) : null,
        ),
        isi: _memuat
            ? const Center(child: Text('…'))
            : pilihan != null
                ? ListView(
                    padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 28),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Tekan(
                          onTap: () => setState(() => _aktif = null),
                          child: Text(
                            q.isEmpty
                                ? (t.id ? '← Semua bagian panduan' : '← All guide sections')
                                : (t.id ? '← Hasil pencarian' : '← Search results'),
                            style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ),
                      for (final x in uraikan(pilihan.isi)) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: BlokTulisan(x, aksi: const AksiChat())),
                    ],
                  )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 28),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Container(
                        decoration: BoxDecoration(color: w.tombol, borderRadius: BorderRadius.circular(16)),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        child: EditableText(
                          controller: _cari,
                          focusNode: _cariFokus,
                          style: Huruf.isi.w(w.teks),
                          cursorColor: w.tautan,
                          backgroundCursorColor: w.tombol,
                          onChanged: (_) => setState(() {}),
                        ),
                      ),
                    ),
                    if (_cekTampil) ...[
                      Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(16)),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(t.id ? 'Pemeriksaan cepat' : 'Quick diagnostics', style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 8),
                            if (_sedangCek) Text(t.id ? 'Memeriksa…' : 'Checking…', style: Huruf.kecil.w(w.redup)),
                            for (final x in _hasilCek ?? const <({String label, String status, bool ok})>[])
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 3),
                                child: Row(children: [
                                  Expanded(child: Text(x.label, style: Huruf.kecil.w(w.teks))),
                                  Text(x.status, style: Huruf.kecil.copyWith(color: x.ok ? w.berhasil : w.tanya, fontWeight: FontWeight.w600)),
                                ]),
                              ),
                            if (_hasilCek != null) ...[
                              const SizedBox(height: 8),
                              TombolSalin(_ringkasanCek, label: t.id ? 'Salin laporan pemeriksaan' : 'Copy diagnostics report'),
                            ],
                          ],
                        ),
                      ),
                    ],
                    BarisMenu(ikon: Ikon.info, judul: t.id ? 'Gestur, ikon, dan perintah' : 'Gestures, icons, and commands', sub: t.id ? 'Ringkasan cara pakai cepat' : 'Quick cheat sheet', onTap: _bukaReferensi),
                    BarisMenu(ikon: Ikon.ulangi, judul: t.id ? 'Kalau ada masalah' : 'Troubleshoot', sub: t.id ? 'Periksa sambungan, versi, dan izin' : 'Check connection, version, and permissions', onTap: () => unawaited(_periksaMasalah())),
                    if (widget.server != null && widget.server!.tersambung)
                      BarisMenu(
                        ikon: Ikon.pensil,
                        judul: t.id ? 'Tanya soal app' : 'Ask about the app',
                        sub: t.id ? 'Buka chat baru untuk bertanya tentang GripHub Code' : 'Open a new chat to ask about GripHub Code',
                        onTap: () {
                          final a = Lingkup.baca(context);
                          final judulBagian = _aktif == null ? null : _bagian.where((b) => b.jangkar == _aktif).firstOrNull?.judul;
                          a.titipan = t.id
                              ? 'Bantu jelaskan cara pakai GripHub Code di HP${judulBagian == null ? '' : ' (khususnya bagian "$judulBagian")'}.'
                              : 'Help explain how to use GripHub Code on Android${judulBagian == null ? '' : ' (especially the "$judulBagian" section)'}.';
                          Navigator.of(context).popUntil((r) => r.isFirst);
                        },
                      ),
                    const SizedBox(height: 12),
                    if (hasil.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 20),
                        child: Text(t.id ? 'Tidak ada bagian yang cocok.' : 'No matching sections.', style: Huruf.isi.w(w.redup)),
                      ),
                    for (final b in hasil)
                      BarisMenu(
                        ikon: Ikon.berkas,
                        judul: b.judul,
                        onTap: () => setState(() => _aktif = b.jangkar),
                      ),
                    if (!t.id)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text('Note: the bundled guide is currently in Indonesian. English translation will follow.', style: Huruf.kecil.w(w.redup)),
                      ),
                  ],
                ),
      ),
    );
  }
}
