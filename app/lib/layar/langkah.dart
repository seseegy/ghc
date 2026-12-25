library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/kode.dart';
import '../bagian/memuat.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../keadaan/susunan.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

/// Isi satu langkah: keluaran perintah, berkas yang dibaca, atau perubahannya. Dibaca sepotong-sepotong dari belakang.
class LayarLangkah extends StatefulWidget {
  const LayarLangkah({super.key, required this.ruang, required this.langkah});
  final RuangChat ruang;
  final BarangLangkah langkah;
  @override
  State<LayarLangkah> createState() => _LayarLangkahState();
}

class _LayarLangkahState extends State<LayarLangkah> {
  final _samping = Samping();
  List<String> _baris = const [];
  int _lebar = 0, _dari = 0, _ukuran = 0;
  String _teks = '';
  bool _memuat = true, _semua = false;
  String? _galat;
  Timer? _ulang;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  @override
  void dispose() {
    _ulang?.cancel();
    _samping.dispose();
    super.dispose();
  }

  Future<Isi> _potong([int? dari]) async => await widget.ruang.server.minta('output', {'chat': widget.ruang.chat, 'call': widget.langkah.call, 'from': ?dari}) as Isi;

  Future<void> _ambil() async {
    try {
      var d = await _potong();
      // Yang panjang ditampilkan ekornya dulu, karena hasil dan galat biasanya di sana.
      final ukuran = d['size']! as int, pertama = (d['text']! as String).length;
      if (pertama < ukuran) d = await _potong(ukuran - pertama);
      if (!mounted) return;
      final jalan = d['running'] == true;
      _pasang(d['text']! as String, d['from']! as int, d['size']! as int);
      // Selama langkahnya masih jalan, isinya diperbarui tiap dua detik.
      if (jalan) _ulang = Timer(const Duration(seconds: 2), () => unawaited(_ambil()));
    } on GalatServer catch (e) {
      if (!mounted) return;
      setState(() {
          _galat = e.teks;
          _memuat = false;
        });
    } on Terputus {
      if (!mounted) return;
      setState(() {
          _galat = _baris.isEmpty ? context.t.putusJudul : null;
          _memuat = false;
        });
    }
  }

  void _pasang(String teks, int dari, int ukuran) => setState(() {
        _teks = teks;
        _baris = teks.isEmpty ? const [] : teks.split('\n');
        _lebar = _baris.fold(0, (a, b) => lebarKode(b) > a ? lebarKode(b) : a);
        _dari = dari;
        _ukuran = ukuran;
        _memuat = false;
        _semua = dari == 0;
        _galat = null;
      });

  Future<void> _bukaSemua() async {
    _ulang?.cancel();
    setState(() => _memuat = true);
    try {
      // Dibaca maju dari awal; potongannya sebesar yang ditentukan server.
      final isi = StringBuffer();
      var dari = 0, ukuran = 1;
      while (dari < ukuran) {
        final d = await _potong(dari);
        final teks = d['text']! as String;
        ukuran = d['size']! as int;
        if (teks.isEmpty) break;
        isi.write(teks);
        dari += teks.length;
        if (!mounted) return;
      }
      _pasang('$isi', 0, ukuran);
    } catch (_) {
      if (mounted) setState(() => _memuat = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, b = widget.langkah;
    final skala = MediaQuery.textScalerOf(context);
    final lebar = _lebar * lebarHuruf(Huruf.monoKecil, skala) + 34;
    final beda = b.alat == 'edit' || b.alat == 'write';
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: b.judul, sub: b.samping.isEmpty ? null : b.samping),
      isi: _baris.isEmpty
          ? Center(child: Padding(padding: const EdgeInsets.all(24), child: _memuat ? const Memuat() : Text(_galat ?? t.tanpaKeluaran, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
          : Container(
              margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.only(topLeft: Sudut.kecil, topRight: Sudut.kartu)),
              clipBehavior: Clip.antiAlias,
              child: GeserSamping(
                samping: _samping,
                lebar: lebar,
                child: ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 60),
                  itemCount: (_baris.length / barisSekode).ceil() + (_semua ? 0 : 1),
                  itemBuilder: (_, i) {
                    if (!_semua && i == 0) return Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(t.keluaranAkhir(t.ukuran(_ukuran - _dari), t.ukuran(_ukuran)), style: Huruf.kecil.w(w.redup)));
                    final n = (i - (_semua ? 0 : 1)) * barisSekode;
                    final bagian = _baris.sublist(n, (n + barisSekode).clamp(0, _baris.length));
                    return Text.rich(
                      beda ? TextSpan(children: [for (final (x, l) in bagian.indexed) ...[if (x > 0) const TextSpan(text: '\n'), warnaiKode(l, 'diff', w)]]) : warnaiKeluaran(bagian, w, penuh: true),
                      softWrap: false,
                      style: Huruf.monoKecil,
                    );
                  },
                ),
              ),
            ),
      dok: _baris.isEmpty
          ? null
          : IsiDok(
              'langkah',
              Row(
                children: [
                  Expanded(
                    child: Tombol(t.salin, ikon: Ikon.salin, onTap: () {
                      unawaited(salinTeks(_teks));
                      Lingkup.baca(context).beriTahu(t.tersalin);
                    }),
                  ),
                  if (!_semua) ...[const SizedBox(width: 10), Expanded(child: Tombol(t.bukaSemua, menunggu: _memuat, onTap: () => unawaited(_bukaSemua())))],
                ],
              ),
            ),
    );
  }
}
