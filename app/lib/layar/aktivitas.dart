/// Kartu aktivitas di beranda, layar setahun penuh, dan chat di satu hari.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/grafik.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/segarkan.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/aktivitas.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'beranda.dart';
import 'chat.dart';
import 'dok_sambungan.dart';
import 'rute.dart';
import 'urus_chat.dart';

/// Setelan app: `mati` kalau kartunya disembunyikan dari beranda.
const kunciKartuAktivitas = 'aktivitas:kartu';

/// `minggu ini 38 ↑12`. Turun bukan kesalahan, jadi tidak merah.
class MingguIni extends StatelessWidget {
  const MingguIni(this.r, {super.key, this.ukuran = 'turns'});
  final RingkasAktif r;
  final String ukuran;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, beda = r.minggu - r.lalu;
    return Text.rich(
      TextSpan(children: [
        TextSpan(text: '${t.mingguIni} ${t.nilaiAktif(r.minggu, ukuran)}'),
        if (beda != 0) TextSpan(text: ' ${beda > 0 ? '↑' : '↓'}${t.nilaiAktif(beda.abs(), ukuran)}', style: TextStyle(color: beda > 0 ? w.berhasil : w.redup)),
      ]),
      semanticsLabel: t.aMingguIni(r.minggu, beda, ukuran),
      style: Huruf.kecil.w(w.redup),
    );
  }
}

class KartuAktivitas extends StatefulWidget {
  const KartuAktivitas(this.server, {super.key});
  final Server server;
  @override
  State<KartuAktivitas> createState() => _KartuAktivitasState();
}

class _KartuAktivitasState extends State<KartuAktivitas> {
  Server get s => widget.server;
  late bool _sambung = s.tersambung;
  late int _jalan = s.yangJalan;
  Timer? _jeda;

  @override
  void initState() {
    super.initState();
    s.addListener(_lihat);
    if (_sambung) unawaited(s.ambilAktivitas());
  }

  @override
  void didUpdateWidget(KartuAktivitas l) {
    super.didUpdateWidget(l);
    if (identical(l.server, s)) return;
    l.server.removeListener(_lihat);
    s.addListener(_lihat);
    _sambung = s.tersambung;
    _jalan = s.yangJalan;
    if (_sambung) unawaited(s.ambilAktivitas());
  }

  /// Diambil lagi setelah tersambung, dan setelah satu kerjaan selesai.
  void _lihat() {
    final baru = s.tersambung && !_sambung, usai = s.tersambung && s.yangJalan < _jalan;
    _sambung = s.tersambung;
    _jalan = s.yangJalan;
    if (!baru && !usai) return;
    _jeda?.cancel();
    _jeda = Timer(const Duration(seconds: 1), () => unawaited(s.ambilAktivitas()));
  }

  @override
  void dispose() {
    _jeda?.cancel();
    s.removeListener(_lihat);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final a = s.aktivitas;
    // Belum pernah terbaca: tidak ada ruang kosong yang lalu melompat.
    if (a == null) return const SizedBox.shrink();
    final t = context.t, w = context.w, r = a.ringkas['turns'];
    return Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 4), child: Tekan(
      onTap: () => unawaited(buka(context, LayarAktivitas(server: s))),
      label: [t.aktivitas, if (r != null) t.aMingguIni(r.minggu, r.minggu - r.lalu, 'turns')].join('. '),
      skala: .985,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 13, 16, 14),
        decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            children: [Text(t.aktivitas, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), if (r != null) MingguIni(r)],
          ),
          const SizedBox(height: 8),
          GrafikAktivitas(a),
          const SizedBox(height: 10),
          if (a.kosong) Text(t.aktivitasKosong, style: Huruf.kecil.w(w.redup)) else const ArtiWarna(),
        ]),
      ),
    ));
  }
}

class LayarAktivitas extends StatefulWidget {
  const LayarAktivitas({super.key, required this.server});
  final Server server;
  @override
  State<LayarAktivitas> createState() => _LayarAktivitasState();
}

class _LayarAktivitasState extends State<LayarAktivitas> {
  Server get s => widget.server;
  late Aktivitas? _a = s.aktivitas;
  String _ukuran = 'turns';
  String? _folder, _hari, _galat;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  Future<void> _ambil() async {
    final f = _folder;
    String? galat;
    Aktivitas? a;
    try {
      a = await s.mintaAktivitas(f);
    } on GalatServer catch (e) {
      galat = e.teks;
    } on Terputus {
      galat = s.teks.putusJudul;
    }
    if (!mounted || f != _folder) return;
    setState(() {
      _galat = galat;
      if (a == null) return;
      _a = a;
      if (!a.ukuran.contains(_ukuran)) _ukuran = 'turns';
    });
  }

  void _pilihFolder() {
    final t = context.t;
    void ke(VoidCallback tutup, String? f) {
      tutup();
      if (f == _folder) return;
      setState(() {
        _folder = f;
        _galat = null;
      });
      unawaited(_ambil());
    }

    unawaited(bukaPilihan(context, judul: t.proyek, isi: (tutup) => [
          BarisMenu(ikon: Ikon.folder, judul: t.semuaProyek, terpilih: _folder == null, onTap: () => ke(tutup, null)),
          for (final f in s.aktivitas?.folder ?? _a?.folder ?? const <String>[]) BarisMenu(ikon: Ikon.folder, judul: namaTerakhir(f), sub: f, terpilih: _folder == f, onTap: () => ke(tutup, f)),
        ]));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, a = _a;
    final r = a?.ringkas[_ukuran];
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.aktivitas, sub: s.kenal.nama),
      isi: SegarkanTarik(
        onSegarkan: _ambil,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
          children: [
            if (a == null && _galat == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: Memuat())),
            if (a != null && r != null) ...[
              MergeSemantics(
                child: Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 8, children: [
                  Text(t.nilaiAktif(r.total, _ukuran), style: Huruf.angka.w(w.teks)),
                  Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(t.dalamSetahun(_ukuran), style: Huruf.isi.w(w.redup))),
                ]),
              ),
              const SizedBox(height: 6),
              Wrap(spacing: 14, runSpacing: 2, children: [
                MingguIni(r, ukuran: _ukuran),
                if (r.puncak case final p?) Text(t.palingSibuk(p.hari, p.nilai, _ukuran), style: Huruf.kecil.w(w.redup)),
              ]),
              const SizedBox(height: 16),
              DeretCip([
                for (final u in a.ukuran) Cip(t.ukuranAktif(u), aktif: u == _ukuran, onTap: () => setState(() => _ukuran = u)),
                Cip(_folder == null ? t.semuaProyek : namaTerakhir(_folder!), ikon: Ikon.folder, label: '${t.proyek}: ${_folder ?? t.semuaProyek}', onTap: _pilihFolder),
              ]),
              const SizedBox(height: 18),
              GrafikAktivitas(a, ukuran: _ukuran, geser: true, pilih: _hari, onPilih: (h) => setState(() => _hari = h)),
              const SizedBox(height: 10),
              const ArtiWarna(),
              const SizedBox(height: 16),
              if (_hari case final h?) _Rincian(h, a.hari[h], onChat: () => unawaited(buka(context, LayarHari(server: s, hari: h, folder: _folder)))) else Text(a.kosong ? t.aktivitasKosong : t.ketukKotak, style: Huruf.kecil.w(w.redup)),
            ],
            if (_galat != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(_galat!, style: Huruf.kecil.w(w.tanya))),
          ],
        ),
      ),
      dok: null,
    );
  }
}

class _Rincian extends StatelessWidget {
  const _Rincian(this.hari, this.x, {required this.onChat});
  final String hari;
  final HariAktif? x;
  final VoidCallback onChat;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, x = this.x;
    return Semantics(
      liveRegion: true,
      container: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
        decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(t.tanggalPanjang(hari), style: Huruf.subjudul.w(w.teks)),
          const SizedBox(height: 4),
          if (x == null)
            Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(t.hariSepi, style: Huruf.isi.w(w.redup)))
          else ...[
            Text([t.nGiliran(x.giliran), t.nChat(x.chat), t.berkasDiubah(x.berkas), t.nCommit(x.commit)].join(' · '), style: Huruf.isi.w(w.teks)),
            Text.rich(
              TextSpan(children: [
                if (x.kredit case final k?) TextSpan(text: '${t.nilaiAktif(k, 'credits')} ${t.kredit} · '),
                TextSpan(text: t.lama(x.ms), style: TextStyle(color: w.tautan)),
                TextSpan(text: ' ${t.agentBekerja}'),
              ]),
              style: Huruf.isi.w(w.teks),
            ),
            if (x.model case final m?) Text.rich(TextSpan(children: [TextSpan(text: '${t.palingSering}: '), TextSpan(text: m, style: TextStyle(color: w.kunci))]), style: Huruf.isi.w(w.redup)),
            BarisMenu(judul: t.lihatChat(x.chat), onTap: onChat, kanan: const Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18))),
          ],
        ]),
      ),
    );
  }
}

/// Chat yang gilirannya selesai di satu hari.
class LayarHari extends StatefulWidget {
  const LayarHari({super.key, required this.server, required this.hari, this.folder, this.kini});
  final Server server;
  final String hari;
  final String? folder;
  final DateTime? kini;
  @override
  State<LayarHari> createState() => _LayarHariState();
}

class _LayarHariState extends State<LayarHari> {
  Server get s => widget.server;
  List<BarisChat>? _baris;
  String? _galat;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  Future<void> _ambil() async {
    String? galat;
    try {
      final d = await s.minta('activity.day', {'day': widget.hari, 'folder': ?widget.folder}) as Isi;
      _baris = [for (final x in (d['rows']! as List).cast<Isi>()) BarisChat(x)];
    } on GalatServer catch (e) {
      galat = e.teks;
    } on Terputus {
      galat = s.teks.putusJudul;
    }
    if (mounted) setState(() => _galat = galat);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, b = _baris, kini = widget.kini ?? DateTime.now();
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.tanggalPanjang(widget.hari), sub: widget.folder == null ? t.semuaProyek : namaTerakhir(widget.folder!)),
      isi: b == null
          ? Center(child: Padding(padding: const EdgeInsets.all(40), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
          : SegarkanTarik(
              onSegarkan: _ambil,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.only(bottom: 40),
                children: [
                  for (final x in b)
                    BarisSelesai(x, kini: kini, onTap: () {
                      s.kenali(x);
                      unawaited(buka(context, LayarChat(ruang: s.buka(x.chat))));
                    }, onLongPress: () => bukaMenuChat(context, s, x)),
                ],
              ),
            ),
      dok: null,
    );
  }
}
