/// Pertanyaan agent dengan pilihan: satu per layar, bisa dicentang beberapa, dan selalu bisa ditulis sendiri.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/chat.dart' show DrafJawab;
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'isi_dok.dart' show jarakDok;
import 'kolom.dart';
import 'salin.dart' show TombolIkon;
import 'tekan.dart';
import 'tombol.dart';

class KartuAgent extends StatefulWidget {
  const KartuAgent({super.key, required this.tanya, required this.draf, required this.onJawab, this.menjawab, this.galat, this.mati = false, this.siapSejakAwal = false, this.onLipat, this.onCatat});
  final Tanya tanya;

  /// Jawaban sementara. Disimpan di luar kartunya, supaya tidak hilang saat kartunya dilipat.
  final DrafJawab draf;

  /// [jawaban]: satu per pertanyaan, hanya bersama pilihan `send`.
  final void Function(Pilihan p, {String? catatan, List<Isi>? jawaban}) onJawab;
  final String? menjawab, galat;
  final bool mati, siapSejakAwal;
  final VoidCallback? onLipat;
  final ValueChanged<bool>? onCatat;

  @override
  State<KartuAgent> createState() => _KartuAgentState();
}

class _KartuAgentState extends State<KartuAgent> {
  late bool _siap = widget.siapSejakAwal;
  Timer? _jam;
  bool _menulis = false;
  final _tulis = TextEditingController(), _fokus = FocusNode();

  List<Soal> get _soal => widget.tanya.kartu.soal;
  DrafJawab get _d => widget.draf;

  /// Satu pertanyaan dengan satu jawaban: pilihannya langsung menjawab.
  bool get _langsung => _soal.length == 1 && !_soal.single.banyak;
  bool get _ringkasan => _d.di >= _soal.length;
  bool get _bisa => _siap && !widget.mati && widget.menjawab == null;
  Pilihan _tombol(String id) => widget.tanya.kartu.pilihan.firstWhere((p) => p.id == id);

  @override
  void initState() {
    super.initState();
    // Jari yang kebetulan sedang menekan layar tidak boleh menjawab kartu yang baru muncul.
    if (!_siap) _jam = Timer(Gerak.dok + Gerak.jedaTombol, () => setState(() => _siap = true));
  }

  @override
  void dispose() {
    _jam?.cancel();
    _tulis.dispose();
    _fokus.dispose();
    super.dispose();
  }

  void _ke(int n) => setState(() => _d.di = n.clamp(0, _soal.length));

  void _kirim() => widget.onJawab(_tombol('send'), jawaban: [for (var i = 0; i < _soal.length; i++) _d.kirim(i)]);

  void _pilih(int n) {
    final i = _d.di;
    if (_langsung) return widget.onJawab(_tombol('o$n'));
    if (_soal[i].banyak) return setState(() => _d.centang(i, n));
    _d.satu(i, n);
    _ke(i + 1);
  }

  void _bukaTulis() {
    _tulis.text = _d.tulisan[_d.di] ?? '';
    setState(() => _menulis = true);
    widget.onCatat?.call(true);
    WidgetsBinding.instance.addPostFrameCallback((_) => _fokus.requestFocus());
  }

  void _tutupTulis() {
    setState(() => _menulis = false);
    widget.onCatat?.call(false);
  }

  void _simpanTulis() {
    final teks = _tulis.text.trim(), i = _d.di;
    if (_langsung) {
      if (teks.isNotEmpty) widget.onJawab(_tombol('own'), catatan: teks);
      return;
    }
    _d.tulis(i, teks, banyak: _soal[i].banyak);
    _tutupTulis();
    if (teks.isNotEmpty && !_soal[i].banyak) _ke(i + 1);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final soal = _ringkasan ? null : _soal[_d.di];
    final banyakSoal = _soal.length > 1;
    final kecil = [t.agentBertanya, if (soal != null && banyakSoal) t.dariSekian(_d.di + 1, _soal.length), if (soal?.judul case final j? when j.isNotEmpty) j].join(' · ');
    return AnimatedOpacity(
      duration: Gerak.cepat,
      opacity: widget.mati ? .6 : 1,
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        excludeFromSemantics: true,
        // Geser ke samping untuk berpindah pertanyaan, tanpa mengirim apa pun.
        onHorizontalDragEnd: banyakSoal && !_menulis && widget.menjawab == null
            ? (d) {
                final v = d.primaryVelocity ?? 0;
                if (v.abs() > 250) _ke(_d.di + (v < 0 ? 1 : -1));
              }
            : null,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Flexible(
              child: SingleChildScrollView(
                key: ValueKey(_d.di),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(kecil, style: Huruf.kecil.copyWith(color: w.tanya, fontWeight: FontWeight.w700))),
                        if (!_menulis && widget.onLipat != null) TombolIkon(Ikon.bawah, label: t.lipatKartu, ukuran: 20, onTap: widget.onLipat),
                      ],
                    ),
                    if (banyakSoal && !_menulis) _titik(context),
                    Semantics(liveRegion: true, header: true, child: Text(soal?.tanya ?? t.kirimJawabanIni, style: (soal == null || soal.tanya.length < 90 ? Huruf.judul : Huruf.subjudul).w(w.teks))),
                    if (soal != null && soal.banyak && !_menulis) Padding(padding: const EdgeInsets.only(top: 4), child: Text(t.bolehBeberapa, style: Huruf.kecil.w(w.redup))),
                    if (_menulis) ...[] else if (soal == null) ..._isiRingkasan(context) else ..._pilihan(context, soal),
                    // Dengan huruf besar tombolnya bertumpuk dan mendesak pilihannya, jadi yang jarang dipakai ikut tergulir.
                    if (_besar && !_menulis && !_langsung) Padding(padding: const EdgeInsets.only(top: 12), child: _lewati(context)),
                  ],
                ),
              ),
            ),
            if (_menulis) ...[jarakDok, KolomCatatan(isi: _tulis, fokus: _fokus, petunjuk: t.jawabanSendiri)],
            if (widget.galat != null) Padding(padding: const EdgeInsets.only(top: 10), child: Semantics(liveRegion: true, child: Text(widget.galat!, style: Huruf.kecil.w(w.gagal)))),
            jarakDok,
            _bawah(context, soal),
          ],
        ),
      ),
    );
  }

  /// Satu titik per pertanyaan. Yang sudah dijawab terisi, yang sedang dibuka memanjang.
  Widget _titik(BuildContext context) {
    final w = context.w, t = context.t;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Wrap(
        children: [
          for (var i = 0; i < _soal.length; i++)
            Tekan(
              label: '${t.dariSekian(i + 1, _soal.length)}. ${_soal[i].tanya}',
              terpilih: i == _d.di,
              onTap: () => _ke(i),
              sentuh: const Size(24, 28),
              child: AnimatedContainer(
                duration: context.diam ? Duration.zero : Gerak.cepat,
                width: i == _d.di ? 18 : 8,
                height: 8,
                decoration: BoxDecoration(color: i == _d.di || _d.ada(i) ? w.tanya : null, border: Border.all(color: w.tanya, width: 1.5), borderRadius: BorderRadius.circular(4)),
              ),
            ),
        ],
      ),
    );
  }

  Iterable<Widget> _pilihan(BuildContext context, Soal s) sync* {
    final t = context.t, i = _d.di;
    yield const SizedBox(height: 6);
    for (final (n, o) in s.pilihan.indexed) {
      yield _Baris(judul: o.label, sub: o.rincian, saran: o.disarankan, banyak: s.banyak, terpilih: _langsung ? widget.menjawab == 'o$n' : _d.dipilih[i].contains(n), onTap: _bisa ? () => _pilih(n) : null);
    }
    final sendiri = _d.tulisan[i];
    yield _Baris(judul: t.tulisSendiri, sub: sendiri, ikon: Ikon.pensil, banyak: s.banyak, terpilih: sendiri != null, onTap: _bisa ? _bukaTulis : null);
  }

  Iterable<Widget> _isiRingkasan(BuildContext context) sync* {
    final w = context.w, t = context.t;
    for (final (i, s) in _soal.indexed) {
      final jawab = [for (final n in _d.dipilih[i]) s.pilihan[n].label, ?_d.tulisan[i]].join(', ');
      yield Tekan(
        petunjuk: t.ubahJawaban,
        skala: .985,
        onTap: () => _ke(i),
        child: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [Text(s.tanya, style: Huruf.kecil.w(w.redup)), Text(jawab.isEmpty ? t.dilewati : jawab, style: Huruf.isi.copyWith(color: jawab.isEmpty ? w.tanya : w.teks, fontWeight: FontWeight.w600))],
                ),
              ),
              const SizedBox(width: 10),
              GambarIkon(Ikon.pensil, ukuran: 16, warna: w.redup),
            ],
          ),
        ),
      );
    }
  }

  bool get _besar => MediaQuery.textScalerOf(context).scale(10) >= 13;
  Tombol _lewati(BuildContext context) => Tombol(context.t.janganJawab, menunggu: widget.menjawab == 'skip', onTap: _bisa ? () => widget.onJawab(_tombol('skip')) : null);

  Widget _bawah(BuildContext context, Soal? soal) {
    final t = context.t;
    if (_menulis) {
      return ValueListenableBuilder(
        valueListenable: _tulis,
        builder: (context, v, _) => TombolBerdua(
          Tombol(t.batal, onTap: widget.menjawab != null ? null : _tutupTulis),
          Tombol(
            _langsung ? t.kirimJawaban : t.pakaiJawaban,
            jenis: JenisTombol.tanya,
            menunggu: widget.menjawab == 'own',
            // Mengosongkan tulisan yang sudah ada berarti menghapusnya.
            onTap: !_bisa || (v.text.trim().isEmpty && (_langsung || _d.tulisan[_d.di] == null)) ? null : _simpanTulis,
          ),
        ),
      );
    }
    final lewati = _lewati(context);
    if (_langsung) return lewati;
    Widget berdua(Tombol kanan) => _besar ? kanan : TombolBerdua(lewati, kanan);
    if (soal != null && _soal.length > 1) {
      final adaJawaban = _d.ada(_d.di);
      return berdua(Tombol(adaJawaban ? t.lanjut : t.lewatiSoal, jenis: adaJawaban ? JenisTombol.tanya : JenisTombol.biasa, onTap: _bisa ? () => _ke(_d.di + 1) : null));
    }
    final siap = [for (var i = 0; i < _soal.length; i++) _d.ada(i)].contains(true);
    return berdua(Tombol(t.kirimJawaban, jenis: JenisTombol.tanya, menunggu: widget.menjawab == 'send', onTap: _bisa && siap ? _kirim : null));
  }
}

/// Satu pilihan. Bulat berarti pilih satu, kotak berarti boleh beberapa.
class _Baris extends StatelessWidget {
  const _Baris({required this.judul, required this.terpilih, required this.banyak, required this.onTap, this.sub, this.saran = false, this.ikon});
  final String judul;
  final String? sub;
  final bool saran, banyak, terpilih;
  final Ikon? ikon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return Tekan(
      onTap: onTap,
      terpilih: terpilih,
      skala: .985,
      child: Container(
        margin: const EdgeInsets.only(top: 8),
        constraints: const BoxConstraints(minHeight: 48),
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
        decoration: BoxDecoration(color: w.latar, borderRadius: Sudut.diRel, border: Border.all(color: terpilih ? w.tanya : w.garis, width: terpilih ? 1.5 : 1)),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [Text(judul, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), if (saran) Text(t.disarankan, style: Huruf.kecil.copyWith(color: w.tanya, fontWeight: FontWeight.w600))],
                  ),
                  if (sub != null && sub!.isNotEmpty) Text(sub!, style: Huruf.kecil.w(w.redup)),
                ],
              ),
            ),
            const SizedBox(width: 12),
            if (terpilih || ikon == null)
              Container(
                width: 22,
                height: 22,
                decoration: BoxDecoration(color: terpilih ? w.tanya : null, border: Border.all(color: terpilih ? w.tanya : w.redup, width: 1.5), borderRadius: BorderRadius.circular(banyak ? 6 : 11)),
                child: terpilih ? Center(child: GambarIkon(Ikon.centang, ukuran: 14, warna: w.diTanya, tebal: 3)) : null,
              )
            else
              GambarIkon(ikon!, ukuran: 18, warna: w.redup),
          ],
        ),
      ),
    );
  }
}
