/// Semua gambar, berkas, dan tautan dari satu chat. Daftarnya disusun server, jadi yang ada di riwayat yang belum dimuat HP
/// ikut tampil.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart' show AngkaBeda, Berjalan;
import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/lampiran.dart';
import '../bagian/memuat.dart';
import '../bagian/pratinjau.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/gambar.dart';
import '../keadaan/server.dart';
import '../keadaan/tautan.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart' show bukaPilihan;
import 'gambar.dart';
import 'rute.dart';
import 'tinjau.dart';

enum _Tab {
  gambar('image', Ikon.gambar, 60),
  berkas('file', Ikon.berkas, 200),
  tautan('link', Ikon.tautan, 60);

  const _Tab(this.jenis, this.ikon, this.sekali);
  final String jenis;
  final Ikon ikon;
  final int sekali;
}

/// Yang sudah diterima untuk satu tab.
class _Daftar {
  final isi = <Isi>[];
  bool lagi = true, jalan = false;
  String? galat;
}

class LayarMedia extends StatefulWidget {
  const LayarMedia({super.key, required this.ruang, required this.onTautan});
  final RuangChat ruang;
  final ValueChanged<String> onTautan;
  @override
  State<LayarMedia> createState() => _LayarMediaState();
}

class _LayarMediaState extends State<LayarMedia> {
  _Tab _tab = _Tab.gambar;
  final _semua = {for (final x in _Tab.values) x: _Daftar()};
  final _gulir = ScrollController();

  /// Sedang memuat riwayat lama untuk menemukan satu pesan.
  bool _mencari = false;
  RuangChat get r => widget.ruang;
  Server get s => r.server;

  @override
  void initState() {
    super.initState();
    _gulir.addListener(() {
      if (_gulir.position.extentAfter < 600) unawaited(_ambil(_tab));
    });
    unawaited(_ambil(_tab));
  }

  @override
  void dispose() {
    _gulir.dispose();
    super.dispose();
  }

  Future<void> _ambil(_Tab tab, {bool ulang = false}) async {
    final d = _semua[tab]!;
    if (d.jalan || !d.lagi || (d.galat != null && !ulang)) return;
    setState(() {
      d.jalan = true;
      d.galat = null;
    });
    try {
      final x = await s.minta('media', {'chat': r.chat, 'kind': tab.jenis, 'limit': tab.sekali, 'after': ?d.isi.lastOrNull?['key']}) as Isi;
      final ada = {for (final y in d.isi) y['key']};
      d.isi.addAll((x['items']! as List).cast<Isi>().where((y) => ada.add(y['key'])));
      d.lagi = x['more'] == true;
    } on GalatServer catch (e) {
      d.galat = e.teks;
    } on Terputus {
      d.galat = s.teks.putusJudul;
    }
    d.jalan = false;
    if (!mounted) return;
    setState(() {});
    // Halaman pertama bisa belum memenuhi layar, jadi tidak ada yang bisa digulir untuk meminta yang berikutnya.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && tab == _tab && _gulir.hasClients && _gulir.position.extentAfter < 600) unawaited(_ambil(tab));
    });
  }

  void _pilih(_Tab x) {
    if (x == _tab) return;
    setState(() => _tab = x);
    if (_gulir.hasClients) _gulir.jumpTo(0);
    if (_semua[x]!.isi.isEmpty) unawaited(_ambil(x, ulang: true));
  }

  static AsalGambar _asal(Isi x) => AsalGambar(e: x['call'] == null ? x['e'] as String? : null, call: x['call'] as String?, i: x['i']! as int);

  void _bukaGambar(Isi x) {
    final semua = [for (final y in _semua[_Tab.gambar]!.isi) _asal(y)];
    unawaited(buka(context, LayarGambar(pemuat: s.gambar, chat: r.chat!, asal: semua, awal: semua.indexOf(_asal(x)))));
  }

  // --- satu butir ---
  void _pilihan(Isi x, String judul) {
    final t = context.t;
    unawaited(HapticFeedback.selectionClick());
    unawaited(bukaPilihan(context, judul: judul, isi: (tutup) {
      VoidCallback lalu(VoidCallback f) => () {
            tutup();
            f();
          };
      return [
        BarisMenu(ikon: Ikon.panahAtas, judul: t.lompatPesan, onTap: lalu(() => unawaited(_lompat(x)))),
        if (x['i'] != null) ...[
          BarisMenu(ikon: Ikon.bagikan, judul: t.bagikan, onTap: lalu(() => unawaited(_keluarkan(x, simpan: false)))),
          BarisMenu(ikon: Ikon.unduh, judul: t.simpanHp, onTap: lalu(() => unawaited(_keluarkan(x, simpan: true)))),
        ],
        if (x['url'] case final String url) ...[
          BarisMenu(ikon: Ikon.keluar, judul: t.bukaBrowser, onTap: lalu(() => widget.onTautan(url))),
          BarisSalin(t.salinAlamat, url, tutup: tutup),
          BarisMenu(ikon: Ikon.bagikan, judul: t.bagikan, onTap: lalu(() => unawaited(Lingkup.baca(context).hp.bagikanTeks(url)))),
        ],
        if (x['path'] case final String path) BarisSalin(t.salinNama, path, tutup: tutup),
      ];
    }));
  }

  Future<void> _keluarkan(Isi x, {required bool simpan}) async {
    try {
      final isi = await s.gambar.ambil(r.chat!, _asal(x));
      if (mounted) await keluarkanGambar(Lingkup.baca(context), isi, simpan: simpan);
    } on GalatServer catch (e) {
      s.saatKabar?.call(e.teks);
    }
  }

  /// Pesannya bisa ada di riwayat yang belum dimuat, jadi itu dimuat dulu di sini, baru chatnya dibuka di tempatnya.
  Future<void> _lompat(Isi x) async {
    final n = Navigator.of(context), titik = TitikChat(x);
    setState(() => _mencari = true);
    while (mounted && _mencari && !r.memuat(titik) && r.k.adaLama && s.tersambung) {
      if (r.memuatLama) {
        await Future<void>.delayed(const Duration(milliseconds: 60));
        continue;
      }
      final semula = r.k.entri.length;
      await r.muatLama();
      if (r.k.entri.length == semula) break;
    }
    if (!mounted || !_mencari) return;
    setState(() => _mencari = false);
    r.memuat(titik) ? n.pop(titik) : s.saatKabar?.call(s.tersambung ? s.teks.pesanTakKetemu : s.teks.putusJudul);
  }

  // --- tampilan ---
  static String _waktu(BuildContext context, Isi x) => context.t.kapanLengkap(x['at']! as int, Berjalan.kiniServer);

  List<Widget> _isi(BuildContext context) {
    final t = context.t, w = context.w, d = _semua[_tab]!;
    Widget pad(Widget x, {double kiri = 20}) => SliverPadding(padding: EdgeInsets.symmetric(horizontal: kiri), sliver: x);
    Widget judul(String x, {bool awal = false, double kiri = 40}) => pad(SliverToBoxAdapter(child: Padding(padding: EdgeInsets.only(left: kiri), child: JudulBagian(x, awal: awal))));
    if (_tab == _Tab.berkas) {
      final ubah = [for (final x in d.isi) if (x['path'] != null) x], kirim = [for (final x in d.isi) if (x['name'] != null) x];
      return [
        for (final (nama, isi) in [(t.mediaDiubah, ubah), (t.mediaDikirim, kirim)])
          if (isi.isNotEmpty) ...[
            judul(nama, awal: identical(isi, ubah) || ubah.isEmpty),
            pad(SliverList.builder(itemCount: isi.length, itemBuilder: (context, i) => _berkas(context, isi[i]))),
          ],
      ];
    }
    final hari = <(String, List<Isi>)>[];
    for (final x in d.isi) {
      final h = t.hariTanda(x['at']! as int, Berjalan.kiniServer);
      hari.isNotEmpty && hari.last.$1 == h ? hari.last.$2.add(x) : hari.add((h, [x]));
    }
    return [
      for (final (i, (nama, isi)) in hari.indexed) ...[
        judul(nama, awal: i == 0, kiri: _tab == _Tab.gambar ? 0 : 40),
        pad(
          kiri: _tab == _Tab.gambar ? 16 : 20,
          _tab == _Tab.gambar
              ? SliverGrid.builder(
                  gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 130, mainAxisSpacing: 8, crossAxisSpacing: 8),
                  itemCount: isi.length,
                  itemBuilder: (context, i) {
                    final x = isi[i];
                    return Tekan(
                      key: ValueKey(x['key']),
                      onTap: () => _bukaGambar(x),
                      onLongPress: () => _pilihan(x, '${t.gambarSatu} · ${_waktu(context, x)}'),
                      label: '${t.gambarSatu}, ${_waktu(context, x)}',
                      child: ClipRRect(borderRadius: BorderRadius.circular(16), child: IsiGambar(_asal(x), pemuat: s.gambar, chat: r.chat!, kecil: true)),
                    );
                  },
                )
              : SliverList.builder(itemCount: isi.length, itemBuilder: (context, i) => _tautan(context, isi[i])),
        ),
      ],
      if (d.isi.isNotEmpty && d.jalan) const SliverToBoxAdapter(child: Padding(padding: EdgeInsets.all(20), child: Center(child: Memuat()))),
      if (d.isi.isNotEmpty && d.galat != null) pad(SliverToBoxAdapter(child: Tekan(onTap: () => unawaited(_ambil(_tab, ulang: true)), child: Padding(padding: const EdgeInsets.symmetric(vertical: 16), child: Text('${d.galat} ${t.cobaLagi}', style: Huruf.kecil.w(w.tanya)))))),
    ];
  }

  Widget _tahan(Isi x, String judul, Widget baris) => GestureDetector(onLongPress: () => _pilihan(x, judul), child: baris);

  Widget _berkas(BuildContext context, Isi x) {
    final t = context.t, hilang = x['gone'] == true, path = x['path'] as String?;
    if (path == null) {
      final nama = x['name']! as String;
      return _tahan(x, nama, Opacity(
        opacity: hilang ? .55 : 1,
        child: BarisMenu(ikon: Ikon.klip, judul: nama, sub: hilang ? t.mediaTerhapus : '${t.ukuran(x['size']! as int)} · ${_waktu(context, x)}', onTap: () => _pilihan(x, nama)),
      ));
    }
    final i = path.lastIndexOf('/'), nama = path.substring(i + 1), folder = i > 0 ? path.substring(0, i) : null;
    // Yang di luar proyek tidak ikut ditinjau, jadi hanya pilihannya yang ditawarkan.
    return _tahan(x, nama, BarisMenu(
      ikon: Ikon.berkas,
      judul: nama,
      sub: [?folder, hilang ? t.mediaTiada : _waktu(context, x)].join(' · '),
      kanan: Padding(padding: const EdgeInsets.only(left: 10), child: AngkaBeda(x['plus']! as int, x['minus']! as int)),
      onTap: () => path.startsWith('/') ? _pilihan(x, nama) : unawaited(buka(context, LayarTinjau(ruang: r, awal: path))),
    ));
  }

  Widget _tautan(BuildContext context, Isi x) {
    final url = x['url']! as String, judul = x['label'] as String? ?? alamatPendek(url);
    Widget baris(PratinjauTautan? p) {
      final (ikon, warna) = rupaTautan(p, context.w);
      final nama = p?.judul ?? judul;
      return _tahan(x, nama, BarisMenu(ikon: p == null ? Ikon.tautan : ikon, warnaIkon: p == null ? null : warna, judul: nama, sub: p == null ? situsTautan(url) : ketTautan(p, url, context.t), onTap: () => widget.onTautan(url)));
    }

    if (!s.tautan.bisa || !Lingkup.baca(context).pratinjauTautan || !tautanGithub(url)) return baris(null);
    return FutureBuilder(key: ValueKey(url), future: s.tautan.ambil(r.chat!, url), initialData: s.tautan.segera(url), builder: (_, d) => baris(d.data));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = _semua[_tab]!;
    Widget tengah(List<Widget> isi) => Center(child: Padding(padding: const EdgeInsets.fromLTRB(40, 0, 40, Kerangka.balik), child: Column(mainAxisSize: MainAxisSize.min, children: isi)));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.media, sub: r.judul),
      isi: d.isi.isNotEmpty
          ? CustomScrollView(key: ValueKey(_tab), controller: _gulir, slivers: [..._isi(context), const SliverToBoxAdapter(child: SizedBox(height: Kerangka.balik + 24))])
          : d.galat != null
              ? tengah([Text(d.galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)), const SizedBox(height: 14), Cip(t.cobaLagi, ikon: Ikon.ulangi, onTap: () => unawaited(_ambil(_tab, ulang: true)))])
              : d.lagi
                  ? tengah(const [Memuat()])
                  : tengah([Text(t.mediaKosong(_tab.index), textAlign: TextAlign.center, style: Huruf.subjudul.w(w.teks)), const SizedBox(height: 6), Text(t.mediaKosongIsi(_tab.index), textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))]),
      dok: _mencari
          ? IsiDok('mencari', KepalaDok(judul: t.mencariPesan, sub: Text(t.mencariPesanIsi), kanan: Tombol(t.batal, onTap: () => setState(() => _mencari = false))))
          : IsiDok(
              'media',
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(20)),
                child: Row(children: [
                  for (final x in _Tab.values)
                    Expanded(
                      child: Tekan(
                        onTap: () => _pilih(x),
                        label: t.mediaTab(x.index),
                        terpilih: x == _tab,
                        child: AnimatedContainer(
                          duration: context.lama(Gerak.cepat),
                          constraints: const BoxConstraints(minHeight: 48),
                          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                          decoration: BoxDecoration(color: x == _tab ? w.tombol : w.tombol.withValues(alpha: 0), borderRadius: BorderRadius.circular(17)),
                          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                            GambarIkon(x.ikon, ukuran: 16, warna: x == _tab ? w.teks : w.redup),
                            const SizedBox(width: 8),
                            Flexible(child: Text(t.mediaTab(x.index), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: x == _tab ? w.teks : w.redup, fontWeight: FontWeight.w600))),
                          ]),
                        ),
                      ),
                    ),
                ]),
              ),
            ),
    );
  }
}
