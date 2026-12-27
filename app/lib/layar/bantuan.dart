/// Pusat bantuan: panduan yang ikut di dalam app, arti ikon dan gestur, pemeriksaan masalah, dan bertanya ke agent.
/// Semuanya kecuali yang terakhir bisa dibuka tanpa sambungan ke server.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/perintah.dart';
import '../bagian/rel.dart';
import '../bagian/salin.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart';
import '../keadaan/periksa.dart';
import '../keadaan/uraian.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'rute.dart';

const _panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));
const _tepi = EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 24);

Widget _judul(BuildContext context, String x) => Padding(padding: const EdgeInsets.fromLTRB(3, 18, 0, 4), child: Semantics(header: true, child: Text(x, style: Huruf.kecil.w(context.w.redup))));

/// Tombol "?" di layar yang sering membingungkan. Langsung ke bagian panduannya.
class TombolBantuan extends StatelessWidget {
  const TombolBantuan(this.topik, {super.key});
  final Topik topik;
  @override
  Widget build(BuildContext context) => TombolIkon(Ikon.bantuan, label: context.t.bantuan, ukuran: 20, onTap: () => unawaited(buka(context, LayarBagian(topik.jangkar(context.t.id)))));
}

/// Menunggu panduannya terbaca dari dalam app. Setelah sekali terbaca, tampil tanpa jeda.
class _DenganPanduan extends StatelessWidget {
  const _DenganPanduan(this.isi);
  final Widget Function(BuildContext context, Panduan p) isi;
  @override
  Widget build(BuildContext context) {
    final id = context.t.id, siap = Panduan.siap(id);
    if (siap != null) return isi(context, siap);
    return FutureBuilder(future: Panduan.muat(id), builder: (context, x) => x.hasData ? isi(context, x.data!) : const Center(child: Memuat()));
  }
}

class LayarBantuan extends StatefulWidget {
  const LayarBantuan({super.key});
  @override
  State<LayarBantuan> createState() => _LayarBantuanState();
}

class _LayarBantuanState extends State<LayarBantuan> {
  final _cari = TextEditingController();

  @override
  void dispose() {
    _cari.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.bantuan, sub: t.versiApp(versiApp)),
      isi: _DenganPanduan((context, p) => ValueListenableBuilder(
            valueListenable: _cari,
            builder: (context, v, _) => ListView(key: ValueKey(v.text.trim().isEmpty), padding: _tepi, children: v.text.trim().isEmpty ? _semua(context, p) : _hasil(context, p.cari(v.text))),
          )),
      dok: IsiDok('bantuan', KolomSatu(isi: _cari, petunjuk: t.bantuanCari, ikon: Ikon.cari)),
    );
  }

  List<Widget> _semua(BuildContext context, Panduan p) {
    final t = context.t, a = Lingkup.of(context), s = a.server;
    final sebab = s == null ? t.cekTanpaServer : (!s.tersambung ? t.putusJudul : (s.bisa.contains('guide') ? null : t.perluServer(t.tanyaApp)));
    return [
      BarisMenu(ikon: Ikon.perisai, judul: t.periksaMasalah, sub: t.periksaMasalahIsi, kanan: _panah, onTap: () => unawaited(buka(context, const LayarPeriksa()))),
      BarisMenu(ikon: Ikon.pilih, judul: t.gestur, sub: t.gesturSub, kanan: _panah, onTap: () => unawaited(buka(context, const LayarGestur()))),
      BarisMenu(
        ikon: Ikon.pensil,
        judul: t.tanyaApp,
        sub: sebab ?? t.tanyaAppIsi,
        onTap: sebab != null
            ? null
            : () {
                Navigator.of(context).popUntil((r) => r.isFirst);
                a.tanyakan(t.tanyaAppAwal);
              },
      ),
      _judul(context, t.panduan),
      for (final b in p.bagian) BarisMenu(judul: b.judul, kanan: _panah, onTap: () => unawaited(buka(context, LayarBagian(b.jangkar)))),
    ];
  }

  List<Widget> _hasil(BuildContext context, List<Temuan> ada) => [
        if (ada.isEmpty) Padding(padding: const EdgeInsets.fromLTRB(3, 12, 0, 12), child: Semantics(liveRegion: true, child: Text(context.t.bantuanKosong, style: Huruf.isi.w(context.w.redup)))),
        for (final x in ada) BarisMenu(judul: x.bagian.judul, sub: x.cuplikan, kanan: _panah, onTap: () => unawaited(buka(context, LayarBagian(x.bagian.jangkar, blok: x.blok)))),
      ];
}

/// Satu bagian panduan, dibuka di [blok] atau di judul kecil yang ditunjuk [jangkar].
class LayarBagian extends StatefulWidget {
  const LayarBagian(this.jangkar, {super.key, this.blok});
  final String jangkar;
  final int? blok;
  @override
  State<LayarBagian> createState() => _LayarBagianState();
}

class _LayarBagianState extends State<LayarBagian> {
  final _tujuan = GlobalKey();
  bool _sudah = false;

  void _keTujuan() {
    if (_sudah) return;
    _sudah = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_tujuan.currentContext case final c? when c.mounted) unawaited(Scrollable.ensureVisible(c));
    });
  }

  /// Tabel panduan berisi nama dan penjelasannya. Di HP lebih mudah dibaca bertumpuk daripada digeser ke samping.
  Widget _tabel(BuildContext context, Tabel x) {
    final w = context.w;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final b in x.baris.skip(1))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: MergeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final (i, s) in b.indexed) TeksKaya(s, gaya: i == 0 ? Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600) : Huruf.kecil.w(w.redup), onTautan: _tautan),
                ],
              ),
            ),
          ),
      ],
    );
  }

  void _tautan(String url) {
    final j = jangkarDari(url);
    unawaited(j == null ? Lingkup.baca(context).hp.bukaAlamat(url).catchError((Object _) {}) : buka(context, LayarBagian(j)));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t;
    return _DenganPanduan((context, p) {
      final x = p.cariJangkar(widget.jangkar), b = x?.bagian, mulai = widget.blok ?? x?.blok ?? 0;
      if (mulai > 0) _keTujuan();
      return Kerangka(
        nempel: false,
        kepala: Kepala(judul: b?.judul ?? t.bantuan, sub: b == null ? null : t.panduan),
        isi: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, Kerangka.balik + 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (b == null) Text(t.bantuanKosong, style: Huruf.isi.w(context.w.redup)),
              for (final (i, y) in (b?.blok ?? const <Blok>[]).indexed)
                Padding(key: i == mulai ? _tujuan : null, padding: EdgeInsets.only(top: y is Judul ? 14 : (y is Butiran ? 3 : 6), bottom: y is Butiran ? 3 : 6), child: y is Tabel ? _tabel(context, y) : BlokTulisan(y, aksi: AksiChat(tautan: _tautan))),
            ],
          ),
        ),
        dok: null,
      );
    });
  }
}

/// Arti butir, ikon, warna, gestur, mode, dan perintah. Gambarnya sama dengan yang tampil di layar lain.
class LayarGestur extends StatelessWidget {
  const LayarGestur({super.key});

  static const butir = [Butir.jalan, Butir.selesai, Butir.izin, Butir.gagal, Butir.subagent, Butir.latar];
  static const ikon = [Ikon.klip, Ikon.panahAtas, Ikon.bintang, Ikon.perisai, Ikon.folder, Ikon.cari, Ikon.sematkan, Ikon.loncengMati, Ikon.titikTiga, Ikon.bungkus, Ikon.salin, Ikon.sidikJari];

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    Widget baris(Widget? tanda, String isi, [String? sub]) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (tanda != null) ...[ExcludeSemantics(child: SizedBox(width: 26, height: 24, child: Center(child: tanda))), const SizedBox(width: 14)] else const SizedBox(width: 3),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [Text(isi, style: Huruf.isi.copyWith(color: w.teks, fontWeight: sub == null ? null : FontWeight.w600)), if (sub != null) Text(sub, style: Huruf.kecil.w(w.redup))],
                ),
              ),
            ],
          ),
        );
    Widget warna(Color c) => DecoratedBox(decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(5)), child: const SizedBox.square(dimension: 16));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.gestur, sub: t.gesturSub),
      isi: ListView(
        padding: _tepi,
        children: [
          _judul(context, t.gesturJari),
          for (final (nama, isi) in t.gesturDaftar) baris(null, nama, isi),
          _judul(context, t.gesturTanda),
          for (final b in butir) baris(ButirRel(b), t.butirArti(b.name)),
          _judul(context, t.gesturIkon),
          for (final i in ikon) baris(GambarIkon(i, warna: i == Ikon.bintang ? w.kunci : null), t.ikonArti(i.name)),
          _judul(context, t.gesturWarna),
          for (final (c, isi) in [(w.tanya, t.warnaTanya), (w.berhasil, t.warnaBerhasil), (w.gagal, t.warnaGagal), (w.tautan, t.warnaTautan)]) baris(warna(c), isi),
          _judul(context, t.modeJudul),
          for (final m in const ['ask_risky', 'ask_all', 'plan', 'bypass']) baris(GambarIkon(m == 'plan' ? Ikon.papanKlip : Ikon.perisai, warna: m == 'bypass' ? w.gagal : null), t.mode(m), t.modeIsi(m)),
          _judul(context, t.gesturPerintah),
          for (final x in perintahApp)
            Padding(
              padding: const EdgeInsets.fromLTRB(3, 6, 0, 6),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('/$x', style: Huruf.mono.w(w.tautan)), Text(t.perintahIsi(x), style: Huruf.kecil.w(w.redup))]),
            ),
        ],
      ),
      dok: null,
    );
  }
}

/// Langkah cek berurutan. Setiap langkah bisa dijalankan sendiri, dan hasilnya bisa disalin.
class LayarPeriksa extends StatefulWidget {
  const LayarPeriksa({super.key});
  @override
  State<LayarPeriksa> createState() => _LayarPeriksaState();
}

class _LayarPeriksaState extends State<LayarPeriksa> with WidgetsBindingObserver {
  late final _pemeriksa = Pemeriksa(Lingkup.baca(context));
  final _hasil = <Cek, HasilCek>{};
  Cek? _jalan;

  /// Yang setelannya sedang dibuka di Android; diperiksa ulang begitu kembali.
  Cek? _dibuka;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    final c = _dibuka;
    if (s != AppLifecycleState.resumed || c == null) return;
    _dibuka = null;
    unawaited(_periksa([c]));
  }

  Future<void> _periksa(List<Cek> semua) async {
    if (_jalan != null) return;
    for (final c in semua) {
      if (!mounted) return;
      setState(() => _jalan = c);
      final h = await _pemeriksa.jalankan(c);
      if (!mounted) return;
      _hasil[c] = h;
    }
    if (mounted) setState(() => _jalan = null);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, sibuk = _jalan != null;
    Butir tanda(Cek c) => c == _jalan ? Butir.jalan : switch (_hasil[c]?.nilai) { Nilai.baik => Butir.selesai, Nilai.perhatian => Butir.izin, Nilai.buruk => Butir.gagal, _ => Butir.diam };
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.periksaMasalah, kanan: const TombolBantuan(Topik.masalah)),
      isi: ListView(
        padding: const EdgeInsets.only(top: 8, bottom: Kerangka.balik + 24),
        children: [
          for (final c in Cek.values)
            BarisRel(
              butir: tanda(c),
              atas: c == Cek.values.first ? Garis.tiada : Garis.biasa,
              bawah: c == Cek.values.last ? Garis.tiada : Garis.biasa,
              pusat: 24,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Semantics(
                    liveRegion: _hasil[c] != null,
                    child: BarisMenu(
                      judul: t.cekNama(c.name),
                      sub: c == _jalan ? t.cekMemeriksa : (_hasil[c]?.isi ?? t.cekKetuk),
                      warnaSub: c == _jalan ? null : switch (_hasil[c]?.nilai) { Nilai.buruk => w.gagal, Nilai.perhatian => w.tanya, _ => null },
                      onTap: sibuk ? null : () => unawaited(_periksa([c])),
                      // Tetap terbaca selagi langkah lain diperiksa.
                      kanan: const SizedBox(),
                    ),
                  ),
                  if (c != _jalan) ...[
                    if (_hasil[c]?.perintah case final p?) Padding(padding: const EdgeInsets.only(left: 3, bottom: 8), child: KotakPerintah(p, latar: w.kartu)),
                    if (_hasil[c]?.setelan case final f?)
                      Padding(
                        padding: const EdgeInsets.only(left: 3, bottom: 8),
                        child: Tombol(t.cekBukaSetelan, ikon: Ikon.keluar, onTap: () {
                          _dibuka = c;
                          unawaited(f().catchError((Object _) {}));
                        }),
                      ),
                  ],
                ],
              ),
            ),
        ],
      ),
      dok: IsiDok(
        'periksa',
        TombolBerdua(
          Tombol(t.cekSalin, ikon: Ikon.salin, onTap: _hasil.isEmpty || sibuk
              ? null
              : () {
                  unawaited(salinTeks(_pemeriksa.laporan(_hasil)));
                  Lingkup.baca(context).beriTahu(t.cekTersalin);
                }),
          Tombol(t.cekSemua, jenis: JenisTombol.utama, menunggu: sibuk, tinggi: 48, onTap: sibuk ? null : () => unawaited(_periksa(Cek.values))),
        ),
      ),
    );
  }
}
