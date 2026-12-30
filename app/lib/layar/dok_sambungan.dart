/// Isi dok untuk keadaan sambungan, dipakai beranda dan chat.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/geser_turun.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart' show Topik;
import '../keadaan/server.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import '../sambungan/penghubung.dart';
import 'bantuan.dart';

/// Null: sambungannya tidak meminta apa pun dari pengguna.
IsiDok? dokSambungan(BuildContext context, Server s, {bool chat = true}) {
  final t = context.t;
  IsiDok berhenti(String judul, String isi, {String? perintah, required List<Widget> tombol, TepiDok tepi = TepiDok.biasa, SikapNempel sikap = SikapNempel.putus}) =>
      IsiDok('sambungan:${s.fase.name}', DokBerhenti(judul: judul, isi: isi, perintah: perintah, tombol: tombol, bantuan: const TombolBantuan(Topik.masalah)), tepi: tepi, sikap: sikap, redup: sikap == SikapNempel.putus);
  void coba() => s.hub.cobaSekarang();
  return switch (s.fase) {
    FaseSambung.layananMati => berhenti(t.layananMati, t.layananMatiIsi, perintah: 'griphub server', tombol: [Tombol(t.cobaLagi, onTap: coba)]),
    FaseSambung.identitasBeda => berhenti(
        t.sidikJudul,
        t.sidikIsi,
        tepi: TepiDok.gagal,
        tombol: [Tombol(t.dariAwal, jenis: JenisTombol.bahaya, onTap: () => unawaited(_dariAwal(context)))],
      ),
    FaseSambung.appLama => berhenti(t.perbaruiApp, t.perbaruiAppIsi, sikap: SikapNempel.tenang, tombol: [Tombol(t.unduhBaru, jenis: JenisTombol.utama, onTap: () => unawaited(Lingkup.baca(context).hp.bukaAlamat(alamatRilis)))]),
    FaseSambung.serverLama => berhenti(t.serverLama, t.serverLamaIsi, perintah: 'griphub update', sikap: SikapNempel.tenang, tombol: [Tombol(t.cobaLagi, onTap: coba)]),
    _ => null,
  };
}

Future<void> _dariAwal(BuildContext context) => bukaPilihan(
      context,
      judul: context.t.dariAwal,
      isi: (tutup) => [
        Text(context.t.dariAwalYakin, style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        TombolBerdua(
          Tombol(context.t.batal, onTap: tutup),
          Tombol(context.t.dariAwal, jenis: JenisTombol.bahaya, onTap: () {
            tutup();
            unawaited(Lingkup.baca(context).putuskan());
          }),
        ),
      ],
    );

/// Judul "Sinyal putus" dan tombol coba dengan hitungan mundur, di atas kolom tulis.
class KepalaPutus extends StatefulWidget {
  const KepalaPutus({super.key, required this.s, required this.isi, this.kini});
  final Server s;
  final String isi;
  final int Function()? kini;
  @override
  State<KepalaPutus> createState() => _KepalaPutusState();
}

class _KepalaPutusState extends State<KepalaPutus> {
  late final _jam = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  @override
  void initState() {
    super.initState();
    _jam.isActive;
  }

  @override
  void dispose() {
    _jam.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, s = widget.s;
    if (s.fase == FaseSambung.memperbarui) return KepalaDok(judul: t.perbaruiServer, sub: Text(t.perbaruiServerIsi));
    final sisa = s.lagi == null ? 0 : ((s.lagi! - (widget.kini?.call() ?? DateTime.now().millisecondsSinceEpoch)) / 1000).ceil();
    final mencoba = s.fase == FaseSambung.menyambung;
    return KepalaDok(
      judul: t.putusJudul,
      sub: Text(widget.isi),
      kanan: Tombol(mencoba ? t.putusCoba(0) : (s.fase == FaseSambung.tanpaJaringan ? t.cobaLagi : t.putusCoba(sisa)), ikon: Ikon.ulangi, onTap: mencoba ? null : s.hub.cobaSekarang),
    );
  }
}

/// Menu atau konfirmasi yang naik dari dok. Bukan panel lain: rupa dan geraknya sama dengan dok.
Future<void> bukaPilihan(BuildContext context, {required String judul, required List<Widget> Function(VoidCallback tutup) isi, Topik? bantuan}) {
  final rupa = Rupa.baca(context), bahasa = context.getInheritedWidgetOfExactType<Bahasa>()!;
  return Navigator.of(context).push(PageRouteBuilder<void>(
    opaque: false,
    barrierDismissible: true,
    barrierColor: rupa.warna.latar.withValues(alpha: .55),
    transitionDuration: rupa.diam ? Gerak.cepat : Gerak.dok,
    reverseTransitionDuration: rupa.diam ? Gerak.cepat : Gerak.biasa,
    pageBuilder: (c, a, _) => _Pilihan(judul: judul, isi: isi, bahasa: bahasa, animasi: a, bantuan: bantuan),
  ));
}

class _Pilihan extends StatelessWidget {
  const _Pilihan({required this.judul, required this.isi, required this.bahasa, required this.animasi, this.bantuan});
  final Topik? bantuan;
  final String judul;
  final List<Widget> Function(VoidCallback tutup) isi;
  final Bahasa bahasa;
  final Animation<double> animasi;
  @override
  Widget build(BuildContext context) {
    final mq = MediaQuery.of(context), w = context.w;
    final naik = CurvedAnimation(parent: animasi, curve: Gerak.geser, reverseCurve: Gerak.geser.flipped);
    // Sama dengan mengetuk di luar panel atau menekan Kembali.
    Future<bool> batal() async => !(ModalRoute.of(context)?.isCurrent ?? false) || await Navigator.of(context).maybePop();
    final dok = GeserTurun(onTurun: batal, child: RepaintBoundary(child: Semantics(
      scopesRoute: true,
      explicitChildNodes: true,
      onDismiss: () => unawaited(batal()),
      child: Dok(
        IsiDok(
          'pilihan',
          Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (bantuan case final b?)
                Row(children: [const SizedBox(width: 3), Expanded(child: Semantics(header: true, child: Text(judul, style: Huruf.subjudul.w(w.teks)))), TombolBantuan(b)])
              else
                Padding(padding: const EdgeInsets.fromLTRB(3, 2, 3, 8), child: Semantics(header: true, child: Text(judul, style: Huruf.subjudul.w(w.teks)))),
              Flexible(child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                // Kalimat biasa rata dengan judulnya.
                for (final x in isi(() => Navigator.of(context).pop())) x is Text ? Padding(padding: const EdgeInsets.symmetric(horizontal: 3), child: x) : x,
              ]))),
            ],
          ),
          onTurun: batal,
        ),
        bawah: mq.viewInsets.bottom > 0 ? mq.viewInsets.bottom : mq.viewPadding.bottom,
      ),
    )));
    return Align(
      alignment: Alignment.bottomCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560),
        child: context.diam ? FadeTransition(opacity: naik, child: dok) : SlideTransition(position: Tween(begin: const Offset(0, 1), end: Offset.zero).animate(naik), child: dok),
      ),
    );
  }
}

/// Empat kata pairing, besar supaya mudah dicocokkan.
class EmpatKata extends StatelessWidget {
  const EmpatKata(this.kata, {super.key, this.latar});
  final List<String> kata;
  final Color? latar;
  @override
  Widget build(BuildContext context) {
    Widget satu(String k) => Expanded(
          child: Container(
            constraints: const BoxConstraints(minHeight: 72),
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 12),
            decoration: BoxDecoration(color: latar ?? context.w.kartu, borderRadius: Sudut.diRel),
            child: FittedBox(child: Text(k, style: Huruf.judul.w(context.w.teks))),
          ),
        );
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(children: [satu(kata[0]), const SizedBox(width: 10), satu(kata[1])]),
        const SizedBox(height: 10),
        Row(children: [satu(kata[2]), const SizedBox(width: 10), satu(kata[3])]),
      ],
    );
  }
}

/// Alamat di dalam folder rumah ditulis dengan `~`.
String pendekkan(String path, String rumah) => rumah.isNotEmpty && (path == rumah || path.startsWith('$rumah/')) ? '~${path.substring(rumah.length)}' : path;
