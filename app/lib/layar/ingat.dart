/// Yang dibuka sebuah pengingat, dan kartu jeda sehat yang muncul di atas layar selagi app dipakai.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/salin.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart';
import '../keadaan/pengatur_ingat.dart';
import '../keadaan/pengingat.dart';
import '../keadaan/server.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel_ikon.dart';
import '../rupa/rupa.dart';
import 'aktivitas.dart';
import 'bantuan.dart';
import 'chat.dart';
import 'jadwal.dart';
import 'kredit.dart';
import 'model.dart';
import 'rute.dart';
import 'tinjau.dart';
import 'versi.dart';

/// [tujuan] seperti ditulis `calonIngat`. Yang tidak dikenal, misalnya dari versi lain, cukup membuka beranda.
Future<void> bukaIngat(NavigatorState nav, Server s, String tujuan) async {
  final n = tujuan.indexOf(':'), apa = n < 0 ? tujuan : tujuan.substring(0, n), chat = n < 0 ? '' : tujuan.substring(n + 1);
  Future<void> ke(Widget l) => nav.push(ruteKe<void>(l));
  Future<void> bagian(Topik x) => ke(LayarBagian(x.jangkar(Lingkup.baca(nav.context).teks.id)));
  if (const {'chat', 'lanjut', 'tinjau', 'nanti'}.contains(apa) && chat.isNotEmpty) {
    final r = s.buka(chat);
    // Yang mengirim tetap pengguna: kolom tulisnya hanya diisi, dan yang sudah ditulis tidak ditimpa.
    if (apa == 'lanjut') {
      for (var i = 0; i < 40 && !r.dimuat; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
      if (r.tulisan.text.isEmpty && !r.k.bekerja) r.tulisan.text = s.teks.ingatLanjutkan;
    }
    if (!nav.mounted) return;
    unawaited(ke(LayarChat(ruang: r)));
    if (apa == 'tinjau') unawaited(ke(LayarTinjau(ruang: r)));
    if (apa == 'nanti') await kirimNanti(nav.context, s, chat: chat, teks: s.teks.ingatLanjutkan, lampiran: false, jadi: () {});
    return;
  }
  return switch (apa) {
    'aktivitas' => ke(LayarAktivitas(server: s)),
    'kredit' => ke(LayarKredit(server: s)),
    'jadwal' when chat.isNotEmpty => ke(LayarOtomasi(server: s, id: chat, nama: s.jadwal.where((x) => x.id == chat).firstOrNull?.nama ?? s.teks.jadwalNama)),
    'jadwal' => ke(LayarJadwal(server: s)),
    'model' => ke(LayarModel(server: s)),
    'versi' => ke(const LayarVersi()),
    'periksa' => ke(const LayarPeriksa()),
    'server' => bagian(Topik.masalah),
    'cadangan' => bagian(Topik.cadangan),
    _ => Future<void>.value(),
  };
}

/// Muncul di atas layar mana pun, dibawakan Nempel, dan hilang sendiri kalau dibiarkan.
class KartuJeda extends StatefulWidget {
  const KartuJeda({super.key, required this.app});
  final Aplikasi app;
  static const lama = Duration(seconds: 40);
  @override
  State<KartuJeda> createState() => _KartuJedaState();
}

class _KartuJedaState extends State<KartuJeda> {
  ValueNotifier<Ingat?> get _isi => widget.app.ingat.kartu;
  Timer? _habis;

  @override
  void initState() {
    super.initState();
    _isi.addListener(_ganti);
    _ganti();
  }

  void _ganti() {
    _habis?.cancel();
    if (_isi.value != null) _habis = Timer(KartuJeda.lama, _tutup);
  }

  void _tutup() => _isi.value = null;

  @override
  void dispose() {
    _isi.removeListener(_ganti);
    _habis?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: _isi,
        builder: (context, x, _) => AnimatedSwitcher(
          duration: context.diam ? Duration.zero : Gerak.cepat,
          transitionBuilder: (anak, a) => FadeTransition(opacity: a, child: SlideTransition(position: Tween(begin: const Offset(0, -.2), end: Offset.zero).animate(a), child: anak)),
          child: x == null ? const SizedBox(width: double.infinity) : _kartu(context, x),
        ),
      );

  Widget _kartu(BuildContext context, Ingat x) {
    final w = context.w, t = context.t;
    final (:judul, :isi, :aksi) = x.isi(t, PengaturIngat.kini());
    return Semantics(
      key: ValueKey(x.kunci),
      container: true,
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 4, 12),
        decoration: BoxDecoration(color: w.tombol, borderRadius: BorderRadius.circular(22), border: Border.all(color: w.garis)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          NempelJeda(mengantuk: x.jenis == JenisIngat.malam),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const SizedBox(height: 4),
              Text(judul, style: Huruf.subjudul.w(w.teks)),
              Text(isi, style: Huruf.kecil.w(w.redup)),
              if (aksi != null) ...[
                const SizedBox(height: 10),
                Tombol(aksi, jenis: JenisTombol.utama, onTap: () {
                  _tutup();
                  widget.app.pintasan.value = 'ingat:${x.server}|${x.tujuan}';
                }),
              ],
            ]),
          ),
          TombolIkon(Ikon.silang, label: t.aTutup, ukuran: 18, onTap: _tutup),
        ]),
      ),
    );
  }
}

/// Nempel meregangkan badan, atau menguap kalau [mengantuk]. Diam kalau gerak dikurangi.
class NempelJeda extends StatefulWidget {
  const NempelJeda({super.key, this.mengantuk = false});
  final bool mengantuk;
  @override
  State<NempelJeda> createState() => _NempelJedaState();
}

class _NempelJedaState extends State<NempelJeda> with SingleTickerProviderStateMixin {
  late final _gerak = AnimationController(vsync: this, duration: const Duration(milliseconds: 3200));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    context.diam ? _gerak.stop() : unawaited(_gerak.repeat());
  }

  @override
  void dispose() {
    _gerak.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: CustomPaint(size: const Size(56, 52), painter: _PelukisJeda(_gerak, widget.mengantuk)));
}

class _PelukisJeda extends CustomPainter {
  _PelukisJeda(this.gerak, this.mengantuk) : super(repaint: gerak);
  final Animation<double> gerak;
  final bool mengantuk;

  @override
  void paint(Canvas c, Size u) {
    // Naik pelan, bertahan sebentar, lalu turun; sisanya diam.
    final t = gerak.value, tarik = t < .5 ? sin(t * 2 * pi) : 0.0;
    final piksel = deretIkon(mengantuk ? 'ngantuk' : 'lesu').toList(), skala = u.width / 64;
    final bawah = piksel.map((p) => p.y).reduce(max) + 5, kiri = piksel.map((p) => p.x).reduce(min), kanan = piksel.map((p) => p.x + p.lebar).reduce(max);
    c
      ..translate(u.width / 2, u.height)
      ..scale(skala * (1 - tarik * (mengantuk ? .03 : .06)), skala * .88 * (1 + tarik * (mengantuk ? .06 : .14)))
      ..translate(-(kiri + kanan) / 2, -bawah);
    for (final p in piksel) {
      // Huruf Z naik dan memudar bersama kuapnya.
      final z = p.huruf == 'Z';
      final cat = Paint()
        ..isAntiAlias = false
        ..color = Color(warnaIkon(p.huruf)).withValues(alpha: z ? .35 + .65 * (1 - t) : 1);
      c.drawRect(Rect.fromLTWH(p.x, p.y - (z ? t * 4 : 0), p.lebar + .2, 5.2), cat);
    }
  }

  @override
  bool shouldRepaint(_PelukisJeda l) => l.mengantuk != mengantuk;
}
