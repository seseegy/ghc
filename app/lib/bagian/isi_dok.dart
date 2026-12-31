/// Isi dok: menulis, bekerja, putus, berhenti, bertanya, dan pilihan. Dok tidak punya bentuk lain.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart' show Topik;
import '../keadaan/uraian.dart';
import '../layar/bantuan.dart' show TombolBantuan;
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'barang.dart';
import 'kode.dart';
import 'kolom.dart';
import 'salin.dart';
import 'tekan.dart';
import 'tombol.dart';

const jarakDok = SizedBox(height: 12);

/// Judul kecil, keterangan, dan paling banyak satu tombol di kanan.
class KepalaDok extends StatelessWidget {
  const KepalaDok({super.key, required this.judul, this.sub, this.kanan, this.ikon, this.warnaIkon});
  final String judul;
  final Widget? sub, kanan;
  final Ikon? ikon;
  final Color? warnaIkon;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final teks = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Semantics(liveRegion: true, child: Text(judul, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.subjudul.w(w.teks))),
        if (sub != null) DefaultTextStyle(style: Huruf.kecil.w(w.redup), maxLines: 3, overflow: TextOverflow.ellipsis, child: sub!),
      ],
    );
    final bertumpuk = MediaQuery.textScalerOf(context).scale(10) >= 13 && kanan != null;
    if (bertumpuk) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [teks, const SizedBox(height: 10), kanan!]);
    return ConstrainedBox(
      constraints: BoxConstraints(minHeight: kanan == null ? 0 : 48),
      child: Row(
        children: [
          const SizedBox(width: 3),
          if (ikon != null) ...[GambarIkon(ikon!, ukuran: 20, warna: warnaIkon), const SizedBox(width: 14)],
          Expanded(child: teks),
          if (kanan != null) ...[const SizedBox(width: 10), ConstrainedBox(constraints: const BoxConstraints(maxWidth: 190), child: IntrinsicWidth(child: kanan))],
        ],
      ),
    );
  }
}

class TombolHenti extends StatelessWidget {
  const TombolHenti({super.key, required this.onTap, this.label, this.berhenti = false});
  final VoidCallback? onTap;
  final String? label;
  final bool berhenti;
  @override
  Widget build(BuildContext context) => Tombol(label ?? context.t.hentikan, ikon: Ikon.henti, warnaIkon: context.w.gagal, onTap: onTap, menunggu: berhenti);
}

/// Judul besar, satu kalimat penyebab, dan langkah berikutnya.
class DokBerhenti extends StatelessWidget {
  const DokBerhenti({super.key, required this.judul, this.isi, this.perintah, this.tombol = const [], this.tambahan, this.bantuan});
  final String judul;
  final String? isi, perintah;
  final List<Widget> tombol;
  final Widget? tambahan;

  /// Tombol kecil di kanan judul.
  final Widget? bantuan;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Flexible(
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [Expanded(child: Semantics(liveRegion: true, header: true, child: Text(judul, style: Huruf.judul.w(w.teks)))), ?bantuan]),
                if (isi != null && isi!.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(isi!, style: Huruf.isi.w(w.redup))),
                if (perintah != null) Padding(padding: const EdgeInsets.only(top: 12), child: KotakPerintah(perintah!)),
                if (tambahan != null) Padding(padding: const EdgeInsets.only(top: 12), child: tambahan),
              ],
            ),
          ),
        ),
        for (final t in tombol) Padding(padding: const EdgeInsets.only(top: 12), child: t),
      ],
    );
  }
}

/// Satu perintah untuk dijalankan di server. Ditekan untuk menyalin.
class KotakPerintah extends StatefulWidget {
  const KotakPerintah(this.perintah, {super.key, this.latar});
  final String perintah;
  final Color? latar;
  @override
  State<KotakPerintah> createState() => _KotakPerintahState();
}

class _KotakPerintahState extends State<KotakPerintah> {
  bool _tersalin = false;
  Timer? _jam;
  @override
  void dispose() {
    _jam?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return Tekan(
      label: '${widget.perintah}. ${_tersalin ? t.tersalin : t.salinPerintah}',
      skala: .985,
      onTap: () {
        unawaited(salinTeks(widget.perintah));
        setState(() => _tersalin = true);
        _jam?.cancel();
        _jam = Timer(const Duration(seconds: 2), () => setState(() => _tersalin = false));
      },
      child: Container(
        constraints: const BoxConstraints(minHeight: 50),
        padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
        decoration: BoxDecoration(color: widget.latar ?? w.latar, borderRadius: Sudut.diRel),
        child: Row(
          children: [
            Expanded(child: Text(widget.perintah, style: Huruf.mono.w(w.teks))),
            const SizedBox(width: 10),
            GambarIkon(_tersalin ? Ikon.centang : Ikon.salin, ukuran: 16, warna: _tersalin ? w.berhasil : w.redup),
          ],
        ),
      ),
    );
  }
}

/// Nama dan isi. Saat huruf HP besar, isinya pindah ke bawah namanya.
class DaftarFakta extends StatelessWidget {
  const DaftarFakta(this.fakta, {super.key, this.lebar = 70});
  final double lebar;
  final List<(String, String, Color?)> fakta;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final besar = MediaQuery.textScalerOf(context).scale(10) >= 13;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (i, (nama, isi, warna)) in fakta.indexed)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 8, left: 4, right: 4),
            child: Flex(
              direction: besar ? Axis.vertical : Axis.horizontal,
              crossAxisAlignment: besar ? CrossAxisAlignment.stretch : CrossAxisAlignment.start,
              children: [
                SizedBox(width: besar ? null : lebar, child: Text(nama, style: Huruf.kecil.w(w.redup))),
                if (besar) Text(isi, style: Huruf.kecil.w(warna ?? w.teks)) else Expanded(child: Text(isi, style: Huruf.kecil.w(warna ?? w.teks))),
              ],
            ),
          ),
      ],
    );
  }
}

/// Baris menu di dalam dok.
class BarisMenu extends StatelessWidget {
  const BarisMenu({super.key, this.ikon, this.gambar, required this.judul, this.sub, required this.onTap, this.kanan, this.warnaIkon, this.warnaSub, this.terpilih = false, this.nyala});
  final Ikon? ikon;

  /// Menggantikan [ikon].
  final Widget? gambar;
  final String judul;
  final String? sub;
  final VoidCallback? onTap;
  final Widget? kanan;
  final Color? warnaIkon, warnaSub;
  final bool terpilih;

  /// Untuk baris yang ujungnya sakelar.
  final bool? nyala;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Tekan(
      onTap: onTap,
      nyala: nyala,
      terpilih: terpilih ? true : null,
      skala: .985,
      child: Opacity(
        opacity: onTap == null && kanan == null ? .5 : 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                if (gambar case final g?) ...[g, const SizedBox(width: 14)] else if (ikon case final i?) ...[SizedBox(width: 26, child: Center(child: GambarIkon(i, ukuran: 20, warna: warnaIkon ?? w.redup))), const SizedBox(width: 14)] else const SizedBox(width: 3),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [Text(judul, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), if (sub != null && sub!.isNotEmpty) Text(sub!, style: Huruf.kecil.w(warnaSub ?? w.redup))],
                  ),
                ),
                ?kanan,
                if (terpilih) Padding(padding: const EdgeInsets.only(left: 10), child: GambarIkon(Ikon.centang, ukuran: 20, warna: w.tautan)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Memisahkan dua kelompok di dalam menu.
class GarisMenu extends StatelessWidget {
  const GarisMenu({super.key});
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 3), child: SizedBox(height: 1, child: ColoredBox(color: context.w.garis)));
}

/// Satu pertanyaan dari agent. Isinya bergulir kalau panjang, tombolnya tetap di tempat.
class KartuTanya extends StatefulWidget {
  const KartuTanya({super.key, required this.tanya, required this.onJawab, this.menjawab, this.galat, this.mati = false, this.kunciLayar, this.siapSejakAwal = false, this.awalCatatan, this.isiTahan = 0, this.onLipat, this.onCatat});
  final Tanya tanya;

  /// Menyingkirkan kartunya sementara, tanpa menjawab.
  final VoidCallback? onLipat;

  /// Mulai dan selesai menulis catatan di kartu ini.
  final ValueChanged<bool>? onCatat;
  final void Function(Pilihan p, String? catatan) onJawab;

  /// Id pilihan yang sudah ditekan dan belum dibalas.
  final String? menjawab;
  final String? galat;

  /// Sambungan putus: tetap terlihat, tetapi belum bisa dijawab.
  final bool mati;

  /// Meminta sidik jari atau kunci layar HP.
  final Future<bool> Function()? kunciLayar;
  final bool siapSejakAwal;

  /// Untuk gambar acuan: langsung membuka kolom catatan pilihan ini, dan isi garis tahan.
  final String? awalCatatan;
  final double isiTahan;

  @override
  State<KartuTanya> createState() => _KartuTanyaState();
}

class _KartuTanyaState extends State<KartuTanya> {
  late bool _siap = widget.siapSejakAwal;
  Timer? _jam;
  Pilihan? _catat;
  final _tulis = TextEditingController(), _fokus = FocusNode();
  final _samping = Samping();
  bool _alasan = false;

  Kartu get _k => widget.tanya.kartu;

  @override
  void initState() {
    super.initState();
    // Jari yang kebetulan sedang menekan layar tidak boleh menjawab kartu yang baru muncul.
    if (!_siap) _jam = Timer(Gerak.dok + Gerak.jedaTombol, () => setState(() => _siap = true));
    if (widget.awalCatatan case final id?) _catat = _k.pilihan.firstWhere((p) => p.id == id);
  }

  @override
  void dispose() {
    _jam?.cancel();
    _tulis.dispose();
    _fokus.dispose();
    _samping.dispose();
    super.dispose();
  }

  Future<void> _pilih(Pilihan p) async {
    if (p.catatan case final c?) {
      _tulis.text = c.teks ?? '';
      setState(() => _catat = p);
      widget.onCatat?.call(true);
      WidgetsBinding.instance.addPostFrameCallback((_) => _fokus.requestFocus());
      return;
    }
    if (p.sidik) {
      final boleh = await widget.kunciLayar?.call() ?? false;
      if (!boleh || !mounted) return;
    }
    widget.onJawab(p, null);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final c = _catat;
    return AnimatedOpacity(
      duration: Gerak.cepat,
      opacity: widget.mati ? .6 : 1,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (c == null && widget.tanya.sampai != null) Padding(padding: const EdgeInsets.only(bottom: 4), child: Text(context.t.menungguSampai(widget.tanya.sampai!), style: Huruf.kecil.w(w.tanya))),
                  Row(
                    children: [
                      Expanded(child: Semantics(liveRegion: true, header: true, child: Text(c?.catatan!.judul ?? _k.judul, style: Huruf.judul.w(w.teks)))),
                      if (c == null && const {'permission', 'shell'}.contains(widget.tanya.jenis)) const TombolBantuan(Topik.izin),
                      if (c == null && widget.onLipat != null) TombolIkon(Ikon.bawah, label: context.t.lipatKartu, ukuran: 20, onTap: widget.onLipat),
                    ],
                  ),
                  if (c == null) ..._isi(context),
                ],
              ),
            ),
          ),
          // Fakta yang berupa peringatan, seperti "Undo tidak bisa mengembalikan", tidak ikut digulir: ia harus terlihat
          // selama tombolnya bisa ditekan.
          if (c == null && _fakta(true).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8, bottom: 2), child: DaftarFakta(_fakta(true))),
          if (widget.galat != null) Padding(padding: const EdgeInsets.only(top: 10), child: Semantics(liveRegion: true, child: Text(widget.galat!, style: Huruf.kecil.w(w.gagal)))),
          if (c != null) ..._catatan(context, c) else ..._tombol(context),
        ],
      ),
    );
  }

  Iterable<Widget> _isi(BuildContext context) sync* {
    final w = context.w, t = context.t;
    final baris = _k.isi;
    var kotak = <Isi>[];
    bool kode(Isi b) => const ['code', 'path', 'add', 'del'].any((x) => b[x] != null);
    Widget tutup() {
      final x = _KotakKartu(kotak, samping: _samping);
      kotak = [];
      return Padding(padding: const EdgeInsets.only(top: 12), child: x);
    }

    for (var i = 0; i < baris.length; i++) {
      final b = baris[i];
      if (kode(b)) {
        kotak.add(b);
        continue;
      }
      if (b['dim'] case final String s) {
        // Keterangan tepat di bawah kode, seperti foldernya, ikut ke dalam kotak. Yang menutup kartu tetap di luar.
        final diKotak = kotak.isNotEmpty && (kode(kotak.last) || widget.tanya.jenis == 'tests') && widget.tanya.jenis != 'mcp';
        if (diKotak || (baris.skip(i + 1).any(kode) && (kotak.isNotEmpty || widget.tanya.jenis != 'trust'))) {
          kotak.add(b);
          continue;
        }
        if (kotak.isNotEmpty) yield tutup();
        yield Padding(padding: const EdgeInsets.only(top: 10), child: Text(s, style: Huruf.kecil.w(w.redup)));
        continue;
      }
      if (kotak.isNotEmpty) yield tutup();
      if (b['text'] case final String s) {
        // Ingatan adalah isi yang akan disimpan, bukan penjelasan.
        if (widget.tanya.jenis == 'remember' && i == 0) {
          kotak.add({'code': s});
          continue;
        }
        // Nama otomasinya yang dibaca lebih dulu, lalu tugasnya.
        final nama = widget.tanya.jenis == 'automation' && i == 0;
        yield Padding(padding: const EdgeInsets.only(top: 8), child: Text(s, style: nama ? Huruf.subjudul.w(w.teks) : Huruf.isi.w(w.redup)));
      }
      if (b['warn'] case final String s) yield Padding(padding: const EdgeInsets.only(top: 10), child: Text(s, style: Huruf.kecil.w(w.tanya)));
      if (b['md'] case final String s) {
        for (final x in uraikan(s)) {
          yield Padding(
            padding: const EdgeInsets.only(top: 8),
            child: x is BlokKode ? _KotakKartu([for (final l in x.teks.split('\n')) {'code': l}], samping: _samping) : BlokTulisan(x),
          );
        }
      }
    }
    if (kotak.isNotEmpty) yield tutup();
    final fakta = _fakta(false);
    if (fakta.isEmpty) return;
    final adaPeringatan = _fakta(true).isNotEmpty;
    // Di HP pendek, Alasan disembunyikan supaya tombolnya tidak terdesak; ditekan untuk membukanya.
    // Usul otomasi disetujui untuk jalan tanpa ditunggui, jadi semua syaratnya harus terbaca.
    final pendek = widget.tanya.jenis != 'automation' && MediaQuery.sizeOf(context).height < 700 && _k.fakta.length > 2 && !_alasan;
    final tampil = !pendek ? fakta : [fakta.first, if (!adaPeringatan) fakta.last];
    final isi = Padding(padding: EdgeInsets.only(top: 14, bottom: adaPeringatan ? 0 : 2), child: DaftarFakta(tampil));
    yield pendek ? Tekan(tombol: false, petunjuk: t.bukaSemua, onTap: () => setState(() => _alasan = true), skala: 1, child: isi) : isi;
  }

  /// Fakta kartu: yang berupa peringatan, atau yang lain.
  List<(String, String, Color?)> _fakta(bool peringatan) => [
        for (final f in _k.fakta)
          if ((f.length > 2 && (f[2] == 'warn' || f[2] == 'bad')) == peringatan) (f[0]! as String, f[1]! as String, !peringatan ? null : (f[2] == 'bad' ? context.w.gagal : context.w.tanya)),
      ];

  Iterable<Widget> _catatan(BuildContext context, Pilihan p) sync* {
    final t = context.t;
    yield jarakDok;
    yield KolomCatatan(isi: _tulis, fokus: _fokus, petunjuk: p.catatan!.contoh ?? '');
    yield jarakDok;
    yield ValueListenableBuilder(
      valueListenable: _tulis,
      builder: (context, v, _) => TombolBerdua(
        Tombol(t.batal, onTap: widget.menjawab != null ? null : () {
          setState(() => _catat = null);
          widget.onCatat?.call(false);
        }),
        Tombol(
          p.catatan!.teks == null ? t.kirimArahan : p.label,
          jenis: JenisTombol.tanya,
          menunggu: widget.menjawab == p.id,
          onTap: widget.mati || widget.menjawab != null || (p.catatan!.wajib && v.text.trim().isEmpty) ? null : () => widget.onJawab(p, v.text.trim()),
        ),
      ),
    );
  }

  Iterable<Widget> _tombol(BuildContext context) sync* {
    final semua = _k.pilihan;
    final utama = semua.where((p) => p.utama).firstOrNull;
    final lain = [for (final p in semua) if (p != utama) p];
    final bisa = _siap && !widget.mati && widget.menjawab == null;
    Tombol biasa(Pilihan p, {JenisTombol jenis = JenisTombol.biasa}) => Tombol(p.label, rincian: p.rincian, jenis: jenis, ikon: p.sidik ? Ikon.sidikJari : null, menunggu: widget.menjawab == p.id, onTap: bisa ? () => unawaited(_pilih(p)) : null, tinggi: jenis == JenisTombol.tanya ? 58 : null);

    yield AnimatedOpacity(
      duration: Gerak.cepat,
      opacity: _siap ? 1 : .4,
      child: LayoutBuilder(
        builder: (context, c) {
          final skala = MediaQuery.textScalerOf(context);
          double perlu(Pilihan p) => lebarTeks(p.label, Huruf.tombol, skala) + 32 + (p.sidik ? 28 : 0);
          bool muat(Pilihan a, Pilihan b) => a.rincian == null && b.rincian == null && skala.scale(10) < 13 && perlu(a) + perlu(b) + 10 <= c.maxWidth;
          final baris = <Widget>[];
          if (utama != null && !utama.tahan && lain.length == 1 && muat(lain.single, utama)) {
            baris.add(TombolBerdua(biasa(lain.single), biasa(utama, jenis: JenisTombol.tanya)));
          } else {
            for (var i = 0; i < lain.length; i++) {
              if (i + 1 < lain.length && muat(lain[i], lain[i + 1])) {
                baris.add(TombolBerdua(biasa(lain[i]), biasa(lain[i + 1])));
                i++;
              } else {
                baris.add(biasa(lain[i]));
              }
            }
            if (utama != null) {
              baris.add(utama.tahan ? TombolTahan(utama.label, onTahan: bisa ? () => unawaited(_pilih(utama)) : null, selesai: context.t.diizinkan, awal: widget.isiTahan) : biasa(utama, jenis: JenisTombol.tanya));
            }
          }
          return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (final b in baris) Padding(padding: const EdgeInsets.only(top: 12), child: b)]);
        },
      ),
    );
  }
}

/// Kode, perintah, atau potongan perubahan di dalam kartu. Yang panjang patah ke bawah: semuanya harus terbaca.
class _KotakKartu extends StatelessWidget {
  const _KotakKartu(this.baris, {required this.samping});
  final List<Isi> baris;
  final Samping samping;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final beda = baris.any((b) => b['add'] != null || b['del'] != null);
    final isi = [
      for (final b in baris)
        switch (b) {
          {'add': final String s} => TextSpan(text: '+ $s', style: TextStyle(color: w.berhasil)),
          {'del': final String s} => TextSpan(text: '- $s', style: TextStyle(color: w.gagal)),
          {'dim': final String s} => TextSpan(text: s, style: TextStyle(color: w.redup)),
          {'path': final String s} => TextSpan(text: s, style: TextStyle(color: beda ? w.redup : w.teks)),
          {'code': final String s} => TextSpan(text: s, style: TextStyle(color: s.startsWith('https://') || s.startsWith('http://') ? w.tautan : w.teks)),
          _ => const TextSpan(),
        },
    ];
    // Yang disalin hanya perintah, kode, atau perubahannya, tanpa keterangan di bawahnya.
    final salinan = [for (final b in baris) switch (b) { {'add': final String s} => '+$s', {'del': final String s} => '-$s', {'code': final String s} => s, _ => null }].nonNulls.join('\n');
    final teks = Padding(
      padding: EdgeInsets.fromLTRB(16, 14, salinan.isEmpty ? 16 : 0, 14),
      // Ribuan baris tidak disusun sebagai satu paragraf.
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < isi.length; i += 40)
            Text.rich(TextSpan(children: [for (final (n, x) in isi.skip(i).take(40).indexed) ...[if (n > 0) const TextSpan(text: '\n'), x]]), style: Huruf.mono.copyWith(height: beda ? 19 / 13 : 23.5 / 13)),
        ],
      ),
    );
    return DecoratedBox(
      decoration: BoxDecoration(color: w.latar, borderRadius: Sudut.diRel),
      child: salinan.isEmpty ? teks : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: teks), Padding(padding: const EdgeInsets.only(top: 2, right: 2), child: TombolSalin(() => salinan, label: context.t.salin))]),
    );
  }
}
