/// Pengaturan "Ikon ikut suasana": contoh di layar utama, sakelarnya, dan keempat rupa Nempel di ikon.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/kerangka.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/pengatur_suasana.dart';
import '../keadaan/suasana.dart';
import '../rupa/nempel_ikon.dart';
import '../rupa/rupa.dart';

/// Ikon app seperti di layar utama HP: bagian tengah kanvasnya, di kotak bersudut bulat.
class GambarIkonApp extends StatelessWidget {
  const GambarIkonApp(this.nama, {super.key, required this.ukuran});
  final String nama;
  final double ukuran;
  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: CustomPaint(size: Size.square(ukuran), painter: _PelukisIkonApp(nama)));
}

class _PelukisIkonApp extends CustomPainter {
  const _PelukisIkonApp(this.nama);
  final String nama;

  @override
  void paint(Canvas c, Size u) {
    c
      ..clipRRect(RRect.fromRectAndRadius(Offset.zero & u, Radius.circular(u.width * .28)))
      ..drawColor(const Color(0xFF1D1938), BlendMode.src)
      ..scale(u.width / 72)
      ..translate(-18, -18);
    for (final p in deretIkon(nama)) {
      c.drawRect(Rect.fromLTWH(p.x, p.y, p.lebar, 5), Paint()
        ..isAntiAlias = false
        ..color = Color(warnaIkon(p.huruf)));
    }
  }

  @override
  bool shouldRepaint(_PelukisIkonApp l) => l.nama != nama;
}

class LayarSuasana extends StatefulWidget {
  const LayarSuasana({super.key});
  @override
  State<LayarSuasana> createState() => _LayarSuasanaState();
}

class _LayarSuasanaState extends State<LayarSuasana> {
  /// Yang diketuk untuk dilihat contohnya.
  Suasana? _lihat;

  @override
  void initState() {
    super.initState();
    for (final s in Lingkup.baca(context).servers) {
      if (s.tersambung) unawaited(PengaturSuasana.segarkan(s));
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w;
    return ListenableBuilder(
      listenable: Listenable.merge(a.servers),
      builder: (context, _) {
        final nyala = a.ikon.nyala, kini = nyala ? a.ikon.suasana : Suasana.semangat;
        void ubah(bool x) {
          setState(() => _lihat = null);
          a.ikon.pilih(x);
        }

        return Kerangka(
          nempel: false,
          kepala: Kepala(judul: t.suasana),
          isi: ListView(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
            children: [
              _Contoh(_lihat ?? kini),
              const SizedBox(height: 14),
              Tekan(
                onTap: () => ubah(!nyala),
                nyala: nyala,
                skala: .985,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [Text(t.suasanaIkuti, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), Text(t.suasanaIsi, style: Huruf.kecil.w(w.redup))],
                        ),
                      ),
                      const SizedBox(width: 14),
                      ExcludeSemantics(child: Saklar(nyala: nyala, onUbah: ubah)),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Semantics(header: true, child: Text(t.suasanaRupa, style: Huruf.kecil.w(w.redup))),
              const SizedBox(height: 4),
              for (final x in Suasana.values)
                Tekan(
                  onTap: () => setState(() => _lihat = x),
                  terpilih: x == (_lihat ?? kini),
                  skala: .985,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 7),
                    child: Row(
                      children: [
                        GambarIkonApp(x.name, ukuran: 44),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [Text(t.suasanaNama(x), style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), Text(t.suasanaKapan(x), style: Huruf.kecil.w(w.redup))],
                          ),
                        ),
                        if (nyala && x == kini)
                          Container(
                            margin: const EdgeInsets.only(left: 10),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                            decoration: BoxDecoration(color: w.aksi, borderRadius: BorderRadius.circular(10)),
                            child: Text(t.suasanaKini, style: Huruf.kecil.copyWith(color: w.diAksi, fontWeight: FontWeight.w600)),
                          ),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: 14),
              Text(nyala ? t.suasanaNyala : t.suasanaMati, style: Huruf.kecil.w(w.redup)),
            ],
          ),
          dok: null,
        );
      },
    );
  }
}

/// Sepotong layar utama HP dengan ikon itu di tengahnya.
class _Contoh extends StatelessWidget {
  const _Contoh(this.x);
  final Suasana x;
  @override
  Widget build(BuildContext context) {
    final gelap = context.w.gelap;
    return Semantics(
      image: true,
      label: '${context.t.suasana}: ${context.t.suasanaNama(x)}',
      child: ExcludeSemantics(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: CustomPaint(
            painter: _Bukit(gelap),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Column(
                children: [
                  AnimatedSwitcher(duration: Lingkup.of(context).kurangiGerak ? Duration.zero : Gerak.biasa, child: GambarIkonApp(x.name, key: ValueKey(x), ukuran: 76)),
                  const SizedBox(height: 8),
                  Text('GripHub Code', style: Huruf.kecil.copyWith(color: gelap ? const Color(0xFFF2F0FD) : const Color(0xFF17123A))),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Bukit extends CustomPainter {
  const _Bukit(this.gelap);
  final bool gelap;

  @override
  void paint(Canvas c, Size u) {
    final (langit, kiri, kanan) = gelap ? (0xFF12302F, 0xFF1C4F50, 0xFF123A3E) : (0xFFB9DBE0, 0xFF9CC9BE, 0xFF7FB3A8);
    c
      ..drawRect(Offset.zero & u, Paint()..color = Color(langit))
      ..drawOval(Rect.fromLTWH(-u.width * .22, u.height * .55, u.width * .95, u.height * 1.1), Paint()..color = Color(kiri))
      ..drawOval(Rect.fromLTWH(u.width * .42, u.height * .68, u.width * .95, u.height * 1.1), Paint()..color = Color(kanan));
  }

  @override
  bool shouldRepaint(_Bukit l) => l.gelap != gelap;
}
