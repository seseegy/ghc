library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

const modelPintar = 'auto';

/// Nama yang ditampilkan. Model selain Pintar memakai id-nya sendiri, tanpa nama pembuatnya.
String namaModel(String? id, Teks t) => id == null || id == modelPintar ? t.pintar : namaTerakhir(id);

class CipModel extends StatelessWidget {
  const CipModel(this.model, {super.key, required this.onTap});
  final String? model;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Cip(namaModel(model, context.t), ikon: Ikon.bintang, warnaIkon: context.w.kunci, onTap: onTap);
}

/// Saldo, pilihan model, dan seberapa dalam berpikir. Untuk satu chat, atau untuk chat baru kalau [ruang] kosong.
class LayarModel extends StatefulWidget {
  const LayarModel({super.key, required this.server, this.ruang, this.awal});
  final Server server;
  final RuangChat? ruang;

  /// Isi yang sudah ada, untuk gambar acuan.
  final Isi? awal;
  @override
  State<LayarModel> createState() => _LayarModelState();
}

class _LayarModelState extends State<LayarModel> {
  /// Daftar terakhir, supaya layar ini tidak kosong setiap kali dibuka.
  static Isi? _terakhir;
  late Isi? _isi = widget.awal ?? _terakhir;
  String? _galat;
  final _cari = TextEditingController();

  @override
  void initState() {
    super.initState();
    if (widget.awal == null) unawaited(_ambil());
  }

  @override
  void dispose() {
    _cari.dispose();
    super.dispose();
  }

  Future<void> _ambil() async {
    try {
      final d = await widget.server.minta('models') as Isi;
      _terakhir = d;
      if (!mounted) return;
      setState(() {
          _isi = d;
          _galat = null;
        });
      widget.server.minta('account').ignore();
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Listenable.merge([widget.server, widget.ruang]), builder: (context, _) => _bangun(context));

  Widget _bangun(BuildContext context) {
    final t = context.t, w = context.w, d = _isi, a = Lingkup.of(context), r = widget.ruang;
    final set = r?.k.setelan;
    final pilih = r == null ? (a.baca('baru:model') ?? d?['chosen'] as String? ?? modelPintar) : (set?.model ?? modelPintar);
    final dalam = r == null ? (a.baca('baru:berpikir') ?? d?['thinking'] as String? ?? 'medium') : (set?.berpikir ?? 'medium');
    final semua = (d?['models'] as List? ?? const []).cast<Isi>().toList();
    final q = _cari.text.trim().toLowerCase();
    final tampil = q.isEmpty ? semua : [for (final m in semua) if ((m['id']! as String).toLowerCase().contains(q)) m];
    final maks = semua.map((m) => m['credits']).whereType<num>().fold<double>(0, (a, b) => b > a ? b.toDouble() : a);
    final kini = semua.where((m) => m['id'] == pilih).firstOrNull;
    final tingkat = (kini?['thinking'] as List?)?.cast<String>().toList() ?? tingkatBerpikir;

    void ganti(String id) {
      if (r == null) {
        a.tulis('baru:model', id);
      } else {
        unawaited(r.atur(model: id));
      }
    }

    final auto = d?['auto'] as Isi?;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.modelKredit),
      isi: ListView.builder(
        padding: const EdgeInsets.only(bottom: Kerangka.balik + 16),
        itemCount: tampil.length + 1,
        itemBuilder: (context, i) {
          if (i > 0) return _Model(tampil[i - 1], maks: maks, dipilih: tampil[i - 1]['id'] == pilih, onTap: () => ganti(tampil[i - 1]['id']! as String));
          return Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _Saldo(widget.server.akun),
                const SizedBox(height: 22),
                Row(children: [Expanded(child: Text(r == null ? t.untukBaru : t.untukChat, style: Huruf.subjudul.w(w.teks))), Text(t.perJutaToken, style: Huruf.kecil.w(w.redup))]),
                const SizedBox(height: 10),
                if (auto != null)
                  Tekan(
                    onTap: () => ganti(modelPintar),
                    terpilih: pilih == modelPintar,
                    skala: .985,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(20), border: Border.all(color: pilih == modelPintar ? w.aksi : w.kartu, width: 1.5)),
                      child: Row(
                        children: [
                          GambarIkon(Ikon.bintang, ukuran: 18, warna: w.kunci),
                          const SizedBox(width: 14),
                          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(auto['name']! as String, style: Huruf.subjudul.w(w.teks)), Text(auto['about']! as String, style: Huruf.kecil.w(w.redup))])),
                          if (pilih == modelPintar) GambarIkon(Ikon.centang, ukuran: 20, warna: w.tautan),
                        ],
                      ),
                    ),
                  ),
                if (d == null) Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))),
                if (semua.length > 12) Padding(padding: const EdgeInsets.only(top: 12), child: KolomSatu(isi: _cari, petunjuk: t.cariModel, ikon: Ikon.cari, onUbah: (_) => setState(() {}))),
              ],
            ),
          );
        },
      ),
      dok: IsiDok(
        'berpikir',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(padding: const EdgeInsets.symmetric(horizontal: 3), child: Row(children: [Expanded(child: Text(t.seberapaDalam, style: Huruf.kecil.w(w.redup))), if (r?.k.bekerja ?? false) Flexible(child: Text(t.modelBerlaku, textAlign: TextAlign.right, style: Huruf.kecil.w(w.redup)))])),
            const SizedBox(height: 10),
            Segmen(
              pilihan: [for (final x in tingkatBerpikir) (x, t.tingkat(x), tingkat.contains(x))],
              kini: dalam,
              onPilih: r != null && !widget.server.tersambung ? null : (x) => r == null ? a.tulis('baru:berpikir', x) : unawaited(r.atur(berpikir: x)),
            ),
          ],
        ),
      ),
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

class Batang extends StatelessWidget {
  const Batang(this.isi, {super.key, this.tinggi = 5, required this.warna});
  final double isi, tinggi;
  final Color warna;
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(tinggi / 2),
        child: SizedBox(
          height: tinggi,
          child: ColoredBox(color: context.w.tombol, child: FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: isi, child: DecoratedBox(decoration: BoxDecoration(color: warna, borderRadius: BorderRadius.circular(tinggi / 2))))),
        ),
      );
}

class _Model extends StatelessWidget {
  const _Model(this.m, {required this.maks, required this.dipilih, required this.onTap});
  final Isi m;
  final double maks;
  final bool dipilih;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final harga = m['credits'] as num?, sehat = m['health'] as String? ?? '', mati = m['down'] == true;
    final bisa = [if (m['vision'] == true) t.bisaGambar, if ((m['thinking'] as List?)?.isNotEmpty ?? false) t.bisaBerpikir].join(' · ');
    return Tekan(
      onTap: onTap,
      terpilih: dipilih,
      skala: .985,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 62),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(m['id']! as String, style: Huruf.mono.copyWith(color: w.teks, fontSize: 13)),
                    if (mati && sehat.isNotEmpty) Text(sehat, style: Huruf.kecil.w(w.tanya)) else if (bisa.isNotEmpty) Text(bisa, style: Huruf.kecil.w(w.redup)),
                  ],
                ),
              ),
              if (dipilih) Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: GambarIkon(Ikon.centang, ukuran: 18, warna: w.tautan)),
              const SizedBox(width: 8),
              if (harga != null) SizedBox(width: 64, child: Batang(maks == 0 ? 0 : (harga / maks).clamp(.06, 1), warna: w.tautan)),
              ConstrainedBox(constraints: const BoxConstraints(minWidth: 48), child: Text(harga == null ? '–' : t.angka(harga), textAlign: TextAlign.right, style: Huruf.monoKecil.w(w.teks))),
            ],
          ),
        ),
      ),
    );
  }
}

/// Beberapa pilihan berjajar; satu yang aktif.
class Segmen extends StatelessWidget {
  const Segmen({super.key, required this.pilihan, required this.kini, required this.onPilih});

  /// Nilai, tulisan, dan apakah bisa dipilih.
  final List<(String, String, bool)> pilihan;
  final String kini;
  final ValueChanged<String>? onPilih;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          for (final (id, nama, bisa) in pilihan)
            Expanded(
              child: Tekan(
                onTap: onPilih == null || !bisa ? null : () => onPilih!(id),
                label: nama,
                terpilih: id == kini,
                child: AnimatedContainer(
                  duration: Gerak.cepat,
                  constraints: const BoxConstraints(minHeight: 44),
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  decoration: BoxDecoration(color: id == kini ? w.aksi : w.aksi.withValues(alpha: 0), borderRadius: BorderRadius.circular(14)),
                  child: FittedBox(fit: BoxFit.scaleDown, child: Text(nama, style: Huruf.kecil.copyWith(color: id == kini ? w.diAksi : w.redup.withValues(alpha: bisa ? 1 : .4), fontWeight: FontWeight.w600))),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
