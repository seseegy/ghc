library;

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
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
class LayarLangkah extends StatelessWidget {
  const LayarLangkah({super.key, required this.ruang, required this.langkah});
  final RuangChat ruang;
  final BarangLangkah langkah;
  @override
  Widget build(BuildContext context) {
    // Isi berkas diwarnai menurut akhiran namanya; yang diubah tampil sebagai selisih.
    final nama = langkah.judul.split(RegExp(r'\s')).lastWhere((x) => x.contains('.'), orElse: () => '');
    return LayarKeluaran(
      sumber: SumberKeluaran((dari) async => await ruang.server.minta('output', {'chat': ruang.chat, 'call': langkah.call, 'from': ?dari}) as Isi),
      judul: langkah.judul,
      samping: langkah.samping,
      bahasa: langkah.alat == 'edit' ? 'diff' : (langkah.alat == 'read' || langkah.alat == 'write' ? RegExp(r'\.([A-Za-z0-9]+)').allMatches(nama).lastOrNull?.group(1)?.toLowerCase() ?? '' : null),
      // `berkas.ts:120-200` dibaca mulai dari baris 120.
      nomor: langkah.alat == 'read' || langkah.alat == 'write' ? int.tryParse(RegExp(r':(\d+)(?:-\d+)?$').firstMatch(nama)?.group(1) ?? '1') : null,
    );
  }
}

/// Sebagian tulisan yang panjang.
class Potongan {
  const Potongan(this.teks, {required this.dari, required this.ukuran, required this.lengkap, this.jalan = false});
  final String teks;
  final int dari, ukuran;
  final bool lengkap, jalan;
}

/// Tempat asal tulisan di [LayarKeluaran].
abstract class SumberTeks {
  /// Yang ditampilkan pertama kali, dan diulang selama masih bertambah.
  Future<Potongan> awal();

  /// Seluruhnya. Berhenti kalau [masih] menjadi false.
  Future<Potongan> semua(bool Function() masih);
}

/// Keluaran perintah atau kerja latar. Yang panjang ditampilkan ekornya dulu, karena hasil dan galat biasanya di sana.
class SumberKeluaran extends SumberTeks {
  SumberKeluaran(this.potong);
  final Future<Isi> Function(int? dari) potong;
  static bool _jalan(Isi d) => d['running'] == true || d['state'] == 'running';

  @override
  Future<Potongan> awal() async {
    var d = await potong(null);
    final ukuran = d['size']! as int, pertama = (d['text']! as String).length;
    if (pertama < ukuran) d = await potong(ukuran - pertama);
    return Potongan(d['text']! as String, dari: d['from']! as int, ukuran: d['size']! as int, lengkap: d['from'] == 0, jalan: _jalan(d));
  }

  @override
  Future<Potongan> semua(bool Function() masih) async {
    // Dibaca maju dari awal; potongannya sebesar yang ditentukan server.
    final isi = StringBuffer();
    var dari = 0, ukuran = 1, jalan = false;
    while (dari < ukuran && masih()) {
      final d = await potong(dari);
      final teks = d['text']! as String;
      ukuran = d['size']! as int;
      jalan = _jalan(d);
      if (teks.isEmpty) break;
      isi.write(teks);
      dari += teks.length;
    }
    return Potongan('$isi', dari: 0, ukuran: ukuran, lengkap: true, jalan: jalan);
  }
}

/// Satu berkas di proyek, dari awal. Letak potongannya dihitung dalam byte.
class SumberBerkas extends SumberTeks {
  SumberBerkas(this.potong, this.pertama);
  final Future<Isi> Function(int dari) potong;
  final Isi pertama;
  static const _awal = 512 * 1024;

  Future<Potongan> _sampai(int batas, bool Function() masih) async {
    final isi = StringBuffer(pertama['text']! as String);
    var dari = pertama['next']! as int;
    final ukuran = pertama['bytes']! as int;
    while (dari < ukuran && dari < batas && masih()) {
      final d = await potong(dari);
      if ((d['next'] as int? ?? dari) <= dari) break;
      isi.write(d['text']! as String);
      dari = d['next']! as int;
    }
    return Potongan('$isi', dari: 0, ukuran: ukuran, lengkap: dari >= ukuran);
  }

  @override
  Future<Potongan> awal() => _sampai(_awal, () => true);
  @override
  Future<Potongan> semua(bool Function() masih) => _sampai(1 << 40, masih);
}

/// Tulisan panjang yang bisa dicari, dipatahkan, dan disalin.
class LayarKeluaran extends StatefulWidget {
  const LayarKeluaran({super.key, required this.sumber, required this.judul, this.samping = '', this.bahasa, this.nomor, this.baris, this.onHenti});
  final SumberTeks sumber;
  final String judul, samping;

  /// Null: keluaran perintah, diwarnai menurut tandanya. Selain itu, isi berkas berbahasa ini.
  final String? bahasa;

  /// Nomor baris pertamanya di berkas aslinya. Null: tanpa nomor.
  final int? nomor;

  /// Baris yang langsung dituju, mulai dari 1.
  final int? baris;

  /// Menghentikan yang sedang jalan. Tombolnya hanya ada selama isinya masih bertambah.
  final VoidCallback? onHenti;
  @override
  State<LayarKeluaran> createState() => _LayarKeluaranState();
}

class _LayarKeluaranState extends State<LayarKeluaran> {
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

  bool _jalan = false;

  /// Selama masih bertambah dan pengguna belum menggulir ke atas, baris terbarunya terus terlihat.
  bool _ikut = true;

  Future<void> _ambil() async {
    try {
      // Yang sudah dibuka seluruhnya tetap utuh selama bertambah.
      final d = _jalan && _semua ? await widget.sumber.semua(() => mounted) : await widget.sumber.awal();
      if (!mounted) return;
      final pertama = _baris.isEmpty;
      _pasang(d);
      if (pertama && widget.baris != null) _keBaris(widget.baris! - 1);
      // Selama langkahnya masih jalan, isinya diperbarui tiap dua detik.
      if (d.jalan) {
        _ulang = Timer(const Duration(seconds: 2), () => unawaited(_ambil()));
        if (_ikut && !_mencari) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (_gulir.hasClients) _gulir.jumpTo(_gulir.position.maxScrollExtent);
          });
        }
      }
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
      // Log yang masih bertambah dilanjutkan setelah tersambung lagi.
      if (_jalan) _ulang = Timer(const Duration(seconds: 4), () => unawaited(_ambil()));
    }
  }

  void _pasang(Potongan d) => setState(() {
        _teks = d.teks;
        _baris = d.teks.isEmpty ? const [] : d.teks.split('\n');
        _lebar = _baris.fold(0, (a, b) => lebarKode(b) > a ? lebarKode(b) : a);
        _dari = d.dari;
        _ukuran = d.ukuran;
        _memuat = false;
        _semua = d.lengkap;
        _jalan = d.jalan;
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
    _keBaris(_temuan[_ke]);
  }

  void _keBaris(int n) => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!_gulir.hasClients) return;
        final p = _gulir.position;
        final y = n * _tinggiBaris - p.viewportDimension / 3;
        _gulir.jumpTo(y.clamp(0, p.maxScrollExtent));
      });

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
      final d = await widget.sumber.semua(() => mounted);
      if (!mounted) return;
      _pasang(d);
      if (d.jalan) _ulang = Timer(const Duration(seconds: 2), () => unawaited(_ambil()));
    } catch (_) {
      if (mounted) setState(() => _memuat = false);
    }
  }

  /// Seluruhnya, bukan hanya potongan yang sedang tampil.
  Future<void> _bagikan() async {
    final app = Lingkup.baca(context), t = context.t;
    if (!_semua) await _bukaSemua();
    if (!mounted || !_semua) return;
    final nama = (widget.bahasa == null ? widget.judul : widget.judul.split(RegExp(r'[\s/]')).last.replaceFirst(RegExp(r':\d+(-\d+)?$'), '')).split('/').last.replaceAll(RegExp(r'[^\p{L}\p{N}._-]+', unicode: true), '-').replaceAll(RegExp(r'^[-.]+|[-.]+$'), '');
    final pendek = nama.length > 60 ? nama.substring(0, 60) : (nama.isEmpty ? 'keluaran' : nama);
    try {
      await app.hp.bagikanBerkas(widget.bahasa == null ? '$pendek.txt' : pendek, 'text/plain', Uint8List.fromList(utf8.encode(_teks)));
    } catch (_) {
      app.beriTahu(t.gambarGagalSimpan);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, judul = widget.judul;
    final skala = MediaQuery.textScalerOf(context);
    // Yang tampil baru ekornya: belum diketahui baris ke berapa.
    final nomor = !_semua && _dari > 0 ? null : widget.nomor;
    final digit = nomor == null ? 0 : '${nomor + _baris.length - 1}'.length;
    final lebar = (_lebar + (nomor == null ? 0 : digit + 2)) * lebarHuruf(Huruf.monoKecil, skala) + 34;
    final bahasa = widget.bahasa;
    final patah = _patah && !_mencari, kata = _cari.text.toLowerCase();
    final kini = _temuan.isEmpty ? -1 : _temuan[_ke];
    // Potongan akhir bisa mulai di tengah komentar, jadi hanya berkas yang utuh yang diingat antarbarisnya.
    if (bahasa != null && _semua && !identical(_awalDari, _baris)) {
      _awal = awalBaris(_awalDari = _baris, bahasa);
    }
    TextSpan satu(int n) {
      final l = _baris[n];
      if (_mencari && kata.isNotEmpty && l.toLowerCase().contains(kata)) return _sorot(l, kata, w, kini: n == kini);
      final isi = bahasa != null ? warnaiKode(l, bahasa, w, awal: _semua ? _awal.elementAtOrNull(n) ?? 0 : 0) : warnaiKeluaran([l], w, penuh: true);
      return n + 1 == widget.baris ? TextSpan(style: TextStyle(backgroundColor: w.tombol), children: [isi]) : isi;
    }

    // Yang belum dimuat ada di atas untuk keluaran, dan di bawah untuk berkas.
    final kurangAtas = !_semua && _dari > 0, kurangBawah = !_semua && _dari == 0;

    final daftar = ListView.builder(
      controller: _gulir,
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 60),
      itemCount: (_baris.length / barisSekode).ceil() + (_semua ? 0 : 1),
      itemBuilder: (_, i) {
        if (kurangAtas && i == 0) return Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(t.keluaranAkhir(t.ukuran(_ukuran - _dari), t.ukuran(_ukuran)), style: Huruf.kecil.w(w.redup)));
        final n = (i - (kurangAtas ? 1 : 0)) * barisSekode;
        if (kurangBawah && n >= _baris.length) return Padding(padding: const EdgeInsets.only(top: 10), child: Text(t.baruAwal(t.ukuran(_ukuran)), style: Huruf.kecil.w(w.redup)));
        final sampai = (n + barisSekode).clamp(0, _baris.length);
        return Text.rich(TextSpan(children: [for (var x = n; x < sampai; x++) ...[if (x > n) const TextSpan(text: '\n'), if (nomor != null) TextSpan(text: '${'${nomor + x}'.padLeft(digit)}  ', style: TextStyle(color: w.redup)), satu(x)]]), softWrap: patah, style: Huruf.monoKecil.w(w.teks));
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
          judul: judul,
          sub: widget.samping.isEmpty ? null : widget.samping,
          kanan: _baris.isEmpty
              ? null
              : Row(mainAxisSize: MainAxisSize.min, children: [
                  if (_patah || lebar > MediaQuery.sizeOf(context).width - 32) TombolIkon(Ikon.bungkus, label: _patah ? t.kodeGeser : t.kodePatah, ukuran: 20, warna: _patah ? w.tautan : w.teks, onTap: _mencari ? null : () => setState(() => _patah = !_patah)),
                  if (!_mencari) TombolIkon(Ikon.bagikan, label: t.bagikanKeluaran, ukuran: 20, warna: w.teks, onTap: () => unawaited(_bagikan())),
                  TombolIkon(_mencari ? Ikon.silang : Ikon.cari, label: _mencari ? t.tutupCari : t.cariKeluaran, ukuran: 20, warna: w.teks, onTap: () => _aturCari(!_mencari)),
                ]),
        ),
        isi: _baris.isEmpty
            ? Center(child: Padding(padding: const EdgeInsets.all(24), child: _memuat ? const Memuat() : Text(_galat ?? t.tanpaKeluaran, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))))
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Judul di kepala terpotong satu baris. Perintah yang panjang tertulis utuh di sini.
                  if (judul.length > 28)
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 120),
                      child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(20, 4, 8, 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(judul, style: Huruf.monoKecil.w(w.redup)))), TombolSalin(() => judul, label: t.salinPerintah)])),
                    ),
                  Expanded(
                    child: Container(
                      margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.only(topLeft: Sudut.kecil, topRight: Sudut.kartu)),
                      clipBehavior: Clip.antiAlias,
                      child: NotificationListener<UserScrollNotification>(
                        onNotification: (_) {
                          _ikut = _gulir.hasClients && _gulir.position.extentAfter < 40;
                          return false;
                        },
                        child: patah ? daftar : GeserSamping(samping: _samping, lebar: lebar, child: daftar),
                      ),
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
                        if (_jalan && widget.onHenti != null) ...[const SizedBox(width: 10), Expanded(child: Tombol(t.hentikan, onTap: widget.onHenti))] else if (!_semua) ...[const SizedBox(width: 10), Expanded(child: Tombol(t.bukaSemua, menunggu: _memuat, onTap: () => unawaited(_bukaSemua())))],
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
