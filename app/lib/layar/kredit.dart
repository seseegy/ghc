/// Saldo, paket yang akan hangus, dan batas pemakaian per hari.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/segarkan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';
import 'model.dart';

Future<bool> bolehUbahBatas(Aplikasi app, num lama, double baru) async {
  if (lama == 0 || (baru != 0 && baru <= lama)) return true;
  final ya = await app.periksaKunci(app.teks.sidikAlasan);
  if (ya == null) app.beriTahu(app.teks.sidikTakAda);
  return ya == true;
}

/// Batas kredit satu chat. [sesudah] dipanggil kalau jadi diganti.
Future<void> aturBatasChat(BuildContext context, Server s, String chat, num lama, VoidCallback sesudah) {
  final app = Lingkup.baca(context), t = context.t;
  return bukaPilihan(context, judul: t.batasChatJudul, isi: (tutup) => [
        Text(t.batasNaik, style: Huruf.kecil.w(context.w.redup)),
        jarakDok,
        KolomBatas(lama, petunjuk: t.batasChatPetunjuk, simpan: (x) {
          tutup();
          unawaited(() async {
            if (x == lama || !await bolehUbahBatas(app, lama, x)) return;
            try {
              await s.minta('limits.set', {'chat': chat, 'session': x});
            } on GalatServer catch (e) {
              return app.beriTahu(e.teks);
            } on Terputus {
              return app.beriTahu(app.teks.putusJudul);
            }
            app.beriTahu(app.teks.batasChatTersimpan);
            sesudah();
          }());
        }),
      ]);
}

class LayarKredit extends StatefulWidget {
  const LayarKredit({super.key, required this.server, this.kini});
  final Server server;
  final DateTime? kini;
  @override
  State<LayarKredit> createState() => _LayarKreditState();
}

class _LayarKreditState extends State<LayarKredit> {
  Isi? _isi;
  String? _galat;
  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  Future<void> _ambil() async {
    String? galat;
    try {
      _isi = await s.ambilKredit();
    } on GalatServer catch (e) {
      galat = e.teks;
    } on Terputus {
      galat = s.teks.putusJudul;
    }
    if (mounted) setState(() => _galat = galat);
  }

  /// Menurunkan batas boleh kapan saja. Menaikkan atau mematikannya diperiksa seperti di kartu batas: dengan kunci layar.
  Future<void> _simpan(double baru) async {
    final app = Lingkup.baca(context), lama = s.akun?.batas ?? 0;
    if (baru == lama || !await bolehUbahBatas(app, lama, baru)) return;
    if (await s.coba('limits.set', {'daily': baru}) == null) return;
    app.beriTahu(app.teks.batasTersimpan);
    await _ambil();
  }

  /// Sama seperti batas kredit: menyalakan boleh kapan saja, mematikan diperiksa dengan kunci layar.
  Future<void> _aturRem(bool nyala) async {
    final app = Lingkup.baca(context);
    if (!nyala && !await bolehUbahBatas(app, 1, 0)) return;
    if (await s.coba('limits.set', {'brake': nyala}) == null) return;
    await _ambil();
  }

  void _aturBatas() {
    final t = context.t, lama = s.akun?.batas ?? 0;
    unawaited(bukaPilihan(context, judul: t.batasHarianJudul, isi: (tutup) => [
          Text(t.batasNaik, style: Huruf.kecil.w(context.w.redup)),
          jarakDok,
          KolomBatas(lama, simpan: (x) {
            tutup();
            unawaited(_simpan(x));
          }),
        ]));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: s, builder: (context, _) => _bangun(context));

  Widget _bangun(BuildContext context) {
    final t = context.t, w = context.w, a = s.akun, kini = widget.kini ?? DateTime.now();
    final paket = [
      for (final b in (_isi?['batches'] as List? ?? const []).cast<Isi>()) (sisa: b['left']! as num, habis: DateTime.tryParse(b['expires'] as String? ?? '')?.toLocal()),
    ]..sort((x, y) => (x.habis ?? DateTime(9999)).compareTo(y.habis ?? DateTime(9999)));
    final tingkat = _isi?['tier'] as String?;
    Widget judul(String x) => Padding(padding: const EdgeInsets.only(top: 24, bottom: 4), child: Semantics(header: true, child: Text(x, style: Huruf.kecil.w(w.redup))));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.kreditJudul, sub: tingkat == null ? s.kenal.nama : '${t.tingkatAkun}: $tingkat'),
      isi: SegarkanTarik(
        onSegarkan: _ambil,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
          children: [
            _Saldo(a),
            if (_galat != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_galat!, style: Huruf.kecil.w(w.tanya))),
            if (paket.isNotEmpty) ...[
              judul(t.paketKredit),
              for (final p in paket)
                MergeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 9),
                    child: Row(
                      children: [
                        Expanded(child: Text(t.paketSisa(t.angka(p.sisa)), style: Huruf.isi.w(w.teks))),
                        // Tujuh hari terakhir diberi warna.
                        Text(p.habis == null ? t.tidakHangus : t.hangus(t.tanggal(p.habis!, kini)), style: Huruf.kecil.w(p.habis != null && p.habis!.difference(kini).inDays < 7 ? w.tanya : w.redup)),
                      ],
                    ),
                  ),
                ),
            ],
            const SizedBox(height: 16),
            if (a != null)
              BarisMenu(
                ikon: Ikon.perisai,
                judul: t.batasHarianJudul,
                sub: a.batas > 0 ? t.batasHarianIsi(t.angka(a.batas)) : t.batasHarianMati,
                kanan: const Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18)),
                onTap: s.tersambung ? _aturBatas : null,
              ),
            if (a?.rem case final nyala?)
              BarisMenu(
                ikon: Ikon.jam,
                judul: t.remBoros,
                sub: nyala ? t.remBorosNyala : t.remBorosMati,
                nyala: nyala,
                kanan: Padding(padding: const EdgeInsets.only(left: 12), child: ExcludeSemantics(child: Saklar(nyala: nyala, onUbah: s.tersambung ? (x) => unawaited(_aturRem(x)) : null))),
                onTap: s.tersambung ? () => unawaited(_aturRem(!nyala)) : null,
              ),
          ],
        ),
      ),
      dok: null,
    );
  }
}

class KolomBatas extends StatefulWidget {
  const KolomBatas(this.lama, {super.key, required this.simpan, this.petunjuk});
  final num lama;
  final String? petunjuk;
  final ValueChanged<double> simpan;
  @override
  State<KolomBatas> createState() => _KolomBatasState();
}

class _KolomBatasState extends State<KolomBatas> {
  final _isi = TextEditingController();

  @override
  void dispose() {
    _isi.dispose();
    super.dispose();
  }

  /// `2,5` dan `2.5` sama-sama diterima. Nol berarti mati, jadi itu punya tombol sendiri.
  double? get _angka {
    final x = double.tryParse(_isi.text.trim().replaceAll(',', '.'));
    return x == null || !x.isFinite || x <= 0 || x > 1000000 ? null : x;
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        KolomSatu(isi: _isi, petunjuk: widget.petunjuk ?? t.batasPetunjuk, angka: true, onSelesai: (_) {
          if (_angka case final x?) widget.simpan(x);
        }),
        jarakDok,
        ValueListenableBuilder(
          valueListenable: _isi,
          builder: (context, _, _) => TombolBerdua(
            Tombol(t.matikanBatas, onTap: widget.lama > 0 ? () => widget.simpan(0) : null),
            Tombol(t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: _angka == null ? null : () => widget.simpan(_angka!)),
          ),
        ),
      ],
    );
  }
}

class _Saldo extends StatelessWidget {
  const _Saldo(this.akun);
  final Akun? akun;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, a = akun;
    final saldo = a?.saldo;
    if (a == null || saldo == null) return Text(t.saldoTakTahu, style: Huruf.isi.w(w.redup));
    final bagian = a.batas > 0 ? (a.hariIni / a.batas).clamp(0.0, 1.0).toDouble() : 0.0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        MergeSemantics(
          child: Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 8, children: [Text(t.angka(saldo, 1), style: Huruf.angka.w(w.teks)), Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(t.kreditTersisa, style: Huruf.isi.w(w.redup)))]),
        ),
        const SizedBox(height: 8),
        Row(children: [Expanded(child: Text(t.hariIni(t.angka(a.hariIni)), style: Huruf.kecil.w(w.teks))), Text(a.batas > 0 ? t.batasHarian(t.angka(a.batas)) : t.tanpaBatas, style: Huruf.kecil.w(w.redup))]),
        if (a.batas > 0) Padding(padding: const EdgeInsets.only(top: 7), child: Batang(bagian, tinggi: 8, warna: bagian >= .9 ? w.tanya : w.aksi)),
      ],
    );
  }
}
