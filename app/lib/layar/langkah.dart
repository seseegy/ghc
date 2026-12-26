library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/salin.dart';
import '../bagian/kerangka.dart';
import '../bagian/kode.dart';
import '../bagian/pewarna.dart';
import '../bagian/kolom.dart';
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
  final _gulir = ScrollController();
  final _cari = TextEditingController(), _fokus = FocusNode();
  bool _patah = false, _mencari = false;

  /// Nomor baris yang memuat kata yang dicari, dan yang sedang dilihat.
  List<int> _temuan = const [];
  int _ke = 0;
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
    _gulir.dispose();
    _cari.dispose();
    _fokus.dispose();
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
        _hitung();
      });

  /// Keadaan pewarna di awal setiap baris, dan daftar baris yang dihitung untuknya.
  List<int> _awal = const [];
  List<String>? _awalDari;

  void _hitung() {
    final q = _cari.text.toLowerCase();
    _temuan = !_mencari || q.isEmpty ? const [] : [for (final (i, b) in _baris.indexed) if (b.toLowerCase().contains(q)) i];
    _ke = _temuan.isEmpty ? 0 : _ke.clamp(0, _temuan.length - 1);
  }

  double get _tinggiBaris => MediaQuery.textScalerOf(context).scale(Huruf.monoKecil.fontSize!) * Huruf.monoKecil.height!;

  /// Selama mencari, baris tidak dipatahkan, jadi letaknya bisa dihitung.
  void _lompat(int ke) {
    if (_temuan.isEmpty) return setState(() {});
    setState(() => _ke = ke % _temuan.length);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_gulir.hasClients) return;
      final p = _gulir.position;
      final y = _temuan[_ke] * _tinggiBaris - p.viewportDimension / 3;
      _gulir.jumpTo(y.clamp(0, p.maxScrollExtent));
    });
  }

  void _aturCari(bool ya) {
    setState(() {
      _mencari = ya;
      if (!ya) _cari.clear();
      _hitung();
    });
    if (!ya) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => _fokus.requestFocus());
    // Yang belum dimuat juga harus ikut dicari.
    if (!_semua) unawaited(_bukaSemua());
  }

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
    // Isi berkas diwarnai menurut akhiran namanya; yang diubah tampil sebagai selisih.
    final nama = b.judul.split(RegExp(r'\s')).lastWhere((x) => x.contains('.'), orElse: () => '');
    final bahasa = b.alat == 'edit' ? 'diff' : (b.alat == 'read' || b.alat == 'write' ? RegExp(r'\.([A-Za-z0-9]+)').allMatches(nama).lastOrNull?.group(1)?.toLowerCase() ?? '' : null);
    final patah = _patah && !_mencari, kata = _cari.text.toLowerCase();
    final kini = _temuan.isEmpty ? -1 : _temuan[_ke];
    // Potongan akhir bisa mulai di tengah komentar, jadi hanya berkas yang utuh yang diingat antarbarisnya.
    if (bahasa != null && _semua && !identical(_awalDari, _baris)) {
      _awal = awalBaris(_awalDari = _baris, bahasa);
    }
    TextSpan satu(int n) {
      final l = _baris[n];
      if (_mencari && kata.isNotEmpty && l.toLowerCase().contains(kata)) return _sorot(l, kata, w, kini: n == kini);
      return bahasa != null ? warnaiKode(l, bahasa, w, awal: _semua ? _awal.elementAtOrNull(n) ?? 0 : 0) : warnaiKeluaran([l], w, penuh: true);
    }

    final daftar = ListView.builder(
      controller: _gulir,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 60),
      itemCount: (_baris.length / barisSekode).ceil() + (_semua ? 0 : 1),
      itemBuilder: (_, i) {
        if (!_semua && i == 0) return Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(t.keluaranAkhir(t.ukuran(_ukuran - _dari), t.ukuran(_ukuran)), style: Huruf.kecil.w(w.redup)));
        final n = (i - (_semua ? 0 : 1)) * barisSekode;
        final sampai = (n + barisSekode).clamp(0, _baris.length);
        return Text.rich(TextSpan(children: [for (var x = n; x < sampai; x++) ...[if (x > n) const TextSpan(text: '\n'), satu(x)]]), softWrap: patah, style: Huruf.monoKecil.w(w.teks));
      },
    );
    return PopScope(
      canPop: !_mencari,
      onPopInvokedWithResult: (pergi, _) {
        if (!pergi) _aturCari(false);
      },
      child: Kerangka(
        nempel: false,
        kepala: Kepala(
          judul: b.judul,
          sub: b.samping.isEmpty ? null : b.samping,
          kanan: _baris.isEmpty
              ? null
              : Row(mainAxisSize: MainAxisSize.min, children: [
                  if (_patah || lebar > MediaQuery.sizeOf(context).width - 32) TombolIkon(Ikon.bungkus, label: _patah ? t.kodeGeser : t.kodePatah, ukuran: 20, warna: _patah ? w.tautan : w.teks, onTap: _mencari ? null : () => setState(() => _patah = !_patah)),
                  TombolIkon(_mencari ? Ikon.silang : Ikon.cari, label: _mencari ? t.tutupCari : t.cariKeluaran, ukuran: 20, warna: w.teks, onTap: () => _aturCari(!_mencari)),
                ]),
        ),
        isi: _baris.isEmpty
            ? Center(child: Padding(padding: const EdgeInsets.all(24), child: _memuat ? const Memuat() : Text(_galat ?? t.tanpaKeluaran, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Judul di kepala terpotong satu baris. Perintah yang panjang tertulis utuh di sini.
                  if (b.judul.length > 28)
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 120),
                      child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(20, 4, 8, 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(b.judul, style: Huruf.monoKecil.w(w.redup)))), TombolSalin(() => b.judul, label: t.salinPerintah)])),
                    ),
                  Expanded(
                    child: Container(
                      margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.only(topLeft: Sudut.kecil, topRight: Sudut.kartu)),
                      clipBehavior: Clip.antiAlias,
                      child: patah ? daftar : GeserSamping(samping: _samping, lebar: lebar, child: daftar),
                    ),
                  ),
                ],
              ),
        dok: _baris.isEmpty
            ? null
            : (_mencari
                ? IsiDok(
                    'cari',
                    Row(
                      children: [
                        Expanded(
                          child: KolomSatu(isi: _cari, fokus: _fokus, petunjuk: t.cariKeluaran, ikon: Ikon.cari, onUbah: (_) {
                            _hitung();
                            _lompat(0);
                          }),
                        ),
                        if (kata.isNotEmpty) Padding(padding: const EdgeInsets.only(left: 10), child: Semantics(liveRegion: true, child: Text(t.temuan(_ke + 1, _temuan.length), style: Huruf.kecil.w(w.redup)))),
                        TombolIkon(Ikon.panahAtas, label: t.temuanSebelum, onTap: _temuan.isEmpty ? null : () => _lompat(_ke - 1)),
                        TombolIkon(Ikon.panahBawah, label: t.temuanBerikut, onTap: _temuan.isEmpty ? null : () => _lompat(_ke + 1)),
                      ],
                    ),
                  )
                : IsiDok(
                    'langkah',
                    Row(
                      children: [
                        Expanded(
                          child: TombolSalinLebar(t.salin, _teks),
                        ),
                        if (!_semua) ...[const SizedBox(width: 10), Expanded(child: Tombol(t.bukaSemua, menunggu: _memuat, onTap: () => unawaited(_bukaSemua())))],
                      ],
                    ),
                  )),
      ),
    );
  }

  static TextSpan _sorot(String baris, String kata, Warna w, {required bool kini}) {
    final kecil = baris.toLowerCase(), out = <TextSpan>[];
    var i = 0;
    // Sebagian huruf berubah panjang saat dikecilkan; baris seperti itu disorot seluruhnya.
    if (kecil.length != baris.length) return TextSpan(text: baris, style: TextStyle(backgroundColor: w.aksi, color: w.diAksi));
    for (var k = kecil.indexOf(kata); k >= 0; k = kecil.indexOf(kata, i)) {
      if (k > i) out.add(TextSpan(text: baris.substring(i, k)));
      out.add(TextSpan(text: baris.substring(k, k + kata.length), style: kini ? TextStyle(backgroundColor: w.aksi, color: w.diAksi) : TextStyle(backgroundColor: w.tombol)));
      i = k + kata.length;
    }
    if (i < baris.length) out.add(TextSpan(text: baris.substring(i)));
    return TextSpan(children: out);
  }
}
